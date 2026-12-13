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
  for (const operation of queue) {
    const operationId = String(operation.id || ("project-" + crypto.randomUUID()));
    if (operation.type === "create-project") {
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "create-project",
        recordId: String(operation.localProjectId), payload: { name: operation.name, description: operation.description || "" },
      });
    } else if (operation.type === "create-task") {
      await enqueueOfflineOperation({
        userId, operationId, entity: "project", action: "create-task",
        recordId: String(operation.localTaskId), payload: { projectId: operation.projectId, title: operation.title, status: operation.status || "pending" },
      });
    }
  }
  localStorage.removeItem(queueKey);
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

async function fetchOfflineJson(path: string, token: string): Promise<any | null> {
  try {
    const response = await fetch(path, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      console.warn("[LENORY offline] Cloud download failed:", path, "HTTP", response.status);
      return null;
    }
    return await response.json();
  } catch (error) {
    console.warn("[LENORY offline] Cloud download request failed:", path, error);
    return null;
  }
}

/**
 * Warm the user's commonly needed records while online. This is read-only:
 * it never overwrites local edits or sends mutations to the server.
 * Successful results flow through the QueryClient subscription into IndexedDB.
 */
async function preloadOfflineData(queryClient: QueryClient, userId: string) {
  if (!navigator.onLine) return;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id || session.user.id !== userId) return;
  const token = session.access_token || "";
  publishOfflineSyncSnapshot({ phase: "syncing", percent: 2, completed: 0, total: 0, remaining: 0, stage: "Checking your saved changes" });
  await migrateLegacyProjectQueue(userId);
  await syncOfflineOperations(userId, token);

  const [sessionsRaw, foldersRaw, projectsRaw, history, analytics, facts, profile, imageHistory] = await Promise.all([
    fetchOfflineJson("/api/chat/sessions", token),
    fetchOfflineJson("/api/kb/folders", token),
    fetchOfflineJson("/api/projects", token),
    fetchOfflineJson("/api/cbt/history", token),
    fetchOfflineJson("/api/cbt/analytics", token),
    fetchOfflineJson("/api/memory/facts", token),
    fetchOfflineJson("/api/memory/profile", token),
    fetchOfflineJson("/api/images/history", token),
  ]);

  const sessions = Array.isArray(sessionsRaw) ? sessionsRaw : [];
  const folders = Array.isArray(foldersRaw) ? foldersRaw : [];
  const projects = Array.isArray(projectsRaw) ? projectsRaw : [];
  const generatedImages = Array.isArray(imageHistory?.images) ? imageHistory.images : [];
  let downloadFailures = [sessionsRaw, foldersRaw, projectsRaw, history, analytics, facts, profile, imageHistory].filter((value) => value === null).length;
  let downloadCompleted = 0;
  let downloadTotal = Math.max(1, sessions.length + generatedImages.length + folders.length + projects.length);
  let lastPercent = 42;
  const reportDownload = (stage: string, amount = 1) => {
    downloadCompleted += amount;
    lastPercent = Math.max(lastPercent, Math.min(95, 42 + Math.floor((downloadCompleted / downloadTotal) * 53)));
    publishOfflineSyncSnapshot({
      phase: "syncing", percent: lastPercent, completed: downloadCompleted,
      total: downloadTotal, remaining: Math.max(0, downloadTotal - downloadCompleted),
      stage,
    });
  };
  publishOfflineSyncSnapshot({ phase: "syncing", percent: 42, completed: 0, total: downloadTotal, remaining: downloadTotal, stage: "Downloading your chat, notes and learning data" });

  if (sessionsRaw !== null) queryClient.setQueryData(["/api/chat/sessions"], sessions);
  if (foldersRaw !== null) queryClient.setQueryData(["/api/kb/folders"], folders);
  const localAttempts = await getLocalRecords<any>(userId, "cbtAttempts");
  const localHistory = localAttempts.map((row) => ({ ...row.value, id: row.id }));
  if (history !== null || localHistory.length) {
    const cloudHistory = Array.isArray(history) ? history : [];
    const mergedHistory = [...cloudHistory, ...localHistory.filter((attempt: any) =>
      !cloudHistory.some((remote: any) => String(remote.sessionId || remote.session_id || remote.id) === String(attempt.sessionId || attempt.id))
    )];
    queryClient.setQueryData(["/api/cbt/history"], mergedHistory);
  }
  if (analytics !== null) queryClient.setQueryData(["/api/cbt/analytics"], analytics);
  if (facts !== null) queryClient.setQueryData(["/api/memory/facts"], facts);
  if (profile !== null) queryClient.setQueryData(["/api/memory/profile"], profile);

  // Fetch recent chat history for every cached session, not just the one opened.
  for (let i = 0; i < sessions.length; i += 4) {
    await Promise.all(sessions.slice(i, i + 4).map(async (sessionRecord: any) => {
      if (!sessionRecord?.id) { reportDownload("Preparing your chat history"); return; }
      const messages = await fetchOfflineJson(
        "/api/chat/messages?sessionId=" + encodeURIComponent(sessionRecord.id),
        token,
      );
      if (Array.isArray(messages)) {
        messages.sort((a: any, b: any) =>
          new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
        );
        queryClient.setQueryData(["/api/chat/messages", sessionRecord.id], messages);
      } else {
        downloadFailures += 1;
      }
      reportDownload("Saving your AI chat history");
    }));
  }

  // Cache real generated image bytes, not just image-history metadata or remote URLs.
  if (imageHistory !== null) queryClient.setQueryData(["/api/images/history"], { images: generatedImages });
  for (let i = 0; i < generatedImages.length; i += 3) {
    await Promise.all(generatedImages.slice(i, i + 3).map(async (image: any) => {
      if (!image?.id || !image?.imageUrl) { reportDownload("Checking saved images"); return; }
      try {
        if (await getOfflineBlob(userId, "generated-image-" + image.id)) return;
        const response = await fetch(image.imageUrl, { mode: "cors", credentials: "omit", cache: "no-store" });
        if (!response.ok) { downloadFailures += 1; return; }
        const blob = await response.blob();
        if (!blob.type.startsWith("image/") || blob.size > 20 * 1024 * 1024) { downloadFailures += 1; return; }
        await putOfflineBlob(userId, "generated-image-" + image.id, blob, {
          prompt: image.prompt || "", createdAt: image.createdAt || "", sourceUrl: image.imageUrl,
          mimeType: blob.type, size: blob.size,
        });
      } catch (error) {
        downloadFailures += 1;
        console.warn("[LENORY offline] Generated image binary cache failed:", image.id, error);
      } finally {
        reportDownload("Saving your generated images");
      }
    }));
  }

  // Cache every folder's file metadata and extracted text, even if unopened.
  for (let i = 0; i < folders.length; i += 3) {
    await Promise.all(folders.slice(i, i + 3).map(async (folder: any) => {
      if (!folder?.id) { reportDownload("Checking your Knowledge Base"); return; }
      const detail = await fetchOfflineJson("/api/kb/folders/" + encodeURIComponent(folder.id), token);
      if (detail === null) { downloadFailures += 1; reportDownload("Checking your Knowledge Base"); return; }
      const files = Array.isArray(detail) ? detail : (Array.isArray(detail.files) ? detail.files : []);
      downloadTotal += files.length;
      // Keep extracted contents locally, not only their cloud URL.
      const offlineFiles = await Promise.all(files.map(async (file: any) => {
        let enriched = file;
        const textLike = String(file?.file_type || "").toLowerCase() === "text" || String(file?.file_type || "").toLowerCase() === "url" || String(file?.mime_type || "").startsWith("text/");
        if (!file?.extracted_text && file?.full_text_url && file?.id && textLike) {
          try {
            const response = await fetch(file.full_text_url, { cache: "no-store" });
            if (response.ok) {
              const textContent = await response.text();
              if (textContent.length <= 5 * 1024 * 1024) {
                await putOfflineBlob(userId, "kb-text-" + file.id, new Blob([textContent], { type: "text/plain;charset=utf-8" }), { name: file.name || "document.txt", mimeType: "text/plain", source: "knowledge-base-extracted-text" });
                enriched = { ...enriched, extracted_text: textContent };
              } else downloadFailures += 1;
            } else downloadFailures += 1;
          } catch { downloadFailures += 1; }
        }
        // full_text_url may point to extracted text rather than the uploaded binary.
        const originalUrl = file?.original_url || file?.file_url || file?.download_url || file?.url || file?.storage_url || null;
        if (file?.id && originalUrl && !await getOfflineBlob(userId, "kb-file-" + file.id)) {
          try {
            const response = await fetch(originalUrl, { headers: token ? { Authorization: "Bearer " + token } : {}, cache: "no-store" });
            if (response.ok) {
              const announcedSize = Number(response.headers.get("content-length") || file.file_size || 0);
              const maxOriginalBytes = 80 * 1024 * 1024;
              if (announcedSize <= maxOriginalBytes && await hasOfflineStorageRoom(announcedSize)) {
                const blob = await response.blob();
                if (blob.size <= maxOriginalBytes && await hasOfflineStorageRoom(blob.size)) {
                  await putOfflineBlob(userId, "kb-file-" + file.id, blob, { name: file.name, mimeType: file.mime_type || blob.type, source: "knowledge-base-original", size: blob.size });
                  enriched = { ...enriched, offlineBlobId: "kb-file-" + file.id };
                } else downloadFailures += 1;
              } else downloadFailures += 1;
            } else downloadFailures += 1;
          } catch { downloadFailures += 1; }
        }
        return enriched;
      }));
      queryClient.setQueryData(["/api/kb/folders", folder.id, "files"], offlineFiles);
      reportDownload("Saving Knowledge Base files", files.length + 1);
    }));
  }

  // Keep Project Workspace snapshots in the shared Dexie database.
  if (projectsRaw !== null) {
    const cached = (await getLocalRecord<any[]>(userId, "projects", "all")) || [];
    const pendingLocal = cached.filter((project: any) => project?.isPendingSync);
    const merged = [...projects, ...pendingLocal.filter((local: any) => !projects.some((remote: any) => remote.id === local.id))];
    await putLocalRecord(userId, "projects", "all", merged);
  }
  for (let i = 0; i < projects.length; i += 3) {
    await Promise.all(projects.slice(i, i + 3).map(async (project: any) => {
      if (!project?.id) { reportDownload("Checking your Project Workspace"); return; }
      const tasks = await fetchOfflineJson("/api/projects/" + encodeURIComponent(project.id) + "/tasks", token);
      if (!Array.isArray(tasks)) { downloadFailures += 1; reportDownload("Waiting to download your projects"); return; }
      const cached = (await getLocalRecord<any[]>(userId, "projectTasks", project.id)) || [];
      const pendingLocal = cached.filter((task: any) => task?.isPendingSync);
      const merged = [...tasks, ...pendingLocal.filter((local: any) => !tasks.some((remote: any) => remote.id === local.id))];
      await putLocalRecord(userId, "projectTasks", project.id, merged);
      reportDownload("Saving your Project Workspace");
    }));
  }

  const pendingAfterDownload = await getPendingOfflineOperations(userId);
  if (pendingAfterDownload.length === 0 && downloadFailures === 0 && navigator.onLine) {
    publishOfflineSyncSnapshot({ phase: "complete", percent: 100, completed: downloadTotal, total: downloadTotal, remaining: 0, stage: "Everything is up to date" });
  } else {
    const remaining = pendingAfterDownload.length + downloadFailures;
    publishOfflineSyncSnapshot({
      phase: navigator.onLine ? "waiting" : "offline",
      percent: Math.min(99, lastPercent), completed: downloadCompleted, total: downloadTotal,
      remaining, stage: pendingAfterDownload.length
        ? pendingAfterDownload.length + " saved change(s) still waiting to upload"
        : downloadFailures + " item(s) could not be downloaded yet",
      error: navigator.onLine ? "Check your internet connection or available device storage. LENORY will try again." : undefined,
    });
  }

  console.info("[LENORY offline] Background cache warm-up completed", {
    chatSessions: sessions.length,
    knowledgeFolders: folders.length,
    projects: projects.length,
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
