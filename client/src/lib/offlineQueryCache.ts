import { dehydrate, hydrate, QueryClient } from "@tanstack/react-query";
import { publishOfflineSyncSnapshot } from "@/lib/offlineSyncStatus";
import { supabase } from "@/lib/supabase";
import { loadQueryRecords, saveQueryRecords, syncOfflineOperations, getPendingOfflineOperations, putOfflineBlob, getOfflineBlob, enqueueOfflineOperation, getLocalMeta, putLocalMeta, getLocalRecord, getLocalRecords, putLocalRecord } from "@/lib/offlineDatabase";

const LEGACY_DB_NAME = "lenory-offline-cache";
const LEGACY_STORE_NAME = "query-cache";
const CACHE_VERSION = 1;
const MAX_AGE = Number.POSITIVE_INFINITY; // Saved device data does not expire automatically.

type StoredCache = { userId: string; updatedAt: number; version: number; state: unknown };

/** Read the former cache database once so existing installations keep their saved sessions. */
async function readLegacyCache(userId: string): Promise<StoredCache | null> {
  if (typeof indexedDB === "undefined") return null;
  if (typeof indexedDB.databases === "function") {
    const known = await indexedDB.databases();
    if (!known.some((entry) => entry.name === LEGACY_DB_NAME)) return null;
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DB_NAME, CACHE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        request.result.createObjectStore(LEGACY_STORE_NAME, { keyPath: "userId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open legacy offline cache"));
  });
  return new Promise((resolve, reject) => {
    const request = db.transaction(LEGACY_STORE_NAME, "readonly").objectStore(LEGACY_STORE_NAME).get(userId);
    request.onsuccess = () => {
      const value = request.result as StoredCache | undefined;
      db.close();
      resolve(value && value.version === CACHE_VERSION && Date.now() - value.updatedAt <= MAX_AGE ? value : null);
    };
    request.onerror = () => { db.close(); reject(request.error); };
  });
}

async function readCache(userId: string): Promise<StoredCache | null> {
  const current = await getLocalMeta<StoredCache>(userId, "query-cache");
  if (current && current.version === CACHE_VERSION && Date.now() - current.updatedAt <= MAX_AGE) return current;
  const legacy = await readLegacyCache(userId).catch(() => null);
  if (legacy) await putLocalMeta(userId, "query-cache", legacy);
  return legacy;
}

async function writeCache(userId: string, state: unknown): Promise<void> {
  await putLocalMeta(userId, "query-cache", { userId, state, updatedAt: Date.now(), version: CACHE_VERSION } satisfies StoredCache);
}

/** Move the legacy project queue into the shared IndexedDB outbox exactly once. */
async function migrateLegacyProjectQueue(userId: string) {
  const queueKey = "lenory:pending-project-ops:" + userId;
  let queue: any[] = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(queueKey) || "[]");
    queue = Array.isArray(parsed) ? parsed : [];
  } catch { return; }
  if (!queue.length) return;
  const notMigrated: any[] = [];
  for (const operation of queue) {
    const operationId = String(operation.id || ("project-" + crypto.randomUUID()));
    if (operation.type === "create-project") {
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "create-project",
        recordId: String(operation.localProjectId || operation.projectId || operationId),
        payload: { name: operation.name, description: operation.description || "" },
      });
    } else if (operation.type === "create-task") {
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "create-task",
        recordId: String(operation.localTaskId || operation.taskId || operationId),
        payload: { projectId: operation.projectId, title: operation.title, status: operation.status || "pending" },
      });
    } else if (operation.type === "update-task") {
      const taskId = String(operation.taskId || operation.localTaskId || "");
      if (!taskId || !operation.projectId) { notMigrated.push(operation); continue; }
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "update-task",
        recordId: taskId,
        payload: { taskId, projectId: operation.projectId, status: operation.status },
      });
    } else if (operation.type === "delete-task") {
      const taskId = String(operation.taskId || operation.localTaskId || "");
      if (!taskId || !operation.projectId) { notMigrated.push(operation); continue; }
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "delete-task",
        recordId: taskId,
        payload: { taskId, projectId: operation.projectId },
      });
    } else if (operation.type === "delete-project") {
      const projectId = String(operation.projectId || operation.localProjectId || "");
      if (!projectId) { notMigrated.push(operation); continue; }
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "delete-project",
        recordId: projectId,
        payload: { projectId },
      });
    } else {
      // Never discard an older queue entry whose shape this version does not understand.
      notMigrated.push(operation);
    }
  }
  if (notMigrated.length) localStorage.setItem(queueKey, JSON.stringify(notMigrated));
  else localStorage.removeItem(queueKey);
}
async function hasOfflineStorageRoom(requiredBytes = 0): Promise<boolean> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate?.quota || typeof estimate.usage !== "number") return true;
    const safetyMargin = 8 * 1024 * 1024;
    return estimate.quota - estimate.usage >= requiredBytes + safetyMargin;
  } catch {
    return true;
  }
}

async function fetchWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 25000,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("LENORY request timed out", "TimeoutError")), timeoutMs);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    // Keep the abort timer active until the response body has been fully consumed.
    // Fetch resolves at headers; clearing the timer there leaves slow body transfers unbounded.
    return await consume(response);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOfflineJson(path: string, token: string): Promise<any | null> {
  try {
    return await fetchWithTimeout(path, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      credentials: "include",
      cache: "no-store",
    }, 25000, async (response) => {
      if (!response.ok) {
        console.warn("[LENORY offline] Cloud download failed:", path, "HTTP", response.status);
        return null;
      }
      return await response.json();
    });
  } catch (error) {
    console.warn("[LENORY offline] Cloud download request failed or timed out:", path, error);
    return null;
  }
}

/**
 * Warm the user's commonly needed records while online. This is read-only:
 * it never overwrites local edits or sends mutations to the server.
 * Successful results flow through the QueryClient subscription into IndexedDB.
 */
const preloadRuns = new Map<string, Promise<void>>();

function preloadOfflineData(queryClient: QueryClient, userId: string): Promise<void> {
  const active = preloadRuns.get(userId);
  if (active) return active;
  const run = runOfflinePreload(queryClient, userId).finally(() => {
    if (preloadRuns.get(userId) === run) preloadRuns.delete(userId);
  });
  preloadRuns.set(userId, run);
  return run;
}

async function runOfflinePreload(queryClient: QueryClient, userId: string): Promise<void> {
  if (!navigator.onLine) return;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id || session.user.id !== userId) return;
  const token = session.access_token || "";

  // navigator.onLine only describes the device's network interface. Confirm that
  // this Render-backed LENORY API is reachable before reporting cloud sync status.
  try {
    const cloudReady = await fetchWithTimeout("/api/health", {
      credentials: "include",
      cache: "no-store",
    }, 45000, async (response) => {
      if (!response.ok) return false;
      const health = await response.json().catch(() => null);
      return health?.ok === true;
    });
    if (!cloudReady) throw new Error("LENORY health check did not confirm the cloud service");
  } catch (error) {
    publishOfflineSyncSnapshot({
      phase: "waiting",
      percent: 0,
      completed: 0,
      total: 1,
      remaining: 1,
      stage: "LENORY cloud service is not reachable",
      error: "Your phone may still have internet for other apps. LENORY will retry its Render cloud connection; saved device data is not being deleted.",
    });
    console.warn("[LENORY offline] Render cloud health check failed:", error);
    window.setTimeout(() => {
      if (navigator.onLine) void preloadOfflineData(queryClient, userId).catch((retryError) => {
        console.warn("[LENORY offline] Cloud reconnect retry failed:", retryError);
      });
    }, 30000);
    return;
  }

  let downloadFailures = 0;
  let downloadCompleted = 0;
  let downloadTotal = 1;
  let lastPercent = 4;

  const publishProgress = (stage: string) => {
    lastPercent = Math.max(lastPercent, Math.min(95, 4 + Math.floor((downloadCompleted / Math.max(1, downloadTotal)) * 91)));
    publishOfflineSyncSnapshot({
      phase: navigator.onLine ? "syncing" : "offline",
      percent: lastPercent,
      completed: downloadCompleted,
      total: downloadTotal,
      remaining: Math.max(0, downloadTotal - downloadCompleted),
      stage,
    });
  };

  // A successful network response is not considered downloaded until this
  // awaited Dexie write completes. This is deliberately independent of the
  // debounced React Query subscription.
  const persistQueryKeys = async (keys: readonly (readonly unknown[])[]) => {
    const records = keys.flatMap((key) => {
      const query = queryClient.getQueryCache().find({ queryKey: key as any, exact: true });
      if (!query || query.state.status !== "success" || query.state.data === undefined) return [];
      return [{
        userId,
        queryHash: query.queryHash,
        queryKey: query.queryKey,
        data: query.state.data,
        updatedAt: query.state.dataUpdatedAt || Date.now(),
        schemaVersion: 3,
      }];
    });
    if (records.length) await saveQueryRecords(userId, records);
  };

  const setAndPersist = async (key: readonly unknown[], data: unknown) => {
    queryClient.setQueryData(key as any, data);
    await persistQueryKeys([key]);
    downloadCompleted += 1;
  };

  publishProgress("Checking your saved changes");
  await migrateLegacyProjectQueue(userId);
  await syncOfflineOperations(userId, token);

  // PRIORITY 1 — Chat sessions and their messages. Save the session list
  // immediately, then save each conversation as soon as its response arrives.
  publishProgress("Checking saved chats for new messages");
  const sessionsRaw = await fetchOfflineJson("/api/chat/sessions", token);
  const sessions = Array.isArray(sessionsRaw) ? sessionsRaw : [];
  if (sessionsRaw === null) downloadFailures += 1;
  else {
    downloadTotal += sessions.length + 1;
    await setAndPersist(["/api/chat/sessions"], sessions);
    publishProgress("Chat list checked and saved");
  }

  if (sessionsRaw !== null) {
    // Two concurrent conversations avoid flooding a slow mobile connection.
    const chatQueue = sessions.filter((item: any) => item?.id);
    let chatCursor = 0;
    const chatWorker = async () => {
      while (chatCursor < chatQueue.length && navigator.onLine) {
        const sessionRecord: any = chatQueue[chatCursor++];
        const messageKey = ["/api/chat/messages", sessionRecord.id] as const;
        const cachedMessages = queryClient.getQueryData<any[]>(messageKey as any);
        const hasLocalHistory = Array.isArray(cachedMessages);
        const lastCachedMessage = hasLocalHistory
          ? [...cachedMessages].filter((message: any) => message?.createdAt)
              .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
          : null;
        const cursor = lastCachedMessage?.createdAt
          ? new Date(lastCachedMessage.createdAt).toISOString()
          : "";
        const messageUrl = "/api/chat/messages?sessionId=" + encodeURIComponent(sessionRecord.id) +
          (cursor ? "&after=" + encodeURIComponent(cursor) : "");
        const downloadedMessages = await fetchOfflineJson(messageUrl, token);
        if (!Array.isArray(downloadedMessages)) { downloadFailures += 1; continue; }

        // First download gets the full history. Later runs request only messages
        // newer than the last locally saved message, then merge by stable message ID.
        const byId = new Map<string, any>();
        for (const message of [...(cachedMessages || []), ...downloadedMessages]) {
          const stableId = message?.id ? String(message.id) :
            [message?.sessionId || sessionRecord.id, message?.createdAt || "", message?.role || "", message?.content || ""].join("|");
          byId.set(stableId, message);
        }
        const mergedMessages = [...byId.values()].sort((a: any, b: any) =>
          new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
        );
        const changed = !hasLocalHistory || downloadedMessages.length > 0 || mergedMessages.length !== cachedMessages.length;
        if (changed) await setAndPersist(messageKey, mergedMessages);
        else downloadCompleted += 1;
        publishProgress(downloadedMessages.length
          ? "Saved new chat messages: " + String(sessionRecord.title || "conversation").slice(0, 40)
          : "Chat already saved: " + String(sessionRecord.title || "conversation").slice(0, 40));
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, chatQueue.length) }, () => chatWorker()));
  }

  const deferredOriginalFiles: Array<{ file: any; originalUrl: string }> = [];

  // PRIORITY 2 — Knowledge Base and note content. Folder metadata is durable
  // before any large file download begins. Each file's text/binary is saved
  // independently so a later failure cannot discard earlier completed files.
  publishProgress("Downloading Knowledge Base and notes");
  const foldersRaw = await fetchOfflineJson("/api/kb/folders", token);
  const folders = Array.isArray(foldersRaw) ? foldersRaw : [];
  if (foldersRaw === null) downloadFailures += 1;
  else {
    downloadTotal += folders.length + 1;
    await setAndPersist(["/api/kb/folders"], folders);
    publishProgress("Knowledge Base folders saved");
  }

  if (foldersRaw !== null) {
    for (const folder of folders) {
      if (!navigator.onLine) break;
      if (!folder?.id) { downloadFailures += 1; continue; }
      const detail = await fetchOfflineJson("/api/kb/folders/" + encodeURIComponent(folder.id), token);
      if (detail === null) { downloadFailures += 1; continue; }
      const files = Array.isArray(detail) ? detail : (Array.isArray(detail.files) ? detail.files : []);
      downloadTotal += files.length;
      const fileKey = ["/api/kb/folders", folder.id, "files"] as const;
      // Save all file metadata first, even if a binary download fails later.
      await setAndPersist(fileKey, files);
      publishProgress("Saving files in " + String(folder.name || "Knowledge Base folder").slice(0, 40));

      const offlineFiles = [...files];
      for (let index = 0; index < files.length; index += 1) {
        if (!navigator.onLine) break;
        const file: any = files[index];
        if (!file?.id) { downloadFailures += 1; continue; }
        let enriched = { ...file };
        const textLike =
          String(file.file_type || "").toLowerCase() === "text" ||
          String(file.file_type || "").toLowerCase() === "url" ||
          String(file.mime_type || "").startsWith("text/");

        if (!file.extracted_text && file.full_text_url && textLike && !await getOfflineBlob(userId, "kb-text-" + file.id)) {
          try {
            const textContent = await fetchWithTimeout(file.full_text_url, { cache: "no-store" }, 25000, async (response) => {
              if (!response.ok) return null;
              return await response.text();
            });
            if (textContent !== null) {
              if (textContent.length <= 5 * 1024 * 1024) {
                await putOfflineBlob(userId, "kb-text-" + file.id,
                  new Blob([textContent], { type: "text/plain;charset=utf-8" }),
                  { name: file.name || "document.txt", mimeType: "text/plain", source: "knowledge-base-extracted-text" });
                enriched = { ...enriched, extracted_text: textContent };
              } else downloadFailures += 1;
            } else downloadFailures += 1;
          } catch (error) {
            downloadFailures += 1;
            console.warn("[LENORY offline] Extracted note text download failed:", file.id, error);
          }
        }

        const originalUrl = file.original_url || file.file_url || file.download_url || file.url || file.storage_url || null;
        // Large original binaries are deferred until chat, notes, CBT, memory,
        // settings and project metadata are safely cached. Metadata remains local now.
        if (originalUrl && !await getOfflineBlob(userId, "kb-file-" + file.id)) {
          deferredOriginalFiles.push({ file: { ...file, folder_id: folder.id }, originalUrl });
        }

        offlineFiles[index] = enriched;
        // Persist the updated metadata after each individual file.
        queryClient.setQueryData(fileKey as any, [...offlineFiles]);
        await persistQueryKeys([fileKey]);
        downloadCompleted += 1;
        publishProgress("Saved Knowledge Base file: " + String(file.name || "file").slice(0, 44));
      }
    }
  }

  // PRIORITY 3 — CBT history and analytics. Preserve locally completed attempts
  // while refreshing cloud history.
  publishProgress("Downloading CBT records");
  const history = await fetchOfflineJson("/api/cbt/history", token);
  if (history === null) downloadFailures += 1;
  else {
    const localAttempts = await getLocalRecords<any>(userId, "cbtAttempts");
    const localHistory = localAttempts.map((row) => ({ ...row.value, id: row.id }));
    const cloudHistory = Array.isArray(history) ? history : [];
    const mergedHistory = [
      ...cloudHistory,
      ...localHistory.filter((attempt: any) =>
        !cloudHistory.some((remote: any) =>
          String(remote.sessionId || remote.session_id || remote.id) === String(attempt.sessionId || attempt.id)
        )
      ),
    ];
    await setAndPersist(["/api/cbt/history"], mergedHistory);
  }
  const analytics = await fetchOfflineJson("/api/cbt/analytics", token);
  if (analytics === null) downloadFailures += 1;
  else await setAndPersist(["/api/cbt/analytics"], analytics);
  publishProgress("CBT records saved");

  // PRIORITY 4 — Memory.
  publishProgress("Downloading your memory data");
  const facts = await fetchOfflineJson("/api/memory/facts", token);
  if (facts === null) downloadFailures += 1;
  else await setAndPersist(["/api/memory/facts"], facts);
  const profile = await fetchOfflineJson("/api/memory/profile", token);
  if (profile === null) downloadFailures += 1;
  else await setAndPersist(["/api/memory/profile"], profile);
  publishProgress("Memory data saved");

  // PRIORITY 5 — Settings/preferences. This endpoint is also used by the
  // existing offline settings outbox, so use the same resource and query key.
  publishProgress("Downloading your settings");
  const preferences = await fetchOfflineJson("/api/user/preferences", token);
  if (preferences === null) downloadFailures += 1;
  else await setAndPersist(["/api/user/preferences"], preferences);
  publishProgress("Settings saved");

  // Project Workspace snapshots are stored in the local records table.
  const projectsRaw = await fetchOfflineJson("/api/projects", token);
  const projects = Array.isArray(projectsRaw) ? projectsRaw : [];
  if (projectsRaw === null) downloadFailures += 1;
  else {
    const cached = (await getLocalRecord<any[]>(userId, "projects", "all")) || [];
    const pendingLocal = cached.filter((project: any) => project?.isPendingSync);
    const merged = [...projects, ...pendingLocal.filter((local: any) => !projects.some((remote: any) => remote.id === local.id))];
    await putLocalRecord(userId, "projects", "all", merged);
    downloadTotal += projects.length + 1;
    downloadCompleted += 1;
    publishProgress("Project Workspace list saved");
  }
  for (const project of projects) {
    if (!navigator.onLine) break;
    if (!project?.id) { downloadFailures += 1; continue; }
    const tasks = await fetchOfflineJson("/api/projects/" + encodeURIComponent(project.id) + "/tasks", token);
    if (!Array.isArray(tasks)) { downloadFailures += 1; continue; }
    const cached = (await getLocalRecord<any[]>(userId, "projectTasks", project.id)) || [];
    const pendingLocal = cached.filter((task: any) => task?.isPendingSync);
    const merged = [...tasks, ...pendingLocal.filter((local: any) => !tasks.some((remote: any) => remote.id === local.id))];
    await putLocalRecord(userId, "projectTasks", project.id, merged);
    downloadCompleted += 1;
    publishProgress("Saving Project Workspace tasks");
  }

  // Deferred original Knowledge Base binaries: never let a large PDF/video block
  // the higher-priority chat, notes text, CBT, memory, settings or project metadata.
  downloadTotal += deferredOriginalFiles.length;
  publishProgress("Downloading original Knowledge Base files");
  for (const item of deferredOriginalFiles) {
    if (!navigator.onLine) break;
    const file = item.file;
    try {
      const maxOriginalBytes = 80 * 1024 * 1024;
      const blob = await fetchWithTimeout(item.originalUrl, {
        headers: token ? { Authorization: "Bearer " + token } : {},
        cache: "no-store",
      }, 60000, async (response) => {
        if (!response.ok) throw new Error("HTTP " + response.status);
        const announcedSize = Number(response.headers.get("content-length") || file.file_size || 0);
        if (announcedSize > maxOriginalBytes || !await hasOfflineStorageRoom(announcedSize)) {
          throw new Error("File exceeds the offline storage limit or available device space");
        }
        return await response.blob();
      });
      if (blob.size > maxOriginalBytes || !await hasOfflineStorageRoom(blob.size)) {
        throw new Error("File exceeds the offline storage limit or available device space");
      }
      await putOfflineBlob(userId, "kb-file-" + file.id, blob, {
        name: file.name, mimeType: file.mime_type || blob.type,
        source: "knowledge-base-original", size: blob.size,
      });
      const fileKey = ["/api/kb/folders", file.folder_id || file.folderId, "files"];
      const cachedFiles = queryClient.getQueryData<any[]>(fileKey as any);
      if (Array.isArray(cachedFiles)) {
        queryClient.setQueryData(fileKey as any, cachedFiles.map((entry: any) =>
          entry.id === file.id ? { ...entry, offlineBlobId: "kb-file-" + file.id } : entry
        ));
        await persistQueryKeys([fileKey]);
      }
      downloadCompleted += 1;
      publishProgress("Saved original file: " + String(file.name || "file").slice(0, 44));
    } catch (error) {
      downloadFailures += 1;
      console.warn("[LENORY offline] Deferred original Knowledge Base file failed:", file.id, error);
    }
  }

  // PRIORITY 6 — Image history and image binaries deliberately run last.
  publishProgress("Downloading image history last");
  const imageHistory = await fetchOfflineJson("/api/images/history", token);
  if (imageHistory === null) downloadFailures += 1;
  const generatedImages = Array.isArray(imageHistory?.images) ? imageHistory.images : [];
  if (imageHistory !== null) {
    await setAndPersist(["/api/images/history"], { images: generatedImages });
    downloadTotal += generatedImages.length;
  }
  for (const image of generatedImages) {
    if (!navigator.onLine) break;
    if (!image?.id || !image?.imageUrl) { downloadFailures += 1; continue; }
    try {
      if (!await getOfflineBlob(userId, "generated-image-" + image.id)) {
        const blob = await fetchWithTimeout(image.imageUrl, { mode: "cors", credentials: "omit", cache: "no-store" }, 45000, async (response) => {
          if (!response.ok) throw new Error("Image download returned HTTP " + response.status);
          return await response.blob();
        });
        if (!blob.type.startsWith("image/") || blob.size > 20 * 1024 * 1024) {
          throw new Error("Image type or size is not supported for offline storage");
        }
        await putOfflineBlob(userId, "generated-image-" + image.id, blob, {
          prompt: image.prompt || "", createdAt: image.createdAt || "",
          sourceUrl: image.imageUrl, mimeType: blob.type, size: blob.size,
        });
      }
      downloadCompleted += 1;
      publishProgress("Saving generated images");
    } catch (error) {
      downloadFailures += 1;
      console.warn("[LENORY offline] Generated image binary cache failed:", image.id, error);
    }
  }

  const pendingAfterDownload = await getPendingOfflineOperations(userId);
  if (pendingAfterDownload.length === 0 && downloadFailures === 0 && navigator.onLine) {
    publishOfflineSyncSnapshot({
      phase: "complete", percent: 100, completed: downloadTotal,
      total: downloadTotal, remaining: 0, stage: "Everything is up to date",
    });
  } else {
    const remaining = pendingAfterDownload.length + downloadFailures;
    publishOfflineSyncSnapshot({
      phase: navigator.onLine ? "waiting" : "offline",
      percent: Math.min(99, lastPercent),
      completed: downloadCompleted,
      total: downloadTotal,
      remaining,
      stage: pendingAfterDownload.length
        ? pendingAfterDownload.length + " saved change(s) still waiting to upload"
        : downloadFailures + " item(s) could not be downloaded yet",
      error: navigator.onLine
        ? "Some data is still waiting. LENORY will retry without discarding completed local saves."
        : undefined,
    });
  }

  console.info("[LENORY offline] Incremental priority cache warm-up finished", {
    chatSessions: sessions.length,
    knowledgeFolders: folders.length,
    projects: projects.length,
    downloadFailures,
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
  let recordSaveTimer: ReturnType<typeof setTimeout> | undefined;
  let recordWriteQueue = Promise.resolve();

  const persistSuccessfulQueryRecords = () => {
    const userId = activeUserId;
    if (!userId || switchingUser) return;
    const records = queryClient.getQueryCache().getAll()
      .filter((query) => query.state.status === "success" && query.state.data !== undefined)
      .map((query) => ({ userId, queryHash: query.queryHash, queryKey: query.queryKey, data: query.state.data, updatedAt: query.state.dataUpdatedAt || Date.now(), schemaVersion: 1 }));
    if (!records.length) return;
    recordWriteQueue = recordWriteQueue.then(() => saveQueryRecords(userId, records)).catch((error) => {
      console.warn("[LENORY offline] Durable query record save failed:", error);
    });
  };

  const scheduleRecordSave = () => {
    if (!activeUserId || switchingUser) return;
    if (recordSaveTimer) clearTimeout(recordSaveTimer);
    recordSaveTimer = setTimeout(persistSuccessfulQueryRecords, 100);
  };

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
    persistSuccessfulQueryRecords();
  };

  const unsubscribeCache = queryClient.getQueryCache().subscribe(() => {
    scheduleSave();
    scheduleRecordSave();
  });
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
        console.warn("LENORY legacy offline cache could not be restored:", error);
      }
      try {
        const durableRecords = await loadQueryRecords(userId);
        if (activation !== activationVersion) return;
        for (const record of durableRecords) {
          const existing = queryClient.getQueryState(record.queryKey as any);
          if (!existing?.dataUpdatedAt || record.updatedAt > existing.dataUpdatedAt) {
            queryClient.setQueryData(record.queryKey as any, record.data, { updatedAt: record.updatedAt });
          }
        }
        console.info("[LENORY offline] Restored durable local query records:", durableRecords.length);
      } catch (error) {
        console.warn("LENORY durable local query records could not be restored:", error);
      }
    }
    if (activation !== activationVersion) return;
    switchingUser = false;
    scheduleSave();
    if (userId && navigator.onLine) {
      void preloadOfflineData(queryClient, userId).then(scheduleSave).catch((error) => {
        console.warn("LENORY background cache warm-up failed:", error);
      });
    }
  };

  // Attach auth listeners immediately, then restore the local account's
  // IndexedDB records without waiting for Supabase. getSession can stall on a
  // cold mobile launch (auth lock, storage contention, or a broken connection);
  // it must never be a prerequisite for showing data already on this device.
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      void activateUser(null);
    } else if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") && session?.user?.id) {
      void activateUser(session.user.id);
    }
  });

  let cachedUserId: string | null = null;
  try {
    const cachedProfile = JSON.parse(localStorage.getItem("lenory:offline-auth-profile") || "null");
    if (cachedProfile?.id) cachedUserId = String(cachedProfile.id);
  } catch {}
  if (cachedUserId) void activateUser(cachedUserId);

  // Validate/refresh the Supabase session in the background with a hard bound.
  // A timeout preserves the cached account and local database; it is not a sign-out.
  void Promise.race([
    supabase.auth.getSession(),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
  ]).then(async (result: any) => {
    const sessionUserId = result?.data?.session?.user?.id;
    if (sessionUserId) await activateUser(String(sessionUserId));
    else if (!cachedUserId && result) await activateUser(null);
  }).catch((error) => {
    console.warn("LENORY could not validate auth during startup; retaining local cache:", error);
  });

  const onReconnect = () => {
    if (activeUserId) {
      void preloadOfflineData(queryClient, activeUserId).then(scheduleSave).catch((error) => {
        console.warn("LENORY reconnect cache warm-up failed:", error);
      });
    }
  };
  window.addEventListener("online", onReconnect);

  return () => {
    subscription.unsubscribe();
    window.removeEventListener("online", onReconnect);
    unsubscribeCache();
    window.removeEventListener("pagehide", flush);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (saveTimer) clearTimeout(saveTimer);
    flush();
  };
}
