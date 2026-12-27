import { useState } from "react";
import { MailCheck, RefreshCw, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Result = { error: Error | null };
type RefreshResult = { verified: boolean; error: Error | null };

export default function EmailVerificationGate({
  email,
  onResend,
  onRefresh,
  onSignOut,
}: {
  email: string;
  onResend: () => Promise<Result>;
  onRefresh: () => Promise<RefreshResult>;
  onSignOut: () => Promise<Result>;
}) {
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const resend = async () => {
    setSending(true); setMessage(""); setError("");
    try {
      const result = await onResend();
      if (result.error) setError(result.error.message);
      else setMessage("Verification email sent. Check your inbox and spam folder.");
    } catch (e: any) { setError(e?.message || "Could not send the verification email."); }
    finally { setSending(false); }
  };

  const refresh = async () => {
    setChecking(true); setMessage(""); setError("");
    try {
      const result = await onRefresh();
      if (result.error) setError(result.error.message);
      else if (result.verified) setMessage("Your email is verified. Loading LENORY...");
      else setMessage("We haven't received confirmation yet. Open the email link, then check again.");
    } catch (e: any) { setError(e?.message || "Could not check verification status."); }
    finally { setChecking(false); }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4 py-8">
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="text-center space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10">
            <MailCheck className="h-8 w-8 text-primary" />
          </div>
          <CardTitle className="text-2xl">Verify your email to continue</CardTitle>
          <CardDescription>
            LENORY requires a verified email for account security. We sent a confirmation link to:
          </CardDescription>
          <p className="font-semibold break-all text-foreground">{email}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button className="w-full" onClick={() => void resend()} disabled={sending}>
            {sending ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <MailCheck className="mr-2 h-4 w-4" />}
            {sending ? "Sending..." : "Resend verification email"}
          </Button>
          <Button variant="outline" className="w-full" onClick={() => void refresh()} disabled={checking}>
            <RefreshCw className={"mr-2 h-4 w-4 " + (checking ? "animate-spin" : "")} />
            {checking ? "Checking..." : "I've verified — check again"}
          </Button>
          {message && <p role="status" className="text-sm text-center text-muted-foreground">{message}</p>}
          {error && <p role="alert" className="text-sm text-center text-destructive">{error}</p>}
          <p className="text-xs text-center text-muted-foreground">If you don't see the message, check your spam folder. You can sign out and try another email address.</p>
          <Button variant="ghost" className="w-full" onClick={() => void onSignOut()}>
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
