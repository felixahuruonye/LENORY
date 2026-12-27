import { useState, useEffect, useCallback } from 'react';
import { useQueryClient } from "@tanstack/react-query";
import { supabase, signInWithGoogle as supabaseGoogleSignIn, signOut as supabaseSignOut, signInWithEmail, signUpWithEmail, resetPassword } from '@/lib/supabase';
import type { User } from "@shared/schema";

// Build a User object directly from Supabase Auth session data (no DB call needed)
const ADMIN_EMAIL = "felixahuruonye@gmail.com";
function userFromAuth(authUser: any): User {
  const meta = authUser.user_metadata || {};
  const fullName = meta.full_name || meta.name || '';
  const nameParts = fullName.split(' ');
  const now = new Date();
  const email = authUser.email || '';
  return {
    id: authUser.id,
    email,
    firstName: nameParts[0] || meta.firstName || '',
    lastName: nameParts.slice(1).join(' ') || meta.lastName || '',
    profileImageUrl: meta.avatar_url || meta.picture || '',
    role: 'student',
    schoolId: null,
    // Admin account always sees the Premium experience for testing all tiered features
    subscriptionTier: email === ADMIN_EMAIL ? 'premium' : (meta.subscription_tier || 'free'),
    subscriptionExpiresAt: null,
    paystackCustomerId: null,
    lenoryId: meta.lenory_id || null,
    createdAt: now,
    updatedAt: now,
  };
}

// Fetch the real user record from our database — this is the ONLY source of
// truth for subscriptionTier. Retries once on failure instead of silently
// giving up, since a single failed fetch previously meant the user was stuck
// seeing stale/wrong tier data (from Supabase Auth metadata) for the entire
// session with no way to recover except a hard refresh.
async function fetchServerProfile(userId: string, accessToken: string, attempt = 1): Promise<Partial<User> | null> {
  try {
    const resp = await fetch('/api/auth/user', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.id) return data as Partial<User>;
    }
  } catch {}
  if (attempt < 2) {
    await new Promise((r) => setTimeout(r, 800));
    return fetchServerProfile(userId, accessToken, attempt + 1);
  }
  return null;
}

export function useAuth() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    // Restore the last same-device identity immediately. navigator.onLine is
    // not a reliable test for real internet access (mobile networks can report
    // online while DNS/API access is unavailable), so do not make local app
    // visibility depend on a cloud round-trip.
    let cachedProfile: User | null = null;
    try {
      const cached = JSON.parse(localStorage.getItem('lenory:offline-auth-profile') || 'null');
      if (cached?.id) cachedProfile = cached as User;
    } catch {}
    if (cachedProfile && isMounted) {
      setUser(cachedProfile);
      setIsEmailVerified((cachedProfile as any).emailVerified === true);
      setIsLoading(false);
    }

    const initAuth = async () => {
      try {
        // Supabase normally restores from local storage. Bound this wait so a
        // stalled auth lock/storage operation cannot leave the app on a blank
        // startup screen. A cached identity remains usable for local data.
        const sessionResult: any = await Promise.race([
          supabase.auth.getSession(),
          new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
        if (!isMounted) return;
        if (sessionResult?.data?.session?.user) {
          const session = sessionResult.data.session;
          const verified = Boolean(session.user.email_confirmed_at || session.user.confirmed_at);
          setIsEmailVerified(verified);
          const localUser = { ...userFromAuth(session.user), emailVerified: verified } as User;
          setUser(localUser);
          try { localStorage.setItem('lenory:offline-auth-profile', JSON.stringify(localUser)); } catch {}
          setIsLoading(false);
          void fetchServerProfile(session.user.id, session.access_token).then((serverProfile) => {
            if (isMounted && serverProfile) {
              setUser(prev => prev ? { ...prev, ...serverProfile } : prev);
            }
          });
        } else if (sessionResult && !sessionResult?.data?.session && navigator.onLine) {
          // A completed online session check confirms sign-out. A timeout or
          // rejected/offline check must never erase the cached local identity.
          setUser(null);
          setIsEmailVerified(false);
          try { localStorage.removeItem('lenory:offline-auth-profile'); } catch {}
        }
      } catch (err: any) {
        console.warn('Auth init error; retaining same-device offline identity:', err?.message);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    initAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!isMounted) return;

      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED' || event === 'PASSWORD_RECOVERY') && session?.user) {
        const verified = Boolean(session.user.email_confirmed_at || session.user.confirmed_at);
          setIsEmailVerified(verified);
          const localUser = { ...userFromAuth(session.user), emailVerified: verified } as User;
        setUser(localUser);
        try { localStorage.setItem('lenory:offline-auth-profile', JSON.stringify(localUser)); } catch {}
        setIsLoading(false);
        void fetchServerProfile(session.user.id, session.access_token).then((serverProfile) => {
          if (isMounted && serverProfile) {
            setUser(prev => prev ? { ...prev, ...serverProfile } : prev);
          }
        });
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
        setIsEmailVerified(false);
        setIsLoading(false);
        queryClient.clear();
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [queryClient]);

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabaseGoogleSignIn();
    return { error: error ? new Error(error.message) : null };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabaseSignOut();
    if (!error) {
      setUser(null);
      setIsEmailVerified(false);
      localStorage.removeItem('lenory:offline-auth-profile');
      localStorage.removeItem('lernory_device_token');
      localStorage.removeItem('lernory_user_id');
      queryClient.clear();
    }
    return { error: error ? new Error(error.message) : null };
  }, [queryClient]);

  // ─── NEW: Email/Password Auth Functions ──────────────────
  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await signInWithEmail(email, password);
    if (error) {
      return { user: null, error: new Error(error.message) };
    }
    return { user: data.user, error: null };
  }, []);

  const signUp = useCallback(async (email: string, password: string, metadata?: any) => {
    const { data, error } = await signUpWithEmail(email, password, metadata);
    if (error) {
      return { user: null, error: new Error(error.message) };
    }
    return { user: data.user, error: null };
  }, []);

  const resetPasswordRequest = useCallback(async (email: string) => {
    const { error } = await resetPassword(email);
    return { error: error ? new Error(error.message) : null };
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    const email = String(user?.email || "").trim();
    if (!email) return { error: new Error("Your account email is unavailable. Please sign in again.") };
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    return { error: error ? new Error(error.message) : null };
  }, [user?.email]);

  const refreshEmailVerification = useCallback(async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return { verified: false, error: error ? new Error(error.message) : new Error("No active session.") };
    const verified = Boolean(data.user.email_confirmed_at || data.user.confirmed_at);
    setIsEmailVerified(verified);
    setUser((prev) => {
      const next = prev ? ({ ...prev, emailVerified: verified } as User) : ({ ...userFromAuth(data.user), emailVerified: verified } as User);
      try { localStorage.setItem('lenory:offline-auth-profile', JSON.stringify(next)); } catch {}
      return next;
    });
    return { verified, error: null };
  }, []);

  const refetchUser = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;
    const verified = Boolean(session.user.email_confirmed_at || session.user.confirmed_at);
    setIsEmailVerified(verified);
    const serverProfile = await fetchServerProfile(session.user.id, session.access_token);
    if (serverProfile) {
      setUser(prev => prev ? { ...prev, ...serverProfile } : userFromAuth(session.user));
    }
  }, []);

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
    isEmailVerified,
    resendVerificationEmail,
    refreshEmailVerification,
    signInWithGoogle,
    signOut,
    signIn,
    signUp,
    resetPassword: resetPasswordRequest,
    refetchUser,
  };
}
