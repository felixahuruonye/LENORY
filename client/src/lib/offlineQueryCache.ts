import { dehydrate, hydrate, QueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

const DB_NAME = "lenory-offline-cache";
const STORE_NAME = "query-cache";
const CACHE_VERSION = 1;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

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
      if (!value || value.version !== CACHE_VERSION || Date.now() - value.updatedAt > MAX_AGE) resolve(null);
      else resolve(value);
      db.close();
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
  let activeUserId: string | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let switchingUser = false;

  const persist = () => {
    if (!activeUserId || switchingUser) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await writeCache(activeUserId!, dehydrate(queryClient, {
          shouldDehydrateQuery: (query) => query.state.status === "success",
          shouldDehydrateMutation: () => false,
        }));
      } catch (error) {
        console.warn("LENORY offline cache could not be saved:", error);
      }
    }, 350);
  };

  const unsubscribeCache = queryClient.getQueryCache().subscribe(persist);

  const activateUser = async (userId: string | null) => {
    if (userId === activeUserId) return;
    switchingUser = true;
    if (saveTimer) clearTimeout(saveTimer);
    activeUserId = userId;
    queryClient.clear();
    if (userId) {
      try {
        const cached = await readCache(userId);
        if (cached?.state) hydrate(queryClient, cached.state as Parameters<typeof hydrate>[1]);
      } catch (error) {
        console.warn("LENORY offline cache could not be restored:", error);
      }
    }
    switchingUser = false;
    persist();
  };

  try {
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
    if (saveTimer) clearTimeout(saveTimer);
  };
}
