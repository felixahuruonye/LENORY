import { useCallback, useEffect, useRef, useState } from "react";
import { X, Maximize2, Minimize2, RefreshCw, Camera, Hand, Play, Square, AlertCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { shouldDropPreviewUrl } from "@/lib/chatSend";
import { useToast } from "@/hooks/use-toast";

type Props = {
  taskId: string | null;
  open: boolean;
  onClose: () => void;
  initialLiveViewUrl?: string | null;
  readOnly?: boolean;
  /** Conversation the preview belongs to; used to find its active browser task. */
  conversationId?: string | null;
  /** Called when the backend resolves which task this preview should show. */
  onTaskAttached?: (taskId: string) => void;
  onPageChange?: (snapshot: { taskId: string; url: string; title: string; text: string; fields: Array<{ type: string; name: string; id: string; placeholder: string; label: string; sensitive: boolean; value?: string }> }) => void;
};

/**
 * LENORY Browser Workspace — obtains a fresh signed live-view URL whenever
 * opened or refreshed. A stale iframe is never presented as a working preview.
 */
/** apiRequest throws `Error("<status>: <body>")`; recover the status and structured body. */
function parseApiError(cause: any): { status: number | null; code?: string; message: string } {
  const raw = String(cause?.message || "");
  const m = raw.match(/^(\d{3}):\s*([\s\S]*)$/);
  if (!m) return { status: null, message: raw || "Network error while loading the browser preview." };
  const status = Number(m[1]);
  try {
    const body = JSON.parse(m[2]);
    return { status, code: body?.code, message: body?.message || `Preview request failed (HTTP ${status}).` };
  } catch {
    return { status, message: m[2].slice(0, 200) || `Preview request failed (HTTP ${status}).` };
  }
}

export default function BrowserWorkspace({ taskId, open, onClose, initialLiveViewUrl, readOnly = false, conversationId, onTaskAttached, onPageChange }: Props) {
  const { toast } = useToast();
  const [liveViewUrl, setLiveViewUrl] = useState<string | null>(initialLiveViewUrl || null);
  const [pageUrl, setPageUrl] = useState<string>("");
  const [status, setStatus] = useState<string>(initialLiveViewUrl ? "connecting" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [interactive, setInteractive] = useState(!readOnly);
  const [iframeVersion, setIframeVersion] = useState(0);
  const requestId = useRef(0);
  const liveViewUrlRef = useRef<string | null>(initialLiveViewUrl || null);
  const previewRetryCount = useRef(0);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => { onPageChangeRef.current = onPageChange; }, [onPageChange]);
  const onTaskAttachedRef = useRef(onTaskAttached);
  useEffect(() => { onTaskAttachedRef.current = onTaskAttached; }, [onTaskAttached]);

  useEffect(() => {
    setInteractive(!readOnly);
  }, [readOnly]);
  useEffect(() => { liveViewUrlRef.current = liveViewUrl; }, [liveViewUrl]);

  const refreshLiveView = useCallback(async () => {
    if (!taskId) {
      // Nothing attached yet: ask the backend which browser task (if any) is active
      // for this conversation instead of showing an error.
      const currentRequest = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const qs = conversationId ? `?sessionId=${encodeURIComponent(conversationId)}` : "";
        const res = await apiRequest("GET", `/api/actions/browser/active${qs}`);
        const data = await res.json().catch(() => ({}));
        if (currentRequest !== requestId.current) return;
        if (data?.task?.id) {
          onTaskAttachedRef.current?.(String(data.task.id));
          return; // parent re-renders with the task id, which triggers the real refresh
        }
        setStatus("idle");
        setError("No browser task is running for this chat. Ask LENORY to open a website and this preview will attach to that task.");
      } catch (cause: any) {
        if (currentRequest !== requestId.current) return;
        setStatus("unavailable");
        setError(parseApiError(cause).message);
      } finally {
        if (currentRequest === requestId.current) setLoading(false);
      }
      return;
    }
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    setStatus("connecting");
    try {
      const res = await apiRequest("GET", `/api/actions/tasks/${encodeURIComponent(taskId)}/live-view`);
      const data = await res.json().catch(() => ({}));
      const nextUrl = typeof data?.liveViewUrl === "string" ? data.liveViewUrl.trim() : "";
      if (typeof data?.pageUrl === "string" && data.pageUrl) setPageUrl(data.pageUrl);
      if (typeof data?.taskStatus === "string" && data.taskStatus) setStatus(data.taskStatus);
      if (!nextUrl || !/^https:\/\//i.test(nextUrl)) {
        throw new Error("502: " + JSON.stringify({ code: "PROVIDER_ERROR", message: "The browser session has no live preview URL yet." }));
      }
      if (currentRequest !== requestId.current) return;
      setLiveViewUrl(nextUrl);
      setIframeVersion((version) => version + 1);
      setStatus("live");
    } catch (cause: any) {
      if (currentRequest !== requestId.current) return;
      const info = parseApiError(cause);
      // Only a missing task or a session that has actually ended may drop a URL
      // we already have. NO_SESSION and provider errors are retried.
      const dropUrl = shouldDropPreviewUrl(info.status, info.code);
      const fallbackUrl = (typeof initialLiveViewUrl === "string" ? initialLiveViewUrl.trim() : "") || liveViewUrlRef.current || "";
      if (!dropUrl && /^https:\/\//i.test(fallbackUrl)) {
        setLiveViewUrl(fallbackUrl);
        setStatus(info.code === "NO_SESSION" ? "starting" : "live");
        setError(null);
      } else if (!dropUrl) {
        setStatus(info.code === "NO_SESSION" ? "starting" : "unavailable");
        setError(info.code === "NO_SESSION"
          ? "Browser task is attached. Waiting for the session to come online."
          : (info.message || "LENORY could not refresh the browser preview. The task is still attached."));
      } else {
        setLiveViewUrl(null);
        setStatus(info.code === "SESSION_ENDED" ? "ended" : "unavailable");
        setError(info.message || "This browser session is no longer available.");
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [taskId, conversationId, initialLiveViewUrl]);

  useEffect(() => {
    previewRetryCount.current = 0;
  }, [open, taskId]);

  useEffect(() => {
    if (!open || !taskId || liveViewUrl || loading || (status !== "unavailable" && status !== "starting") || previewRetryCount.current >= 6) return;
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

  // Browserbase live-view posts this when its debugger WebSocket drops.
  // Do not leave the user on a white "WebSocket disconnected" card — fetch a
  // fresh live-view URL and remount the iframe.
  const reconnectAttempts = useRef(0);
  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.data !== "browserbase-disconnected") return;
      setStatus("disconnected");
      if (reconnectAttempts.current >= 4) {
        setError("The browser preview disconnected. Use Reload to reconnect without starting a new task.");
        toast({ title: "Browser preview disconnected", description: "Tap Reload to reconnect to the same session." });
        return;
      }
      reconnectAttempts.current += 1;
      setError("Preview disconnected — reconnecting to the same browser session…");
      window.setTimeout(() => { void refreshLiveView(); }, 600);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [toast, refreshLiveView]);

  useEffect(() => {
    if (status === "live") reconnectAttempts.current = 0;
  }, [status]);

  // CDP observation competes with the Browserbase live debugger WebSocket.
  // While the user is interacting (interactive=true), never attach Playwright —
  // that is what was closing the preview during login/form use.
  // When AI is driving (read-only), poll slowly only to detect navigation.
  useEffect(() => {
    if (!open || !taskId || !liveViewUrl || interactive) return;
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
        if (snapshot.url) setPageUrl(String(snapshot.url));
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
        // Observation must never interrupt the live preview.
      } finally {
        inFlight = false;
      }
    };
    // Slow on purpose: each observe opens a CDP client on the same session.
    const timer = window.setInterval(() => { void poll(); }, 12000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, taskId, liveViewUrl, interactive]);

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
        <span className="text-sm font-medium shrink-0">Browser Preview</span>
        <span className="text-xs text-muted-foreground flex-1 min-w-0 truncate" title={pageUrl || undefined}>{pageUrl || (loading ? "Connecting…" : status.replace(/_/g, " "))}</span>
        <button type="button" disabled={loading} className="p-1.5 rounded hover:bg-muted disabled:opacity-40" title="Reload preview" aria-label="Reload browser preview" onClick={() => void refreshLiveView()}>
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
            {!loading && (
              <button type="button" onClick={() => void refreshLiveView()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                <RefreshCw className="w-4 h-4" /> {taskId ? "Try again" : "Check again"}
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
