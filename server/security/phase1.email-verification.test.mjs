import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [auth, hook, app, gate, supabase, migration, roleGrants, routes, classroom] = await Promise.all([
  readFile(new URL("server/supabaseAuth.ts", root), "utf8"),
  readFile(new URL("client/src/hooks/useAuth.ts", root), "utf8"),
  readFile(new URL("client/src/App.tsx", root), "utf8"),
  readFile(new URL("client/src/components/EmailVerificationGate.tsx", root), "utf8"),
  readFile(new URL("client/src/lib/supabase.ts", root), "utf8"),
  readFile(new URL("migrations/20261227_phase1_verified_email_and_definer_hardening.sql", root), "utf8"),
  readFile(new URL("migrations/20261228_phase1_pre_request_role_grants.sql", root), "utf8"),
  readFile(new URL("server/routes.ts", root), "utf8"),
  readFile(new URL("server/classroom/routes.ts", root), "utf8"),
]);

describe("Verified email enforcement across LENORY", () => {
  it("requires confirmed email in server middleware and optional auth", () => {
    assert.match(auth, /emailVerified: Boolean\(data\.user\.email_confirmed_at\)/);
    assert.match(auth, /EMAIL_NOT_VERIFIED/);
    assert.match(auth, /if \(user && !user\.emailVerified\)/);
  });

  it("shows the verification gate before protected application routes", () => {
    assert.match(app, /EmailVerificationGate/);
    assert.match(app, /!isEmailVerified/);
    assert.match(gate, /Resend verification email/);
    assert.match(gate, /refreshEmailVerification/);
  });

  it("persists verification state and sends confirmation links to the real callback", () => {
    assert.match(hook, /setIsEmailVerified/);
    assert.match(hook, /emailRedirectTo/);
    assert.match(supabase, /emailRedirectTo:.*auth\/callback/);
  });

  it("enforces verification at the database API, table RLS, Storage and Realtime layers", () => {
    assert.match(migration, /pgrst\.db_pre_request/);
    assert.match(migration, /private\.enforce_verified_email/);
    assert.match(migration, /email_confirmed_at IS NOT NULL/);
    assert.match(migration, /RAISE SQLSTATE 'PT403'/);
    assert.match(migration, /AS RESTRICTIVE FOR ALL TO authenticated/);
    assert.match(migration, /ON storage\.objects AS RESTRICTIVE/);
    assert.match(migration, /Users can view own verification documents/);
    // The ACL cleanup must preserve only explicit role grants. Effective
    // privilege checks include inherited PUBLIC grants and would re-open all
    // SECURITY DEFINER functions to authenticated users.
    assert.match(migration, /aclexplode\(COALESCE\(p\.proacl, acldefault\('f', p\.proowner\)\)\)/);
    assert.match(migration, /auth_explicit/);
    assert.match(migration, /service_explicit/);
    assert.match(migration, /FROM PUBLIC, anon, authenticated/);
    assert.match(migration, /left\(r\.proname, 6\) <> 'admin_'/);
    assert.match(migration, /NOT IN \('get_available_tasks', 'start_offer_task'\)/);
    assert.doesNotMatch(migration, /has_function_privilege\('authenticated'/);
  });

  it("allows each PostgREST request role to execute the private verification hook", () => {
    assert.match(roleGrants, /GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role, authenticator/);
    assert.match(roleGrants, /GRANT EXECUTE ON FUNCTION private\.enforce_verified_email\(\)/);
  });

  it("does not let device or classroom bridge tokens bypass verification", () => {
    assert.match(routes, /email_not_verified/);
    assert.match(classroom, /email_confirmed_at/);
  });
});
