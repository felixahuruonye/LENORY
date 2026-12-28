import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [source, migration] = await Promise.all([
  readFile(new URL("server/creditsStore.ts", root), "utf8"),
  readFile(new URL("migrations/20261227_phase4_wallet_atomic_trials.sql", root), "utf8"),
]);

describe("Phase 4 Free, Pro and wallet policy", () => {
  it("does not grant welcome or recurring credits to any subscription tier", () => {
    assert.match(source, /free: \{ dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE \}/);
    assert.match(source, /pro: \{ dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE \}/);
    assert.match(source, /premium: \{ dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE \}/);
    assert.match(source, /if \(tier === "free" \|\| tier === "pro" \|\| tier === "premium"\) return CREDIT_TIERS\[tier\]/);
    assert.match(source, /dailyAdd !== 0/);
    assert.match(migration, /SET daily_add = 0/);
    assert.match(migration, /value_int = 0/);
  });

  it("creates new wallet records at zero and preserves existing balances", () => {
    assert.match(source, /balance: 0,[\s\S]{0,100}monthly_used: 0,[\s\S]{0,100}daily_given: 0/);
    assert.match(migration, /legacy-balance:/);
    assert.match(migration, /pre_ledger_user_credits/);
    assert.doesNotMatch(migration, /DELETE FROM public\.user_credits/);
  });

  it("uses atomic ledger-backed debits and credits", () => {
    assert.match(source, /rpc\("apply_wallet_transaction"/);
    assert.match(source, /p_event_type: "usage_debit"/);
    assert.match(source, /p_event_type: eventType/);
    assert.match(migration, /FOR UPDATE/);
    assert.match(migration, /wallet idempotency reference conflict/);
  });

  it("keeps daily/monthly bookkeeping from overwriting purchased balances", () => {
    assert.match(source, /Daily reset is bookkeeping only/);
    assert.doesNotMatch(source, /update\(\{\s*balance:\s*newBalance/);
  });

  it("keeps unapproved provider-cost trials disabled while preserving low-cost learning trials", () => {
    assert.match(migration, /'image_generation', 0, 28, false/);
    assert.match(migration, /'image_edit', 0, 28, false/);
    assert.match(migration, /'live_ai', 0, 28, false/);
    assert.match(migration, /'cbt_generation', 5, 28, true/);
    assert.match(migration, /'study_plan_generation', 5, 28, true/);
    assert.match(source, /feature: "image_generation", freeLimit: 0, windowDays: 28, enabled: false/);
    assert.match(source, /feature: "image_edit", freeLimit: 0, windowDays: 28, enabled: false/);
    assert.match(source, /feature: "image_full_generation", freeLimit: 0, windowDays: 7, enabled: false/);
    assert.match(source, /feature: "live_ai", freeLimit: 0, windowDays: 28, enabled: false/);
    assert.match(migration, /CREATE OR REPLACE FUNCTION public\.consume_feature_trial/);
    assert.match(migration, /CREATE OR REPLACE FUNCTION public\.claim_trial_reset_notice/);
  });
});
