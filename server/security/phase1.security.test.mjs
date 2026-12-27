import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const authSource = await readFile(new URL("../supabaseAuth.ts", import.meta.url), "utf8");
const routeSource = await readFile(new URL("../routes.ts", import.meta.url), "utf8");
const storageSource = await readFile(new URL("../storage.ts", import.meta.url), "utf8");

describe("Phase 1 security source contracts", () => {
  it("mounts authentication and admin authorization before registering route modules", () => {
    const guard = routeSource.indexOf('app.use("/api/admin", supabaseAuth, requireAdmin);');
    const firstModule = routeSource.indexOf("registerKbRoutes(app);");
    assert.notEqual(guard, -1, "global /api/admin guard must exist");
    assert.notEqual(firstModule, -1, "route modules must be registered");
    assert.ok(guard < firstModule, "admin guard must run before all route modules");
  });

  it("disables every legacy Vapi HTTP route and custom TTS registration", () => {
    assert.doesNotMatch(routeSource, /registerVapiCustomTtsRoutes/);
    for (const route of [
      "app.get('/api/vapi-config'",
      "app.post('/api/vapi/log-call'",
      "app.post('/api/vapi/tool-call'",
      "app.post('/api/vapi/end-call'",
    ]) {
      const start = routeSource.indexOf(route);
      assert.notEqual(start, -1, `missing explicit retirement response for ${route}`);
      const end = routeSource.indexOf(String.fromCharCode(10) + "  app.", start + route.length);
      const handler = routeSource.slice(start, end);
      assert.match(handler, /status[(]410[)]/, `${route} must return HTTP 410`);
    }
  });

  it("rejects device tokens without valid bounded expiry timestamps", () => {
    assert.match(authSource, /Number\.isFinite\(payload\.iat\)/);
    assert.match(authSource, /Number\.isFinite\(payload\.exp\)/);
    assert.match(authSource, /payload\.exp - payload\.iat > DEVICE_TOKEN_TTL_MS/);
    assert.match(authSource, /timingSafeEqual/);
  });

  it("does not inject the administrator email into model prompts", () => {
    assert.doesNotMatch(routeSource, /\$\{REAL_ADMIN_EMAIL\}/);
  });

  it("uses the authenticated account's stored email for the admin decision", () => {
    assert.match(authSource, /storage\.getUser\(req\.userId\)/);
    assert.match(authSource, /user\.email\.trim\(\)\.toLowerCase\(\)/);
  });

  it("fails closed on profile lookup errors and never trusts auth metadata for new roles or tiers", () => {
    assert.match(storageSource, /if \(lookupError\) throw lookupError/);
    assert.match(storageSource, /row\.role = 'student'/);
    assert.match(storageSource, /row\.subscription_tier = 'free'/);
    assert.doesNotMatch(storageSource, /row\.role = \(userData as any\)\.role/);
  });
});
