import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [migration, indexSource] = await Promise.all([
  readFile(new URL("migrations/20261227_phase1_database_hardening.sql", root), "utf8"),
  readFile(new URL("server/index.ts", root), "utf8"),
]);

describe("Phase 1 database hardening contracts", () => {
  it("prevents client self-upgrade and limits profile writes to safe columns", () => {
    assert.match(migration, /DROP POLICY IF EXISTS users_own ON public\.users/);
    assert.match(migration, /GRANT UPDATE \(first_name, last_name, profile_image_url\)/);
    assert.doesNotMatch(migration, /GRANT UPDATE ON TABLE public\.users TO authenticated/);
  });

  it("makes user credits server-write-only", () => {
    assert.match(migration, /DROP POLICY IF EXISTS "Service role can do anything" ON public\.user_credits/);
    assert.match(migration, /DROP POLICY IF EXISTS "Users can update their own credits"/);
    assert.match(migration, /GRANT SELECT ON TABLE public\.user_credits TO authenticated/);
    assert.match(migration, /GRANT ALL ON TABLE public\.user_credits TO service_role/);
  });

  it("makes the active user view respect base table RLS", () => {
    assert.match(migration, /ALTER VIEW public\.active_users_view SET \(security_invoker = true\)/);
  });

  it("restricts arbitrary admin SQL and payment/reward callbacks to the service role", () => {
    assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.execute_admin_sql\(text\) FROM PUBLIC, anon, authenticated/);
    assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.execute_admin_sql\(text\) TO service_role/);
    assert.match(migration, /credit_offer_completion/);
    assert.match(migration, /process_task_postback/);
  });

  it("enforces viewer identity and verifies paid-view content ownership", () => {
    assert.match(migration, /auth\.uid\(\) IS DISTINCT FROM p_viewer_id/);
    assert.match(migration, /v_actual_uploader IS DISTINCT FROM p_uploader_id/);
    assert.match(migration, /v_actual_price/);
  });

  it("removes arbitrary Vercel preview CORS and applies bounded API rate limits", () => {
    assert.doesNotMatch(indexSource, /hostname\.endsWith\("\.vercel\.app"\)/);
    assert.match(indexSource, /app\.use\("\/api", createIpRateLimit/);
    assert.match(indexSource, /app\.set\("trust proxy", 1\)/);
  });
});
