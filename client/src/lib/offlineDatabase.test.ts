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
  deleteOfflineBlob,
  claimOfflineOperation,
  putLocalRecord,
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

test("persists final audio Blob with MIME, size, duration and session metadata", async () => {
  const audio = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], { type: "audio/webm;codecs=opus" });
  const sessionId = "rec_test_audio_1";
  await putOfflineBlob("user-audio", "live-recording-" + sessionId, audio, {
    userId: "user-audio",
    notebookId: "nb-1",
    topicId: "topic-1",
    pageId: sessionId,
    sessionId,
    draftSessionId: sessionId,
    role: "lecture_recording",
    source: "live-session-recorder",
    name: "Lecture recording",
    mimeType: audio.type,
    size: audio.size,
    duration: 42,
    durationSec: 42,
    savedAt: Date.now(),
  });

  const saved = await getOfflineBlob("user-audio", "live-recording-" + sessionId);
  assert.ok(saved);
  assert.equal(saved.blob.type, "audio/webm;codecs=opus");
  assert.equal(saved.blob.size, 8);
  assert.equal(saved.metadata.duration, 42);
  assert.equal(saved.metadata.role, "lecture_recording");
  assert.equal(saved.metadata.sessionId, sessionId);

  // Blob URL can be created for offline playback
  const url = URL.createObjectURL(saved.blob);
  assert.ok(url.startsWith("blob:"));
  URL.revokeObjectURL(url);
});

test("second recording does not overwrite the first", async () => {
  const a = new Blob(["audio-one"], { type: "audio/webm" });
  const b = new Blob(["audio-two-longer"], { type: "audio/webm" });
  await putOfflineBlob("user-multi", "live-recording-rec_1", a, {
    sessionId: "rec_1", role: "lecture_recording", size: a.size, duration: 10,
  });
  await putOfflineBlob("user-multi", "live-recording-rec_2", b, {
    sessionId: "rec_2", role: "lecture_recording", size: b.size, duration: 20,
  });

  const first = await getOfflineBlob("user-multi", "live-recording-rec_1");
  const second = await getOfflineBlob("user-multi", "live-recording-rec_2");
  assert.ok(first && second);
  assert.equal(await first.blob.text(), "audio-one");
  assert.equal(await second.blob.text(), "audio-two-longer");
  assert.equal(first.metadata.duration, 10);
  assert.equal(second.metadata.duration, 20);

  const all = await getOfflineBlobs("user-multi");
  const recordings = all.filter((x) => String(x.metadata.role).includes("recording"));
  assert.equal(recordings.length, 2);
});

test("multiple board photos for one session remain independently available", async () => {
  const session = "rec_photos_1";
  for (let i = 1; i <= 5; i++) {
    const photo = new Blob([`photo-bytes-${i}`], { type: "image/jpeg" });
    await putOfflineBlob("user-photos", `live-photo-${session}-${i}`, photo, {
      sessionId: session,
      pageId: session,
      draftSessionId: session,
      role: "board_photo",
      mimeType: "image/jpeg",
      name: `board-photo-${i}.jpg`,
      source: "live-session-camera",
    });
  }
  // Starting another session must not delete previous photos
  await putOfflineBlob("user-photos", "live-recording-rec_other", new Blob(["x"], { type: "audio/webm" }), {
    sessionId: "rec_other", role: "lecture_recording",
  });

  const all = await getOfflineBlobs("user-photos");
  const photos = all.filter((x) => x.metadata.role === "board_photo");
  assert.equal(photos.length, 5);
  for (let i = 1; i <= 5; i++) {
    const row = await getOfflineBlob("user-photos", `live-photo-${session}-${i}`);
    assert.ok(row);
    assert.equal(await row.blob.text(), `photo-bytes-${i}`);
    assert.equal(row.metadata.sessionId, session);
  }
});

test("audio and photos with the same session ID can be grouped together", async () => {
  const session = "rec_group_1";
  await putOfflineBlob("user-group", "live-recording-" + session, new Blob(["a"], { type: "audio/webm" }), {
    sessionId: session, pageId: session, role: "lecture_recording", duration: 15,
  });
  await putOfflineBlob("user-group", `live-photo-${session}-1`, new Blob(["p"], { type: "image/jpeg" }), {
    sessionId: session, pageId: session, role: "board_photo",
  });
  await putOfflineBlob("user-group", `live-photo-${session}-2`, new Blob(["q"], { type: "image/jpeg" }), {
    sessionId: session, pageId: session, role: "board_photo",
  });

  const all = await getOfflineBlobs("user-group");
  const grouped = all.filter((x) => String(x.metadata.sessionId || x.metadata.pageId) === session);
  assert.equal(grouped.length, 3);
  assert.equal(grouped.filter((x) => x.metadata.role === "lecture_recording").length, 1);
  assert.equal(grouped.filter((x) => x.metadata.role === "board_photo").length, 2);
});

test("legacy records without modern role fields still surface as media", async () => {
  // Simulate older metadata shape that only had mimeType / name
  await putOfflineBlob("user-legacy", "legacy-audio-1", new Blob(["legacy"], { type: "audio/webm" }), {
    name: "Old lecture", mimeType: "audio/webm",
  });
  await putOfflineBlob("user-legacy", "legacy-photo-1", new Blob(["img"], { type: "image/jpeg" }), {
    name: "Old board", mimeType: "image/jpeg",
  });
  const all = await getOfflineBlobs("user-legacy");
  assert.equal(all.length, 2);
  const byMimeAudio = all.find((x) => String(x.blob.type || x.metadata.mimeType).startsWith("audio/"));
  const byMimeImage = all.find((x) => String(x.blob.type || x.metadata.mimeType).startsWith("image/"));
  assert.ok(byMimeAudio);
  assert.ok(byMimeImage);
});

test("deleting one media item does not remove others in the same session", async () => {
  const session = "rec_del_1";
  await putOfflineBlob("user-del", "live-recording-" + session, new Blob(["a"], { type: "audio/webm" }), {
    sessionId: session, role: "lecture_recording",
  });
  await putOfflineBlob("user-del", `live-photo-${session}-1`, new Blob(["p"], { type: "image/jpeg" }), {
    sessionId: session, role: "board_photo",
  });
  await deleteOfflineBlob("user-del", `live-photo-${session}-1`);
  const remaining = await getOfflineBlobs("user-del");
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, "live-recording-" + session);
});

test("keeps local records isolated between accounts on the same device", async () => {
  await putLocalRecord("account-a", "notes", "shared-id", { title: "Account A note" });
  await putLocalRecord("account-b", "notes", "shared-id", { title: "Account B note" });

  assert.deepEqual(await getLocalRecord("account-a", "notes", "shared-id"), { title: "Account A note" });
  assert.deepEqual(await getLocalRecord("account-b", "notes", "shared-id"), { title: "Account B note" });
  assert.deepEqual(await getLocalRecord("account-c", "notes", "shared-id"), null);
});

test("claims outbox operations atomically and recovers only expired sync leases", async () => {
  await enqueueOfflineOperation({
    userId: "claim-user", operationId: "claim-op", entity: "generic", action: "update",
    recordId: "record-1", payload: { url: "/api/test", method: "PATCH", body: { value: 1 } },
  });

  const claims = await Promise.all([
    claimOfflineOperation("claim-user", "claim-op"),
    claimOfflineOperation("claim-user", "claim-op"),
  ]);
  assert.equal(claims.filter(Boolean).length, 1, "only one concurrent tab may claim an operation");
  assert.equal((await getPendingOfflineOperations("claim-user")).length, 0, "an active lease must not be reset by another sync scan");

  // Simulate a tab that crashed long ago. The five-minute lease should expire.
  const { updateOfflineOperation } = await import("./offlineDatabase");
  await updateOfflineOperation("claim-user", "claim-op", {
    status: "syncing",
    syncStartedAt: Date.now() - 6 * 60 * 1000,
  });
  const recovered = await getPendingOfflineOperations("claim-user");
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].status, "pending");
  const staleClaims = await Promise.all([
    claimOfflineOperation("claim-user", "claim-op"),
    claimOfflineOperation("claim-user", "claim-op"),
  ]);
  assert.equal(staleClaims.filter(Boolean).length, 1, "only one tab may recover and claim an expired lease");
  assert.equal((await getPendingOfflineOperations("claim-user")).length, 0);
});
