import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export default function OfflineStatusBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 right-3 z-[100] mx-auto flex max-w-md items-center gap-2 rounded-lg border border-amber-500/40 bg-background/95 px-3 py-2 text-sm text-foreground shadow-lg backdrop-blur"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-500" />
      <span>You're offline. Saved device features remain available; online AI and sync are paused.</span>
    </div>
  );
}
