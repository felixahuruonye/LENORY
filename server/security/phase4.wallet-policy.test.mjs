import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [source, migration] = await Promise.all([
  readFile(new URL("server/creditsStore.ts", root), "utf8"),
  readFile(new URL("migrations/20261227_phase4_pro_wallet_separation.sql", root), "utf8"),
]);

describe("Phase 4 paid-plan and wallet separation", () => {
  it("does not grant recurring credits to Pro or legacy Premium", () => {
    assert.match(source, /pro: \{ dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE \}/);
    assert.match(source, /premium: \{ dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE \}/);
    assert.match(source, /if \(tier === "pro" \|\| tier === "premium"\) return CREDIT_TIERS\[tier\]/);
    assert.match(source, /if \(tier === "pro" \|\| tier === "premium"\) return false/);
    assert.match(migration, /SET daily_add = 0/);
  });

  it("monthly reset preserves purchased/welcome balance instead of replacing it", () => {
    assert.doesNotMatch(source, /monthly_used: 0, last_monthly_reset: currentMonth, balance: limits\.dailyAdd/);
    assert.match(source, /monthly_used: 0, last_monthly_reset: currentMonth, daily_given: 0/);
  });

  it("keeps free refill unchanged until the welcome amount is approved", () => {
    assert.match(source, /free: \{ dailyAdd: 10, maxBalance: 30 \}/);
  });
});
