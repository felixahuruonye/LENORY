import { createHmac, timingSafeEqual } from "node:crypto";

// Paystack payment integration for Nigerian market
// CRITICAL: User explicitly requested Paystack (NOT Stripe) for Nigerian market

if (!process.env.PAYSTACK_SECRET_KEY) {
  console.warn("PAYSTACK_SECRET_KEY not found. Payments will not work.");
}

const PAYSTACK_API_BASE = "https://api.paystack.co";

/** Verify Paystack's SHA-512 webhook signature against the exact raw request body. */
export function verifyPaystackWebhookSignature(
  rawBody: Buffer | Uint8Array | string | undefined,
  signature: string,
  secret: string | undefined,
): boolean {
  if (!secret || !rawBody || !/^[a-f0-9]{128}$/i.test(String(signature || ""))) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

interface PaystackInitializeResponse {
  status: boolean;
  message: string;
  data: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

interface PaystackVerifyResponse {
  status: boolean;
  message: string;
  data: {
    id: number;
    status: string;
    reference: string;
    amount: number;
    currency: string;
    metadata: any;
    customer: {
      email: string;
    };
  };
}

export async function initializePayment(
  email: string,
  amount: number, // In kobo (smallest currency unit)
  reference: string,
  metadata?: any,
  // Previously hardcoded to /marketplace for every caller — correct for the
  // course-purchase flow (Marketplace.tsx has the matching verify logic
  // there) but wrong for subscription upgrades, which land on Pricing.tsx
  // instead. Callers now say where their user should land after checkout.
  callbackPath: string = "/marketplace?payment=success"
): Promise<PaystackInitializeResponse> {
  const response = await fetch(`${PAYSTACK_API_BASE}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      amount, // Amount in kobo
      reference,
      metadata,
      callback_url: `${process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || process.env.REPLIT_DOMAINS?.split(",")[0] || "http://localhost:3000"}${callbackPath}`,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Paystack API error: ${error}`);
  }

  return await response.json();
}

export async function verifyPayment(reference: string): Promise<PaystackVerifyResponse> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(String(reference || ""))) {
    throw new Error("Invalid Paystack transaction reference");
  }
  const response = await fetch(`${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Paystack verification error: ${error}`);
  }

  return await response.json();
}

export async function convertNairaToKobo(nairaAmount: number): Promise<number> {
  // 1 Naira = 100 Kobo
  return Math.round(nairaAmount * 100);
}


/** Safe admin diagnostic: verifies the configured key without exposing balances or secrets. */
export async function paystackSelfTest(): Promise<{ configured: boolean; authenticated: boolean | null; mode: "live" | "test" | "unknown" }> {
  const key = process.env.PAYSTACK_SECRET_KEY || "";
  if (!key) return { configured: false, authenticated: false, mode: "unknown" };
  const mode: "live" | "test" | "unknown" = key.startsWith("sk_live_") ? "live" : key.startsWith("sk_test_") ? "test" : "unknown";
  try {
    const response = await fetch(`${PAYSTACK_API_BASE}/balance`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    return { configured: true, authenticated: response.ok, mode };
  } catch {
    return { configured: true, authenticated: false, mode };
  }
}
