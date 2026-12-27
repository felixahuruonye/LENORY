import type { Express, Response } from "express";
import { nanoid } from "nanoid";
import { supabaseAuth, optionalSupabaseAuth, type AuthenticatedRequest } from "../supabaseAuth";
import { supabaseAdmin } from "../supabase";
import { ADMIN_EMAIL as REAL_ADMIN_EMAIL } from "../adminTools";
import { getOrCreateCredits, deductCredits } from "../creditsStore";
import { storage } from "../storage";
import { runToolAgent } from "../assistant/agentLoop";
import { sanitizeCapabilities } from "../assistant/capabilities";
import { getLaneProfile } from "../assistant/lanes";
import { getLaneStatuses } from "../aiRouter";
import { laneUnavailableMessage } from "../laneContext";
import { getSessionWithMembership, requireClassroomMember, requireClassroomLecturer } from "./authz";
import { createClassroomSessionMediaToken, liveKitConfigured } from "./livekit";
import {
  createPairingCode,
  exchangePairingCode,
  getBridgeStatus,
  updateBridgeStatus,
  disconnectBridge,
  verifyBridgeToken,
} from "./bridge";
import { executeClassroomCode } from "./codeExecute";
import {
  acceptInvitation,
  archiveClassroom,
  createClassroom,
  createClassroomInvitation,
  createClassroomSession,
  createSessionChatMessage,
  declineInvitation,
  getClassroomDetails,
  getMembershipSummary,
  getSessionDetails,
  joinSessionAttendance,
  leaveSessionAttendance,
  listClassroomFiles,
  listClassroomInvitations,
  listClassroomMembers,
  listClassroomSessions,
  listSessionAttendance,
  listSessionChatMessages,
  listSessionCodeFiles,
  listUserActivities,
  listUserClassrooms,
  listUserInvitations,
  listUserSessions,
  removeClassroomMember,
  syncSessionCurrentFile,
  transitionSessionStatus,
  updateClassroom,
  upsertSessionCodeFile,
  listPublicClassrooms,
  previewClassroom,
  joinClassroom,
} from "./service";

function handleClassroomError(res: Response, err: any, fallbackMessage: string) {
  const status = typeof err?.status === "number" ? err.status : 500;
  if (status >= 500) {
    console.error(`[classroom] ${fallbackMessage}:`, err?.message || err);
  }
  return res.status(status).json({
    error: err?.message || fallbackMessage,
    message: err?.message || fallbackMessage,
  });
}


/** Allow desktop Bridge CLI token as alternative to user JWT for session write routes. */
async function resolveSessionActor(
  req: AuthenticatedRequest,
  sessionId: string
): Promise<{ userId: string; viaBridge: boolean }> {
  if (req.userId) return { userId: req.userId, viaBridge: false };
  const header = String(req.headers.authorization || "");
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const bridgeHeader = String(req.headers["x-bridge-token"] || "").trim();
  const token = bridgeHeader || bearer;
  const verified = verifyBridgeToken(token, sessionId);
  if (verified) {
    if (!supabaseAdmin) {
      const unavailable: any = new Error("Authentication service unavailable");
      unavailable.status = 503;
      throw unavailable;
    }
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(verified.userId);
    if (error || !data?.user?.email_confirmed_at) {
      const unverified: any = new Error("Email verification required");
      unverified.status = 403;
      throw unverified;
    }
    return { userId: verified.userId, viaBridge: true };
  }
  const err: any = new Error("Unauthorized");
  err.status = 401;
  throw err;
}

export function registerClassroomRoutes(app: Express): void {
  // ─── Collection & User-Scoped Endpoints (registered BEFORE /:id) ─────────────

  app.get("/api/classroom", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const classrooms = await listUserClassrooms(req.userId!);
      res.json(classrooms);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list classrooms");
    }
  });

  app.post("/api/classroom", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { name, subject, courseCode, description, institution, imageUrl, visibility } = req.body || {};
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ error: "Classroom name is required" });
      }
      if (typeof subject !== "string" || !subject.trim()) {
        return res.status(400).json({ error: "Subject is required" });
      }
      const created = await createClassroom(req.userId!, req.userEmail, {
        name,
        subject,
        courseCode,
        description,
        institution,
        imageUrl,
        visibility,
      });
      res.status(201).json(created);
    } catch (err) {
      handleClassroomError(res, err, "Failed to create classroom");
    }
  });


  // ─── Public discovery, preview (BEFORE /:id) ────────────────────────────────
  app.post("/api/classroom/code/execute", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      // Optional: if sessionId provided, require membership
      const sessionId = req.body?.sessionId;
      if (sessionId && typeof sessionId === "string") {
        await getSessionWithMembership(sessionId, req.userId!);
      }
      const result = await executeClassroomCode({
        mode: req.body?.mode,
        command: req.body?.command,
        language: req.body?.language,
        code: req.body?.code,
        fileName: req.body?.fileName,
        files: req.body?.files,
        stdin: req.body?.stdin,
      });
      res.json(result);
    } catch (err) {
      handleClassroomError(res, err, "Failed to execute code");
    }
  });

  app.get("/api/classroom/public", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const rows = await listPublicClassrooms(req.userId!);
      res.json(rows);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list public classrooms");
    }
  });

  app.get("/api/classroom/preview/:id", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const preview = await previewClassroom(req.params.id, req.userId!);
      res.json(preview);
    } catch (err) {
      handleClassroomError(res, err, "Failed to preview classroom");
    }
  });

  app.post("/api/classroom/:id/join", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const viaLink = !!(req.body && req.body.viaLink === true);
      const joined = await joinClassroom(req.params.id, req.userId!, req.userEmail, { viaLink });
      res.status(200).json(joined);
    } catch (err) {
      handleClassroomError(res, err, "Failed to join classroom");
    }
  });

  // ─── Classroom AI Assistant Endpoint (Task 5) ───────────────────────────────

  app.post("/api/classroom/ai", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { question, code, fileName, sessionId, classroomId } = req.body || {};

      if (typeof question !== "string" || !question.trim()) {
        return res.status(400).json({ error: "Question is required" });
      }

      if (classroomId) {
        await requireClassroomMember(String(classroomId), userId);
      }
      if (sessionId) {
        await getSessionWithMembership(String(sessionId), userId);
      }

      const user = await storage.getUser(userId);
      const isAdminUser = user?.email === REAL_ADMIN_EMAIL;
      const tier = (user as any)?.subscriptionTier || "free";
      const cost = 2;

      if (!isAdminUser) {
        const credits = await getOrCreateCredits(userId, tier);
        if (credits.balance < cost) {
          return res.status(402).json({
            error: "Insufficient credits",
            message: "You need more credits to use LENORY Classroom AI.",
          });
        }
      }

      const lp = (req as any).laneProfile || (await getLaneProfile(userId));
      const laneId: "ultra" | "fast" | "vision" = lp?.lane || "fast";
      const laneInfo = getLaneStatuses().find((l) => l.lane === laneId);
      if (laneInfo && !laneInfo.available) {
        return res.status(429).json({
          success: false,
          code: "LANE_UNAVAILABLE",
          lane: laneId,
          label: laneInfo.label,
          resetsAt: laneInfo.resetsAt,
          resetsInSeconds: laneInfo.resetsInSeconds,
          message: laneUnavailableMessage(laneId),
        });
      }

      if (!isAdminUser) {
        await deductCredits(userId, cost);
      }

      const contextParts: string[] = [];
      if (typeof fileName === "string" && fileName.trim()) {
        contextParts.push(`Active file: ${fileName.trim()}`);
      }
      if (typeof code === "string" && code.trim()) {
        contextParts.push(`Code context:\n\`\`\`\n${code.slice(0, 20000)}\n\`\`\``);
      }
      contextParts.push(`Question:\n${question.trim()}`);

      const result = await runToolAgent({
        userId,
        systemMessage:
          "You are LENORY Classroom AI, an expert practical coding & academic teaching assistant. Explain concepts clearly, debug step-by-step using the provided file/code context when present, and guide the student or lecturer concisely and accurately.",
        history: [{ role: "user", content: contextParts.join("\n\n") }],
        tier: "fast",
        lane: laneId,
        strictLane: true,
        capabilities: sanitizeCapabilities({}),
        sessionId: sessionId ? String(sessionId) : null,
      });

      res.json({
        id: nanoid(),
        role: "assistant",
        content: result.answer,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      handleClassroomError(res, err, "Classroom AI request failed");
    }
  });

  // ─── Invitations (User-Scoped) ──────────────────────────────────────────────

  app.get("/api/classroom/invitations", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const invitations = await listUserInvitations(req.userId!, req.userEmail);
      res.json(invitations);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list invitations");
    }
  });

  app.post("/api/classroom/invitations/:id/accept", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = await acceptInvitation(req.params.id, req.userId!, req.userEmail);
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to accept invitation");
    }
  });

  app.post("/api/classroom/invitations/:id/decline", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = await declineInvitation(req.params.id, req.userId!, req.userEmail);
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to decline invitation");
    }
  });

  // ─── Sessions & Activities (User-Scoped) ────────────────────────────────────

  app.get("/api/classroom/sessions", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sessions = await listUserSessions(req.userId!);
      res.json(sessions);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list sessions");
    }
  });

  app.get("/api/classroom/activities", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const activities = await listUserActivities(req.userId!);
      res.json(activities);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list classroom activities");
    }
  });

  // ─── Session-Scoped Endpoints ───────────────────────────────────────────────

  app.get("/api/classroom/sessions/:sessionId", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const session = await getSessionDetails(req.params.sessionId, req.userId!);
      res.json(session);
    } catch (err) {
      handleClassroomError(res, err, "Failed to load session");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/start", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = await transitionSessionStatus(req.params.sessionId, req.userId!, req.userEmail, "start");
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to start session");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/pause", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = await transitionSessionStatus(req.params.sessionId, req.userId!, req.userEmail, "pause");
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to pause session");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/end", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = await transitionSessionStatus(req.params.sessionId, req.userId!, req.userEmail, "end");
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to end session");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/join", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const record = await joinSessionAttendance(req.params.sessionId, req.userId!, req.userEmail);
      res.json(record);
    } catch (err) {
      handleClassroomError(res, err, "Failed to join session");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/leave", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const attendance = await leaveSessionAttendance(req.params.sessionId, req.userId!, req.userEmail);
      res.json(attendance);
    } catch (err) {
      handleClassroomError(res, err, "Failed to leave session");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/media-token", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!liveKitConfigured()) {
        return res.status(503).json({ message: "LiveKit credentials are not configured on the backend." });
      }
      const sessionId = req.params.sessionId;
      const { membership } = await getSessionWithMembership(sessionId, req.userId!);
      // getSessionWithMembership already requires active membership; double-check not removed via role presence
      if (!membership || !membership.role) {
        return res.status(403).json({ error: "You are not an active member of this classroom" });
      }
      const canPublish = membership.role === "owner" || membership.role === "co-lecturer";
      // Prefer storage profile for display name
      let displayName = req.userEmail || req.userId!;
      try {
        const user = await storage.getUser(req.userId!);
        const first = (user as any)?.firstName || "";
        const last = (user as any)?.lastName || "";
        const combined = `${first} ${last}`.trim();
        if (combined) displayName = combined;
        else if ((user as any)?.email) displayName = (user as any).email;
      } catch { /* ignore */ }

      const result = await createClassroomSessionMediaToken({
        sessionId,
        identity: req.userId!,
        displayName,
        canPublish,
      });
      res.json(result);
    } catch (err) {
      handleClassroomError(res, err, "Failed to create media token");
    }
  });


  app.get("/api/classroom/sessions/:sessionId/attendance", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const records = await listSessionAttendance(req.params.sessionId, req.userId!);
      res.json(records);
    } catch (err) {
      handleClassroomError(res, err, "Failed to fetch attendance");
    }
  });

  app.get("/api/classroom/sessions/:sessionId/code", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const payload = await listSessionCodeFiles(req.params.sessionId, req.userId!);
      res.json(payload);
    } catch (err) {
      handleClassroomError(res, err, "Failed to fetch session code files");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/code", optionalSupabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = await resolveSessionActor(req, req.params.sessionId);
      const userId = actor.userId;
      const { path, name, language, content, isPublished } = req.body || {};
      if (typeof path !== "string" || !path.trim()) {
        return res.status(400).json({ error: "File path is required" });
      }
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ error: "File name is required" });
      }
      if (typeof content !== "string") {
        return res.status(400).json({ error: "File content must be a string" });
      }
      const saved = await upsertSessionCodeFile(req.params.sessionId, userId, req.userEmail, {
        path,
        name,
        language,
        content,
        isPublished,
      });
      res.json(saved);
    } catch (err) {
      handleClassroomError(res, err, "Failed to save session code file");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/sync", optionalSupabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = await resolveSessionActor(req, req.params.sessionId);
      const userId = actor.userId;
      const currentFile = req.body?.currentFile ?? req.body?.path ?? null;
      if (currentFile !== null && typeof currentFile !== "string") {
        return res.status(400).json({ error: "currentFile must be a string or null" });
      }
      const updated = await syncSessionCurrentFile(req.params.sessionId, userId, currentFile);
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to sync active file");
    }
  });

  app.get("/api/classroom/sessions/:sessionId/chat", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const messages = await listSessionChatMessages(req.params.sessionId, req.userId!);
      res.json(messages);
    } catch (err) {
      handleClassroomError(res, err, "Failed to fetch session chat");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/chat", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { content, isAnnouncement } = req.body || {};
      if (typeof content !== "string" || !content.trim()) {
        return res.status(400).json({ error: "Message content is required" });
      }
      if (content.length > 4000) {
        return res.status(400).json({ error: "Message exceeds 4000 character limit" });
      }
      const message = await createSessionChatMessage(req.params.sessionId, req.userId!, req.userEmail, {
        content,
        isAnnouncement,
      });
      res.status(201).json(message);
    } catch (err) {
      handleClassroomError(res, err, "Failed to send chat message");
    }
  });

  app.get("/api/classroom/sessions/:sessionId/bridge", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await getSessionWithMembership(req.params.sessionId, req.userId!);
      res.json(getBridgeStatus(req.params.sessionId));
    } catch (err) {
      handleClassroomError(res, err, "Failed to check bridge status");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/bridge", optionalSupabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = await resolveSessionActor(req, req.params.sessionId);
      // Validate membership for user JWT; bridge token already scoped to session
      if (!actor.viaBridge) {
        await getSessionWithMembership(req.params.sessionId, actor.userId);
      }
      const body = req.body || {};
      const status = updateBridgeStatus(
        req.params.sessionId,
        {
          connected: body.connected,
          ideName: body.ideName,
          mode: body.mode,
          activeFile: body.activeFile,
          syncedCount: body.syncedCount,
        },
        actor.userId
      );
      res.json(status);
    } catch (err) {
      handleClassroomError(res, err, "Failed to update bridge status");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/bridge/pair", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { session, membership } = await getSessionWithMembership(req.params.sessionId, req.userId!);
      if (membership.role !== "owner" && membership.role !== "co-lecturer") {
        return res.status(403).json({ error: "Only lecturers can create a Bridge pairing code" });
      }
      // Ensure still lecturer of this classroom
      await requireClassroomLecturer(session.classroom_id, req.userId!);
      const paired = createPairingCode(req.params.sessionId, req.userId!);
      res.status(201).json(paired);
    } catch (err) {
      handleClassroomError(res, err, "Failed to create bridge pairing code");
    }
  });

  // Exchange pairing code — no user Bearer required; code is the credential
  app.post("/api/classroom/sessions/:sessionId/bridge/exchange", async (req: any, res: Response) => {
    try {
      const code = req.body?.code;
      if (!code || typeof code !== "string") {
        return res.status(400).json({ error: "code is required" });
      }
      const result = exchangePairingCode(req.params.sessionId, code);
      res.json(result);
    } catch (err) {
      handleClassroomError(res, err, "Failed to exchange bridge pairing code");
    }
  });

  app.post("/api/classroom/sessions/:sessionId/bridge/disconnect", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { membership } = await getSessionWithMembership(req.params.sessionId, req.userId!);
      if (membership.role !== "owner" && membership.role !== "co-lecturer") {
        return res.status(403).json({ error: "Only lecturers can disconnect Bridge" });
      }
      res.json(disconnectBridge(req.params.sessionId));
    } catch (err) {
      handleClassroomError(res, err, "Failed to disconnect bridge");
    }
  });

  // ─── Classroom-Scoped Endpoints (/:id) ──────────────────────────────────────

  app.get("/api/classroom/:id", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const classroom = await getClassroomDetails(req.params.id, req.userId!);
      res.json(classroom);
    } catch (err) {
      handleClassroomError(res, err, "Failed to load classroom");
    }
  });

  app.patch("/api/classroom/:id", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = await updateClassroom(req.params.id, req.userId!, req.body || {});
      res.json(updated);
    } catch (err) {
      handleClassroomError(res, err, "Failed to update classroom");
    }
  });

  app.delete("/api/classroom/:id", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await archiveClassroom(req.params.id, req.userId!);
      res.json({ success: true });
    } catch (err) {
      handleClassroomError(res, err, "Failed to archive classroom");
    }
  });

  app.get("/api/classroom/:id/membership", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const summary = await getMembershipSummary(req.params.id, req.userId!);
      res.json(summary);
    } catch (err) {
      handleClassroomError(res, err, "Failed to get classroom membership");
    }
  });

  app.get("/api/classroom/:id/members", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const members = await listClassroomMembers(req.params.id, req.userId!);
      res.json(members);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list classroom members");
    }
  });

  app.delete("/api/classroom/:id/members/:memberId", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await removeClassroomMember(req.params.id, req.userId!, req.params.memberId);
      res.json({ success: true });
    } catch (err) {
      handleClassroomError(res, err, "Failed to remove classroom member");
    }
  });

  app.get("/api/classroom/:id/invitations", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const invitations = await listClassroomInvitations(req.params.id, req.userId!);
      res.json(invitations);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list classroom invitations");
    }
  });

  app.post("/api/classroom/:id/invitations", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const email = req.body?.email ?? req.body?.invitedEmail;
      const lenoryId = req.body?.lenoryId ?? req.body?.invitedLenoryId;
      const created = await createClassroomInvitation(req.params.id, req.userId!, req.userEmail, {
        email: typeof email === "string" ? email : undefined,
        lenoryId: typeof lenoryId === "string" ? lenoryId : undefined,
      });
      res.status(201).json(created);
    } catch (err) {
      handleClassroomError(res, err, "Failed to invite member");
    }
  });

  app.get("/api/classroom/:id/sessions", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sessions = await listClassroomSessions(req.params.id, req.userId!);
      res.json(sessions);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list classroom sessions");
    }
  });

  app.post("/api/classroom/:id/sessions", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { title, subject, scheduledAt, recordingEnabled } = req.body || {};
      if (typeof title !== "string" || !title.trim()) {
        return res.status(400).json({ error: "Session title is required" });
      }
      const created = await createClassroomSession(req.params.id, req.userId!, req.userEmail, {
        title,
        subject,
        scheduledAt,
        recordingEnabled,
      });
      res.status(201).json(created);
    } catch (err) {
      handleClassroomError(res, err, "Failed to create session");
    }
  });

  app.get("/api/classroom/:id/files", supabaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const files = await listClassroomFiles(req.params.id, req.userId!);
      res.json(files);
    } catch (err) {
      handleClassroomError(res, err, "Failed to list classroom files");
    }
  });
}
