import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { Loader2, CheckCircle, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { navigateAfterAuth } from '@/lib/classroomReturn';

export default function AuthCallback() {
  const [, setLocation] = useLocation();
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleAuthCallback = async () => {
      try {
        const queryParams = new URLSearchParams(window.location.search);
        const authCode = queryParams.get('code');
        if (authCode) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(authCode);
          if (exchangeError) { setError(exchangeError.message); setStatus('error'); return; }
        }
        const tokenHash = queryParams.get('token_hash');
        const tokenType = queryParams.get('type');
        if (tokenHash && tokenType) {
          const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tokenType as any });
          if (verifyError) { setError(verifyError.message); setStatus('error'); return; }
        }
        const hashParams = new URLSearchParams(window.location.hash.substring(1));
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        
        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          
          if (sessionError) {
            console.error('Session error:', sessionError);
            setError(sessionError.message);
            setStatus('error');
            return;
          }
        }

        const { data: { session }, error: getSessionError } = await supabase.auth.getSession();
        
        if (getSessionError) {
          console.error('Get session error:', getSessionError);
          setError(getSessionError.message);
          setStatus('error');
          return;
        }

        if (session) {
          const { data: { user: verifiedUser }, error: userError } = await supabase.auth.getUser();
          if (userError || !verifiedUser || !(verifiedUser.email_confirmed_at || verifiedUser.confirmed_at)) {
            setError('Your email has not been verified yet. Open the confirmation email and try again.');
            setStatus('error');
            return;
          }
          // Save device session for future auto-login
          try {
            const resp = await fetch("/api/auth/save-device", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({
                deviceInfo: {
                  userAgent: navigator.userAgent,
                  platform: navigator.platform,
                  language: navigator.language,
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  timestamp: new Date().toISOString(),
                }
              }),
            });
            if (resp.ok) {
              const data = await resp.json();
              localStorage.setItem("lernory_device_token", data.deviceToken);
              if (data.lenoryId) localStorage.setItem("lernory_user_id", data.lenoryId);
            }
          } catch {}
          
          setStatus('success');
          setTimeout(() => {
            navigateAfterAuth(setLocation);
          }, 1000);
        } else {
          const params = new URLSearchParams(window.location.search);
          const errorParam = params.get('error');
          const errorDescription = params.get('error_description');
          
          if (errorParam) {
            setError(errorDescription || errorParam);
            setStatus('error');
          } else {
            setError('No session found. Please try logging in again.');
            setStatus('error');
          }
        }
      } catch (err) {
        console.error('Auth callback error:', err);
        setError(err instanceof Error ? err.message : 'Authentication failed');
        setStatus('error');
      }
    };

    handleAuthCallback();
  }, [setLocation]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-primary mx-auto mb-4" />
          <p className="text-lg font-medium">Completing sign in...</p>
          <p className="text-sm text-muted-foreground mt-2">Please wait while we verify your credentials</p>
        </div>
      </div>
    );
  }

  if (status === 'success') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <CheckCircle className="w-12 h-12 text-green-500 mx-auto mb-4" />
          <p className="text-lg font-medium">Sign in successful!</p>
          <p className="text-sm text-muted-foreground mt-2">Redirecting to dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center max-w-md px-4">
        <XCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
        <h1 className="text-xl font-bold mb-2">Authentication Error</h1>
        <p className="text-muted-foreground mb-6">{error}</p>
        <div className="flex flex-col gap-3">
          <Button
            onClick={() => setLocation('/login')}
            data-testid="button-try-again"
          >
            Try Again
          </Button>
          <Button
            variant="ghost"
            onClick={() => setLocation('/')}
            data-testid="button-go-home"
          >
            Go to Homepage
          </Button>
        </div>
      </div>
    </div>
  );
}
