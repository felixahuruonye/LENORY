import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, CloudUpload, RefreshCw, WifiOff } from "lucide-react";
import { getOfflineSyncSnapshot, publishOfflineSyncSnapshot, subscribeOfflineSyncSnapshot, type OfflineSyncSnapshot } from "@/lib/offlineSyncStatus";
import { useToast } from "@/hooks/use-toast";

export default function OfflineSyncFooter() {
  const { toast } = useToast();
  const [snapshot, setSnapshot] = useState<OfflineSyncSnapshot>(() => getOfflineSyncSnapshot());
  const [expanded, setExpanded] = useState(false);
  const previousPhase = useRef(snapshot.phase);

  useEffect(() => {
    const unsubscribe = subscribeOfflineSyncSnapshot((next) => {
      const previous = previousPhase.current;
      setSnapshot(next);
      if (next.phase === "complete" && previous !== "complete") {
        toast({ title: "LENORY is up to date", description: "Your saved changes have synced. You can continue using LENORY normally." });
      }
      previousPhase.current = next.phase;
    });
    const onOffline = () => publishOfflineSyncSnapshot({ phase: "offline", stage: "No internet connection", error: undefined });
    const onOnline = () => publishOfflineSyncSnapshot({ phase: "syncing", percent: 1, stage: "Checking LENORY cloud connection" });
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    if (!navigator.onLine) onOffline();
    return () => {
      unsubscribe();
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [toast]);

  const complete = snapshot.phase === "complete";
  const offline = snapshot.phase === "offline";
  const waiting = snapshot.phase === "waiting" || snapshot.phase === "error";
  const active = snapshot.phase === "syncing" || snapshot.phase === "idle";
  const cloudInterrupted = waiting && /cloud service is not reachable/i.test(snapshot.stage || "");
  const percent = Math.max(0, Math.min(100, snapshot.percent || 0));
  const title = complete ? "LENORY is up to date" : offline || cloudInterrupted ? "LENORY cloud connection interrupted" : waiting ? "Sync needs attention" : active ? "Syncing your saved data" : "Checking your saved data";

  return (
    <div className="fixed bottom-0 left-0 right-0 z-[60] border-t border-border bg-background/95 backdrop-blur-xl shadow-[0_-8px_30px_rgba(0,0,0,0.08)]">
      <div className="mx-auto max-w-7xl px-3 py-2 sm:px-6">
        <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} aria-label="Show LENORY sync details" className="flex w-full items-center gap-3 text-left" data-testid="button-sync-status">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${complete ? "bg-emerald-500/10 text-emerald-600" : offline ? "bg-muted text-muted-foreground" : waiting ? "bg-amber-500/10 text-amber-600" : "bg-primary/10 text-primary"}`}>
            {complete ? <CheckCircle2 className="h-5 w-5" /> : offline ? <WifiOff className="h-5 w-5" /> : waiting ? <AlertCircle className="h-5 w-5" /> : <RefreshCw className={`h-5 w-5 ${active ? "animate-spin" : ""}`} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
              <span className="text-sm font-semibold">{title}</span>
              <span className="text-xs font-medium tabular-nums text-muted-foreground">{complete ? "100% complete" : offline ? "Paused" : waiting ? `${snapshot.remaining} item(s) need attention` : active ? `${Math.max(0, 100 - percent)}% left` : "Checking"}</span>
            </span>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
              <span className={`block h-full rounded-full transition-all duration-500 ${complete ? "bg-emerald-500" : waiting ? "bg-amber-500" : "bg-primary"}`} style={{ width: (offline ? 0 : percent) + "%" }} />
            </span>
          </span>
          {expanded ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronUp className="h-4 w-4 shrink-0" />}
        </button>
        {expanded && <div className="mt-3 rounded-lg bg-muted/60 p-3 text-sm" data-testid="sync-status-details">
          <div className="flex items-center gap-2 font-semibold">{complete ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : offline ? <WifiOff className="h-4 w-4" /> : waiting ? <AlertCircle className="h-4 w-4 text-amber-600" /> : <CloudUpload className="h-4 w-4 text-primary" />}{complete ? "Sync finished" : offline || cloudInterrupted ? "LENORY cannot currently reach its cloud service" : waiting ? "Some items need attention" : "LENORY is working"}</div>
          <p className="mt-1 text-muted-foreground">{complete ? "The supported data checks and saved uploads have completed. You can continue using your internet normally." : cloudInterrupted ? "Your phone may still have internet for other apps. LENORY's Render cloud service is not responding yet. Data already saved on this device remains available, and cloud sync will retry." : offline ? "Your downloaded data stays on this device. New changes will wait here until internet returns." : waiting ? "Some records could not be synced. Keep LENORY open; LENORY will retry when it can." : "Keep LENORY open and connected while it downloads your saved data and uploads offline changes."}</p>
          <p className="mt-2 text-muted-foreground">{snapshot.stage || "Checking your saved data"}</p>
          {snapshot.total > 0 && <p className="mt-1 text-xs text-muted-foreground">{snapshot.completed} of {snapshot.total} work items completed · {snapshot.remaining} remaining</p>}
          {snapshot.error && <p className="mt-2 text-xs text-amber-700">{snapshot.error}</p>}
          <p className="mt-2 text-xs text-muted-foreground">If you close the app or switch off your device, syncing may pause. Open LENORY again with internet access to resume. The percentage counts completed work items, not transferred megabytes.</p>
        </div>}
      </div>
    </div>
  );
}
