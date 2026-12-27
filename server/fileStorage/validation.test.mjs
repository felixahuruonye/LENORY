import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "path";

const BLOCKED = new Set(["exe", "bat", "cmd", "sh", "vbs"]);
const ALLOWED_PREFIXES = ["image/", "audio/", "video/", "text/", "application/pdf", "application/json", "application/octet-stream", "application/vnd.openxmlformats", "application/msword", "application/zip"];

function sanitizeFilename(originalName) {
  const base = path.basename(String(originalName || "file")).replace(/[^\w.\-]+/g, "_").slice(0, 120);
  if (!base || base === "." || base === "..") throw new Error("INVALID_NAME");
  if (base.includes("..") || base.includes("/") || base.includes("\\")) throw new Error("INVALID_NAME");
  return base;
}
function assertSafeStorageKey(key) {
  if (!key || key.includes("..") || key.startsWith("/") || key.includes("\\")) throw new Error("INVALID_NAME");
}
function validateMimeAndExtension(contentType, originalName) {
  const mime = String(contentType || "").toLowerCase();
  const allowed = ALLOWED_PREFIXES.some((p) => (p.endsWith("/") ? mime.startsWith(p) : mime === p || mime.startsWith(p)));
  if (!allowed) throw new Error("INVALID_TYPE");
  const ext = (originalName.includes(".") ? originalName.split(".").pop() : "")?.toLowerCase() || "";
  if (ext && BLOCKED.has(ext)) throw new Error("INVALID_TYPE");
}
function buildObjectKey({ ownerUserId, namespace, originalName, stableKey }) {
  const safeUser = String(ownerUserId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  const safeNs = String(namespace).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "default";
  const safeName = sanitizeFilename(originalName);
  const ext = safeName.includes(".") ? safeName.split(".").pop() : "bin";
  const stable = String(stableKey || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
  const key = stable ? `${safeUser}/${safeNs}/offline-${stable}.${ext}` : `${safeUser}/${safeNs}/x.${ext}`;
  assertSafeStorageKey(key);
  return key;
}
function assertKeyOwnedByUser(key, ownerUserId) {
  const safeUser = String(ownerUserId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safeUser || !key.startsWith(`${safeUser}/`)) throw new Error("FORBIDDEN");
}
function resolveProvider(env) {
  const raw = String(env.FILE_STORAGE_PROVIDER || "supabase").toLowerCase();
  if (raw === "r2") {
    if (env.CLOUDFLARE_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET_NAME) return "r2";
    return "supabase";
  }
  return "supabase";
}

describe("file storage validation policy", () => {
  it("sanitizes and blocks traversal", () => {
    assert.equal(sanitizeFilename("a b.pdf"), "a_b.pdf");
    assert.throws(() => assertSafeStorageKey("../x"));
  });
  it("rejects bad types", () => {
    assert.throws(() => validateMimeAndExtension("application/x-msdownload", "x.exe"));
    validateMimeAndExtension("image/png", "x.png");
  });
  it("scopes keys to owner", () => {
    const key = buildObjectKey({ ownerUserId: "u1", namespace: "f1", originalName: "a.jpg", stableKey: "s1" });
    assert.match(key, /^u1\//);
    assert.throws(() => assertKeyOwnedByUser(key, "u2"));
    assertKeyOwnedByUser(key, "u1");
  });
  it("provider falls back without R2 env", () => {
    assert.equal(resolveProvider({}), "supabase");
    assert.equal(resolveProvider({ FILE_STORAGE_PROVIDER: "r2" }), "supabase");
    assert.equal(
      resolveProvider({
        FILE_STORAGE_PROVIDER: "r2",
        CLOUDFLARE_ACCOUNT_ID: "a",
        R2_ACCESS_KEY_ID: "k",
        R2_SECRET_ACCESS_KEY: "s",
        R2_BUCKET_NAME: "b",
      }),
      "r2",
    );
  });
  it("rejects unauthenticated cross-user access pattern", () => {
    const victimKey = "victim/folder/file.pdf";
    assert.throws(() => assertKeyOwnedByUser(victimKey, "attacker"));
  });
});
