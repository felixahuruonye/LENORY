import type { RequestHandler, Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

export function generateLenoryId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = 'LRN-';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

const DEVICE_SECRET = process.env.SESSION_SECRET || 'lernory-device-secret';

export function createDeviceToken(payload: { userId: string; lenoryId: string; email: string }): string {
  const data = JSON.stringify({ ...payload, iat: Date.now() });
  const encoded = Buffer.from(data).toString('base64url');
  const sig = crypto.createHmac('sha256', DEVICE_SECRET).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

export function verifyDeviceToken(token: string): { userId: string; lenoryId: string; email: string } | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', DEVICE_SECRET).update(encoded).digest('hex');
    if (sig !== expectedSig) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    return payload;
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
}

// ─── Cryptographic JWT verification via Supabase Auth ────────────────────────
// Fail closed: never trust unverified JWT claims.
async function verifyToken(
  token: string
): Promise<{ userId: string; email: string; userMetadata?: Record<string, any> } | null> {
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
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized - No token provided' });
    }

    const token = authHeader.slice(7).trim();
    const user = await verifyToken(token);

    if (!user) {
      return res.status(401).json({ message: 'Unauthorized - Invalid or expired token' });
    }

    // Sync user to storage (await to avoid race condition on first request)
    await ensureUserExists(user.userId, user.email, user.userMetadata);

    req.userId = user.userId;
    req.userEmail = user.email;

    // Every AI call made while handling this request follows the student's mode (Ultra/Fast/Vision).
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

    if (user) {
      ensureUserExists(user.userId, user.email, user.userMetadata).catch(() => {});
      req.userId = user.userId;
      req.userEmail = user.email;
    }

    next();
  } catch {
    next();
  }
};

// Export admin client for use in routes
export { supabaseAdmin as supabase };
