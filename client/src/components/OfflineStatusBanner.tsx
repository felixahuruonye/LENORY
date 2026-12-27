import { useEffect, useRef, useState } from "react";
import { Cloud, WifiOff, X } from "lucide-react";

type ConnectionState = "checking" | "online" | "offline";

/**
 * Connectivity is based on navigator.onLine plus a soft probe.
 * Slow networks must NOT flip the app offline after one slow request.
 * Require consecutive probe failures, long timeouts, and low polling load.
 */
export default function OfflineStatusBanner() {
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [notice, setNotice] = useState<{ state: "online" | "offline"; id: number } | null>(null);
  const previous = useRef<ConnectionState>("checking");
  const failStreak = useRef(0);
  const onlineNoticeTimer = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    let checking = false;

    const update = (next: "online" | "offline") => {
      if (!active) return;
      setConnection(next);
      if (previous.current !== next) {
        const wasKnown = previous.current !== "checking";
        previous.current = next;
        // Only announce real transitions. Never spam "online" on first boot.
        if (next === "offline") {
          setNotice({ state: "offline", id: Date.now() });
        } else if (wasKnown && next === "online") {
          setNotice({ state: "online", id: Date.now() });
          if (onlineNoticeTimer.current) window.clearTimeout(onlineNoticeTimer.current);
          onlineNoticeTimer.current = window.setTimeout(() => {
            if (active) setNotice((n) => (n?.state === "online" ? null : n));
          }, 3500);
        }
      }
    };

    const probe = async (): Promise<boolean> => {
      // Prefer a tiny same-origin path; try a few candidates for SW-safe checks
      const paths = [
        `/api/health?lenory-network-check=${Date.now()}`,
        `/favicon.png?lenory-network-check=${Date.now()}`,
      ];
      for (const path of paths) {
        try {
          const response = await fetch(path, {
            method: "GET",
            cache: "no-store",
            headers: { "x-lenory-connectivity-check": "1" },
            // Slow mobile networks: allow up to 20s before giving up on this probe
            signal: AbortSignal.timeout(20000),
          });
          // Any HTTP response means the network path works (even 401/404)
          if (response.status > 0) return true;
        } catch {
          // try next path
        }
      }
      return false;
    };

    const checkConnection = async () => {
      if (checking || !active) return;
      // Hard offline from the OS/browser — trust it immediately
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        failStreak.current = 3;
        update("offline");
        return;
      }
      checking = true;
      try {
        const ok = await probe();
        if (ok) {
          failStreak.current = 0;
          update("online");
        } else {
          failStreak.current += 1;
          // Need 2 consecutive probe failures while navigator.onLine is true
          // before declaring offline (avoids false offline on slow networks).
          if (failStreak.current >= 2) update("offline");
        }
      } finally {
        checking = false;
      }
    };

    const onOnline = () => {
      failStreak.current = 0;
      void checkConnection();
    };
    const onOffline = () => {
      failStreak.current = 3;
      update("offline");
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void checkConnection();
    // Light polling — every 45s online, don't hammer the radio
    const interval = window.setInterval(() => { void checkConnection(); }, 45000);

    return () => {
      active = false;
      window.clearInterval(interval);
      if (onlineNoticeTimer.current) window.clearTimeout(onlineNoticeTimer.current);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (!notice) return null;

  const isOffline = notice.state === "offline";
  return (
    <div
      key={notice.id}
      role="status"
      aria-live="polite"
      className={`fixed left-1/2 top-4 z-[110] flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur animate-in fade-in slide-in-from-top-3 ${isOffline ? "border-amber-500/50 bg-amber-950 text-amber-50" : "border-emerald-500/50 bg-emerald-950 text-emerald-50"}`}
      data-testid={isOffline ? "banner-offline-mode" : "banner-online-mode"} data-connection={connection}
    >
      {isOffline ? <WifiOff className="mt-0.5 h-5 w-5 shrink-0" /> : <Cloud className="mt-0.5 h-5 w-5 shrink-0" />}
      <span className="min-w-0 flex-1">
        {isOffline
          ? "LENORY Offline Mode — saved device data is available; cloud features and sync are paused."
          : "You're back online. LENORY will now sync your saved changes."}
      </span>
      <button
        type="button"
        onClick={() => setNotice(null)}
        aria-label="Dismiss connection notification"
        title="Dismiss"
        className="shrink-0 rounded-md p-1 opacity-80 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-current"
        data-testid="button-dismiss-connection-notice"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
