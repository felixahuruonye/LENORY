// client/src/components/UpdateAvailableBanner.tsx
import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

declare global {
  interface Window {
    __lenoryWaitingWorker?: ServiceWorker;
    __lenoryUpdateConfirmed?: boolean;
    __lenorySwRegistration?: ServiceWorkerRegistration;
    __lenorySwReloadingForUpdate?: boolean;
  }
}

export default function UpdateAvailableBanner() {
  const [available, setAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    const handler = () => {
      setAvailable(true);
      setDismissed(false);
    };
    window.addEventListener("lenory:sw-update-available", handler);
    if (window.__lenoryWaitingWorker) setAvailable(true);

    // Proactively discover a waiting worker (covers missed events after cold start).
    const probe = async () => {
      try {
        const reg =
          window.__lenorySwRegistration ||
          (await navigator.serviceWorker?.getRegistration?.());
        if (!reg) return;
        window.__lenorySwRegistration = reg;
        await reg.update().catch(() => undefined);
        if (reg.waiting) {
          window.__lenoryWaitingWorker = reg.waiting;
          setAvailable(true);
          setDismissed(false);
        }
      } catch {
        /* ignore */
      }
    };
    void probe();
    const id = window.setInterval(probe, 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void probe();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("lenory:sw-update-available", handler);
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  if (!available || dismissed) return null;

  const applyUpdate = () => {
    const worker = window.__lenoryWaitingWorker;
    if (!worker) {
      // The waiting worker may have activated between the banner event and tap.
      // Recheck registration instead of forcing a reload against the old controller.
      void checkLenoryAppUpdate();
      return;
    }

    setApplying(true);
    window.__lenoryUpdateConfirmed = true;
    worker.postMessage({ type: "SKIP_WAITING" });

    // index.html owns the single controllerchange reload. Never race it with a
    // fixed-delay reload; if activation stalls, restore the button for retry.
    window.setTimeout(() => {
      if (!window.__lenorySwReloadingForUpdate) setApplying(false);
    }, 15_000);
  };

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[200] flex max-w-[min(96vw,28rem)] items-center gap-2 sm:gap-3 bg-primary text-primary-foreground rounded-2xl pl-4 pr-2 py-2.5 shadow-xl animate-in fade-in slide-in-from-bottom-4"
      data-testid="banner-update-available"
      role="status"
      aria-live="polite"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-tight">New LENORY version ready</p>
        <p className="text-[11px] opacity-90 leading-snug">
          Tap Refresh to load it. Offline notes stay on this device.
        </p>
      </div>
      <button
        type="button"
        onClick={applyUpdate}
        disabled={applying}
        className="flex shrink-0 items-center gap-1.5 text-sm font-semibold bg-primary-foreground/20 hover:bg-primary-foreground/30 rounded-full px-3 py-1.5 transition-colors disabled:opacity-70"
        data-testid="button-apply-update"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${applying ? "animate-spin" : ""}`} />
        {applying ? "Updating…" : "Refresh"}
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="p-1.5 hover:opacity-70 shrink-0"
        data-testid="button-dismiss-update"
        title="Remind me later"
        aria-label="Dismiss update banner"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export async function checkLenoryAppUpdate(): Promise<"updated" | "current" | "offline" | "unsupported"> {
  if (!("serviceWorker" in navigator)) return "unsupported";
  if (!navigator.onLine) return "offline";
  try {
    const reg = window.__lenorySwRegistration || (await navigator.serviceWorker.getRegistration());
    if (!reg) return "unsupported";
    window.__lenorySwRegistration = reg;
    await reg.update();
    if (reg.waiting) {
      window.__lenoryWaitingWorker = reg.waiting;
      window.dispatchEvent(new CustomEvent("lenory:sw-update-available"));
      return "updated";
    }
    // Even without waiting worker, hard reload picks up HTML if CDN was sticky
    return "current";
  } catch {
    return "unsupported";
  }
}
