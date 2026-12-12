import { dehydrate, hydrate, QueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

const DB_NAME = "lenory-offline-cache";
const STORE_NAME = "query-cache";
const CACHE_VERSION = 1;
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;

type StoredCache = { userId: string; updatedAt: number; version: number; state: unknown };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const request = indexedDB.open(DB_NAME, CACHE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "userId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open offline cache"));
  });
}

async function readCache(userId: string): Promise<StoredCache | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(userId);
    request.onsuccess = () => {
      const value = request.result as StoredCache | undefined;
      db.close();
      if (!value || value.version !== CACHE_VERSION || Date.now() - value.updatedAt > MAX_AGE) resolve(null);
      else resolve(value);
    };
    request.onerror = () => { db.close(); reject(request.error); };
  });
}

async function writeCache(userId: string, state: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ userId, state, updatedAt: Date.now(), version: CACHE_VERSION } satisfies StoredCache);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("Offline cache write aborted")); };
  });
}

export async function initializeOfflineQueryCache(queryClient: QueryClient) {
  // Ask for persistent storage without blocking auth/cache restoration or app startup.
  // Browsers may decline; IndexedDB caching continues either way.
  try {
    const persistRequest = navigator.storage?.persist?.();
    if (persistRequest) {
      void persistRequest.then((granted) => {
        console.info("LENORY persistent offline storage:", granted ? "granted" : "not granted");
      }).catch((error) => {
        console.warn("LENORY could not request persistent storage:", error);
      });
    }
  } catch (error) {
    console.warn("LENORY could not request persistent storage:", error);
  }
  let activeUserId: string | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let switchingUser = false;
  let activationVersion = 0;
  let writeQueue = Promise.resolve();

  const saveNow = () => {
    const userId = activeUserId;
    if (!userId || switchingUser) return;
    const state = dehydrate(queryClient, {
      shouldDehydrateQuery: (query) => query.state.status === "success",
      shouldDehydrateMutation: () => false,
    });
    writeQueue = writeQueue.then(() => writeCache(userId, state)).catch((error) => {
      console.warn("LENORY offline cache could not be saved:", error);
    });
  };

  const scheduleSave = () => {
    if (!activeUserId || switchingUser) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 250);
  };

  const flush = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    saveNow();
  };

  const unsubscribeCache = queryClient.getQueryCache().subscribe(scheduleSave);
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") flush();
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", onVisibilityChange);

  const activateUser = async (userId: string | null) => {
    if (userId === activeUserId) return;
    const activation = ++activationVersion;
    const previousUserId = activeUserId;
    switchingUser = true;
    if (saveTimer) clearTimeout(saveTimer);
    await writeQueue;
    if (activation !== activationVersion) return;

    activeUserId = userId;
    // Clear only when switching away from a known account or signing out.
    // On the first (possibly late) session restore, keep any fresh queries that
    // the app has already loaded; TanStack hydrate will not replace newer data.
    if (previousUserId && previousUserId !== userId) queryClient.clear();

    if (userId) {
      try {
        const cached = await readCache(userId);
        if (activation !== activationVersion) return;
        if (cached?.state) hydrate(queryClient, cached.state as Parameters<typeof hydrate>[1]);
      } catch (error) {
        console.warn("LENORY offline cache could not be restored:", error);
      }
    }
    if (activation !== activationVersion) return;
    switchingUser = false;
    scheduleSave();
  };

  try {
    // Supabase persists the auth session locally; getSession reads that
    // session without requiring a fresh profile/API request.
    const { data: { session } } = await supabase.auth.getSession();
    await activateUser(session?.user?.id || null);
  } catch (error) {
    console.warn("LENORY offline cache initialization skipped:", error);
  }

  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      void activateUser(null);
    } else if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") && session?.user?.id) {
      void activateUser(session.user.id);
    }
  });

  return () => {
    subscription.unsubscribe();
    unsubscribeCache();
    window.removeEventListener("pagehide", flush);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (saveTimer) clearTimeout(saveTimer);
    flush();
  };
}
