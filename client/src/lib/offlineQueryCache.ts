import { dehydrate, hydrate, QueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { loadQueryRecords, saveQueryRecords, requestPersistentLocalStorage, syncOfflineOperations, putOfflineBlob } from "@/lib/offlineDatabase";

const DB_NAME = "lenory-offline-cache";
const STORE_NAME = "query-cache";
const CACHE_VERSION = 1;
const MAX_AGE = Number.POSITIVE_INFINITY; // Saved device data does not expire automatically.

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

type OfflineProjectOperation =
  | { id: string; type: "create-project"; localProjectId: string; name: string; description: string }
  | { id: string; type: "create-task"; projectId: string; localTaskId: string; title: string; status: string };

async function syncOfflineProjectOperations(userId: string, token: string) {
  const queueKey = "lenory:pending-project-ops:" + userId;
  const mapKey = "lenory:project-id-map:" + userId;
  let queue: OfflineProjectOperation[] = [];
  let idMap: Record<string, string> = {};
  try {
    queue = JSON.parse(localStorage.getItem(queueKey) || "[]");
    idMap = JSON.parse(localStorage.getItem(mapKey) || "{}");
    if (!Array.isArray(queue)) queue = [];
  } catch { return; }
  if (!queue.length) return;

  const pending: OfflineProjectOperation[] = [];
  for (const operation of queue) {
    try {
      if (operation.type === "create-project") {
        const response = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
          credentials: "include",
          body: JSON.stringify({ name: operation.name, description: operation.description }),
        });
        if (!response.ok) { pending.push(operation); continue; }
        const remote = await response.json();
        if (!remote?.id) { pending.push(operation); continue; }
        idMap[operation.localProjectId] = remote.id;
        try {
          const key = "lenory:projects:" + userId;
          const cached = JSON.parse(localStorage.getItem(key) || "[]");
          const next = (Array.isArray(cached) ? cached : []).map((project: any) =>
            project.id === operation.localProjectId ? { ...remote, isPendingSync: false } : project
          );
          localStorage.setItem(key, JSON.stringify(next));
        } catch {}
      } else if (operation.type === "create-task") {
        const remoteProjectId = idMap[operation.projectId] || operation.projectId;
        if (String(remoteProjectId).startsWith("local-")) { pending.push(operation); continue; }
        const response = await fetch("/api/projects/" + encodeURIComponent(remoteProjectId) + "/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
          credentials: "include",
          body: JSON.stringify({ title: operation.title, status: operation.status }),
        });
        if (!response.ok) { pending.push(operation); continue; }
        const remoteTask = await response.json();
        if (!remoteTask?.id) { pending.push(operation); continue; }
        idMap[operation.localTaskId] = remoteTask.id;
        try {
          const localKey = "lenory:project-tasks:" + userId + ":" + operation.projectId;
          const localTasks = JSON.parse(localStorage.getItem(localKey) || "[]");
          const merged = (Array.isArray(localTasks) ? localTasks : []).map((task: any) =>
            task.id === operation.localTaskId ? { ...remoteTask, isPendingSync: false } : task
          );
          localStorage.setItem(localKey, JSON.stringify(merged));
          const remoteKey = "lenory:project-tasks:" + userId + ":" + remoteProjectId;
          localStorage.setItem(remoteKey, JSON.stringify(merged));
        } catch {}
      }
    } catch {
      pending.push(operation);
    }
  }
  try {
    localStorage.setItem(queueKey, JSON.stringify(pending));
    localStorage.setItem(mapKey, JSON.stringify(idMap));
  } catch {}
  if (pending.length !== queue.length) {
    window.dispatchEvent(new CustomEvent("lenory:offline-sync-complete", {
      detail: { remaining: pending.length },
    }));
  }
}

async function fetchOfflineJson(path: string, token: string): Promise<any | null> {
  try {
    const response = await fetch(path, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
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
  await syncOfflineOperations(userId, token);
  await syncOfflineProjectOperations(userId, token);

  const [sessionsRaw, foldersRaw, projectsRaw, history, analytics, facts, profile] = await Promise.all([
    fetchOfflineJson("/api/chat/sessions", token),
    fetchOfflineJson("/api/kb/folders", token),
    fetchOfflineJson("/api/projects", token),
    fetchOfflineJson("/api/cbt/history", token),
    fetchOfflineJson("/api/cbt/analytics", token),
    fetchOfflineJson("/api/memory/facts", token),
    fetchOfflineJson("/api/memory/profile", token),
  ]);

  const sessions = Array.isArray(sessionsRaw) ? sessionsRaw.slice(0, 100) : [];
  const folders = Array.isArray(foldersRaw) ? foldersRaw.slice(0, 60) : [];
  const projects = Array.isArray(projectsRaw) ? projectsRaw.slice(0, 60) : [];

  if (sessionsRaw !== null) queryClient.setQueryData(["/api/chat/sessions"], sessions);
  if (foldersRaw !== null) queryClient.setQueryData(["/api/kb/folders"], folders);
  if (history !== null) queryClient.setQueryData(["/api/cbt/history"], history);
  if (analytics !== null) queryClient.setQueryData(["/api/cbt/analytics"], analytics);
  if (facts !== null) queryClient.setQueryData(["/api/memory/facts"], facts);
  if (profile !== null) queryClient.setQueryData(["/api/memory/profile"], profile);

  // Fetch recent chat history for every session, not just the one opened.
  for (let i = 0; i < sessions.length; i += 4) {
    await Promise.all(sessions.slice(i, i + 4).map(async (sessionRecord: any) => {
      if (!sessionRecord?.id) return;
      const messages = await fetchOfflineJson(
        "/api/chat/messages?sessionId=" + encodeURIComponent(sessionRecord.id),
        token,
      );
      if (Array.isArray(messages)) {
        messages.sort((a: any, b: any) =>
          new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
        );
        queryClient.setQueryData(["/api/chat/messages", sessionRecord.id], messages);
      }
    }));
  }

  // Cache every folder's file metadata and extracted text, even if unopened.
  for (let i = 0; i < folders.length; i += 3) {
    await Promise.all(folders.slice(i, i + 3).map(async (folder: any) => {
      if (!folder?.id) return;
      const detail = await fetchOfflineJson("/api/kb/folders/" + encodeURIComponent(folder.id), token);
      if (detail === null) return;
      const files = Array.isArray(detail) ? detail : (Array.isArray(detail.files) ? detail.files : []);
      // Keep extracted contents locally, not only their cloud URL.
      const offlineFiles = await Promise.all(files.map(async (file: any) => {
        if (file?.extracted_text || !file?.full_text_url || !file?.id) return file;
        try {
          const response = await fetch(file.full_text_url, { cache: "no-store" });
          if (!response.ok) return file;
          const textContent = await response.text();
          if (textContent.length > 5 * 1024 * 1024) return file;
          await putOfflineBlob(userId, "kb-text-" + file.id, new Blob([textContent], { type: "text/plain;charset=utf-8" }), { name: file.name || "document.txt", mimeType: "text/plain", source: "knowledge-base-extracted-text" });
          return { ...file, extracted_text: textContent };
        } catch { return file; }
      }));
      queryClient.setQueryData(["/api/kb/folders", folder.id, "files"], offlineFiles);
    }));
  }

  // Keep the legacy ProjectWorkspace local snapshots warm too.
  try {
    if (projectsRaw !== null) {
      const key = "lenory:projects:" + userId;
      const cached = JSON.parse(localStorage.getItem(key) || "[]");
      const pendingLocal = (Array.isArray(cached) ? cached : []).filter((project: any) => project?.isPendingSync);
      const merged = [...projects, ...pendingLocal.filter((local: any) => !projects.some((remote: any) => remote.id === local.id))];
      localStorage.setItem(key, JSON.stringify(merged));
    }
  } catch {}
  for (let i = 0; i < projects.length; i += 3) {
    await Promise.all(projects.slice(i, i + 3).map(async (project: any) => {
      if (!project?.id) return;
      const tasks = await fetchOfflineJson("/api/projects/" + encodeURIComponent(project.id) + "/tasks", token);
      if (!Array.isArray(tasks)) return;
      try {
        const key = "lenory:project-tasks:" + userId + ":" + project.id;
        const cached = JSON.parse(localStorage.getItem(key) || "[]");
        const pendingLocal = (Array.isArray(cached) ? cached : []).filter((task: any) => task?.isPendingSync);
        const merged = [...tasks, ...pendingLocal.filter((local: any) => !tasks.some((remote: any) => remote.id === local.id))];
        localStorage.setItem(key, JSON.stringify(merged));
      } catch {}
    }));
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
