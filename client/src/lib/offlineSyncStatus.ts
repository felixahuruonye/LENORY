export type OfflineSyncPhase = "idle" | "syncing" | "complete" | "offline" | "waiting" | "error";

export type OfflineSyncSnapshot = {
  phase: OfflineSyncPhase;
  percent: number;
  completed: number;
  total: number;
  remaining: number;
  stage: string;
  updatedAt: number;
  error?: string;
};

const initialSnapshot: OfflineSyncSnapshot = {
  phase: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "idle",
  percent: 0,
  completed: 0,
  total: 0,
  remaining: 0,
  stage: typeof navigator !== "undefined" && !navigator.onLine ? "No internet connection" : "Waiting for sync",
  updatedAt: Date.now(),
};

let currentSnapshot: OfflineSyncSnapshot = initialSnapshot;

export function getOfflineSyncSnapshot(): OfflineSyncSnapshot {
  return currentSnapshot;
}

export function publishOfflineSyncSnapshot(snapshot: Partial<OfflineSyncSnapshot>): OfflineSyncSnapshot {
  currentSnapshot = { ...currentSnapshot, ...snapshot, updatedAt: Date.now() };
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<OfflineSyncSnapshot>("lenory:sync-status", { detail: currentSnapshot }));
  }
  return currentSnapshot;
}

export function subscribeOfflineSyncSnapshot(listener: (snapshot: OfflineSyncSnapshot) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<OfflineSyncSnapshot>).detail);
  window.addEventListener("lenory:sync-status", handler);
  listener(currentSnapshot);
  return () => window.removeEventListener("lenory:sync-status", handler);
}
