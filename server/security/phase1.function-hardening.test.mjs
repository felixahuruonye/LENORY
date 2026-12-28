import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [migration, atomicDebits, privacyLimits, finalReview] = await Promise.all([
  readFile(new URL("migrations/20261227_phase1_function_hardening.sql", root), "utf8"),
  readFile(new URL("migrations/20261228_security_definer_atomic_debits.sql", root), "utf8"),
  readFile(new URL("migrations/20261228_security_definer_privacy_limits.sql", root), "utf8"),
  readFile(new URL("migrations/20261229_security_definer_hardening_and_offer_pause.sql", root), "utf8"),
]);

describe("Phase 1 function hardening contracts", () => {
  it("binds classroom membership checks to the authenticated caller", () => {
    assert.match(migration, /p_user_id IS DISTINCT FROM auth\.uid\(\)::text/);
    assert.match(migration, /m\.user_id = auth\.uid\(\)::text/);
  });

  it("does not expose balance, accounting or usage-reservation helpers to client roles", () => {
    assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.increment_checkin_balance\(uuid, numeric\) FROM PUBLIC, anon, authenticated/);
    assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.reserve_action_browser_slot/);
    assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.log_tip_histories/);
    assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.sync_post_view_count/);
  });

  it("serializes every audited profile-wallet debit/unlock and first-view charge", () => {
    for (const name of [
      "deduct_voice_credits",
      "unlock_creator_analytics",
      "unlock_post_insights",
      "use_ai_credit",
      "use_voice_credit",
    ]) {
      const start = atomicDebits.indexOf("FUNCTION public." + name + "(");
      assert.notEqual(start, -1, "missing concurrency hardening for " + name);
      const end = atomicDebits.indexOf("$function$;", start);
      assert.notEqual(end, -1, "unterminated function body for " + name);
      assert.match(atomicDebits.slice(start, end), /FOR UPDATE/, name + " must lock the user's profile row");
    }
    const firstView = atomicDebits.slice(atomicDebits.indexOf("FUNCTION public.record_post_first_view("));
    assert.match(firstView, /FOR UPDATE/);
    assert.match(firstView, /GREATEST\(0, public\.get_admin_setting_num/);
  });

  it("bounds demographic analytics, caller counters and provider task records", () => {
    assert.match(privacyLimits, /HAVING count\(\*\) >= 5/);
    assert.match(privacyLimits, /HAVING count\(DISTINCT pv\.user_id\) >= 5/);
    assert.match(privacyLimits, /watch_duration_seconds = watch_duration_seconds \+ LEAST\(p_seconds, 120\)/);
    assert.match(privacyLimits, /v_days integer := GREATEST\(1, LEAST\(COALESCE\(p_days, 14\), 90\)\)/);
    assert.match(privacyLimits, /CURRENT_DATE - INTERVAL '13 years'/);
    assert.match(privacyLimits, /length\(v_keyword\) > 120/);
    assert.match(privacyLimits, /v_provider\.enabled/);
    assert.match(privacyLimits, /v_provider\.maintenance_mode/);
    const view = privacyLimits.slice(privacyLimits.indexOf("FUNCTION public.record_authenticated_post_view("));
    assert.match(view, /FOR UPDATE/);
  });

  it("pins search_path on every legacy helper flagged by the database advisor", () => {
    for (const name of ["check_auto_withdrawal", "check_profile_update_allowed", "get_user_device_info", "handle_balance_transfer", "increment_checkin_balance", "log_balance_changes", "log_user_activity", "mark_hot_topic", "notify_user_events", "reward_vip_post", "update_updated_at_column", "update_user_balance_on_deposit"]) {
      assert.ok(migration.includes("ALTER FUNCTION public." + name), "missing search_path pin for " + name);
    }
  });
});


describe("Final SECURITY DEFINER boundary review", () => {
  it("pins public SECURITY DEFINER helpers ahead of the temporary schema", () => {
    assert.match(finalReview, /p\.prosecdef/);
    assert.match(finalReview, /search_path=public/);
    assert.match(finalReview, /SET search_path = public, pg_temp/);
  });

  it("keeps all third-party task discovery, launch and click RPCs unavailable to client roles", () => {
    for (const rpc of [
      "get_available_tasks()",
      "start_offer_task(uuid)",
      "record_task_click(text, uuid, text, text)",
      "record_task_click_v2(text, text, text, text)",
    ]) {
      assert.ok(
        finalReview.includes("REVOKE EXECUTE ON FUNCTION public." + rpc),
        "missing client-role revoke for " + rpc
      );
    }
    assert.match(finalReview, /FROM PUBLIC, anon, authenticated/i);
  });

  it("removes direct browser grants and disables external provider configuration", () => {
    assert.match(finalReview, /REVOKE ALL PRIVILEGES ON TABLE public\.task_provider_config\s+FROM PUBLIC, anon, authenticated/i);
    assert.match(finalReview, /DROP POLICY IF EXISTS "Anyone can view enabled provider config"/);
    assert.match(finalReview, /SET enabled = false,\s+maintenance_mode = true/);
  });
});
