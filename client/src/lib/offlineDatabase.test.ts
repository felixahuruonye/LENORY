import "fake-indexeddb/auto";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import {
  getLocalRecord,
  getLocalRecords,
  getPendingOfflineOperations,
  getOfflineBlob,
  getOfflineBlobs,
  putOfflineBlob,
  loadQueryRecords,
  enqueueOfflineOperation,
} from "./offlineDatabase";

const DB_NAME = "lenory-local-first";

function openLegacyV2(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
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
      }
      if (!db.objectStoreNames.contains("blobs")) {
        const store = db.createObjectStore("blobs", { keyPath: ["userId", "id"] });
        store.createIndex("by-user", "userId", { unique: false });
      }
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: ["userId", "key"] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

after(async () => {
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
});

test("upgrades existing native IndexedDB v2 data in place and keeps it usable through Dexie", async () => {
  const legacy = await openLegacyV2();
  const tx = legacy.transaction(["queryRecords", "records", "outbox", "blobs"], "readwrite");
  tx.objectStore("queryRecords").put({
    userId: "user-a", queryHash: "chat-1", queryKey: ["/api/chat/sessions"],
    data: [{ id: "session-1" }], updatedAt: 100, schemaVersion: 2,
  });
  tx.objectStore("records").put({
    userId: "user-a", store: "kbFiles", id: "folder-1",
    value: [{ id: "file-1", name: "Lecture.pdf" }], updatedAt: 101, schemaVersion: 2,
  });
  tx.objectStore("outbox").put({
    userId: "user-a", operationId: "op-1", entity: "knowledge-base", action: "create-folder",
    recordId: "local-op-1", payload: { name: "Biology" }, createdAt: 102, attempts: 0, status: "pending",
  });
  tx.objectStore("blobs").put({
    userId: "user-a", id: "kb-file-file-1",
    blob: new Blob(["original-file"], { type: "text/plain" }),
    metadata: { name: "Lecture.txt" }, updatedAt: 103,
  });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  legacy.close();

  assert.deepEqual(await getLocalRecord("user-a", "kbFiles", "folder-1"), [
    { id: "file-1", name: "Lecture.pdf" },
  ]);
  assert.equal((await getLocalRecords("user-a", "kbFiles")).length, 1);
  assert.equal((await getPendingOfflineOperations("user-a")).length, 1);
  assert.equal((await loadQueryRecords("user-a")).length, 1);

  const savedBlob = await getOfflineBlob("user-a", "kb-file-file-1");
  assert.ok(savedBlob);
  assert.equal(await savedBlob.blob.text(), "original-file");
  assert.equal(savedBlob.metadata.name, "Lecture.txt");

  await enqueueOfflineOperation({
    userId: "user-a", operationId: "op-1", entity: "knowledge-base", action: "create-folder",
    recordId: "local-op-1", payload: { name: "Should not overwrite" },
  });
  const pending = await getPendingOfflineOperations("user-a");
  assert.equal(pending[0].payload && (pending[0].payload as { name: string }).name, "Biology");
});

test("stores a captured board photo Blob immediately and updates its page metadata", async () => {
  const original = new Blob(["board-photo-bytes"], { type: "image/jpeg" });
  await putOfflineBlob("user-photo", "live-photo-session-1", original, {
    notebookId: "notebook-1", topicId: "topic-1", pageId: "session-1", role: "board_photo",
    mimeType: "image/jpeg", source: "live-session-camera",
  });

  const galleryBeforeTopicSave = await getOfflineBlobs("user-photo");
  assert.equal(galleryBeforeTopicSave.length, 1);
  assert.equal(galleryBeforeTopicSave[0].metadata.role, "board_photo");
  assert.equal(await galleryBeforeTopicSave[0].blob.text(), "board-photo-bytes");

  await putOfflineBlob("user-photo", "live-photo-session-1", original, {
    ...galleryBeforeTopicSave[0].metadata, pageId: "page-saved-1", draftSessionId: undefined,
  });
  const saved = await getOfflineBlob("user-photo", "live-photo-session-1");
  assert.ok(saved);
  assert.equal(saved.metadata.pageId, "page-saved-1");
  assert.equal(await saved.blob.text(), "board-photo-bytes");
});
