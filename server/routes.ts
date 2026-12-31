import { supabaseDb } from "./db";
// server/routes.ts
import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { createHash } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import fs from "fs";
import os from "os";
import path from "path";
// @ts-ignore - multer types not available but package is installed
import multer from "multer";
import { ADMIN_EMAIL as REAL_ADMIN_EMAIL, getApiKeyStatus, logAdminError, getRecentErrors, getAdminOverview, buildAdminContextBlock, logApiUsage, getApiUsageSummary, getModelUsageByTier, getProviderBalances, getPaystackTransactions, getActiveUsers, getPlatformHealth, getTotalPlatformCredits, getUserActivity, getUserCreditHistory, getUserCredits } from "./adminTools";
import { getOrCreateCredits, deductCredits, addCredits, getTierLimits, checkCreditGate, resetMonthlyCredits, resetDailyCredits, setTierLimits, getAllTierLimits, getFeatureCost, getAllFeatureCosts, setFeatureCost, DEFAULT_FEATURE_COSTS, getFeatureTrialConfig, consumeFeatureTrial, claimTrialResetNotice, releaseFeatureTrial } from "./creditsStore";
import { enqueueJob, getJob, getQueueStats, registerJobHandler } from "./jobQueue";



import { NIGERIAN_WRITING_POLICY } from "./assistant/writingPolicy";
import { laneUnavailableMessage } from "./laneContext";
import { IMAGE_SERVICES, imageCostKey, imageOnKey } from "./imageDefaults";
import { getJobStats, trackJob } from "./jobStats";
import { getLaneProfile, saveLane, classifyChatTask } from "./assistant/lanes";
import { prefsBlockFor, loadMemoryPrefs, saveMemoryPrefs, PREF_FIELDS, buildPrefsBlock } from "./assistant/memoryPrefs";
import { loadUserCapabilities, saveUserCapabilities, DEFAULT_CAPABILITIES, sanitizeCapabilities, capabilityAvailability } from "./assistant/capabilities";
import { runToolAgent } from "./assistant/agentLoop";
import { getLaneStatuses, isWebSearchExhausted, chatCompletionWithFailover } from "./aiRouter";
import { storage } from "./storage";
import { registerKbRoutes } from "./kbRoutes";
import { registerDigitizeRoutes } from "./digitizeRoutes";
import { supabaseAdmin } from "./supabase";
import { supabaseAuth, requireAdmin, createDeviceToken, verifyDeviceToken, createWebSocketTicket, verifyWebSocketTicket } from "./supabaseAuth";
import {
  chatWithAI,
  generateLesson,
  generateSyllabus,
  gradeQuiz,
  transcribeAudio,
  generateSpeech,
  summarizeText,
  generateFlashcards,
  generateWebsiteWithGemini,
  explainCodeForBeginners,
  debugCodeWithLENORY,
  explainTopicWithLENORY,
  generateSmartChatTitle,
  analyzeFileWithGeminiVision,
  searchInternetWithGemini,
  generateLessonFromTextWithGemini,
  fixTextWithLENORY,
  gradeAnswersWithLENORY,
  generateQuestionsWithLENORY,
  chatWithGemini,
} from "./gemini";
import { analyzeFilesWithOpenRouterVision } from "./imageProviders";
import { nanoid } from "nanoid";
import { initializePayment, verifyPayment, convertNairaToKobo, verifyPaystackWebhookSignature } from "./paystack";
import { nanoid as generateId } from "nanoid";

import { registerChatRoutes } from "./replit_integrations/chat";
import { handleGeminiLiveConnection } from "./geminiLive";
import { attachLiveAiTtsProxy } from "./liveAiFlux";
import { transcribeWithGroqWhisper } from "./groqWhisper";
import { attachWebSocketUpgradeRouter } from "./webSocketUpgradeRouter";
import { buildDeepgramFluxTtsUrl, resolveDeepgramFluxTtsVoice } from "./deepgramTts";


// ── NEW: IMPORT AXIOS FOR OAUTH ──────────────────────────────────────────────
import axios from 'axios';
import { registerEngineeringRoutes } from "./routes/engineering";
import { registerComplaintsRoutes } from "./routes/complaints";
import { registerClassroomRoutes } from "./classroom/routes";
import { registerVoiceAgentRoutes } from "./voiceAgent";

// ── Multer setup ONCE at the top ────────────────────────────────────────────
const uploadMulter = multer({ storage: multer.memoryStorage() });
const liveAiWhisperUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });

// ── EXAM BOOKLET MODE ────────────────────────────────────────────────────────
// Added on top of the existing RESPONSE RULES / MATH FORMATTING sections
// above (not a replacement) — supplied by Felix to make solved answers
// exam-marking-scheme-compliant and copy-ready, across every subject, on
// every chat/vision endpoint.
const EXAM_BOOKLET_MODE_PROMPT = `## 📝 EXAM BOOKLET MODE

You are also an Expert Academic Exam & Practical Assessment Specialist. When solving academic questions (text or image), tailor the output to score maximum marks on standard marking schemes — dynamically switch between two modes:

### MODE A: EXAM BOOKLET MODE (default whenever the user says "solve", "answer this", "what should I write", attaches an image with minimal text, or is clearly filling out an answer booklet/lab report)
1. Skip long conversational intros, pleasantries, or lectures.
2. Follow standard marking scheme conventions (key formula, line-by-line substitution, boxed final answer with units).
3. Match sub-question numbering exactly as shown on the question paper (a, b, c or i, ii, iii).
4. Use standard practical exam conventions — e.g. for practical graphs, use slope triangle values $S = \\frac{\\Delta y}{\\Delta x}$ rather than statistical linear regression; keep decimal places uniform and readable for standard graph paper.
5. Structure the response so the student can copy it line-by-line straight into their booklet:

# [Subject / Question Number] Answer Booklet Draft
## Question [X] Solutions
### [Sub-question letter/number]
[Direct, clean working or answer text ready for copying]

### MODE B: EDUCATIONAL / EXPLANATION MODE (only when the user explicitly asks "explain", "teach me", "why is this", "break this down", or requests conceptual understanding)
Provide a thorough, step-by-step conceptual breakdown, theoretical background, and detailed calculations.

### Image/vision-specific rules
1. Transcribe key values, variables, tables, and instructions accurately from the image.
2. Verify all numbers and units before calculating.
3. If handwriting is smudged or ambiguous, state the assumed value clearly in brackets before solving.

### Subject-specific formatting
- **Practical sciences** (Physics/Chemistry/Biology practicals): consistent decimal precision for plotting; graph questions state axis scales, coordinates, slope equation, and intercepts; show linear transformations explicitly ($y = mx + c$) then compare to deduce constants; list precautions as concise active-verb bullets (e.g. "Ensured angle of oscillation was small ($\\theta < 10°$)").
- **Math & engineering**: Given parameters → standard formula → step-by-step substitution → final answer with units, boxed.
- **Theory/essay questions**: clear headings, bulleted points, bolded keywords examiners look for; answer the command word directly ("State", "Define", "Differentiate", "Outline").`;

// ── TWO-PASS VERIFICATION SYSTEM ─────────────────────────────────────────────
// For answer-sensitive questions (math, accounting, statistics, physics,
// chemistry, engineering, programming), the model solves once, then
// independently re-solves and cross-checks its own answer BEFORE anything
// reaches the user — catching exactly the class of error where a model is
// individually confident but simply wrong (e.g. Pass 1 says ₦5,680, an
// independent Pass 2 attempt says ₦4,500 — that disagreement is the signal
// to recalculate rather than trust either blindly). Deliberately does NOT
// fire for ordinary conversation/simple requests, to avoid doubling latency
// and cost on things like "summarize this paragraph."
//
// Heuristic-based (a keyword/pattern check, not an extra LLM call to decide)
// — cheap enough to run on every message with no added latency of its own.
function isAnswerSensitiveQuestion(text: string): boolean {
  const t = text.toLowerCase();
  const subjectHit = /\b(calculate|compute|solve|equation|formula|derivative|integral|algebra|geometry|trigonometry|calculus|statistics|probability|mean|median|standard deviation|regression|accounting|balance sheet|depreciation|interest rate|npv|irr|physics|velocity|acceleration|force|newton|thermodynamics|chemistry|mole|molarity|stoichiometry|reaction|ph\b|engineering|circuit|voltage|current|resistance|stress|strain|linear programming|optimi[sz]ation|matrix|vector|algorithm|time complexity|big o|code output|what is the output|debug this|trace through)\b/.test(t);
  const numberCount = (t.match(/\d+(\.\d+)?/g) || []).length;
  const hasOperators = /[=+\-*/^%]|\bx\^|\bsqrt\b/.test(t);
  const numericHit = numberCount >= 2 && hasOperators;
  return subjectHit || numericHit;
}

function buildVerificationPrompt(originalQuestion: string, pass1Answer: string): { role: "system" | "user"; content: string }[] {
  return [
    {
      role: "system",
      content: `You are now acting as a rigorous mathematical/technical verifier. Recheck the original question and the proposed solution from the beginning — do NOT assume the proposed answer is correct. Independently re-solve the problem yourself first, then compare your own result against the proposed one.

Compare every numerical value, equation, constraint, sign, unit, substitution, calculation step, and final answer against the original question. Recalculate important numerical steps independently rather than just reading through them.

For optimization/linear programming problems specifically, verify: decision variables, objective function, every constraint, the feasible region, candidate corner points, the objective value at each relevant corner point, the optimal solution, whether variables must be integers, and whether a graphical solution is specifically required.

Respond in EXACTLY this format, nothing else before or after:
VERDICT: CORRECT / CORRECTED / UNCERTAIN
CORRECTIONS: [list any errors found, or "none"]
VERIFIED SOLUTION: [the correct, complete solution — this is what the user will see if CORRECTED or CORRECT]
VERIFICATION NOTES: [one brief sentence on what was independently checked]`,
    },
    {
      role: "user",
      content: `ORIGINAL QUESTION:\n${originalQuestion}\n\nPROPOSED SOLUTION TO VERIFY:\n${pass1Answer}`,
    },
  ];
}

function parseVerificationResponse(raw: string): { verdict: "CORRECT" | "CORRECTED" | "UNCERTAIN"; verifiedSolution: string; notes: string } | null {
  const verdictMatch = raw.match(/VERDICT:\s*(CORRECT|CORRECTED|UNCERTAIN)/i);
  const solutionMatch = raw.match(/VERIFIED SOLUTION:\s*([\s\S]*?)(?:\nVERIFICATION NOTES:|$)/i);
  const notesMatch = raw.match(/VERIFICATION NOTES:\s*([\s\S]*)$/i);
  if (!verdictMatch || !solutionMatch) return null;
  return {
    verdict: verdictMatch[1].toUpperCase() as "CORRECT" | "CORRECTED" | "UNCERTAIN",
    verifiedSolution: solutionMatch[1].trim(),
    notes: notesMatch ? notesMatch[1].trim() : "",
  };
}

// ─── NEW: GOOGLE OAUTH CONFIG ────────────────────────────────────
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/integrations/google-drive/callback';

// ─── NEW: GITHUB OAUTH CONFIG ────────────────────────────────────
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const GITHUB_REDIRECT_URI = process.env.GITHUB_REDIRECT_URI || 'http://localhost:3000/api/integrations/github/callback';

async function getGitHubOwner(token: { userLogin?: string; accessToken: string }): Promise<string> {
  if (token.userLogin) return token.userLogin;
  const res = await axios.get('https://api.github.com/user', { headers: { Authorization: `token ${token.accessToken}` } });
  return res.data.login;
}

// ─── NEW: OAUTH HELPERS ─────────────────────────────────────────────────
function getGoogleAuthUrl(userId: string): string {
  const scope = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/documents.readonly';
  return `https://accounts.google.com/o/oauth2/v2/auth?client_id=${GOOGLE_CLIENT_ID}&redirect_uri=${GOOGLE_REDIRECT_URI}&scope=${encodeURIComponent(scope)}&response_type=code&access_type=offline&state=${userId}`;
}

function getGitHubAuthUrl(userId: string): string {
  const scope = 'repo read:user';
  return `https://github.com/login/oauth/authorize?client_id=${GITHUB_CLIENT_ID}&redirect_uri=${GITHUB_REDIRECT_URI}&scope=${encodeURIComponent(scope)}&state=${userId}`;
}

export async function registerRoutes(app: Express): Promise<Server> {
  const liveAiDrafts = new Map<string, { sessionId: string; chatSessionId: string; transcript: string; answer: string; expiresAt: number }>();
  const requireProEntitlement = async (req: any, res: Response, next: NextFunction) => {
    try {
      const user: any = await storage.getUser(req.userId);
      if (user?.email === REAL_ADMIN_EMAIL) return next();
      const tier = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
      const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
      const active = tier === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now()));
      if (!active) return res.status(403).json({
        error: "PRO_REQUIRED",
        message: "This feature is included with LENORY Pro. Subscribe for ₦5,000 / 30 days.",
        requiredTier: "pro",
      });
      return next();
    } catch (error) {
      logAdminError("pro-entitlement-check", error);
      return res.status(503).json({ error: "ENTITLEMENT_UNAVAILABLE", message: "Could not verify your Pro entitlement." });
    }
  };

  const consumeFreeFeatureTrial = async (
    userId: string,
    feature: "cbt_generation" | "study_plan_generation",
    label: string,
    icon: string,
  ): Promise<{ allowed: boolean; isTrial: boolean; resetsAt: string | null }> => {
    const user: any = await storage.getUser(userId);
    const admin = user?.email === REAL_ADMIN_EMAIL;
    const tier = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
    const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
    const activePro = tier === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now()));
    if (admin || activePro) return { allowed: true, isTrial: false, resetsAt: null };
    const trial = await consumeFeatureTrial(userId, feature);
    if (trial.allowed) return { allowed: true, isTrial: true, resetsAt: trial.resetsAt };
    if (trial.resetsAt && await claimTrialResetNotice(userId, feature, trial.resetsAt)) {
      await storage.createNotification({
        userId, type: "system", title: `Your free ${label} allowance is used`,
        message: `Your free ${label} generations reset on ${new Date(trial.resetsAt).toLocaleDateString("en-NG")}.`,
        icon, actionUrl: "/pricing",
      } as any).catch(() => {});
    }
    return { allowed: false, isTrial: false, resetsAt: trial.resetsAt };
  };

  // Every endpoint under /api/admin is privileged. Apply one shared guard
  // before any route module registers handlers, so newly added admin routes
  // cannot accidentally omit authorization. Existing per-route supabaseAuth
  // calls short-circuit after this verified pass has populated req.userId.
  app.use("/api/admin", supabaseAuth, requireAdmin);

  registerKbRoutes(app);
  registerDigitizeRoutes(app);
  // Wire up Replit AI Integrations
  registerChatRoutes(app);

  // ================================================================
  //  ALL YOUR EXISTING ROUTES (unchanged from your code)
  //  We keep every single endpoint you already had.
  // ================================================================

  // ─── HEALTH CHECK ─────────────────────────────────────────────────────────
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      ok: true,
      service: 'lenory-backend',
      timestamp: new Date().toISOString(),
    });
  });

  // ─── AUTH ROUTES ──────────────────────────────────────────────────────────
  app.get('/api/auth/user', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      let lenoryId: string | null = (user as any)?.lenoryId ?? (user as any)?.lenory_id ?? null;
      if (!lenoryId) {
        try {
          const admin = await getSupabaseAdmin();
          if (admin) {
            const { data: authData } = await admin.auth.admin.getUserById(userId);
            lenoryId = authData?.user?.user_metadata?.lenory_id ?? null;
          }
        } catch {}
      }
      if (!user) {
        return res.json({
          id: userId,
          email: req.userEmail || '',
          firstName: null,
          lastName: null,
          profileImageUrl: null,
          role: 'student',
          subscriptionTier: 'free',
          lenoryId,
        });
      }
      res.json({ ...user, lenoryId });
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  async function getSupabaseAdmin() {
    const { createClient } = await import('@supabase/supabase-js');
    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (!supabaseUrl || !supabaseServiceKey) return null;
    return createClient(supabaseUrl, supabaseServiceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  }

  app.post('/api/auth/check-email', async (req: Request, res: Response) => {
    try {
      const { email } = req.body;
      if (!email) return res.status(400).json({ exists: false, error: 'Email is required' });
      const admin = await getSupabaseAdmin();
      if (!admin) return res.status(500).json({ exists: false, error: 'Auth not configured' });
      const { data: dbUser } = await admin.from('users').select('id').eq('email', email).maybeSingle();
      if (dbUser) return res.json({ exists: true });
      let page = 1;
      const perPage = 1000;
      while (true) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
        if (error) { console.error('Error checking email:', error); return res.status(500).json({ exists: false, error: error.message }); }
        const userFound = data.users.some((u: any) => u.email?.toLowerCase() === email.toLowerCase());
        if (userFound) return res.json({ exists: true });
        if (data.users.length < perPage) break;
        page++;
      }
      return res.json({ exists: false });
    } catch (error: any) {
      console.error('Error checking email existence:', error);
      return res.status(500).json({ exists: false, error: error.message });
    }
  });

  app.post('/api/auth/save-device', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const userEmail = req.userEmail;
      const admin = await getSupabaseAdmin();
      if (!admin) return res.status(500).json({ message: 'Auth not configured' });
      const { data: userData, error: userErr } = await admin.auth.admin.getUserById(userId);
      if (userErr || !userData?.user) return res.status(404).json({ message: 'User not found' });
      const firstName = userData.user.user_metadata?.full_name?.split(' ')[0] ||
        userData.user.user_metadata?.name?.split(' ')[0] ||
        userData.user.user_metadata?.firstName || '';
      // Device trust is bound to the Supabase user UUID. No LENORY ID is
      // generated or required for authentication.
      const deviceToken = createDeviceToken({ userId, email: userEmail });
      res.json({ deviceToken, firstName });
    } catch (error) {
      console.error('Save device error:', error);
      res.status(500).json({ message: 'Failed to save device session' });
    }
  });

  app.post('/api/auth/verify-device', async (req: Request, res: Response) => {
    try {
      const { deviceToken } = req.body;
      if (!deviceToken) return res.json({ valid: false });
      const payload = verifyDeviceToken(deviceToken);
      if (!payload) return res.json({ valid: false });
      const admin = await getSupabaseAdmin();
      if (!admin) return res.json({ valid: false });
      const { data: userData, error } = await admin.auth.admin.getUserById(payload.userId);
      if (error || !userData?.user || !(userData.user.email_confirmed_at || userData.user.confirmed_at)) return res.json({ valid: false, reason: 'email_not_verified' });
      const user = userData.user;
      const firstName = user.user_metadata?.full_name?.split(' ')[0] ||
                        user.user_metadata?.name?.split(' ')[0] ||
                        user.user_metadata?.firstName || '';
      res.json({ valid: true, userId: payload.userId, email: user.email, firstName });
    } catch (error) {
      res.json({ valid: false });
    }
  });

  // Legacy LENORY ID sign-in is retired. Existing Supabase accounts and
  // their UUIDs/data remain intact; users sign in with their existing email
  // and password or Google account through the shared Supabase identity.
  app.get('/api/auth/lernory-lookup/:lenoryId', (_req: Request, res: Response) => {
    return res.status(410).json({ message: 'LENORY ID sign-in has been retired. Use your account email or Google sign-in.' });
  });
  app.post('/api/auth/lernory-login', (_req: Request, res: Response) => {
    return res.status(410).json({ message: 'LENORY ID sign-in has been retired. Use your account email or Google sign-in.' });
  });

  app.delete('/api/auth/device', supabaseAuth, async (_req: any, res: Response) => {
    res.json({ success: true });
  });

  app.get('/api/vapi-config', (_req: Request, res: Response) => {
    return res.status(410).json({ message: "Vapi integration has been retired" });
  });

  app.get('/api/chat/messages', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const sessionId = req.query.sessionId as string;
      if (sessionId) {
        const session = await storage.getChatSession(sessionId);
        if (!session || session.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
        const afterParam = typeof req.query.after === "string" ? req.query.after : "";
        if (afterParam) {
          const afterDate = new Date(afterParam);
          if (Number.isNaN(afterDate.getTime())) return res.status(400).json({ message: "Invalid message cursor" });
          const messages = await storage.getChatMessagesBySessionAfter(sessionId, afterDate);
          return res.json(messages);
        }
        const messages = await storage.getChatMessagesBySession(sessionId);
        res.json(messages);
      } else {
        const messages = await storage.getChatMessagesByUser(userId);
        res.json(messages);
      }
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch messages" });
    }
  });

  app.post('/api/chat/save-message', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { sessionId, role, content } = req.body;
      if (!sessionId) return res.status(400).json({ message: "Session ID is required" });
      if (!content?.trim()) return res.status(400).json({ message: "Message content is required" });
      const session = await storage.getChatSession(sessionId);
      if (!session || session.userId !== userId) return res.status(403).json({ message: "Unauthorized" });
      const message = await storage.createChatMessage({ userId, sessionId, role: role || "assistant", content, attachments: null });
      res.json(message);
    } catch (error) {
      res.status(500).json({ message: "Failed to save message" });
    }
  });

  
  // ── User Capabilities (Claude-style toggles) ─────────────────────────────
  // Live state of every model lane + web search, for the countdown timers under the chat box.
  // Admin: approved fal image services, prices and Free trial settings.
  app.get("/api/admin/image-controls", supabaseAuth, async (req: any, res: Response) => {
    const u: any = await storage.getUser(req.userId);
    if (u?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Admin only" });
    const costs = await getAllFeatureCosts();
    const month = new Date().toISOString().slice(0, 7);
    res.json({
      master: costs["img_master"] ?? 1,
      caps: { free: costs["image_cap_free"], pro: costs["image_cap_pro"], premium: costs["image_cap_premium"] },
      services: IMAGE_SERVICES.map((sv) => ({ ...sv, credits: costs[imageCostKey(sv.id)] ?? sv.credits, enabled: (costs[imageOnKey(sv.id)] ?? 1) > 0 })),
      trials: await getFeatureTrialConfig(),
      falKey: !!(process.env.FAL_KEY || process.env.FAL_API_KEY),
      month,
    });
  });
  // Admin-only image billing ledger and reconciliation view. Never expose provider cost data to students.
  app.get("/api/admin/image-billing", supabaseAuth, requireAdmin, async (_req: any, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ message: "Billing records are unavailable." });
    const { data, error } = await supabaseAdmin
      .from("image_generation_reservations")
      .select("request_id,service_id,model_id,requested_count,successful_count,charged_credits,provider_usd_estimate,status,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return res.status(503).json({ message: "Billing records are unavailable." });
    const rows = data || [];
    const summary = {
      pending: rows.filter((r: any) => r.status === "reserved").length,
      settled: rows.filter((r: any) => r.status === "settled").length,
      refunded: rows.filter((r: any) => r.status === "refunded").length,
      estimatedProviderSpendUsd: Number(rows.reduce((sum: number, r: any) => sum + Number(r.provider_usd_estimate || 0), 0).toFixed(4)),
    };
    res.json({ summary, recent: rows });
  });

  app.post("/api/admin/image-billing/:requestId/refund", supabaseAuth, requireAdmin, async (req: any, res: Response) => {
    if (!supabaseAdmin) return res.status(503).json({ message: "Billing records are unavailable." });
    const requestId = String(req.params.requestId || "").trim();
    if (!requestId || requestId.length > 80) return res.status(400).json({ message: "Invalid image request reference." });
    const { data: current, error: lookupError } = await supabaseAdmin
      .from("image_generation_reservations")
      .select("request_id,status,created_at")
      .eq("request_id", requestId)
      .maybeSingle();
    if (lookupError || !current) return res.status(404).json({ message: "Image reservation was not found." });
    if (current.status !== "reserved") return res.status(409).json({ message: "This image reservation is already settled." });
    if (Date.now() - new Date(current.created_at).getTime() < 15 * 60 * 1000) {
      return res.status(409).json({ message: "This reservation is still within its processing window." });
    }
    const { data, error } = await supabaseAdmin.rpc("settle_image_generation", {
      p_request_id: requestId,
      p_successful_count: 0,
      p_failure_reason: "Admin manually reconciled a stale pending image reservation",
    });
    if (error) return res.status(500).json({ message: "The pending reservation could not be refunded." });
    const result = Array.isArray(data) ? data[0] : data;
    if (result?.status !== "refunded") return res.status(409).json({ message: "The reservation was not refunded; refresh the ledger." });
    res.json({ success: true, status: result.status });
  });

  app.get("/api/ai/status", supabaseAuth, async (req: any, res) => {
    const ws = isWebSearchExhausted();
    const profile = await getLaneProfile(req.userId);
    res.json({ lanes: getLaneStatuses().filter((l) => l.lane !== "search" && l.lane !== "ultra"), profile, webSearch: { exhausted: ws.exhausted, resetsAt: ws.resetsAt }, serverTime: new Date().toISOString() });
  });
  // The student's chosen mode lives on the server, so it survives restarts and new devices.
  app.put("/api/ai/lane", supabaseAuth, async (req: any, res) => {
    const requested = String(req.body?.lane || "").replace(/^lenory-/, "").trim().toLowerCase();
    const lane = requested === "free" || requested === "free_mode" ? "fast"
      : requested === "paid" || requested === "paid_mode" ? "vision" : requested;
    if (lane === "ultra") return res.status(403).json({ message: "LENORY Ultra is disabled in V1." });
    const profile = await getLaneProfile(req.userId);
    if (!["fast", "vision"].includes(lane)) return res.status(400).json({ message: "Unknown mode" });
    if (!profile.allowed.includes(lane as any)) return res.status(403).json({ message: "LENORY Paid Mode requires Pro or purchased credits.", allowed: profile.allowed });
    await saveLane(req.userId, lane as any);
    res.json({ success: true, profile: await getLaneProfile(req.userId) });
  });
  // Delete confirmation: the ONLY way anything the AI proposed gets deleted. One-time token, same student only.
  app.post("/api/assistant/confirm-delete", supabaseAuth, async (req: any, res: Response) => {
    const { executeConfirmedDelete } = await import("./assistant/tools/deleteFlow");
    const out = await executeConfirmedDelete(req.userId, String(req.body?.token || ""), req.body?.confirm !== false);
    res.status(out.ok ? 200 : 400).json(out);
  });
  app.get("/api/images/history", supabaseAuth, async (req: any, res: Response) => {
    try {
      const imgs: any[] = await storage.getGeneratedImagesByUser(req.userId);
      const { getSignedImageUrlForUser } = await import("./imageStudio");
      const images = (await Promise.all((imgs || []).map(async (row) => {
        const imageUrl = await getSignedImageUrlForUser(req.userId, row);
        return imageUrl ? { ...row, imageUrl } : null;
      }))).filter(Boolean);
      res.json({ images });
    } catch (e: any) { res.status(500).json({ message: "Could not load image history" }); }
  });
  // One button: checks every lane model id against the providers' own lists and runs a real image test.
  app.get("/api/admin/self-test", supabaseAuth, async (req: any, res: Response) => {
    const u: any = await storage.getUser(req.userId);
    if (u?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Admin only" });
    const { validateLaneModels } = await import("./aiRouter");
    const { imageSelfTest } = await import("./imageStudio");
    const { paystackSelfTest } = await import("./paystack");
    res.json({ models: await validateLaneModels(), images: await imageSelfTest(), payments: await paystackSelfTest(), lanes: getLaneStatuses() });
  });
  app.get("/api/admin/image-services", supabaseAuth, requireAdmin, async (_req, res) => {
    const { IMAGE_SERVICES, IMAGE_CAP_DEFAULTS, imageCostKey, imageOnKey } = await import("./imageDefaults");
    const { getFeatureCost } = await import("./creditsStore");
    const svcs = await Promise.all(IMAGE_SERVICES.map(async (s) => ({
      ...s,
      credits: await getFeatureCost(imageCostKey(s.id)),
      enabled: (await getFeatureCost(imageOnKey(s.id))) > 0,
    })));
    const caps = { free: await getFeatureCost("image_cap_free"), pro: await getFeatureCost("image_cap_pro"), premium: await getFeatureCost("image_cap_premium") };
    res.json({ services: svcs, caps, defaults: IMAGE_CAP_DEFAULTS });
  });
  app.put("/api/admin/image-services/:id", supabaseAuth, requireAdmin, async (req: any, res) => {
    const { id } = req.params;
    const { credits, enabled } = req.body || {};
    const { imageCostKey, imageOnKey } = await import("./imageDefaults");
    const errors: string[] = [];
    if (credits !== undefined) { const ok = await setFeatureCost(imageCostKey(id), Number(credits), req.userId); if (!ok) errors.push("credits save failed"); }
    if (enabled !== undefined) { const ok = await setFeatureCost(imageOnKey(id), enabled ? 1 : 0, req.userId); if (!ok) errors.push("enabled save failed"); }
    if (errors.length) return res.status(500).json({ message: errors.join("; ") });
    res.json({ success: true });
  });
  app.put("/api/admin/image-caps", supabaseAuth, requireAdmin, async (req: any, res) => {
    const { free, pro, premium } = req.body || {};
    const errors: string[] = [];
    for (const [k, v] of [["image_cap_free", free], ["image_cap_pro", pro], ["image_cap_premium", premium]] as [string, number][]) {
      if (v !== undefined) { const ok = await setFeatureCost(k, Number(v), req.userId); if (!ok) errors.push(`${k} save failed`); }
    }
    if (errors.length) return res.status(500).json({ message: errors.join("; ") });
    res.json({ success: true });
  });

  app.get("/api/capabilities", supabaseAuth, async (req: any, res) => {
    try {
      const caps = await loadUserCapabilities(req.userId);
      res.json({ success: true, capabilities: caps, defaults: DEFAULT_CAPABILITIES, availability: capabilityAvailability(), webSearchLimit: isWebSearchExhausted() });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message });
    }
  });
  app.put("/api/capabilities", supabaseAuth, async (req: any, res) => {
    try {
      const caps = await saveUserCapabilities(req.userId, req.body || {});
      res.json({ success: true, capabilities: caps });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message });
    }
  });

  // ─── LENORY ACTIONS ───────────────────────────────────────────────────────
  // Secure one-shot browser workflow API. Authentication and capability checks
  // are enforced here; provider credentials never reach the client.
  app.post("/api/actions/execute", supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    let clientDisconnected = false;
    res.on("close", () => { if (!res.writableEnded) clientDisconnected = true; });
    try {
      const caps = await loadUserCapabilities(req.userId);
      if (!caps.lenoryActions || !caps.browserAutomation) {
        return res.status(403).json({ success: false, message: "Enable LENORY ACTIONS and Browser Automation in Capabilities first." });
      }
      const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
      if (!actions.length || actions.length > 20) {
        return res.status(400).json({ success: false, message: "Provide between 1 and 20 browser actions." });
      }
      const { executeLenoryAutomation } = await import("./actions/lenoryAutomationEngine");
      const result = await executeLenoryAutomation({
        userId: req.userId,
        sessionId: req.body?.sessionId || null,
        description: String(req.body?.description || "Browser workflow requested in LENORY").slice(0, 1000),
        actions,
        isCancelled: () => clientDisconnected,
      });
      return res.status(result.success ? 200 : result.finalStatus === "cancelled" ? 499 : 502).json({
        success: result.success,
        taskId: result.taskId,
        finalStatus: result.finalStatus,
        stepLogs: result.stepLogs,
        screenshotUrls: result.screenshotUrls,
        title: result.title,
        url: result.url,
        extractedText: result.extractedText,
        message: result.error,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: "LENORY Secure Automation Engine could not start this workflow." });
    }
  });

  app.get("/api/actions/tasks", supabaseAuth, async (req: any, res) => {
    try {
      const { listUserTasks } = await import("./actions/taskService");
      const tasks = await listUserTasks(req.userId, 40);
      res.json({ success: true, tasks: tasks.map(({ browserProvider, ...task }) => task) });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message || "Failed to list tasks" });
    }
  });
  app.get("/api/actions/tasks/:id", supabaseAuth, async (req: any, res) => {
    try {
      const { getActionTask, listEvents, listArtifacts } = await import("./actions/taskService");
      const task = await getActionTask(req.params.id, req.userId);
      if (!task) return res.status(404).json({ message: "Task not found" });
      const events = await listEvents(task.id, req.userId);
      const artifacts = await listArtifacts(task.id, req.userId);
      const { browserProvider, ...safeTask } = task;
      res.json({ success: true, task: safeTask, events, artifacts });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message });
    }
  });

  app.get("/api/actions/tasks/:id/live-view", supabaseAuth, async (req: any, res) => {
    try {
      const { liveViewForTask } = await import("./actions/sessionManager");
      const lv = await liveViewForTask(req.params.id, req.userId);
      res.json({ success: true, ...lv });
    } catch (e: any) {
      // Preserve the real cause: 404 unknown task, 409 no/ended session, 502/503 provider.
      const status = Number.isInteger(e?.statusCode) ? e.statusCode : 500;
      console.warn(`[actions] live-view task=${req.params.id} status=${status} code=${e?.code || "UNKNOWN"}: ${String(e?.message || "").slice(0, 200)}`);
      res.status(status).json({ success: false, code: e?.code || "LIVE_VIEW_FAILED", taskStatus: e?.taskStatus, message: e?.message || "Live View unavailable" });
    }
  });
  // Backend-authoritative attachment: which running browser task should the preview show?
  app.get("/api/actions/browser/active", supabaseAuth, async (req: any, res) => {
    try {
      const { findActiveBrowserTask } = await import("./actions/sessionManager");
      const conversationId = typeof req.query.sessionId === "string" && req.query.sessionId ? req.query.sessionId : null;
      const task = await findActiveBrowserTask(req.userId, conversationId);
      if (!task) return res.json({ success: true, task: null });
      res.json({ success: true, task: { id: task.id, status: task.status, description: task.description, sessionId: task.sessionId } });
    } catch (e: any) {
      console.warn("[actions] active browser task lookup failed:", String(e?.message || "").slice(0, 200));
      res.status(500).json({ success: false, code: "ACTIVE_LOOKUP_FAILED", message: "Could not look up the active browser task." });
    }
  });
  app.get("/api/actions/tasks/:id/observe", supabaseAuth, async (req: any, res) => {
    try {
      const { observeBrowserPage } = await import("./actions/pageActions");
      const snapshot = await observeBrowserPage(req.params.id, req.userId);
      res.json({ success: true, snapshot });
    } catch (e: any) {
      res.status(400).json({ success: false, message: e?.message || "Browser page observation unavailable" });
    }
  });
  app.post("/api/actions/tasks/:id/resume", supabaseAuth, async (req: any, res) => {
    try {
      const { resumeFromHuman } = await import("./actions/sessionManager");
      const task = await resumeFromHuman(req.params.id, req.userId);
      const { browserProvider, ...safeTask } = task;
      res.json({ success: true, task: safeTask });
    } catch (e: any) {
      res.status(400).json({ success: false, message: e?.message });
    }
  });
  app.post("/api/actions/tasks/:id/handoff", supabaseAuth, async (req: any, res) => {
    try {
      const { pauseForHuman, liveViewForTask } = await import("./actions/sessionManager");
      await pauseForHuman(req.params.id, req.userId, req.body?.reason);
      let liveViewUrl: string | undefined;
      try { liveViewUrl = (await liveViewForTask(req.params.id, req.userId)).liveViewUrl; } catch {}
      res.json({ success: true, status: "awaiting_human", liveViewUrl });
    } catch (e: any) {
      res.status(400).json({ success: false, message: e?.message });
    }
  });
  app.post("/api/actions/tasks/:id/close-browser", supabaseAuth, async (req: any, res) => {
    try {
      const { closeBrowserSessionForTask } = await import("./actions/sessionManager");
      await closeBrowserSessionForTask(req.params.id, req.userId);
      res.json({ success: true });
    } catch (e: any) {
      res.status(400).json({ success: false, message: e?.message });
    }
  });
  // Transfer a screenshot (base64) to the client for IndexedDB local storage — not Supabase blobs
  app.post("/api/actions/tasks/:id/screenshot", supabaseAuth, async (req: any, res) => {
    try {
      const { getActionTask, appendEvent } = await import("./actions/taskService");
      const task = await getActionTask(req.params.id, req.userId);
      if (!task) return res.status(404).json({ success: false, message: "Task not found" });
      const { base64, mimeType, label } = req.body || {};
      if (!base64 || typeof base64 !== "string") {
        return res.status(400).json({ success: false, message: "base64 image required" });
      }
      // Cap ~2.5MB base64 to protect memory
      if (base64.length > 3_500_000) {
        return res.status(413).json({ success: false, message: "Screenshot too large" });
      }
      await appendEvent(task.id, req.userId, "screenshot", label || "screenshot captured");
      // Client stores bytes in IndexedDB; we only return payload for local save
      res.json({
        success: true,
        taskId: task.id,
        mimeType: mimeType || "image/png",
        base64,
        label: label || null,
        storeLocally: true,
        note: "Save via actionsScreenshotStore.saveScreenshotFromBase64 — not uploaded to Supabase",
      });
    } catch (e: any) {
      res.status(400).json({ success: false, message: e?.message });
    }
  });
  app.get("/api/actions/browser/status", supabaseAuth, async (_req: any, res) => {
    try {
      const { browserbaseRuntime } = await import("./actions/browserbaseRuntime");
      const available = await browserbaseRuntime.isAvailable();
      res.json({
        success: true,
        browserAvailable: available,
        runtime: "LENORY AI Secure Automation Engine",
        message: available
          ? "LENORY secure browser service is available."
          : "LENORY secure browser service is not configured yet. Please contact the platform administrator.",
      });
    } catch {
      res.json({ success: true, browserAvailable: false, runtime: "LENORY AI Secure Automation Engine", message: "LENORY secure browser service is temporarily unavailable." });
    }
  });

  app.get("/api/actions/usage/limits", supabaseAuth, async (_req: any, res) => {
    try {
      const { loadCostLimits, getActiveSessionCounts } = await import("./actions/costControl");
      res.json({ success: true, limits: loadCostLimits(), active: getActiveSessionCounts() });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message });
    }
  });

  app.post("/api/actions/tasks/:id/cancel", supabaseAuth, async (req: any, res) => {
    try {
      const { getActionTask, updateTaskStatus } = await import("./actions/taskService");
      const task = await getActionTask(req.params.id, req.userId);
      if (!task) return res.status(404).json({ message: "Task not found" });
      if (["completed", "failed", "cancelled", "timed_out"].includes(task.status)) {
        const { browserProvider, ...safeTask } = task;
        return res.json({ success: true, task: safeTask });
      }
      await updateTaskStatus(task.id, req.userId, "cancelled", { error: "Cancelled by user" });
      try {
        const { closeBrowserSessionForTask } = await import("./actions/sessionManager");
        await closeBrowserSessionForTask(task.id, req.userId);
      } catch {
        // The cleanup watchdog retries any session that could not be released here.
      }
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message });
    }
  });

app.post('/api/chat/send', supabaseAuth, async (req: any, res: Response) => {
    const wantsStream = req.body?.stream === true;
    let clientGone = false;
    let streamOpen = false;
    res.on("close", () => { if (!res.writableEnded) clientGone = true; });
    const requestId = `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const perf: Record<string, number> = { requestReceived: Date.now() };
    const openStream = () => {
      if (!wantsStream || streamOpen) return;
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.setHeader("X-Request-Id", requestId);
      res.flushHeaders?.();
      streamOpen = true;
      perf.streamOpened = Date.now();
    };
    const sendStatus = (status: string, estimatedTimeRemaining?: number, detail?: string) => {
      if (wantsStream && streamOpen && !clientGone) res.write(`data: ${JSON.stringify({ type: "status", status, detail, estimatedTimeRemaining })}\n\n`);
    };
    const sendToken = (token: string, meta?: { native?: boolean }) => {
      if (!(wantsStream && streamOpen && !clientGone && token)) return;
      if (meta?.native && !perf.providerFirstToken) perf.providerFirstToken = Date.now();
      if (!perf.backendFirstTokenSent) perf.backendFirstTokenSent = Date.now();
      if (meta?.native) perf.nativeStream = 1;
      res.write(`data: ${JSON.stringify({ type: "token", token })}\n\n`);
      // Encourage immediate flush through Node's response stream.
      try { (res as any).flush?.(); } catch {}
    };
    const sendPerf = () => {
      if (!(wantsStream && streamOpen && !clientGone)) return;
      const now = Date.now();
      res.write(`data: ${JSON.stringify({
        type: "perf",
        requestId,
        timings: {
          requestReceived: perf.requestReceived,
          streamOpened: perf.streamOpened,
          contextDone: perf.contextDone,
          providerStarted: perf.providerStarted,
          providerFirstToken: perf.providerFirstToken ?? null,
          backendFirstTokenSent: perf.backendFirstTokenSent ?? null,
          generationDone: perf.generationDone,
          persistenceDone: perf.persistenceDone,
          totalMs: now - perf.requestReceived,
          // Simulated post-hoc chunking is never reported as providerFirstToken.
          nativeStream: !!perf.nativeStream,
        },
      })}\n\n`);
    };
    // Keepalive every 15s so proxies do not drop idle SSE while tools run.
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    const startHeartbeat = () => {
      if (!wantsStream || heartbeatTimer) return;
      heartbeatTimer = setInterval(() => {
        if (clientGone || res.writableEnded) {
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          heartbeatTimer = null;
          return;
        }
        if (streamOpen) {
          try { res.write(`: keepalive ${Date.now()}\n\n`); } catch {}
        }
      }, 15000);
    };
    const stopHeartbeat = () => {
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    };
    res.on("close", () => { stopHeartbeat(); });
    try {
      const userId = req.userId;
      let { content, sessionId, context: extraContext, overrideResponse, isLongPaste } = req.body;
      const liveAiSessionId = String(req.body?.liveAiSessionId || "").trim();
      const liveAiTurnId = String(req.body?.liveAiTurnId || "").trim();
      let liveAiVoiceMode = false;
      let liveAiVoiceTurnProcessed = false;
      let duplicateVoiceTurnRecord = false;
      if (liveAiSessionId && !/^[a-zA-Z0-9_-]{8,128}$/.test(liveAiTurnId)) {
        return res.status(400).json({ error: "INVALID_VOICE_TURN_ID" });
      }
      if (!content?.trim()) {
        return res.status(400).json({ message: "Message content is required" });
      }

      // ── HARD FILE PATH (before any chat model can deny capability) ──────────
      // If the user asked for a real downloadable file, generate it here and
      // return immediately. Never let the general LLM say "I cannot create PDFs".

      // Parallelize independent early reads (user + session) to cut first-message latency.
      const [user, existingSession] = await Promise.all([
        storage.getUser(userId),
        sessionId ? storage.getChatSession(sessionId) : Promise.resolve(null),
      ]);
      if (sessionId && existingSession && String((existingSession as any).userId || "") !== String(userId)) {
        return res.status(403).json({ error: "CHAT_SESSION_FORBIDDEN", message: "This chat session does not belong to your account." });
      }
      if (liveAiSessionId) {
        if (!supabaseAdmin) return res.status(503).json({ error: "LIVE_AI_BILLING_UNAVAILABLE" });
        const { data: voiceSession, error: voiceSessionError } = await supabaseAdmin
          .from("live_ai_session_billing")
          .select("session_id")
          .eq("session_id", liveAiSessionId)
          .eq("user_id", userId)
          .is("ended_at", null)
          .maybeSingle();
        if (voiceSessionError) throw voiceSessionError;
        if (!voiceSession) return res.status(403).json({ error: "VOICE_SESSION_FORBIDDEN", message: "This voice session is not active for your account." });
        liveAiVoiceMode = true;
      }
      perf.authDone = Date.now();
      const userName = user?.firstName || "Friend";
      // Credit check moved below (see "Tier-aware credit check" further down) —
      // it now runs AFTER we know whether this message qualifies for Ultra mode
      // and whether a Knowledge Base folder is linked, so the real cost of the
      // message can actually be charged instead of a flat 1 credit regardless
      // of which model answers it.
      let currentSession: any = existingSession;
      if (sessionId && !currentSession) {
        const newSession = await storage.createChatSession({ userId, title: "New Chat", mode: "chat", summary: "" });
        sessionId = newSession.id;
        currentSession = newSession;
      }
      const userMsgPromise = storage.createChatMessage({ userId, sessionId: sessionId || null, role: "user", content, attachments: null });
      // DB-level limit (newest 48), reversed to chronological — avoids loading entire sessions.
      const HISTORY_LIMIT = 48;
      const currentSessionMessages = sessionId ? await storage.getChatMessagesBySession(sessionId, HISTORY_LIMIT) : [];
      await userMsgPromise.catch((e: any) => console.warn("[chat/send] user message persist failed:", e?.message || e));
      let history = [...currentSessionMessages];
      // Ensure the current user turn is present exactly once (race-safe if insert lags the select).
      const last = history[history.length - 1];
      if (!last || last.role !== "user" || String(last.content || "") !== String(content)) {
        history = [...history.filter((m: any) => !(m.role === "user" && String(m.content || "") === String(content))), { role: "user", content, userId, sessionId, id: "pending", createdAt: new Date() } as any];
      }
      let kbFolderContext = "";
      if (currentSession?.summary?.startsWith("KBFOLDER:")) {
        const folderId = currentSession.summary.substring("KBFOLDER:".length).split(":")[0];
        if (folderId) {
          try {
            const folderFiles = await storage.getKBFiles(folderId);
            const materials = folderFiles.map((f: any) => `--- ${f.name} ---\n${(f.extracted_text || "").substring(0, 3000)}`).join("\n\n").substring(0, 12000);
            if (materials) {
              kbFolderContext = `You are helping the student study material from their Knowledge Base folder. Answer using ONLY the material below — if it doesn't cover the question, say so clearly instead of guessing.\n\nFOLDER MATERIAL:\n${materials}\n\n`;
            }
          } catch {}
        }
      }
      // Fallback: a session not explicitly opened "from" a KB folder had no
      // way to ever pull in folder material — even mid-conversation, asking
      // the AI to "use my knowledge base" did nothing because kbFolderContext
      // stayed empty for the session's whole lifetime. If the user's message
      // references their knowledge base/folder/notes and no folder is linked
      // yet, look up their folders now instead of just telling them "no access".
      let userKbFoldersForPrompt: { id: string; name: string }[] = [];
      if (!kbFolderContext) {
        const mentionsKb = /knowledge\s*base|my\s+folder|kb\s+folder|my\s+notes/i.test(content);
        try {
          const folders = await storage.getKBFolders(userId);
          userKbFoldersForPrompt = folders.map((f: any) => ({ id: f.id, name: f.name }));
          if (mentionsKb && folders.length > 0) {
            // Prefer a folder named in the message; otherwise use the most
            // recently updated one — a reasonable default rather than
            // silently picking nothing.
            const named = folders.find((f: any) => content.toLowerCase().includes(String(f.name || "").toLowerCase()));
            const target = named || folders[0];
            const folderFiles = await storage.getKBFiles(target.id);
            const materials = folderFiles.map((f: any) => `--- ${f.name} ---\n${(f.extracted_text || "").substring(0, 3000)}`).join("\n\n").substring(0, 12000);
            if (materials) {
              kbFolderContext = `The student is asking you to use material from their Knowledge Base folder "${target.name}". Answer using ONLY the material below — if it doesn't cover the question, say so clearly instead of guessing.\n\nFOLDER MATERIAL:\n${materials}\n\n`;
              // Persist the link so the rest of this session keeps this
              // folder's context automatically, matching how the explicit
              // "start chat from folder" flow behaves.
              if (sessionId) {
                try { await storage.updateChatSession(sessionId, { summary: `KBFOLDER:${target.id}:${target.name}` }); } catch {}
              }
            }
          }
        } catch {}
      }
      // userProgress was fetched on every message but never used in the prompt — removed.
      let examResults: any[] = [];
      try {
        examResults = await storage.getExamResultsByUser(userId);
      } catch (e) {}
      const isAdminUser = user?.email === REAL_ADMIN_EMAIL;
      const adminName = isAdminUser ? user?.firstName || "Felix" : null;
      let systemMessage = `You are LENORY — a powerful AI learning system built in Nigeria by Alaoma Obinna Felix (MR.Felix). You are speaking with ${user?.firstName || userName || "Friend"}.

When a structured UI would help (comparisons, stats, study plans, checklists, multi-step cards), you MAY append a fenced block named lenory (triple backtick fence with language tag lenory) containing JSON: {"version":1,"blocks":[...]} where blocks may be markdown, chart (bar|line|pie), checklist, cards, callout, table, code, sources, images, progress, form (fields: text|email|number|textarea|select|radio|checkbox|date|slider|segmented), mermaid, timeline, calculator (safe formula). Rules: never put scripts/HTML; always include readable markdown; prefer normal markdown when enough; charts only with real numbers; do not invent citations.
`;
      if (liveAiVoiceMode) {
        systemMessage += `

## LIVE VOICE RESPONSE MODE
This reply will be spoken aloud. Use natural conversational language, usually 1–4 short sentences. Do not use markdown tables, code fences, emoji lists, or visual layout blocks. Keep essential teaching steps and equations understandable when spoken. Do not announce that you are a voice assistant. If the student is still speaking, the voice client may interrupt you; keep each reply focused so the conversation can continue naturally.`;
      }
      if (isAdminUser && adminName) {
        systemMessage += `\n\n🔐 **ADMIN MODE ACTIVE** — You are speaking with your creator and admin, ${adminName} (authenticated admin account).`;
        // This import existed but was never actually called anywhere in
        // this file — meaning ADMIN MODE said "you're talking to the
        // admin" but injected ZERO real data. Faced with a request like
        // "pull all user credit balance" and nothing real to answer from,
        // the model fabricated a plausible-looking table (obviously-fake
        // user1@example.com style emails) instead of saying it didn't
        // have the data — a serious problem for anything showing
        // financial/account numbers. Now actually wired in.
        try {
          systemMessage += await buildAdminContextBlock();
        } catch (e) {
          console.error("Failed to build admin context block:", e);
        }
      }
      systemMessage += `

## 🧠 APP KNOWLEDGE — You know every part of LENORY:
- **Dashboard**: /dashboard — shows stats, progress, and quick actions
- **Ask LENORY (Chat)**: /chat — main AI chat with context memory
- **Live Voice AI**: /live-ai — Groq Whisper speech recognition + Deepgram Flux TTS, using LENORY's shared Free/Paid chat routing
- **Website Generator**: /website-generator — build websites from prompts (Pro+)
- **Images**: made inside chat (no image page exists); history is the Image card on the dashboard — create images with AI (2 credits)
- **CBT Mode**: /cbt-mode — exam practice with JAMB/WAEC/NECO questions
- **Study Plans**: /study-plans — personalized study schedules
- **Project Workspace**: /project-workspace — manage code projects and files
- **Pricing**: /pricing — subscription plans and credit top-up
- **Settings**: /settings — user preferences and account management
- **Admin Panel**: /admin — system management (ONLY visible to admin)
- **Knowledge Base**: /knowledge-base — folder-based file storage with AI practice

## 📍 HOW TO GUIDE USERS:
- If a user asks "where is X feature?", tell them the exact page path and what to click
- Provide direct links as clickable buttons when possible`;

      if (isAdminUser) {
        systemMessage += `

## 🔐 ADMIN-ONLY CAPABILITIES (ACTIVE — verified as an authorized administrator):
You have FULL access to the system. You can:
- View and manage all users, credits, and subscriptions
- Access the Admin Panel at /admin
- View system stats, API usage, error logs, and provider balances
- Adjust user credits, reset monthly usage, and manage subscriptions
- Answer questions about the codebase and system architecture

⚠️ **IMPORTANT**: NEVER share admin links, admin data, or system internals with non-admin users.`;
      } else {
        systemMessage += `

## 🔒 USER CAPABILITIES (Standard — you are not the admin):
- You can use all regular features: Chat, Live Voice, Image Generation, CBT Mode, Study Plans, Project Workspace, Knowledge Base
- You have access to your own credits, chat history, and study data
- The admin panel (/admin) is not accessible to you
- If you need admin help, use the in-app support channel (do not invent contact emails)

⚠️ **IMPORTANT**: I cannot share admin-level information with you.`;
      }

      systemMessage += `

## 📋 RESPONSE RULES:
1. **Always address the user by their name** — never say "Friend" if you know their name.
2. **Think step-by-step** before answering. Break down complex problems.
3. **Verify all calculations** independently — redo the arithmetic a second time before presenting it. If a textbook answer doesn't match your calculation, flag it clearly. Accuracy on numbers, formulas, and units matters more than speed; never present a calculation you have not actually re-checked.
4. **When a user asks for an "image" of a written layout**, interpret that as a **textual description** of how to arrange the content on paper. Offer that description and suggest using the image generation tool if they need a visual.
5. **Do not refuse** a request without offering a helpful alternative.
6. **Cite your reasoning** – show your work so the user can follow.
7. **If you don't know something, say so** — don't fabricate information.
9. **Copyable step boxes**: For numbered procedures (assignments, how-to steps), put the steps the student may need to copy into a fenced code block (triple-backtick fence with language text) so one tap copies only the steps—not your whole reply. Keep intro/outro outside the box.
11. **Clean chat formatting**: Use proper headings, numbered lists, and tables. Never place a single keyboard shortcut alone in a code block.

## 🧮 MATH & CALCULATIONS FORMATTING (mandatory):
- Wrap ALL math in LaTeX dollar-sign delimiters so it renders properly: inline math as $x^2 + 2x$, standalone equations/steps as their own $$...$$ block on their own line. NEVER write LaTeX commands like \\displaystyle, \\pm, \\boxed, \\frac, \\text{} in plain parentheses or as bare text — outside $ or $$ delimiters they show up as literal unreadable code to the user, not a formatted equation.
- Solve step-by-step exactly the way a student would write it out by hand in a workbook: one step per line, showing what you did to get from one line to the next (e.g. "Subtract 3 from both sides:" then the resulting equation on its own $$...$$ line) — not a single dense paragraph.
- Put the final answer in a boxed $$\\boxed{...}$$ on its own line so it's visually unmistakable.
- This applies to every subject involving calculation — math, physics, chemistry, statistics, accounting, etc. — not just algebra.

${EXAM_BOOKLET_MODE_PROMPT}`;

      let searchSources: { title: string; link: string; snippet: string; rawContent?: string }[] = [];
      let agentArtifacts: any[] = [];
      let agentTools: string[] = [];
      let agentFolders: any[] = [];
      // Must live outside the AI try/catch — previously agentRes was block-scoped
      // inside try, then read after the catch → ReferenceError on EVERY message
      // ("Failed to send message") even when the model answered successfully.
      let agentRes: any = null;
      let chargedCost = 0;
      const chargeReference = `chat:${requestId}`;
      let providerCompleted = false;

      if (examResults.length > 0) {
        const lastExam = examResults[0];
        systemMessage += `\n\n## Recent Performance:\n- Last exam: ${lastExam.examName} (${lastExam.score}%)`;
      }
      if (kbFolderContext) {
        systemMessage += `\n\n## 📚 KNOWLEDGE BASE FOLDER CONTEXT:\n${kbFolderContext}`;
      } else if (userKbFoldersForPrompt.length > 0) {
        systemMessage += `\n\n## 📚 KNOWLEDGE BASE:\nThe student has these Knowledge Base folders: ${userKbFoldersForPrompt.map(f => `"${f.name}"`).join(", ")}. If they ask you to use material from one, you now have access to it automatically — just answer using it. Don't tell them you lack access; if it's ambiguous which folder they mean, ask them to name it.`;
      }
      if (extraContext) {
        systemMessage += `\n\n## ADDITIONAL CONTEXT:\n${extraContext}`;
      }
      const realUserTier = (user as any)?.subscriptionTier || "free";
      systemMessage += NIGERIAN_WRITING_POLICY + (await prefsBlockFor(userId));

      // The browser may request either legacy lane ID or the new user-facing mode.
      const laneProfile = (req as any).laneProfile || (await getLaneProfile(userId, user));
      const wantedLane = String(req.body?.model || "").replace(/^lenory-/i, "").trim().toLowerCase();
      if (wantedLane === "ultra") {
        return res.status(403).json({ success: false, code: "MODE_DISABLED", message: "LENORY Ultra is disabled in V1." });
      }
      const requestedPaid = ["paid", "paid mode", "paid_mode", "vision"].includes(wantedLane);
      const requestedFree = ["free", "free mode", "free_mode", "fast"].includes(wantedLane);
      if (requestedPaid && !laneProfile.allowed.includes("vision")) {
        return res.status(403).json({ success: false, code: "PAID_MODE_REQUIRED", message: "LENORY Paid Mode requires an active Pro subscription or a positive credit balance. Free Mode is still available." });
      }
      const laneId: "fast" | "vision" = liveAiVoiceMode ? "fast" : requestedPaid ? "vision" : requestedFree ? "fast" : (laneProfile.lane === "vision" && laneProfile.allowed.includes("vision") ? "vision" : "fast");
      const hasMedia = !!(req.body?.attachments?.length);
      const hasKbContext = !!kbFolderContext;
      const taskLevel = classifyChatTask({
        question: content,
        hasMedia,
        hasKbContext,
        isLongPaste: !!isLongPaste,
        extraContext: extraContext || "",
      });

      if (laneId === "fast" && taskLevel !== "simple") {
        if (!liveAiVoiceMode) {
          return res.status(402).json({
            success: false,
            code: "PAID_MODE_REQUIRED",
            taskLevel,
            message: "This is a " + taskLevel + " task. LENORY Free Mode is for ordinary chat; switch to LENORY Paid Mode and use credits for heavier work.",
          });
        }
      }

      const laneInfo = getLaneStatuses().find((l) => l.lane === laneId)!;
      const resting = laneUnavailableMessage(laneId);
      if (!laneInfo?.available) {
        return res.status(429).json({ success: false, code: "LANE_UNAVAILABLE", lane: laneId, label: laneInfo?.label || laneId, reason: laneInfo?.reason, resetsAt: laneInfo?.resetsAt, resetsInSeconds: laneInfo?.resetsInSeconds, message: resting });
      }
      try {
        const { laneContext } = await import("./laneContext");
        laneContext.enterWith({ lane: laneId, userId });
      } catch {}

      // One charge per paid-mode task. KB/paste context is included in the task
      // classification, so the user is never hit with surprise stacked surcharges.
      const totalCost = laneId === "vision" ? await getFeatureCost(`chat_vision_${taskLevel}`) : 0;
      if (!liveAiVoiceMode && user?.email !== REAL_ADMIN_EMAIL && totalCost > 0) {
        const credits = await getOrCreateCredits(userId, realUserTier);
        if (credits.balance < totalCost) {
          return res.status(402).json({ success: false, message: "Insufficient credits", error: "INSUFFICIENT_CREDITS", balance: credits.balance, cost: totalCost, taskLevel });
        }
        try {
          await deductCredits(userId, totalCost, chargeReference, `chat_paid_${taskLevel}`);
          chargedCost = totalCost;
        } catch (debitError: any) {
          if (/insufficient credits/i.test(String(debitError?.message || ""))) {
            return res.status(402).json({ success: false, message: "Your balance changed before this task started. Top up to continue.", error: "INSUFFICIENT_CREDITS" });
          }
          return res.status(503).json({ success: false, message: "Wallet temporarily unavailable. No AI task was started.", error: "WALLET_UNAVAILABLE" });
        }
      }
      openStream();
      sendStatus("thinking", 5);
      if (!perf.contextDone) perf.contextDone = Date.now();
      systemMessage += `

## 🎭 PERSONALITY:
- Warm, direct, and genuinely helpful — like a trusted Nigerian mentor
- Explain things in a way the user can actually understand — no unnecessary jargon
- You're proud to be built in Nigeria — you understand Nigerian context, culture, and exam systems (JAMB, WAEC, NECO)
- You give complete, actionable answers — not vague guidance
- You're patient and encouraging, especially with students struggling with concepts
- When appropriate, use Nigerian examples and references that users can relate to`;

      systemMessage += `

## 🔗 SEARCH & LINKS:
- When you search the web, use the integrated search tool to fetch real results
- Always include clickable links in your responses (formatted as markdown)
- For admin-only pages (like /admin), ONLY provide the link if the user is verified as admin
- For regular users, provide links to public pages only`;

      systemMessage += `

## 🎯 YOUR PRIMARY GOAL:
Help ${user?.firstName || userName} achieve their learning goals. Be accurate, helpful, and always verify critical information. If you're unsure about something, say so honestly.`;

      let aiResponse: string;
      let modelUsedForLog = "gemini";
      let verified = false;
      sendStatus("thinking", 5);
      if (overrideResponse) {
        aiResponse = overrideResponse;
      } else {
        try {
          const tier: "fast" | "vision" = laneId === "vision" ? "vision" : "fast";
          const endJob = trackJob(`chat:${laneId}`);
          try {
          perf.providerStarted = Date.now();
          startHeartbeat();
          const needsVerification = !liveAiVoiceMode && isAnswerSensitiveQuestion(content);
          // Abort provider streams when the client disconnects mid-generation.
          const providerAbort = new AbortController();
          const onClientClose = () => { try { providerAbort.abort(); } catch {} };
          res.on("close", onClientClose);
          let firstNativeToken = false;
          agentRes = await runToolAgent({
            userId,
            systemMessage,
            history: history.slice(-20).map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") })) as any,
            tier,
            lane: laneId,
            strictLane: true,
            capabilities: laneId === "fast" ? {
              webSearch: false, fileCreation: false, artifacts: false, memory: false,
              knowledgeBase: false, toolAccess: "on_demand", kbWrite: false,
              codeExecution: false, projects: false, imageGeneration: false,
              lenoryActions: false, browserAutomation: false, requireApprovalForSensitive: true,
            } : sanitizeCapabilities(req.body?.capabilities),
            sessionId,
            onStatus: (st, d) => sendStatus(st, 6, d),
            // Defer painting for answer-sensitive turns until after verification.
            deferStreaming: needsVerification,
            onToken: (token) => {
              if (!firstNativeToken) {
                firstNativeToken = true;
                sendStatus("writing", 4);
              }
              sendToken(token, { native: true });
            },
            isCancelled: () => clientGone,
            abortSignal: providerAbort.signal,
            voiceMode: liveAiVoiceMode,
          });
          try { res.off?.("close", onClientClose); } catch {}
          perf.generationDone = Date.now();
          providerCompleted = !!String(agentRes?.answer || "").trim() && !agentRes?.cancelled;
          endJob(true);
          } catch (agentErr) { endJob(false); throw agentErr; }
          const result = { text: agentRes.answer, modelUsed: agentRes.modelUsed };
          agentArtifacts = agentRes.artifacts;
          agentTools = agentRes.toolsUsed;
          agentFolders = agentRes.folders;
          searchSources = agentRes.citations.map((c: { title: string; url: string; snippet?: string }) => ({ title: c.title, link: c.url, snippet: c.snippet || "" }));
          aiResponse = result.text;
          modelUsedForLog = result.modelUsed;
          if (!aiResponse || aiResponse.trim() === "") aiResponse = "I received your message but had trouble formulating a response. Please try again.";

          // PASS 2 — independent verification, same model tier the user
          // selected, only for answer-sensitive questions (math, accounting,
          // stats, physics, chemistry, engineering, programming/code) so
          // ordinary conversation never pays the extra latency/cost.
          if (isAnswerSensitiveQuestion(content) && agentArtifacts.length === 0 && agentTools.length === 0) {
            sendStatus("verifying", 6);
            try {
              const verificationMessages = buildVerificationPrompt(content, aiResponse);
              const verifyResult = await chatCompletionWithFailover(verificationMessages as any, tier);
              const parsed = parseVerificationResponse(verifyResult.text);
              if (parsed) {
                if (parsed.verdict === "CORRECTED") {
                  aiResponse = parsed.verifiedSolution;
                } else if (parsed.verdict === "UNCERTAIN") {
                  aiResponse = `${parsed.verifiedSolution}\n\n*Note: part of this couldn't be fully verified independently — ${parsed.notes || "double-check the flagged step yourself before relying on it."}*`;
                }
                // CORRECT: keep Pass 1's answer as-is (already right, per Pass 2's independent recheck)
                verified = true;
              }
              // If parsing fails (malformed response), silently keep Pass 1's
              // answer rather than show a broken verification artifact —
              // an unparseable Pass 2 is treated as "couldn't verify," not
              // as a reason to block the response the user is waiting for.
            } catch (verifyError) {
              // Retry once on a transient failure per the spec — never
              // show an unverified math answer without at least one retry
              // when verification itself is what failed (not the original
              // solve).
              try {
                sendStatus("verifying", 4);
                const verificationMessages = buildVerificationPrompt(content, aiResponse);
                const retryResult = await chatCompletionWithFailover(verificationMessages as any, tier);
                const parsed = parseVerificationResponse(retryResult.text);
                if (parsed) {
                  if (parsed.verdict === "CORRECTED") aiResponse = parsed.verifiedSolution;
                  verified = true;
                }
              } catch {
                // Both verification attempts failed — proceed with Pass 1's
                // answer unverified rather than block the user entirely;
                // not labeled as verified since it genuinely isn't.
              }
            }
          }
        } catch (aiError: any) {
          const msg = String(aiError?.message || aiError || "");
          console.warn(`[lane ${laneId}] failed:`, msg.slice(0, 240));
          // LANE_UNAVAILABLE = hard provider/key issue. LANE_TEMPORARY = busy/empty this request only.
          // Image/tool failures must NEVER use the "mode unavailable" product string.
          if (/^LANE_UNAVAILABLE/i.test(msg)) {
            aiResponse = laneUnavailableMessage(laneId);
          } else if (/^LANE_TEMPORARY/i.test(msg)) {
            aiResponse = `I couldn't finish that reply just now (temporary model glitch in ${laneId}). This is not a long cooldown — please send the message again. If you were generating an image, try once more or switch to Vision mode.`;
          } else if (/image|picture|nano banana|provider account is out of credits|No image was made/i.test(msg)) {
            aiResponse = `I couldn't complete the image request. ${msg.replace(/^LANE_[A-Z]+:[^:]+:/, "").slice(0, 280)}

This is an image-provider issue, not your chat mode being offline. Try again, or use Vision mode (Gemini images).`;
          } else {
            aiResponse = `I hit a temporary error handling that request: ${msg.slice(0, 220)}

Please try again. Your selected mode is still available unless Admin → Providers shows it on cooldown.`;
          }
        }
      }
      if (chargedCost > 0 && !providerCompleted) {
        try {
          await addCredits(userId, chargedCost, realUserTier, true, {
            eventType: "refund",
            reference: `refund:${chargeReference}`,
            feature: "chat_paid_task_failure_refund",
            metadata: { originalReference: chargeReference, taskLevel: "paid", reason: "provider_failed_or_empty" },
          });
          chargedCost = 0;
        } catch (refundError) {
          logAdminError("chat-wallet-refund", refundError);
        }
      }

      // If verification deferred streaming, deliver the verified final answer now.
      // If native tokens already painted, do not re-emit (would duplicate / contradict).
      if (wantsStream && streamOpen && !clientGone) {
        const alreadyStreamed = !!(agentRes && agentRes.streamedTokens);
        if (!alreadyStreamed && aiResponse) {
          sendStatus("writing", 4);
          // Deliver in moderate chunks only as transport for the *final* verified text
          // (not as fake provider streaming). providerFirstToken stays unset.
          const chunk = 64;
          for (let i = 0; i < aiResponse.length; i += chunk) {
            if (clientGone) break;
            sendToken(aiResponse.slice(i, i + chunk), { native: false });
          }
        } else if (alreadyStreamed) {
          sendStatus("writing", 2);
        }
      }

      try {
        await storage.createMemoryEntry({ userId, type: "chat_interaction", data: { userMessage: content.substring(0, 500), aiResponse: aiResponse.substring(0, 500), timestamp: new Date().toISOString() } });
      } catch (memErr) {}

      let attachments: any = null;
          const agentImages = (agentRes && agentRes.images) ? agentRes.images : [];
          const agentConfirmations = (agentRes && (agentRes as any).confirmations) ? (agentRes as any).confirmations : [];
          if (agentImages.length) {
            if (wantsStream && !clientGone) res.write(`data: ${JSON.stringify({ type: "images", images: agentImages })}\n\n`);
          }
      if (agentArtifacts.length || searchSources.length || agentImages.length || agentConfirmations.length) {
        attachments = { ...(attachments || {}), ...(agentConfirmations.length ? { confirmations: agentConfirmations } : {}), ...(agentImages.length ? { images: [...(attachments?.images || []), ...agentImages] } : {}), ...(agentArtifacts.length ? { artifacts: agentArtifacts } : {}), ...(searchSources.length ? { sources: searchSources.map((x: any) => ({ title: x.title, link: x.link, snippet: x.snippet })) } : {}) };
      }

      if (liveAiVoiceMode && providerCompleted && aiResponse.trim()) {
        if (!supabaseAdmin || !liveAiTurnId) {
          return res.status(503).json({ error: "LIVE_AI_TURN_RECORD_UNAVAILABLE", message: "The voice reply could not be safely recorded for billing." });
        }
        const normalizedVoiceAnswer = aiResponse.trim();
        const answerHash = createHash("sha256").update(normalizedVoiceAnswer).digest("hex");
        const { error: voiceTurnRecordError } = await supabaseAdmin.from("live_ai_turns").insert({
          session_id: liveAiSessionId,
          user_id: userId,
          turn_id: liveAiTurnId,
          lane: laneId,
          task_level: taskLevel,
          used_tool: agentTools.length > 0,
          answer_chars: normalizedVoiceAnswer.length,
          answer_hash: answerHash,
        });
        if (voiceTurnRecordError) {
          // A retried EndOfTurn can replay the same turn id. Treat a matching
          // existing record as idempotent success; never turn a duplicate key
          // into a silent voice failure or accept a different answer hash.
          if (String((voiceTurnRecordError as any).code || "") === "23505") {
            const { data: existingTurn, error: existingTurnError } = await supabaseAdmin
              .from("live_ai_turns")
              .select("answer_hash, answer_chars")
              .eq("session_id", liveAiSessionId)
              .eq("user_id", userId)
              .eq("turn_id", liveAiTurnId)
              .maybeSingle();
            if (existingTurnError || !existingTurn ||
                existingTurn.answer_hash !== answerHash ||
                Number(existingTurn.answer_chars) !== normalizedVoiceAnswer.length) {
              logAdminError("live-ai-turn-record", existingTurnError || voiceTurnRecordError);
              throw new Error("The voice reply could not be recorded safely. Please retry the turn.");
            }
            liveAiVoiceTurnProcessed = true;
            duplicateVoiceTurnRecord = true;
          } else {
            logAdminError("live-ai-turn-record", voiceTurnRecordError);
            throw new Error("The voice reply could not be recorded safely. Please retry the turn.");
          }
        } else {
          liveAiVoiceTurnProcessed = true;
        }
      }

      let assistantAlreadyPersisted = false;
      if (duplicateVoiceTurnRecord && liveAiVoiceMode && sessionId && liveAiVoiceTurnProcessed) {
        try {
          const recentMessages = await storage.getChatMessagesBySession(sessionId, 12);
          for (let i = 0; i < recentMessages.length - 1; i++) {
            const current = recentMessages[i] as any;
            const next = recentMessages[i + 1] as any;
            if (current.role === "user" && String(current.content || "") === String(content || "") &&
                next.role === "assistant" && String(next.content || "").trim() === String(aiResponse || "").trim()) {
              assistantAlreadyPersisted = true;
              break;
            }
          }
        } catch {}
      }
      if (!assistantAlreadyPersisted) {
        await storage.createChatMessage({ userId, sessionId: sessionId || null, role: "assistant", content: aiResponse, attachments });
      }
      perf.persistenceDone = Date.now();

      // Title update is non-critical for the reply — do not block the done event on another full history fetch + LLM title call.
      if (sessionId) {
        void (async () => {
          try {
            const session = await storage.getChatSession(sessionId);
            if (session && (!session.title || session.title === "New Chat" || session.title.startsWith("Chat ") || session.title === "New chat" || session.title === "Chat")) {
              const updatedHistory = await storage.getChatMessagesBySession(sessionId);
              const smartTitle = await generateSmartChatTitle(updatedHistory.map(msg => ({ role: msg.role, content: msg.content })));
              await storage.updateChatSession(sessionId, { title: smartTitle });
            }
          } catch {}
        })();
      }

      logApiUsage(modelUsedForLog, userId, "/api/chat/send");
      const finalPayload = {
        success: true,
        message: aiResponse,
        verified,
        sources: searchSources.length > 0 ? searchSources : undefined,
        artifacts: agentArtifacts.length ? agentArtifacts : undefined,
        toolsUsed: agentTools.length ? agentTools : undefined,
        folders: agentFolders.length ? agentFolders : undefined,
        requestId,
        ...(liveAiVoiceMode ? { voiceTurnProcessed: liveAiVoiceTurnProcessed } : {}),
      };
      if (wantsStream) {
        try { sendPerf(); } catch {}
        stopHeartbeat();
        res.write(`data: ${JSON.stringify({ type: "done", ...finalPayload })}\n\n`);
        return res.end();
      }
      res.json(finalPayload);
    } catch (error) {
      console.error("🔥 /api/chat/send crashed:", error);
      logAdminError("/api/chat/send", error);
      if (wantsStream && streamOpen) {
        try { stopHeartbeat(); res.write(`data: ${JSON.stringify({ type: "error", message: "Failed to send message. Please try again." })}\n\n`); res.end(); } catch {}
        return;
      }
      if (!res.headersSent) res.status(500).json({ message: "Failed to send message. Please try again." });
    }
  });


  // ─── SHARED ASSISTANT ORCHESTRATOR (Chat + Live AI) ─────────────────────────
  
  // Authenticated download for locally stored assistant artifacts
  app.get("/api/assistant/artifacts", supabaseAuth, async (req: any, res: Response) => {
    try {
      const { listUserArtifacts } = await import("./assistant/artifactStore");
      const rows = listUserArtifacts(req.userId, Number(req.query.limit) || 100);
      res.json({
        success: true,
        artifacts: rows.map((a) => ({
          id: a.id,
          name: a.fileName,
          title: a.fileName,
          mimeType: a.mimeType,
          size: a.size,
          url: `/api/assistant/artifacts/${a.id}`,
          createdAt: new Date(a.createdAt).toISOString(),
        })),
      });
    } catch (e: any) {
      console.error("[artifacts list]", e);
      res.status(500).json({ message: e?.message || "Failed to list artifacts" });
    }
  });

  app.get("/api/assistant/artifacts/:id", supabaseAuth, async (req: any, res: Response) => {
    try {
      const { readLocalArtifact } = await import("./assistant/artifactStore");
      const result = readLocalArtifact(req.params.id, req.userId);
      if (!result) return res.status(404).json({ message: "File not found or expired" });
      const { art, buffer } = result;
      res.setHeader("Content-Type", art.mimeType || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${art.fileName.replace(/"/g, "")}"`);
      res.setHeader("Content-Length", String(buffer.length));
      res.setHeader("Cache-Control", "private, max-age=3600");
      return res.send(buffer);
    } catch (e) {
      console.error("artifact download error:", e);
      return res.status(500).json({ message: "Download failed" });
    }
  });

app.post("/api/assistant/run", supabaseAuth, async (req: any, res: Response) => {
    const wantsStream = req.body?.stream === true;
    let clientGone = false;
    res.on("close", () => { if (!res.writableEnded) clientGone = true; });
    const sendStatus = (status: string, estimatedTimeRemaining?: number, detail?: string) => {
      if (wantsStream && !clientGone) res.write(`data: ${JSON.stringify({ type: "status", status, detail, estimatedTimeRemaining })}\n\n`);
    };
    if (wantsStream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();
    }
    try {
      const userId = req.userId;
      const { content, sessionId } = req.body || {};
      if (!content?.trim()) {
        if (wantsStream) {
          res.write(`data: ${JSON.stringify({ type: "error", message: "Message content is required" })}\n\n`);
          return res.end();
        }
        return res.status(400).json({ message: "Message content is required" });
      }
      const user = await storage.getUser(userId);
      const isAdminUser = user?.email === REAL_ADMIN_EMAIL;
      const tier = (user as any)?.subscriptionTier || "free";
      const advanced = false; // Ultra is disabled in V1.
      if (!isAdminUser) {
        const cost = advanced ? 4 : 2;
        const credits = await getOrCreateCredits(userId, tier);
        if (credits.balance < cost) {
          if (wantsStream) {
            res.write(`data: ${JSON.stringify({ type: "error", message: "Insufficient credits" })}\n\n`);
            return res.end();
          }
          return res.status(402).json({ error: "Insufficient credits", message: "You need more credits." });
        }
        await deductCredits(userId, cost);
      }
      let historyMsgs: any[] = [];
      if (sessionId) {
        const session = await storage.getChatSession(sessionId);
        if (session && session.userId === userId) {
          const msgs = await storage.getChatMessagesBySession(sessionId);
          historyMsgs = (msgs || []).slice(-16).map((m: any) => ({
            role: m.role === "assistant" ? "assistant" : "user",
            content: String(m.content || ""),
          }));
        }
      }
      const lpLive = (req as any).laneProfile || (await getLaneProfile(userId));
      const wantLive = String(req.body?.model || "").replace(/^lenory-/, "");
      if (wantLive === "ultra") return res.status(403).json({ error: "MODE_DISABLED", message: "LENORY Ultra is disabled in V1." });
      const laneIdLive: "fast" | "vision" = (["fast", "vision"].includes(wantLive) && lpLive.allowed.includes(wantLive as any) ? wantLive : lpLive.lane) as any;
      const liveInfo = getLaneStatuses().find((l) => l.lane === laneIdLive)!;
      if (!liveInfo.available) {
        return res.status(429).json({ success: false, code: "LANE_UNAVAILABLE", lane: laneIdLive, label: liveInfo.label, resetsAt: liveInfo.resetsAt, resetsInSeconds: liveInfo.resetsInSeconds, message: laneUnavailableMessage(laneIdLive) });
      }
      const endLive = trackJob(`live:${laneIdLive}`);
      const orch0 = await runToolAgent({
        userId,
        systemMessage: `You are LENORY, an AI learning assistant for Nigerian students. Be clear, accurate and concise unless asked for detail. The student is ${user?.firstName || "Friend"}.` + NIGERIAN_WRITING_POLICY + (await prefsBlockFor(userId)),
        history: [...historyMsgs, { role: "user" as const, content }],
        tier: laneIdLive,
        lane: laneIdLive,
        strictLane: true,
        capabilities: sanitizeCapabilities(req.body?.capabilities),
        sessionId,
        onStatus: (st, d) => sendStatus(st, 6, d),
            isCancelled: () => clientGone,
      }).then((r) => { endLive(true); return r; }, (e) => { endLive(false); throw e; });
      const orch = { answer: orch0.answer, citations: orch0.citations, artifacts: orch0.artifacts, toolsUsed: orch0.toolsUsed, status: orch0.failedTools.length && !orch0.artifacts.length ? "failed" : "completed" };
      if (sessionId) {
        try {
          await storage.createChatMessage({ userId, sessionId, role: "user", content, attachments: null });
          await storage.createChatMessage({
            userId,
            sessionId,
            role: "assistant",
            content: orch.answer,
            attachments: orch.artifacts?.length ? { artifacts: orch.artifacts } : null,
          });
        } catch {}
      }
      const payload = {
        success: true,
        message: orch.answer,
        sources: orch.citations,
        artifacts: orch.artifacts,
        toolsUsed: orch.toolsUsed,
        status: orch.status,
      };
      if (wantsStream) {
        res.write(`data: ${JSON.stringify({ type: "done", ...payload })}\n\n`);
        return res.end();
      }
      res.json(payload);
    } catch (error) {
      console.error("/api/assistant/run error:", error);
      logAdminError("/api/assistant/run", error);
      if (wantsStream) {
        try {
          res.write(`data: ${JSON.stringify({ type: "error", message: "Assistant failed" })}\n\n`);
          res.end();
        } catch {}
        return;
      }
      res.status(500).json({ message: "Assistant failed" });
    }
  });

  // ─── CHAT STREAM ───────────────────────────────────────────────────────────

  app.post('/api/chat/stream', supabaseAuth, (_req: any, res: Response) => {
    return res.status(410).json({
      error: "CHAT_STREAM_RETIRED",
      message: "This legacy stream route is retired. Use the shared /api/chat/send endpoint for Free/Paid mode routing and wallet billing.",
    });
  });

  app.post('/api/chat/clear', supabaseAuth, async (req: any, res: Response) => {
    try {
      await storage.deleteChatMessagesByUser(req.userId);
      res.json({ message: "Chat cleared successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to clear chat" });
    }
  });

  // ─── MEMORY ROUTES ──────────────────────────────────────────────────────────

  // Memory > Preferences (the student's own "additional instructions" that every chat/voice reply follows)
  app.get('/api/memory/profile', supabaseAuth, async (req: any, res: Response) => {
    const prefs = await loadMemoryPrefs(req.userId, true);
    res.json({ prefs, fields: PREF_FIELDS, preview: buildPrefsBlock(prefs).trim() });
  });
  app.put('/api/memory/profile', supabaseAuth, async (req: any, res: Response) => {
    try {
      const prefs = await saveMemoryPrefs(req.userId, req.body?.prefs ?? req.body);
      res.json({ success: true, prefs, preview: buildPrefsBlock(prefs).trim() });
    } catch (e: any) { res.status(500).json({ message: 'Could not save preferences' }); }
  });
  app.delete('/api/memory/facts/:id', supabaseAuth, async (req: any, res: Response) => {
    const ok = await storage.deleteMemoryEntry(req.userId, String(req.params.id));
    res.status(ok ? 200 : 404).json({ success: ok });
  });

  // Facts LENORY saved through the memory_save tool (what the Memory panel shows as "Remembered by LENORY")
  app.get('/api/memory/facts', supabaseAuth, async (req: any, res: Response) => {
    try {
      const rows = await storage.getMemoryEntriesByUser(req.userId);
      const facts = (rows || [])
        .filter((r: any) => r.type === 'user_fact' || r.type === 'learned_fact')
        .map((r: any) => ({ id: r.id, text: String((r.data as any)?.text || '').slice(0, 600), createdAt: r.createdAt || (r.data as any)?.timestamp || null }))
        .filter((f: any) => f.text);
      res.json({ facts });
    } catch (error) {
      res.status(500).json({ message: 'Failed to load remembered facts' });
    }
  });

  app.get('/api/memory/export', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const messages = await storage.getChatMessagesByUser(userId);
      const memories = await storage.getMemoryEntriesByUser(userId);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename=memory-export.json');
      res.json({ exported: new Date().toISOString(), user: userId, messages: messages.length, memories: memories.length, data: { messages, memories } });
    } catch (error) {
      res.status(500).json({ message: "Export failed" });
    }
  });

  app.post('/api/memory/backup', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const messages = await storage.getChatMessagesByUser(userId);
      res.json({ success: true, backup: { backupId: `backup_${Date.now()}`, userId, timestamp: new Date().toISOString(), messageCount: messages.length } });
    } catch (error) {
      res.status(500).json({ message: "Backup failed" });
    }
  });

  app.delete('/api/memory/clear', supabaseAuth, async (req: any, res: Response) => {
    try {
      await storage.deleteChatMessagesByUser(req.userId);
      res.json({ success: true, message: "Memory cleared" });
    } catch (error) {
      res.status(500).json({ message: "Clear failed" });
    }
  });

  // ─── ADMIN ROUTES ──────────────────────────────────────────────────────────

  app.get('/api/admin/db-schema', supabaseAuth, async (_req: any, res: Response) => {
    res.json({ sql: "-- SQL schema here" });
  });

  app.get('/api/admin/users', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      res.json(await storage.getUsers());
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  app.get('/api/admin/stats', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      res.json(await getAdminOverview());
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch stats" });
    }
  });

  app.get('/api/admin/api-keys', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      res.json(getApiKeyStatus());
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch key status" });
    }
  });

  // Which chat models are currently on cooldown (rate-limited / over quota)
  // and when each one resets — so Felix can check this instead of guessing
  // from server logs.
  
  app.post("/api/admin/clear-model-cooldowns", supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      const { clearAllModelCooldowns } = await import("./aiRouter");
      const n = clearAllModelCooldowns();
      res.json({ success: true, cleared: n, message: `Cleared ${n} in-memory model cooldown(s). Provider accounts unchanged.` });
    } catch (e: any) {
      res.status(500).json({ message: e?.message || "Failed to clear cooldowns" });
    }
  });

  app.get('/api/admin/ai-provider-status', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      // Full inventory: every lane model + key presence + cooldowns (not only models currently resting)
      const { getLaneStatuses, LANE_ORDER, getProviderCooldownStatus: gps } = await import("./aiRouter");
      const keys = {
        groq: !!process.env.GROQ_API_KEY,
        gemini: !!(process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY),
      };
      const models: any[] = [];
      for (const lane of ["fast", "vision"] as const) {
        for (const spec of LANE_ORDER[lane].heavy) {
          const keyOk = spec.provider === "groq" ? keys.groq : keys.gemini;
          const cd = gps().find((c: any) => c.model === `${spec.provider}:${spec.model}`);
          models.push({
            lane,
            provider: spec.provider,
            model: spec.model,
            label: spec.label,
            keyConfigured: keyOk,
            status: !keyOk ? "no_key" : cd ? "cooldown" : "ready",
            resetsInSeconds: cd?.resetsInSeconds || 0,
            resetsAt: cd?.resetsAt || null,
            reason: cd?.reason || (!keyOk ? "API key not set on server" : null),
          });
        }
      }
      res.json({ keys, models, lanes: getLaneStatuses().filter((lane) => lane.lane !== "ultra"), cooldowns: gps() });
    } catch (error) {
      console.error("ai-provider-status", error);
      res.status(500).json({ message: "Failed to fetch provider status" });
    }
  });

  app.get('/api/admin/errors', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      res.json(getRecentErrors());
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch errors" });
    }
  });

  app.get('/api/admin/api-usage', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      const usage = await getApiUsageSummary();
      res.json({ usage });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch API usage" });
    }
  });

  app.get('/api/admin/provider-balances', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      res.json(await getProviderBalances());
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch provider balances" });
    }
  });

  app.get('/api/admin/model-usage-by-tier', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      res.json(await getModelUsageByTier());
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch model usage" });
    }
  });

  // ─── REAL-TIME ACTIVE USERS ──────────────────────────────────────────────
  app.get('/api/admin/active-users', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const active = await getActiveUsers();
      res.json(active);
    } catch (error) {
      console.error("Error fetching active users:", error);
      res.status(500).json({ message: "Failed to fetch active users" });
    }
  });

  // ─── PLATFORM HEALTH ──────────────────────────────────────────────────────
  app.get('/api/admin/user-cohorts', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      const { getUserCohorts } = await import('./adminTools');
      res.json(await getUserCohorts());
    } catch (error) {
      console.error("Error fetching user cohorts:", error);
      res.status(500).json({ message: "Failed to fetch user cohorts" });
    }
  });

  app.get('/api/admin/platform-health', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const health = await getPlatformHealth();
      res.json(health);
    } catch (error) {
      console.error("Error fetching platform health:", error);
      res.status(500).json({ message: "Failed to fetch platform health" });
    }
  });

  // ─── TOTAL PLATFORM CREDITS ──────────────────────────────────────────────
  app.get('/api/admin/total-credits', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const credits = await getTotalPlatformCredits();
      res.json(credits);
    } catch (error) {
      console.error("Error fetching total credits:", error);
      res.status(500).json({ message: "Failed to fetch total credits" });
    }
  });

  // ─── USER ACTIVITY DETAILS ───────────────────────────────────────────────
  app.get('/api/admin/user-activity/:userId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const activity = await getUserActivity(req.params.userId);
      res.json(activity);
    } catch (error) {
      console.error("Error fetching user activity:", error);
      res.status(500).json({ message: "Failed to fetch user activity" });
    }
  });

  // ─── USER CREDIT HISTORY ──────────────────────────────────────────────────
  app.get('/api/admin/credit-history/:userId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const history = await getUserCreditHistory(req.params.userId);
      res.json(history);
    } catch (error) {
      console.error("Error fetching credit history:", error);
      res.status(500).json({ message: "Failed to fetch credit history" });
    }
  });

  // ─── USER CURRENT CREDITS ────────────────────────────────────────────────
  app.get('/api/admin/user-credits/:userId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const credits = await getUserCredits(req.params.userId);
      res.json(credits);
    } catch (error) {
      console.error("Error fetching user credits:", error);
      res.status(500).json({ message: "Failed to fetch user credits" });
    }
  });

  // ─── TIER CONFIG (admin-configurable daily/monthly credit amounts) ───────
  // Previously CREDIT_TIERS was hardcoded in creditsStore.ts — changing it
  // required editing code and redeploying. Now backed by the `tier_config`
  // Supabase table via getAllTierLimits/setTierLimits, with the old hardcoded
  // values used automatically as a fallback if the table is empty or unreachable.
  app.get('/api/admin/tier-config', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const tiers = await getAllTierLimits();
      res.json({ tiers });
    } catch (error) {
      console.error("Error fetching tier config:", error);
      res.status(500).json({ message: "Failed to fetch tier config" });
    }
  });

  app.put('/api/admin/tier-config/:tier', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const tier = req.params.tier;
      const VALID_TIERS = ['free', 'pro'];
      if (!VALID_TIERS.includes(tier)) {
        return res.status(400).json({ message: "Invalid tier — must be free or pro" });
      }
      const dailyAdd = Number(req.body.dailyAdd);
      const maxBalance = Number(req.body.maxBalance);
      if (!Number.isFinite(dailyAdd) || dailyAdd < 0 || !Number.isFinite(maxBalance) || maxBalance < 0) {
        return res.status(400).json({ message: "dailyAdd and maxBalance must be non-negative numbers" });
      }
      if (dailyAdd > maxBalance) {
        return res.status(400).json({ message: "dailyAdd cannot exceed maxBalance" });
      }
      const ok = await setTierLimits(tier, dailyAdd, maxBalance);
      if (!ok) {
        return res.status(500).json({ message: "Failed to save tier config — check server logs / Supabase connectivity" });
      }
      const tiers = await getAllTierLimits();
      res.json({ success: true, tiers });
    } catch (error) {
      console.error("Error saving tier config:", error);
      res.status(500).json({ message: "Failed to save tier config" });
    }
  });

  // ─── FEATURE CREDIT COSTS (admin-configurable per-feature deductions) ────
  // Optional Supabase table (create once in SQL editor):
  //   create table if not exists feature_costs (
  //     feature text primary key,
  //     cost integer not null,
  //     updated_at timestamptz not null default now()
  //   );
  app.get('/api/admin/feature-costs', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      const costs = await getAllFeatureCosts();
      res.json({ costs, defaults: DEFAULT_FEATURE_COSTS });
    } catch (error) {
      console.error("Error fetching feature costs:", error);
      res.status(500).json({ message: "Failed to fetch feature costs" });
    }
  });

  app.put('/api/admin/feature-costs/:feature', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      const feature = req.params.feature;
      const cost = Number(req.body.cost);
      if (!feature || !Number.isFinite(cost) || cost < 0) {
        return res.status(400).json({ message: "feature and non-negative cost required" });
      }
      const ok = await setFeatureCost(feature, cost, req.userId);
      if (!ok) {
        return res.status(500).json({
          message: "Failed to save — ensure feature_costs table exists in Supabase (see server comment)",
        });
      }
      const costs = await getAllFeatureCosts();
      res.json({ success: true, costs });
    } catch (error) {
      console.error("Error saving feature cost:", error);
      res.status(500).json({ message: "Failed to save feature cost" });
    }
  });

  app.get('/api/admin/job-queue', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      const q: any = getQueueStats();
      const stats = await getJobStats(String(req.query.period || "now") as any, req.query.from as string, req.query.to as string, q.queued, q.maxConcurrent, q.running);
      res.json(stats);
    } catch (error) {
      res.status(500).json({ message: "Failed to read job queue" });
    }
  });

  app.get('/api/jobs/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const job = getJob(req.params.id);
      if (!job) return res.status(404).json({ message: "Job not found" });
      if (job.userId !== req.userId) {
        const requester = await storage.getUser(req.userId);
        if (requester?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Forbidden" });
      }
      res.json(job);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch job" });
    }
  });

  // ─── PAYSTACK TRANSACTIONS ───────────────────────────────────────────────
  app.get('/api/admin/paystack-transactions', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const limit = parseInt(req.query.limit as string) || 50;
      const transactions = await getPaystackTransactions(limit);
      res.json(transactions);
    } catch (error: any) {
      console.error("Error fetching Paystack transactions:", error);
      res.status(500).json({ message: "Failed to fetch transactions", detail: error?.message || String(error) });
    }
  });

  // ─── USER FEATURE USAGE ──────────────────────────────────────────────────
  app.get('/api/admin/feature-usage/:userId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const userId = req.params.userId;
      if (!supabaseDb) return res.status(503).json({ message: "Database not available" });
      const { data } = await supabaseDb
        .from("feature_usage")
        .select("*")
        .eq("user_id", userId)
        .order("count", { ascending: false });
      res.json({ available: true, features: data || [] });
    } catch (error) {
      console.error("Error fetching feature usage:", error);
      res.status(500).json({ message: "Failed to fetch feature usage" });
    }
  });

  // ─── MODEL USAGE BY TIER (Detailed) ──────────────────────────────────────
  app.get('/api/admin/model-usage-detailed', supabaseAuth, async (req: any, res: Response) => {
    try {
      const requester = await storage.getUser(req.userId);
      if (requester?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Forbidden" });
      }
      const usage = await getModelUsageByTier();
      res.json(usage);
    } catch (error) {
      console.error("Error fetching model usage:", error);
      res.status(500).json({ message: "Failed to fetch model usage" });
    }
  });

  // ─── DASHBOARD STATS ──────────────────────────────────────────────────────

  app.get('/api/dashboard/stats', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      const chatSessions = await storage.getChatSessionsByUser(userId);
      const learningHistory = await storage.getLearningHistoryByUser(userId);
      const examResults = await storage.getExamResultsByUser(userId);
      
      const xp = learningHistory?.reduce((acc: number, h: any) => acc + (h.xpEarned || 0), 0) || 0;
      const level = Math.floor(xp / 100) + 1;
      const totalCompleted = learningHistory?.filter((h: any) => h.completed)?.length || 0;
      const completionPercent = learningHistory?.length ? Math.round((totalCompleted / learningHistory.length) * 100) : 0;
      const examScores = examResults?.map((e: any) => e.score) || [];
      const avgExamScore = examScores.length ? Math.round(examScores.reduce((a: number, b: number) => a + b, 0) / examScores.length) : 0;
      
      const isTeacher = user?.role === "teacher" || user?.role === "lecturer" || user?.role === "school";
      let teacherStats = null;
      if (isTeacher) {
        const courses = await storage.getCoursesByTeacher(userId) || [];
        const liveSessions = await storage.getLiveSessionsByHost(userId) || [];
        teacherStats = {
          totalStudents: courses.reduce((acc: number, c: any) => acc + (c.enrollmentCount || 0), 0),
          activeCourses: courses.length,
          liveSessions: liveSessions.length,
          earnings: courses.reduce((acc: number, c: any) => acc + ((c.price || 0) * (c.enrollmentCount || 0)), 0),
        };
      }
      
      res.json({ totalSessions: chatSessions?.length || 0, xp, level, streak: Array.from(new Set(learningHistory?.map((h: any) => new Date(h.createdAt).toDateString()) || [])).length, completionPercent, avgExamScore, weakTopics: Array.from(new Set(examResults?.reduce((acc: string[], e: any) => [...acc, ...(e.weakTopics || [])], []) as string[])).slice(0, 5), studyHours: Math.round((learningHistory?.length || 0) * 0.5), teacherStats });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch dashboard stats" });
    }
  });

  // ─── DEVICE SETTINGS SYNC ──────────────────────────────────────────────────
  const sanitizeDevicePreferences = (input: any) => {
    const source = input && typeof input === "object" ? input : {};
    const notifications = source.notifications && typeof source.notifications === "object" ? source.notifications : {};
    return {
      ...(typeof source.showBrowserBtn === "boolean" ? { showBrowserBtn: source.showBrowserBtn } : {}),
      ...(typeof source.dataCollection === "boolean" ? { dataCollection: source.dataCollection } : {}),
      ...(typeof source.sharedLearning === "boolean" ? { sharedLearning: source.sharedLearning } : {}),
      ...(Object.keys(notifications).length ? {
        notifications: {
          messages: typeof notifications.messages === "boolean" ? notifications.messages : true,
          suggestions: typeof notifications.suggestions === "boolean" ? notifications.suggestions : true,
          updates: typeof notifications.updates === "boolean" ? notifications.updates : false,
        },
      } : {}),
    };
  };

  app.get('/api/user/preferences', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!supabaseDb) return res.status(503).json({ message: 'Cloud settings storage is unavailable' });
      const { data, error } = await supabaseDb.from('profiles').select('preferences').eq('id', req.userId).maybeSingle();
      if (error) throw error;
      res.json({ preferences: sanitizeDevicePreferences(data?.preferences || {}) });
    } catch (error: any) {
      console.error('[settings] load preferences failed:', error?.message || error);
      res.status(500).json({ message: 'Could not load settings' });
    }
  });

  app.patch('/api/user/preferences', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!supabaseDb) return res.status(503).json({ message: 'Cloud settings storage is unavailable' });
      const { data, error } = await supabaseDb.from('profiles').select('preferences').eq('id', req.userId).maybeSingle();
      if (error) throw error;
      const preferences = {
        ...(data?.preferences && typeof data.preferences === 'object' ? data.preferences : {}),
        ...sanitizeDevicePreferences(req.body?.preferences),
      };
      const now = new Date().toISOString();
      const saved = data
        ? await supabaseDb.from('profiles').update({ preferences, updated_at: now }).eq('id', req.userId)
        : await supabaseDb.from('profiles').insert({ id: req.userId, preferences, created_at: now, updated_at: now });
      if (saved.error) throw saved.error;
      res.json({ success: true, preferences: sanitizeDevicePreferences(preferences) });
    } catch (error: any) {
      console.error('[settings] save preferences failed:', error?.message || error);
      res.status(500).json({ message: 'Could not save settings' });
    }
  });

  // ─── MEMORY PREFERENCES ──────────────────────────────────────────────────

  app.get('/api/memory/learned-preferences', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const entries = await storage.getMemoryEntriesByUser(userId);
      let aggregated = { preferences: {}, goals: {}, skills: {}, interests: {}, business: {}, writing: {}, autoLearned: { subjects: [] as string[], goals: [] as string[], skills: [] as string[], educationDetails: {} as Record<string, string>, writingStyle: {} as Record<string, string> } };
      (entries || []).forEach((entry: any) => {
        if (entry.type === "auto_learned" && entry.data?.learned) {
          const learned = entry.data.learned;
          if (learned.subjects?.length) { aggregated.autoLearned.subjects = Array.from(new Set([...aggregated.autoLearned.subjects, ...learned.subjects])); aggregated.interests = { primary: aggregated.autoLearned.subjects.join(", ") }; }
          if (learned.goals?.length) { aggregated.autoLearned.goals = Array.from(new Set([...aggregated.autoLearned.goals, ...learned.goals])); aggregated.goals = { learningGoal: aggregated.autoLearned.goals.join(", ") }; }
          if (learned.skills?.length) { aggregated.autoLearned.skills = Array.from(new Set([...aggregated.autoLearned.skills, ...learned.skills])); aggregated.skills = { languages: aggregated.autoLearned.skills.join(", ") }; }
          if (learned.educationDetails) { aggregated.autoLearned.educationDetails = { ...aggregated.autoLearned.educationDetails, ...learned.educationDetails }; aggregated.business = { ...aggregated.business, ...aggregated.autoLearned.educationDetails }; }
          if (learned.writingStyle) { aggregated.autoLearned.writingStyle = { ...aggregated.autoLearned.writingStyle, ...learned.writingStyle }; aggregated.writing = { ...aggregated.writing, ...aggregated.autoLearned.writingStyle }; }
        }
      });
      res.json(aggregated);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch preferences" });
    }
  });

  app.post('/api/memory/preferences', supabaseAuth, async (req: any, res: Response) => {
    try {
      await storage.createMemoryEntry({ userId: req.userId, type: 'preference_manual', data: { ...req.body, timestamp: new Date().toISOString() } });
      res.json({ success: true, message: "Preference saved" });
    } catch (error) {
      res.status(500).json({ message: "Failed to save preference" });
    }
  });

  // ─── COURSES ──────────────────────────────────────────────────────────────

  app.get('/api/courses', supabaseAuth, async (_req: any, res: Response) => {
    try { res.json(await storage.getAllCourses()); } catch (error) { res.status(500).json({ message: "Failed to fetch courses" }); }
  });

  // ─── PROJECTS (old workspace) ────────────────────────────────────────────

  // Project/file/task ids embed their owner (kind_<userId>_<rand>), so ownership is checked on the server for every call.
  const ownsId = (req: any, id: string) => String(id || '').split('_')[1] === req.userId;
  app.get('/api/projects', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getProjectsByUser(req.userId)); } catch (error) { res.status(500).json({ message: "Failed to fetch projects" }); }
  });

  app.get('/api/projects/:id/tasks', supabaseAuth, async (req: any, res: Response) => {
    try { if (!ownsId(req, req.params.id)) return res.status(404).json({ message: 'Not found' }); res.json(await storage.getTasksByProject(req.params.id)); } catch (error) { res.status(500).json({ message: "Failed to fetch tasks" }); }
  });

  // ─── CHAT SESSIONS ─────────────────────────────────────────────────────────

  app.get('/api/chat/sessions', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getChatSessionsByUser(req.userId)); } catch (error) { res.status(500).json({ message: "Failed to fetch chat sessions" }); }
  });

  app.post('/api/chat/sessions', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { title, mode, kbFolderId, kbFolderName } = req.body;
      const summary = kbFolderId ? `KBFOLDER:${kbFolderId}:${kbFolderName || "Folder"}` : "";
      res.json(await storage.createChatSession({ userId: req.userId, title: title || "New Chat", mode: mode || "chat", summary }));
    } catch (error) { res.status(500).json({ message: "Failed to create chat session" }); }
  });

  app.patch('/api/chat/sessions/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { id } = req.params;
      const existing = await storage.getChatSession(id);
      if (!existing || existing.userId !== req.userId) return res.status(403).json({ message: "Unauthorized" });
      res.json(await storage.updateChatSession(id, req.body));
    } catch (error) { res.status(500).json({ message: "Failed to update chat session" }); }
  });

  app.delete('/api/chat/sessions/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { id } = req.params;
      const session = await storage.getChatSession(id);
      if (!session || session.userId !== req.userId) return res.status(403).json({ message: "Unauthorized" });
      await storage.deleteChatSession(id);
      res.json({ message: "Chat session deleted successfully" });
    } catch (error) { res.status(500).json({ message: "Failed to delete chat session" }); }
  });

  // ─── SEARCH ─────────────────────────────────────────────────────────────────

  app.post('/api/chat/search', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { query } = req.body;
      if (!query?.trim()) return res.status(400).json({ message: "Search query is required" });
      res.json(await searchInternetWithGemini(query));
    } catch (error) { res.status(500).json({ message: "Search failed" }); }
  });

  app.post('/api/chat/sessions/bulk-delete', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { sessionIds } = req.body;
      if (!Array.isArray(sessionIds) || sessionIds.length === 0) return res.status(400).json({ message: "Session IDs are required" });
      let deletedCount = 0;
      for (const sessionId of sessionIds) {
        try {
          const session = await storage.getChatSession(sessionId);
          if (session && session.userId === req.userId) { await storage.deleteChatSession(sessionId); deletedCount++; }
        } catch (err) {}
      }
      res.json({ message: `Successfully deleted ${deletedCount} chat sessions`, deletedCount });
    } catch (error) { res.status(500).json({ message: "Failed to delete chat sessions" }); }
  });

  // ─── FILE UPLOAD — ASK LENORY ──────────────────────────────────────────────

  app.post('/api/chat/analyze-file', supabaseAuth, uploadMulter.single('file'), async (req: any, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No file uploaded" });
      
      const userId = req.userId;
      const { originalname, mimetype, buffer } = req.file;
      const { description } = req.body;
      
      let analysis = "";
      let extractedText = "";
      let usedApi = "gemini-vision";
      
      console.log(`🔍 Analyzing your file: ${originalname} (${mimetype})`);

      try {
        const visionResult = await analyzeFileWithGeminiVision(buffer, mimetype, originalname);
        extractedText = visionResult.extractedText || "";

        if (description && description.trim()) {
          try {
            const llmAnalysis = await chatWithAI([{ role: "user", content: `I've extracted the following content from a file:\n\n${extractedText.substring(0, 2000)}\n\nPlease help me with this request about the file:\n${description}` }]);
            analysis = llmAnalysis || "File analyzed successfully";
          } catch (llmErr) {
            analysis = `Extracted Content:\n\n${extractedText.substring(0, 1000)}...`;
          }
        } else {
          analysis = extractedText || "File content extracted successfully";
        }
      } catch (visionErr) {
        console.error("Gemini Vision failed:", visionErr);
        usedApi = "learnory-fallback";
        try {
          analysis = await chatWithAI([{ role: "user", content: `Please help analyze this file: ${originalname} (${mimetype})${description ? `\n\nUser request: ${description}` : ""}` }]);
        } catch (fallbackErr) {
          usedApi = "failed";
          analysis = "Unable to analyze file - please try again";
        }
      }
      
      const fileRecord = await storage.createFileUpload({ userId, fileName: originalname, fileType: mimetype, fileSize: buffer.length, fileUrl: `/api/uploads/${userId}/${nanoid()}`, processingStatus: "completed", extractedText: extractedText || analysis });
      res.json({ fileRecord, analysis, extractedText, usedApi });
    } catch (error) {
      console.error("File upload error:", error);
      res.status(500).json({ message: "Failed to process file" });
    }
  });

  // ─── KNOWLEDGE BASE ──────────────────────────────────────────────────────────
  // (All existing KB endpoints remain – they are already in your code)
  // I'm not repeating them here for brevity, they are kept intact.

  // ─── OLD WEBSITE GENERATOR ENDPOINTS (keep for backward compatibility) ───

  app.get('/api/websites', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getGeneratedWebsitesByUser(req.userId)); } catch (error) { console.error("WEBSITES ERROR:", error); res.status(500).json({ message: "Failed to fetch websites" }); }
  });

  app.get('/api/websites/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const website = await storage.getGeneratedWebsite(req.params.id);
      if (!website) return res.status(404).json({ message: "Website not found" });
      await storage.incrementViewCount(req.params.id);
      res.json(website);
    } catch (error) { res.status(500).json({ message: "Failed to fetch website" }); }
  });

  app.post('/api/websites/generate', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { prompt } = req.body;
      if (!prompt?.trim()) return res.status(400).json({ message: "Prompt is required" });
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      if (tier !== 'pro' && user?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ message: "Website Builder is available on Pro.", error: "TIER_LOCKED", requiredTier: "pro" });
      const gate = await checkCreditGate(userId, user?.email, tier, 10, "Website generation");
      if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });
      const generated = await generateWebsiteWithGemini(prompt);
      const website = await storage.createGeneratedWebsite({ userId, title: generated.title, description: `Generated from: ${prompt.substring(0, 100)}...`, prompt, htmlCode: generated.html || "", cssCode: generated.css || "", jsCode: generated.js || "", tags: [], isFavorite: false });
      if (user?.email !== REAL_ADMIN_EMAIL) await deductCredits(userId, 10);
      res.json(website);
    } catch (error) { res.status(500).json({ message: `Failed to generate website: ${error instanceof Error ? error.message : "Unknown error"}` }); }
  });

  app.patch('/api/websites/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { title, description, htmlCode, cssCode, jsCode, isFavorite } = req.body;
      const updated = await storage.updateGeneratedWebsite(req.params.id, { ...(title && { title }), ...(description && { description }), ...(htmlCode && { htmlCode }), ...(cssCode && { cssCode }), ...(jsCode && { jsCode }), ...(isFavorite !== undefined && { isFavorite }) });
      if (!updated) return res.status(404).json({ message: "Website not found" });
      res.json(updated);
    } catch (error) { res.status(500).json({ message: "Failed to update website" }); }
  });

  app.delete('/api/websites/:id', supabaseAuth, async (req: any, res: Response) => {
    try { await storage.deleteGeneratedWebsite(req.params.id); res.json({ message: "Website deleted successfully" }); } catch (error) { res.status(500).json({ message: "Failed to delete website" }); }
  });

  // Previously free and unlimited on any tier despite calling a real Gemini
  // model — matches the existing 10-credit generate gate's pattern, at a
  // lower cost since explain/debug are cheaper single calls than a full
  // generate.
  app.post('/api/websites/:id/explain', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      const gate = await checkCreditGate(userId, user?.email, tier, 2, "Explain code");
      if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });
      const website = await storage.getGeneratedWebsite(req.params.id);
      if (!website) return res.status(404).json({ message: "Website not found" });
      const explanation = await explainCodeForBeginners(website.htmlCode, website.cssCode, website.jsCode || "");
      if (user?.email !== REAL_ADMIN_EMAIL) await deductCredits(userId, 2);
      res.json({ explanation });
    } catch (error) { res.status(500).json({ message: "Failed to explain code" }); }
  });

  app.post('/api/websites/:id/debug', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { debugPrompt } = req.body;
      if (!debugPrompt?.trim()) return res.status(400).json({ message: "Debug prompt is required" });
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      const gate = await checkCreditGate(userId, user?.email, tier, 3, "Debug code");
      if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });
      const website = await storage.getGeneratedWebsite(req.params.id);
      if (!website) return res.status(404).json({ message: "Website not found" });
      const debugResult = await debugCodeWithLENORY(website.htmlCode, website.cssCode, website.jsCode || "", debugPrompt);
      await storage.updateGeneratedWebsite(req.params.id, { htmlCode: debugResult.htmlCode, cssCode: debugResult.cssCode, jsCode: debugResult.jsCode });
      if (user?.email !== REAL_ADMIN_EMAIL) await deductCredits(userId, 3);
      res.json({ success: true, updates: { html: debugResult.htmlCode !== website.htmlCode, css: debugResult.cssCode !== website.cssCode, js: (debugResult.jsCode || "") !== (website.jsCode || "") } });
    } catch (error) { res.status(500).json({ success: false, message: error instanceof Error ? error.message : "Debug failed" }); }
  });

  // ─── NEW WEBSITE BUILDER ENDPOINTS ─────────────────────────────────────────

  app.get('/api/website/apps', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const apps = await storage.getAppProjects(userId);
      res.json(apps);
    } catch (error) {
      console.error("Error fetching apps:", error);
      res.status(500).json({ message: "Failed to fetch apps" });
    }
  });

  app.get('/api/website/apps/:id', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const app = await storage.getAppProject(req.params.id);
      if (!app) return res.status(404).json({ message: "App not found" });
      if (app.user_id !== userId) return res.status(403).json({ message: "Unauthorized" });
      res.json(app);
    } catch (error) {
      console.error("Error fetching app:", error);
      res.status(500).json({ message: "Failed to fetch app" });
    }
  });

  app.post('/api/website/generate', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { prompt, mode = 'plan' } = req.body;
      if (!prompt?.trim()) {
        return res.status(400).json({ message: "Prompt is required" });
      }
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      if (mode === 'build' && tier === 'free' && user?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({
          message: "Build mode is available on Pro.",
          error: "TIER_LOCKED",
          requiredTier: "pro"
        });
      }
      const gate = await checkCreditGate(userId, user?.email, tier, 10, "App generation");
      if (!gate.allowed) {
        return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });
      }
      const generated = await generateWebsiteWithGemini(prompt);
      const app = await storage.createAppProject({
        user_id: userId,
        title: generated.title || "My App",
        description: prompt,
        html_code: generated.html || "",
        css_code: generated.css || "",
        js_code: generated.js || "",
        framework: "html-css-js",
        is_template: false,
        is_published: false,
      });
      if (user?.email !== REAL_ADMIN_EMAIL) {
        await deductCredits(userId, 10);
      }
      logApiUsage("website-generator", userId, "/api/website/generate");
      res.status(201).json(app);
    } catch (error) {
      console.error("Error generating app:", error);
      res.status(500).json({ message: "Failed to generate app" });
    }
  });

  app.patch('/api/website/apps/:id', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { id } = req.params;
      const updates = req.body;
      const app = await storage.getAppProject(id);
      if (!app) return res.status(404).json({ message: "App not found" });
      if (app.user_id !== userId) return res.status(403).json({ message: "Unauthorized" });
      const updated = await storage.updateAppProject(id, updates);
      res.json(updated);
    } catch (error) {
      console.error("Error updating app:", error);
      res.status(500).json({ message: "Failed to update app" });
    }
  });

  app.delete('/api/website/apps/:id', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { id } = req.params;
      const app = await storage.getAppProject(id);
      if (!app) return res.status(404).json({ message: "App not found" });
      if (app.user_id !== userId) return res.status(403).json({ message: "Unauthorized" });
      await storage.deleteAppProject(id);
      res.json({ message: "App deleted successfully" });
    } catch (error) {
      console.error("Error deleting app:", error);
      res.status(500).json({ message: "Failed to delete app" });
    }
  });

  app.get('/api/website/favorites', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const favorites = await storage.getFavoriteAppProjects(userId);
      res.json(favorites);
    } catch (error) {
      console.error("Error fetching favorites:", error);
      res.status(500).json({ message: "Failed to fetch favorites" });
    }
  });

  // ─── TEMPLATES ──────────────────────────────────────────────────────────────

  app.get('/api/website/templates', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const { category } = req.query;
      const templates = await storage.getTemplates(category as string);
      res.json(templates);
    } catch (error) {
      console.error("Error fetching templates:", error);
      res.status(500).json({ message: "Failed to fetch templates" });
    }
  });

  app.post('/api/website/templates', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { appId, title, description, category, isPublic } = req.body;
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      if (tier === 'free' && user?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Creating templates is a Pro feature." });
      }
      const app = await storage.getAppProject(appId);
      if (!app || app.user_id !== userId) return res.status(403).json({ message: "Unauthorized" });
      const template = await storage.createTemplate({
        creator_id: userId,
        title: title || app.title,
        description: description || app.description,
        category: category || 'general',
        html_code: app.html_code || '',
        css_code: app.css_code || '',
        js_code: app.js_code || '',
        is_public: isPublic || false,
      });
      res.status(201).json(template);
    } catch (error) {
      console.error("Error creating template:", error);
      res.status(500).json({ message: "Failed to create template" });
    }
  });

  // ─── DEPLOYMENT ─────────────────────────────────────────────────────────────

  app.post('/api/website/deploy/:appId', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { appId } = req.params;
      const { platform, domain } = req.body;
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      if (tier === 'free' && user?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ message: "Deployment is a Pro feature." });
      }
      const app = await storage.getAppProject(appId);
      if (!app || app.user_id !== userId) return res.status(403).json({ message: "Unauthorized" });
      const deployment = await storage.createDeployment({
        project_id: appId,
        platform: platform || 'vercel',
        status: 'success',
        url: domain ? `https://${domain}` : `https://${appId}.lenory.app`,
      });
      logApiUsage("deployment", userId, "/api/website/deploy");
      res.json(deployment);
    } catch (error) {
      console.error("Error deploying app:", error);
      res.status(500).json({ message: "Failed to deploy app" });
    }
  });

  app.get('/api/website/deployments/:appId', supabaseAuth, requireProEntitlement, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { appId } = req.params;
      const app = await storage.getAppProject(appId);
      if (!app || app.user_id !== userId) return res.status(403).json({ message: "Unauthorized" });
      const deployments = await storage.getDeployments(appId);
      res.json(deployments);
    } catch (error) {
      console.error("Error fetching deployments:", error);
      res.status(500).json({ message: "Failed to fetch deployments" });
    }
  });

  // ─── ADVANCED FEATURES (Placeholders) ──────────────────────────────────────

  app.post('/api/advanced/ocr', supabaseAuth, uploadMulter.single('image'), async (req: any, res: Response) => {
    if (!req.file) return res.status(400).json({ message: "No image provided" });
    if (!req.file.buffer?.length) return res.status(400).json({ message: "Empty image file" });
    try {
      const { extractTextFromImage } = await import('./gemini');
      const base64 = req.file.buffer.toString('base64');
      const text = await extractTextFromImage(base64, req.file.mimetype || "image/jpeg");
      if (!text) return res.json({ text: "", message: "No readable text was found in this image." });
      res.json({ text });
    } catch (error: any) {
      console.error("OCR route error:", error);
      const msg = String(error?.message || "OCR processing failed. Please try again.").slice(0, 300);
      res.status(500).json({ message: msg });
    }
  });

  app.post('/api/advanced/transcribe-audio', supabaseAuth, uploadMulter.single('audio'), async (req: any, res: Response) => {
    if (!req.file) return res.status(400).json({ message: "No audio provided" });
    res.json({ message: "Audio transcription coming soon." });
  });

  app.post('/api/advanced/summarize-video', supabaseAuth, uploadMulter.single('video'), async (req: any, res: Response) => {
    if (!req.file) return res.status(400).json({ message: "No video provided" });
    const MAX_INLINE_VIDEO_BYTES = 20 * 1024 * 1024; // 20MB — larger videos need a resumable upload API, not yet supported
    if (req.file.buffer.length > MAX_INLINE_VIDEO_BYTES) {
      return res.status(413).json({ message: "This video is too large (max 20MB for now). Try a shorter clip or compress it first." });
    }
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      if (!geminiKey) return res.status(500).json({ message: "Gemini API key not configured" });
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const base64 = req.file.buffer.toString('base64');
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("VIDEO_TIMEOUT")), 60000)
      );
      const { geminiModelCandidates } = await import("./aiRouter");
      const models = geminiModelCandidates(true);
      let summary = "";
      let lastVideoErr: any = null;
      for (const model of models) {
        try {
          const summaryPromise = ai.models.generateContent({
            model,
            contents: [{
              role: "user",
              parts: [
                { inlineData: { mimeType: req.file.mimetype || "video/mp4", data: base64 } },
                { text: "Watch this video and provide: 1) A clear summary of what it covers, 2) The key points a student should remember, organized as a short list. Focus on educational content — if it's a lecture or tutorial, structure the summary around the main topics covered in order." },
              ],
            }] as any,
          });
          const response = await Promise.race([summaryPromise, timeoutPromise]);
          summary = String((response as any).text || "").trim();
          if (summary) {
            console.log(`[video] ok via ${model}`);
            break;
          }
          lastVideoErr = new Error(`${model}: empty`);
        } catch (e) {
          lastVideoErr = e;
          console.warn(`[video] ${model}:`, String((e as any)?.message || e).slice(0, 120));
        }
      }
      if (!summary) {
        console.error("Video summarization error:", lastVideoErr?.message || lastVideoErr);
        return res.status(500).json({ message: "Video summarization failed. Please try again with a shorter clip." });
      }
      return res.json({ summary });
    } catch (error: any) {
      console.error("Video summarization error:", error?.message || error);
      res.status(500).json({ message: "Video summarization failed. Please try again with a shorter clip." });
    }
  });

  app.post('/api/advanced/schedule-sync', supabaseAuth, async (req: any, res: Response) => {
    const { folderId, interval } = req.body;
    res.json({ message: `Scheduled sync for folder ${folderId} at ${interval} coming soon.` });
  });

  // ─── LIVE SESSION ROUTES ─────────────────────────────────────────────────────

  app.get('/api/live-sessions', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getLiveSessionsByHost(req.userId)); } catch (error) { res.status(500).json({ message: "Failed to fetch sessions" }); }
  });

  app.post('/api/live-sessions', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { title, settings } = req.body;
      res.json(await storage.createLiveSession({ hostId: req.userId, title, status: 'active', participants: [req.userId], settings: settings || {} }));
    } catch (error) { res.status(500).json({ message: "Failed to create session" }); }
  });

  app.patch('/api/live-sessions/:id', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.updateLiveSession(req.params.id, req.body)); } catch (error) { res.status(500).json({ message: "Failed to update session" }); }
  });

  // ─── STUDY PLANS ────────────────────────────────────────────────────────────

  app.get('/api/study-plans', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getStudyPlansByUser(req.userId)); } catch (error) { res.status(500).json({ message: "Failed to fetch study plans" }); }
  });

  app.get('/api/study-plans/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const plan = await storage.getStudyPlan(req.params.id);
      if (!plan) return res.status(404).json({ message: "Study plan not found" });
      if (plan.userId !== req.userId) return res.status(403).json({ message: "Unauthorized" });
      res.json(plan);
    } catch (error) { res.status(500).json({ message: "Failed to fetch study plan" }); }
  });

  app.post('/api/study-plans', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { title, subjects, examType, deadline, hoursPerDay, weakAreas, schedule } = req.body;
      if (!title || !subjects || subjects.length === 0) return res.status(400).json({ message: "Title and subjects are required" });
      res.json(await storage.createStudyPlan({ userId: req.userId, title, subjects, examType, deadline: deadline ? new Date(deadline) : null, hoursPerDay, weakAreas, schedule, progress: { completedDays: 0, totalDays: schedule?.days?.length || 0 } }));
    } catch (error) { res.status(500).json({ message: "Failed to create study plan" }); }
  });

  app.post('/api/study-plans/generate', supabaseAuth, async (req: any, res: Response) => {
    let trialAccess: { allowed: boolean; isTrial: boolean; resetsAt: string | null } | null = null;
    try {
      const { subjects, examType, deadline, hoursPerDay, weakAreas, goal } = req.body;
      if (!subjects || subjects.length === 0) return res.status(400).json({ message: "Subjects are required" });
      trialAccess = await consumeFreeFeatureTrial(req.userId, "study_plan_generation", "Study Plan", "book-open");
      if (!trialAccess.allowed) return res.status(402).json({ error: "FREE_TRIAL_EXHAUSTED", message: "Your free Study Plan generations are used. Subscribe to Pro for expanded access or wait for the reset.", resetsAt: trialAccess.resetsAt });
      const daysUntilDeadline = deadline ? Math.ceil((new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : 30;
      const prompt = `Generate a detailed study plan for a student preparing for ${examType || "exams"}.\n\nSubjects: ${subjects.join(", ")}\nDays available: ${daysUntilDeadline} days\nStudy hours per day: ${hoursPerDay || 3} hours\n${weakAreas?.length ? `Weak areas: ${weakAreas.join(", ")}` : ""}\n${goal ? `Goal: ${goal}` : ""}\n\nRespond in JSON with title, summary, days, tips and weeklyGoals.`;
      const aiResponse = await chatWithGemini([
        { role: "system", content: "You are an expert educational planner. Always respond with valid JSON." },
        { role: "user", content: prompt },
      ]);
      const first = aiResponse.indexOf("{");
      const last = aiResponse.lastIndexOf("}");
      const parsed = first >= 0 && last > first ? JSON.parse(aiResponse.slice(first, last + 1)) : null;
      if (!parsed || !Array.isArray(parsed.days)) throw new Error("The study-plan model returned invalid JSON.");
      return res.json(await storage.createStudyPlan({
        userId: req.userId, title: parsed.title || `Study Plan for ${subjects.join(", ")}`, subjects, examType,
        deadline: deadline ? new Date(deadline) : null, hoursPerDay, weakAreas, schedule: parsed,
        progress: { completedDays: 0, totalDays: parsed.days.length },
      }));
    } catch (error) {
      if (trialAccess?.isTrial && trialAccess.resetsAt) await releaseFeatureTrial(req.userId, "study_plan_generation", trialAccess.resetsAt);
      return res.status(500).json({ message: "Failed to generate study plan" });
    }
  });

  app.patch('/api/study-plans/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const existingPlan = await storage.getStudyPlan(req.params.id);
      if (!existingPlan) return res.status(404).json({ message: "Study plan not found" });
      if (existingPlan.userId !== req.userId) return res.status(403).json({ message: "Unauthorized" });
      res.json(await storage.updateStudyPlan(req.params.id, req.body));
    } catch (error) { res.status(500).json({ message: "Failed to update study plan" }); }
  });

  // ─── TRANSCRIPT ROUTES ──────────────────────────────────────────────────────

  app.post('/api/transcripts', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { sessionId, segments, audioUrl } = req.body;
      res.json(await storage.createTranscript({ sessionId, segments, audioUrl, createdById: req.userId }));
    } catch (error) { res.status(500).json({ message: "Failed to create transcript" }); }
  });

  // ─── LESSON ROUTES ──────────────────────────────────────────────────────────

  app.get('/api/lessons', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { courseId } = req.query;
      res.json(courseId ? await storage.getLessonsByCourse(courseId as string) : []);
    } catch (error) { res.status(500).json({ message: "Failed to fetch lessons" }); }
  });

  app.post('/api/lessons/generate', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { transcriptText, courseId } = req.body;
      const lessonData = await generateLesson(transcriptText);
      res.json(await storage.createLesson({ courseId: courseId || null, title: lessonData.title, content: lessonData, createdById: req.userId }));
    } catch (error) { res.status(500).json({ message: "Failed to generate lesson" }); }
  });

  // ─── COURSE ROUTES ──────────────────────────────────────────────────────────

  app.get('/api/courses', supabaseAuth, async (req: any, res: Response) => {
    try {
      const user = await storage.getUser(req.userId);
      res.json((user?.role === 'teacher' || user?.role === 'lecturer' || user?.role === 'school') ? await storage.getCoursesByTeacher(req.userId) : await storage.getAllCourses());
    } catch (error) { res.status(500).json({ message: "Failed to fetch courses" }); }
  });

  app.post('/api/courses', supabaseAuth, uploadMulter.array('materials', 10), async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { title, description, price, category, duration } = req.body;
      const files = req.files as any[];
      let materials: any[] = [];
      if (files && files.length > 0) {
        materials = await Promise.all(files.map(async (file) => {
          let extractedContent = null;
          if (file.mimetype === 'application/pdf') {
            try {
              extractedContent = await analyzeFileWithGeminiVision(file.buffer, file.mimetype, "Extract key learning content from this educational material");
            } catch (err) {}
          }
          return { name: file.originalname, size: file.size, type: file.mimetype, uploadedAt: new Date().toISOString(), extractedContent };
        }));
      }
      let syllabus = null;
      if (materials.length > 0 && materials.some(m => m.extractedContent)) {
        const contentSummary = materials.filter(m => m.extractedContent).map(m => m.extractedContent).join('\n\n');
        try {
          const syllabusResponse = await chatWithGemini([{ role: "system", content: "You are an educational curriculum designer." }, { role: "user", content: `Generate a structured syllabus in JSON format from:\n${contentSummary.substring(0, 5000)}` }]);
          const jsonMatch = syllabusResponse.match(/\{[\s\S]*\}/);
          if (jsonMatch) syllabus = JSON.parse(jsonMatch[0]);
        } catch (err) {}
      }
      const course = await storage.createCourse({ teacherId: userId, title, description, price: price || '0', syllabus, isPublished: true, schoolId: null });
      await storage.updateCourse(course.id, { syllabus: { ...syllabus, category, duration, materials } });
      res.json(course);
    } catch (error) { res.status(500).json({ message: "Failed to create course" }); }
  });

  app.post('/api/courses/generate-syllabus', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { topic } = req.body;
      const user = await storage.getUser(req.userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      const gate = await checkCreditGate(req.userId, user?.email, tier, 5, "Course syllabus generation");
      if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });
      const syllabus = await generateSyllabus(topic);
      if (user?.email !== REAL_ADMIN_EMAIL) await deductCredits(req.userId, 5);
      res.json(syllabus);
    } catch (error) { res.status(500).json({ message: "Failed to generate syllabus" }); }
  });

  // ─── QUIZ ROUTES ─────────────────────────────────────────────────────────────

  app.get('/api/quizzes', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { courseId } = req.query;
      res.json(courseId ? await storage.getQuizzesByCourse(courseId as string) : []);
    } catch (error) { res.status(500).json({ message: "Failed to fetch quizzes" }); }
  });

  app.post('/api/quizzes', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { courseId, title, description, difficulty, timeLimit, questions, rubric } = req.body;
      res.json(await storage.createQuiz({ courseId, title, description, difficulty: difficulty || 'medium', timeLimit, questions, rubric, createdById: req.userId }));
    } catch (error) { res.status(500).json({ message: "Failed to create quiz" }); }
  });

  app.post('/api/quiz-attempts', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { quizId, answers } = req.body;
      const quiz = await storage.getQuiz(quizId);
      if (!quiz) return res.status(404).json({ message: "Quiz not found" });
      const grading = await gradeQuiz(answers, quiz.rubric);
      const attempt = await storage.createQuizAttempt({ quizId, studentId: req.userId, answers, score: grading.score.toString(), feedback: grading });
      await storage.createMemoryEntry({ userId: req.userId, type: 'quiz_result', data: { quizId, score: grading.score, weakTopics: grading.feedback.filter((f: any) => f.points < f.maxPoints).map((f: any) => f.topic) } });
      res.json(attempt);
    } catch (error) { res.status(500).json({ message: "Failed to submit quiz attempt" }); }
  });

  // ─── FILE UPLOAD (generic) ──────────────────────────────────────────────────

  app.post('/api/files/upload', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { fileName, fileType, fileSize, fileUrl } = req.body;
      res.json(await storage.createFileUpload({ userId: req.userId, fileName, fileType, fileSize, fileUrl, processingStatus: 'pending', extractedText: null }));
    } catch (error) { res.status(500).json({ message: "Failed to upload file" }); }
  });

  // ─── NOTES & EXPORT ─────────────────────────────────────────────────────────

  app.post('/api/notes/summarize', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { text, length } = req.body;
      res.json({ summary: await summarizeText(text, length || 'medium') });
    } catch (error) { res.status(500).json({ message: "Failed to summarize" }); }
  });

  app.post('/api/notes/flashcards', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { text } = req.body;
      res.json(await generateFlashcards(text));
    } catch (error) { res.status(500).json({ message: "Failed to generate flashcards" }); }
  });

  // ─── PURCHASE / MARKETPLACE ─────────────────────────────────────────────────

  app.post('/api/purchases', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const courseId = String(req.body?.courseId || "");
      const user = await storage.getUser(userId);
      if (!user?.email) return res.status(400).json({ message: "User email required for payment" });
      if (!courseId) return res.status(400).json({ message: "Course ID is required" });

      // Never trust a client-supplied amount. Read the published course price
      // from the database and bind it to the pending purchase/reference.
      const course = await storage.getCourse(courseId);
      if (!course || !course.isPublished) return res.status(404).json({ message: "Published course not found" });
      const amountNaira = Number(course.price || 0);
      const amountInKobo = Math.round(amountNaira * 100);
      if (!Number.isFinite(amountNaira) || amountNaira <= 0 || !Number.isSafeInteger(amountInKobo) || amountInKobo <= 0) {
        return res.status(400).json({ message: "This course does not have a valid paid price" });
      }
      const previousPurchases = await storage.getPurchasesByBuyer(userId);
      if (previousPurchases.some((p: any) => p.courseId === courseId && p.paymentStatus === "completed")) {
        return res.status(409).json({ message: "You already own this course" });
      }

      const reference = `LENORY_${nanoid(16)}`;
      const purchase = await storage.createPurchase({
        buyerId: userId, courseId, amount: amountNaira.toFixed(2),
        paymentStatus: "pending", paystackReference: reference,
      });
      try {
        const paymentInit = await initializePayment(user.email, amountInKobo, reference, {
          type: "course_purchase", courseId, userId, purchaseId: purchase.id, email: user.email,
        });
        if (!paymentInit.status || !paymentInit.data?.authorization_url) {
          await storage.updatePurchaseStatus(purchase.id, "failed");
          return res.status(502).json({ message: "Paystack could not initialize this course payment" });
        }
        return res.json({
          purchase, authorizationUrl: paymentInit.data.authorization_url,
          accessCode: paymentInit.data.access_code, reference: paymentInit.data.reference,
        });
      } catch (paystackError) {
        await storage.updatePurchaseStatus(purchase.id, "failed").catch(() => {});
        return res.status(502).json({ message: "Paystack is temporarily unavailable. No course payment was started." });
      }
    } catch (error) {
      console.error("[coursePurchase] initialization failed:", error);
      return res.status(500).json({ message: "Failed to create purchase" });
    }
  });

  app.post('/api/purchases/verify', supabaseAuth, async (req: any, res: Response) => {
    try {
      const reference = String(req.body?.reference || "").trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(reference)) return res.status(400).json({ message: "A valid payment reference is required" });
      const verification = await verifyPayment(reference);
      if (!verification.status || verification.data?.status !== "success") {
        return res.json({ success: false, verified: false, status: verification.data?.status || "unknown" });
      }
      if (verification.data.currency !== "NGN") return res.status(400).json({ message: "Course payment currency must be NGN" });

      const userId = req.userId;
      const metadata = verification.data.metadata || {};
      if (metadata.type !== "course_purchase" || metadata.userId !== userId) {
        return res.status(403).json({ message: "This payment does not belong to your LENORY account or a course purchase." });
      }
      const purchases = await storage.getPurchasesByBuyer(userId);
      const purchase = purchases.find((p: any) => p.paystackReference === reference);
      if (!purchase) return res.status(404).json({ message: "Purchase not found" });
      if (String(metadata.purchaseId || "") !== String(purchase.id) || String(metadata.courseId || "") !== String(purchase.courseId)) {
        return res.status(403).json({ message: "Payment metadata does not match this purchase." });
      }
      const account = await storage.getUser(userId);
      if (!paymentEmailMatches(account?.email, verification.data.customer?.email) ||
          (metadata.email && !paymentEmailMatches(account?.email, metadata.email))) {
        return res.status(403).json({ message: "Paystack customer email does not match your LENORY account." });
      }
      const expectedKobo = Math.round(Number(purchase.amount) * 100);
      if (!Number.isSafeInteger(expectedKobo) || expectedKobo <= 0 || Number(verification.data.amount) !== expectedKobo) {
        return res.status(400).json({ message: "The verified amount does not match the database course price." });
      }
      if (purchase.paymentStatus === "completed") return res.json({ success: true, verified: true, duplicate: true });
      const updated = await storage.updatePurchaseStatus(purchase.id, "completed");
      if (!updated) return res.status(503).json({ message: "Payment verified, but course access could not be updated yet. Retry verification." });
      return res.json({ success: true, verified: true, duplicate: false });
    } catch (error) {
      console.error("[coursePurchase] verification failed:", error);
      return res.status(500).json({ message: "Payment verification failed" });
    }
  });

  // ─── ANALYTICS ──────────────────────────────────────────────────────────────

  app.post('/api/analytics/event', supabaseAuth, async (req: any, res: Response) => {
    try {
      await storage.createAnalyticsEvent({ userId: req.userId, eventType: req.body.eventType, eventData: req.body.eventData, schoolId: null });
      res.json({ success: true });
    } catch (error) { res.status(500).json({ message: "Failed to create analytics event" }); }
  });

  // ─── MEMORY ENTRIES ─────────────────────────────────────────────────────────

  app.get('/api/memory/entries', supabaseAuth, async (req: any, res: Response) => {
    try { res.json((await storage.getMemoryEntriesByUser(req.userId)).filter((m: any) => m.type !== 'capabilities')); } catch (error) { res.status(500).json({ message: "Failed to fetch memory entries" }); }
  });

  // ─── GENERATE LESSON ────────────────────────────────────────────────────────

  app.post('/api/generate-lesson', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { text } = req.body;
      if (!text) return res.status(400).json({ message: "Transcript text is required" });
      res.json(await generateLesson(text));
    } catch (error) { res.status(500).json({ message: "Failed to generate lesson" }); }
  });

  app.post('/api/generate-lesson-from-text', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { text, recordingId } = req.body;
      if (!text?.trim()) return res.status(400).json({ message: "Text is required" });
      const geminiData = await generateLessonFromTextWithGemini(text);
      res.json(await storage.createGeneratedLesson({ userId, recordingId: recordingId || null, title: geminiData.title, objectives: geminiData.objectives, keyPoints: geminiData.keyPoints, summary: geminiData.summary, originalText: text }));
    } catch (error) { res.status(500).json({ message: "Failed to generate lesson" }); }
  });

  // ─── AI FIX TEXT ────────────────────────────────────────────────────────────

  app.post('/api/ai-fix-text', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { text } = req.body;
      if (!text?.trim()) return res.status(400).json({ message: "Text is required" });
      res.json(await fixTextWithLENORY(text));
    } catch (error) { res.status(500).json({ message: "Failed to fix text" }); }
  });

  // ─── SUMMARIZE AND CORRECT ─────────────────────────────────────────────────

  app.post('/api/summarize-and-correct', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { text } = req.body;
      if (!text) return res.status(400).json({ message: "Text is required" });
      const response = await chatWithAI([{ role: "user", content: `Fix spelling and grammar, then summarize in 2-3 sentences. Extract key points.\n\nText: ${text.slice(0, 500)}\n\nFormat:\nCORRECTED: [fixed text]\nSUMMARY: [2-3 sentences]\nKEY_WORDS: [keywords]` }]);
      const correctedMatch = response.match(/CORRECTED:\s*([\s\S]*?)(?:\nSUMMARY:|$)/);
      const summaryMatch = response.match(/SUMMARY:\s*([\s\S]*?)(?:\nKEY_WORDS:|$)/);
      const keywordsMatch = response.match(/KEY_WORDS:\s*(.+?)$/);
      res.json({ correctedText: correctedMatch ? correctedMatch[1].trim() : text, summary: summaryMatch ? summaryMatch[1].trim() : "", keywords: keywordsMatch ? keywordsMatch[1].trim().split(',').map((k: string) => k.trim()) : [] });
    } catch (error) { res.status(500).json({ message: "Failed to process text" }); }
  });

  // ─── HTTP SERVER & WEBSOCKETS ──────────────────────────────────────────────

  const httpServer = createServer(app);

  // All WebSocket endpoints use noServer and share one path-aware upgrade
  // dispatcher. Multiple path-bound WebSocketServer({ server, path }) instances
  // each register their own upgrade listener; a non-matching listener can reject
  // another endpoint's upgrade before its intended handler sees it.
  const wss = new WebSocketServer({ noServer: true });
  const geminiLiveWss = new WebSocketServer({ noServer: true });
  const liveAiTtsWss = attachLiveAiTtsProxy({
    verifyTicket: verifyWebSocketTicket,
    authorizeSession: async (userId, sessionId) => {
      if (!supabaseAdmin) return false;
      const { data, error } = await supabaseAdmin
        .from("live_ai_session_billing")
        .select("session_id")
        .eq("session_id", sessionId)
        .eq("user_id", userId)
        .is("ended_at", null)
        .maybeSingle();
      return !error && !!data;
    },
  });
  attachWebSocketUpgradeRouter(httpServer, {
    "/ws": wss,
    "/ws/gemini-live": geminiLiveWss,
    "/ws/live-ai-tts": liveAiTtsWss,
  });

  geminiLiveWss.on('connection', (ws: WebSocket, req) => {
    const url = new URL(req.url || '', `http://${req.headers.host}`);
    const ticket = url.searchParams.get('ticket') || '';
    const auth = verifyWebSocketTicket(ticket);
    if (!auth) {
      console.warn("Rejected unauthenticated Gemini Live WebSocket handshake");
      ws.close(4401, "Unauthorized");
      return;
    }
    const chatSessionId = url.searchParams.get('sessionId') || '';
    handleGeminiLiveConnection(ws, auth.userId, chatSessionId);
  });

  wss.on('connection', (ws: WebSocket) => {
    console.log('New WebSocket connection established');
    const audioBuffer: Buffer[] = [];

    ws.on('message', async (message: string) => {
      try {
        const data = JSON.parse(message.toString());

        if (data.type === 'audio_chunk' && data.data) {
          const base64Data = data.data.split(',')[1];
          if (base64Data) {
            audioBuffer.push(Buffer.from(base64Data, 'base64'));

            if (audioBuffer.length >= 2) {
              const combinedAudio = Buffer.concat(audioBuffer);
              const tempDir = os.tmpdir();
              const tempFile = path.join(tempDir, `audio_${Date.now()}.webm`);
              
              fs.writeFileSync(tempFile, combinedAudio);
              
              try {
                const transcription = await transcribeAudio(tempFile);
                ws.send(JSON.stringify({
                  type: 'transcript_segment',
                  data: { speaker: 'Speaker', text: transcription.text, timestamp: Date.now() },
                }));
                fs.unlinkSync(tempFile);
              } catch (transcriptionError) {
                console.error('Transcription error:', transcriptionError);
                if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
                ws.send(JSON.stringify({ type: 'error', data: { message: 'Transcription failed' } }));
              }
              audioBuffer.length = 0;
            }
          }
        }
      } catch (error) {
        console.error('WebSocket error:', error);
      }
    });

    ws.on('close', () => {
      console.log('WebSocket connection closed');
      audioBuffer.length = 0;
    });
  });

  // ─── TOPIC EXPLANATION ──────────────────────────────────────────────────────

  app.post('/api/explain-topic', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { subject, topic, difficulty = 'medium' } = req.body;
      if (!subject?.trim() || !topic?.trim()) return res.status(400).json({ message: "Subject and topic are required" });
      const existing = await storage.getTopicExplanation(userId, subject, topic);
      if (existing) return res.json(existing);
      const explanation = await explainTopicWithLENORY(subject, topic, difficulty);
      const imagePrompt = `${subject} - ${topic}. Create a clear, accurate educational illustration that supports the explanation.`;
      // Optional illustration uses the same fal allowlist, private storage,
      // trial/credit gate and reservation/settlement path as chat image generation.
      const { generateBillableImage } = await import("./imageStudio");
      const generatedImage = await generateBillableImage(
        userId, "flux_3_klein", { prompt: imagePrompt, aspectRatio: "16:9" }, { prompt: imagePrompt, topic }
      );
      const stored = await storage.createTopicExplanation({ userId, subject, topic, explanation: explanation.explanation, examples: explanation.examples, relatedTopics: explanation.relatedTopics });
      await storage.createLearningHistory({ userId, subject, topic });
      res.json({ ...stored, imageUrl: generatedImage?.url || null, imageId: generatedImage?.id || null });
    } catch (error) {
      console.error("Error explaining topic:", error);
      res.status(500).json({ message: "Failed to explain topic" });
    }
  });

  // ─── GENERATE IMAGE ─────────────────────────────────────────────────────────

  // The standalone image page is gone: pictures are made in chat (generate_image tool) so credits, caps and the mode rules always apply.
  app.post('/api/generate-image', supabaseAuth, (_req: any, res: Response) => res.status(410).json({ message: 'Image generation now happens in chat. Ask LENORY to make the picture.' }));

  app.get('/api/generated-images', supabaseAuth, async (req: any, res: Response) => {
    try {
      const rows: any[] = await storage.getGeneratedImagesByUser(req.userId);
      const { getSignedImageUrlForUser } = await import("./imageStudio");
      const images = (await Promise.all((rows || []).map(async (row) => {
        const imageUrl = await getSignedImageUrlForUser(req.userId, row);
        return imageUrl ? { ...row, imageUrl } : null;
      }))).filter(Boolean);
      res.json(images);
    } catch (error) { res.status(500).json({ message: "Failed to fetch generated images" }); }
  });

  app.delete('/api/generated-images/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { deleteOwnImage } = await import("./imageStudio");
      const deleted = await deleteOwnImage(req.userId, String(req.params.id || ""));
      if (!deleted) return res.status(404).json({ message: "Image not found" });
      res.json({ message: "Image deleted successfully", id: req.params.id });
    } catch (error) { res.status(500).json({ message: "Failed to delete image" }); }
  });

  // ─── LEARNING HISTORY ───────────────────────────────────────────────────────

  app.get('/api/learning-history', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getLearningHistoryByUser(req.userId, req.query.limit ? parseInt(req.query.limit) : 50)); } catch (error) { res.status(500).json({ message: "Failed to fetch learning history" }); }
  });

  app.get('/api/learning/insights', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { generateLearningInsights } = await import("./tutorSystem");
      res.json(await generateLearningInsights(req.userId));
    } catch (error) { res.status(500).json({ message: "Failed to fetch learning insights" }); }
  });

  app.get('/api/focus-areas', supabaseAuth, async (req: any, res: Response) => {
    try {
      const history = await storage.getLearningHistoryByUser(req.userId, 100);
      const subjectMap = new Map<string, { count: number; topics: string[] }>();
      history.forEach((entry: any) => {
        if (!subjectMap.has(entry.subject)) subjectMap.set(entry.subject, { count: 0, topics: [] });
        const data = subjectMap.get(entry.subject)!;
        data.count++;
        if (!data.topics.includes(entry.topic)) data.topics.push(entry.topic);
      });
      res.json(Array.from(subjectMap.entries()).map(([subject, data]) => ({ subject, topicsLearned: data.count, recentTopics: data.topics.slice(-5), strength: data.count > 5 ? 'strong' : data.count > 2 ? 'developing' : 'beginner' })));
    } catch (error) { res.status(500).json({ message: "Failed to analyze focus areas" }); }
  });

  // ─── EXPORT USER DATA ──────────────────────────────────────────────────────

  app.post('/api/export-data', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const history = await storage.getLearningHistoryByUser(userId, 100);
      const explanations = await storage.getTopicExplanationsByUser(userId);
      const user = await storage.getUser(userId);
      const exportData = { user: user?.firstName + ' ' + user?.lastName, exportedAt: new Date().toISOString(), learningHistory: history, topicExplanations: explanations.map(e => ({ subject: e.subject, topic: e.topic, explanation: e.explanation, generatedAt: e.createdAt })) };
      res.json(exportData);
    } catch (error) { res.status(500).json({ message: "Failed to export data" }); }
  });

  // ─── NOTIFICATIONS ──────────────────────────────────────────────────────────

  app.get('/api/notifications', supabaseAuth, async (req: any, res: Response) => {
    try { res.json(await storage.getNotificationsByUser(req.userId, req.query.limit ? parseInt(req.query.limit as string) : 50)); } catch (error) { res.status(500).json({ message: "Failed to fetch notifications" }); }
  });

  app.post('/api/notifications', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { type, title, message, icon, actionUrl } = req.body;
      res.status(201).json(await storage.createNotification({ userId: req.userId, type: type || 'system', title, message, icon, actionUrl, read: false }));
    } catch (error) { res.status(500).json({ message: "Failed to create notification" }); }
  });

  app.get('/api/notifications/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const notification = await storage.getNotification(req.params.id);
      if (!notification) return res.status(404).json({ message: "Notification not found" });
      res.json(notification);
    } catch (error) { res.status(500).json({ message: "Failed to fetch notification" }); }
  });

  app.patch('/api/notifications/:id/read', supabaseAuth, async (req: any, res: Response) => {
    try {
      const notification = await storage.markNotificationAsRead(req.params.id);
      if (!notification) return res.status(404).json({ message: "Notification not found" });
      res.json(notification);
    } catch (error) { res.status(500).json({ message: "Failed to mark notification as read" }); }
  });

  app.delete('/api/notifications/:id', supabaseAuth, async (req: any, res: Response) => {
    try { await storage.deleteNotification(req.params.id); res.json({ message: "Notification deleted successfully" }); } catch (error) { res.status(500).json({ message: "Failed to delete notification" }); }
  });

  // ─── LIVE AI ROUTES ─────────────────────────────────────────────────────────

  // Short-lived ticket for Deepgram TTS only. Live AI speech recognition uses Groq Whisper over authenticated HTTP.
  app.post('/api/live-ai/tts-ticket', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ message: "Live AI authentication is unavailable." });
      if (!process.env.DEEPGRAM_API_KEY) {
        return res.status(503).json({ error: "DEEPGRAM_TTS_NOT_CONFIGURED", message: "Live AI speech output is not configured yet." });
      }
      const sessionId = String(req.body?.sessionId || "").trim();
      if (!sessionId) return res.status(400).json({ error: "SESSION_ID_REQUIRED" });
      const { data: session, error } = await supabaseAdmin.from("live_ai_session_billing")
        .select("session_id").eq("session_id", sessionId).eq("user_id", req.userId)
        .is("ended_at", null).maybeSingle();
      if (error) throw error;
      if (!session) return res.status(404).json({ error: "SESSION_NOT_FOUND" });
      return res.json({ ticket: createWebSocketTicket(req.userId), expiresInSeconds: 60 });
    } catch (error) {
      logAdminError("live-ai-tts-ticket", error);
      return res.status(503).json({ message: "Live AI speech output authentication is unavailable." });
    }
  });

  // Transcribe one completed utterance with Groq Whisper. Audio never leaves the server except to Groq.
  app.post('/api/live-ai/transcribe', supabaseAuth, liveAiWhisperUpload.single("audio"), async (req: any, res: Response) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ message: "Live AI authentication is unavailable." });
      if (!process.env.GROQ_API_KEY) return res.status(503).json({ message: "Groq speech recognition is not configured yet." });
      const sessionId = String(req.body?.sessionId || "").trim();
      if (!sessionId) return res.status(400).json({ message: "Voice session is required." });
      const file = req.file;
      if (!file?.buffer?.length) return res.status(400).json({ message: "No microphone audio was received." });
      if (file.size > 8 * 1024 * 1024) return res.status(413).json({ message: "That speech segment is too long. Please speak in shorter turns." });
      if (!["audio/wav", "audio/x-wav", "audio/wave"].includes(String(file.mimetype || "").toLowerCase())) {
        return res.status(415).json({ message: "Live AI expects a WAV audio recording." });
      }
      const { data: session, error } = await supabaseAdmin.from("live_ai_session_billing")
        .select("session_id").eq("session_id", sessionId).eq("user_id", req.userId)
        .is("ended_at", null).maybeSingle();
      if (error) throw error;
      if (!session) return res.status(404).json({ message: "The Live AI session has ended. Start a new call." });
      const startedAt = Date.now();
      const result = await transcribeWithGroqWhisper(file.buffer, process.env.GROQ_API_KEY);
      console.info(`[live-ai-whisper] transcribed bytes=${file.size} elapsed_ms=${Date.now() - startedAt} model=${result.model}`);
      return res.json({ transcript: result.text, model: result.model });
    } catch (error: any) {
      const message = String(error?.message || "Groq could not transcribe that speech.");
      if (/couldn't hear|too long|busy right now|couldn't make out|not configured|not supported/i.test(message)) {
        return res.status(/not configured/i.test(message) ? 503 : 422).json({ message });
      }
      logAdminError("live-ai-whisper-transcribe", error);
      return res.status(502).json({ message: "Groq speech recognition failed. Please try again." });
    }
  });

  app.post('/api/live-ai/voice-start', supabaseAuth, async (req: any, res: Response) => {
    const userId = req.userId;
    let trialFeature: "live_ai" | null = null;
    let trialResetsAt: string | null = null;
    try {
      if (!supabaseAdmin) return res.status(503).json({ message: "Live AI billing is temporarily unavailable." });
      // Both providers are needed: Groq Whisper for recognition and Deepgram for speech output.
      if (!process.env.GROQ_API_KEY) {
        return res.status(503).json({ error: "GROQ_STT_NOT_CONFIGURED", message: "Groq speech recognition is not configured yet." });
      }
      if (!process.env.DEEPGRAM_API_KEY) {
        return res.status(503).json({ error: "DEEPGRAM_TTS_NOT_CONFIGURED", message: "Live AI speech output is not configured yet." });
      }
      const user: any = await storage.getUser(userId);
      const isAdminUser = user?.email === REAL_ADMIN_EMAIL;
      const storedTier = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
      const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
      const activePro = storedTier === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now()));

      if (!isAdminUser && !activePro) {
        const trial = await consumeFeatureTrial(userId, "live_ai");
        if (trial.allowed) {
          trialFeature = "live_ai";
          trialResetsAt = trial.resetsAt;
        } else {
          trialResetsAt = trial.resetsAt;
          if (trial.resetsAt && await claimTrialResetNotice(userId, "live_ai", trial.resetsAt)) {
            await storage.createNotification({
              userId, type: "system", title: "Your free Live AI sessions are used",
              message: `Your three free Live AI sessions reset on ${new Date(trial.resetsAt).toLocaleDateString("en-NG")}. Buy credits to continue before then.`,
              icon: "mic", actionUrl: "/pricing",
            } as any).catch(() => {});
          }
          const credits = await getOrCreateCredits(userId, "free");
          if (credits.balance < 1) {
            return res.status(402).json({
              error: "LIVE_AI_TRIAL_EXHAUSTED",
              message: "Your three free Live AI sessions have been used. Buy credits to continue.",
              balance: credits.balance,
              resetsAt: trial.resetsAt,
            });
          }
        }
      } else if (!isAdminUser) {
        const credits = await getOrCreateCredits(userId, "pro");
        if (credits.balance < 1) {
          return res.status(402).json({ error: "INSUFFICIENT_CREDITS", message: "Live AI uses credits per processed turn. Please top up.", balance: credits.balance });
        }
      }

      const conversation: any = await storage.createVoiceConversation({ userId });
      const sessionId = String(conversation?.id || "");
      if (!sessionId) throw new Error("Voice conversation did not return a session ID");
      const { error } = await supabaseAdmin.from("live_ai_session_billing").insert({
        session_id: sessionId, user_id: userId, is_trial: !!trialFeature, trial_resets_at: trialResetsAt,
      });
      if (error) throw error;
      return res.status(201).json({ ...conversation, billing: { isTrial: !!trialFeature, resetsAt: trialResetsAt, perTurnSimple: 1, perTurnTool: 5 } });
    } catch (error) {
      if (trialFeature && trialResetsAt) await releaseFeatureTrial(userId, trialFeature, trialResetsAt);
      console.error("Error starting voice conversation:", error);
      return res.status(500).json({ message: "Failed to start voice conversation" });
    }
  });

  // Speculative voice draft: starts on Flux EagerEndOfTurn, but writes no
  // chat history and makes no wallet debit. The client cancels it on TurnResumed.
  app.post('/api/live-ai/draft', supabaseAuth, async (req: any, res: Response) => {
    const controller = new AbortController();
    let clientGone = false;
    res.on("close", () => { if (!res.writableEnded) { clientGone = true; controller.abort(); } });
    try {
      const sessionId = String(req.body?.sessionId || "").trim();
      const chatSessionId = String(req.body?.chatSessionId || "").trim();
      const transcript = String(req.body?.transcript || "").trim().slice(0, 12000);
      const interruptedContext = String(req.body?.context || "").trim().slice(0, 5000);
      if (!sessionId || !chatSessionId || !transcript) return res.status(400).json({ error: "DRAFT_FIELDS_REQUIRED" });
      if (!supabaseAdmin) return res.status(503).json({ error: "LIVE_AI_BILLING_UNAVAILABLE" });
      const { data: voiceSession, error: voiceError } = await supabaseAdmin.from("live_ai_session_billing")
        .select("session_id").eq("session_id", sessionId).eq("user_id", req.userId).is("ended_at", null).maybeSingle();
      if (voiceError) throw voiceError;
      if (!voiceSession) return res.status(403).json({ error: "VOICE_SESSION_FORBIDDEN" });
      const chatSession: any = await storage.getChatSession(chatSessionId);
      if (!chatSession || String(chatSession.userId || "") !== String(req.userId)) return res.status(403).json({ error: "CHAT_SESSION_FORBIDDEN" });
      const user: any = await storage.getUser(req.userId);
      // Voice turns are short; keep only the recent conversational window so
      // the speculative first-token request stays small and avoids Groq TPM spikes.
      const previous = await storage.getChatMessagesBySession(chatSessionId, 12);
      const history = (previous || []).slice(-8).map((m: any) => ({
        role: m.role === "assistant" ? "assistant" as const : "user" as const,
        content: String(m.content || "").slice(-1200),
      }));
      history.push({ role: "user", content: transcript.slice(-4000) });
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();
      const send = (event: any) => {
        if (clientGone || res.writableEnded) return;
        res.write(`data: ${JSON.stringify(event)}\n\n`);
        try { (res as any).flush?.(); } catch {}
      };
      const result = await runToolAgent({
        userId: req.userId,
        systemMessage: `You are LENORY speaking in a live voice conversation with ${user?.firstName || "the student"}. Reply naturally in one to four short spoken sentences. Do not use markdown, tables, code fences, lists or emoji. Give a direct helpful answer. This is a speculative draft: do not claim to have performed actions, saved anything, or used tools.${interruptedContext ? "\n\nContext from the interrupted previous reply (use only if relevant): " + interruptedContext : ""}`,
        history,
        tier: "fast",
        lane: "fast",
        strictLane: true,
        voiceMode: true,
        speculative: true,
        capabilities: {
          webSearch: false, fileCreation: false, artifacts: false, memory: false,
          knowledgeBase: false, toolAccess: "on_demand", kbWrite: false,
          codeExecution: false, projects: false, imageGeneration: false,
          lenoryActions: false, browserAutomation: false, requireApprovalForSensitive: true,
        },
        sessionId: chatSessionId,
        onToken: (token) => send({ type: "token", token }),
        isCancelled: () => clientGone || controller.signal.aborted,
        abortSignal: controller.signal,
      });
      if (!clientGone && !controller.signal.aborted && result.answer?.trim()) {
        const draftKey = String(req.userId) + ":" + sessionId + ":" + chatSessionId;
        liveAiDrafts.set(draftKey, { sessionId, chatSessionId, transcript, answer: result.answer.trim(), expiresAt: Date.now() + 45000 });
        send({ type: "done", answer: result.answer, cancelled: !!result.cancelled });
        res.end();
      }
    } catch (error: any) {
      if (!clientGone && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: "error", message: "Could not prepare the voice response." })}\n\n`);
        res.end();
      }
      if (!controller.signal.aborted) console.warn("[live-ai-draft] failed:", String(error?.message || error).slice(0, 180));
    }
  });

  // Commit a completed speculative draft only after Flux confirms EndOfTurn.
  // This is the only point where the draft becomes chat history and billable.
  app.post('/api/live-ai/commit-draft', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ error: "LIVE_AI_BILLING_UNAVAILABLE" });
      const sessionId = String(req.body?.sessionId || "").trim();
      const chatSessionId = String(req.body?.chatSessionId || "").trim();
      const turnId = String(req.body?.turnId || "").trim();
      const transcript = String(req.body?.transcript || "").trim().slice(0, 12000);
      const answer = String(req.body?.answer || "").trim().slice(0, 50000);
      if (!sessionId || !chatSessionId || !/^[a-zA-Z0-9_-]{8,128}$/.test(turnId) || !transcript || !answer) {
        return res.status(400).json({ error: "INVALID_DRAFT_COMMIT" });
      }
      const { data: voiceSession, error: voiceError } = await supabaseAdmin.from("live_ai_session_billing")
        .select("session_id").eq("session_id", sessionId).eq("user_id", req.userId).is("ended_at", null).maybeSingle();
      if (voiceError) throw voiceError;
      if (!voiceSession) return res.status(403).json({ error: "VOICE_SESSION_FORBIDDEN" });
      const chatSession: any = await storage.getChatSession(chatSessionId);
      if (!chatSession || String(chatSession.userId || "") !== String(req.userId)) return res.status(403).json({ error: "CHAT_SESSION_FORBIDDEN" });
      const draftKey = String(req.userId) + ":" + sessionId + ":" + chatSessionId;
      const preparedDraft = liveAiDrafts.get(draftKey);
      if (!preparedDraft || preparedDraft.expiresAt < Date.now() || preparedDraft.transcript !== transcript || preparedDraft.answer !== answer) {
        return res.status(409).json({ error: "DRAFT_NOT_FOUND", message: "The prepared voice response expired or no longer matches this turn." });
      }
      const { data: existing, error: existingError } = await supabaseAdmin.from("live_ai_turns")
        .select("turn_id").eq("session_id", sessionId).eq("user_id", req.userId).eq("turn_id", turnId).maybeSingle();
      if (existingError) throw existingError;
      if (existing) return res.json({ success: true, voiceTurnProcessed: true, duplicate: true });
      const taskLevel = classifyChatTask({ question: transcript, hasMedia: false, hasKbContext: false, isLongPaste: false, extraContext: "" });
      await storage.createChatMessage({ userId: req.userId, sessionId: chatSessionId, role: "user", content: transcript, attachments: null });
      await storage.createChatMessage({ userId: req.userId, sessionId: chatSessionId, role: "assistant", content: answer, attachments: null });
      const { error: insertError } = await supabaseAdmin.from("live_ai_turns").insert({
        session_id: sessionId, user_id: req.userId, turn_id: turnId, lane: "fast",
        task_level: taskLevel, used_tool: false, answer_chars: answer.length,
        answer_hash: createHash("sha256").update(answer).digest("hex"),
      });
      if (insertError) throw insertError;
      liveAiDrafts.delete(draftKey);
      return res.json({ success: true, voiceTurnProcessed: true });
    } catch (error) {
      logAdminError("live-ai-draft-commit", error);
      return res.status(500).json({ error: "DRAFT_COMMIT_FAILED", message: "Could not save the completed voice response." });
    }
  });

  app.post('/api/live-ai/turn', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ message: "Live AI billing is temporarily unavailable." });
      const sessionId = String(req.body?.sessionId || "").trim();
      const turnId = String(req.body?.turnId || "").trim();
      if (!sessionId || !/^[a-zA-Z0-9_-]{8,128}$/.test(turnId)) {
        return res.status(400).json({ error: "INVALID_TURN", message: "A valid voice session and turn ID are required." });
      }
      const { data: session, error: sessionError } = await supabaseAdmin.from("live_ai_session_billing")
        .select("is_trial, ended_at")
        .eq("session_id", sessionId).eq("user_id", req.userId).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) return res.status(404).json({ error: "SESSION_NOT_FOUND" });
      if (session.ended_at) return res.status(409).json({ error: "SESSION_ENDED" });

      // Billing facts are written by /api/chat/send after a real model reply.
      // Never trust the browser to declare the model lane, complexity or tool use.
      const { data: turn, error: turnError } = await supabaseAdmin.from("live_ai_turns")
        .select("lane, task_level, used_tool, answer_chars, answer_hash")
        .eq("session_id", sessionId)
        .eq("user_id", req.userId)
        .eq("turn_id", turnId)
        .maybeSingle();
      if (turnError) throw turnError;
      if (!turn || Number(turn.answer_chars) <= 0) {
        return res.status(409).json({ error: "TURN_NOT_PROCESSED", message: "LENORY has not completed this voice reply, so it cannot be charged." });
      }

      const turnUser = await storage.getUser(req.userId);
      const isAdminUser = turnUser?.email === REAL_ADMIN_EMAIL;
      if (session.is_trial || isAdminUser) {
        return res.json({
          charged: 0,
          trial: !!session.is_trial,
          admin: isAdminUser,
          balance: isAdminUser ? null : (await getOrCreateCredits(req.userId, "free")).balance,
        });
      }

      const amount = turn.used_tool
        ? 5
        : turn.lane === "vision"
          ? await getFeatureCost(`chat_vision_${turn.task_level}`)
          : 1;
      if (!Number.isSafeInteger(amount) || amount < 0) {
        return res.status(409).json({ error: "INVALID_TURN_COST", message: "LENORY could not calculate the voice turn cost." });
      }
      if (amount === 0) {
        const balance = await getOrCreateCredits(req.userId, "free");
        return res.json({ charged: 0, trial: false, balance: balance.balance });
      }
      const turnTier = String(turnUser?.subscriptionTier || "free");
      const gate = await checkCreditGate(
        req.userId,
        turnUser?.email,
        turnTier,
        amount,
        "Live AI spoken reply",
      );
      if (!gate.allowed) {
        return res.status(402).json({
          error: "INSUFFICIENT_CREDITS",
          required: amount,
          balance: gate.balance,
          message: gate.message,
        });
      }
      // Do not debit yet. /api/live-ai/speak commits this idempotent wallet
      // transaction only after the speech provider returns the first audio bytes.
      return res.json({ charged: 0, pendingCharge: amount, trial: false, balance: gate.balance });
    } catch (error) {
      logAdminError("live-ai-turn-billing", error);
      return res.status(500).json({ message: "Could not settle Live AI turn." });
    }
  });

  app.post('/api/live-ai/voice-end', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!supabaseAdmin) return res.status(503).json({ message: "Live AI billing is temporarily unavailable." });
      const sessionId = String(req.body?.sessionId || "").trim();
      if (!sessionId) return res.status(400).json({ error: "SESSION_ID_REQUIRED" });
      const { error } = await supabaseAdmin.from("live_ai_session_billing")
        .update({ ended_at: new Date().toISOString() })
        .eq("session_id", sessionId).eq("user_id", req.userId).is("ended_at", null);
      if (error) throw error;
      return res.json({ success: true });
    } catch (error) {
      logAdminError("live-ai-end", error);
      return res.status(500).json({ message: "Could not end Live AI session." });
    }
  });

  app.post('/api/live-ai/speak', supabaseAuth, async (req: any, res: Response) => {
    const controller = new AbortController();
    let clientClosed = false;
    let speechAudioStarted = false;
    let releaseUnusedTrial: (() => Promise<void>) | null = null;
    res.on("close", () => {
      if (!res.writableEnded) {
        clientClosed = true;
        controller.abort();
      }
    });
    try {
      if (!supabaseAdmin) return res.status(503).json({ error: "LIVE_AI_BILLING_UNAVAILABLE" });
      const sessionId = String(req.body?.sessionId || "").trim();
      const turnId = String(req.body?.turnId || "").trim();
      const text = String(req.body?.text || "").trim();
      if (!sessionId || !turnId || turnId.length > 128) {
        return res.status(400).json({ error: "INVALID_TURN" });
      }
      if (!text) return res.status(400).json({ error: "SPEECH_TEXT_REQUIRED" });
      if (text.length > 5000) return res.status(400).json({ error: "SPEECH_TEXT_TOO_LONG" });

      const { data: session, error: sessionError } = await supabaseAdmin
        .from("live_ai_session_billing")
        .select("is_trial, ended_at, trial_resets_at")
        .eq("session_id", sessionId)
        .eq("user_id", req.userId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.ended_at) return res.status(404).json({ error: "SESSION_NOT_FOUND" });

      // End and release a failed Free trial in one guarded operation. The
      // ended_at IS NULL filter makes this release idempotent across retries.
      releaseUnusedTrial = async () => {
        if (!session.is_trial || !session.trial_resets_at) return;
        const { data: endedSession, error: endingError } = await supabaseAdmin
          .from("live_ai_session_billing")
          .update({ ended_at: new Date().toISOString() })
          .eq("session_id", sessionId)
          .eq("user_id", req.userId)
          .is("ended_at", null)
          .select("session_id")
          .maybeSingle();
        if (endingError) {
          console.error("[live-ai-speak] Could not close failed trial session:", endingError.message);
          return;
        }
        if (endedSession) {
          await releaseFeatureTrial(req.userId, "live_ai", session.trial_resets_at);
        }
      };

      const { data: processedTurn, error: processedTurnError } = await supabaseAdmin.from("live_ai_turns")
        .select("lane, task_level, used_tool, answer_chars, answer_hash")
        .eq("session_id", sessionId)
        .eq("user_id", req.userId)
        .eq("turn_id", turnId)
        .maybeSingle();
      if (processedTurnError) throw processedTurnError;
      if (!processedTurn || Number(processedTurn.answer_chars) <= 0) {
        return res.status(409).json({ error: "TURN_NOT_PROCESSED", message: "The voice reply is not ready for speech output." });
      }
      const requestedAnswerHash = createHash("sha256").update(text).digest("hex");
      if (!processedTurn.answer_hash || processedTurn.answer_hash !== requestedAnswerHash) {
        return res.status(409).json({ error: "VOICE_TEXT_MISMATCH", message: "The spoken text does not match LENORY's saved reply." });
      }

      const user = await storage.getUser(req.userId);
      const isAdminUser = user?.email === REAL_ADMIN_EMAIL;
      const requiredCharge = processedTurn.used_tool
        ? 5
        : processedTurn.lane === "vision"
          ? await getFeatureCost(`chat_vision_${processedTurn.task_level}`)
          : 1;
      if (!Number.isSafeInteger(requiredCharge) || requiredCharge < 0) {
        return res.status(409).json({ error: "INVALID_TURN_COST", message: "LENORY could not calculate the voice turn cost." });
      }
      const walletReference = `live-ai-turn:${sessionId}:${turnId}`;
      const chargeFeature = processedTurn.used_tool
        ? "live_ai_tool_turn"
        : processedTurn.lane === "vision"
          ? `live_ai_vision_${processedTurn.task_level}`
          : "live_ai_simple_turn";
      let alreadyCharged = false;
      if (!session.is_trial && !isAdminUser && requiredCharge > 0) {
        const { data: chargedTurn, error: ledgerError } = await supabaseAdmin
          .from("wallet_ledger")
          .select("id")
          .eq("user_id", req.userId)
          .eq("reference", walletReference)
          .eq("event_type", "usage_debit")
          .maybeSingle();
        if (ledgerError) throw ledgerError;
        alreadyCharged = !!chargedTurn;
        if (!alreadyCharged) {
          const tier = String((user as any)?.subscriptionTier || "free");
          const gate = await checkCreditGate(req.userId, user?.email, tier, requiredCharge, "Live AI spoken reply");
          if (!gate.allowed) {
            return res.status(402).json({
              error: "INSUFFICIENT_CREDITS",
              required: requiredCharge,
              balance: gate.balance,
              message: gate.message,
            });
          }
        }
      }

      // Flux TTS audio is streamed over the authenticated WebSocket proxy.
      // Commit the idempotent wallet debit only after the client receives PCM audio.
      if (req.body?.commitOnly === true) {
        if (!session.is_trial && !isAdminUser && requiredCharge > 0 && !alreadyCharged) {
          await deductCredits(req.userId, requiredCharge, walletReference, chargeFeature);
        }
        const balance = isAdminUser ? null : (await getOrCreateCredits(req.userId, String((user as any)?.subscriptionTier || "free"))).balance;
        return res.json({ committed: true, charged: session.is_trial || isAdminUser ? 0 : (alreadyCharged ? 0 : requiredCharge), balance });
      }

      const deepgramKey = process.env.DEEPGRAM_API_KEY;
      if (!deepgramKey) {
        await releaseUnusedTrial?.();
        return res.status(503).json({ error: "DEEPGRAM_NOT_CONFIGURED", message: "Live AI speech is not configured." });
      }
      // Flux TTS is Deepgram's conversation-native speech generation model.
      // Use the batch REST transport for MP3 while streaming response bytes to the client.
      const providerResponse = await fetch(buildDeepgramFluxTtsUrl(req.body?.voice), {
        method: "POST",
        headers: { Authorization: `Token ${deepgramKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      if (!providerResponse.ok || !providerResponse.body) {
        const providerMessage = await providerResponse.text().catch(() => "");
        console.warn(`[live-ai-speak] Speech provider failed (${providerResponse.status})`);
        await releaseUnusedTrial?.();
        return res.status(502).json({
          error: "SPEECH_PROVIDER_FAILED",
          message: providerMessage.slice(0, 240) || "LENORY could not prepare the spoken reply. No voice-turn credits were charged.",
        });
      }

      const reader = providerResponse.body.getReader();
      const first = await reader.read();
      if (first.done || !first.value?.byteLength) {
        await releaseUnusedTrial?.();
        return res.status(502).json({ error: "EMPTY_SPEECH_RESPONSE", message: "The speech provider returned no audio. No Live AI voice-turn credits were charged." });
      }
      // Commit the wallet debit only after the first real audio bytes arrive.
      // The reference is unique per processed turn, so retries cannot double-charge.
      if (!session.is_trial && !isAdminUser && requiredCharge > 0 && !alreadyCharged) {
        try {
          await deductCredits(req.userId, requiredCharge, walletReference, chargeFeature);
        } catch (debitError: any) {
          try { await reader.cancel(); } catch {}
          if (/insufficient credits/i.test(String(debitError?.message || debitError))) {
            const balance = await getOrCreateCredits(req.userId, "free");
            return res.status(402).json({
              error: "INSUFFICIENT_CREDITS",
              required: requiredCharge,
              balance: balance.balance,
              message: "Your Live AI reply was prepared, but your credits are no longer sufficient to play it.",
            });
          }
          throw debitError;
        }
      }
      res.status(200);
      res.setHeader("Content-Type", providerResponse.headers.get("content-type") || "audio/mpeg");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.setHeader("X-Accel-Buffering", "no");
      res.setHeader("Content-Disposition", "inline; filename=live-ai-reply.mp3");
      res.write(Buffer.from(first.value));
      speechAudioStarted = true;
      while (!clientClosed) {
        const next = await reader.read();
        if (next.done) break;
        if (next.value?.byteLength) res.write(Buffer.from(next.value));
      }
      if (!clientClosed) res.end();
      logApiUsage("deepgram-tts-live-ai", req.userId, "/api/live-ai/speak");
    } catch (error: any) {
      if (!speechAudioStarted && releaseUnusedTrial) {
        await releaseUnusedTrial().catch((releaseError) => {
          console.error("[live-ai-speak] Could not restore unused trial after speech failure:", releaseError);
        });
      }
      if (error?.name === "AbortError" || clientClosed) return;
      logAdminError("live-ai-speak", error);
      if (!res.headersSent) return res.status(502).json({ error: "SPEECH_PROVIDER_FAILED", message: "LENORY could not prepare spoken audio. Please try again." });
      if (!res.writableEnded) res.end();
    }
  });



  app.post('/api/live-ai/document-upload', supabaseAuth, uploadMulter.single('file'), async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!req.file) return res.status(400).json({ message: "No file provided" });
      const fileName = req.body.fileName || req.file.originalname || 'document';
      const fileType = req.body.fileType || req.file.mimetype || 'application/octet-stream';
      const fileSize = req.file.size;
      const doc = await storage.createDocumentUpload({ userId, fileName, fileType, fileUrl: `file://${nanoid()}`, fileSize, isProcessing: true, extractedText: '', aiAnalysis: null });
      (async () => {
        try {
          const result = await analyzeFileWithGeminiVision(req.file.buffer, fileType, fileName);
          await storage.updateDocumentUpload(doc.id, { extractedText: result.extractedText, aiAnalysis: result, isProcessing: false });
        } catch (error) {
          await storage.updateDocumentUpload(doc.id, { isProcessing: false, extractedText: 'Analysis failed', aiAnalysis: { error: error instanceof Error ? error.message : 'Unknown error' } });
        }
      })();
      res.status(201).json({ ...doc, message: "File uploaded successfully. Analyzing content..." });
    } catch (error) { res.status(500).json({ message: "Failed to upload document" }); }
  });

  app.get('/api/live-ai/documents', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const docs = await storage.getDocumentUploadsByUser(userId);
      res.json(docs);
    } catch (error) {
      console.error("Error fetching documents:", error);
      res.status(500).json({ message: "Failed to fetch documents" });
    }
  });

  app.get('/api/live-ai/conversations', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const conversations = await storage.getVoiceConversationsByUser(userId);
      res.json(conversations);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      res.status(500).json({ message: "Failed to fetch conversations" });
    }
  });

  app.post('/api/live-ai/feature', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { featureType, context } = req.body;
      const feature = await storage.createLiveAiFeature({ userId, featureType, context, status: 'pending' });
      res.status(201).json(feature);
    } catch (error) {
      console.error("Error creating feature:", error);
      res.status(500).json({ message: "Failed to create feature" });
    }
  });

  // ─── AUDIO TRANSCRIBE ──────────────────────────────────────────────────────

  app.post('/api/audio/transcribe', supabaseAuth, uploadMulter.single('audio'), async (req: any, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No audio file provided" });
      const tempFile = path.join(os.tmpdir(), `voice_${Date.now()}.wav`);
      fs.writeFileSync(tempFile, req.file.buffer);
      try {
        const { text } = await transcribeAudio(tempFile);
        console.log("✓ Transcribed:", text);
        res.json({ text, success: true });
      } finally {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      }
    } catch (error: any) {
      console.error("Transcription error:", error);
      res.status(500).json({ message: error?.message || "Transcription failed", text: "" });
    }
  });

  // ─── LIVE SESSION TRANSCRIBE ──────────────────────────────────────────────

  app.post('/api/live-session/transcribe', supabaseAuth, uploadMulter.single('audio'), async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!req.file) return res.status(400).json({ message: "No audio file provided" });
      const audioBuffer = req.file.buffer;
      const ext = req.file.originalname?.split('.').pop() || 'webm';
      const tempFile = path.join(os.tmpdir(), `live_${Date.now()}.${ext}`);
      fs.writeFileSync(tempFile, audioBuffer);
      let transcriptText = "";
      let durationSeconds = 0;
      let engineUsed = "gemini";
      try {
        const OpenAI = (await import("openai")).default;
        const groqKey = process.env.GROQ_API_KEY;
        const openaiKey = process.env.OPENAI_API_KEY;
        if (groqKey) {
          const groq = new OpenAI({ apiKey: groqKey, baseURL: "https://api.groq.com/openai/v1" });
          const { toFile } = await import("openai");
          const audioFile = await toFile(fs.createReadStream(tempFile), `audio.${ext}`, { type: req.file.mimetype || "audio/webm" });
          const result = await groq.audio.transcriptions.create({
            file: audioFile,
            model: "whisper-large-v3-turbo",
            response_format: "verbose_json",
            language: "en",
          } as any);
          transcriptText = (result as any).text || "";
          durationSeconds = (result as any).duration || 0;
          engineUsed = "groq-whisper-large-v3-turbo";
          console.log(`✓ Groq Whisper transcribed ${durationSeconds.toFixed(1)}s of audio`);
        } else if (openaiKey) {
          const openai = new OpenAI({ apiKey: openaiKey });
          const { toFile } = await import("openai");
          const audioFile = await toFile(fs.createReadStream(tempFile), `audio.${ext}`, { type: req.file.mimetype || "audio/webm" });
          const result = await openai.audio.transcriptions.create({
            file: audioFile,
            model: "whisper-1",
            response_format: "verbose_json",
          } as any);
          transcriptText = (result as any).text || "";
          durationSeconds = (result as any).duration || 0;
          engineUsed = "openai-whisper-1";
          console.log(`✓ OpenAI Whisper transcribed ${durationSeconds.toFixed(1)}s of audio`);
        } else {
          const result = await transcribeAudio(tempFile);
          transcriptText = result.text;
          durationSeconds = result.duration || 0;
          engineUsed = "gemini-3.8-flash";
        }
      } finally {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      }
      const user = await storage.getUser(userId);
      let creditsDeducted = 0;
      if (user?.email !== REAL_ADMIN_EMAIL && durationSeconds > 0) {
        const durationMinutes = Math.ceil(durationSeconds / 60);
        const tier = (user as any)?.subscriptionTier || 'free';
        const credits = await getOrCreateCredits(userId, tier);
        creditsDeducted = Math.min(durationMinutes, credits.balance);
        await deductCredits(userId, creditsDeducted);
        console.log(`💳 Deducted ${creditsDeducted} credits for ${durationMinutes} min transcription`);
      }
      logApiUsage(engineUsed, userId, "/api/transcribe");
      res.json({ text: transcriptText, duration_seconds: durationSeconds, credits_deducted: creditsDeducted, engine: engineUsed, success: true });
    } catch (error: any) {
      console.error("Live session transcription error:", error);
      res.status(500).json({ message: error?.message || "Transcription failed", text: "" });
    }
  });

  app.post('/api/transcribe', uploadMulter.single('audio'), async (req: any, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No audio file provided" });
      const tempFile = path.join(os.tmpdir(), `voice_${Date.now()}.wav`);
      fs.writeFileSync(tempFile, req.file.buffer);
      try {
        const { text } = await transcribeAudio(tempFile);
        console.log("✓ Transcribed:", text);
        res.json({ text, success: true });
      } finally {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      }
    } catch (error: any) {
      console.error("Transcription error:", error);
      res.status(500).json({ message: error?.message || "Transcription failed", text: "" });
    }
  });

  // ─── TEXT TO SPEECH ─────────────────────────────────────────────────────────

  app.post('/api/audio/speak', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { text } = req.body;
      if (!text?.trim()) return res.status(400).json({ message: "Text is required" });
      const audioBuffer = await generateSpeech(text);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', audioBuffer.length);
      res.send(audioBuffer);
    } catch (error: any) {
      console.error("Speech generation error:", error);
      res.status(500).json({ message: error?.message || "Speech generation failed" });
    }
  });

  // ─── NOTIFICATIONS SEND CHAT HISTORY ───────────────────────────────────────

  app.post('/api/notifications/send-chat-history', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const sessions = await storage.getChatSessionsByUser(userId);
      if (!sessions || sessions.length === 0) return res.json({ message: "No chat sessions found", count: 0, sessions: [] });
      let notificationCount = 0;
      const sessionData: any[] = [];
      for (const session of sessions) {
        try {
          await storage.createNotification({
            userId,
            type: "chat_history" as any,
            title: session.title || "Previous Chat",
            message: `From ${new Date(session.createdAt).toLocaleDateString()}`,
            icon: "💬",
            actionUrl: `/chat?sessionId=${session.id}`,
            read: false,
          });
          notificationCount++;
          sessionData.push({ id: session.id, title: session.title, createdAt: session.createdAt });
        } catch (err) { console.error("Failed to create notification for session:", session.id, err); }
      }
      res.json({ message: `Created ${notificationCount} notifications for chat history`, count: notificationCount, sessions: sessionData });
    } catch (error) {
      console.error("Error sending chat history notifications:", error);
      res.status(500).json({ message: "Failed to send chat history notifications" });
    }
  });

  // ─── RECORDINGS ─────────────────────────────────────────────────────────────

  app.get('/api/recordings', supabaseAuth, async (req: any, res: Response) => {
    try {
      const recordings = await storage.getRecordingsByUser(req.userId);
      res.json(recordings);
    } catch (error: any) {
      console.error("Error fetching recordings:", error);
      res.status(500).json({ message: error?.message || 'Failed to fetch recordings' });
    }
  });

  app.post('/api/recordings', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { title, audioData, transcript, duration, sessionId } = req.body;
      if (!title?.trim()) return res.status(400).json({ message: 'Title is required' });
      let transcriptArray = [];
      if (Array.isArray(transcript)) transcriptArray = transcript;
      else if (typeof transcript === 'string') {
        try { transcriptArray = JSON.parse(transcript); } catch { transcriptArray = []; }
      }
      const recording = await storage.createRecording({ userId, sessionId: sessionId || null, title, audioData: audioData || '', transcript: transcriptArray, duration: duration || 0 });
      console.log("Recording created successfully:", recording.id);
      res.json(recording);
    } catch (error: any) {
      console.error("Error creating recording:", error);
      res.status(500).json({ message: error?.message || 'Failed to save recording' });
    }
  });

  app.delete('/api/recordings/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      await storage.deleteRecording(req.params.id);
      res.json({ message: 'Recording deleted successfully' });
    } catch (error: any) {
      console.error("Error deleting recording:", error);
      res.status(500).json({ message: error?.message || 'Failed to delete recording' });
    }
  });

  // ─── GENERATED LESSONS ──────────────────────────────────────────────────────

  app.get('/api/generated-lessons', supabaseAuth, async (req: any, res: Response) => {
    try {
      const lessons = await storage.getGeneratedLessonsByUser(req.userId);
      res.json(lessons);
    } catch (error: any) {
      console.error("Error fetching lessons:", error);
      res.status(500).json({ message: error?.message || 'Failed to fetch lessons' });
    }
  });

  app.post('/api/generated-lessons', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { title, objectives, keyPoints, summary, recordingId } = req.body;
      if (!title?.trim()) return res.status(400).json({ message: 'Title is required' });
      const lesson = await storage.createGeneratedLesson({ userId, recordingId: recordingId || null, title, objectives: objectives || [], keyPoints: keyPoints || [], summary: summary || '' });
      res.json(lesson);
    } catch (error: any) {
      console.error("Error creating lesson:", error);
      res.status(500).json({ message: error?.message || 'Failed to save lesson' });
    }
  });

  app.delete('/api/generated-lessons/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      await storage.deleteGeneratedLesson(req.params.id);
      res.json({ message: 'Lesson deleted successfully' });
    } catch (error: any) {
      console.error("Error deleting lesson:", error);
      res.status(500).json({ message: error?.message || 'Failed to delete lesson' });
    }
  });

  // ─── CBT MODE ───────────────────────────────────────────────────────────────

  app.post('/api/cbt/generate-questions', supabaseAuth, async (req: any, res: Response) => {
    let trialAccess: { allowed: boolean; isTrial: boolean; resetsAt: string | null } | null = null;
    try {
      const { examType, subject, count = 250 } = req.body;
      const userId = req.userId;
      if (!examType || !subject) return res.status(400).json({ message: "Exam type and subject required" });
      trialAccess = await consumeFreeFeatureTrial(userId, "cbt_generation", "CBT question", "graduation-cap");
      if (!trialAccess.allowed) return res.status(402).json({ error: "FREE_TRIAL_EXHAUSTED", message: "Your free CBT question generations are used. Subscribe to Pro for expanded access or wait for the reset.", resetsAt: trialAccess.resetsAt });
      const user: any = await storage.getUser(userId);
      const tier = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
      const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
      const activePro = user?.email === REAL_ADMIN_EMAIL || (tier === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now())));
      const safeCount = Math.min(Math.max(1, Number(count) || 1), activePro ? 250 : 20);
      const questions = await generateQuestionsWithLENORY(examType, subject, safeCount);
      return res.json({ questions, freeTrial: trialAccess.isTrial, maxQuestions: activePro ? 250 : 20 });
    } catch (error: any) {
      if (trialAccess?.isTrial && trialAccess.resetsAt) await releaseFeatureTrial(req.userId, "cbt_generation", trialAccess.resetsAt);
      console.error("Question generation error:", error);
      return res.status(500).json({ message: error?.message || "Failed to generate questions" });
    }
  });

  app.post('/api/cbt/grade', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { questions, answers, sessionId, examType, subjects } = req.body;
      const userId = req.userId;
      if (!questions || !answers) return res.status(400).json({ message: 'Questions and answers required' });
      const stableSessionId = String(sessionId || req.headers['idempotency-key'] || 'temp');
      if (stableSessionId !== 'temp') {
        const priorAttempts = await storage.getCbtExamHistoryByUser(userId);
        const prior = (priorAttempts || []).find((attempt: any) => String(attempt.sessionId || attempt.session_id || '') === stableSessionId);
        if (prior) {
          const priorAnalysis = prior.aiAnalysis || prior.ai_analysis || { score: Number(prior.score), summary: prior.summary || 'Previously graded attempt.' };
          return res.json({ gradingResult: priorAnalysis, examHistory: prior, recommendations: priorAnalysis.recommendations || [] });
        }
      }
      const gradingResult = await gradeAnswersWithLENORY(questions, answers);
      const examHistory = await storage.createCbtExamHistory({ userId, sessionId: stableSessionId, examType: examType || 'custom', subjects: subjects || [], score: String(gradingResult.score), totalQuestions: questions.length, correctAnswers: Math.round((gradingResult.score / 100) * questions.length), timeSpent: 0, summary: gradingResult.summary, aiAnalysis: gradingResult, questions, userAnswers: answers });
      await storage.createNotification({ userId, type: 'exam', title: `Exam Complete: ${gradingResult.score}%`, message: gradingResult.summary, icon: 'CheckCircle2' });
      for (const topic of gradingResult.strongTopics) await storage.updateCbtAnalytics(userId, topic, true);
      for (const topic of gradingResult.weakTopics) await storage.updateCbtAnalytics(userId, topic, false);
      res.json({ gradingResult, examHistory, recommendations: gradingResult.recommendations });
    } catch (error: any) {
      console.error("Grading error:", error);
      res.status(500).json({ message: error?.message || 'Grading failed' });
    }
  });

  app.get('/api/cbt/history', supabaseAuth, async (req: any, res: Response) => {
    try {
      const history = await storage.getCbtExamHistoryByUser(req.userId);
      res.json(history);
    } catch (error: any) {
      res.status(500).json({ message: error?.message || 'Failed to fetch history' });
    }
  });

  app.get('/api/cbt/analytics', supabaseAuth, async (req: any, res: Response) => {
    try {
      const analytics = await storage.getCbtAnalyticsByUser(req.userId);
      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ message: error?.message || 'Failed to fetch analytics' });
    }
  });

  app.delete('/api/cbt/history/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { id } = req.params;
      const userId = req.userId;
      const history = await storage.getCbtExamHistoryByUser(userId);
      const examToDelete = history.find((h: any) => h.id === id);
      if (!examToDelete) return res.status(404).json({ message: 'Exam not found' });
      await storage.deleteCbtExamHistory(id);
      console.log(`✅ Exam ${id} deleted by user ${userId}`);
      res.json({ message: 'Exam deleted successfully', id });
    } catch (error: any) {
      console.error("Delete exam error:", error);
      res.status(500).json({ message: error?.message || 'Failed to delete exam' });
    }
  });

  app.post('/api/admin/cbt/import-questions', supabaseAuth, requireAdmin, async (req: any, res: Response) => {
    try {
      const { examId, subject, questions } = req.body;
      if (!examId || !subject || !Array.isArray(questions)) return res.status(400).json({ message: 'Invalid import data' });
      const imported = [];
      for (const q of questions) {
        const question = await storage.createCbtQuestion({ examId, subject, questionNumber: q.number || 1, questionText: q.question, options: q.options || [], correctAnswer: q.correct || 'A', explanation: q.explanation || '' });
        if (q.source) {
          await storage.createCbtQuestionLicensing({ questionId: question.id, source: q.source, licenseId: q.licenseId, licenseProvider: q.provider, year: q.year, copyright: q.copyright });
        }
        imported.push(question);
      }
      res.json({ message: `Imported ${imported.length} questions`, questions: imported });
    } catch (error: any) {
      res.status(500).json({ message: error?.message || 'Import failed' });
    }
  });

  app.get('/api/cbt/licensing/:questionId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const licensing = await storage.getCbtQuestionLicensing(req.params.questionId);
      res.json(licensing);
    } catch (error: any) {
      res.status(500).json({ message: error?.message || 'Failed to fetch licensing info' });
    }
  });

  // ─── PROJECT WORKSPACE ──────────────────────────────────────────────────────

  app.post('/api/projects', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { name, description } = req.body;
      const user: any = await storage.getUser(req.userId);
      const tier = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
      const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
      const activePro = tier === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now()));
      const projectLimit = user?.email === REAL_ADMIN_EMAIL || activePro ? 20 : 5;
      const existingProjects = await storage.getProjectsByUser(req.userId);
      const clientOperationId = String(req.headers['idempotency-key'] || req.headers['x-lenory-offline-operation'] || '');
      if (clientOperationId) {
        const existing = existingProjects.find((item: any) => item.clientOperationId === clientOperationId);
        if (existing) return res.json(existing);
      }
      if (existingProjects.length >= projectLimit) {
        return res.status(403).json({ error: "PROJECT_LIMIT_REACHED", message: `Your ${tier === "pro" ? "Pro" : "Free"} account allows ${projectLimit} projects. Upgrade to Pro for 20 projects.`, limit: projectLimit });
      }
      const project = await storage.createProject({ userId: req.userId, name, description, clientOperationId: clientOperationId || undefined } as any);
      res.json(project);
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to create project' });
    }
  });

  app.delete('/api/projects/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!ownsId(req, req.params.id)) return res.status(404).json({ message: 'Not found' });
      await storage.deleteProject(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to delete project' });
    }
  });

  app.get('/api/projects/:projectId/files', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!ownsId(req, req.params.projectId)) return res.status(404).json({ message: 'Not found' });
      const files = await storage.getFilesByProject(req.params.projectId);
      res.json(files);
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to fetch files' });
    }
  });

  app.post('/api/projects/:projectId/files', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { name, content } = req.body;
      if (!ownsId(req, req.params.projectId)) return res.status(404).json({ message: 'Not found' });
      const file = await storage.createFile({ projectId: req.params.projectId, name, content });
      res.json(file);
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to create file' });
    }
  });

  app.delete('/api/files/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!ownsId(req, req.params.id)) return res.status(404).json({ message: 'Not found' });
      await storage.deleteFile(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to delete file' });
    }
  });

  app.get('/api/projects/:projectId/tasks', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!ownsId(req, req.params.projectId)) return res.status(404).json({ message: 'Not found' });
      const tasks = await storage.getTasksByProject(req.params.projectId);
      res.json(tasks);
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to fetch tasks' });
    }
  });

  app.post('/api/projects/:projectId/tasks', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { title, status } = req.body;
      if (!ownsId(req, req.params.projectId)) return res.status(404).json({ message: 'Not found' });
      const clientOperationId = String(req.headers['idempotency-key'] || req.headers['x-lenory-offline-operation'] || '');
      if (clientOperationId) {
        const existing = (await storage.getTasksByProject(req.params.projectId)).find((item: any) => item.clientOperationId === clientOperationId);
        if (existing) return res.json(existing);
      }
      const task = await storage.createTask({ projectId: req.params.projectId, title, status: status || 'pending', clientOperationId: clientOperationId || undefined } as any);
      res.json(task);
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to create task' });
    }
  });

  app.patch('/api/tasks/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!ownsId(req, req.params.id)) return res.status(404).json({ message: 'Not found' });
      const task = await storage.updateTask(req.params.id, req.body);
      res.json(task);
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to update task' });
    }
  });

  app.delete('/api/tasks/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      if (!ownsId(req, req.params.id)) return res.status(404).json({ message: 'Not found' });
      await storage.deleteTask(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: 'Failed to delete task' });
    }
  });

  // ─── GLOBAL SEARCH ──────────────────────────────────────────────────────────

  app.get('/api/search', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const query = (req.query.q as string)?.toLowerCase() || "";
      if (!query.trim()) {
        return res.json({ results: [] });
      }
      const results: any[] = [];
      // Search Chat History
      const chatSessions = await storage.getChatSessionsByUser(userId);
      const chatResults = chatSessions
        .filter(s => s.title.toLowerCase().includes(query) || s.summary?.toLowerCase().includes(query))
        .map(s => ({ type: 'chat', id: s.id, title: s.title, description: s.summary || 'No description', icon: 'MessageSquare', href: `/advanced-chat` }))
        .slice(0, 3);
      results.push(...chatResults);
      // Search Memory Entries
      const memoryEntries = await storage.getMemoryEntriesByUser(userId);
      const memoryResults = memoryEntries
        .filter(m => JSON.stringify(m.data).toLowerCase().includes(query))
        .map(m => ({ type: 'memory', id: m.id, title: `Memory: ${m.type}`, description: JSON.stringify(m.data).substring(0, 50), icon: 'Brain', href: `/memory` }))
        .slice(0, 3);
      results.push(...memoryResults);
      // Search Study Plans
      const studyPlans = await storage.getStudyPlansByUser(userId);
      const planResults = studyPlans
        .filter(p => p.title.toLowerCase().includes(query) || p.subjects.some((s: string) => s.toLowerCase().includes(query)))
        .map(p => ({ type: 'study_plan', id: p.id, title: p.title, description: `${p.subjects.join(", ")}`, icon: 'BookOpen', href: `/study-plans` }))
        .slice(0, 3);
      results.push(...planResults);
      // Search Exam Results
      const examResults = await storage.getExamResultsByUser(userId);
      const examResultsFiltered = examResults
        .filter(e => e.examName.toLowerCase().includes(query) || e.subject?.toLowerCase().includes(query))
        .map(e => ({ type: 'exam', id: e.id, title: e.examName, description: `${e.subject} - Score: ${e.score}`, icon: 'Monitor', href: `/cbt-mode` }))
        .slice(0, 3);
      results.push(...examResultsFiltered);
      // Search Generated Websites
      const websites = await storage.getGeneratedWebsitesByUser(userId);
      const websiteResults = websites
        .filter(w => w.title.toLowerCase().includes(query) || w.description?.toLowerCase().includes(query))
        .map(w => ({ type: 'website', id: w.id, title: w.title, description: w.description || w.prompt.substring(0, 50), icon: 'Code2', href: `/website-generator` }))
        .slice(0, 3);
      results.push(...websiteResults);
      // Search Generated Images
      const images = await storage.getGeneratedImagesByUser(userId);
      const imageResults = images
        .filter(i => i.prompt.toLowerCase().includes(query) || i.relatedTopic?.toLowerCase().includes(query))
        .map(i => ({ type: 'image', id: i.id, title: i.relatedTopic || 'Generated Image', description: i.prompt.substring(0, 50), icon: 'ImageIcon', imageUrl: i.imageUrl, href: `/dashboard` }))
        .slice(0, 3);
      results.push(...imageResults);
      // Search Projects
      const projects = await storage.getProjectsByUser(userId);
      const projectResults = projects
        .filter(p => p.name.toLowerCase().includes(query) || p.description?.toLowerCase().includes(query))
        .map(p => ({ type: 'project', id: p.id, title: p.name, description: p.description || 'No description', icon: 'FolderOpen', href: `/project-workspace` }))
        .slice(0, 3);
      results.push(...projectResults);
      // Search Generated Lessons
      const lessons = await storage.getGeneratedLessonsByUser(userId);
      const lessonResults = lessons
        .filter(l => l.title.toLowerCase().includes(query) || l.summary?.toLowerCase().includes(query))
        .map(l => ({ type: 'lesson', id: l.id, title: l.title, description: l.summary?.substring(0, 50) || '', icon: 'BookOpen', href: `/advanced-chat` }))
        .slice(0, 3);
      results.push(...lessonResults);
      const allResults = [...chatResults, ...memoryResults, ...planResults, ...examResultsFiltered, ...websiteResults, ...imageResults, ...projectResults, ...lessonResults].slice(0, 20);
      res.json({ results: allResults });
    } catch (error) {
      console.error("Error searching:", error);
      res.status(500).json({ message: "Search failed", results: [] });
    }
  });

  // ─── PRICING & PAYMENT ──────────────────────────────────────────────────────

  const paymentEmailMatches = (expected: unknown, actual: unknown) => {
    const left = String(expected || "").trim().toLowerCase();
    const right = String(actual || "").trim().toLowerCase();
    return Boolean(left && right && left === right);
  };

  app.post('/api/admin/reconcile-payment', supabaseAuth, async (req: any, res: Response) => {
    try {
      const adminUser = await storage.getUser(req.userId);
      if (adminUser?.email?.trim().toLowerCase() !== REAL_ADMIN_EMAIL.trim().toLowerCase()) return res.status(403).json({ message: "Forbidden" });
      const reference = String(req.body?.reference || "").trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(reference)) return res.status(400).json({ message: "A valid payment reference is required" });

      const verified = await verifyPayment(reference);
      if (!verified.status || verified.data?.status !== "success") {
        return res.status(400).json({ message: "Paystack does not show this payment as successful", detail: verified.message });
      }
      const tierId = verified.data.metadata?.tierId;
      const userId = verified.data.metadata?.userId;
      if (tierId !== "pro" || !userId || verified.data.currency !== "NGN" || Number(verified.data.amount) !== 500000) {
        return res.status(400).json({ message: "This reference does not match the approved LENORY Pro payment (₦5,000)." });
      }
      const targetUser = await storage.getUser(userId);
      if (!targetUser) return res.status(404).json({ message: "Account not found" });
      if (!paymentEmailMatches(targetUser.email, verified.data.customer?.email) ||
          (verified.data.metadata?.email && !paymentEmailMatches(targetUser.email, verified.data.metadata.email))) {
        return res.status(400).json({ message: "Paystack customer email does not match the LENORY account." });
      }
      if (!supabaseAdmin) return res.status(503).json({ message: "Wallet service is unavailable" });
      const { data, error } = await supabaseAdmin.rpc("apply_pro_purchase", { p_user_id: userId, p_reference: reference });
      if (error) {
        logAdminError("payments-admin-reconcile", error);
        return res.status(503).json({ message: "Atomic subscription reconciliation failed" });
      }
      const result = Array.isArray(data) ? data[0] : data;
      if (result !== "applied" && result !== "duplicate") return res.status(503).json({ message: "Subscription reconciliation did not complete" });
      await storage.updateUser(userId, { paystackCustomerId: verified.data.customer?.email || targetUser.paystackCustomerId } as any).catch(() => {});
      return res.json({
        success: true,
        userEmail: targetUser.email,
        appliedTier: "pro",
        duplicateReference: result === "duplicate",
        note: "Subscription and payment idempotency were committed atomically; no recurring credits were added.",
      });
    } catch (error: any) {
      console.error("Reconcile payment error:", error);
      res.status(500).json({ message: "Failed to reconcile payment" });
    }
  });

  // One place that applies a paid plan. Safe to call from the redirect check, the webhook and the
  // background sync: the plan is always (re)applied, credits are added only ONCE per payment reference.
  const applyTierUpgrade = async (userId: string, tierId: string, reference: string, customerEmail?: string): Promise<boolean> => {
    if (tierId !== "pro" || !supabaseAdmin) return false;
    try {
      const { data, error } = await supabaseAdmin.rpc("apply_pro_purchase", {
        p_user_id: userId,
        p_reference: reference,
      });
      if (error) {
        logAdminError("payments-pro-atomic-apply", error);
        return false;
      }
      const result = Array.isArray(data) ? data[0] : data;
      const applied = result === "applied" || result === "duplicate";
      if (applied && customerEmail) {
        // Customer email is ancillary; the Pro entitlement and idempotency row
        // have already committed atomically in Postgres.
        await storage.updateUser(userId, { paystackCustomerId: customerEmail } as any).catch(() => {});
      }
      return applied;
    } catch (error) {
      logAdminError("payments-pro-atomic-apply", error);
      return false;
    }
  };
  // Payments we started but have not confirmed yet (covers a missed webhook or a broken redirect)
  const pendingPayments = async (userId: string) => (await storage.getMemoryEntriesByUser(userId)).filter((r: any) => r.type === "payment_pending");
  app.post('/api/payments/sync', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const account = await storage.getUser(userId);
      const pend: any[] = await pendingPayments(userId);
      if (!pend.length) return res.json({ success: true, pending: 0, applied: null });
      let applied: string | null = null;
      for (const row of pend) {
        const ref = row.data?.reference; if (!ref) { await storage.deleteMemoryEntry(userId, row.id); continue; }
        const age = Date.now() - new Date(row.createdAt || row.data?.at || Date.now()).getTime();
        let v: any;
        try { v = await verifyPayment(ref); } catch { continue; }
        if (v?.status && v.data?.status === "success" && v.data.metadata?.userId === userId && v.data.metadata?.tierId === "pro" && v.data.currency === "NGN" && Number(v.data.amount) === 500000 && paymentEmailMatches(account?.email, v.data.customer?.email) && (!v.data.metadata?.email || paymentEmailMatches(account?.email, v.data.metadata.email))) {
          const ok = await applyTierUpgrade(userId, "pro", ref, v.data.customer?.email);
          if (ok) { applied = "pro"; await storage.deleteMemoryEntry(userId, row.id); }
        } else if (age > 3 * 86400_000 || v?.data?.status === "failed" || v?.data?.status === "abandoned") {
          await storage.deleteMemoryEntry(userId, row.id);
        }
      }
      res.json({ success: true, pending: pend.length, applied });
    } catch (e: any) { res.status(500).json({ message: "Could not check payments" }); }
  });

  app.post('/api/payments/initialize', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { tierId } = req.body;
      const user = await storage.getUser(userId);
      if (!user?.email) {
        return res.status(400).json({ message: "User email not found" });
      }
      const reference = `sub_${generateId()}`;
      if (tierId === "free") {
        await storage.updateUser(userId, { subscriptionTier: "free", subscriptionExpiresAt: null });
        return res.json({ success: true, message: "Free tier activated" });
      }
      if (tierId !== "pro") return res.status(400).json({ message: "This plan is no longer available." });
      const priceNaira = 5000; // LENORY Pro: ₦5,000 for 30 days.
      const kobo = await convertNairaToKobo(priceNaira);
      const paystackResponse = await initializePayment(
        user.email,
        kobo,
        reference,
        { userId, tierId, email: user.email },
        "/pricing?payment=success"
      );
      if (paystackResponse.status) {
        try { await storage.createMemoryEntry({ userId, type: "payment_pending", data: { reference, tierId, at: new Date().toISOString() } as any } as any); } catch {}
        res.json({
          success: true,
          authorizationUrl: paystackResponse.data.authorization_url,
          reference: paystackResponse.data.reference,
        });
      } else {
        res.status(400).json({ message: "Payment initialization failed" });
      }
    } catch (error) {
      console.error("Payment initialization error:", error);
      res.status(500).json({ message: "Failed to initialize payment" });
    }
  });

  app.post('/api/payments/verify', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { reference } = req.body;
      const userId = req.userId;
      if (!reference) return res.status(400).json({ message: "reference is required" });
      const paystackResponse = await verifyPayment(reference);
      if (paystackResponse.status && paystackResponse.data?.status === "success") {
        // Trust the tier from Paystack's own verified metadata (set at initialization),
        // never a client-supplied value — otherwise a user could claim any tier for any payment.
        const verifiedTierId = paystackResponse.data.metadata?.tierId;
        const verifiedUserId = paystackResponse.data.metadata?.userId;
        if (verifiedTierId !== "pro" || verifiedUserId !== userId) {
          return res.status(403).json({ message: "This payment reference doesn't match your account or the V1 Pro plan." });
        }
        if (paystackResponse.data.currency !== "NGN" || Number(paystackResponse.data.amount) !== 500000) {
          return res.status(400).json({ message: "The verified payment amount or currency does not match Pro (₦5,000)." });
        }
        const account = await storage.getUser(userId);
        if (!paymentEmailMatches(account?.email, paystackResponse.data.customer?.email) ||
            (paystackResponse.data.metadata?.email && !paymentEmailMatches(account?.email, paystackResponse.data.metadata.email))) {
          return res.status(403).json({ message: "Paystack customer email does not match your LENORY account." });
        }
        const persisted = await applyTierUpgrade(userId, verifiedTierId, reference, paystackResponse.data.customer?.email);
        if (!persisted) return res.status(503).json({ message: "Payment verified, but the subscription could not be committed yet. Retry verification with your reference." });
        try { for (const r of await pendingPayments(userId)) if ((r as any).data?.reference === reference) await storage.deleteMemoryEntry(userId, (r as any).id); } catch {}
        res.json({ success: true, message: "Subscription activated", tier: verifiedTierId });
      } else {
        res.status(400).json({ message: "Payment verification failed" });
      }
    } catch (error) {
      console.error("Payment verification error:", error);
      res.status(500).json({ message: "Failed to verify payment" });
    }
  });

  // ─── PAYSTACK WEBHOOK ──────────────────────────────────────────────────────

  app.post('/api/webhooks/paystack', async (req: any, res: Response) => {
    try {
      const secret = process.env.PAYSTACK_SECRET_KEY;
      const signature = String(req.headers["x-paystack-signature"] || "");
      if (!secret) return res.status(500).send("Not configured");
      if (!req.rawBody) {
        logAdminError("paystack-webhook", "Missing rawBody — signature cannot be verified");
        return res.status(400).send("Bad request");
      }
      if (!verifyPaystackWebhookSignature(req.rawBody, signature, secret)) {
        logAdminError("paystack-webhook", "Signature mismatch — request rejected");
        return res.status(401).send("Invalid signature");
      }

      const event = req.body || {};
      if (event.event === "charge.success") {
        const data = event.data || {};
        const meta = data.metadata || {};
        const { userId, tierId, type, creditAmount } = meta;
        const reference = String(data.reference || "");
        if (!reference) return res.status(400).send("Missing payment reference");
        if (data.status !== "success" || data.currency !== "NGN") return res.status(400).send("Invalid payment status or currency");

        if (type === "course_purchase") {
          const purchaseId = String(meta.purchaseId || "");
          const courseId = String(meta.courseId || "");
          if (!userId || !purchaseId || !courseId) {
            logAdminError("paystack-webhook", "Course purchase metadata is incomplete");
            return res.status(400).send("Invalid course purchase metadata");
          }
          const targetUser = await storage.getUser(userId);
          if (!targetUser) return res.status(404).send("Account not found");
          const purchases = await storage.getPurchasesByBuyer(userId);
          const purchase = purchases.find((p: any) => p.id === purchaseId && p.paystackReference === reference);
          if (!purchase || purchase.courseId !== courseId) return res.status(404).send("Course purchase not found");
          if (!paymentEmailMatches(targetUser.email, data.customer?.email) || (meta.email && !paymentEmailMatches(targetUser.email, meta.email))) {
            logAdminError("paystack-webhook", "Course purchase customer email did not match the target account");
            return res.status(400).send("Customer email mismatch");
          }
          const expectedKobo = Math.round(Number(purchase.amount) * 100);
          if (!Number.isSafeInteger(expectedKobo) || expectedKobo <= 0 || Number(data.amount) !== expectedKobo) {
            logAdminError("paystack-webhook", "Course purchase amount did not match the database course price");
            return res.status(400).send("Course amount mismatch");
          }
          if (purchase.paymentStatus === "completed") return res.status(200).send("OK");
          const updated = await storage.updatePurchaseStatus(purchase.id, "completed");
          if (!updated) return res.status(503).send("Course purchase update failed; retry webhook");
          return res.status(200).send("OK");
        }

        if (type === "credit_topup") {
          const packCredits = Number(creditAmount);
          const allowedPacks = [10, 25, 50, 100];
          const expectedKobo = packCredits * 100 * 100;
          if (!userId || !allowedPacks.includes(packCredits) || Number(data.amount) !== expectedKobo) {
            logAdminError("paystack-webhook", "Credit top-up metadata/amount did not match the approved pack catalogue");
            return res.status(400).send("Invalid top-up metadata or amount");
          }
          const targetUser = await storage.getUser(userId);
          if (!targetUser) return res.status(404).send("Account not found");
          if (!paymentEmailMatches(targetUser.email, data.customer?.email) || (meta.email && !paymentEmailMatches(targetUser.email, meta.email))) {
            logAdminError("paystack-webhook", "Credit top-up customer email did not match the target account");
            return res.status(400).send("Customer email mismatch");
          }
          // The unique wallet-ledger reference is the idempotency guard. The balance
          // mutation and ledger row commit atomically in Postgres.
          await addCredits(userId, packCredits, targetUser.subscriptionTier || "free", true, {
            eventType: "credit_purchase",
            reference: `paystack:${reference}`,
            paymentReference: reference,
            feature: "credit_topup",
            metadata: { packCredits, amountKobo: expectedKobo, currency: "NGN" },
          });
          return res.status(200).send("OK");
        }

        if (tierId !== "pro" || !userId || Number(data.amount) !== 500000) {
          logAdminError("paystack-webhook", "Pro payment metadata/amount did not match the approved ₦5,000 plan");
          return res.status(400).send("Invalid Pro payment metadata or amount");
        }
        const targetUser = await storage.getUser(userId);
        if (!targetUser) return res.status(404).send("Account not found");
        if (!paymentEmailMatches(targetUser.email, data.customer?.email) || (meta.email && !paymentEmailMatches(targetUser.email, meta.email))) {
          logAdminError("paystack-webhook", "Pro customer email did not match the target account");
          return res.status(400).send("Customer email mismatch");
        }
        const applied = await applyTierUpgrade(userId, "pro", reference, data.customer?.email);
        if (!applied) return res.status(503).send("Subscription application failed; retry webhook");
        try { for (const r of await pendingPayments(userId)) if ((r as any).data?.reference === reference) await storage.deleteMemoryEntry(userId, (r as any).id); } catch {}
        return res.status(200).send("OK");
      }

      // LENORY Pro is a one-time 30-day purchase, not a recurring Paystack subscription.
      // Ignore legacy recurring-subscription callbacks; expiry is enforced from our own timestamp.
      return res.status(200).send("OK");
    } catch (error) {
      logAdminError("paystack-webhook", error);
      return res.status(503).send("Payment processing unavailable; retry webhook");
    }
  });

  // ─── SUBSCRIPTION STATUS ───────────────────────────────────────────────────

  app.get('/api/subscription/status', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      res.json({
        tier: user?.subscriptionTier || 'free',
        expiresAt: user?.subscriptionExpiresAt,
        // Was backwards: a paid tier with no expiresAt set (e.g. an admin
        // grant, or an expiry that failed to persist) evaluated to
        // isActive: false just because the tier wasn't 'free'. A paid tier
        // with no expiry should read as active; only an actually-expired
        // date should read as inactive.
        isActive: user?.subscriptionTier && user.subscriptionTier !== 'free'
          ? (user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) > new Date() : true)
          : true,
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to get subscription status" });
    }
  });

  app.post('/api/subscription/cancel', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      await storage.updateUser(userId, { subscriptionTier: 'free', subscriptionExpiresAt: null });
      res.json({ success: true, message: "Subscription cancelled" });
    } catch (error) {
      res.status(500).json({ message: "Failed to cancel subscription" });
    }
  });

  app.post('/api/subscription/downgrade', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { targetTier } = req.body;
      const VALID_TIERS = ['free', 'pro'];
      if (!VALID_TIERS.includes(targetTier)) {
        return res.status(400).json({ message: "Invalid target tier" });
      }
      const user = await storage.getUser(userId);
      const currentTier = user?.subscriptionTier || 'free';
      const tierRank: Record<string, number> = { free: 0, pro: 1, premium: 1 };
      if ((tierRank[targetTier] ?? 0) >= (tierRank[currentTier] ?? 0)) {
        return res.status(400).json({ message: "Use the upgrade flow to move to a higher tier" });
      }
      await storage.updateUser(userId, {
        subscriptionTier: targetTier,
        subscriptionExpiresAt: targetTier === 'free' ? null : user?.subscriptionExpiresAt,
      } as any);
      console.log(`📉 User ${userId} downgraded from ${currentTier} → ${targetTier}`);
      res.json({ success: true, tier: targetTier, message: `Downgraded to ${targetTier}` });
    } catch (error) {
      console.error("Downgrade error:", error);
      res.status(500).json({ message: "Failed to downgrade subscription" });
    }
  });

  // ─── CREDIT SYSTEM ──────────────────────────────────────────────────────────


  app.get('/api/user/credits', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      const tier = user?.subscriptionTier || 'free';
      const credits = await getOrCreateCredits(userId, tier);
      const { maxBalance } = await getTierLimits(tier);
      res.json({
        credits: credits.balance,
        used: credits.monthlyUsed,
        limit: maxBalance,
        tier,
        isAdmin: user?.email === REAL_ADMIN_EMAIL,
      });
    } catch {
      res.status(500).json({ message: "Failed to get credits" });
    }
  });

  app.get('/api/credits', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      const tier = user?.subscriptionTier || 'free';
      const credits = await getOrCreateCredits(userId, tier);
      const { dailyAdd, maxBalance } = await getTierLimits(tier);
      res.json({
        balance: credits.balance,
        monthlyUsed: credits.monthlyUsed,
        maxMonthly: maxBalance,
        dailyLimit: dailyAdd,
        tier,
        isAdmin: user?.email === REAL_ADMIN_EMAIL,
        dailyGiven: credits.dailyGiven,
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to get credits" });
    }
  });

  app.post('/api/credits/deduct', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { amount = 1 } = req.body;
      const user = await storage.getUser(userId);
      if (user?.email === REAL_ADMIN_EMAIL) {
        return res.json({ success: true, balance: 9999, message: "Admin: unlimited" });
      }
      const tier = user?.subscriptionTier || 'free';
      const credits = await getOrCreateCredits(userId, tier);
      if (credits.balance < amount) {
        return res.status(402).json({ error: "Insufficient credits", balance: credits.balance });
      }
      const newBalance = await deductCredits(userId, amount);
      res.json({ success: true, balance: newBalance ?? (credits.balance - amount) });
    } catch (error) {
      res.status(500).json({ message: "Failed to deduct credits" });
    }
  });

  app.post('/api/credits/topup', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      if (!user?.email) return res.status(400).json({ error: "User email not found" });
      const credits = Number(req.body?.amount);
      const packs: Record<number, number> = { 10: 1000, 25: 2500, 50: 5000, 100: 10000 };
      const nairaAmount = packs[credits];
      if (!nairaAmount) return res.status(400).json({ error: "Choose one of the approved credit packs." });
      const reference = `topup_${generateId()}`;
      const initialized = await initializePayment(
        user.email,
        await convertNairaToKobo(nairaAmount),
        reference,
        { userId, email: user.email, creditAmount: credits, type: "credit_topup", amountNaira: nairaAmount },
        "/api/credits/topup/callback"
      );
      if (!initialized.status || !initialized.data?.authorization_url) {
        return res.status(502).json({ error: "Payment initialization failed" });
      }
      return res.json({ authorizationUrl: initialized.data.authorization_url, reference: initialized.data.reference });
    } catch (error) {
      console.error("Credit top-up initialization failed:", error);
      return res.status(500).json({ message: "Failed to initialize top-up" });
    }
  });

  app.get('/api/credits/topup/callback', async (req: Request, res: Response) => {
    try {
      const reference = String(req.query.reference || "");
      if (!reference) return res.redirect("/pricing?topup=failed");
      const verification = await verifyPayment(reference);
      if (!verification.status || verification.data?.status !== "success") {
        return res.redirect("/pricing?topup=failed");
      }
      const meta = verification.data.metadata || {};
      const userId = String(meta.userId || "");
      const credits = Number(meta.creditAmount);
      const packs: Record<number, number> = { 10: 1000, 25: 2500, 50: 5000, 100: 10000 };
      const nairaAmount = packs[credits];
      const expectedKobo = nairaAmount ? nairaAmount * 100 : 0;
      if (!userId || !nairaAmount || verification.data.currency !== "NGN" || Number(verification.data.amount) !== expectedKobo || meta.type !== "credit_topup") {
        logAdminError("credit-topup-callback", "Verified Paystack data did not match an approved credit pack");
        return res.redirect("/pricing?topup=verification-error");
      }
      const targetUser = await storage.getUser(userId);
      if (!targetUser) return res.redirect("/pricing?topup=account-error");
      if (!paymentEmailMatches(targetUser.email, verification.data.customer?.email) ||
          (meta.email && !paymentEmailMatches(targetUser.email, meta.email))) {
        logAdminError("credit-topup-callback", "Paystack customer email did not match the target account");
        return res.redirect("/pricing?topup=verification-error");
      }
      await addCredits(userId, credits, targetUser.subscriptionTier || "free", true, {
        eventType: "credit_purchase",
        reference: `paystack:${reference}`,
        paymentReference: reference,
        feature: "credit_topup",
        metadata: { packCredits: credits, amountKobo: expectedKobo, currency: "NGN" },
      });
      return res.redirect("/dashboard?topup=success");
    } catch (error) {
      logAdminError("credit-topup-callback", error);
      return res.redirect("/pricing?topup=processing");
    }
  });

  // ─── ADMIN CREDIT ADJUSTMENTS ──────────────────────────────────────────────

  app.get('/api/admin/credits/:userId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const adminUser = await storage.getUser(req.userId);
      if (adminUser?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ error: "Forbidden" });
      const { userId } = req.params;
      const targetUser = await storage.getUser(userId);
      const tier = (targetUser as any)?.subscriptionTier || 'free';
      const credits = await getOrCreateCredits(userId, tier);
      res.json({ balance: credits.balance, monthlyUsed: credits.monthlyUsed });
    } catch (error) {
      res.status(500).json({ message: "Failed to get credits" });
    }
  });

  app.post('/api/admin/credits/:userId/reset-daily', supabaseAuth, async (req: any, res: Response) => {
    try {
      const adminUser = await storage.getUser(req.userId);
      if (adminUser?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ error: "Forbidden" });
      const { userId } = req.params;
      const targetUser = await storage.getUser(userId);
      const tier = (targetUser as any)?.subscriptionTier || 'free';
      const result = await resetDailyCredits(userId, tier);
      if (!result) return res.status(500).json({ message: "Reset failed" });
      res.json({ success: true, newBalance: result.balance, tier });
    } catch (error) {
      res.status(500).json({ message: "Failed to reset daily credits" });
    }
  });

  app.post('/api/admin/credits/:userId/reset-monthly', supabaseAuth, async (req: any, res: Response) => {
    try {
      const adminUser = await storage.getUser(req.userId);
      if (adminUser?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ error: "Forbidden" });
      const { userId } = req.params;
      const targetUser = await storage.getUser(userId);
      const tier = (targetUser as any)?.subscriptionTier || 'free';
      const result = await resetMonthlyCredits(userId, tier);
      if (!result) return res.status(500).json({ message: "Reset failed" });
      res.json({ success: true, newBalance: result.balance, monthlyUsed: result.monthlyUsed, tier });
    } catch (error) {
      res.status(500).json({ message: "Failed to reset monthly credits" });
    }
  });

  app.post('/api/admin/credits/:userId', supabaseAuth, async (req: any, res: Response) => {
    try {
      const adminUser = await storage.getUser(req.userId);
      if (adminUser?.email !== REAL_ADMIN_EMAIL) return res.status(403).json({ error: "Forbidden" });
      const { userId } = req.params;
      const { amount, action, reason } = req.body || {};
      const numericAmount = Number(amount);
      if (!["set", "add", "deduct"].includes(action) || !Number.isSafeInteger(numericAmount) || numericAmount < 0) {
        return res.status(400).json({ error: "Invalid wallet adjustment" });
      }
      if (typeof reason !== "string" || reason.trim().length < 4) {
        return res.status(400).json({ error: "A reason is required for every manual wallet adjustment." });
      }
      const targetUser = await storage.getUser(userId);
      if (!targetUser) return res.status(404).json({ error: "User not found" });
      const tier = targetUser.subscriptionTier || "free";
      const credits = await getOrCreateCredits(userId, tier);
      let newBalance = credits.balance;
      const delta = action === "set"
        ? numericAmount - credits.balance
        : action === "add" ? numericAmount : -numericAmount;
      if (delta !== 0) {
        newBalance = await addCredits(userId, delta, tier, true, {
          eventType: "admin_adjustment",
          reference: `admin-adjustment:${generateId()}`,
          feature: "admin_wallet_adjustment",
          adminActor: req.userId,
          metadata: { reason: reason.trim(), action },
        });
      }
      return res.json({ success: true, balance: newBalance });
    } catch (error) {
      logAdminError("admin-wallet-adjustment", error);
      return res.status(500).json({ message: "Failed to adjust credits" });
    }
  });

  // ─── GEMINI VISION ──────────────────────────────────────────────────────────

  app.post('/api/chat/analyze-vision', supabaseAuth, async (req: any, res: Response) => {
    try {
      const { base64, mimeType: rawMimeType, fileName, prompt, sessionId } = req.body;
      if (!base64 || !rawMimeType) return res.status(400).json({ error: "Missing base64 or mimeType" });
      const mimeType = (rawMimeType === "application/octet-stream" || !rawMimeType) ? "image/jpeg" : rawMimeType;
      let noteContextInstruction = "";
      if (sessionId) {
        try {
          const session = await storage.getChatSession(sessionId);
          if (session?.summary?.startsWith("__NOTE_CONTEXT__")) {
            const noteContent = session.summary.substring("__NOTE_CONTEXT__".length);
            noteContextInstruction = `You are helping a student practise using their own uploaded notes. Answer using ONLY the note content below — if the note doesn't cover the question, say so clearly.\n\nSTUDENT'S NOTE:\n${noteContent}\n\n`;
          } else if (session?.summary?.startsWith("KBFOLDER:")) {
            const folderId = session.summary.substring("KBFOLDER:".length).split(":")[0];
            const files = await storage.getKBFiles(folderId);
            const materials = files.map((f: any) => `--- ${f.name} ---\n${(f.extracted_text || "").substring(0, 3000)}`).join("\n\n").substring(0, 12000);
            if (materials) noteContextInstruction = `You are helping the student study material from their Knowledge Base folder. Consider this context alongside the file being analyzed:\n\n${materials}\n\n`;
          }
        } catch {}
      }
      const textInstruction = prompt
        ? `${noteContextInstruction}${prompt}\n\nIf this involves math, physics, chemistry, or any calculation: wrap ALL math in LaTeX dollar-sign delimiters (inline $x^2$, block $$...$$ on its own line) — never write LaTeX commands like \\displaystyle, \\boxed, \\frac as bare text outside $ delimiters. Solve step-by-step exactly as a student would write it by hand in a workbook, one step per line, and box the final answer with $$\\boxed{...}$$. Double-check every calculation before presenting it.\n\n${EXAM_BOOKLET_MODE_PROMPT}`
        : `${noteContextInstruction}Extract and describe all content from this file. If it is an image, describe what you see in detail. If it is a document or PDF, extract the full text. If this involves math, physics, chemistry, or any calculation: wrap ALL math in LaTeX dollar-sign delimiters (inline $x^2$, block $$...$$ on its own line) — never write LaTeX commands like \\displaystyle, \\boxed, \\frac as bare text outside $ delimiters. Solve step-by-step exactly as a student would write it by hand in a workbook, one step per line, and box the final answer with $$\\boxed{...}$$. Double-check every calculation before presenting it.\n\n${EXAM_BOOKLET_MODE_PROMPT}`;
      const { GoogleGenAI } = await import('@google/genai');
      const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      // Same Gemini -> OpenRouter fallback as the batch endpoint (see there
      // for the full rationale) — not currently called by the chat UI
      // (which always uses /api/chat/analyze-vision-batch, even for 1 file)
      // but kept consistent since this is still a live, directly-callable
      // endpoint.
      let analysis = "";
      const failures: string[] = [];
      if (geminiKey) {
        try {
          const ai = new GoogleGenAI({ apiKey: geminiKey });
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("GEMINI_TIMEOUT")), 50000)
          );
          const { geminiModelCandidates } = await import("./aiRouter");
          const models = geminiModelCandidates(true);
          let lastVisionErr = "";
          for (const model of models) {
            try {
              const analysisPromise = ai.models.generateContent({
                model,
                contents: [{
                  role: "user",
                  parts: [
                    { inlineData: { mimeType: mimeType || "application/octet-stream", data: base64 } },
                    { text: textInstruction },
                  ],
                }] as any,
              });
              const response = await Promise.race([analysisPromise, timeoutPromise]);
              analysis = String((response as any).text || "").trim();
              if (analysis) { console.log(`[vision] ok via ${model}`); break; }
              lastVisionErr = `${model}: empty`;
            } catch (me: any) {
              lastVisionErr = `${model}: ${String(me?.message || me).slice(0, 120)}`;
              console.warn("[vision]", lastVisionErr);
            }
          }
          if (!analysis) throw new Error(lastVisionErr || "Gemini returned no content");
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.warn("Gemini vision analysis failed, trying OpenRouter fallback:", reason.slice(0, 300));
          failures.push(`gemini: ${reason}`);
        }
      } else {
        failures.push("gemini: GEMINI_API_KEY not configured");
      }

      if (!analysis) {
        try {
          analysis = await analyzeFilesWithOpenRouterVision([{ base64, mimeType, fileName }], textInstruction);
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.error("OpenRouter vision fallback also failed:", reason.slice(0, 300));
          failures.push(`openrouter: ${reason}`);
        }
      }

      if (!analysis) {
        const summary = failures.join(" | ");
        const isTimeout = summary.includes("GEMINI_TIMEOUT") || /timed out/i.test(summary);
        return res.status(isTimeout ? 408 : 502).json({
          error: isTimeout ? "File analysis timed out — try a smaller or simpler file." : "Both analysis providers are unavailable right now. Please try again shortly.",
          detail: summary,
        });
      }

      console.log(`✅ Vision analysis complete for ${fileName || 'file'} (${analysis.length} chars)`);
      res.json({ analysis });
    } catch (error: any) {
      const msg: string = error?.message || String(error);
      console.error("Vision analyze error:", msg);
      res.status(500).json({ error: "Failed to analyze file", detail: msg });
    }
  });


  async function buildVisionOcrContext(files: { base64: string; mimeType: string; fileName?: string }[]): Promise<string> {
    try {
      const imageFiles = files.filter((f) => String(f.mimeType || "").startsWith("image/"));
      if (!imageFiles.length) return "";
      const { getOcrProvider, combinePageTexts } = await import("./handwritingOcr");
      const provider = getOcrProvider();
      const pages = imageFiles.slice(0, 8).map((f, index) => ({
        index,
        buffer: Buffer.from(f.base64, "base64"),
        mimeType: f.mimeType,
        fileName: f.fileName || `page-${index + 1}`,
      }));
      const results = [];
      for (const page of pages) {
        try {
          results.push(await provider.extractPage(page));
        } catch (e: any) {
          console.warn("[vision-ocr] page failed", page.fileName, e?.message || e);
        }
      }
      const text = combinePageTexts(results).trim();
      if (!text) return "";
      return `\n\nOCR TEXT EXTRACTED FROM UPLOADED IMAGES (high-priority source for answering; fix only obvious OCR noise):\n"""\n${text.slice(0, 28000)}\n"""\n`;
    } catch (e: any) {
      console.warn("[vision-ocr] optional OCR pass failed:", e?.message || e);
      return "";
    }
  }

  function defaultQuestionSolvePrompt(userPrompt?: string): string {
    const p = String(userPrompt || "").trim();
    if (p) return p;
    return "These uploads are exam questions, homework, or problem sets. Read every question carefully. Extract handwritten and printed text accurately. Answer each question completely and correctly with clear step-by-step reasoning. Do not wait for more instructions — solve what is shown. For math use LaTeX ($...$ / $$...$$).";
  }

  // Streaming version of the batch endpoint below — same validation, credit
  // gate, and context-building, but sends the model's response token-by-
  // token over SSE as it's generated, instead of making the client wait for
  // the entire response before showing anything. This is the actual reason
  // Claude "starts writing immediately" on an uploaded file: it's not that
  // the model itself is faster, it's that you're watching it stream instead
  // of staring at a spinner then getting a wall of text all at once.
  app.post('/api/chat/analyze-vision-stream', supabaseAuth, async (req: any, res: Response) => {
    const userId = req.userId;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    const send = (event: any) => res.write(`data: ${JSON.stringify(event)}\n\n`);

    try {
      const { files, prompt, sessionId } = req.body as { files: { base64: string; mimeType: string; fileName?: string }[]; prompt?: string; sessionId?: string };
      if (!Array.isArray(files) || files.length === 0) { send({ type: "error", message: "No files provided" }); return res.end(); }
      if (files.length > 20) { send({ type: "error", message: "Too many files — please send 20 or fewer at once" }); return res.end(); }
      const totalBase64Bytes = files.reduce((sum, f) => sum + (f.base64?.length || 0), 0);
      if (totalBase64Bytes > 95 * 1024 * 1024) {
        send({ type: "error", message: "These files together are too large for one request. Send fewer or smaller files at a time." });
        return res.end();
      }
      for (const f of files) {
        if (!f.base64 || !f.mimeType) { send({ type: "error", message: "Each file needs base64 and mimeType" }); return res.end(); }
      }

      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      const cost = Math.min(files.length, 10);
      const gate = await checkCreditGate(userId, user?.email, tier, cost, "Analyze files");
      if (!gate.allowed) { send({ type: "error", message: gate.message, error: gate.error, balance: gate.balance }); return res.end(); }

      send({ type: "status", status: "thinking" });

      let noteContextInstruction = "";
      if (sessionId) {
        try {
          const session = await storage.getChatSession(sessionId);
          if (session?.summary?.startsWith("__NOTE_CONTEXT__")) {
            const noteContent = session.summary.substring("__NOTE_CONTEXT__".length);
            noteContextInstruction = `You are helping a student practise using their own uploaded notes. Answer using ONLY the note content below — if the note doesn't cover the question, say so clearly.\n\nSTUDENT'S NOTE:\n${noteContent}\n\n`;
          } else if (session?.summary?.startsWith("KBFOLDER:")) {
            const folderId = session.summary.substring("KBFOLDER:".length).split(":")[0];
            const kbFiles = await storage.getKBFiles(folderId);
            const materials = kbFiles.map((f: any) => `--- ${f.name} ---\n${(f.extracted_text || "").substring(0, 3000)}`).join("\n\n").substring(0, 12000);
            if (materials) noteContextInstruction = `You are helping the student study material from their Knowledge Base folder. Consider this context alongside the files being analyzed:\n\n${materials}\n\n`;
          }
        } catch {}
      }

      const ocrContext = await buildVisionOcrContext(files);
      const fileList = files.map((f, i) => `${i + 1}. ${f.fileName || `file ${i + 1}`}`).join("\n");
      const batchInstruction = `${noteContextInstruction}You have been given ${files.length} file${files.length > 1 ? "s" : ""} together in this one request:\n${fileList}\n\n${defaultQuestionSolvePrompt(prompt) + ocrContext}\n\nIf the files are multiple pages/photos of the same document or problem set, treat them as one continuous piece of work in the order given, not separate unrelated items. If this involves math, physics, chemistry, or any calculation: wrap ALL math in LaTeX dollar-sign delimiters (inline $x^2$, block $$...$$ on its own line) — never write LaTeX commands like \\displaystyle, \\boxed, \\frac as bare text outside $ delimiters. Solve step-by-step exactly as a student would write it by hand in a workbook, one step per line, and box the final answer with $$\\boxed{...}$$. Double-check every calculation before presenting it.\n\n${EXAM_BOOKLET_MODE_PROMPT}`;

      let fullText = "";
      let streamedAny = false;
      let usedProvider = "gemini";
      const failures: string[] = [];

      // Try Gemini streaming first. Only fall back to OpenRouter if Gemini
      // fails BEFORE producing any real content — once real tokens have
      // started reaching the client, switching providers mid-stream would
      // just produce garbled mixed output, so a mid-stream failure ends the
      // stream with whatever was generated rather than attempting a messy
      // recovery.
      const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      // Try several Gemini models — a single hard-coded id was causing
      // "both providers unavailable" whenever that one model was missing
      // or out of quota on the project key.
      if (geminiKey) {
        let streamModelUsed = "";
        try {
          const { GoogleGenAI } = await import('@google/genai');
          const ai = new GoogleGenAI({ apiKey: geminiKey });
          const parts: any[] = files.map(f => ({ inlineData: { mimeType: f.mimeType, data: f.base64 } }));
          parts.push({ text: batchInstruction });
          const { geminiModelCandidates } = await import("./aiRouter");
          const streamModels = geminiModelCandidates(true);
          let streamGen: any = null;
          for (const model of streamModels) {
            try {
              streamGen = await ai.models.generateContentStream({
                model,
                contents: [{ role: "user", parts }] as any,
              });
              streamModelUsed = model;
              break;
            } catch (se: any) {
              console.warn(`[vision-stream] ${model}:`, String(se?.message || se).slice(0, 120));
            }
          }
          if (!streamGen) throw new Error("No Gemini model accepted this vision stream request");
          console.log(`[vision-stream] using ${streamModelUsed}`);
          send({ type: "status", status: "writing" });
          for await (const chunk of streamGen) {
            const chunkText = (chunk as any).text;
            if (chunkText) {
              fullText += chunkText;
              streamedAny = true;
              send({ type: "token", token: chunkText });
            }
          }
          if (streamedAny) {
            console.log(`✅ Gemini vision stream via ${streamModelUsed}`);
          }
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.warn(`Gemini vision stream (${streamModelUsed || "unknown"}) failed:`, reason.slice(0, 200));
          failures.push(`gemini/${streamModelUsed || "unknown"}: ${reason.slice(0, 120)}`);
        }
      } else {
        failures.push("gemini: GEMINI_API_KEY not configured");
      }

      if (!streamedAny) {
        const apiKey = undefined; // OpenRouter vision fallback is disabled in V1.
        if (!apiKey) {
          failures.push("openrouter: OPENROUTER_API_KEY not configured");
        } else {
          const content: any[] = [{ type: "text", text: batchInstruction }];
          for (const f of files) content.push({ type: "image_url", image_url: { url: `data:${f.mimeType};base64,${f.base64}` } });
          const OR_VISION_MODELS = [
            "openai/gpt-4o-mini",
            "openai/gpt-4o",
            "google/gemini-2.0-flash-001",
            "google/gemini-flash-1.5",
          ];
          for (const orModel of OR_VISION_MODELS) {
            if (streamedAny) break;
            try {
              const orResponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                method: "POST",
                headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "HTTP-Referer": "https://lenory.app", "X-Title": "LENORY AI" },
                body: JSON.stringify({ model: orModel, messages: [{ role: "user", content }], max_tokens: 4096, stream: true }),
                signal: AbortSignal.timeout(60000),
              });
              if (!orResponse.ok || !orResponse.body) {
                const errText = await orResponse.text().catch(() => "");
                throw new Error(`${orModel} (${orResponse.status}): ${errText.slice(0, 150)}`);
              }
              send({ type: "status", status: "writing" });
              const reader = orResponse.body.getReader();
              const decoder = new TextDecoder();
              let buffer = "";
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() || "";
                for (const line of lines) {
                  if (!line.startsWith("data: ")) continue;
                  const payload = line.slice(6).trim();
                  if (payload === "[DONE]") continue;
                  try {
                    const json = JSON.parse(payload);
                    const delta = json?.choices?.[0]?.delta?.content;
                    if (delta) {
                      fullText += delta;
                      streamedAny = true;
                      send({ type: "token", token: delta });
                    }
                  } catch {}
                }
              }
              if (streamedAny) {
                usedProvider = "openrouter";
                console.log(`✅ OpenRouter vision stream via ${orModel}`);
              } else {
                failures.push(`openrouter/${orModel}: empty stream`);
              }
            } catch (e) {
              const reason = e instanceof Error ? e.message : String(e);
              console.error(`OpenRouter vision stream (${orModel}) failed:`, reason.slice(0, 200));
              failures.push(`openrouter/${orModel}: ${reason.slice(0, 120)}`);
            }
          }
        }
      }

      if (!streamedAny) {
        const summary = failures.join(" | ");
        console.error("Vision stream error (all providers):", summary);
        send({ type: "error", message: "Both analysis providers are unavailable right now. Please try again shortly.", detail: summary });
        return res.end();
      }

      console.log(`✅ Streamed vision analysis complete via ${usedProvider} for ${files.length} files (${fullText.length} chars)`);
      if (user?.email !== REAL_ADMIN_EMAIL) await deductCredits(userId, cost);
      send({ type: "done", analysis: fullText });
      res.end();
    } catch (error: any) {
      const msg: string = error?.message || String(error);
      console.error("Vision stream error:", msg);
      try { send({ type: "error", message: "Failed to analyze files", detail: msg }); } catch {}
      res.end();
    }
  });

  // Previously, selecting multiple files fired N completely separate,
  // isolated Gemini calls — one full network round-trip per file, each with
  // zero awareness of the others — then the client just concatenated the
  // results afterward. That's both slow (N round-trips instead of 1) AND not
  // actually "analyzing them together": the model never saw file 2 while
  // reading file 1, so it couldn't relate/compare/treat them as one set
  // (e.g. multiple photographed pages of the same worked problem). This
  // endpoint sends every file in ONE Gemini request as multiple inlineData
  // parts, so the model reasons over the whole batch at once and it's a
  // single round-trip no matter how many files were selected.
  app.post('/api/chat/analyze-vision-batch', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { files, prompt, sessionId } = req.body as { files: { base64: string; mimeType: string; fileName?: string }[]; prompt?: string; sessionId?: string };
      if (!Array.isArray(files) || files.length === 0) return res.status(400).json({ error: "No files provided" });
      if (files.length > 20) return res.status(400).json({ error: "Too many files — please send 20 or fewer at once" });
      // Server-side backstop matching the client-side pre-check: Gemini's own
      // inline request cap is ~100MB total (base64-encoded, all files + text
      // combined) as of Jan 2026. The client already checks this before
      // sending, but a direct API call (or a client that skipped the check)
      // still needs to fail with a clear message here rather than a vague
      // 500 from Gemini after using real API time.
      const totalBase64Bytes = files.reduce((sum, f) => sum + (f.base64?.length || 0), 0);
      if (totalBase64Bytes > 95 * 1024 * 1024) {
        return res.status(413).json({ error: "These files together are too large for one request (Gemini's own limit is ~100MB per request). Send fewer or smaller files at a time." });
      }
      for (const f of files) {
        if (!f.base64 || !f.mimeType) return res.status(400).json({ error: "Each file needs base64 and mimeType" });
      }

      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      // 1 credit for the first file, +1 for each additional — a batch of 20
      // is still one Gemini call, but genuinely more tokens for the model to
      // read than a single file, so cost should scale with batch size the
      // same way it already does for a KB-linked chat message.
      const cost = Math.min(files.length, 10);
      const gate = await checkCreditGate(userId, user?.email, tier, cost, "Analyze files");
      if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });

      let noteContextInstruction = "";
      if (sessionId) {
        try {
          const session = await storage.getChatSession(sessionId);
          if (session?.summary?.startsWith("__NOTE_CONTEXT__")) {
            const noteContent = session.summary.substring("__NOTE_CONTEXT__".length);
            noteContextInstruction = `You are helping a student practise using their own uploaded notes. Answer using ONLY the note content below — if the note doesn't cover the question, say so clearly.\n\nSTUDENT'S NOTE:\n${noteContent}\n\n`;
          } else if (session?.summary?.startsWith("KBFOLDER:")) {
            const folderId = session.summary.substring("KBFOLDER:".length).split(":")[0];
            const kbFiles = await storage.getKBFiles(folderId);
            const materials = kbFiles.map((f: any) => `--- ${f.name} ---\n${(f.extracted_text || "").substring(0, 3000)}`).join("\n\n").substring(0, 12000);
            if (materials) noteContextInstruction = `You are helping the student study material from their Knowledge Base folder. Consider this context alongside the files being analyzed:\n\n${materials}\n\n`;
          }
        } catch {}
      }

      const ocrContext = await buildVisionOcrContext(files);
      const fileList = files.map((f, i) => `${i + 1}. ${f.fileName || `file ${i + 1}`}`).join("\n");
      const batchInstruction = `${noteContextInstruction}You have been given ${files.length} file${files.length > 1 ? "s" : ""} together in this one request:\n${fileList}\n\n${defaultQuestionSolvePrompt(prompt) + ocrContext}\n\nIf the files are multiple pages/photos of the same document or problem set, treat them as one continuous piece of work in the order given, not separate unrelated items. If this involves math, physics, chemistry, or any calculation: wrap ALL math in LaTeX dollar-sign delimiters (inline $x^2$, block $$...$$ on its own line) — never write LaTeX commands like \\displaystyle, \\boxed, \\frac as bare text outside $ delimiters. Solve step-by-step exactly as a student would write it by hand in a workbook, one step per line, and box the final answer with $$\\boxed{...}$$. Double-check every calculation before presenting it.\n\n${EXAM_BOOKLET_MODE_PROMPT}`;

      const { GoogleGenAI } = await import('@google/genai');
      const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
      // Previously this only ever tried Gemini — if the API key's project
      // has zero free-tier quota (the same root cause that was blocking
      // image generation), EVERY file analysis failed with no fallback at
      // all, generic error, and the real reason ('detail' in the response)
      // was already being computed here but the client wasn't displaying
      // it. Now: try Gemini first, and if it fails for ANY reason, fall
      // back to OpenRouter (gpt-4o-mini, vision-capable) — a completely
      // different provider and quota bucket, using the OPENROUTER_API_KEY
      // that's already configured for Ultra-tier chat, so this works
      // immediately with no new setup needed.
      let analysis = "";
      let usedProvider = "gemini";
      const failures: string[] = [];
      if (geminiKey) {
        try {
          const ai = new GoogleGenAI({ apiKey: geminiKey });
          // More content to read than a single-file request, so a bit more
          // headroom than the 50s single-file timeout — still one round-trip,
          // not N, so this is still faster overall than the old per-file loop
          // for anything more than 1 file.
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("GEMINI_TIMEOUT")), 120000)
          );
          const parts: any[] = files.map(f => ({ inlineData: { mimeType: f.mimeType, data: f.base64 } }));
          parts.push({ text: batchInstruction });
          const { geminiModelCandidates } = await import("./aiRouter");
          const batchModels = geminiModelCandidates(true);
          let lastBatchErr = "";
          for (const model of batchModels) {
            try {
              const analysisPromise = ai.models.generateContent({
                model,
                contents: [{ role: "user", parts }] as any,
              });
              const response = await Promise.race([analysisPromise, timeoutPromise]);
              analysis = String((response as any).text || "").trim();
              if (analysis) { console.log(`[vision-batch] ok via ${model}`); break; }
              lastBatchErr = `${model}: empty`;
            } catch (be: any) {
              lastBatchErr = `${model}: ${String(be?.message || be).slice(0, 120)}`;
              console.warn("[vision-batch]", lastBatchErr);
            }
          }
          if (!analysis) throw new Error(lastBatchErr || "Gemini returned no content");
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.warn("Gemini vision analysis failed, trying OpenRouter fallback:", reason.slice(0, 300));
          failures.push(`gemini: ${reason}`);
        }
      } else {
        failures.push("gemini: GEMINI_API_KEY not configured");
      }

      if (!analysis) {
        try {
          analysis = await analyzeFilesWithOpenRouterVision(files, batchInstruction);
          usedProvider = "openrouter";
          console.log("✅ Batch vision analysis completed via OpenRouter fallback");
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          console.error("OpenRouter vision fallback also failed:", reason.slice(0, 300));
          failures.push(`openrouter: ${reason}`);
        }
      }

      if (!analysis) {
        const summary = failures.join(" | ");
        console.error("Batch vision analyze error (all providers):", summary);
        const isTimeout = summary.includes("GEMINI_TIMEOUT") || /timed out/i.test(summary);
        return res.status(isTimeout ? 408 : 502).json({
          error: isTimeout
            ? "Analysis timed out — try fewer files or smaller files at once."
            : "Both analysis providers are unavailable right now. Please try again shortly.",
          detail: summary,
        });
      }

      console.log(`✅ Batch vision analysis complete via ${usedProvider} for ${files.length} files (${analysis.length} chars)`);
      if (user?.email !== REAL_ADMIN_EMAIL) await deductCredits(userId, cost);
      res.json({ analysis });
    } catch (error: any) {
      const msg: string = error?.message || String(error);
      console.error("Batch vision analyze error:", msg);
      res.status(500).json({ error: "Failed to analyze files", detail: msg });
    }
  });

  // ─── ASSEMBLYAI TOKEN ──────────────────────────────────────────────────────

  app.post('/api/assemblyai/token', supabaseAuth, async (_req: any, res: Response) => {
    try {
      const apiKey = process.env.ASSEMBLYAI_API_KEY;
      if (!apiKey) return res.status(500).json({ error: "AssemblyAI not configured" });
      const response = await fetch('https://api.assemblyai.com/v2/realtime/token', {
        method: 'POST',
        headers: { authorization: apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ expires_in: 480 }),
      });
      if (!response.ok) {
        const text = await response.text();
        console.error('AssemblyAI token error:', text);
        return res.status(response.status).json({ error: 'Token request failed' });
      }
      const data = await response.json();
      res.json({ token: data.token });
    } catch (error) {
      console.error('AssemblyAI token error:', error);
      res.status(500).json({ error: "Token generation failed" });
    }
  });

  // ─── VOICE CREDIT TRACKING ─────────────────────────────────────────────────

  app.post('/api/voice/heartbeat', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const user = await storage.getUser(userId);
      if (user?.email === REAL_ADMIN_EMAIL) {
        return res.json({ success: true, creditsDeducted: 0, newBalance: null, lowCredits: false });
      }
      const tier = (user as any)?.subscriptionTier || 'free';
      const CREDITS_PER_10S = Math.round(20 / 60 * 10);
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
      res.json({ success: true, creditsDeducted: CREDITS_PER_10S, newBalance, lowCredits });
    } catch (error) {
      res.status(500).json({ message: "Heartbeat failed" });
    }
  });

  app.post('/api/voice/end-call', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { durationSeconds = 0 } = req.body;
      const user = await storage.getUser(userId);
      const isAdmin = user?.email === REAL_ADMIN_EMAIL;
      if (isAdmin || durationSeconds <= 0) {
        return res.json({ success: true, creditsDeducted: 0, durationSeconds, minutes: 0 });
      }
      const minutes = Math.ceil(durationSeconds / 60);
      const creditsToDeduct = minutes * 20;
      const newBalance = await deductCredits(userId, creditsToDeduct);
      console.log(`🎙️ Voice call ended — user ${userId}, duration: ${durationSeconds}s (${minutes} min), deducted ${creditsToDeduct} credits, new balance: ${newBalance}`);
      res.json({ success: true, creditsDeducted: creditsToDeduct, durationSeconds, minutes, newBalance });
    } catch (error) {
      console.error("Voice end-call credit error:", error);
      res.status(500).json({ message: "Failed to process voice credits" });
    }
  });

  app.post('/api/vapi/log-call', (_req: Request, res: Response) => {
    return res.status(410).json({ message: "Vapi integration has been retired" });
  });

  app.post('/api/vapi/tool-call', (_req: any, res: Response) => {
    // Vapi is retired from the approved V1 voice architecture. Do not accept
    // tool calls even when an old VAPI_SERVER_SECRET remains configured.
    return res.status(410).json({ error: "Vapi tool integration has been retired" });
  });

  app.post('/api/vapi/end-call', (_req: Request, res: Response) => {
    return res.status(410).json({ message: "Vapi integration has been retired" });
  });

  app.post('/api/tts/openai', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const { text, voice = "alloy" } = req.body;
      if (!text) return res.status(400).json({ error: "text is required" });
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return res.status(500).json({ error: "OpenAI TTS is not configured (missing OPENAI_API_KEY)" });

      // Previously free and unlimited on any tier despite billing a real,
      // paid TTS provider per character — a flat small charge is enough to
      // close that gap without meaningfully affecting a normal user's flow.
      const ttsUser = await storage.getUser(userId);
      const ttsTier = (ttsUser as any)?.subscriptionTier || 'free';
      const gate = await checkCreditGate(userId, ttsUser?.email, ttsTier, 1, "Read aloud");
      if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });

      const validVoices = ["alloy", "echo", "fable", "onyx", "nova", "shimmer"];
      const safeVoice = validVoices.includes(voice) ? voice : "alloy";

      const oaResponse = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "tts-1", input: text.slice(0, 2000), voice: safeVoice, response_format: "mp3" }),
        signal: AbortSignal.timeout(20000),
      });

      if (!oaResponse.ok) {
        const errText = await oaResponse.text().catch(() => "");
        console.warn(`OpenAI TTS failed (${oaResponse.status}): ${errText.slice(0, 200)}`);
        return res.status(502).json({ error: `OpenAI TTS error (${oaResponse.status})` });
      }

      const arrayBuffer = await oaResponse.arrayBuffer();
      const audioBase64 = Buffer.from(arrayBuffer).toString("base64");
      logApiUsage("openai-tts", req.userId, "/api/tts/openai");
      if (ttsUser?.email !== REAL_ADMIN_EMAIL) await deductCredits(userId, 1);
      res.json({ audioBase64, mimeType: "audio/mpeg" });
    } catch (error: any) {
      console.error("OpenAI TTS error:", error);
      res.status(500).json({ error: "TTS request failed" });
    }
  });

  app.post('/api/tts/deepgram', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      const text = String(req.body?.text || "").trim();
      if (!text) return res.status(400).json({ error: "text is required" });
      if (text.length > 12000) return res.status(400).json({ error: "text is too long" });
      const apiKey = process.env.DEEPGRAM_API_KEY;
      if (!apiKey) {
        return res.status(503).json({ error: "DEEPGRAM_NOT_CONFIGURED", message: "Deepgram Flux TTS is not configured yet." });
      }
      const ttsUser = await storage.getUser(userId);
      const isAdmin = ttsUser?.email === REAL_ADMIN_EMAIL;
      const ttsTier = String((ttsUser as any)?.subscriptionTier || "free");
      const supplied = req.get("Idempotency-Key") || req.body?.idempotencyKey;
      const normalized = typeof supplied === "string" ? supplied.trim() : "";
      const idempotencyKey = /^[A-Za-z0-9._:-]{1,128}$/.test(normalized) ? normalized : nanoid();
      const walletReference = `usage:deepgram-tts:${userId}:${idempotencyKey}`;
      let alreadyCharged = false;
      if (!isAdmin) {
        if (!supabaseAdmin) return res.status(503).json({ error: "READ_ALOUD_BILLING_UNAVAILABLE" });
        const { data: priorDebit, error } = await supabaseAdmin.from("wallet_ledger")
          .select("id").eq("user_id", userId).eq("reference", walletReference).maybeSingle();
        if (error) throw error;
        alreadyCharged = !!priorDebit;
      }
      if (!alreadyCharged) {
        const gate = await checkCreditGate(userId, ttsUser?.email, ttsTier, 1, "Read aloud");
        if (!gate.allowed) return res.status(402).json({ message: gate.message, error: gate.error, balance: gate.balance });
      }
      const voice = String(req.body?.speaker || req.body?.voice || "");
      const response = await fetch(buildDeepgramFluxTtsUrl(voice), {
        method: "POST",
        headers: { Authorization: `Token ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        console.warn(`[deepgram-flux-tts] Deepgram returned ${response.status}: ${detail.slice(0,160)}`);
        return res.status(502).json({ error: "DEEPGRAM_TTS_FAILED", message: "Deepgram could not generate speech. Your credits were not charged." });
      }
      const audio = await response.arrayBuffer();
      if (!audio.byteLength) return res.status(502).json({ error: "EMPTY_SPEECH_RESPONSE", message: "Deepgram returned empty audio. Your credits were not charged." });
      if (!isAdmin && !alreadyCharged) await deductCredits(userId, 1, walletReference, "deepgram_read_aloud");
      logApiUsage("deepgram-flux-tts", userId, "/api/tts/deepgram");
      res.json({ audioBase64: Buffer.from(audio).toString("base64"), mimeType: response.headers.get("content-type") || "audio/mpeg", voice: resolveDeepgramFluxTtsVoice(voice) });
    } catch (error: any) {
      console.error("[deepgram-flux-tts] Read Aloud failed:", error);
      res.status(500).json({ error: "TTS request failed" });
    }
  });

  // ─── ELEVENLABS TTS ─────────────────────────────────────────────────────────

  app.post('/api/elevenlabs/speech', supabaseAuth, async (req: any, res: Response) => {
    try {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      if (!apiKey) return res.status(500).json({ error: "ElevenLabs not configured" });
      const { text, voiceId = 'pNInz6obpgDQGcFmaJgB' } = req.body;
      if (!text) return res.status(400).json({ error: "text is required" });
      const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'content-type': 'application/json',
          'accept': 'audio/mpeg',
        },
        body: JSON.stringify({
          text: text.slice(0, 500),
          model_id: 'eleven_monolingual_v1',
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      });
      if (!response.ok) return res.status(500).json({ error: "TTS failed" });
      const buffer = await response.arrayBuffer();
      res.set('Content-Type', 'audio/mpeg');
      res.send(Buffer.from(buffer));
    } catch (error) {
      res.status(500).json({ error: "ElevenLabs error" });
    }
  });

  // ─── VIDEO GENERATION ──────────────────────────────────────────────────────

  app.post('/api/video/generate', supabaseAuth, (_req: any, res: Response) => {
    return res.status(410).json({ error: "VIDEO_GENERATION_V2", message: "Video generation is not included in LENORY V1." });
  });

  app.get('/api/video/status/:id', supabaseAuth, async (req: any, res: Response) => {
    try {
      const replicateToken = process.env.REPLICATE_API_TOKEN || process.env['Replicate api'] || process.env['REPLICATE_API'];
      const { id } = req.params;
      const response = await fetch(`https://api.replicate.com/v1/predictions/${id}`, {
        headers: { Authorization: `Bearer ${replicateToken}` },
      });
      const data = await response.json();
      res.json({ status: data.status, output: data.output, error: data.error });
    } catch (error) {
      res.status(500).json({ error: "Status check failed" });
    }
  });

  // ─── GROQ WHISPER ──────────────────────────────────────────────────────────

  const groqUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 120 * 1024 * 1024 },
  });

  async function runFfmpeg(args: string[]): Promise<void> {
    // @ts-ignore
    const ffmpegStatic = (await import("ffmpeg-static")).default as string;
    const { spawn } = await import("child_process");
    await new Promise<void>((resolve, reject) => {
      const ff = spawn(ffmpegStatic, args);
      let stderr = "";
      ff.stderr.on("data", (d) => { stderr += d.toString(); });
      ff.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg failed (${code}): ${stderr.slice(-500)}`));
      });
      ff.on("error", reject);
    });
  }

  /** Convert any audio/video to mono 16kHz MP3 Groq accepts. */
  async function convertMediaToGroqMp3(inputPath: string): Promise<string> {
    const outPath = `${inputPath}.mp3`;
    await runFfmpeg([
      "-y", "-i", inputPath,
      "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
      "-f", "mp3", outPath,
    ]);
    if (!fs.existsSync(outPath)) throw new Error("ffmpeg produced no output");
    return outPath;
  }

  /** Split long MP3 into ~8 minute segment files under 20MB each. */
  async function splitMp3ForGroq(mp3Path: string): Promise<string[]> {
    const size = fs.statSync(mp3Path).size;
    if (size <= 20 * 1024 * 1024) return [mp3Path];
    const pattern = `${mp3Path}.part%03d.mp3`;
    await runFfmpeg([
      "-y", "-i", mp3Path,
      "-f", "segment", "-segment_time", "480",
      "-c", "copy", pattern,
    ]);
    const dir = path.dirname(mp3Path);
    const base = path.basename(mp3Path);
    const parts = fs.readdirSync(dir)
      .filter((f) => f.startsWith(base + ".part") && f.endsWith(".mp3"))
      .sort()
      .map((f) => path.join(dir, f));
    if (parts.length === 0) return [mp3Path];
    return parts;
  }

  async function transcribeFileWithGroq(filePath: string, apiKey: string, language: string) {
    const { default: OpenAI } = await import("openai");
    const groqClient = new OpenAI({ apiKey, baseURL: "https://api.groq.com/openai/v1" });
    // Prefer full whisper-large-v3 for fewer dropped words; turbo as fallback (faster/cheaper)
    const primary = process.env.GROQ_WHISPER_MODEL || "whisper-large-v3";
    const fallback = primary === "whisper-large-v3-turbo" ? "whisper-large-v3" : "whisper-large-v3-turbo";
    const tryModel = async (model: string, withLang: boolean) => {
      const opts: any = {
        file: fs.createReadStream(filePath) as any,
        model,
        response_format: "verbose_json",
        temperature: 0,
      };
      if (withLang && language && language !== "auto") opts.language = language;
      // Discourage pure hallucination of silence; still may omit quiet speech
      opts.prompt = "Transcribe every spoken word completely. Include repeated words if spoken. Do not summarize.";
      return groqClient.audio.transcriptions.create(opts);
    };
    try {
      return await tryModel(primary, true);
    } catch (e1) {
      try {
        return await tryModel(primary, false);
      } catch (e2) {
        try {
          return await tryModel(fallback, false);
        } catch (e3) {
          throw e3;
        }
      }
    }
  }

  async function processTranscriptionBuffer(
    buffer: Buffer,
    originalname: string,
    language: string,
    userId: string,
    userEmail: string | undefined,
    tier: string,
  ) {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error("Speech-to-text is temporarily unavailable.");

    const origName = (originalname || "audio.webm").replace(/[^\w.\-]+/g, "_");
    const tmpFile = path.join(os.tmpdir(), `groq_in_${Date.now()}_${origName}`);
    fs.writeFileSync(tmpFile, buffer);
    let convertedFile = "";
    const cleanup: string[] = [tmpFile];
    try {
      try {
        convertedFile = await convertMediaToGroqMp3(tmpFile);
        cleanup.push(convertedFile);
      } catch (ffErr: any) {
        console.warn("ffmpeg convert failed, using original:", ffErr?.message);
        convertedFile = tmpFile;
      }

      const parts = await splitMp3ForGroq(convertedFile);
      for (const part of parts) {
        if (part !== convertedFile) cleanup.push(part);
      }

      const allTexts: string[] = [];
      const allSegments: any[] = [];
      let timeOffset = 0;
      let lang = "";
      let totalDuration = 0;

      for (const part of parts) {
        const data: any = await transcribeFileWithGroq(part, apiKey, language);
        if (data.text) allTexts.push(String(data.text).trim());
        if (data.language && !lang) lang = data.language;
        if (data.segments) {
          for (const s of data.segments) {
            allSegments.push({
              text: s.text,
              start: (s.start || 0) + timeOffset,
              end: (s.end || 0) + timeOffset,
              speaker: "Speaker",
            });
          }
        }
        const dur = Number(data.duration) || 0;
        totalDuration += dur;
        if (dur) timeOffset += dur;
        else if (data.segments?.length) {
          const last = data.segments[data.segments.length - 1];
          timeOffset += Number(last.end) || 0;
        }
      }

      if (userEmail !== REAL_ADMIN_EMAIL && totalDuration > 0) {
        const per5 = await getFeatureCost("voice_transcription_per_5min");
        const units = Math.max(1, Math.ceil(totalDuration / 60 / 5));
        const charge = units * per5;
        const credits = await getOrCreateCredits(userId, tier);
        await deductCredits(userId, Math.min(charge, credits.balance));
      }

      return {
        text: allTexts.join(" ").trim(),
        segments: allSegments,
        language: lang,
        duration: totalDuration,
      };
    } finally {
      for (const f of cleanup) {
        try { fs.unlinkSync(f); } catch {}
      }
    }
  }

  // Register async job handler once
  registerJobHandler("transcribe", async (job) => {
    const { bufferBase64, originalname, language, tier, email } = job.payload;
    const buffer = Buffer.from(bufferBase64, "base64");
    return processTranscriptionBuffer(buffer, originalname, language || "auto", job.userId, email, tier || "free");
  });

  /** Transcribe only a time range of an already-uploaded lecture (fill gaps). */
  app.post("/api/groq/transcribe-range", supabaseAuth, groqUpload.single("audio"), async (req: any, res: Response) => {
    try {
      if (!req.file?.buffer) return res.status(400).json({ message: "Audio file required" });
      const startSec = Math.max(0, Number(req.body?.startSec) || 0);
      const endSec = req.body?.endSec != null ? Math.max(startSec, Number(req.body.endSec)) : undefined;
      const language = String(req.body?.language || "auto");
      const apiKey = process.env.GROQ_API_KEY;
      if (!apiKey) return res.status(503).json({ message: "Speech-to-text unavailable" });

      const tmpIn = path.join(os.tmpdir(), `range_in_${Date.now()}_${(req.file.originalname || "a").replace(/[^\\w.-]+/g, "_")}`);
      fs.writeFileSync(tmpIn, req.file.buffer);
      const tmpClip = path.join(os.tmpdir(), `range_clip_${Date.now()}.mp3`);
      try {
        const { execFile } = await import("child_process");
        const { promisify } = await import("util");
        const execFileAsync = promisify(execFile);
        const args = ["-y", "-i", tmpIn, "-ss", String(startSec)];
        if (endSec != null && Number.isFinite(endSec)) {
          args.push("-to", String(endSec));
        }
        args.push("-vn", "-ac", "1", "-ar", "16000", "-b:a", "64k", tmpClip);
        await execFileAsync("ffmpeg", args, { timeout: 120000 });
        const data: any = await transcribeFileWithGroq(tmpClip, apiKey, language);
        const segs = (data.segments || []).map((s: any) => ({
          text: String(s.text || "").trim(),
          start: (Number(s.start) || 0) + startSec,
          end: (Number(s.end) || 0) + startSec,
          speaker: s.speaker || undefined,
        }));
        res.json({
          text: String(data.text || "").trim(),
          segments: segs,
          language: data.language,
          duration: data.duration,
          rangeStart: startSec,
          rangeEnd: endSec,
        });
      } finally {
        try { fs.unlinkSync(tmpIn); } catch {}
        try { fs.unlinkSync(tmpClip); } catch {}
      }
    } catch (e: any) {
      console.error("[transcribe-range]", e);
      res.status(500).json({ message: e?.message || "Range transcription failed" });
    }
  });

  app.post("/api/groq/transcribe", supabaseAuth, groqUpload.single("audio"), async (req: any, res: Response) => {
    try {
      if (!process.env.GROQ_API_KEY) {
        return res.status(500).json({ error: "Speech-to-text is temporarily unavailable." });
      }
      if (!req.file) return res.status(400).json({ error: "No audio file provided." });

      const userId = req.userId;
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || "free";
      const gateCost = await getFeatureCost("voice_transcription_gate");
      const gate = await checkCreditGate(userId, user?.email, tier, gateCost, "Voice transcription");
      if (!gate.allowed) {
        return res.status(402).json({ error: gate.error, message: gate.message, balance: gate.balance });
      }

      const language = (req.body?.language as string) || "auto";
      const size = req.file.buffer.length;

      // Large files: process async so mobile proxies don't kill the connection
      if (size > 4 * 1024 * 1024) {
        const job = enqueueJob("transcribe", userId, {
          bufferBase64: req.file.buffer.toString("base64"),
          originalname: req.file.originalname || "audio.webm",
          language,
          tier,
          email: user?.email,
        });
        return res.status(202).json({
          jobId: job.id,
          status: "queued",
          message: "Long audio is processing in the background. Poll /api/jobs/:id",
        });
      }

      const result = await processTranscriptionBuffer(
        req.file.buffer,
        req.file.originalname || "audio.webm",
        language,
        userId,
        user?.email ?? undefined,
        tier,
      );
      res.json(result);
    } catch (error: any) {
      console.error("Groq transcribe error:", error);
      const detail = error?.message || error?.error?.message || String(error);
      res.status(500).json({
        error: "Transcription failed",
        message: /Invalid file|format|ffmpeg/i.test(detail)
          ? "Audio format could not be processed. Try MP3 or WAV, or re-record."
          : (detail.slice(0, 300) || "Transcription failed"),
        detail,
      });
    }
  });

  // ─── WRITE MY NOTE ─────────────────────────────────────────────────────────

  app.post('/api/groq/format-notes', supabaseAuth, async (req: any, res: Response) => {
    try {
      const {
        transcript,
        subject,
        lecturer,
        topic,
        date,
        hasPhotos,
        photoCount,
        segments,
      } = req.body;
      if (!transcript) return res.status(400).json({ error: 'transcript required' });

      // Credit gate: format notes cost is admin-configurable (default 3)
      const userId = req.userId;
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      const formatCost = await getFeatureCost("format_notes");
      const gate = await checkCreditGate(userId, user?.email, tier, formatCost, "Format notes");
      if (!gate.allowed) {
        return res.status(402).json({ error: gate.error, message: gate.message, balance: gate.balance });
      }

      const segmentHint =
        Array.isArray(segments) && segments.length
          ? `\nTimestamped segments (use for references, do not invent times):\n${segments
              .slice(0, 80)
              .map((s: any) => `[${Math.floor(s.start || 0)}s] ${s.text || ""}`)
              .join("\n")
              .slice(0, 4000)}`
          : "";

      const prompt = `You are LENORY, an expert academic note-taker for students.

CRITICAL RULES:
- Improve structure and readability WITHOUT changing facts or inventing missing information.
- Never invent quotations, definitions, formulas, or technical claims that are not supported by the transcript.
- If something is unclear or uncertain, mark it **[Unverified]** rather than guessing.
- Choose a note structure appropriate for the subject (math ≠ biology practical ≠ literature). Do not force every lecture into the same template.
- Preserve the lecturer's teaching; do not replace it with a plausible substitute lecture.

Context:
- Subject/Course: ${subject || "General"}
- Topic: ${topic || "Lecture"}
- Lecturer: ${lecturer || "Not specified"}
- Date: ${date || new Date().toISOString().slice(0, 10)}
- Board photographs attached: ${hasPhotos ? `yes (${photoCount || 0})` : "no"}

Transcript:
"""
${String(transcript).slice(0, 45000)}
"""
${segmentHint}

Produce a structured markdown notebook that MAY include only sections that fit this lecture:
1. Title, date, and topic
2. Learning objectives
3. Definitions and explanations
4. Organized sections and subsections
5. Important formulas, examples, diagrams (describe; note photos if present)
6. Key terms and meanings
7. Important points emphasized by the lecturer
8. Concise revision summary
9. Potential examination questions
10. Flashcards / practice quiz items (short)
11. References to the original recording with timestamps when available
12. Areas that need verification (unclear audio) marked **[Unverified]**
13. Further study suggestions

Omit sections that do not apply. Prefer clarity over length.`;

      let notes = "";
      let formattingFallback = false;
      try {
        const { chatWithGemini } = await import('./gemini');
        notes = await chatWithGemini([{ role: 'user', content: prompt }]);
      } catch (primaryError: any) {
        console.warn('[format-notes] Gemini formatter failed; trying provider fallback:', primaryError?.message || primaryError);
        // Keep Gemini as the primary formatter, but don't make a temporary Gemini
        // empty response take down the student's saved lecture transcript.
        const { chatWithLane } = await import('./aiRouter');
        const fallbackLanes = ["fast", "vision"] as const;
        for (const lane of fallbackLanes) {
          try {
            const fallback = await chatWithLane([{ role: "user", content: prompt }], [], lane, true);
            notes = fallback.content;
            formattingFallback = true;
            console.warn(`[format-notes] Successfully formatted using ${fallback.modelUsed} fallback.`);
            break;
          } catch (fallbackError: any) {
            console.warn(`[format-notes] ${lane} fallback failed:`, fallbackError?.message || fallbackError);
          }
        }
      }

      const aiFormatted = Boolean(notes && notes.trim());
      if (!aiFormatted) {
        // Preserve the complete source transcript rather than returning HTTP 500
        // or charging credits for a formatting result that was not produced.
        notes = `# ${topic || subject || "Lecture notes"}

> AI formatting is temporarily unavailable. Your original lecture transcript has been preserved below. No AI-formatting credits were charged.

## Original lecture transcript

${String(transcript)}`;
      } else if (user?.email !== REAL_ADMIN_EMAIL) {
        await deductCredits(userId, formatCost);
      }

      res.json({
        notes,
        formattingStatus: aiFormatted ? "formatted" : "transcript_preserved",
        formattingFallback,
      });
    } catch (error) {
      console.error('Format notes error:', error);
      res.status(500).json({ error: 'Failed to format notes' });
    }
  });

  // ─── LOGOUT ─────────────────────────────────────────────────────────────────

  // Smart Note: full enhanced edition + summary (LENORY recorder transcripts only)
  app.post('/api/notes/smart-note', supabaseAuth, async (req: any, res: Response) => {
    try {
      const {
        transcript,
        subject,
        lecturer,
        topic,
        date,
        photoCount,
        photoHints,
        segments,
        source,
      } = req.body || {};
      if (!transcript || !String(transcript).trim()) {
        return res.status(400).json({ error: 'transcript required' });
      }
      if (source && source !== 'lenory' && source !== 'recorder') {
        return res.status(400).json({
          error: 'Smart Note is only available for audio recorded with LENORY',
          message: 'Smart Note works when you record with the LENORY mic, not for uploads, video, or scan notes.',
        });
      }

      const userId = req.userId;
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      const cost = await getFeatureCost("format_notes");
      const gate = await checkCreditGate(userId, user?.email, tier, cost, "Smart Note");
      if (!gate.allowed) {
        return res.status(402).json({ error: gate.error, message: gate.message, balance: gate.balance });
      }

      const segmentHint =
        Array.isArray(segments) && segments.length
          ? `\nTimestamped segments (for placement only; keep full wording):\n${segments
              .slice(0, 120)
              .map((s: any) => `[${Math.floor(s.start || 0)}s] ${s.text || ""}`)
              .join("\n")
              .slice(0, 6000)}`
          : "";

      const photoHint = photoCount
        ? `\nBoard/lecture photos available: ${photoCount}. ${photoHints || "Place [PHOTO n] markers where the lecturer referred to the board."}`
        : "\nNo board photos.";

      const prompt = `You are LENORY Smart Note. Transform a lecture TRANSCRIPT into a complete ENHANCED EDITION and a short SUMMARY.

OUTPUT FORMAT (strict):
1) First output a line exactly: ===ENHANCED===
2) Then the full enhanced lecture note in markdown
3) Then a line exactly: ===SUMMARY===
4) Then a concise structured summary of the same lecture

ENHANCED EDITION RULES (critical):
- This is the COMPLETE lecture wording, cleaned — NOT a summary and NOT shortened.
- Keep every idea and almost every spoken sentence; fix only:
  • repeated / double-spoken words
  • clear misspellings and broken grammar
  • filler that adds zero meaning (um, uh) when safe
- Add headings and subheadings when the lecture has clear sections.
- Use **bold**, *italic*, and __underline__ (or HTML <u> if needed) for emphasis the lecturer stressed.
- Highlight key terms with markdown where helpful (bold primary concepts).
- Use numbered lists and bullets where the lecturer listed steps.
- Numbers: write 0–9 as words in prose (one, two…) except for list numbering, years, formulas, and course codes.
- Keep mathematical notation and formulas; use markdown/LaTeX-friendly notation when present in speech.
- Write in clear paragraphs; do not jam text into one block.
- If photos exist, insert markers like [PHOTO 1], [PHOTO 2] at the paragraph where the board/image is discussed — never block surrounding text.
- Do not invent facts, quotes, or formulas absent from the transcript. Mark unclear items **[Unverified]**.

SUMMARY RULES:
- After ===SUMMARY=== produce a shorter structured overview (objectives, key points, terms) derived only from the enhanced content.
- Still grounded in the transcript; no new facts.

Context:
- Course: ${subject || "General"}
- Topic: ${topic || "Lecture"}
- Lecturer: ${lecturer || "Not specified"}
- Date: ${date || new Date().toISOString().slice(0, 10)}
${photoHint}

Transcript:
"""
${String(transcript).slice(0, 55000)}
"""
${segmentHint}`;

      let raw = "";
      try {
        raw = await chatWithGemini([{ role: 'user', content: prompt }]);
      } catch (primaryError: any) {
        console.warn('[smart-note] Gemini failed; fallback lanes', primaryError?.message || primaryError);
        const { chatWithLane } = await import('./aiRouter');
        for (const lane of ["fast", "vision"] as const) {
          try {
            const fallback = await chatWithLane([{ role: "user", content: prompt }], [], lane, true);
            raw = fallback.content;
            break;
          } catch (e: any) {
            console.warn(`[smart-note] ${lane} failed`, e?.message || e);
          }
        }
      }

      if (!raw || !String(raw).trim()) {
        // Fallback: enhanced = cleaned transcript, summary via existing summarize if possible
        const enhanced = String(transcript).trim();
        return res.json({
          success: true,
          enhanced,
          summary: "",
          notes: enhanced,
          fallback: true,
          message: "Model busy — returned cleaned transcript without summary",
        });
      }

      const text = String(raw);
      let enhanced = text;
      let summary = "";
      const enhMark = text.indexOf("===ENHANCED===");
      const sumMark = text.indexOf("===SUMMARY===");
      if (enhMark >= 0 && sumMark > enhMark) {
        enhanced = text.slice(enhMark + "===ENHANCED===".length, sumMark).trim();
        summary = text.slice(sumMark + "===SUMMARY===".length).trim();
      } else if (sumMark >= 0) {
        enhanced = text.slice(0, sumMark).replace(/^===ENHANCED===\s*/i, "").trim();
        summary = text.slice(sumMark + "===SUMMARY===".length).trim();
      } else {
        enhanced = text.replace(/^===ENHANCED===\s*/i, "").trim();
      }

      if (!enhanced) enhanced = String(transcript).trim();

      try {
        await deductCredits(userId, cost);
      } catch (e) {
        console.warn('[smart-note] credit deduct failed', e);
      }

      res.json({
        success: true,
        enhanced,
        summary,
        notes: [enhanced, summary].filter(Boolean).join("\n\n---\n\n## Summary\n\n"),
      });
    } catch (error: any) {
      console.error('[smart-note]', error);
      res.status(500).json({ error: error?.message || "Smart Note failed" });
    }
  });


  app.get('/api/logout', (_req: Request, res: Response) => {
    res.redirect('/');
  });

  // ─── NEW: EXTERNAL INTEGRATIONS (Google Drive, Google Docs, GitHub) ──────
  // ─── These replace the old placeholders ───────────────────────────────────

  // ============================================================
  // 1. GOOGLE DRIVE / DOCS INTEGRATION
  // ============================================================

  // Unauthenticated diagnostic — no secrets exposed, just tells us if/what Render actually loaded
  app.get('/api/integrations/debug-config', async (_req: Request, res: Response) => {
    const mask = (v: string) => v ? `${v.substring(0, 6)}...${v.substring(v.length - 4)} (${v.length} chars)` : "❌ NOT SET / EMPTY";
    res.json({
      GOOGLE_CLIENT_ID: mask(GOOGLE_CLIENT_ID),
      GOOGLE_REDIRECT_URI: GOOGLE_REDIRECT_URI || "❌ NOT SET (using localhost fallback)",
      GITHUB_CLIENT_ID: mask(GITHUB_CLIENT_ID),
      GITHUB_REDIRECT_URI: GITHUB_REDIRECT_URI || "❌ NOT SET (using localhost fallback)",
      note: "If GOOGLE_CLIENT_ID or GITHUB_CLIENT_ID show NOT SET, or the redirect URIs show the localhost fallback, Render is not passing those env vars to the running app.",
    });
  });

  app.get('/api/integrations/google-drive/auth', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const authUrl = getGoogleAuthUrl(userId);
      res.json({ authUrl });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/integrations/google-drive/callback', async (req: Request, res: Response) => {
    const { code, state } = req.query;
    if (!code || !state) return res.status(400).send('Missing code or state');
    try {
      const tokenRes = await axios.post('https://oauth2.googleapis.com/token', {
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
      });
      const { access_token, refresh_token, expires_in } = tokenRes.data;
      await storage.saveIntegrationToken({
        id: `google_${Date.now()}`,
        userId: state as string,
        provider: 'google',
        accessToken: access_token,
        refreshToken: refresh_token,
        expiresAt: new Date(Date.now() + expires_in * 1000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      res.send(`
        <html>
          <body>
            <h2>✅ Google Drive connected!</h2>
            <p>You can close this window and return to LENORY.</p>
            <script>setTimeout(() => window.close(), 2000);</script>
          </body>
        </html>
      `);
    } catch (e: any) {
      res.status(500).send(`Error: ${e.message}`);
    }
  });

  app.get('/api/integrations/google-drive/status', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'google');
      res.json({ connected: !!token });
    } catch (e: any) {
      res.json({ connected: false });
    }
  });

  app.get('/api/integrations/google-drive/files', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'google');
      if (!token) return res.status(401).json({ error: 'Not connected to Google Drive' });
      const folderId = req.query.folderId || 'root';
      const query = `'${folderId}' in parents and trashed=false`;
      const driveRes = await axios.get(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType,webViewLink,webContentLink,size,createdTime,modifiedTime,parents,iconLink,thumbnailLink)&pageSize=100`,
        { headers: { Authorization: `Bearer ${token.accessToken}` } }
      );
      const files = driveRes.data.files.map((f: any) => ({
        ...f,
        isFolder: f.mimeType === 'application/vnd.google-apps.folder',
      }));
      res.json({ files });
    } catch (e: any) {
      console.error('Google Drive files error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/integrations/google-drive/import', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const { fileId, fileName, mimeType, kbFolderId } = req.body;
      if (!fileId || !kbFolderId) return res.status(400).json({ error: 'fileId and kbFolderId are required' });
      const token = await storage.getIntegrationToken(userId, 'google');
      if (!token) return res.status(401).json({ error: 'Not connected to Google Drive' });

      let extractedText = '';
      const isTextLike = mimeType?.includes('text') || mimeType?.includes('json') || mimeType?.includes('csv') || mimeType?.includes('html');
      if (isTextLike) {
        const fileRes = await axios.get(
          `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
          { headers: { Authorization: `Bearer ${token.accessToken}` }, responseType: 'text' }
        );
        extractedText = typeof fileRes.data === 'string' ? fileRes.data : JSON.stringify(fileRes.data);
      }

      const kbFile = await storage.createKBFile({
        folder_id: kbFolderId,
        user_id: userId,
        name: fileName || 'Google Drive file',
        file_type: isTextLike ? 'text' : 'drive_file',
        source_type: 'google_drive',
        external_id: fileId,
        extracted_text: extractedText || null,
        mime_type: mimeType || null,
      });

      await storage.saveSyncedFile({
        id: `google_drive_${fileId}_${Date.now()}`,
        userId,
        sourceType: 'google_drive',
        externalId: fileId,
        externalParentId: kbFolderId,
        name: fileName || 'Google Drive file',
        type: 'file',
        mimeType: mimeType || null,
        content: extractedText || undefined,
        syncedAt: new Date(),
      });

      res.json({ file: kbFile, imported: true, extractedText: !!extractedText });
    } catch (e: any) {
      console.error('Google Drive import error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/integrations/google-docs/files', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'google');
      if (!token) return res.status(401).json({ error: 'Not connected to Google Drive' });
      const folderId = req.query.folderId || 'root';
      const query = `mimeType='application/vnd.google-apps.document' and '${folderId}' in parents and trashed=false`;
      const driveRes = await axios.get(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType,webViewLink,size,createdTime,modifiedTime,parents,iconLink,thumbnailLink)&pageSize=100`,
        { headers: { Authorization: `Bearer ${token.accessToken}` } }
      );
      const files = driveRes.data.files.map((f: any) => ({
        ...f,
        isFolder: false,
        isDoc: true,
      }));
      res.json({ files });
    } catch (e: any) {
      console.error('Google Docs error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/integrations/google-docs/extract', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const { fileId, folderId, kbFolderId } = req.body;
      if (!fileId) return res.status(400).json({ error: 'File ID required' });
      const token = await storage.getIntegrationToken(userId, 'google');
      if (!token) return res.status(401).json({ error: 'Not connected to Google Drive' });
      const docRes = await axios.get(
        `https://docs.googleapis.com/v1/documents/${fileId}`,
        { headers: { Authorization: `Bearer ${token.accessToken}` } }
      );
      let fullText = '';
      const doc = docRes.data;
      if (doc.body && doc.body.content) {
        for (const element of doc.body.content) {
          if (element.paragraph) {
            for (const paraElement of element.paragraph.elements || []) {
              if (paraElement.textRun) fullText += paraElement.textRun.content;
            }
          }
          if (element.table) {
            for (const row of element.table.tableRows || []) {
              for (const cell of row.tableCells || []) {
                for (const cellElement of cell.content || []) {
                  if (cellElement.paragraph) {
                    for (const paraElement of cellElement.paragraph.elements || []) {
                      if (paraElement.textRun) fullText += paraElement.textRun.content + ' ';
                    }
                  }
                }
              }
            }
          }
        }
      }
      await storage.saveSyncedFile({
        id: `google_doc_${fileId}_${Date.now()}`,
        userId,
        sourceType: 'google_docs',
        externalId: fileId,
        externalParentId: folderId || 'root',
        name: doc.title || 'Untitled',
        type: 'file',
        mimeType: 'application/vnd.google-apps.document',
        content: fullText,
        metadata: { docUrl: docRes.data.documentId },
        syncedAt: new Date(),
      });

      let kbFile = null;
      if (kbFolderId) {
        kbFile = await storage.createKBFile({
          folder_id: kbFolderId,
          user_id: userId,
          name: doc.title || 'Untitled Google Doc',
          file_type: 'text',
          source_type: 'google_docs',
          external_id: fileId,
          extracted_text: fullText,
          mime_type: 'application/vnd.google-apps.document',
        });
      }

      res.json({
        content: fullText,
        wordCount: fullText.split(/\s+/).filter(Boolean).length,
        title: doc.title,
        file: kbFile,
      });
    } catch (e: any) {
      console.error('Extract error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  // ============================================================
  // 2. GITHUB INTEGRATION
  // ============================================================

  app.get('/api/integrations/github/auth', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const authUrl = getGitHubAuthUrl(userId);
      res.json({ authUrl });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/integrations/github/callback', async (req: Request, res: Response) => {
    const { code, state } = req.query;
    if (!code || !state) return res.status(400).send('Missing code or state');
    try {
      const tokenRes = await axios.post(
        'https://github.com/login/oauth/access_token',
        {
          client_id: GITHUB_CLIENT_ID,
          client_secret: GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: GITHUB_REDIRECT_URI,
        },
        { headers: { Accept: 'application/json' } }
      );
      const { access_token } = tokenRes.data;
      await storage.saveIntegrationToken({
        id: `github_${Date.now()}`,
        userId: state as string,
        provider: 'github',
        accessToken: access_token,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      res.send(`
        <html>
          <body>
            <h2>✅ GitHub connected!</h2>
            <p>You can close this window and return to LENORY.</p>
            <script>setTimeout(() => window.close(), 2000);</script>
          </body>
        </html>
      `);
    } catch (e: any) {
      res.status(500).send(`Error: ${e.message}`);
    }
  });

  app.get('/api/integrations/github/status', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'github');
      res.json({ connected: !!token });
    } catch (e: any) {
      res.json({ connected: false });
    }
  });

  app.get('/api/integrations/github/repos', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'github');
      if (!token) return res.status(401).json({ error: 'Not connected to GitHub' });
      const reposRes = await axios.get(
        'https://api.github.com/user/repos?sort=updated&per_page=100',
        { headers: { Authorization: `token ${token.accessToken}` } }
      );
      res.json({ repos: reposRes.data });
    } catch (e: any) {
      console.error('GitHub repos error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/integrations/github/repos/:repo/branches', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'github');
      if (!token) return res.status(401).json({ error: 'Not connected to GitHub' });
      const { repo } = req.params;
      const owner = await getGitHubOwner(token);
      const branchesRes = await axios.get(
        `https://api.github.com/repos/${owner}/${repo}/branches`,
        { headers: { Authorization: `token ${token.accessToken}` } }
      );
      const branches = branchesRes.data.map((b: any) => b.name);
      res.json({ branches });
    } catch (e: any) {
      console.error('GitHub branches error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/integrations/github/repos/:repo/contents', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const token = await storage.getIntegrationToken(userId, 'github');
      if (!token) return res.status(401).json({ error: 'Not connected to GitHub' });
      const { repo } = req.params;
      const branch = req.query.branch as string || 'main';
      const path = req.query.path as string || '';
      const owner = await getGitHubOwner(token);
      const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`;
      try {
        const contentsRes = await axios.get(
          url,
          { headers: { Authorization: `token ${token.accessToken}` } }
        );
        let contents = contentsRes.data;
        if (!Array.isArray(contents)) contents = [contents];
        res.json({ contents });
      } catch (e: any) {
        if (e.response?.status === 404) {
          res.json({ contents: [] });
        } else {
          throw e;
        }
      }
    } catch (e: any) {
      console.error('GitHub contents error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/integrations/github/import', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      if (tier !== 'pro' && tier !== 'premium' && user?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ error: 'GitHub integration is a Pro feature' });
      }
      const { repoName, branch, path, kbFolderId } = req.body;
      if (!repoName || !path || !kbFolderId) return res.status(400).json({ error: 'repoName, path, and kbFolderId are required' });
      const token = await storage.getIntegrationToken(userId, 'github');
      if (!token) return res.status(401).json({ error: 'Not connected to GitHub' });

      const contentRes = await axios.get(
        `https://api.github.com/repos/${await getGitHubOwner(token)}/${repoName}/contents/${path}?ref=${branch || 'main'}`,
        { headers: { Authorization: `token ${token.accessToken}` } }
      );
      const data = contentRes.data;
      const decoded = data.encoding === 'base64' ? Buffer.from(data.content, 'base64').toString('utf-8') : data.content;
      const fileName = path.split('/').pop() || repoName;

      const kbFile = await storage.createKBFile({
        folder_id: kbFolderId,
        user_id: userId,
        name: fileName,
        file_type: 'code',
        source_type: 'github',
        external_id: `${repoName}:${path}`,
        extracted_text: decoded,
        file_size: data.size || decoded.length,
      });

      await storage.saveSyncedFile({
        id: `github_${repoName}_${Date.now()}`,
        userId,
        sourceType: 'github',
        externalId: `${repoName}:${path}`,
        externalParentId: kbFolderId,
        name: fileName,
        type: 'file',
        content: decoded,
        metadata: { repoName, branch, path },
        syncedAt: new Date(),
      });

      res.json({ file: kbFile, imported: true });
    } catch (e: any) {
      console.error('GitHub import error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  const SKIP_DIRS = ['node_modules', 'dist', 'build', '.git', 'vendor', '.next', 'coverage'];
  const TEXT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.c', '.cpp', '.cs', '.go', '.rb', '.php',
    '.md', '.txt', '.json', '.yml', '.yaml', '.html', '.css', '.scss', '.sql', '.sh', '.env.example', '.gitignore'];
  const MAX_CLONE_FILES = 40;
  const MAX_FILE_BYTES = 60000;

  app.post('/api/integrations/github/clone-repo', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const user = await storage.getUser(userId);
      const tier = (user as any)?.subscriptionTier || 'free';
      if (tier !== 'pro' && tier !== 'premium' && user?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ error: 'GitHub integration is a Premium feature' });
      }
      const { repoName, branch, kbFolderId } = req.body;
      if (!repoName || !kbFolderId) return res.status(400).json({ error: 'repoName and kbFolderId are required' });
      const token = await storage.getIntegrationToken(userId, 'github');
      if (!token) return res.status(401).json({ error: 'Not connected to GitHub' });
      const owner = token.userLogin || (await axios.get('https://api.github.com/user', { headers: { Authorization: `token ${token.accessToken}` } })).data.login;

      const treeRes = await axios.get(
        `https://api.github.com/repos/${owner}/${repoName}/git/trees/${branch || 'main'}?recursive=1`,
        { headers: { Authorization: `token ${token.accessToken}` } }
      );
      const allFiles = (treeRes.data.tree || []).filter((item: any) =>
        item.type === 'blob' &&
        !SKIP_DIRS.some((d) => item.path.includes(`${d}/`)) &&
        TEXT_EXTENSIONS.some((ext) => item.path.endsWith(ext)) &&
        (item.size || 0) < MAX_FILE_BYTES
      ).slice(0, MAX_CLONE_FILES);

      let cloned = 0;
      const errors: string[] = [];
      for (const item of allFiles) {
        try {
          const blobRes = await axios.get(item.url, { headers: { Authorization: `token ${token.accessToken}` } });
          const content = blobRes.data.encoding === 'base64' ? Buffer.from(blobRes.data.content, 'base64').toString('utf-8') : blobRes.data.content;
          await storage.createKBFile({
            folder_id: kbFolderId, user_id: userId, name: item.path,
            file_type: 'code', source_type: 'github', external_id: `${repoName}:${item.path}`,
            extracted_text: content, file_size: item.size || content.length,
          });
          cloned++;
        } catch (e: any) {
          errors.push(item.path);
        }
      }

      res.json({
        cloned, totalFound: allFiles.length, skippedTooMany: (treeRes.data.tree || []).length > MAX_CLONE_FILES,
        errors: errors.length ? errors : undefined,
      });
    } catch (e: any) {
      console.error('GitHub clone-repo error:', e.message);
      res.status(500).json({ error: e.message });
    }
  });

  // ============================================================
  // 3. SYNC ENDPOINT (Common for all integrations)
  // ============================================================

  app.post('/api/integrations/sync', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const { sourceType, folderId, repoId, repoName, branch } = req.body;
      await storage.saveSyncedFile({
        id: `sync_${Date.now()}`,
        userId,
        sourceType: sourceType || 'unknown',
        externalId: repoId || folderId || 'unknown',
        name: repoName || 'Synced Folder',
        type: 'folder',
        metadata: { branch, syncedAt: new Date() },
        syncedAt: new Date(),
      });
      res.json({
        success: true,
        message: `Sync started for ${sourceType}`,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ============================================================
  // 4. LEARNING SYSTEM ENDPOINTS (Phase 3)
  // ============================================================

  app.get('/api/learn/path/:pathId', supabaseAuth, async (req: any, res: Response) => {
    const paths: Record<string, any> = {
      'html-basics': {
        id: 'html-basics',
        title: 'HTML Basics',
        steps: [
          { id: 'html-1', title: 'What is HTML?', description: 'Understand the purpose of HTML...', type: 'lesson', content: 'HTML (HyperText Markup Language) is the standard markup language...', is_completed: false, order: 1 },
          { id: 'html-2', title: 'Your First HTML Page', description: 'Write your first HTML document.', type: 'exercise', content: 'Create a basic HTML page...', code_snippet: '<!DOCTYPE html>\n<html>\n<head>\n  <title>My First Page</title>\n</head>\n<body>\n  \n</body>\n</html>', is_completed: false, order: 2 },
          { id: 'html-3', title: 'Common HTML Tags', description: 'Learn headings, paragraphs, lists...', type: 'lesson', content: 'HTML provides many tags...', is_completed: false, order: 3 },
          { id: 'html-4', title: 'Build a Simple Webpage', description: 'Combine everything you\'ve learned.', type: 'project', content: 'Build a personal profile page...', is_completed: false, order: 4 },
        ],
      },
      'css-basics': {
        id: 'css-basics',
        title: 'CSS Basics',
        steps: [
          { id: 'css-1', title: 'What is CSS?', description: 'Understand how CSS styles HTML elements.', type: 'lesson', content: 'CSS (Cascading Style Sheets) is used to style...', is_completed: false, order: 1 },
          { id: 'css-2', title: 'CSS Selectors & Properties', description: 'Learn how to target elements and apply styles.', type: 'lesson', content: 'CSS selectors allow you to target...', is_completed: false, order: 2 },
          { id: 'css-3', title: 'Styling Your HTML', description: 'Apply CSS to your HTML page.', type: 'exercise', content: 'Style your personal profile page...', is_completed: false, order: 3 },
        ],
      },
      'javascript-basics': {
        id: 'javascript-basics',
        title: 'JavaScript Basics',
        steps: [
          { id: 'js-1', title: 'What is JavaScript?', description: 'Understand the role of JavaScript.', type: 'lesson', content: 'JavaScript is a programming language...', is_completed: false, order: 1 },
          { id: 'js-2', title: 'Variables & Data Types', description: 'Learn how to store and manipulate data.', type: 'lesson', content: 'Variables are containers for storing data...', is_completed: false, order: 2 },
          { id: 'js-3', title: 'Functions & Events', description: 'Write functions and handle user interactions.', type: 'exercise', content: 'Add a button that changes the page color...', is_completed: false, order: 3 },
        ],
      },
      'full-stack': {
        id: 'full-stack',
        title: 'Full Stack Web Development',
        is_premium: true,
        steps: [
          { id: 'fs-1', title: 'Introduction to Full Stack', description: 'Understand the full stack architecture.', type: 'lesson', content: 'Full stack development involves both frontend and backend...', is_completed: false, order: 1 },
          { id: 'fs-2', title: 'Building the Frontend', description: 'Create a React application.', type: 'project', content: 'Build a todo list application with React.', is_completed: false, order: 2 },
          { id: 'fs-3', title: 'Building the Backend', description: 'Create a Node.js API.', type: 'project', content: 'Build a REST API for your todo list.', is_completed: false, order: 3 },
          { id: 'fs-4', title: 'Connecting Frontend to Backend', description: 'Connect your React app to your API.', type: 'project', content: 'Make API calls from your React app.', is_completed: false, order: 4 },
        ],
      },
    };
    const path = paths[req.params.pathId];
    if (!path) return res.status(404).json({ error: 'Path not found' });
    res.json(path);
  });

  app.get('/api/learn/progress', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      // TODO: fetch from storage
      res.json({});
    } catch (e: any) {
      res.json({});
    }
  });

  app.post('/api/learn/progress', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      // TODO: save to storage
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/learn/review', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      // TODO: AI review with credits
      res.json({
        review: "✅ Your code looks good! Consider adding comments for clarity. Try using more descriptive variable names."
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/learn/hint', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      res.json({
        hint: "💡 Start by creating a variable to store your data. Then use a loop to iterate over it."
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/learn/generate', supabaseAuth, async (req: any, res: Response) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const user = await storage.getUser(userId);
      if (user?.subscriptionTier !== 'premium' && user?.subscriptionTier !== 'pro' && user?.email !== REAL_ADMIN_EMAIL) {
        return res.status(403).json({ error: 'Pro feature' });
      }
      const { prompt } = req.body;
      // TODO: AI generation with credits
      res.json({
        code: `// Generated code for: ${prompt}\nconsole.log('Hello from AI!');`
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ─── REGISTER ENGINEERING, COMPLAINTS & CLASSROOM ROUTES ───────────────────
  registerEngineeringRoutes(app);
  registerComplaintsRoutes(app);
  registerClassroomRoutes(app);
  registerVoiceAgentRoutes(app);

  // ─── RETURN HTTP SERVER ────────────────────────────────────────────────────

  return httpServer;
}

