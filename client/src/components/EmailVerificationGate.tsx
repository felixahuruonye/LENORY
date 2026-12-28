import { useState } from "react";
import { MailCheck, RefreshCw, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";

export default function EmailVerificationGate() {
  const { user, resendVerificationEmail, refreshEmailVerification, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const resend = async () => {
    setBusy(true);
    setNotice("");
    try {
      const result = await resendVerificationEmail();
      setNotice(result.error ? result.error.message : "Verification email sent. Check your inbox and spam folder.");
    } catch {
      setNotice("Unable to send the email right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setBusy(true);
    setNotice("");
    try {
      const result = await refreshEmailVerification();
      setNotice(result.verified ? "Your email is verified." : (result.error?.message || "We haven't received confirmation yet. Open the email link, then try again."));
    } catch {
      setNotice("Unable to check verification right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-background flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-xl">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MailCheck className="h-7 w-7" />
        </div>
        <h1 className="text-center text-2xl font-bold">Verify your email to continue</h1>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          LENORY requires a verified email address to protect your account and learning data.
        </p>
        <div className="mt-5 rounded-lg border bg-muted/40 p-3 text-center text-sm font-medium break-all">
          {user?.email || "Your account email"}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Open the confirmation link we sent to your inbox. If it has expired or you cannot find it, request another email.
        </p>
        {notice && <p role="status" aria-live="polite" className="mt-4 rounded-lg bg-muted p-3 text-sm">{notice}</p>}
        <div className="mt-5 grid gap-3">
          <Button onClick={resend} disabled={busy || !user?.email}>
            <MailCheck className="mr-2 h-4 w-4" />
            Resend verification email
          </Button>
          <Button variant="outline" onClick={check} disabled={busy}>
            <RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} />
            I've verified my email
          </Button>
          <Button variant="ghost" onClick={() => void signOut()} disabled={busy}>
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </Button>
        </div>
      </section>
    </main>
  );
}
