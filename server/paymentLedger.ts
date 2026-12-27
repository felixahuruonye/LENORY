// Shared idempotency guard for Pro payments. Credit top-ups use the unique
// wallet_ledger reference directly, so payment and wallet credit commit atomically.
import { supabaseAdmin } from "./supabase";

export async function applyProPurchaseAtomic(userId: string, reference: string): Promise<"applied" | "duplicate" | "unavailable"> {
  if (!supabaseAdmin) return "unavailable";
  try {
    const { data, error } = await supabaseAdmin.rpc("apply_pro_purchase", { p_user_id: userId, p_reference: reference });
    if (error) {
      console.error("[paymentLedger] Atomic Pro purchase failed:", error.message);
      return "unavailable";
    }
    const result = Array.isArray(data) ? data[0] : data;
    return result === "applied" || result === "duplicate" ? result : "unavailable";
  } catch (error: any) {
    console.error("[paymentLedger] Atomic Pro purchase failed:", error?.message);
    return "unavailable";
  }
}


export type PaymentClaimResult = "claimed" | "duplicate" | "unavailable";

export async function tryClaimReference(
  reference: string,
  purpose: "credit_topup" | "tier_upgrade",
  userId: string,
  amount: number,
): Promise<PaymentClaimResult> {
  if (!supabaseAdmin) return "unavailable";
  try {
    const { error } = await supabaseAdmin
      .from("processed_payment_references")
      .insert({ reference, purpose, user_id: userId, amount });
    if (!error) return "claimed";
    if (error.code === "23505") return "duplicate";
    console.error("[paymentLedger] Reference claim unavailable; refusing to process payment:", error.message);
    return "unavailable";
  } catch (error: any) {
    console.error("[paymentLedger] Reference claim threw; refusing to process payment:", error?.message);
    return "unavailable";
  }
}

/** Release a Pro payment claim only when the subscription write did not commit. */
export async function releasePaymentReference(
  reference: string,
  purpose: "credit_topup" | "tier_upgrade",
  userId: string,
): Promise<void> {
  if (!supabaseAdmin) return;
  try {
    const { error } = await supabaseAdmin
      .from("processed_payment_references")
      .delete()
      .eq("reference", reference)
      .eq("purpose", purpose)
      .eq("user_id", userId);
    if (error) console.error("[paymentLedger] Could not release failed payment claim:", error.message);
  } catch (error: any) {
    console.error("[paymentLedger] Could not release failed payment claim:", error?.message);
  }
}
