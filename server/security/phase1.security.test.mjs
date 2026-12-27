import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [authSource, routeSource, storageSource, indexSource] = await Promise.all([
  readFile(new URL("server/supabaseAuth.ts", root), "utf8"),
  readFile(new URL("server/routes.ts", root), "utf8"),
  readFile(new URL("server/storage.ts", root), "utf8"),
  readFile(new URL("server/index.ts", root), "utf8"),
]);

describe("Phase 1 source security contracts", () => {
  it("mounts the global admin guard before route modules register endpoints", () => {
    const guard = routeSource.indexOf('app.use("/api/admin", supabaseAuth, requireAdmin);');
    assert.notEqual(guard, -1);
    for (const routeModule of ["registerKbRoutes(app);", "registerDigitizeRoutes(app);", "registerChatRoutes(app);"]) {
      const registration = routeSource.indexOf(routeModule);
      assert.notEqual(registration, -1, `missing route module ${routeModule}`);
      assert.ok(guard < registration, `admin guard must precede ${routeModule}`);
    }
  });

  it("retires every legacy Vapi route and does not register custom Vapi TTS", () => {
    assert.doesNotMatch(routeSource, /registerVapiCustomTtsRoutes/);
    for (const [method, path] of [
      ["get", "/api/vapi-config"],
      ["post", "/api/vapi/log-call"],
      ["post", "/api/vapi/tool-call"],
      ["post", "/api/vapi/end-call"],
    ]) {
      const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const route = new RegExp(`app\\.${method}\\(['"]${escaped}['"][\\s\\S]{0,500}?status\\(410\\)`);
      assert.match(routeSource, route, `${method.toUpperCase()} ${path} must return HTTP 410`);
    }
  });

  it("verifies device token signatures in constant time and enforces bounded timestamps", () => {
    assert.match(authSource, /crypto\.timingSafeEqual/);
    assert.match(authSource, /Number\.isFinite\(payload\.iat\)/);
    assert.match(authSource, /Number\.isFinite\(payload\.exp\)/);
    assert.match(authSource, /payload\.exp - payload\.iat > DEVICE_TOKEN_TTL_MS/);
    assert.match(authSource, /payload\.exp <= now/);
    assert.match(authSource, /crypto\.randomInt\(chars\.length\)/);
    assert.doesNotMatch(authSource, /Math\.random\(\)/);
  });

  it("uses the authenticated account profile for the centralized admin decision", () => {
    assert.match(authSource, /storage\.getUser\(req\.userId\)/);
    assert.match(authSource, /user\.email\.trim\(\)\.toLowerCase\(\)/);
    assert.match(authSource, /String\(ADMIN_EMAIL \|\| ''\)\.trim\(\)\.toLowerCase\(\)/);
  });

  it("does not interpolate the administrator email into model prompts", () => {
    assert.doesNotMatch(routeSource, /\$\{REAL_ADMIN_EMAIL\}/);
  });

  it("sets safe defaults only for new Supabase profiles and preserves existing tier/role", () => {
    const start = storageSource.lastIndexOf("async upsertUser(userData: UpsertUser)");
    assert.notEqual(start, -1);
    const end = storageSource.indexOf("async updateUser(", start);
    const method = storageSource.slice(start, end);
    assert.match(method, /if \(!existing\)\s*\{[\s\S]*?row\.role = 'student'[\s\S]*?row\.subscription_tier = 'free'/);
    assert.match(method, /If existing: do NOT touch role or subscription_tier here/);
    assert.match(method, /if \(lookupError\) throw lookupError/);
  });
});


describe("Phase 1 edge hardening contracts", () => {
  it("uses a single trusted Render proxy hop and never trusts raw forwarded headers directly", () => {
    assert.match(indexSource, /app\.set\("trust proxy", 1\)/);
    assert.match(indexSource, /const ip = req\.ip \|\| req\.socket\.remoteAddress/);
    assert.doesNotMatch(indexSource, /req\.headers\["x-forwarded-for"\]/);
  });

  it("does not allow arbitrary Vercel preview origins", () => {
    assert.doesNotMatch(indexSource, /hostname\.endsWith\("\.vercel\.app"\)/);
    assert.match(indexSource, /new URL\(process\.env\.APP_URL\)\.origin/);
    assert.match(indexSource, /envCorsOrigins/);
  });

  it("applies bounded global API and stricter authentication rate limits", () => {
    assert.match(indexSource, /app\.use\("\/api", createIpRateLimit\("api", 60_000, 600\)\)/);
    assert.match(indexSource, /createIpRateLimit\("auth", 15 \* 60 \* 1000, 60\)/);
    assert.match(indexSource, /rateBuckets\.size > 50000/);
  });

  it("sets HSTS only when the request is HTTPS", () => {
    assert.match(indexSource, /req\.secure \|\| req\.headers\["x-forwarded-proto"\] === "https"/);
    assert.match(indexSource, /Strict-Transport-Security/);
  });
});
