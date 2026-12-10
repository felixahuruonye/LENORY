/**
 * In-memory LENORY Classroom Bridge pairing + live status.
 * Pairing codes expire after 15 minutes.
 */
import crypto from "crypto";

export type BridgeMode = "desktop-cli" | "vscode" | "unknown";

export interface BridgeStatus {
  sessionId: string;
  connected: boolean;
  ideName: string | null;
  mode: BridgeMode | string | null;
  activeFile: string | null;
  syncedCount: number;
  pairedByUserId: string | null;
  connectedAt: string | null;
  updatedAt: string | null;
}

interface PairingRecord {
  code: string;
  sessionId: string;
  userId: string;
  token: string;
  expiresAt: number;
  createdAt: number;
}

const CODE_TTL_MS = 15 * 60 * 1000;
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // bridge session token ~8h

const pairingsByCode = new Map<string, PairingRecord>();
const bridgeBySession = new Map<string, BridgeStatus>();
const bridgeTokens = new Map<string, { sessionId: string; userId: string; expiresAt: number }>();

function cleanupExpired() {
  const now = Date.now();
  for (const [code, rec] of pairingsByCode) {
    if (rec.expiresAt <= now) pairingsByCode.delete(code);
  }
  for (const [tok, rec] of bridgeTokens) {
    if (rec.expiresAt <= now) bridgeTokens.delete(tok);
  }
}

function generateCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) code += alphabet[bytes[i] % alphabet.length];
  return code;
}

function generateBridgeToken(): string {
  return `bridge_${crypto.randomBytes(24).toString("base64url")}`;
}

export function getBridgeStatus(sessionId: string): BridgeStatus {
  cleanupExpired();
  const existing = bridgeBySession.get(sessionId);
  if (existing) return existing;
  return {
    sessionId,
    connected: false,
    ideName: null,
    mode: null,
    activeFile: null,
    syncedCount: 0,
    pairedByUserId: null,
    connectedAt: null,
    updatedAt: null,
  };
}

export function createPairingCode(sessionId: string, userId: string): { code: string; expiresAt: string } {
  cleanupExpired();
  // Invalidate prior codes for this session
  for (const [code, rec] of pairingsByCode) {
    if (rec.sessionId === sessionId) pairingsByCode.delete(code);
  }

  let code = generateCode();
  for (let i = 0; i < 5 && pairingsByCode.has(code); i++) code = generateCode();

  const expiresAt = Date.now() + CODE_TTL_MS;
  const token = generateBridgeToken();
  pairingsByCode.set(code, {
    code,
    sessionId,
    userId,
    token,
    expiresAt,
    createdAt: Date.now(),
  });
  bridgeTokens.set(token, { sessionId, userId, expiresAt: Date.now() + TOKEN_TTL_MS });

  return { code, expiresAt: new Date(expiresAt).toISOString() };
}

export function exchangePairingCode(
  sessionId: string,
  code: string
): { token: string; mode: "desktop-cli" } {
  cleanupExpired();
  const normalized = String(code || "").trim().toUpperCase();
  const rec = pairingsByCode.get(normalized);
  if (!rec) {
    const err: any = new Error("Invalid or expired pairing code");
    err.status = 400;
    throw err;
  }
  if (rec.sessionId !== sessionId) {
    const err: any = new Error("Pairing code does not match this session");
    err.status = 400;
    throw err;
  }
  if (rec.expiresAt <= Date.now()) {
    pairingsByCode.delete(normalized);
    const err: any = new Error("Pairing code has expired");
    err.status = 400;
    throw err;
  }

  // One-time use of the short code
  pairingsByCode.delete(normalized);

  const nowIso = new Date().toISOString();
  bridgeBySession.set(sessionId, {
    sessionId,
    connected: true,
    ideName: "LENORY Bridge",
    mode: "desktop-cli",
    activeFile: null,
    syncedCount: 0,
    pairedByUserId: rec.userId,
    connectedAt: nowIso,
    updatedAt: nowIso,
  });

  // Refresh token TTL
  bridgeTokens.set(rec.token, {
    sessionId,
    userId: rec.userId,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  });

  return { token: rec.token, mode: "desktop-cli" };
}

export function verifyBridgeToken(
  token: string | undefined,
  sessionId: string
): { userId: string; sessionId: string } | null {
  if (!token) return null;
  cleanupExpired();
  const rec = bridgeTokens.get(token);
  if (!rec) return null;
  if (rec.expiresAt <= Date.now()) {
    bridgeTokens.delete(token);
    return null;
  }
  if (rec.sessionId !== sessionId) return null;
  return { userId: rec.userId, sessionId: rec.sessionId };
}

export function updateBridgeStatus(
  sessionId: string,
  patch: {
    connected?: boolean;
    ideName?: string | null;
    mode?: string | null;
    activeFile?: string | null;
    syncedCount?: number;
  },
  pairedByUserId?: string | null
): BridgeStatus {
  const current = getBridgeStatus(sessionId);
  const next: BridgeStatus = {
    ...current,
    connected: patch.connected ?? current.connected,
    ideName: patch.ideName !== undefined ? patch.ideName : current.ideName,
    mode: patch.mode !== undefined ? patch.mode : current.mode,
    activeFile: patch.activeFile !== undefined ? patch.activeFile : current.activeFile,
    syncedCount:
      typeof patch.syncedCount === "number" && Number.isFinite(patch.syncedCount)
        ? Math.max(0, Math.floor(patch.syncedCount))
        : current.syncedCount,
    pairedByUserId: pairedByUserId ?? current.pairedByUserId,
    connectedAt:
      patch.connected === true && !current.connected
        ? new Date().toISOString()
        : current.connectedAt,
    updatedAt: new Date().toISOString(),
  };
  if (patch.connected === false) {
    next.connected = false;
    next.ideName = null;
    next.mode = null;
    next.activeFile = null;
  }
  bridgeBySession.set(sessionId, next);
  return next;
}

export function disconnectBridge(sessionId: string): BridgeStatus {
  return updateBridgeStatus(sessionId, {
    connected: false,
    ideName: null,
    mode: null,
    activeFile: null,
    syncedCount: 0,
  });
}
