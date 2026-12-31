/**
 * LENORY LiveKit + AssemblyAI voice agent (Chat page Live AI).
 * Separate from Classroom LiveKit (server/classroom/livekit.ts).
 */
import type { Express, Request, Response } from "express";
import { supabaseAuth } from "./supabaseAuth";
import { liveKitConfigured } from "./classroom/livekit";
import { storage } from "./storage";
import { getOrCreateCredits, deductCredits } from "./creditsStore";
import { ADMIN_EMAIL as REAL_ADMIN_EMAIL } from "./adminTools";

const VOICE_AGENT_NAME = "lenory-voice";
/** Same rate as /api/voice/heartbeat — ~20 credits per minute, billed every 10s. */
const CREDITS_PER_10S = Math.round((20 / 60) * 10);

function voiceToolSecretOk(req: Request): boolean {
  const secret = process.env.LENORY_VOICE_TOOL_SECRET || "";
  if (!secret || secret.length < 16) return false;
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return token === secret;
}

async function loadAccessTokenCtor(): Promise<any> {
  const mod: any = await import("livekit-server-sdk");
  const AccessToken = mod.AccessToken || mod.default?.AccessToken;
  if (!AccessToken) {
    const err: any = new Error("livekit-server-sdk AccessToken export not found");
    err.status = 503;
    throw err;
  }
  return { mod, AccessToken };
}

export async function createLenoryVoiceRoomToken(opts: {
  userId: string;
  displayName: string;
  chatSessionId?: string | null;
}): Promise<{
  token: string;
  url: string;
  roomName: string;
  agentName: string;
  sessionId: string;
}> {
  const url = process.env.LIVEKIT_URL || "";
  const apiKey = process.env.LIVEKIT_API_KEY || "";
  const apiSecret = process.env.LIVEKIT_API_SECRET || "";
  if (!url || !apiKey || !apiSecret) {
    const err: any = new Error("LiveKit is not configured for LENORY voice.");
    err.status = 503;
    throw err;
  }

  const { mod, AccessToken } = await loadAccessTokenCtor();
  const sessionId = `vs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const roomName = `lenory-voice-${opts.userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}-${sessionId}`;

  const at = new AccessToken(apiKey, apiSecret, {
    identity: `user-${opts.userId}`,
    name: opts.displayName || "Student",
    ttl: "1h",
    metadata: JSON.stringify({
      lenoryUserId: opts.userId,
      chatSessionId: opts.chatSessionId || null,
      voiceSessionId: sessionId,
      product: "lenory-chat",
    }),
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });

  // Explicit agent dispatch so the Python worker joins this chat voice room.
  try {
    const AgentDispatchClient = mod.AgentDispatchClient || mod.default?.AgentDispatchClient;
    if (AgentDispatchClient) {
      const dispatch = new AgentDispatchClient(url, apiKey, apiSecret);
      await dispatch.createDispatch(roomName, VOICE_AGENT_NAME, {
        metadata: JSON.stringify({
          lenoryUserId: opts.userId,
          chatSessionId: opts.chatSessionId || null,
          voiceSessionId: sessionId,
        }),
      });
    }
  } catch (e: any) {
    // Dispatch may fail if the worker is offline — client still gets a token;
    // status endpoint reports worker readiness separately.
    console.warn("[voice-agent] agent dispatch:", e?.message || e);
  }

  const token = await at.toJwt();
  return { token, url, roomName, agentName: VOICE_AGENT_NAME, sessionId };
}

export function registerVoiceAgentRoutes(app: Express): void {
  app.get("/api/voice-agent/status", (_req: Request, res: Response) => {
    const livekit = liveKitConfigured();
    const assembly = !!process.env.ASSEMBLYAI_API_KEY;
    res.json({
      ready: livekit && assembly,
      livekitConfigured: livekit,
      assemblyAiConfigured: assembly,
      groqConfigured: !!process.env.GROQ_API_KEY,
      agentName: VOICE_AGENT_NAME,
      toolBridgeConfigured: !!(
        process.env.LENORY_VOICE_TOOL_SECRET &&
        process.env.LENORY_VOICE_TOOL_SECRET.length >= 16
      ),
      product: "lenory-chat",
      creditsPerMinute: 20,
    });
  });

  /** Pre-flight credit check + room token for Chat page Live AI (not Classroom). */
  app.post("/api/voice-agent/start", supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!liveKitConfigured()) {
        return res.status(503).json({
          message: "LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET on the backend.",
        });
      }
      if (!process.env.ASSEMBLYAI_API_KEY) {
        return res.status(503).json({
          message: "AssemblyAI is not configured. Set ASSEMBLYAI_API_KEY on both backend and voice worker.",
        });
      }

      const userId = req.userId;
      const user = await storage.getUser(userId);
      const isAdmin = user?.email === REAL_ADMIN_EMAIL;
      const tier = (user as any)?.subscriptionTier || "free";

      if (!isAdmin) {
        const credits = await getOrCreateCredits(userId, tier);
        if (credits.balance < CREDITS_PER_10S) {
          return res.status(402).json({
            error: "INSUFFICIENT_CREDITS",
            balance: credits.balance,
            message: "Not enough credits to start a voice call.",
          });
        }
      }

      const displayName =
        [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
        user?.email ||
        "Student";
      const chatSessionId = String(req.body?.sessionId || req.body?.chatSessionId || "").trim() || null;

      const room = await createLenoryVoiceRoomToken({
        userId,
        displayName,
        chatSessionId,
      });

      res.json({
        ...room,
        metered: !isAdmin,
        creditsPerMinute: 20,
        heartbeatSeconds: 10,
      });
    } catch (e: any) {
      const status = e?.status || 500;
      res.status(status).json({ message: e?.message || "Could not start voice session" });
    }
  });

  app.post("/api/voice-agent/token", supabaseAuth, async (req: any, res: Response) => {
    // Back-compat alias → same as start without credit gate (start is preferred).
    try {
      const user = await storage.getUser(req.userId);
      const displayName =
        [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
        user?.email ||
        "Student";
      const result = await createLenoryVoiceRoomToken({
        userId: req.userId,
        displayName,
        chatSessionId: String(req.body?.sessionId || "").trim() || null,
      });
      res.json(result);
    } catch (e: any) {
      res.status(e?.status || 500).json({ message: e?.message || "Token failed" });
    }
  });

  /** Meter LiveKit voice calls the same way as legacy voice heartbeat. */
  app.post("/api/voice-agent/heartbeat", supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      if (user?.email === REAL_ADMIN_EMAIL) {
        return res.json({ success: true, creditsDeducted: 0, newBalance: null, lowCredits: false });
      }
      const tier = (user as any)?.subscriptionTier || "free";
      const credits = await getOrCreateCredits(userId, tier);
      if (credits.balance < CREDITS_PER_10S) {
        return res.status(402).json({
          error: "INSUFFICIENT_CREDITS",
          balance: credits.balance,
          message: "Not enough credits to continue — voice call will end.",
        });
      }
      const newBalance = await deductCredits(userId, CREDITS_PER_10S);
      const lowCredits = (newBalance ?? 0) < 20;
      res.json({
        success: true,
        creditsDeducted: CREDITS_PER_10S,
        newBalance,
        lowCredits,
        provider: "livekit-assemblyai",
      });
    } catch {
      res.status(500).json({ message: "Heartbeat failed" });
    }
  });

  app.post("/api/voice-agent/end", supabaseAuth, async (_req: any, res: Response) => {
    res.json({ success: true });
  });

  app.post("/api/voice-agent/tools/memory-search", async (req: Request, res: Response) => {
    if (!voiceToolSecretOk(req)) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    const query = String((req.body as any)?.query || "").trim().slice(0, 500);
    if (!query) return res.status(400).json({ message: "query required" });
    res.json({
      summary: "Memory search bridge is configured.",
      result: null,
      query,
    });
  });
}
