import type { RequestHandler, Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { inspectAndRedactAiPayload, isAiRequestPath } from "./security/sensitiveGateway";

// Fail closed: device tokens must use a real secret. Never ship a hardcoded fallback.
const DEVICE_SECRET = process.env.SESSION_SECRET || '';
const DEVICE_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

export function createDeviceToken(payload: { userId: string; lenoryId?: string; email: string }): string {
  if (!DEVICE_SECRET || DEVICE_SECRET.length < 16) {
    throw new Error('SESSION_SECRET is required for device tokens (min 16 chars)');
  }
  const data = JSON.stringify({ ...payload, iat: Date.now(), exp: Date.now() + DEVICE_TOKEN_TTL_MS });
  const encoded = Buffer.from(data).toString('base64url');
  const sig = crypto.createHmac('sha256', DEVICE_SECRET).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

const WS_TICKET_TTL_MS = 60_000;
const usedWsTicketNonces = new Map<string, number>();

/** One-minute, single-use server-signed ticket for browser WebSocket handshakes. */
export function createWebSocketTicket(userId: string): string {
  if (!DEVICE_SECRET || DEVICE_SECRET.length < 16) throw new Error("SESSION_SECRET is required for WebSocket tickets");
  const now = Date.now();
  const payload = { userId, iat: now, exp: now + WS_TICKET_TTL_MS, nonce: crypto.randomUUID() };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", DEVICE_SECRET).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}

export function verifyWebSocketTicket(ticket: string): { userId: string } | null {
  try {
    if (!DEVICE_SECRET || DEVICE_SECRET.length < 16 || typeof ticket !== "string") return null;
    const [encoded, signature] = ticket.split(".");
    if (!encoded || !signature) return null;
    const expected = crypto.createHmac("sha256", DEVICE_SECRET).update(encoded).digest("hex");
    const a = Buffer.from(signature), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString());
    const now = Date.now();
    if (!payload?.userId || !payload?.nonce || !Number.isFinite(payload.iat) || !Number.isFinite(payload.exp)) return null;
    if (payload.iat > now + 5_000 || payload.exp <= now || payload.exp <= payload.iat) return null;
    if (payload.exp - payload.iat > WS_TICKET_TTL_MS || now - payload.iat > WS_TICKET_TTL_MS) return null;
    for (const [nonce, expiresAt] of usedWsTicketNonces) if (expiresAt <= now) usedWsTicketNonces.delete(nonce);
    if (usedWsTicketNonces.has(String(payload.nonce))) return null;
    usedWsTicketNonces.set(String(payload.nonce), Number(payload.exp));
    return { userId: String(payload.userId) };
  } catch {
    return null;
  }
}

export function verifyDeviceToken(token: string): { userId: string; lenoryId: string; email: string } | null {
  try {
    if (!DEVICE_SECRET || DEVICE_SECRET.length < 16) return null;
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', DEVICE_SECRET).update(encoded).digest('hex');
    // Constant-time compare
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    if (!payload?.userId || !payload?.email) return null;
    // Require both timestamps. Tokens without exp are not safe to accept.
    if (!Number.isFinite(payload.iat) || !Number.isFinite(payload.exp)) return null;
    const now = Date.now();
    if (payload.iat > now + 60_000) return null;
    if (payload.exp <= now || payload.exp <= payload.iat) return null;
    if (payload.exp - payload.iat > DEVICE_TOKEN_TTL_MS) return null;
    if (now - payload.iat > DEVICE_TOKEN_TTL_MS) return null;
    return { userId: payload.userId, lenoryId: payload.lenoryId || '', email: payload.email };
  } catch {
    return null;
  }
}

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

console.log('Supabase Auth Config:', {
  hasUrl: !!supabaseUrl,
  urlPrefix: supabaseUrl?.substring(0, 30),
  hasServiceKey: !!supabaseServiceKey,
});

if (!supabaseUrl) {
  console.error('CRITICAL: SUPABASE_URL not set - authentication will not work');
}

// Admin client for auth.getUser and auth.admin operations
const supabaseAdmin = supabaseUrl && supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userEmail?: string;
  emailVerified?: boolean;
  aiPrivacyNotice?: { action: "redact"; redactions: string[] };
}

function applyAiPrivacyGateway(req: Request, res: Response): boolean {
  if (!isAiRequestPath(req.path)) return true;
  const inspection = inspectAndRedactAiPayload((req as any).body);
  if (inspection.action === "block") {
    res.status(422).json({ error: "SENSITIVE_INPUT_BLOCKED", message: inspection.blockedReason });
    return false;
  }
  (req as any).body = inspection.value;
  if (inspection.action === "redact") {
    (req as any).aiPrivacyNotice = { action: "redact", redactions: inspection.redactions };
  }
  return true;
}

// ─── Cryptographic JWT verification via Supabase Auth ────────────────────────
// Fail closed: never trust unverified JWT claims.
async function verifyToken(
  token: string
): Promise<{ userId: string; email: string; emailVerified: boolean; userMetadata?: Record<string, any> } | null> {
  if (!token || !supabaseAdmin) {
    return null;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user?.id) {
      return null;
    }
    return {
      userId: data.user.id,
      email: data.user.email || '',
      emailVerified: Boolean(data.user.email_confirmed_at || data.user.confirmed_at),
      userMetadata: data.user.user_metadata || undefined,
    };
  } catch {
    return null;
  }
}

// Sync user into local storage (best-effort)
async function ensureUserExists(
  userId: string,
  email: string,
  userMetadata?: Record<string, any>
): Promise<void> {
  try {
    const { storage } = await import('./storage');

    let firstName: string | null = null;
    let lastName: string | null = null;
    let profileImageUrl: string | null = null;

    let meta = userMetadata;
    if (!meta && supabaseAdmin) {
      try {
        const { data: userData } = await supabaseAdmin.auth.admin.getUserById(userId);
        if (userData?.user) {
          meta = userData.user.user_metadata || {};
        }
      } catch {
        // Network unavailable — use what we have from the verified user object
      }
    }

    if (meta) {
      firstName = meta.full_name?.split(' ')[0] || meta.name?.split(' ')[0] || meta.firstName || null;
      lastName = meta.full_name?.split(' ').slice(1).join(' ') || meta.name?.split(' ').slice(1).join(' ') || meta.lastName || null;
      profileImageUrl = meta.avatar_url || meta.picture || null;
    }

    await storage.upsertUser({
      id: userId,
      email,
      firstName,
      lastName,
      profileImageUrl,
      role: 'student',
      subscriptionTier: 'free',
    } as any);
  } catch (err: any) {
    // Non-fatal
    console.log('User sync note:', err.message?.split('\n')[0]);
  }
}

export const supabaseAuth: RequestHandler = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    // The /api/admin router authenticates once at its mount point. Do not repeat
    // the expensive Supabase verification/user sync on each admin handler.
    if (req.userId) {
      if (req.emailVerified === false) return res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email to continue.' });
      return applyAiPrivacyGateway(req, res) ? next() : undefined;
    }

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized - No token provided' });
    }

    const token = authHeader.slice(7).trim();
    const user = await verifyToken(token);

    if (!user) {
      return res.status(401).json({ message: 'Unauthorized - Invalid or expired token' });
    }
    if (!user.emailVerified) {
      return res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email to continue.' });
    }

    // Sync user to storage (await to avoid race condition on first request)
    await ensureUserExists(user.userId, user.email, user.userMetadata);

    req.userId = user.userId;
    req.userEmail = user.email;
    req.emailVerified = true;
    if (!applyAiPrivacyGateway(req, res)) return;

    // Every AI call made while handling this request follows the student's mode (Free/Paid).
    try {
      const { getLaneProfile } = await import("./assistant/lanes");
      const { laneContext } = await import("./laneContext");
      const prof = await getLaneProfile(user.userId);
      (req as any).laneProfile = prof;
      return laneContext.run({ lane: prof.lane, userId: user.userId }, () => next());
    } catch { /* never block a request because the lane lookup failed */ }
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(401).json({ message: 'Unauthorized' });
  }
};

export const optionalSupabaseAuth: RequestHandler = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next();
    }

    const token = authHeader.slice(7).trim();
    const user = await verifyToken(token);

    if (user && !user.emailVerified) {
      return res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email to continue.' });
    }
    if (user) {
      ensureUserExists(user.userId, user.email, user.userMetadata).catch(() => {});
      req.userId = user.userId;
      req.userEmail = user.email;
      req.emailVerified = true;
    }

    next();
  } catch {
    next();
  }
};

// Export admin client for use in routes
export { supabaseAdmin as supabase };


/** Central admin gate — never trust body.userId as identity. */
export const requireAdmin: RequestHandler = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.userId) return res.status(401).json({ message: 'Unauthorized' });
    const { storage } = await import('./storage');
    const { ADMIN_EMAIL } = await import('./adminTools');
    const user = await storage.getUser(req.userId);
    if (!user?.email || user.email.trim().toLowerCase() !== String(ADMIN_EMAIL || '').trim().toLowerCase()) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  } catch {
    return res.status(403).json({ message: 'Forbidden' });
  }
};
