// server/creditsStore.ts
// Real, persistent credit tracking. Supabase is the source of truth — a server
// restart, deploy, or crash must never reset anyone's balance again.
//
// REQUIRES a one-time table creation in Supabase for admin-configurable tier
// limits (getTierLimits/setTierLimits/getAllTierLimits below). Until this
// table exists, everything still works exactly as before — the hardcoded
// CREDIT_TIERS defaults are used automatically. Run this once in the
// Supabase SQL editor to enable live editing from Admin Dashboard → Credits:
//
//   create table if not exists tier_config (
//     tier text primary key,
//     daily_add integer not null,
//     max_balance integer not null,
//     updated_at timestamptz not null default now()
//   );
//   insert into tier_config (tier, daily_add, max_balance) values
//     ('free', 10, 30),
//     ('pro', 60, 180),
//     ('premium', 150, 450)
//   on conflict (tier) do nothing;

import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "./supabase";
import { imageFeatureDefaults } from "./imageDefaults";

export interface CreditRecord {
  balance: number;
  monthlyUsed: number;
  dailyGiven: number;
  lastDailyReset: string;
  lastMonthlyReset: string;
}

// Sized against real Gemini 2.5 Flash pricing ($0.30/1M input, $2.50/1M output).
// A typical thorough LENORY answer runs ~3000 input + ~1000 output tokens,
// which costs roughly ₦5 per message at current USD/NGN rates.
//
// These are now ONLY the hardcoded seed/fallback defaults. The live source of
// truth is the `tier_config` Supabase table (editable from Admin Dashboard →
// Credits → Tier Config), loaded via getTierLimits() below with a short cache.
// If the table is empty, unreadable, or Supabase is down, these defaults are
// used automatically — a bad or missing DB row can never break the app.
const WALLET_MAX_BALANCE = 2_147_483_647;

export const CREDIT_TIERS: Record<string, { dailyAdd: number; maxBalance: number }> = {
  // Free users receive no recurring or welcome credits. Free-mode access is quota-based.
  free: { dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE },
  // Paid tiers unlock features; credits are purchased/granted separately.
  pro: { dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE },
  premium: { dailyAdd: 0, maxBalance: WALLET_MAX_BALANCE }, // legacy tier only
};

type TierLimits = { dailyAdd: number; maxBalance: number };

let tierConfigCache: Record<string, TierLimits> | null = null;
let tierConfigCacheAt = 0;
const TIER_CONFIG_CACHE_MS = 30_000; // 30s — admin edits show up quickly without hitting the DB on every request

async function loadTierConfigFromDb(): Promise<Record<string, TierLimits> | null> {
  if (!supabaseAdmin) return null;
  try {
    const { data, error } = await supabaseAdmin.from("tier_config").select("*");
    if (error) {
      logSupabaseError("select tier_config", error);
      return null;
    }
    if (!data || data.length === 0) return null;
    const merged: Record<string, TierLimits> = {};
    for (const row of data as any[]) {
      if (!row?.tier) continue;
      const dailyAdd = Number(row.daily_add);
      const maxBalance = Number(row.max_balance);
      if (!Number.isFinite(dailyAdd) || !Number.isFinite(maxBalance)) continue;
      merged[row.tier] = { dailyAdd, maxBalance };
    }
    return Object.keys(merged).length > 0 ? merged : null;
  } catch (e) {
    console.error("[creditsStore] loadTierConfigFromDb threw:", e);
    return null;
  }
}

// The ONLY function that should be used to read tier limits anywhere in the
// app. DB-backed with a 30s cache, always falling back to CREDIT_TIERS.
export async function getTierLimits(tier: string): Promise<TierLimits> {
  // No tier receives automatic daily/monthly credit allowances. Ignore stale DB rows.
  if (tier === "free" || tier === "pro" || tier === "premium") return CREDIT_TIERS[tier];
  const now = Date.now();
  if (!tierConfigCache || now - tierConfigCacheAt > TIER_CONFIG_CACHE_MS) {
    const fromDb = await loadTierConfigFromDb();
    tierConfigCache = fromDb; // may be null — that's fine, we fall back below on every read
    tierConfigCacheAt = now;
  }
  return (tierConfigCache && tierConfigCache[tier]) || CREDIT_TIERS[tier] || CREDIT_TIERS.free;
}

// Admin-only write path — upserts a tier's live limits into `tier_config` and
// invalidates the cache immediately so the change is visible on the very next
// request (not after the 30s window).
export async function setTierLimits(tier: string, dailyAdd: number, maxBalance: number): Promise<boolean> {
  // Automatic refills are retired for every tier. Keep the admin API for compatibility,
  // but reject any attempt to configure a non-zero daily allowance.
  if (!CREDIT_TIERS[tier] || dailyAdd !== 0 || !Number.isSafeInteger(maxBalance) || maxBalance < 0) return false;
  if (!supabaseAdmin) return false;
  try {
    const { error } = await supabaseAdmin
      .from("tier_config")
      .upsert({ tier, daily_add: dailyAdd, max_balance: maxBalance, updated_at: new Date().toISOString() });
    if (error) {
      logSupabaseError("upsert tier_config", error);
      return false;
    }
    tierConfigCache = null; // force reload on next getTierLimits() call
    return true;
  } catch (e) {
    console.error("[creditsStore] setTierLimits threw:", e);
    return false;
  }
}

// Returns the full live tier config (DB values merged over defaults) for the
// admin UI to display and edit.
export async function getAllTierLimits(): Promise<Record<string, TierLimits>> {
  const now = Date.now();
  if (!tierConfigCache || now - tierConfigCacheAt > TIER_CONFIG_CACHE_MS) {
    const fromDb = await loadTierConfigFromDb();
    tierConfigCache = fromDb;
    tierConfigCacheAt = now;
  }
  return {
    ...CREDIT_TIERS,
    ...(tierConfigCache || {}),
    free: CREDIT_TIERS.free,
    pro: CREDIT_TIERS.pro,
    premium: CREDIT_TIERS.premium,
  };
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}
function monthKey(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

// In-memory is now ONLY a fallback for the rare moment Supabase is unreachable —
// never the primary store. If Supabase fails, we degrade gracefully instead of
// crashing, but nothing here is treated as durable.
const emergencyFallbackStore = new Map<string, CreditRecord>();

// Supabase is already unreachable whenever this runs, so tier_config (which
// lives in Supabase) can't be read either — use the hardcoded defaults
// directly rather than trying to await a DB call that will just fail too.
function fallbackGetOrCreate(userId: string, tier: string): CreditRecord {
  const today = todayKey();
  const limits = CREDIT_TIERS[tier] || CREDIT_TIERS.free;
  if (!emergencyFallbackStore.has(userId)) {
    emergencyFallbackStore.set(userId, {
      balance: 0,
      monthlyUsed: 0,
      dailyGiven: 0,
      lastDailyReset: today,
      lastMonthlyReset: monthKey(),
    });
  }
  const rec = emergencyFallbackStore.get(userId)!;
  if (rec.lastDailyReset !== today) {
    const currentMonth = monthKey();
    const isNewMonth = rec.lastMonthlyReset !== currentMonth;
    if (isNewMonth) { rec.monthlyUsed = 0; rec.lastMonthlyReset = currentMonth; }
    const hasHitMonthlyQuota = !isNewMonth && rec.monthlyUsed >= limits.maxBalance;
    if (!hasHitMonthlyQuota) {
      rec.balance = Math.min(rec.balance + limits.dailyAdd, limits.maxBalance);
      rec.dailyGiven = limits.dailyAdd;
    } else {
      rec.dailyGiven = 0;
    }
    rec.lastDailyReset = today;
  }
  return rec;
}

// Small helper so every Supabase error gets logged the same detailed way
// instead of being silently swallowed or replaced with a generic message.
function logSupabaseError(context: string, error: any) {
  console.error(
    `[creditsStore] ${context} failed:`,
    "message=", error?.message,
    "details=", error?.details,
    "hint=", error?.hint,
    "code=", error?.code,
  );
}

// Fetch (or create) a user's credit record, applying the daily top-up if a new
// day has started. This is the ONLY function that should read credit state.
export async function getOrCreateCredits(userId: string, tier: string = "free"): Promise<CreditRecord> {
  const today = todayKey();
  if (!supabaseAdmin) {
    console.warn("⚠️ Supabase unavailable — using emergency in-memory credits fallback");
    return fallbackGetOrCreate(userId, tier);
  }

  try {
    let { data, error } = await supabaseAdmin
      .from("user_credits")
      .select("*")
      .eq("user_id", userId)
      .single();

    // PGRST116 = "no rows found" from .single() — that's expected for a brand
    // new user and is NOT a real error. Anything else is worth logging.
    if (error && error.code !== "PGRST116") {
      logSupabaseError("select user_credits", error);
    }

    if (error || !data) {
      const inserted = await supabaseAdmin
        .from("user_credits")
        .insert({
          user_id: userId,
          balance: 0,
          monthly_used: 0,
          daily_given: 0,
          last_daily_reset: today,
          last_monthly_reset: monthKey(),
        })
        .select()
        .single();

      if (inserted.error) {
        logSupabaseError("insert user_credits", inserted.error);
        throw new Error(`Failed to create credit record: ${inserted.error.message}`);
      }
      data = inserted.data;
      if (!data) throw new Error("Failed to create credit record: insert returned no data");
    }

    // Daily reset is bookkeeping only. It must never write the balance column:
    // a stale read here could otherwise overwrite a concurrent Paystack purchase
    // or usage debit. All wallet balance changes happen through the atomic RPC.
    if (data.last_daily_reset !== today) {
      const currentMonth = monthKey();
      const isNewMonth = data.last_monthly_reset !== currentMonth;
      const updated = await supabaseAdmin
        .from("user_credits")
        .update({
          daily_given: 0,
          last_daily_reset: today,
          monthly_used: isNewMonth ? 0 : data.monthly_used,
          last_monthly_reset: isNewMonth ? currentMonth : data.last_monthly_reset,
        })
        .eq("user_id", userId)
        .select()
        .single();

      if (updated.error) logSupabaseError("daily bookkeeping reset user_credits", updated.error);
      data = updated.data || data;
    }

    return {
      balance: data.balance,
      monthlyUsed: data.monthly_used,
      dailyGiven: data.daily_given,
      lastDailyReset: data.last_daily_reset,
      lastMonthlyReset: data.last_monthly_reset,
    };
  } catch (e) {
    console.error("Credits Supabase error, using emergency fallback:", e);
    return fallbackGetOrCreate(userId, tier);
  }
}

// Deduct credits after a real, verified check that balance is sufficient.
// Returns the new balance, or null if the write failed (caller should treat
// this conservatively — we already checked balance was sufficient before acting).
export async function deductCredits(
  userId: string,
  amount: number,
  reference = `usage:${randomUUID()}`,
  feature = "unspecified",
): Promise<number> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Invalid wallet debit amount");
  if (!supabaseAdmin) throw new Error("Wallet is unavailable; no credits were charged");
  try {
    const { data, error } = await supabaseAdmin.rpc("apply_wallet_transaction", {
      p_user_id: userId,
      p_amount: -amount,
      p_event_type: "usage_debit",
      p_reference: reference,
      p_metadata: { product: "lenory_ai", feature },
    });
    if (error) {
      logSupabaseError("atomic wallet debit", error);
      throw new Error("Wallet debit failed; the task must not continue");
    }
    if (data === null || data === undefined) throw new Error("Insufficient credits");
    const balance = Number(data);
    if (!Number.isSafeInteger(balance) || balance < 0) throw new Error("Wallet returned an invalid balance");
    return balance;
  } catch (e) {
    console.error("[creditsStore] atomic wallet debit failed:", e);
    throw e instanceof Error ? e : new Error("Wallet debit failed");
  }
}

// ── Reusable credit gate ─────────────────────────────────────────────────────
// All features call this before executing. Returns allowed:true for admin, or
// checks balance and returns a user-facing message if the check fails.
export async function checkCreditGate(
  userId: string,
  userEmail: string | null | undefined,
  tier: string,
  cost: number,
  featureName: string,
): Promise<{ allowed: boolean; balance?: number; message?: string; error?: string }> {
  if (userEmail === "felixahuruonye@gmail.com" || cost === 0) return { allowed: true };
  if (!Number.isSafeInteger(cost) || cost < 0) return { allowed: false, error: "INVALID_CREDIT_COST", message: "This service has an invalid credit price." };
  const credits = await getOrCreateCredits(userId, tier);
  if (credits.balance < cost) {
    return {
      allowed: false,
      balance: credits.balance,
      error: "INSUFFICIENT_CREDITS",
      message: `${featureName} costs ${cost} credit${cost !== 1 ? "s" : ""}. Your balance is ${credits.balance} — top up or upgrade your plan to continue.`,
    };
  }
  return { allowed: true, balance: credits.balance };
}

// Reset a user's monthly credit usage + restore their daily allowance (admin action).
// Manually force a user's daily top-up right now (admin action), independent
// of whether their calendar daily-reset window has actually elapsed.
export async function resetDailyCredits(userId: string, _tier: string): Promise<CreditRecord | null> {
  const today = todayKey();
  if (!supabaseAdmin) {
    const rec = emergencyFallbackStore.get(userId);
    if (rec) {
      rec.dailyGiven = 0;
      rec.lastDailyReset = today;
    }
    return rec || null;
  }
  try {
    const { data, error } = await supabaseAdmin
      .from("user_credits")
      .update({ daily_given: 0, last_daily_reset: today, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .select()
      .single();
    if (error) logSupabaseError("resetDailyCredits update", error);
    if (!data) return null;
    return { balance: data.balance, monthlyUsed: data.monthly_used, dailyGiven: data.daily_given, lastDailyReset: data.last_daily_reset, lastMonthlyReset: data.last_monthly_reset };
  } catch (e) {
    console.error("resetDailyCredits error:", e);
    return null;
  }
}

export async function resetMonthlyCredits(userId: string, _tier: string): Promise<CreditRecord | null> {
  const today = todayKey();
  const currentMonth = monthKey();
  if (!supabaseAdmin) {
    const rec = emergencyFallbackStore.get(userId);
    if (rec) {
      rec.monthlyUsed = 0;
      rec.lastMonthlyReset = currentMonth;
      rec.dailyGiven = 0;
      rec.lastDailyReset = today;
    }
    return rec || null;
  }
  try {
    const { data, error } = await supabaseAdmin
      .from("user_credits")
      .update({ monthly_used: 0, last_monthly_reset: currentMonth, daily_given: 0, last_daily_reset: today, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .select()
      .single();
    if (error) logSupabaseError("resetMonthlyCredits update", error);
    if (!data) return null;
    return { balance: data.balance, monthlyUsed: data.monthly_used, dailyGiven: data.daily_given, lastDailyReset: data.last_daily_reset, lastMonthlyReset: data.last_monthly_reset };
  } catch (e) {
    console.error("resetMonthlyCredits error:", e);
    return null;
  }
}

// Add credits (Paystack top-up, admin adjustment). Caps at the tier's maxBalance
// unless uncapped is explicitly requested (e.g. an admin override).
export interface WalletCreditOptions {
  eventType?: "credit_purchase" | "admin_adjustment" | "refund" | "migration";
  reference?: string;
  feature?: string;
  product?: string;
  paymentReference?: string;
  adminActor?: string;
  metadata?: Record<string, unknown>;
}

// All credits enter through the same atomic wallet RPC and receive a ledger entry.
// The legacy positional arguments remain accepted while callers are migrated.
export async function addCredits(
  userId: string,
  amount: number,
  _tier: string = "free",
  _uncapped = false,
  options: WalletCreditOptions = {},
): Promise<number> {
  if (!Number.isSafeInteger(amount) || amount === 0) throw new Error("Invalid wallet adjustment amount");
  if (!supabaseAdmin) throw new Error("Wallet is unavailable; credits were not adjusted");
  const reference = options.reference || `admin-adjustment:${randomUUID()}`;
  const eventType = options.eventType || "admin_adjustment";
  if (amount < 0 && eventType !== "admin_adjustment") throw new Error("Only an audited admin adjustment may debit the wallet through this operation");
  try {
    const { data, error } = await supabaseAdmin.rpc("apply_wallet_transaction", {
      p_user_id: userId,
      p_amount: amount,
      p_event_type: eventType,
      p_reference: reference,
      p_metadata: {
        product: options.product || "lenory_ai",
        feature: options.feature || "wallet_credit",
        payment_reference: options.paymentReference || null,
        admin_actor: options.adminActor || null,
        ...(options.metadata || {}),
      },
    });
    if (error) {
      logSupabaseError("atomic wallet credit", error);
      throw new Error("Wallet credit failed; no balance was changed");
    }
    const balance = Number(data);
    if (!Number.isSafeInteger(balance) || balance < 0) throw new Error("Wallet returned an invalid balance");
    return balance;
  } catch (e) {
    console.error("[creditsStore] atomic wallet credit failed:", e);
    throw e instanceof Error ? e : new Error("Wallet credit failed");
  }
}
export async function hasPurchasedCreditPack(userId: string, minimumCredits: number): Promise<boolean> {
  if (!supabaseAdmin || !Number.isSafeInteger(minimumCredits) || minimumCredits < 1) return false;
  try {
    const { data, error } = await supabaseAdmin
      .from("wallet_ledger")
      .select("id")
      .eq("user_id", userId)
      .eq("event_type", "credit_purchase")
      .gte("amount", minimumCredits)
      .limit(1);
    if (error) { logSupabaseError("credit pack entitlement lookup", error); return false; }
    return !!data?.length;
  } catch (error) {
    console.error("[creditsStore] hasPurchasedCreditPack failed:", error);
    return false;
  }
}

export interface ImageGenerationReservation {
  requestId: string;
  status: "reserved" | "settled" | "refunded";
  reservedCredits: number;
  chargedCredits: number;
}

export async function reserveImageGeneration(input: {
  requestId: string; userId: string; serviceId: string; modelId: string;
  count: number; unitCredits: number; providerUsdEstimate: number;
}): Promise<ImageGenerationReservation> {
  if (!supabaseAdmin) throw new Error("Image billing is unavailable; no generation was started.");
  const { data, error } = await supabaseAdmin.rpc("reserve_image_generation", {
    p_request_id: input.requestId, p_user_id: input.userId,
    p_service_id: input.serviceId, p_model_id: input.modelId,
    p_count: input.count, p_unit_credits: input.unitCredits,
    p_provider_usd_estimate: input.providerUsdEstimate,
  });
  if (error) {
    logSupabaseError("reserve image generation", error);
    throw new Error("Image billing could not reserve the required credits. No image was generated.");
  }
  if (data?.ok === false && data?.reason === "insufficient_credits") {
    throw new Error("You do not have enough credits for this image task. Top up your credits to continue.");
  }
  if (!data || data.status !== "reserved") {
    throw new Error("This image request has already been processed. Start a new request if you still need an image.");
  }
  return {
    requestId: input.requestId,
    status: data.status,
    reservedCredits: Number(data.reserved_credits || 0),
    chargedCredits: Number(data.charged_credits || 0),
  };
}

export async function settleImageGeneration(
  requestId: string, successfulCount: number, failureReason?: string,
): Promise<ImageGenerationReservation> {
  if (!supabaseAdmin) throw new Error("Image billing is unavailable; please contact support.");
  const { data, error } = await supabaseAdmin.rpc("settle_image_generation", {
    p_request_id: requestId,
    p_successful_count: successfulCount,
    p_failure_reason: failureReason || null,
  });
  if (error || !data) {
    if (error) logSupabaseError("settle image generation", error);
    throw new Error("The image result was created, but billing settlement needs admin review.");
  }
  return {
    requestId,
    status: data.status,
    reservedCredits: Number(data.reserved_credits || 0),
    chargedCredits: Number(data.charged_credits || 0),
  };
}

export type TrialFeature = "image_generation" | "image_edit" | "image_full_generation" | "live_ai" | "cbt_generation" | "study_plan_generation";
export interface TrialUsageResult { allowed: boolean; usedCount: number; resetsAt: string | null }
export interface TrialConfig { feature: TrialFeature; freeLimit: number; windowDays: number; enabled: boolean }

export const DEFAULT_TRIAL_CONFIG: TrialConfig[] = [
  { feature: "image_generation", freeLimit: 0, windowDays: 28, enabled: false },
  { feature: "image_edit", freeLimit: 0, windowDays: 28, enabled: false },
  { feature: "image_full_generation", freeLimit: 0, windowDays: 7, enabled: false },
  { feature: "live_ai", freeLimit: 0, windowDays: 28, enabled: false },
  { feature: "cbt_generation", freeLimit: 5, windowDays: 28, enabled: true },
  { feature: "study_plan_generation", freeLimit: 5, windowDays: 28, enabled: true },
];

export async function consumeFeatureTrial(userId: string, feature: TrialFeature): Promise<TrialUsageResult> {
  if (!supabaseAdmin) return { allowed: false, usedCount: 0, resetsAt: null };
  try {
    const { data, error } = await supabaseAdmin.rpc("consume_feature_trial", {
      p_user_id: userId,
      p_feature: feature,
    });
    if (error) {
      logSupabaseError("consume feature trial", error);
      return { allowed: false, usedCount: 0, resetsAt: null };
    }
    const row = Array.isArray(data) ? data[0] : data;
    return {
      allowed: row?.allowed === true,
      usedCount: Number(row?.used_count || 0),
      resetsAt: row?.resets_at || null,
    };
  } catch (error) {
    console.error("[creditsStore] consumeFeatureTrial failed:", error);
    return { allowed: false, usedCount: 0, resetsAt: null };
  }
}

export async function releaseFeatureTrial(userId: string, feature: TrialFeature, resetsAt: string | null): Promise<boolean> {
  if (!supabaseAdmin || !resetsAt) return false;
  try {
    const { data, error } = await supabaseAdmin.rpc("release_feature_trial", {
      p_user_id: userId, p_feature: feature, p_resets_at: resetsAt,
    });
    if (error) { logSupabaseError("release feature trial", error); return false; }
    return data === true;
  } catch (error) {
    console.error("[creditsStore] releaseFeatureTrial failed:", error);
    return false;
  }
}

export async function claimTrialResetNotice(userId: string, feature: TrialFeature, resetsAt: string | null): Promise<boolean> {
  if (!supabaseAdmin || !resetsAt) return false;
  try {
    const { data, error } = await supabaseAdmin.rpc("claim_trial_reset_notice", {
      p_user_id: userId, p_feature: feature, p_resets_at: resetsAt,
    });
    if (error) { logSupabaseError("claim trial reset notice", error); return false; }
    return data === true;
  } catch (error) {
    console.error("[creditsStore] claimTrialResetNotice failed:", error);
    return false;
  }
}

export async function getFeatureTrialConfig(): Promise<TrialConfig[]> {
  if (!supabaseAdmin) return DEFAULT_TRIAL_CONFIG;
  try {
    const { data, error } = await supabaseAdmin.from("feature_trial_config").select("*").order("feature");
    if (error) { logSupabaseError("read feature trial config", error); return DEFAULT_TRIAL_CONFIG; }
    return (data || []).map((row: any) => ({
      feature: row.feature as TrialFeature,
      freeLimit: Number(row.free_limit),
      windowDays: Number(row.window_days),
      enabled: row.enabled === true,
    }));
  } catch (error) {
    console.error("[creditsStore] getFeatureTrialConfig failed:", error);
    return DEFAULT_TRIAL_CONFIG;
  }
}

export async function setFeatureTrialConfig(feature: TrialFeature, freeLimit: number, windowDays: number, enabled: boolean): Promise<boolean> {
  if (!supabaseAdmin || !Number.isSafeInteger(freeLimit) || freeLimit < 0 || !Number.isSafeInteger(windowDays) || windowDays < 1) return false;
  try {
    const { error } = await supabaseAdmin.from("feature_trial_config").upsert({
      feature, free_limit: freeLimit, window_days: windowDays, enabled, updated_at: new Date().toISOString(),
    });
    if (error) { logSupabaseError("update feature trial config", error); return false; }
    return true;
  } catch (error) {
    console.error("[creditsStore] setFeatureTrialConfig failed:", error);
    return false;
  }
}

// ─── Feature credit costs (admin-configurable) ─────────────────────────────
// Defaults used when feature_costs table is missing or a key is absent.
// Admin Dashboard → Credit Usage can override these without code deploys.
export const DEFAULT_FEATURE_COSTS: Record<string, number> = {
  ...imageFeatureDefaults(), // image services, on/off switches and monthly caps (all editable in Admin)
  "voice_transcription_gate": 1,       // min credits to start a transcription
  "voice_transcription_per_5min": 1,   // per 5 minutes of audio
  "format_notes": 3,                   // Gemini structured notebook
  // Free-mode ordinary chat is free; heavy tasks are blocked before provider execution.
  "chat_ultra_simple": 0,
  "chat_ultra_heavy": 0,
  "chat_fast_simple": 0,
  "chat_fast_heavy": 0,
  "chat_vision_simple": 1,
  "chat_vision_medium": 3,
  "chat_vision_heavy": 6,
  // Context is included in the task level; no surprise stacked surcharges.
  "chat_kb_context_extra": 0,
  "chat_long_paste_extra": 0,
  "image_generate": 0,
  "image_edit": 0,
  "live_ai_voice_gate": 0,
  "live_ai_turn_simple": 1,
  "live_ai_turn_tool": 5,
  "kb_folder_chat": 2,
  "kb_quiz": 3,
  "kb_flashcards": 2,
  "video_summarize": 5,
  // Write My Note → Scan notes (OCR + clean). Editable in Admin → Credit Usage.
  "scan_notes_per_page": 1,   // per image/page OCR'd
  "scan_notes_clean": 2,      // one clean pass per Save
  "scan_notes_min": 2,        // minimum charge per scan job
};


let featureCostCache: Record<string, number> | null = null;
let featureCostCacheAt = 0;
const FEATURE_COST_CACHE_MS = 30_000;

const FALLBACK_TYPE = "feature_costs";
async function loadFallback(): Promise<Record<string, number> | null> {
  if (!supabaseAdmin) return null;
  try {
    const { data } = await supabaseAdmin.from("memory_entries").select("content,created_at").eq("type", FALLBACK_TYPE).order("created_at", { ascending: false }).limit(1);
    const row: any = data?.[0];
    if (!row?.content) return null;
    const obj = JSON.parse(row.content);
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj?.costs || {})) { const n = Number(v); if (Number.isFinite(n) && n >= 0) out[k] = n; }
    return Object.keys(out).length ? out : null;
  } catch { return null; }
}
async function loadFeatureCostsFromDb(): Promise<Record<string, number> | null> {
  if (!supabaseAdmin) return null;
  const merged: Record<string, number> = { ...((await loadFallback()) || {}) };
  try {
    const { data, error } = await supabaseAdmin.from("feature_costs").select("*");
    if (!error && data) {
      for (const row of data as any[]) {
        if (!row?.feature) continue;
        const cost = Number(row.cost);
        if (Number.isFinite(cost) && cost >= 0) merged[row.feature] = cost; // dedicated table wins
      }
    }
  } catch {}
  return Object.keys(merged).length > 0 ? merged : null;
}

export async function getFeatureCost(feature: string): Promise<number> {
  const now = Date.now();
  if (!featureCostCache || now - featureCostCacheAt > FEATURE_COST_CACHE_MS) {
    featureCostCache = await loadFeatureCostsFromDb();
    featureCostCacheAt = now;
  }
  if (featureCostCache && feature in featureCostCache) return featureCostCache[feature];
  return DEFAULT_FEATURE_COSTS[feature] ?? 1;
}

export async function getAllFeatureCosts(): Promise<Record<string, number>> {
  const now = Date.now();
  if (!featureCostCache || now - featureCostCacheAt > FEATURE_COST_CACHE_MS) {
    featureCostCache = await loadFeatureCostsFromDb();
    featureCostCacheAt = now;
  }
  return { ...DEFAULT_FEATURE_COSTS, ...(featureCostCache || {}) };
}

export async function setFeatureCost(feature: string, cost: number, adminUserId?: string): Promise<boolean> {
  if (!supabaseAdmin) return false;
  if (!Number.isFinite(cost) || cost < 0 || !feature) return false;
  const value = Math.round(cost);
  // 1) the dedicated table if it exists
  let saved = false;
  try {
    const { error } = await supabaseAdmin.from("feature_costs").upsert({ feature, cost: value, updated_at: new Date().toISOString() });
    saved = !error;
  } catch {}
  // 2) otherwise (or as well) keep every cost in ONE row of memory_entries so saving never fails when the table is missing
  if (adminUserId) {
    try {
      const current = { ...((await loadFallback()) || {}), [feature]: value };
      const { data: old } = await supabaseAdmin.from("memory_entries").select("id").eq("type", FALLBACK_TYPE).eq("user_id", adminUserId);
      const { error } = await supabaseAdmin.from("memory_entries").insert({ id: `fc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, user_id: adminUserId, type: FALLBACK_TYPE, subject: "feature_costs", content: JSON.stringify({ costs: current }) });
      if (!error) { saved = true; for (const r of old || []) await supabaseAdmin.from("memory_entries").delete().eq("id", (r as any).id); }
      else console.error("[creditsStore] feature cost fallback insert failed:", error.message);
    } catch (e) { console.error("[creditsStore] feature cost fallback threw:", e); }
  }
  if (saved) featureCostCache = null;
  return saved;
}
