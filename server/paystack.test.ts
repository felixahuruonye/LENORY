import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  convertNairaToKobo,
  initializePayment,
  paystackSelfTest,
  verifyPayment,
  verifyPaystackWebhookSignature,
} from "./paystack";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.PAYSTACK_SECRET_KEY;
});

const repoRoot = new URL("../", import.meta.url);
const [paymentRoutes, walletMigration] = await Promise.all([
  readFile(new URL("../server/routes.ts", import.meta.url), "utf8"),
  readFile(new URL("../migrations/20261227_phase4_wallet_atomic_trials.sql", import.meta.url), "utf8"),
]);

describe("Paystack integration without live charges", () => {
  it("converts NGN to kobo without rounding errors", async () => {
    assert.equal(await convertNairaToKobo(5000), 500000);
    assert.equal(await convertNairaToKobo(12.34), 1234);
  });

  it("verifies webhook HMAC against the exact raw body using constant-time comparison", () => {
    const secret = "sk_test_lenory_unit_test_only";
    const rawBody = Buffer.from('{"event":"charge.success","data":{"reference":"test_ref_123"}}');
    const signature = createHmac("sha512", secret).update(rawBody).digest("hex");
    assert.equal(verifyPaystackWebhookSignature(rawBody, signature, secret), true);
    assert.equal(verifyPaystackWebhookSignature(Buffer.from(rawBody.toString() + " "), signature, secret), false);
    assert.equal(verifyPaystackWebhookSignature(rawBody, "bad-signature", secret), false);
    assert.equal(verifyPaystackWebhookSignature(undefined, signature, secret), false);
    assert.equal(verifyPaystackWebhookSignature(rawBody, signature, undefined), false);
  });

  it("initializes a payment with the exact amount and server-owned metadata (mocked network)", async () => {
    let requestUrl = "";
    let requestBody: any;
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
      requestUrl = String(input);
      requestBody = JSON.parse(String(init?.body || "{}"));
      return new Response(JSON.stringify({
        status: true,
        message: "Authorization URL created",
        data: { authorization_url: "https://checkout.test/authorize", access_code: "test_access", reference: "sub_test_123" },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const result = await initializePayment(
      "lenory-qa@example.invalid",
      500000,
      "sub_test_123",
      { userId: "qa-user", tierId: "pro", email: "lenory-qa@example.invalid" },
      "/pricing?payment=success",
    );
    assert.equal(requestUrl, "https://api.paystack.co/transaction/initialize");
    assert.equal(requestBody.amount, 500000);
    assert.equal(requestBody.currency, undefined);
    assert.equal(requestBody.reference, "sub_test_123");
    assert.equal(requestBody.metadata.tierId, "pro");
    assert.match(requestBody.callback_url, /\/pricing\?payment=success$/);
    assert.equal(result.data.reference, "sub_test_123");
  });

  it("rejects malformed verification references before making a network request", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    await assert.rejects(() => verifyPayment("../invalid"), /Invalid Paystack transaction reference/);
    assert.equal(calls, 0);
  });

  it("keeps webhook verification, account matching and wallet reconciliation server-owned", () => {
    const signatureCheck = paymentRoutes.indexOf("verifyPaystackWebhookSignature(req.rawBody, signature, secret)");
    const eventRead = paymentRoutes.indexOf("const event = req.body || {};", signatureCheck);
    assert.ok(signatureCheck >= 0 && eventRead > signatureCheck, "raw-body HMAC must be checked before event processing");
    assert.match(paymentRoutes, /data\.status !== "success" \|\| data\.currency !== "NGN"/);
    assert.match(paymentRoutes, /Number\(data\.amount\) !== 500000/);
    assert.match(paymentRoutes, /paymentEmailMatches\(targetUser\.email, data\.customer\?\.email\)/);
    assert.ok(paymentRoutes.includes('reference: `paystack:${reference}`'));
    assert.match(paymentRoutes, /rpc\("apply_pro_purchase"/);
    assert.match(walletMigration, /CREATE OR REPLACE FUNCTION public\.apply_wallet_transaction/);
    assert.match(walletMigration, /ON CONFLICT \(reference\) DO NOTHING/);
    assert.match(walletMigration, /CREATE OR REPLACE FUNCTION public\.apply_pro_purchase/);
  });

  it("checks credentials with a read-only balance request and identifies test mode", async () => {
    process.env.PAYSTACK_SECRET_KEY = "sk_test_lenory_unit_test_only";
    let requestUrl = "";
    globalThis.fetch = (async (input: any) => {
      requestUrl = String(input);
      return new Response(JSON.stringify({ status: true, data: [] }), { status: 200 });
    }) as typeof fetch;
    const result = await paystackSelfTest();
    assert.equal(requestUrl, "https://api.paystack.co/balance");
    assert.deepEqual(result, { configured: true, authenticated: true, mode: "test" });
  });
});
