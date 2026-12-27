import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Download, RefreshCw, CheckCircle2, Smartphone, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";

declare global {
  interface Window {
    __lenoryWaitingWorker?: ServiceWorker;
    __lenoryUpdateConfirmed?: boolean;
    __lenorySwRegistration?: ServiceWorkerRegistration;
    __lenorySwReloadingForUpdate?: boolean;
    deferredPrompt?: any;
  }
}

type Phase = "idle" | "checking" | "updating" | "done" | "error";

function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const mq = window.matchMedia?.("(display-mode: standalone)")?.matches;
  const ios = (navigator as any).standalone === true;
  return Boolean(mq || ios);
}

async function readInstalledVersion(): Promise<string> {
  try {
    const keys = await caches.keys();
    const lenory = keys
      .filter((k) => k.startsWith("lenory-cache-"))
      .sort()
      .reverse();
    if (lenory[0]) {
      return lenory[0].replace(/^lenory-cache-/, "") || "installed";
    }
  } catch {
    /* ignore */
  }
  return "unknown";
}

export default function AppUpdate() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [installed, setInstalled] = useState(false);
  const [version, setVersion] = useState<string>("…");
  const [phase, setPhase] = useState<Phase>("idle");
  const [percent, setPercent] = useState(0);
  const [statusLine, setStatusLine] = useState("");
  const [canInstall, setCanInstall] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [changelog, setChangelog] = useState<string[]>([]);

  const refreshMeta = useCallback(async () => {
    setInstalled(isStandalonePwa());
    setVersion(await readInstalledVersion());
    try {
      const reg = window.__lenorySwRegistration || (await navigator.serviceWorker?.getRegistration?.());
      if (reg?.waiting) {
        window.__lenoryWaitingWorker = reg.waiting;
        setUpdateReady(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refreshMeta();
    const onBip = (e: Event) => {
      e.preventDefault();
      window.deferredPrompt = e;
      setCanInstall(true);
    };
    window.addEventListener("beforeinstallprompt", onBip as any);
    const onUpdate = () => {
      setUpdateReady(true);
      setStatusLine("A new version is ready to install.");
    };
    window.addEventListener("lenory:sw-update-available", onUpdate);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBip as any);
      window.removeEventListener("lenory:sw-update-available", onUpdate);
    };
  }, [refreshMeta]);

  const runProgress = async (from: number, to: number, label: string, ms = 400) => {
    setStatusLine(label);
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      setPercent(Math.round(from + ((to - from) * i) / steps));
      await new Promise((r) => setTimeout(r, ms / steps));
    }
  };

  const handleInstall = async () => {
    const prompt = window.deferredPrompt;
    if (prompt) {
      prompt.prompt();
      const choice = await prompt.userChoice.catch(() => ({ outcome: "dismissed" }));
      window.deferredPrompt = undefined;
      setCanInstall(false);
      if (choice?.outcome === "accepted") {
        toast({ title: "Installing LENORY", description: "Follow your browser prompt to add the app." });
        setTimeout(() => void refreshMeta(), 1500);
      }
      return;
    }
    toast({
      title: "Install from browser menu",
      description: "Use “Add to Home Screen” or “Install app” in your browser menu.",
    });
  };

  const handleUpdate = async () => {
    if (!navigator.onLine) {
      toast({ title: "Go online to update", variant: "destructive" });
      return;
    }
    setPhase("updating");
    setPercent(0);
    setChangelog([]);
    try {
      await runProgress(0, 15, "Checking for the latest LENORY build…");
      const reg = window.__lenorySwRegistration || (await navigator.serviceWorker.getRegistration());
      if (!reg) {
        setPhase("error");
        setStatusLine("Service worker not available in this browser.");
        return;
      }
      window.__lenorySwRegistration = reg;
      await runProgress(15, 35, "Contacting update server…");
      await reg.update().catch(() => undefined);
      await runProgress(35, 55, "Downloading new assets…");

      let worker = reg.waiting || window.__lenoryWaitingWorker;
      if (!worker && reg.installing) {
        await runProgress(55, 70, "Installing new version…");
        worker = await new Promise<ServiceWorker | undefined>((resolve) => {
          const inst = reg.installing;
          if (!inst) return resolve(undefined);
          inst.addEventListener("statechange", () => {
            if (inst.state === "installed") resolve(inst);
          });
          setTimeout(() => resolve(reg.waiting || undefined), 8000);
        });
      }

      if (worker) {
        window.__lenoryWaitingWorker = worker;
        setUpdateReady(true);
        await runProgress(70, 90, "Applying LENORY update…");
        window.__lenoryUpdateConfirmed = true;
        worker.postMessage({ type: "SKIP_WAITING" });
        await runProgress(90, 100, "Finishing up…");
        setPhase("done");
        setStatusLine("Update applied. Reloading…");
        setChangelog([
          "Offline recording & gallery reliability",
          "Scan notes OCR retries and clearer errors",
          "In-app update progress screen",
        ]);
        window.setTimeout(() => {
          if (!window.__lenorySwReloadingForUpdate) {
            window.__lenorySwReloadingForUpdate = true;
            window.location.reload();
          }
        }, 900);
        return;
      }

      // No waiting worker — already current, or update still propagating
      await runProgress(55, 100, "You are on the latest available build.");
      setPhase("done");
      setStatusLine("LENORY is up to date on this device.");
      setUpdateReady(false);
      setChangelog(["No newer package was waiting. Open this page again after a deploy if needed."]);
      await refreshMeta();
    } catch (e: any) {
      setPhase("error");
      setStatusLine(String(e?.message || "Update failed"));
      toast({ title: "Update failed", description: String(e?.message || "Try again online"), variant: "destructive" });
    }
  };

  const versionLabel = useMemo(() => {
    if (!installed) return "Not installed as an app";
    if (!version || version === "…" || version === "unknown") return "Installed (version detecting…)";
    return version;
  }, [installed, version]);

  if (phase === "updating") {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-primary/15 flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Updating LENORY</h1>
            <p className="text-sm text-muted-foreground mt-1">{statusLine || "Please wait…"}</p>
          </div>
          <div className="space-y-2 text-left">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Progress</span>
              <span className="font-mono tabular-nums">{percent}%</span>
            </div>
            <Progress value={percent} className="h-3" />
          </div>
          <p className="text-xs text-muted-foreground">Keep this screen open until the update finishes.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="max-w-lg mx-auto px-3 py-3 flex items-center gap-2">
          <Button variant="ghost" size="icon" className="shrink-0" onClick={() => setLocation("/settings")} aria-label="Back to settings">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="font-bold text-lg truncate">App update</h1>
            <p className="text-xs text-muted-foreground truncate">Install or refresh LENORY on this device</p>
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-3 py-5 space-y-4">
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5 text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm">This device</p>
                <p className="text-xs text-muted-foreground mt-0.5 break-all">
                  {installed ? (
                    <>
                      Installed app · version <span className="font-mono">{versionLabel}</span>
                    </>
                  ) : (
                    "Running in browser — not added to home screen yet"
                  )}
                </p>
              </div>
            </div>

            {!installed && (
              <Button className="w-full gap-2" onClick={() => void handleInstall()}>
                <Download className="w-4 h-4" />
                {canInstall ? "Download app" : "How to download app"}
              </Button>
            )}

            {installed && (
              <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                Current installed package: <span className="font-mono text-foreground">{versionLabel}</span>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-3">
            <div>
              <p className="font-semibold text-sm">Get the latest version</p>
              <p className="text-xs text-muted-foreground mt-1">
                {updateReady
                  ? "A newer build is ready. Tap the button to apply it."
                  : "Checks the server and applies a new build when one is waiting."}
              </p>
            </div>
            <Button
              className="w-full gap-2"
              size="lg"
              onClick={() => void handleUpdate()}
              disabled={phase === "checking"}
            >
              <RefreshCw className="w-4 h-4" />
              {updateReady ? "Update LENORY now" : "Check for app update"}
            </Button>
            {phase === "done" && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-primary">
                  <CheckCircle2 className="w-4 h-4" />
                  {statusLine || "Done"}
                </div>
                {changelog.length > 0 && (
                  <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-1">
                    {changelog.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {phase === "error" && (
              <p className="text-xs text-destructive">{statusLine}</p>
            )}
          </CardContent>
        </Card>

        <p className="text-[11px] text-center text-muted-foreground px-2">
          You do not need to uninstall LENORY. Updates apply on this page, then the app reloads.
        </p>
        <div className="flex justify-center">
          <Button variant="ghost" asChild className="text-xs">
            <Link href="/settings">Back to Settings</Link>
          </Button>
        </div>
      </main>
    </div>
  );
}
