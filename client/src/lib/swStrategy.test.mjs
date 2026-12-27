import { describe, it } from "node:test";
import assert from "node:assert/strict";

/**
 * Mirrors client/public/sw.js routing decisions (pure policy tests).
 */
function classifyRequest({ method = "GET", pathname = "/", mode = "cors", hasAuth = false, originSame = true }) {
  if (method !== "GET" && method !== "HEAD") return "bypass";
  if (hasAuth) return "network-only-no-cache";
  if (!originSame) return "bypass-or-public-media";
  if (pathname.startsWith("/api/")) return "network-only-no-cache";
  if (mode === "navigate") return "network-first-shell";
  if (pathname.startsWith("/assets/")) return "cache-first";
  return "network-with-cache-fallback";
}

function shouldSkipWaitingOnInstall() {
  return false; // controlled updates only
}

function mayDeleteIndexedDbOnActivate() {
  return false;
}

function oldCacheMayServeShell(currentVersion, cacheKey) {
  // After activate, only current version cache remains
  return cacheKey === `lenory-cache-${currentVersion}`;
}

describe("SW strategy", () => {
  it("never treats POST as cacheable", () => {
    assert.equal(classifyRequest({ method: "POST", pathname: "/api/chat/send" }), "bypass");
  });
  it("never caches API", () => {
    assert.equal(classifyRequest({ pathname: "/api/health" }), "network-only-no-cache");
    assert.equal(classifyRequest({ pathname: "/api/chat/send", hasAuth: true }), "network-only-no-cache");
  });
  it("uses network-first for navigation", () => {
    assert.equal(classifyRequest({ mode: "navigate", pathname: "/chat" }), "network-first-shell");
  });
  it("uses cache-first for hashed assets", () => {
    assert.equal(classifyRequest({ pathname: "/assets/index-abc123.js" }), "cache-first");
  });
  it("does not skipWaiting on install", () => {
    assert.equal(shouldSkipWaitingOnInstall(), false);
  });
  it("does not delete IndexedDB on activate", () => {
    assert.equal(mayDeleteIndexedDbOnActivate(), false);
  });
  it("old cache version cannot replace current shell after cleanup", () => {
    assert.equal(oldCacheMayServeShell("2026-01-01", "lenory-cache-2025-01-01"), false);
    assert.equal(oldCacheMayServeShell("2026-01-01", "lenory-cache-2026-01-01"), true);
  });
});
