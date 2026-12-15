/**
 * LENORY ACTIONS cost-control engine (fail closed).
 *
 * IMPORTANT — estimated vs actual cost:
 * - `ACTIONS_EST_USD_PER_HOUR` and `estimated_cost_usd` are INTERNAL ACCOUNTING
 *   estimates for quotas and circuit breakers only.
 * - They are NOT Browserbase invoices and must not be shown as "what Browserbase charged".
 * - Actual provider billing is determined solely by Browserbase (browser hours, proxies, etc.).
 *
 * Quotas apply before any session is created. Fail closed on check errors.
 */
import { supabaseDb } from "../db";

export interface CostLimits {
  maxSessionDurationSec: number;
  idleTimeoutSec: number;
  maxConcurrentGlobal: number;
  dailyUserSessionMinutes: number;
  monthlyUserSessionMinutes: number;
  maxTaskMinutes: number;
  /** Estimated USD per browser-hour for reservation accounting */
  estimatedUsdPerHour: number;
  /** Hard monthly USD ceiling across all users (circuit breaker) */
  globalMonthlySpendCeilingUsd: number;
  freeDailyMinutes: number;
  freeMonthlyMinutes: number;
}

export function loadCostLimits(): CostLimits {
  const n = (key: string, def: number) => {
    const v = Number(process.env[key]);
    return Number.isFinite(v) && v >= 0 ? v : def;
  };
  return {
    maxSessionDurationSec: n("ACTIONS_MAX_SESSION_SEC", 15 * 60),
    idleTimeoutSec: n("ACTIONS_IDLE_TIMEOUT_SEC", 3 * 60),
    maxConcurrentGlobal: n("ACTIONS_MAX_CONCURRENT_GLOBAL", 10),
    dailyUserSessionMinutes: n("ACTIONS_DAILY_USER_MINUTES", 30),
    monthlyUserSessionMinutes: n("ACTIONS_MONTHLY_USER_MINUTES", 120),
    maxTaskMinutes: n("ACTIONS_MAX_TASK_MINUTES", 20),
    estimatedUsdPerHour: n("ACTIONS_EST_USD_PER_HOUR", 0.12),
    globalMonthlySpendCeilingUsd: n("ACTIONS_GLOBAL_MONTHLY_SPEND_USD", 50),
    freeDailyMinutes: n("ACTIONS_FREE_DAILY_MINUTES", 10),
    freeMonthlyMinutes: n("ACTIONS_FREE_MONTHLY_MINUTES", 30),
  };
}

export interface UsageReservation {
  reservationId: string;
  userId: string;
  taskId?: string;
  reservedMinutes: number;
  estimatedCostUsd: number;
  createdAt: string;
}

/** Process-local meters (supplemented by DB when available). */
const activeByUser = new Map<string, Set<string>>();
const activeGlobal = new Set<string>();
const reservations = new Map<string, UsageReservation>();
let monthlySpendEstimateUsd = 0;

function monthKey() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function getUserPlanTier(userId: string): Promise<"free" | "paid"> {
  if (!supabaseDb) return "free";
  try {
    const { data } = await supabaseDb.from("users").select("subscription_tier").eq("id", userId).maybeSingle();
    const tier = String(data?.subscription_tier || "free").toLowerCase();
    if (tier === "free" || !tier) return "free";
    return "paid";
  } catch {
    return "free";
  }
}

/** When true, usage DB is required; failures reject new sessions (fail closed). */
function requireUsageDb(): boolean {
  return process.env.ACTIONS_REQUIRE_USAGE_DB !== "0";
}

async function sumUserMinutes(userId: string, sinceIso: string): Promise<{ ok: true; minutes: number } | { ok: false; reason: string }> {
  if (!supabaseDb) {
    if (requireUsageDb()) return { ok: false, reason: "Usage database unavailable; browser sessions blocked (fail closed)." };
    return { ok: true, minutes: 0 };
  }
  try {
    const { data, error } = await supabaseDb
      .from("action_usage")
      .select("duration_sec")
      .eq("user_id", userId)
      .gte("created_at", sinceIso);
    if (error) {
      if (requireUsageDb()) return { ok: false, reason: `Usage check failed: ${error.message}` };
      return { ok: true, minutes: 0 };
    }
    const secs = (data || []).reduce((a: number, r: any) => a + (Number(r.duration_sec) || 0), 0);
    return { ok: true, minutes: secs / 60 };
  } catch (e: any) {
    if (requireUsageDb()) return { ok: false, reason: `Usage check error: ${e?.message || e}` };
    return { ok: true, minutes: 0 };
  }
}

async function sumGlobalSpendThisMonth(): Promise<{ ok: true; spend: number } | { ok: false; reason: string }> {
  if (!supabaseDb) {
    if (requireUsageDb()) return { ok: false, reason: "Usage database unavailable; browser sessions blocked (fail closed)." };
    return { ok: true, spend: monthlySpendEstimateUsd };
  }
  try {
    const start = `${monthKey()}-01T00:00:00.000Z`;
    const { data, error } = await supabaseDb
      .from("action_usage")
      .select("estimated_cost_usd")
      .gte("created_at", start);
    if (error) {
      if (requireUsageDb()) return { ok: false, reason: `Global spend check failed: ${error.message}` };
      return { ok: true, spend: monthlySpendEstimateUsd };
    }
    const spend = (data || []).reduce((a: number, r: any) => a + (Number(r.estimated_cost_usd) || 0), 0);
    return { ok: true, spend };
  } catch (e: any) {
    if (requireUsageDb()) return { ok: false, reason: `Global spend check error: ${e?.message || e}` };
    return { ok: true, spend: monthlySpendEstimateUsd };
  }
}

/**
 * Reserve capacity before creating a browser session. Fail closed on any uncertainty.
 */

/** Cross-instance concurrent slot using action_browser_slots (fail closed on error). */
async function claimDbConcurrentSlot(input: {
  userId: string;
  sessionHint: string;
  reservedMinutes: number;
  estimatedCostUsd: number;
  dailyLimit: number;
  monthlyLimit: number;
  globalSpendCeilingUsd: number;
}): Promise<{ ok: true; reservedMinutes: number; estimatedCostUsd: number } | { ok: false; reason: string }> {
  if (!supabaseDb) {
    if (requireUsageDb()) return { ok: false, reason: "Usage database unavailable; cannot claim browser capacity." };
    return { ok: true, reservedMinutes: input.reservedMinutes, estimatedCostUsd: input.estimatedCostUsd };
  }
  const limits = loadCostLimits();
  try {
    // One database transaction serializes reservations and accounts for open
    // reservations before accepting another session. No per-user session cap.
    const { data, error } = await supabaseDb.rpc("reserve_action_browser_slot", {
      p_user_id: input.userId,
      p_session_hint: input.sessionHint || "",
      p_reserved_minutes: input.reservedMinutes,
      p_estimated_cost_usd: input.estimatedCostUsd,
      p_global_limit: limits.maxConcurrentGlobal,
      p_daily_limit: input.dailyLimit,
      p_monthly_limit: input.monthlyLimit,
      p_global_monthly_spend_ceiling: input.globalSpendCeilingUsd,
    });
    if (error) {
      console.warn("[costControl] atomic capacity reservation unavailable.");
      return { ok: false, reason: "LENORY could not verify browser capacity. Please retry shortly." };
    }
    if (!data?.ok) {
      return { ok: false, reason: String(data?.reason || "Browser capacity or usage allowance reached.") };
    }
    return {
      ok: true,
      reservedMinutes: Math.max(1, Number(data?.reserved_minutes) || input.reservedMinutes),
      estimatedCostUsd: Math.max(0, Number(data?.estimated_cost_usd) || input.estimatedCostUsd),
    };
  } catch {
    return { ok: false, reason: "LENORY could not verify browser capacity. Please retry shortly." };
  }
}

async function releaseDbConcurrentSlot(userId: string, sessionId?: string, taskId?: string): Promise<void> {
  if (!supabaseDb) return;
  const { data, error } = await supabaseDb
    .from("action_browser_slots")
    .select("id,session_hint,session_id")
    .eq("user_id", userId)
    .eq("open", true)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw new Error("Capacity reservation lookup failed.");
  const row = (data || []).find((item: any) =>
    taskId
      ? item.session_hint === taskId || String(item.session_hint || "").startsWith(`${taskId}::`)
      : sessionId && item.session_id === sessionId
  );
  if (!row?.id) return;
  const { error: updateError } = await supabaseDb.from("action_browser_slots")
    .update({ open: false, closed_at: new Date().toISOString(), session_id: sessionId || null })
    .eq("id", row.id);
  if (updateError) throw new Error("Capacity reservation release failed.");
}

export async function reserveBrowserUsage(input: {
  userId: string;
  taskId?: string;
  sessionIdHint?: string;
}): Promise<{ ok: true; reservation: UsageReservation } | { ok: false; reason: string }> {
  const limits = loadCostLimits();
  const userId = input.userId;
  if (!userId) return { ok: false, reason: "Unauthenticated" };

  // Global capacity only; per-user session concurrency is intentionally unlimited.
  if (activeGlobal.size >= limits.maxConcurrentGlobal) {
    return { ok: false, reason: `Global concurrent browser limit reached (${limits.maxConcurrentGlobal})` };
  }

  // Circuit breaker (fail closed if usage DB check fails)
  const globalSpendRes = await sumGlobalSpendThisMonth();
  if (!globalSpendRes.ok) return { ok: false, reason: globalSpendRes.reason };
  const globalSpend = globalSpendRes.spend;
  if (globalSpend >= limits.globalMonthlySpendCeilingUsd) {
    return { ok: false, reason: "Global monthly browser spend ceiling reached. Try again next period." };
  }

  const plan = await getUserPlanTier(userId);
  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const monthStart = `${monthKey()}-01T00:00:00.000Z`;

  const dailyRes = await sumUserMinutes(userId, dayStart);
  if (!dailyRes.ok) return { ok: false, reason: dailyRes.reason };
  const monthlyRes = await sumUserMinutes(userId, monthStart);
  if (!monthlyRes.ok) return { ok: false, reason: monthlyRes.reason };
  const dailyUsed = dailyRes.minutes;
  const monthlyUsed = monthlyRes.minutes;

  const dailyCap = plan === "free" ? limits.freeDailyMinutes : limits.dailyUserSessionMinutes;
  const monthlyCap = plan === "free" ? limits.freeMonthlyMinutes : limits.monthlyUserSessionMinutes;

  // Local-only reservation accounting is used only in explicitly enabled dev mode.
  // Production quotas are checked atomically by the database reservation function.
  let localDailyReserved = 0;
  let localMonthlyReserved = 0;
  let localGlobalReservedUsd = 0;
  if (!supabaseDb && !requireUsageDb()) {
    for (const reservation of reservations.values()) {
      if (reservation.userId !== userId) continue;
      const created = Date.parse(reservation.createdAt);
      if (created >= Date.parse(dayStart)) localDailyReserved += reservation.reservedMinutes;
      if (created >= Date.parse(monthStart)) localMonthlyReserved += reservation.reservedMinutes;
      if (created >= Date.parse(monthStart)) localGlobalReservedUsd += reservation.estimatedCostUsd;
    }
  }

  const dailyRemaining = dailyCap - dailyUsed - localDailyReserved;
  const monthlyRemaining = monthlyCap - monthlyUsed - localMonthlyReserved;
  const reservedMinutes = Math.min(limits.maxTaskMinutes, Math.floor(dailyRemaining), Math.floor(monthlyRemaining));
  if (reservedMinutes <= 0) {
    return { ok: false, reason: "No remaining browser allowance." };
  }

  const estimatedCostUsd = (reservedMinutes / 60) * limits.estimatedUsdPerHour;
  if (!supabaseDb && globalSpend + localGlobalReservedUsd + estimatedCostUsd > limits.globalMonthlySpendCeilingUsd) {
    return { ok: false, reason: "Would exceed global monthly spend ceiling." };
  }

  const slot = await claimDbConcurrentSlot({
    userId,
    sessionHint: input.sessionIdHint || input.taskId || "",
    reservedMinutes,
    estimatedCostUsd,
    dailyLimit: dailyCap,
    monthlyLimit: monthlyCap,
    globalSpendCeilingUsd: limits.globalMonthlySpendCeilingUsd,
  });
  if (!slot.ok) return { ok: false, reason: slot.reason };

  const reservationId = `rsv_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const reservation: UsageReservation = {
    reservationId,
    userId,
    taskId: input.taskId,
    reservedMinutes: slot.reservedMinutes,
    estimatedCostUsd: slot.estimatedCostUsd,
    createdAt: new Date().toISOString(),
  };
  reservations.set(reservationId, reservation);
  return { ok: true, reservation };
}

/** Track an opened session against concurrent quotas (call after session create). */
/** Release a reservation that was never turned into a settled session (create failed / cancelled). */
export function releaseReservation(reservationId: string | undefined | null): void {
  if (!reservationId) return;
  reservations.delete(reservationId);
}

/** Force-close concurrent tracking for a session without settling (use settleBrowserUsage for real closes). */
export function abandonSessionSlot(userId: string, sessionId: string, reservationId?: string) {
  const taskId = reservationId ? reservations.get(reservationId)?.taskId : undefined;
  trackSessionClose(userId, sessionId, taskId);
  releaseReservation(reservationId);
}

export function trackSessionOpen(userId: string, sessionId: string) {

  const set = activeByUser.get(userId) || new Set<string>();
  set.add(sessionId);
  activeByUser.set(userId, set);
  activeGlobal.add(sessionId);
}

export function trackSessionClose(userId: string, sessionId: string, taskId?: string) {
  activeByUser.get(userId)?.delete(sessionId);
  activeGlobal.delete(sessionId);
  void releaseDbConcurrentSlot(userId, sessionId, taskId).catch(() => {
    console.warn("[costControl] browser capacity release will be retried.");
  });
}

export async function settleBrowserUsage(input: {
  userId: string;
  taskId?: string;
  sessionId: string;
  provider: string;
  durationSec: number;
  reservationId?: string;
}): Promise<void> {
  const limits = loadCostLimits();
  const durationSec = Math.max(0, Math.min(input.durationSec, limits.maxSessionDurationSec));
  const estimatedCostUsd = (durationSec / 3600) * limits.estimatedUsdPerHour;
  const usageId = `usage_${input.taskId || input.sessionId}`;

  if (supabaseDb) {
    const { error } = await supabaseDb.from("action_usage").upsert({
      id: usageId,
      user_id: input.userId,
      task_id: input.taskId || null,
      session_id: input.sessionId,
      provider: "cloud",
      duration_sec: durationSec,
      estimated_cost_usd: estimatedCostUsd,
      created_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) {
      console.warn("[costControl] usage settlement pending; capacity reservation retained.");
      throw new Error("LENORY could not finalize browser usage accounting. Cleanup will retry automatically.");
    }
    // Record settled usage before releasing the reserved minutes/cost.
    await releaseDbConcurrentSlot(input.userId, input.sessionId, input.taskId);
  } else if (requireUsageDb()) {
    throw new Error("LENORY usage database is unavailable; capacity reservation retained.");
  }

  monthlySpendEstimateUsd += estimatedCostUsd;
  if (input.reservationId) reservations.delete(input.reservationId);
  activeByUser.get(input.userId)?.delete(input.sessionId);
  activeGlobal.delete(input.sessionId);
}

export function getActiveSessionCounts() {
  return {
    global: activeGlobal.size,
    byUser: Object.fromEntries([...activeByUser.entries()].map(([k, v]) => [k, v.size])),
    limits: loadCostLimits(),
  };
}
