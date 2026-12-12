type CacheRecord = { key: string; userId: string; cacheKey: string; data: unknown; savedAt: number };
const DB_NAME = "lenory-offline-data";
const STORE_NAME = "records";
const DB_VERSION = 1;

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is unavailable"));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open offline storage"));
  });
}

function recordKey(userId: string, cacheKey: string) {
  return `${userId}::${cacheKey}`;
}

async function readRecord<T>(userId: string, cacheKey: string): Promise<T | undefined> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(recordKey(userId, cacheKey));
    request.onsuccess = () => resolve((request.result as CacheRecord | undefined)?.data as T | undefined);
    request.onerror = () => reject(request.error);
    request.transaction?.addEventListener("complete", () => db.close(), { once: true });
  });
}

async function writeRecord(userId: string, cacheKey: string, data: unknown): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ key: recordKey(userId, cacheKey), userId, cacheKey, data, savedAt: Date.now() } satisfies CacheRecord);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

/** Read-through cache for the signed-in user's own data. It never uploads anything. */
export async function getOrFetchOfflineData<T>(
  userId: string,
  cacheKey: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const cached = await readRecord<T>(userId, cacheKey);
    if (cached !== undefined) return cached;
    throw new Error("This information has not been saved on this device yet. Connect to the internet once to load it for offline use.");
  }

  try {
    const fresh = await fetcher();
    try { await writeRecord(userId, cacheKey, fresh); }
    catch (storageError) { console.warn("LENORY could not save offline data:", storageError); }
    return fresh;
  } catch (networkError) {
    const cached = await readRecord<T>(userId, cacheKey).catch(() => undefined);
    if (cached !== undefined) return cached;
    throw networkError;
  }
}

/** Remove this account's local cached records on sign-out to protect shared devices. */
export async function clearOfflineDataForUser(userId: string): Promise<void> {
  if (!userId || typeof indexedDB === "undefined") return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if ((cursor.value as CacheRecord).userId === userId) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
