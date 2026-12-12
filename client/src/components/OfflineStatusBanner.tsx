import { useEffect, useRef, useState } from "react";
import { Cloud, WifiOff, X } from "lucide-react";

type ConnectionState = "checking" | "online" | "offline";

export default function OfflineStatusBanner() {
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [notice, setNotice] = useState<{ state: "online" | "offline"; id: number } | null>(null);
  const previous = useRef<ConnectionState>("checking");

  useEffect(() => {
    let active = true;
    let checking = false;

    const update = (next: "online" | "offline") => {
      if (!active) return;
      setConnection(next);
      if (previous.current !== next) {
        const wasKnown = previous.current !== "checking";
        previous.current = next;
        // Show the full offline notice immediately. On first load, don't
        // show a redundant "online" toast; only announce reconnection.
        if (next === "offline" || wasKnown) {
          setNotice({ state: next, id: Date.now() });
        }
      }
    };

    const checkConnection = async () => {
      if (checking || !active) return;
      if (!navigator.onLine) {
        update("offline");
        return;
      }
      checking = true;
      try {
        // A real network request with a service-worker bypass header prevents
        // cached assets from being mistaken for a live cloud connection.
        const response = await fetch(`/favicon.svg?lenory-network-check=${Date.now()}`, {
          method: "GET",
          cache: "no-store",
          headers: { "x-lenory-connectivity-check": "1" },
          signal: AbortSignal.timeout(8000),
        });
        update(response.ok ? "online" : "offline");
      } catch {
        update("offline");
      } finally {
        checking = false;
      }
    };

    const onOnline = () => { void checkConnection(); };
    const onOffline = () => update("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void checkConnection();
    const interval = window.setInterval(() => { void checkConnection(); }, 20000);

    return () => {
      active = false;
      window.clearInterval(interval);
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
      data-testid={isOffline ? "banner-offline-mode" : "banner-online-mode"}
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
