/**
 * LENORY Local-First Storage
 *
 * Durable, account-scoped IndexedDB stores. This database is intentionally
 * separate from the legacy dehydrated React Query snapshot so upgrades never
 * delete or rewrite the user's existing cache.
 */
const DB_NAME = "lenory-local-first";
const DB_VERSION = 2;
const STORES = ["queryRecords", "records", "outbox", "blobs", "meta"] as const;

type QueryRecord = {
  userId: string;
  queryHash: string;
  queryKey: readonly unknown[];
  data: unknown;
  updatedAt: number;
  schemaVersion: number;
};

export type OfflineOperation = {
  userId: string;
  operationId: string;
  entity: string;
  action: string;
  recordId: string;
  payload: unknown;
  createdAt: number;
  attempts: number;
  status: "pending" | "syncing" | "failed";
  lastError?: string;
};

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is unavailable"));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("queryRecords")) {
        const store = db.createObjectStore("queryRecords", { keyPath: ["userId", "queryHash"] });
        store.createIndex("by-user", "userId", { unique: false });
      }
      if (!db.objectStoreNames.contains("records")) {
        const store = db.createObjectStore("records", { keyPath: ["userId", "store", "id"] });
        store.createIndex("by-user-store", ["userId", "store"], { unique: false });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        const store = db.createObjectStore("outbox", { keyPath: ["userId", "operationId"] });
        store.createIndex("by-user-status", ["userId", "status"], { unique: false });
        store.createIndex("by-user", "userId", { unique: false });
      } else {
        const store = request.transaction!.objectStore("outbox");
        if (!store.indexNames.contains("by-user")) store.createIndex("by-user", "userId", { unique: false });
      }
      if (!db.objectStoreNames.contains("blobs")) {
        const store = db.createObjectStore("blobs", { keyPath: ["userId", "id"] });
        store.createIndex("by-user", "userId", { unique: false });
      }
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: ["userId", "key"] });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error("Could not open LENORY local database"));
    request.onblocked = () => reject(new Error("LENORY local database upgrade is blocked by another open tab"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Local database transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("Local database transaction aborted"));
  });
}

export async function saveQueryRecords(userId: string, records: QueryRecord[]): Promise<void> {
  if (!userId || !records.length) return;
  const db = await openLocalDb();
  const tx = db.transaction("queryRecords", "readwrite");
  const store = tx.objectStore("queryRecords");
  for (const record of records) store.put({ ...record, userId, schemaVersion: DB_VERSION });
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function loadQueryRecords(userId: string): Promise<QueryRecord[]> {
  if (!userId) return [];
  const db = await openLocalDb();
  const tx = db.transaction("queryRecords", "readonly");
  const request = tx.objectStore("queryRecords").index("by-user").getAll(userId);
  try {
    const rows = await new Promise<QueryRecord[]>((resolve, reject) => {
      request.onsuccess = () => resolve((request.result || []) as QueryRecord[]);
      request.onerror = () => reject(request.error);
    });
    return rows;
  } finally { db.close(); }
}

export async function putLocalRecord<T>(userId: string, storeName: string, id: string, value: T): Promise<void> {
  if (!userId || !storeName || !id) throw new Error("A user, store and record ID are required");
  const db = await openLocalDb();
  const tx = db.transaction("records", "readwrite");
  tx.objectStore("records").put({ userId, store: storeName, id, value, updatedAt: Date.now(), schemaVersion: DB_VERSION });
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function deleteLocalRecord(userId: string, storeName: string, id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction('records', 'readwrite');
  tx.objectStore('records').delete([userId, storeName, id]);
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function getLocalRecord<T>(userId: string, storeName: string, id: string): Promise<T | null> {
  const db = await openLocalDb();
  const tx = db.transaction("records", "readonly");
  const request = tx.objectStore("records").get([userId, storeName, id]);
  try {
    const row = await new Promise<any>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    return row ? row.value as T : null;
  } finally { db.close(); }
}

export async function getLocalRecords<T>(userId: string, storeName: string): Promise<Array<{ id: string; value: T; updatedAt: number }>> {
  const db = await openLocalDb();
  const tx = db.transaction("records", "readonly");
  const request = tx.objectStore("records").index("by-user-store").getAll([userId, storeName]);
  try {
    return await new Promise<any[]>((resolve, reject) => {
      request.onsuccess = () => resolve((request.result || []).map(({ id, value, updatedAt }) => ({ id, value, updatedAt })));
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function enqueueOfflineOperation(input: Omit<OfflineOperation, "createdAt" | "attempts" | "status">): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").put({ ...input, createdAt: Date.now(), attempts: 0, status: "pending" } satisfies OfflineOperation);
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function getPendingOfflineOperations(userId: string): Promise<OfflineOperation[]> {
  const db = await openLocalDb();
  const tx = db.transaction("outbox", "readwrite");
  const store = tx.objectStore("outbox");
  const request = store.index("by-user").getAll(userId);
  try {
    const rows = await new Promise<OfflineOperation[]>((resolve, reject) => {
      request.onsuccess = () => {
        const eligible = ((request.result || []) as OfflineOperation[]).filter((operation) => operation.status === "pending" || operation.status === "syncing");
        for (const operation of eligible) if (operation.status === "syncing") store.put({ ...operation, status: "pending" });
        const priority = (operation: OfflineOperation) => {
          if (operation.action === "create-folder" || operation.action === "create-project") return 0;
          if (operation.action === "create-text" || operation.action === "upload-file" || operation.action === "create-task") return 1;
          if (operation.action === "update-file" || operation.action === "update-topic-page") return 2;
          if (operation.action.startsWith("delete-")) return 3;
          return 1;
        };
        resolve(eligible.sort((a, b) => a.createdAt - b.createdAt || priority(a) - priority(b)).map((operation) => ({ ...operation, status: "pending" })));
      };
      request.onerror = () => reject(request.error);
    });
    await transactionDone(tx);
    return rows;
  } finally { db.close(); }
}

export async function updateOfflineOperation(userId: string, operationId: string, patch: Partial<OfflineOperation>): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction("outbox", "readwrite");
  const store = tx.objectStore("outbox");
  const request = store.get([userId, operationId]);
  request.onsuccess = () => {
    if (request.result) store.put({ ...request.result, ...patch, userId, operationId });
  };
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function completeOfflineOperation(userId: string, operationId: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").delete([userId, operationId]);
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function putOfflineBlob(userId: string, id: string, blob: Blob, metadata: Record<string, unknown> = {}): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction("blobs", "readwrite");
  tx.objectStore("blobs").put({ userId, id, blob, metadata, updatedAt: Date.now() });
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function getOfflineBlob(userId: string, id: string): Promise<{ blob: Blob; metadata: Record<string, unknown> } | null> {
  const db = await openLocalDb();
  const tx = db.transaction("blobs", "readonly");
  const request = tx.objectStore("blobs").get([userId, id]);
  try {
    return await new Promise<any>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result ? { blob: request.result.blob, metadata: request.result.metadata || {} } : null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function deleteOfflineBlob(userId: string, id: string): Promise<void> {
  const db = await openLocalDb();
  const tx = db.transaction("blobs", "readwrite");
  tx.objectStore("blobs").delete([userId, id]);
  try { await transactionDone(tx); } finally { db.close(); }
}

export async function getLocalStorageStatus(): Promise<{ persistent: boolean; quota?: number; usage?: number }> {
  let persistent = false;
  let estimate: StorageEstimate | undefined;
  try {
    persistent = (await navigator.storage?.persisted?.()) || false;
    estimate = await navigator.storage?.estimate?.();
  } catch {}
  return { persistent, quota: estimate?.quota, usage: estimate?.usage };
}

export async function requestPersistentLocalStorage(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) || false; }
  catch { return false; }
}


/** Replay only operations with idempotent server semantics. */
export async function syncOfflineOperations(userId: string, accessToken: string): Promise<{ synced: number; remaining: number }> {
  if (!userId || !navigator.onLine) return { synced: 0, remaining: 0 };
  const pending = await getPendingOfflineOperations(userId);
  let synced = 0;
  for (const operation of pending) {
    let url = ''; let method = ''; let body: string | undefined;
    const payload: any = operation.payload || {};
    if (operation.entity === 'memory') {
      if (operation.action === 'delete-fact') { url = '/api/memory/facts/' + encodeURIComponent(operation.recordId); method = 'DELETE'; }
      else if (operation.action === 'update-profile') { url = '/api/memory/profile'; method = 'PUT'; body = JSON.stringify(operation.payload); }
    } else if (operation.entity === 'project') {
      if (operation.action === 'create-project') {
        url = '/api/projects'; method = 'POST';
        body = JSON.stringify({ name: payload.name, description: payload.description || '' });
      } else if (operation.action === 'create-task') {
        const localProjectId = String(payload.projectId || '');
        const mapped = await getLocalRecord<string>(userId, 'projectIdMap', localProjectId);
        const projectId = mapped || localProjectId;
        if (!projectId || projectId.startsWith('local-')) continue;
        url = '/api/projects/' + encodeURIComponent(projectId) + '/tasks'; method = 'POST';
        body = JSON.stringify({ title: payload.title, status: payload.status || 'pending' });
      }
    } else if (operation.entity === 'knowledge-base') {
      let idMap: Record<string, string> = (await getLocalRecord(userId, 'kbIdMap', 'all')) || {};
      try {
        await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
        let response: Response;
        if (operation.action === 'create-folder') {
          response = await fetch('/api/kb/folders', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body: JSON.stringify({ name: payload.name, description: payload.description, clientMutationId: payload.clientMutationId }) });
        } else if (operation.action === 'create-text') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          if (String(folderId).startsWith('local-')) { await updateOfflineOperation(userId, operation.operationId, { status: 'pending' }); continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files/text', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body: JSON.stringify({ name: payload.name, content: payload.content, clientMutationId: payload.clientMutationId }) });
        } else if (operation.action === 'update-file') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          const fileId = idMap[payload.fileId] || payload.fileId;
          if (String(folderId).startsWith('local-') || String(fileId).startsWith('local-')) { await updateOfflineOperation(userId, operation.operationId, { status: 'pending' }); continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files/' + encodeURIComponent(fileId), { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body: JSON.stringify({ name: payload.name, content: payload.content }) });
        } else if (operation.action === 'delete-folder') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          if (String(folderId).startsWith('local-')) { await completeOfflineOperation(userId, operation.operationId); synced += 1; continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId), { method: 'DELETE', headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {}, credentials: 'include' });
        } else if (operation.action === 'delete-file') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          const fileId = idMap[payload.fileId] || payload.fileId;
          if (String(fileId).startsWith('local-')) { await completeOfflineOperation(userId, operation.operationId); synced += 1; continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files/' + encodeURIComponent(fileId), { method: 'DELETE', headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {}, credentials: 'include' });
        } else if (operation.action === 'upload-file') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          if (String(folderId).startsWith('local-')) { await updateOfflineOperation(userId, operation.operationId, { status: 'pending' }); continue; }
          const saved = await getOfflineBlob(userId, payload.blobId);
          if (!saved) throw new Error('The locally saved upload is missing.');
          const form = new FormData(); form.append('file', saved.blob, payload.name);
          form.append('clientMutationId', operation.operationId); form.append('skipExtract', '1');
          if (payload.description) form.append('description', payload.description);
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files', { method: 'POST', headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {}, credentials: 'include', body: form });
        } else continue;
        if (response.ok || ((operation.action === 'delete-folder' || operation.action === 'delete-file') && response.status === 404)) {
          if (operation.action === 'create-folder' || operation.action === 'create-text' || operation.action === 'upload-file') {
            const remote = await response.json();
            if (remote?.id) { idMap['local-' + operation.operationId] = remote.id; await putLocalRecord(userId, 'kbIdMap', 'all', idMap); }
          }
          if (payload.blobId) await deleteOfflineBlob(userId, payload.blobId);
          await completeOfflineOperation(userId, operation.operationId); synced += 1;
        } else await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
      } catch (error) {
        await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
        break;
      }
    } else if (operation.entity === 'live-session' && operation.action === 'update-topic-page') {
      const page = payload as any;
      url = '/api/kb/folders/' + encodeURIComponent(page.notebookId) + '/files/' + encodeURIComponent(page.topicId);
      method = 'PUT';
      body = JSON.stringify({ name: page.name, content: page.content });
      try {
        await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
        const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body });
        if (response.ok) {
          await completeOfflineOperation(userId, operation.operationId);
          if (page.offlineDraftId) await deleteLocalRecord(userId, 'liveSessionDrafts', page.offlineDraftId);
          synced += 1;
        } else await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
      } catch (error) {
        await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
        break;
      }
      continue;
    } else if (payload.url && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(payload.method || '').toUpperCase())) {
      url = String(payload.url); method = String(payload.method).toUpperCase();
      body = method === 'DELETE' ? undefined : JSON.stringify(payload.body ?? {});
    }
    if (!url || !method) continue;
    try {
      await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
      const response = await fetch(url, { method, headers: { ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'x-lenory-offline-operation': operation.operationId, 'Idempotency-Key': operation.operationId }, credentials: 'include', body });
      if (response.ok || (method === 'DELETE' && response.status === 404)) {
        if (operation.entity === 'project' && operation.action === 'create-project') {
          const remote = await response.json().catch(() => null);
          if (remote?.id) {
            await putLocalRecord(userId, 'projectIdMap', operation.recordId, remote.id);
            const cached = await getLocalRecord<any[]>(userId, 'projects', 'all');
            if (Array.isArray(cached)) {
              const next = cached.map((item) => item.id === operation.recordId ? { ...remote, isPendingSync: false } : item);
              await putLocalRecord(userId, 'projects', 'all', next);
            }
          }
        } else if (operation.entity === 'project' && operation.action === 'create-task') {
          const remote = await response.json().catch(() => null);
          if (remote?.id) await putLocalRecord(userId, 'projectIdMap', operation.recordId, remote.id);
        }
        await completeOfflineOperation(userId, operation.operationId); synced += 1;
      } else await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
    } catch (error) {
      await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
      break;
    }
  }
  const remaining = (await getPendingOfflineOperations(userId)).length;
  if (synced) window.dispatchEvent(new CustomEvent('lenory:offline-sync-complete', { detail: { synced, remaining, entities: ['memory', 'project', 'knowledge-base', 'live-session', 'cbt'] } }));
  return { synced, remaining };
}