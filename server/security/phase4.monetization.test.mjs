import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [login, signup, routes, auth, pricing, ledger, migration, walletMigration] = await Promise.all([
  readFile(new URL("client/src/pages/Login.tsx", root), "utf8"),
  readFile(new URL("client/src/pages/Signup.tsx", root), "utf8"),
  readFile(new URL("server/routes.ts", root), "utf8"),
  readFile(new URL("server/supabaseAuth.ts", root), "utf8"),
  readFile(new URL("client/src/pages/Pricing.tsx", root), "utf8"),
  readFile(new URL("server/paymentLedger.ts", root), "utf8"),
  readFile(new URL("migrations/20261227_phase4_shared_wallet.sql", root), "utf8"),
  readFile(new URL("migrations/20261227_phase4_wallet_atomic_trials.sql", root), "utf8"),
]);

describe("Phase 4 authentication and monetisation contracts", () => {
  it("removes LENORY ID as a login method while preserving the existing Supabase auth UI", () => {
    assert.doesNotMatch(login, /lernory-id|Lenory ID|lernory-lookup|lernory-login/);
    assert.doesNotMatch(signup, /LENORY_ID_KEY|lenoryId/);
    assert.match(login, /signInWithEmailPassword/);
    assert.match(login, /signInWithGoogle/);
    assert.match(routes, /LENORY ID sign-in has been retired/);
    assert.match(routes, /status\(410\)/);
    assert.doesNotMatch(auth, /generateLenoryId/);
    assert.match(auth, /lenoryId\?: string/); // accepts old signed device tokens during transition
  });

  it("keeps existing user identity data while retiring the old login credential", () => {
    assert.match(routes, /deviceToken = createDeviceToken\(\{ userId, email: userEmail \}\)/);
    assert.match(routes, /supabaseAuth/);
    assert.match(auth, /verifyToken/);
  });

  it("sells only Pro at ₦5,000 for 30 days and keeps credits separate", () => {
    assert.doesNotMatch(pricing, /id: "premium"/);
    assert.match(routes, /tierId !== "pro"/);
    assert.match(routes, /const priceNaira = 5000/);
    assert.match(walletMigration, /interval '30 days'/);
    assert.match(routes, /rpc\("apply_pro_purchase"/);
    assert.match(routes, /paymentEmailMatches\(targetUser\.email, data\.customer\?\.email\)/);
    assert.match(routes, /apply_pro_purchase/);
  });

  it("uses unique welcome-grant and wallet-ledger records with a new-user insert trigger", () => {
    assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.welcome_grants/);
    assert.match(migration, /user_id varchar PRIMARY KEY/);
    assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.wallet_ledger/);
    assert.match(migration, /reference text NOT NULL UNIQUE/);
    assert.match(migration, /CREATE TRIGGER lenory_welcome_grant_after_user_insert/);
    assert.ok(migration.includes("RETURN NEW;\nEND;\n$$;"));
    assert.match(migration, /welcome_credit_grant_amount', 0/);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.apply_lenory_welcome_grant_on_user_insert\(\) FROM PUBLIC, anon, authenticated/);
    assert.match(migration, /REVOKE ALL ON TABLE public\.wallet_ledger FROM PUBLIC, anon, authenticated/);
  });

  it("applies Pro entitlement and payment idempotency in one database transaction", () => {
    assert.match(walletMigration, /CREATE OR REPLACE FUNCTION public\.apply_pro_purchase/);
    assert.match(walletMigration, /ON CONFLICT \(reference\) DO NOTHING/);
    assert.match(walletMigration, /interval '30 days'/);
    const proPurchaseSql = walletMigration.slice(walletMigration.indexOf('CREATE OR REPLACE FUNCTION public.apply_pro_purchase'));
    assert.match(proPurchaseSql, /AS \\$\\$/);
    assert.match(proPurchaseSql, /\\$\\$;/);
    assert.doesNotMatch(proPurchaseSql, /AS \\$(?!\\$)/);
    assert.match(walletMigration, /REVOKE ALL ON FUNCTION public\.apply_pro_purchase/);
    assert.match(routes, /rpc\("apply_pro_purchase"/);
  });
});
