import { useEffect, useRef, useState } from "react";
import { Cloud, WifiOff } from "lucide-react";

type ConnectionState = "checking" | "online" | "offline";

export default function OfflineStatusBanner() {
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [notice, setNotice] = useState<{ state: "online" | "offline"; id: number } | null>(null);
  const previous = useRef<ConnectionState>("checking");
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    let checking = false;

    const checkConnection = async () => {
      if (checking || !active) return;
      if (!navigator.onLine) {
        update("offline");
        return;
      }
      checking = true;
      try {
        // This request bypasses LENORY's service worker cache, so a cached
        // favicon cannot falsely report that the cloud is reachable.
        const response = await fetch(`/favicon.png?lenory-network-check=${Date.now()}`, {
          method: "GET",
          cache: "no-store",
          headers: { "x-lenory-connectivity-check": "1" },
          signal: AbortSignal.timeout(5000),
        });
        update(response.ok ? "online" : "offline");
      } catch {
        update("offline");
      } finally {
        checking = false;
      }
    };

    const update = (next: "online" | "offline") => {
      if (!active) return;
      setConnection(next);
      if (previous.current !== next) {
        previous.current = next;
        setNotice({ state: next, id: Date.now() });
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => setNotice(null), 5000);
      }
    };

    const onOnline = () => { void checkConnection(); };
    const onOffline = () => update("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void checkConnection();
    const interval = setInterval(() => { void checkConnection(); }, 20000);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  return (
    <>
      {connection === "offline" && (
        <div role="status" aria-live="polite" className="fixed bottom-3 left-3 right-3 z-[99] mx-auto flex max-w-md items-center gap-2 rounded-lg border border-amber-500/40 bg-background/95 px-3 py-2 text-sm text-foreground shadow-lg backdrop-blur">
          <WifiOff className="h-4 w-4 shrink-0 text-amber-500" />
          <span>LENORY Offline Mode — saved device data is available; cloud features and sync are paused.</span>
        </div>
      )}
      {notice && (
        <div key={notice.id} role="alert" aria-live="assertive" className={`fixed left-1/2 top-4 z-[110] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl backdrop-blur animate-in fade-in slide-in-from-top-3 ${notice.state === "offline" ? "border-amber-500/50 bg-amber-950 text-amber-50" : "border-emerald-500/50 bg-emerald-950 text-emerald-50"}`}>
          {notice.state === "offline" ? <WifiOff className="h-5 w-5 shrink-0" /> : <Cloud className="h-5 w-5 shrink-0" />}
          <span>{notice.state === "offline" ? "You're in LENORY Offline Mode" : "You're now connected to LENORY Cloud"}</span>
        </div>
      )}
    </>
  );
}
