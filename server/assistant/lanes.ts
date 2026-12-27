/**
 * Who may use which LENORY mode, which mode each student is on, and what each costs.
 *   Free -> Free mode; credit holders and Pro -> Paid mode eligibility. Ultra is disabled in V1.
 * The saved choice lives on the server (memory_entries, type "model_lane"), so a Render
 * restart, a new device or a new chat keeps the same mode until the plan changes.
 */
import { storage } from "../storage";
import type { ChatLane } from "../laneContext";
import { getFeatureCost, getOrCreateCredits } from "../creditsStore";

const ADMIN_EMAIL = "felixahuruonye@gmail.com";
export const PLAN_LANES: Record<string, ChatLane[]> = { free: ["fast"], pro: ["fast", "vision"], premium: ["fast", "vision"] };
const PLAN_DEFAULT: Record<string, ChatLane> = { free: "fast", pro: "fast", premium: "fast" };
export const ALL_LANES: ChatLane[] = ["fast", "vision"];

export interface LaneProfile { lane: ChatLane; allowed: ChatLane[]; plan: string; isAdmin: boolean }
const cache = new Map<string, { saved: ChatLane | null; at: number }>();

async function loadSaved(userId: string, fresh = false): Promise<ChatLane | null> {
  const hit = cache.get(userId);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.saved;
  let saved: ChatLane | null = null;
  try {
    const rows = await storage.getMemoryEntriesByUser(userId);
    const row: any = (rows || []).find((r: any) => r.type === "model_lane");
    const v = row?.data?.lane;
    if (v === "ultra" || v === "fast" || v === "vision") saved = v;
  } catch {}
  cache.set(userId, { saved, at: Date.now() });
  return saved;
}

export async function getLaneProfile(userId: string, user?: any): Promise<LaneProfile> {
  const u = user ?? (await storage.getUser(userId));
  const isAdmin = u?.email === ADMIN_EMAIL;
  const storedPlan = String(u?.subscriptionTier || "free");
  const plan = isAdmin || storedPlan === "premium" ? "pro" : storedPlan;
  const wallet = await getOrCreateCredits(userId, storedPlan);
  const hasPurchasedCredits = wallet.balance > 0;
  const paidEligible = isAdmin || plan === "pro" || hasPurchasedCredits;
  const allowed: ChatLane[] = paidEligible ? ["fast", "vision"] : ["fast"];
  const saved = await loadSaved(userId);
  // Ultra is intentionally excluded for every account, including administrators.
  const lane = saved && allowed.includes(saved) ? saved : PLAN_DEFAULT[plan] || "fast";
  return { lane, allowed, plan, isAdmin };
}

export async function saveLane(userId: string, lane: ChatLane): Promise<void> {
  const rows = await storage.getMemoryEntriesByUser(userId);
  const old = (rows || []).filter((r: any) => r.type === "model_lane");
  await storage.createMemoryEntry({ userId, type: "model_lane", data: { lane } as any } as any);
  for (const r of old) await storage.deleteMemoryEntry(userId, (r as any).id).catch(() => false);
  cache.set(userId, { saved: lane, at: Date.now() });
}

// --- credit cost keys (all editable in Admin > Credit Usage; nothing hard-coded in the chat path) ---
export const laneCostKey = (lane: ChatLane, heavy: boolean) => `chat_${lane}_${heavy ? "heavy" : "simple"}`;
export const laneCost = (lane: ChatLane, heavy: boolean) => getFeatureCost(laneCostKey(lane, heavy));

export type ChatTaskLevel = "simple" | "medium" | "heavy";

/** Conservative preflight classification. Free mode is reserved for short, ordinary chat. */
export function classifyChatTask(input: {
  question?: string;
  hasMedia?: boolean;
  hasKbContext?: boolean;
  isLongPaste?: boolean;
  extraContext?: string;
}): ChatTaskLevel {
  const question = String(input.question || "").trim();
  const extra = String(input.extraContext || "");
  const heavyIntent = /\b(web\s*search|search the web|research|browse|latest|current sources|generate (?:an )?(?:image|file|document)|create (?:an )?(?:image|file|document)|run code|execute|debug code|step by step|multi[- ]step|prove|derive|integral|differentiat|matrix|statistics|regression|chemical equation|physics problem|complex calculation|solve for|essay|long report|comprehensive|write (?:at least )?\\d{4,} words)\b/i;
  if (
    input.hasMedia ||
    input.hasKbContext ||
    input.isLongPaste ||
    question.length > 800 ||
    extra.length > 800 ||
    heavyIntent.test(question)
  ) return "heavy";

  if (
    question.length > 280 ||
    /\b(in detail|with examples|compare and contrast|outline|break down|explain why|summarize this material)\b/i.test(question)
  ) return "medium";

  return "simple";
}

/** A job counts as heavy when it used tools, needed several model steps, or is long in or out. */
export function isHeavyJob(o: { toolsUsed?: string[]; steps?: number; question?: string; answer?: string; hasMedia?: boolean }): boolean {
  return !!(o.toolsUsed?.length || (o.steps || 1) > 1 || (o.question?.length || 0) > 800 || (o.answer?.length || 0) > 2500 || o.hasMedia);
}
