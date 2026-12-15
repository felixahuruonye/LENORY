import { useCallback, useEffect, useRef, useState } from "react";
import { X, Maximize2, Minimize2, RefreshCw, Camera, Hand, Play, Square, AlertCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type Props = {
  taskId: string | null;
  open: boolean;
  onClose: () => void;
  initialLiveViewUrl?: string | null;
  readOnly?: boolean;
  onPageChange?: (snapshot: { taskId: string; url: string; title: string; text: string; fields: Array<{ type: string; name: string; id: string; placeholder: string; label: string; sensitive: boolean; value?: string }> }) => void;
};

/**
 * LENORY Browser Workspace — obtains a fresh signed live-view URL whenever
 * opened or refreshed. A stale iframe is never presented as a working preview.
 */
export default function BrowserWorkspace({ taskId, open, onClose, initialLiveViewUrl, readOnly = false, onPageChange }: Props) {
  const { toast } = useToast();
  const [liveViewUrl, setLiveViewUrl] = useState<string | null>(initialLiveViewUrl || null);
  const [status, setStatus] = useState<string>(initialLiveViewUrl ? "connecting" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [interactive, setInteractive] = useState(!readOnly);
  const [iframeVersion, setIframeVersion] = useState(0);
  const requestId = useRef(0);
  const previewRetryCount = useRef(0);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => { onPageChangeRef.current = onPageChange; }, [onPageChange]);

  useEffect(() => {
    setInteractive(!readOnly);
  }, [readOnly]);

  const refreshLiveView = useCallback(async () => {
    if (!taskId) {
      setStatus("unavailable");
      setError("There is no browser task attached to this preview.");
      return;
    }
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    setStatus("connecting");
    try {
      const res = await apiRequest("GET", `/api/actions/tasks/${encodeURIComponent(taskId)}/live-view`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || `Preview request failed (HTTP ${res.status}).`);
      }
      const nextUrl = typeof data?.liveViewUrl === "string" ? data.liveViewUrl.trim() : "";
      if (!nextUrl || !/^https:\/\//i.test(nextUrl)) {
        throw new Error("The browser session has no active live preview URL. It may have ended; start a new browser task and try again.");
      }
      if (currentRequest !== requestId.current) return;
      setLiveViewUrl(nextUrl);
      setIframeVersion((version) => version + 1);
      setStatus("live");
    } catch (cause: any) {
      if (currentRequest !== requestId.current) return;
      // The browser tool may already have returned a signed live-view URL
      // before the task lookup endpoint is ready. Keep that URL as a fallback
      // instead of blanking a working preview on a transient lookup failure.
      const fallbackUrl = typeof initialLiveViewUrl === "string" ? initialLiveViewUrl.trim() : "";
      if (/^https:\/\//i.test(fallbackUrl)) {
        setLiveViewUrl(fallbackUrl);
        setStatus("live");
        setError(null);
      } else {
        setLiveViewUrl(null);
        setStatus("unavailable");
        setError(cause?.message || "LENORY could not load the browser preview. Check your connection and retry.");
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [taskId, initialLiveViewUrl]);

  useEffect(() => {
    previewRetryCount.current = 0;
  }, [open, taskId]);

  useEffect(() => {
    if (!open || !taskId || liveViewUrl || loading || status !== "unavailable" || previewRetryCount.current >= 6) return;
    const timer = window.setTimeout(() => {
      previewRetryCount.current += 1;
      void refreshLiveView();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [open, taskId, liveViewUrl, loading, status, refreshLiveView]);

  useEffect(() => {
    if (!open) return;
    if (initialLiveViewUrl) {
      setLiveViewUrl(initialLiveViewUrl);
      setStatus("connecting");
      setError(null);
    }
    void refreshLiveView();
    return () => {
      requestId.current += 1;
    };
  }, [open, taskId, initialLiveViewUrl, refreshLiveView]);

  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.data === "browserbase-disconnected") {
        setStatus("disconnected");
        setError("The remote browser disconnected. Refresh to request a new preview, or start a new browser task if the session has ended.");
        toast({ title: "Browser session disconnected" });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [toast]);

  // Observe the same remote tab that is rendered in the preview. A changed
  // page is debounced before notifying Chat so typing does not trigger a
  // model turn for every keystroke.
  useEffect(() => {
    if (!open || !taskId || !liveViewUrl) return;
    let active = true;
    let inFlight = false;
    let baseline: string | null = null;
    let candidate: string | null = null;
    let stablePolls = 0;
    let notified = "";
    const poll = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const res = await apiRequest("GET", `/api/actions/tasks/${encodeURIComponent(taskId)}/observe`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.success !== true || !data?.snapshot) return;
        const snapshot = data.snapshot;
        const fingerprint = String(snapshot.fingerprint || "");
        if (!fingerprint) return;
        if (baseline === null) {
          baseline = fingerprint;
          return;
        }
        if (fingerprint === baseline) {
          candidate = null;
          stablePolls = 0;
          return;
        }
        if (candidate === fingerprint) stablePolls += 1;
        else {
          candidate = fingerprint;
          stablePolls = 0;
        }
        if (stablePolls >= 2 && notified !== fingerprint) {
          notified = fingerprint;
          baseline = fingerprint;
          candidate = null;
          stablePolls = 0;
          if (active) onPageChangeRef.current?.({
            taskId,
            url: String(snapshot.url || ""),
            title: String(snapshot.title || ""),
            text: String(snapshot.text || ""),
            fields: Array.isArray(snapshot.fields) ? snapshot.fields : [],
          });
        }
      } catch {
        // A short-lived observation failure must not interrupt the live preview.
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 2200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, taskId, liveViewUrl]);

  if (!open) return null;

  const handoff = async () => {
    if (!taskId) return;
    try {
      const res = await apiRequest("POST", `/api/actions/tasks/${taskId}/handoff`, { reason: "User opened workspace" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Handoff failed");
      setStatus("awaiting_human");
      if (data?.liveViewUrl) {
        setLiveViewUrl(data.liveViewUrl);
        setIframeVersion((version) => version + 1);
      }
      toast({ title: "Your turn", description: "Interact in the browser. Press Resume when done." });
    } catch (cause: any) {
      toast({ title: "Handoff failed", description: cause?.message || "Please retry.", variant: "destructive" });
    }
  };

  const resume = async () => {
    if (!taskId) return;
    try {
      const res = await apiRequest("POST", `/api/actions/tasks/${taskId}/resume`, {});
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Resume failed");
      setStatus("running");
      toast({ title: "LENORY resumed control" });
    } catch (cause: any) {
      toast({ title: "Resume failed", description: cause?.message || "Please retry.", variant: "destructive" });
    }
  };

  const closeBrowser = async () => {
    if (!taskId) return;
    try {
      const res = await apiRequest("POST", `/api/actions/tasks/${taskId}/close-browser`, {});
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Close failed");
      toast({ title: "Browser closed" });
      onClose();
    } catch (cause: any) {
      toast({ title: "Close failed", description: cause?.message || "Please retry.", variant: "destructive" });
    }
  };

  const panelClass = fullscreen
    ? "fixed inset-0 z-[70] bg-background flex flex-col"
    : "fixed inset-x-0 bottom-0 z-40 h-[65dvh] md:inset-auto md:right-0 md:top-14 md:bottom-0 md:w-[min(560px,48vw)] border-t md:border-l bg-background flex flex-col shadow-xl";

  return (
    <div className={panelClass} role="region" aria-label="LENORY browser preview">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b bg-muted/40">
        <span className="text-sm font-medium flex-1 min-w-0 truncate">Browser Preview</span>
        <span className="text-xs text-muted-foreground" aria-live="polite">{loading ? "Refreshing…" : status.replace("_", " ")}</span>
        <button type="button" disabled={loading || !taskId} className="p-1.5 rounded hover:bg-muted disabled:opacity-40" title="Reload preview" aria-label="Reload browser preview" onClick={() => void refreshLiveView()}>
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
        {!readOnly && (
          <>
            <button type="button" className="p-1.5 rounded hover:bg-muted" title="Your turn" onClick={handoff}><Hand className="w-4 h-4" /></button>
            <button type="button" className="p-1.5 rounded hover:bg-muted" title="Resume AI" onClick={resume}><Play className="w-4 h-4" /></button>
            <button type="button" className="p-1.5 rounded hover:bg-muted" title={interactive ? "View-only (pointer off)" : "Interactive"} onClick={() => setInteractive((v) => !v)}><Camera className="w-4 h-4" /></button>
            <button type="button" className="p-1.5 rounded hover:bg-muted" title="Close browser session" onClick={closeBrowser}><Square className="w-4 h-4" /></button>
          </>
        )}
        <button type="button" className="p-1.5 rounded hover:bg-muted" title={fullscreen ? "Exit full screen" : "Full screen"} onClick={() => setFullscreen((v) => !v)}>
          {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        <button type="button" className="p-1.5 rounded hover:bg-muted" onClick={onClose} aria-label="Hide panel"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex-1 min-h-0 bg-black/5 relative">
        {liveViewUrl ? (
          <iframe
            key={iframeVersion}
            title="LENORY Browser Live View"
            src={liveViewUrl}
            className="w-full h-full border-0"
            allow="clipboard-read; clipboard-write; fullscreen; autoplay"
            allowFullScreen
            referrerPolicy="no-referrer"
            onLoad={() => {
              setStatus("live");
              setError(null);
            }}
            onError={() => {
              setStatus("unavailable");
              setError("The browser preview could not be displayed. Reload to request a fresh preview URL.");
            }}
            style={{ pointerEvents: interactive ? "auto" : "none", touchAction: "auto" }}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-sm text-muted-foreground p-5 text-center gap-3">
            {loading ? (
              <RefreshCw className="w-6 h-6 animate-spin" />
            ) : (
              <AlertCircle className="w-6 h-6 text-amber-500" />
            )}
            <p>{loading ? "Connecting to the secure browser preview…" : error || "No active browser preview is available."}</p>
            {!loading && taskId && (
              <button type="button" onClick={() => void refreshLiveView()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                <RefreshCw className="w-4 h-4" /> Try again
              </button>
            )}
          </div>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground px-3 py-1.5 border-t">
        Live session is remote. Passwords, payment details, CAPTCHA and identity checks stay under your control. Usage is metered.
      </p>
    </div>
  );
}
