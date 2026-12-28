import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inspectAndRedactAiPayload, isAiRequestPath } from "./sensitiveGateway";

describe("LENORY sensitive-information gateway", () => {
  it("blocks credentials and authentication secrets before provider routing", () => {
    const samples = [
      "Use this API key: sk-proj-AAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345",
      "password: mySuperSecretPassword123",
      "Private key: -----BEGIN PRIVATE KEY-----",
      "JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signatureislongenough",
      "Google key AIza123456789012345678901234567890123456",
    ];
    for (const text of samples) {
      assert.equal(inspectAndRedactAiPayload({ prompt: text }).action, "block", text);
    }
  });

  it("blocks Luhn-valid payment card numbers", () => {
    const result = inspectAndRedactAiPayload({ prompt: "Card number 4111 1111 1111 1111" });
    assert.equal(result.action, "block");
  });

  it("redacts Nigerian contact details and labelled identity numbers recursively", () => {
    const result = inspectAndRedactAiPayload({
      prompt: "Contact me at student@example.com or 08012345678",
      context: { record: "NIN: 12345678901; Matric No: ALV/2026/12345" },
    });
    assert.equal(result.action, "redact");
    const serialized = JSON.stringify(result.value);
    assert.ok(serialized.includes("[REDACTED_EMAIL]"));
    assert.ok(serialized.includes("[REDACTED_PHONE]"));
    assert.ok(serialized.includes("[REDACTED_ID_NUMBER]"));
    assert.ok(serialized.includes("[REDACTED_STUDENT_ID]"));
    assert.ok(!serialized.includes("student@example.com"));
    assert.ok(!serialized.includes("08012345678"));
  });

  it("leaves ordinary academic prompts unchanged", () => {
    const payload = { prompt: "Explain photosynthesis in simple terms for a secondary school student." };
    const result = inspectAndRedactAiPayload(payload);
    assert.equal(result.action, "allow");
    assert.deepEqual(result.value, payload);
  });

  it("only marks AI request paths for automatic request-body inspection", () => {
    assert.equal(isAiRequestPath("/api/chat/send"), true);
    assert.equal(isAiRequestPath("/api/kb/folders/123/quiz"), true);
    assert.equal(isAiRequestPath("/api/payments/verify"), false);
    assert.equal(isAiRequestPath("/api/credits/topup"), false);
  });
});
