/**
 * LENORY LiveKit voice-agent session tokens and server-to-server tool bridge.
 * Separate from Classroom LiveKit (server/classroom/livekit.ts).
 */
import type { Express, Request, Response } from "express";
import { supabaseAuth } from "./supabaseAuth";
import { liveKitConfigured } from "./classroom/livekit";
import { storage } from "./storage";

const VOICE_AGENT_NAME = "lenory-voice";

function voiceToolSecretOk(req: Request): boolean {
  const secret = process.env.LENORY_VOICE_TOOL_SECRET || "";
  if (!secret || secret.length < 16) return false;
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return token === secret;
}

export async function createLenoryVoiceRoomToken(opts: {
  userId: string;
  displayName: string;
}): Promise<{ token: string; url: string; roomName: string; agentName: string }> {
  const url = process.env.LIVEKIT_URL || "";
  const apiKey = process.env.LIVEKIT_API_KEY || "";
  const apiSecret = process.env.LIVEKIT_API_SECRET || "";
  if (!url || !apiKey || !apiSecret) {
    const err: any = new Error("LiveKit is not configured for LENORY voice.");
    err.status = 503;
    throw err;
  }

  let AccessToken: any;
  try {
    const mod: any = await import("livekit-server-sdk");
    AccessToken = mod.AccessToken || mod.default?.AccessToken;
  } catch (e: any) {
    const err: any = new Error(`livekit-server-sdk missing: ${e?.message || e}`);
    err.status = 503;
    throw err;
  }

  const roomName = `lenory-voice-${opts.userId.slice(0, 8)}-${Date.now().toString(36)}`;
  const at = new AccessToken(apiKey, apiSecret, {
    identity: `user-${opts.userId}`,
    name: opts.displayName || "Student",
    ttl: "1h",
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
    // Agent dispatch is handled by the worker listening for agent_name=lenory-voice
  });

  const token = await at.toJwt();
  return { token, url, roomName, agentName: VOICE_AGENT_NAME };
}

export function registerVoiceAgentRoutes(app: Express): void {
  app.get("/api/voice-agent/status", (_req: Request, res: Response) => {
    res.json({
      livekitConfigured: liveKitConfigured(),
      assemblyAiConfigured: !!process.env.ASSEMBLYAI_API_KEY,
      groqConfigured: !!process.env.GROQ_API_KEY,
      agentName: VOICE_AGENT_NAME,
      toolBridgeConfigured: !!(process.env.LENORY_VOICE_TOOL_SECRET && process.env.LENORY_VOICE_TOOL_SECRET.length >= 16),
    });
  });

  app.post("/api/voice-agent/token", supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!liveKitConfigured()) {
        return res.status(503).json({
          message: "LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.",
        });
      }
      if (!process.env.ASSEMBLYAI_API_KEY) {
        return res.status(503).json({
          message: "AssemblyAI is not configured. Set ASSEMBLYAI_API_KEY for the voice worker.",
        });
      }
      const user = await storage.getUser(req.userId);
      const displayName =
        [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
        user?.email ||
        "Student";
      const result = await createLenoryVoiceRoomToken({
        userId: req.userId,
        displayName,
      });
      res.json(result);
    } catch (e: any) {
      const status = e?.status || 500;
      res.status(status).json({ message: e?.message || "Could not create voice session token" });
    }
  });

  /** Server-to-server tool bridge used by the Python voice worker. */
  app.post("/api/voice-agent/tools/memory-search", async (req: Request, res: Response) => {
    if (!voiceToolSecretOk(req)) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    const query = String((req.body as any)?.query || "").trim().slice(0, 500);
    if (!query) return res.status(400).json({ message: "query required" });
    // Placeholder: safe stub until memory search is wired to a specific user context on the worker.
    res.json({
      summary: "Memory search bridge is configured. Pass a user-scoped token from the worker in a follow-up to return personal notes.",
      result: null,
      query,
    });
  });
}
