import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../../../", import.meta.url);
const [workerSource, bannerSource, htmlSource, offlineSource] = await Promise.all([
  readFile(new URL("client/public/sw.js", root), "utf8"),
  readFile(new URL("client/src/components/UpdateAvailableBanner.tsx", root), "utf8"),
  readFile(new URL("client/index.html", root), "utf8"),
  readFile(new URL("client/src/lib/offlineDatabase.ts", root), "utf8"),
]);

function createWorker({ fetchImpl = async () => new Response("network"), cacheEntries = {}, cacheKeys = ["lenory-cache-old", "other-cache"] } = {}) {
  const listeners = {};
  const deleted = [];
  const putCalls = [];
  const cache = {
    async match(key) { return cacheEntries[typeof key === "string" ? key : key.url] || null; },
    async put(key, value) { putCalls.push(typeof key === "string" ? key : key.url); cacheEntries[typeof key === "string" ? key : key.url] = value; },
  };
  let skipped = 0;
  const context = {
    self: {
      location: { origin: "https://lenory.test" },
      clients: { claim: async () => {} },
      addEventListener(type, callback) { listeners[type] = callback; },
      skipWaiting() { skipped += 1; },
    },
    caches: {
      async open() { return cache; },
      async keys() { return cacheKeys; },
      async delete(key) { deleted.push(key); return true; },
    },
    fetch: fetchImpl,
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    console: { log() {}, error() {} },
    Promise,
  };
  vm.runInNewContext(
    workerSource.replaceAll("__BUILD_VERSION__", "sandbox").replace("__PRECACHE_ASSETS__", "[]"),
    context,
    { filename: "client/public/sw.js" },
  );
  return { listeners, cache, deleted, putCalls, get skipped() { return skipped; } };
}

function request({ method = "GET", path = "/", mode = "cors", authorization = null, destination = "" } = {}) {
  return {
    method,
    url: `https://lenory.test${path}`,
    mode,
    destination,
    headers: { get(name) { return name.toLowerCase() === "authorization" ? authorization : null; } },
  };
}

async function dispatchFetch(worker, req) {
  let responsePromise = null;
  worker.listeners.fetch({ request: req, respondWith(promise) { responsePromise = promise; } });
  return responsePromise ? await responsePromise : null;
}

describe("Phase 2 — actual service-worker implementation", () => {
  it("does not intercept HEAD or mutation requests", async () => {
    let networkCalls = 0;
    const worker = createWorker({ fetchImpl: async () => { networkCalls += 1; return new Response("ok"); } });
    assert.equal(await dispatchFetch(worker, request({ method: "HEAD" })), null);
    assert.equal(await dispatchFetch(worker, request({ method: "POST", path: "/api/chat" })), null);
    assert.equal(networkCalls, 0);
    assert.equal(worker.putCalls.length, 0);
  });

  it("sends API requests to network and never writes them to Cache Storage", async () => {
    const worker = createWorker();
    const response = await dispatchFetch(worker, request({ path: "/api/profile" }));
    assert.equal(await response.text(), "network");
    assert.deepEqual(worker.putCalls, []);
  });

  it("keeps Authorization requests network-only", async () => {
    const worker = createWorker();
    const response = await dispatchFetch(worker, request({ path: "/private/document", authorization: "Bearer private" }));
    assert.equal(await response.text(), "network");
    assert.deepEqual(worker.putCalls, []);
  });

  it("serves cached shell after navigation network failure", async () => {
    const shell = new Response("cached app shell");
    const worker = createWorker({
      fetchImpl: async () => { throw new Error("offline"); },
      cacheEntries: { "/": shell },
    });
    const response = await dispatchFetch(worker, request({ path: "/dashboard", mode: "navigate" }));
    assert.equal(await response.text(), "cached app shell");
  });

  it("uses cached hashed assets without a network request", async () => {
    const cached = new Response("cached bundle");
    let networkCalls = 0;
    const worker = createWorker({
      fetchImpl: async () => { networkCalls += 1; return new Response("network bundle"); },
      cacheEntries: { "https://lenory.test/assets/index-a1b2.js": cached },
    });
    const response = await dispatchFetch(worker, request({ path: "/assets/index-a1b2.js" }));
    assert.equal(await response.text(), "cached bundle");
    assert.equal(networkCalls, 0);
  });

  it("does not auto-activate on install and only responds to explicit SKIP_WAITING", async () => {
    const worker = createWorker();
    let installPromise;
    worker.listeners.install({ waitUntil(promise) { installPromise = promise; } });
    await installPromise;
    assert.equal(worker.skipped, 0);
    worker.listeners.message({ data: { type: "SKIP_WAITING" } });
    assert.equal(worker.skipped, 1);
  });

  it("deletes only old LENORY caches on activate and leaves IndexedDB untouched", async () => {
    const worker = createWorker({ cacheKeys: ["lenory-cache-old", "lenory-cache-sandbox", "other-cache"] });
    let activatePromise;
    worker.listeners.activate({ waitUntil(promise) { activatePromise = promise; } });
    await activatePromise;
    assert.deepEqual(worker.deleted, ["lenory-cache-old"]);
    assert.doesNotMatch(workerSource, /indexedDB\.deleteDatabase|localDb\.delete/);
  });

  it("waits for the actual controllerchange event rather than racing a fixed-delay reload", () => {
    assert.match(bannerSource, /worker\.postMessage\(\{ type: "SKIP_WAITING" \}\)/);
    assert.doesNotMatch(bannerSource, /window\.location\.reload\(\)/);
    assert.doesNotMatch(bannerSource, /},\s*2000\)/);
    assert.match(htmlSource, /addEventListener\('controllerchange'/);
    assert.match(htmlSource, /window\.__lenoryUpdateConfirmed/);
  });

  it("keeps offline data in the existing Dexie database", () => {
    assert.match(offlineSource, /const DB_NAME = "lenory-local-first"/);
    assert.match(offlineSource, /const DB_VERSION = 3/);
    assert.doesNotMatch(workerSource, /indexedDB\.deleteDatabase|localDb\.delete/);
  });
});
