import { describe, it } from "node:test";
import assert from "node:assert/strict";

/** Mirrors requireAdmin decision */
function isAdminEmail(email, adminEmail) {
  return !!email && email === adminEmail;
}

/** Fail-closed Vapi: reject when secret missing */
function vapiToolCallAllowed(secretEnv, headerSecret) {
  if (!secretEnv) return false;
  return headerSecret === secretEnv;
}

/** Device token expiry */
function deviceTokenValid({ iat, exp }, now, ttlMs) {
  if (typeof exp === "number" && now > exp) return false;
  if (typeof iat === "number" && now - iat > ttlMs) return false;
  return true;
}

/** Upsert must not force free/student when existing paid */
function nextUpsertRow(existing, incoming) {
  if (!existing) {
    return { role: incoming.role || "student", subscription_tier: incoming.subscriptionTier || "free" };
  }
  return {
    role: existing.role,
    subscription_tier: existing.subscription_tier,
    email: incoming.email || existing.email,
  };
}

describe("admin gate", () => {
  it("rejects non-admin", () => {
    assert.equal(isAdminEmail("user@example.com", "admin@example.com"), false);
  });
  it("allows exact admin email", () => {
    assert.equal(isAdminEmail("admin@example.com", "admin@example.com"), true);
  });
});

describe("vapi fail-closed", () => {
  it("rejects when secret unset", () => {
    assert.equal(vapiToolCallAllowed(undefined, "x"), false);
    assert.equal(vapiToolCallAllowed("", "x"), false);
  });
  it("rejects wrong header", () => {
    assert.equal(vapiToolCallAllowed("s3cret", "wrong"), false);
  });
  it("allows matching secret", () => {
    assert.equal(vapiToolCallAllowed("s3cret", "s3cret"), true);
  });
});

describe("device token TTL", () => {
  const ttl = 90 * 24 * 60 * 60 * 1000;
  it("rejects expired exp", () => {
    assert.equal(deviceTokenValid({ iat: 1, exp: 10 }, 11, ttl), false);
  });
  it("rejects old iat without exp beyond TTL", () => {
    const now = Date.now();
    assert.equal(deviceTokenValid({ iat: now - ttl - 1, exp: undefined }, now, ttl), false);
  });
  it("accepts fresh token", () => {
    const now = Date.now();
    assert.equal(deviceTokenValid({ iat: now, exp: now + ttl }, now, ttl), true);
  });
});

describe("upsert preserve tier", () => {
  it("sets defaults for new users only", () => {
    assert.deepEqual(nextUpsertRow(null, {}), { role: "student", subscription_tier: "free" });
  });
  it("preserves premium role on existing", () => {
    const row = nextUpsertRow(
      { role: "admin", subscription_tier: "premium", email: "a@b.c" },
      { email: "a@b.c", role: "student", subscriptionTier: "free" },
    );
    assert.equal(row.role, "admin");
    assert.equal(row.subscription_tier, "premium");
  });
});
