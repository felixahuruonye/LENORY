import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeFilename,
  assertSafeStorageKey,
  validateMimeAndExtension,
  assertFileSize,
  buildObjectKey,
  assertKeyOwnedByUser,
} from "./validation";
import { FileStorageError } from "./types";

describe("actual file-storage validation implementation", () => {
  it("sanitizes filenames and rejects traversal", () => {
    assert.equal(sanitizeFilename("lecture notes.pdf"), "lecture_notes.pdf");
    assert.throws(() => sanitizeFilename("../secret.pdf"), FileStorageError);
    assert.throws(() => assertSafeStorageKey("../secret.pdf"), FileStorageError);
    assert.throws(() => assertSafeStorageKey("user\\\\secret.pdf"), FileStorageError);
  });

  it("accepts supported document/image types and rejects executable types", () => {
    validateMimeAndExtension("application/pdf", "lecture.pdf");
    validateMimeAndExtension("image/jpeg", "board.jpg");
    assert.throws(() => validateMimeAndExtension("application/x-msdownload", "payload.exe"), FileStorageError);
    assert.throws(() => validateMimeAndExtension("application/pdf", "payload.exe"), FileStorageError);
  });

  it("enforces byte limits", () => {
    assertFileSize(1024, 2048);
    assert.throws(() => assertFileSize(2049, 2048), (error: unknown) =>
      error instanceof FileStorageError && error.code === "TOO_LARGE");
    assert.throws(() => assertFileSize(Number.NaN), FileStorageError);
  });

  it("creates deterministic owner-scoped keys for offline retries", () => {
    const first = buildObjectKey({
      ownerUserId: "user-123",
      namespace: "folder-456",
      originalName: "board photo.png",
      stableKey: "mutation-789",
    });
    const second = buildObjectKey({
      ownerUserId: "user-123",
      namespace: "folder-456",
      originalName: "board photo.png",
      stableKey: "mutation-789",
    });
    assert.equal(first, second);
    assert.match(first, /^user-123\\/folder-456\\/offline-mutation-789\\.png$/);
  });

  it("rejects cross-user access using the actual owner-prefix guard", () => {
    const key = buildObjectKey({
      ownerUserId: "owner-1",
      namespace: "folder-1",
      originalName: "notes.pdf",
    });
    assert.doesNotThrow(() => assertKeyOwnedByUser(key, "owner-1"));
    assert.throws(() => assertKeyOwnedByUser(key, "attacker-2"), (error: unknown) =>
      error instanceof FileStorageError && error.code === "FORBIDDEN");
  });
});
