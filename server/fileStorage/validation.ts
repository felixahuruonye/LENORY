import path from "path";
import { FileStorageError } from "./types";

/** Default max upload size aligned with existing KB limits (80 MB). */
export const DEFAULT_MAX_UPLOAD_BYTES = 80 * 1024 * 1024;

const BLOCKED_EXTENSIONS = new Set([
  "exe", "bat", "cmd", "com", "msi", "scr", "pif", "vbs", "js", "jse", "wsf", "sh",
]);

/** Allow-list of common educational / media types used by LENORY. */
const ALLOWED_MIME_PREFIXES = [
  "image/",
  "audio/",
  "video/",
  "text/",
  "application/pdf",
  "application/json",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.openxmlformats",
  "application/vnd.ms-",
  "application/octet-stream",
];

export function sanitizeFilename(originalName: string): string {
  const base = path.basename(String(originalName || "file")).replace(/[^\w.\-]+/g, "_").slice(0, 120);
  if (!base || base === "." || base === "..") {
    throw new FileStorageError("Invalid filename", "INVALID_NAME");
  }
  if (base.includes("..") || base.includes("/") || base.includes("\\")) {
    throw new FileStorageError("Path traversal rejected", "INVALID_NAME", 400);
  }
  return base;
}

export function assertSafeStorageKey(key: string): void {
  if (!key || key.includes("..") || key.startsWith("/") || key.includes("\\")) {
    throw new FileStorageError("Unsafe storage key", "INVALID_NAME", 400);
  }
  if (key.length > 512) {
    throw new FileStorageError("Storage key too long", "INVALID_NAME", 400);
  }
}

export function validateMimeAndExtension(contentType: string, originalName: string): void {
  const mime = String(contentType || "application/octet-stream").toLowerCase();
  const allowed = ALLOWED_MIME_PREFIXES.some((p) => (p.endsWith("/") ? mime.startsWith(p) : mime === p || mime.startsWith(p)));
  if (!allowed) {
    throw new FileStorageError(`Unsupported content type: ${mime}`, "INVALID_TYPE", 415);
  }
  const ext = (originalName.includes(".") ? originalName.split(".").pop() : "")?.toLowerCase() || "";
  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    throw new FileStorageError(`File extension .${ext} is not allowed`, "INVALID_TYPE", 415);
  }
}

export function assertFileSize(sizeBytes: number, maxBytes = DEFAULT_MAX_UPLOAD_BYTES): void {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) {
    throw new FileStorageError("Invalid file size", "VALIDATION");
  }
  if (sizeBytes > maxBytes) {
    throw new FileStorageError(`File exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB`, "TOO_LARGE", 413);
  }
}

/** Build a deterministic, user-scoped object key. */
export function buildObjectKey(opts: {
  ownerUserId: string;
  namespace: string;
  originalName: string;
  stableKey?: string;
}): string {
  const safeUser = String(opts.ownerUserId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  const safeNs = String(opts.namespace).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "default";
  if (!safeUser) throw new FileStorageError("Missing owner", "VALIDATION");
  const safeName = sanitizeFilename(opts.originalName);
  const ext = safeName.includes(".") ? safeName.split(".").pop() : "bin";
  const stable = String(opts.stableKey || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
  if (stable) {
    const key = `${safeUser}/${safeNs}/offline-${stable}.${ext}`;
    assertSafeStorageKey(key);
    return key;
  }
  const key = `${safeUser}/${safeNs}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  assertSafeStorageKey(key);
  return key;
}

/** Keys must be under the owner's prefix for private access checks. */
export function assertKeyOwnedByUser(key: string, ownerUserId: string): void {
  const safeUser = String(ownerUserId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safeUser || !key.startsWith(`${safeUser}/`)) {
    throw new FileStorageError("Forbidden", "FORBIDDEN", 403);
  }
}
