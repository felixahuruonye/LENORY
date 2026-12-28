import { publishOfflineSyncSnapshot } from "@/lib/offlineSyncStatus";
/**
 * LENORY Local-First Storage — Dexie-backed IndexedDB.
 *
 * The database name and existing object-store key paths are deliberately
 * preserved. Dexie schema v3 upgrades the existing native IndexedDB v2
 * database in place; existing query records, records, outbox entries and
 * binary blobs are retained.
 */
import Dexie, { type Table } from "dexie";

const DB_NAME = "lenory-local-first";
const DB_VERSION = 3;
// A syncing record is considered abandoned only after a generous lease window.
// This allows long media uploads to finish while still recovering after a crashed tab.
const STALE_SYNC_LEASE_MS = 5 * 60 * 1000;
type OfflineSyncResult = { synced: number; remaining: number };
const activeOfflineSyncRuns = new Map<string, Promise<OfflineSyncResult>>();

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
  syncStartedAt?: number;
};

type LocalRecord = { userId: string; store: string; id: string; value: unknown; updatedAt: number; schemaVersion: number };
type OfflineBlob = { userId: string; id: string; blob: Blob; metadata: Record<string, unknown>; updatedAt: number };
type MetaRecord = { userId: string; key: string; value: unknown; updatedAt?: number };

class LenoryLocalDatabase extends Dexie {
  queryRecords!: Table<QueryRecord, [string, string]>;
  records!: Table<LocalRecord, [string, string, string]>;
  outbox!: Table<OfflineOperation, [string, string]>;
  blobs!: Table<OfflineBlob, [string, string]>;
  meta!: Table<MetaRecord, [string, string]>;

  constructor() {
    super(DB_NAME);
    this.version(DB_VERSION).stores({
      queryRecords: "[userId+queryHash], userId",
      records: "[userId+store+id], [userId+store]",
      outbox: "[userId+operationId], [userId+status], userId",
      blobs: "[userId+id], userId",
      meta: "[userId+key]",
    });
  }
}

const localDb = new LenoryLocalDatabase();

function createOfflineTimeoutSignal(timeoutMs = 30000): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(timeoutMs);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("LENORY sync request timed out", "TimeoutError")), timeoutMs);
  return controller.signal;
}

async function ensureLocalDb(): Promise<void> {
  if (typeof indexedDB === "undefined") throw new Error("IndexedDB is unavailable");
  await localDb.open();
}

export async function saveQueryRecords(userId: string, records: QueryRecord[]): Promise<void> {
  if (!userId || !records.length) return;
  await ensureLocalDb();
  await localDb.queryRecords.bulkPut(records.map((record) => ({ ...record, userId, schemaVersion: DB_VERSION })));
}

export async function loadQueryRecords(userId: string): Promise<QueryRecord[]> {
  if (!userId) return [];
  await ensureLocalDb();
  return localDb.queryRecords.where("userId").equals(userId).toArray();
}

export async function putLocalRecord<T>(userId: string, storeName: string, id: string, value: T): Promise<void> {
  if (!userId || !storeName || !id) throw new Error("A user, store and record ID are required");
  await ensureLocalDb();
  await localDb.records.put({ userId, store: storeName, id, value, updatedAt: Date.now(), schemaVersion: DB_VERSION });
}

export async function deleteLocalRecord(userId: string, storeName: string, id: string): Promise<void> {
  if (!userId || !storeName || !id) return;
  await ensureLocalDb();
  await localDb.records.delete([userId, storeName, id]);
}

export async function getLocalRecord<T>(userId: string, storeName: string, id: string): Promise<T | null> {
  if (!userId || !storeName || !id) return null;
  await ensureLocalDb();
  const row = await localDb.records.get([userId, storeName, id]);
  return row ? row.value as T : null;
}

export async function getLocalRecords<T>(userId: string, storeName: string): Promise<Array<{ id: string; value: T; updatedAt: number }>> {
  if (!userId || !storeName) return [];
  await ensureLocalDb();
  const rows = await localDb.records.where("[userId+store]").equals([userId, storeName]).toArray();
  return rows.map(({ id, value, updatedAt }) => ({ id, value: value as T, updatedAt }));
}

export async function enqueueOfflineOperation(input: Omit<OfflineOperation, "createdAt" | "attempts" | "status">): Promise<void> {
  await ensureLocalDb();
  const existing = await localDb.outbox.get([input.userId, input.operationId]);
  if (existing) return;
  await localDb.outbox.add({ ...input, createdAt: Date.now(), attempts: 0, status: "pending" });
}

export async function getPendingOfflineOperations(userId: string): Promise<OfflineOperation[]> {
  if (!userId) return [];
  await ensureLocalDb();
  const rows = await localDb.outbox.where("userId").equals(userId).toArray();
  const now = Date.now();
  // Never reset another active tab's lease. Only recover records whose lease
  // has expired (or legacy "syncing" records created before leases existed).
  const staleSyncing = rows.filter((operation) => operation.status === "syncing" &&
    (typeof operation.syncStartedAt !== "number" || now - operation.syncStartedAt >= STALE_SYNC_LEASE_MS));
  // Present expired records as ready, but leave the atomic status transition to
  // claimOfflineOperation. Writing "pending" here would let two tabs race.
  const readyAfterRecovery = staleSyncing.map((operation) => ({ ...operation, status: "pending" as const, syncStartedAt: undefined }));
  const eligible = [...rows.filter((operation) => operation.status === "pending"), ...readyAfterRecovery];
  const priority = (operation: OfflineOperation) => {
    if (operation.action === "create-folder" || operation.action === "create-project") return 0;
    if (operation.action === "create-text" || operation.action === "upload-file" || operation.action === "create-task" || operation.action === "upload-media") return 1;
    if (operation.action === "update-file" || operation.action === "update-topic-page" || operation.action === "update-task") return 2;
    if (operation.action === "smart-note") return 3;
    if (operation.action === "delete-project" || operation.action === "delete-task") return 3;
    return 4;
  };
  return eligible.sort((a, b) => priority(a) - priority(b) || a.createdAt - b.createdAt);
}

/** Atomically claim one outbox item so multiple open tabs cannot upload it twice. */
export async function claimOfflineOperation(userId: string, operationId: string): Promise<boolean> {
  if (!userId || !operationId) return false;
  await ensureLocalDb();
  return localDb.transaction("rw", localDb.outbox, async () => {
    const current = await localDb.outbox.get([userId, operationId]);
    if (!current) return false;
    const now = Date.now();
    const isExpired = current.status === "syncing" &&
      (typeof current.syncStartedAt !== "number" || now - current.syncStartedAt >= STALE_SYNC_LEASE_MS);
    if (current.status !== "pending" && !isExpired) return false;
    await localDb.outbox.put({ ...current, status: "syncing", syncStartedAt: now });
    return true;
  });
}

export async function updateOfflineOperation(userId: string, operationId: string, patch: Partial<OfflineOperation>): Promise<void> {
  if (!userId || !operationId) return;
  await ensureLocalDb();
  const normalized: Partial<OfflineOperation> = { ...patch };
  if (patch.status === "syncing") normalized.syncStartedAt = patch.syncStartedAt ?? Date.now();
  else if (patch.status === "pending") normalized.syncStartedAt = undefined;
  await localDb.outbox.update([userId, operationId], normalized);
}

export async function completeOfflineOperation(userId: string, operationId: string): Promise<void> {
  if (!userId || !operationId) return;
  await ensureLocalDb();
  await localDb.outbox.delete([userId, operationId]);
}

export async function putOfflineBlob(userId: string, id: string, blob: Blob, metadata: Record<string, unknown> = {}): Promise<void> {
  if (!userId || !id || !(blob instanceof Blob)) throw new Error("A user, blob ID and Blob are required");
  await ensureLocalDb();
  await localDb.blobs.put({ userId, id, blob, metadata, updatedAt: Date.now() });
}

export async function getOfflineBlob(userId: string, id: string): Promise<{ blob: Blob; metadata: Record<string, unknown> } | null> {
  if (!userId || !id) return null;
  await ensureLocalDb();
  const row = await localDb.blobs.get([userId, id]);
  return row ? { blob: row.blob, metadata: row.metadata || {} } : null;
}

export async function getOfflineBlobs(userId: string): Promise<Array<{ id: string; blob: Blob; metadata: Record<string, unknown>; updatedAt: number }>> {
  if (!userId) return [];
  await ensureLocalDb();
  const rows = await localDb.blobs.where("userId").equals(userId).toArray();
  return rows.map(({ id, blob, metadata, updatedAt }) => ({ id, blob, metadata: metadata || {}, updatedAt }));
}

export async function deleteOfflineBlob(userId: string, id: string): Promise<void> {
  if (!userId || !id) return;
  await ensureLocalDb();
  await localDb.blobs.delete([userId, id]);
}

export async function getLocalStorageStatus(): Promise<{ persistent: boolean; quota?: number; usage?: number }> {
  if (typeof navigator === "undefined" || !navigator.storage) return { persistent: false };
  try {
    const persistent = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const estimate = navigator.storage.estimate ? await navigator.storage.estimate() : undefined;
    return { persistent, quota: estimate?.quota, usage: estimate?.usage };
  } catch {
    return { persistent: false };
  }
}

export async function requestPersistentLocalStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try { return await navigator.storage.persist(); } catch { return false; }
}

export async function putLocalMeta<T>(userId: string, key: string, value: T): Promise<void> {
  if (!userId || !key) throw new Error("A user and metadata key are required");
  await ensureLocalDb();
  await localDb.meta.put({ userId, key, value, updatedAt: Date.now() });
}

export async function getLocalMeta<T>(userId: string, key: string): Promise<T | null> {
  if (!userId || !key) return null;
  await ensureLocalDb();
  const row = await localDb.meta.get([userId, key]);
  return row ? row.value as T : null;
}

export function syncOfflineOperations(userId: string, accessToken: string): Promise<OfflineSyncResult> {
  if (!userId || typeof navigator === "undefined" || !navigator.onLine) {
    return Promise.resolve({ synced: 0, remaining: 0 });
  }
  const active = activeOfflineSyncRuns.get(userId);
  if (active) return active;
  const run = performOfflineSyncOperations(userId, accessToken).finally(() => {
    if (activeOfflineSyncRuns.get(userId) === run) activeOfflineSyncRuns.delete(userId);
  });
  activeOfflineSyncRuns.set(userId, run);
  return run;
}

async function performOfflineSyncOperations(userId: string, accessToken: string): Promise<OfflineSyncResult> {
  if (!userId || !navigator.onLine) return { synced: 0, remaining: 0 };
  const pending = await getPendingOfflineOperations(userId);
  const total = pending.length;
  let synced = 0;
  publishOfflineSyncSnapshot({
    phase: "syncing", percent: total ? 5 : 8, completed: 0, total,
    remaining: total, stage: total ? "Uploading saved changes" : "Checking saved changes",
  });
  for (const operation of pending) {
    if (!(await claimOfflineOperation(userId, operation.operationId))) continue;
    let url = ''; let method = ''; let body: string | undefined;
    const payload: any = operation.payload || {};
    if (operation.entity === 'memory') {
      if (operation.action === 'delete-fact') { url = '/api/memory/facts/' + encodeURIComponent(operation.recordId); method = 'DELETE'; }
      else if (operation.action === 'update-profile') { url = '/api/memory/profile'; method = 'PUT'; body = JSON.stringify(operation.payload); }
    } else if (operation.entity === 'settings' && operation.action === 'update-preferences') {
      url = '/api/user/preferences'; method = 'PATCH';
      body = JSON.stringify({ preferences: payload.preferences || {} });
    } else if (operation.entity === 'project') {
      if (operation.action === 'create-project') {
        url = '/api/projects'; method = 'POST';
        body = JSON.stringify({ name: payload.name, description: payload.description || '' });
      } else if (operation.action === 'create-task') {
        const localProjectId = String(payload.projectId || '');
        const mapped = await getLocalRecord<string>(userId, 'projectIdMap', localProjectId);
        const projectId = mapped || localProjectId;
        if (!projectId || projectId.startsWith('local-')) {
          await updateOfflineOperation(userId, operation.operationId, { status: 'pending', lastError: 'Waiting for the parent project to sync first' });
          continue;
        }
        url = '/api/projects/' + encodeURIComponent(projectId) + '/tasks'; method = 'POST';
        body = JSON.stringify({ title: payload.title, status: payload.status || 'pending' });
      } else if (operation.action === 'update-task' || operation.action === 'delete-task') {
        const localTaskId = String(payload.taskId || operation.recordId);
        const mappedTaskId = await getLocalRecord<string>(userId, 'projectIdMap', localTaskId);
        const taskId = mappedTaskId || localTaskId;
        if (!taskId || taskId.startsWith('local-')) {
          await updateOfflineOperation(userId, operation.operationId, { status: 'pending', lastError: 'Waiting for the parent task to sync first' });
          continue;
        }
        url = '/api/tasks/' + encodeURIComponent(taskId);
        method = operation.action === 'update-task' ? 'PATCH' : 'DELETE';
        if (method === 'PATCH') body = JSON.stringify({ status: payload.status });
      } else if (operation.action === 'delete-project') {
        const localProjectId = String(payload.projectId || operation.recordId);
        const mappedProjectId = await getLocalRecord<string>(userId, 'projectIdMap', localProjectId);
        const projectId = mappedProjectId || localProjectId;
        if (!projectId || projectId.startsWith('local-')) {
          await completeOfflineOperation(userId, operation.operationId);
          synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" });
          continue;
        }
        url = '/api/projects/' + encodeURIComponent(projectId);
        method = 'DELETE';
      }
    } else if (operation.entity === 'knowledge-base') {
      let idMap: Record<string, string> = (await getLocalRecord(userId, 'kbIdMap', 'all')) || {};
      try {
        await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
        let response: Response;
        if (operation.action === 'create-folder') {
          response = await fetch('/api/kb/folders', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body: JSON.stringify({ name: payload.name, description: payload.description, clientMutationId: payload.clientMutationId }), signal: createOfflineTimeoutSignal() });
        } else if (operation.action === 'create-text') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          if (String(folderId).startsWith('local-')) { await updateOfflineOperation(userId, operation.operationId, { status: 'pending' }); continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files/text', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body: JSON.stringify({ name: payload.name, content: payload.content, clientMutationId: payload.clientMutationId }), signal: createOfflineTimeoutSignal() });
        } else if (operation.action === 'update-file') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          const fileId = idMap[payload.fileId] || payload.fileId;
          if (String(folderId).startsWith('local-') || String(fileId).startsWith('local-')) { await updateOfflineOperation(userId, operation.operationId, { status: 'pending' }); continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files/' + encodeURIComponent(fileId), { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body: JSON.stringify({ name: payload.name, content: payload.content }), signal: createOfflineTimeoutSignal() });
        } else if (operation.action === 'delete-folder') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          if (String(folderId).startsWith('local-')) { await completeOfflineOperation(userId, operation.operationId); synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" }); continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId), { method: 'DELETE', headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {}, credentials: 'include', signal: createOfflineTimeoutSignal() });
        } else if (operation.action === 'delete-file') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          const fileId = idMap[payload.fileId] || payload.fileId;
          if (String(fileId).startsWith('local-')) { await completeOfflineOperation(userId, operation.operationId); synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" }); continue; }
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files/' + encodeURIComponent(fileId), { method: 'DELETE', headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {}, credentials: 'include', signal: createOfflineTimeoutSignal() });
        } else if (operation.action === 'upload-file') {
          const folderId = idMap[payload.folderId] || payload.folderId;
          if (String(folderId).startsWith('local-')) { await updateOfflineOperation(userId, operation.operationId, { status: 'pending' }); continue; }
          const saved = await getOfflineBlob(userId, payload.blobId);
          if (!saved) throw new Error('The locally saved upload is missing.');
          const form = new FormData(); form.append('file', saved.blob, payload.name);
          form.append('clientMutationId', operation.operationId); form.append('skipExtract', '1');
          if (payload.description) form.append('description', payload.description);
          response = await fetch('/api/kb/folders/' + encodeURIComponent(folderId) + '/files', { method: 'POST', headers: accessToken ? { Authorization: 'Bearer ' + accessToken } : {}, credentials: 'include', body: form, signal: createOfflineTimeoutSignal(120000) });
        } else {
          await updateOfflineOperation(userId, operation.operationId, { status: 'pending', lastError: 'Unsupported knowledge-base sync action' });
          continue;
        }
        if (response.ok || ((operation.action === 'delete-folder' || operation.action === 'delete-file') && response.status === 404)) {
          if (operation.action === 'create-folder' || operation.action === 'create-text' || operation.action === 'upload-file') {
            const remote = await response.json();
            if (remote?.id) { idMap['local-' + operation.operationId] = remote.id; await putLocalRecord(userId, 'kbIdMap', 'all', idMap); }
          }
          if (payload.blobId) await deleteOfflineBlob(userId, payload.blobId);
          await completeOfflineOperation(userId, operation.operationId); synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" });
        } else await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
      } catch (error) {
        await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
        break;
      }
    } else if (operation.entity === 'live-session' && operation.action === 'upload-media') {
      try {
        await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
        const blobId = String(payload.blobId || operation.recordId);
        const saved = await getOfflineBlob(userId, blobId);
        if (!saved) throw new Error('The locally saved lecture media is missing.');
        const form = new FormData();
        form.append('file', saved.blob, String(payload.name || 'lecture-media.bin'));
        form.append('topicId', String(payload.topicId || ''));
        form.append('role', String(payload.role || 'lecture_media'));
        form.append('label', String(payload.name || 'Lecture media'));
        const response = await fetch('/api/kb/folders/' + encodeURIComponent(String(payload.folderId)) + '/media', {
          method: 'POST',
          headers: { ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId },
          credentials: 'include',
          body: form,
          signal: createOfflineTimeoutSignal(120000),
        });
        if (!response.ok) {
          await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
          break;
        }
        const remote = await response.json();
        if (!remote?.url) throw new Error('The media upload did not return a permanent URL.');
        await putLocalRecord(userId, 'liveMediaUrlMap', blobId, String(remote.url));
        await completeOfflineOperation(userId, operation.operationId);
        synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" });
      } catch (error) {
        await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
        break;
      }
      continue;
    } else if (operation.entity === 'live-session' && operation.action === 'update-topic-page') {
      const page = payload as any;
      url = '/api/kb/folders/' + encodeURIComponent(page.notebookId) + '/files/' + encodeURIComponent(page.topicId);
      method = 'PUT';
      let resolvedContent = String(page.content || '');
      try {
        const doc = JSON.parse(resolvedContent);
        const mediaRows = await getLocalRecords<string>(userId, 'liveMediaUrlMap');
        const mediaMap = Object.fromEntries(mediaRows.map((row) => [row.id, row.value]));
        if (Array.isArray(doc.pages)) {
          for (const topicPage of doc.pages) {
            if (topicPage.recordingBlobId) {
              const audioUrl = mediaMap['live-recording-' + topicPage.recordingBlobId];
              if (audioUrl) {
                topicPage.recordingUrl = audioUrl;
                topicPage.hasRecording = true;
                topicPage.uploadedFiles = Array.isArray(topicPage.uploadedFiles) ? topicPage.uploadedFiles : [];
                if (!topicPage.uploadedFiles.some((file: any) => file?.url === audioUrl)) {
                  topicPage.uploadedFiles.push({ name: 'Lecture recording', type: 'audio', url: audioUrl });
                }
              }
            }
            if (Array.isArray(topicPage.photoBlobIds)) {
              const urls = topicPage.photoBlobIds.map((id: string) => mediaMap[id]).filter(Boolean);
              topicPage.photos = [...(Array.isArray(topicPage.photos) ? topicPage.photos : []), ...urls.filter((value: string) => !(topicPage.photos || []).includes(value))];
            }
          }
          resolvedContent = JSON.stringify(doc);
        }
      } catch (error) {
        console.warn('[LENORY offline] Could not resolve local media references before sync:', error);
      }
      body = JSON.stringify({ name: page.name, content: resolvedContent });
      try {
        await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
        const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId }, credentials: 'include', body, signal: createOfflineTimeoutSignal() });
        if (response.ok) {
          await completeOfflineOperation(userId, operation.operationId);
          if (page.offlineDraftId) await deleteLocalRecord(userId, 'liveSessionDrafts', page.offlineDraftId);
          synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" });
        } else await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
      } catch (error) {
        await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
        break;
      }
      continue;
    } else if (operation.entity === 'live-session' && operation.action === 'smart-note') {
      url = '/api/notes/smart-note'; method = 'POST';
      body = JSON.stringify({
        transcript: payload.transcript || '',
        subject: payload.subject || '',
        lecturer: payload.lecturer || '',
        topic: payload.topic || '',
        date: payload.date || new Date().toISOString().slice(0, 10),
        photoCount: payload.photoCount || 0,
        photoHints: payload.photoHints || '',
        segments: payload.segments || [],
        source: 'lenory',
      });
      try {
        await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
        const response = await fetch(url, {
          method, headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Idempotency-Key': operation.operationId },
          credentials: 'include', body, signal: createOfflineTimeoutSignal(),
        });
        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const enhanced = String(data.enhanced || data.notes || '').trim();
          const summary = String(data.summary || '').trim();
          // Merge into topic page content if notebook/topic provided
          if (payload.notebookId && payload.topicId && (enhanced || summary)) {
            try {
              const fileRes = await fetch(`/api/kb/folders/${payload.notebookId}/files/${payload.topicId}`, {
                headers: { ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}) }, credentials: 'include', signal: createOfflineTimeoutSignal(),
              });
              if (fileRes.ok) {
                const file = await fileRes.json();
                let doc: any = {};
                try { doc = JSON.parse(file.extracted_text || file.extractedText || '{}'); } catch { doc = {}; }
                const pages = Array.isArray(doc.pages) ? doc.pages : [];
                const idx = Math.min(Math.max(0, Number(payload.pageIndex) || 0), Math.max(0, pages.length - 1));
                if (pages[idx]) {
                  pages[idx] = {
                    ...pages[idx],
                    enhancedNotes: enhanced || pages[idx].enhancedNotes,
                    summaryNotes: summary || pages[idx].summaryNotes,
                    formattedNotes: [enhanced, summary ? `## Summary\n\n${summary}` : ''].filter(Boolean).join('\n\n---\n\n') || pages[idx].formattedNotes,
                    recordingSource: 'lenory',
                  };
                  const content = JSON.stringify({ version: 2, pages });
                  await fetch(`/api/kb/folders/${payload.notebookId}/files/${payload.topicId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}) },
                    credentials: 'include',
                    body: JSON.stringify({ name: file.name || payload.topicName || 'Topic', content }),
                    signal: createOfflineTimeoutSignal(),
                  });
                }
              }
            } catch (mergeErr) {
              console.warn('[LENORY offline] smart-note merge failed', mergeErr);
            }
          }
          await completeOfflineOperation(userId, operation.operationId);
          synced += 1;
          publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(95, 5 + Math.round((synced / total) * 90)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Building Smart Notes" });
        } else {
          await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
        }
      } catch (error) {
        await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
        break;
      }
      continue;
    } else if (payload.url && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(payload.method || '').toUpperCase())) {
      url = String(payload.url); method = String(payload.method).toUpperCase();
      body = method === 'DELETE' ? undefined : JSON.stringify(payload.body ?? {});
    }
    if (!url || !method) {
      await updateOfflineOperation(userId, operation.operationId, { status: 'pending', lastError: 'Unsupported offline operation; kept on this device' });
      continue;
    }
    try {
      await updateOfflineOperation(userId, operation.operationId, { status: 'syncing' });
      const response = await fetch(url, { method, headers: { ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'x-lenory-offline-operation': operation.operationId, 'Idempotency-Key': operation.operationId }, credentials: 'include', body, signal: createOfflineTimeoutSignal() });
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
          if (remote?.id) {
            await putLocalRecord(userId, 'projectIdMap', operation.recordId, remote.id);
            const localProjectId = String(payload.projectId || '');
            const cachedTasks = await getLocalRecord<any[]>(userId, 'projectTasks', localProjectId);
            if (Array.isArray(cachedTasks)) {
              const next = cachedTasks.map((task) => task.id === operation.recordId ? { ...remote, isPendingSync: false } : task);
              await putLocalRecord(userId, 'projectTasks', localProjectId, next);
            }
          }
        } else if (operation.entity === 'project' && operation.action === 'update-task') {
          const localProjectId = String(payload.projectId || '');
          const cachedTasks = await getLocalRecord<any[]>(userId, 'projectTasks', localProjectId);
          if (Array.isArray(cachedTasks)) {
            const next = cachedTasks.map((task) => task.id === operation.recordId ? { ...task, status: payload.status, isPendingSync: false } : task);
            await putLocalRecord(userId, 'projectTasks', localProjectId, next);
          }
        } else if (operation.entity === 'project' && operation.action === 'delete-task') {
          const localProjectId = String(payload.projectId || '');
          const cachedTasks = await getLocalRecord<any[]>(userId, 'projectTasks', localProjectId);
          if (Array.isArray(cachedTasks)) {
            await putLocalRecord(userId, 'projectTasks', localProjectId, cachedTasks.filter((task) => task.id !== operation.recordId));
          }
        } else if (operation.entity === 'project' && operation.action === 'delete-project') {
          const cachedProjects = await getLocalRecord<any[]>(userId, 'projects', 'all');
          if (Array.isArray(cachedProjects)) {
            await putLocalRecord(userId, 'projects', 'all', cachedProjects.filter((project) => project.id !== operation.recordId));
          }
          await deleteLocalRecord(userId, 'projectTasks', String(payload.projectId || operation.recordId));
        } else if (operation.entity === 'cbt' && operation.action === 'grade-attempt') {
          const attempt = await getLocalRecord<any>(userId, 'cbtAttempts', operation.recordId);
          if (attempt) {
            await putLocalRecord(userId, 'cbtAttempts', operation.recordId, {
              ...attempt, syncStatus: 'synced', cloudSyncedAt: new Date().toISOString(),
            });
          }
        }
        await completeOfflineOperation(userId, operation.operationId); synced += 1; publishOfflineSyncSnapshot({ phase: "syncing", percent: total ? Math.min(30, 5 + Math.round((synced / total) * 25)) : 8, completed: synced, total, remaining: Math.max(0, total - synced), stage: "Uploading saved changes" });
      } else await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: 'HTTP ' + response.status });
    } catch (error) {
      await updateOfflineOperation(userId, operation.operationId, { status: 'pending', attempts: operation.attempts + 1, lastError: error instanceof Error ? error.message : 'Network unavailable' });
      break;
    }
  }
  const remaining = (await getPendingOfflineOperations(userId)).length;
  publishOfflineSyncSnapshot({
    phase: remaining ? "waiting" : "syncing",
    percent: remaining ? 30 : 32,
    completed: synced, total: Math.max(total, synced), remaining,
    stage: remaining ? "Some saved changes are waiting to upload" : "Saved changes uploaded; downloading your latest data",
  });
  if (synced) window.dispatchEvent(new CustomEvent('lenory:offline-sync-complete', { detail: { synced, remaining, entities: ['memory', 'project', 'knowledge-base', 'live-session', 'cbt'] } }));
  return { synced, remaining };
}