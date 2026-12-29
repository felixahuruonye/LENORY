import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CARTESIA_API_VERSION,
  CARTESIA_MAX_CLIP_BYTES,
  clonePrivateCartesiaVoice,
  createCartesiaTtsAccessToken,
  deleteCartesiaVoice,
} from "./cartesia";

describe("Cartesia provider boundaries", () => {
  it("mints a short-lived TTS-only browser token", async () => {
    let request: RequestInit | undefined;
    const token = await createCartesiaTtsAccessToken("test-secret", async (_input, init) => {
      request = init;
      return new Response(JSON.stringify({ token: "short-lived", expires_in: 60 }), { status: 200 });
    });
    assert.deepEqual(token, { token: "short-lived", expiresInSeconds: 60 });
    assert.equal(request?.method, "POST");
    assert.equal((request?.headers as Record<string, string>)["Cartesia-Version"], CARTESIA_API_VERSION);
    assert.deepEqual(JSON.parse(String(request?.body)), { grants: { tts: true }, expires_in: 60 });
    assert.equal((request?.headers as Record<string, string>).Authorization, "Bearer test-secret");
  });

  it("rejects missing API keys and invalid recording sizes before network calls", async () => {
    await assert.rejects(() => createCartesiaTtsAccessToken(""));
    await assert.rejects(() => clonePrivateCartesiaVoice({
      apiKey: "key", clip: Buffer.alloc(9_999), mimeType: "audio/wav",
      filename: "sample.wav", name: "My voice", fetcher: async () => { throw new Error("must not call"); },
    }));
    assert.equal(CARTESIA_MAX_CLIP_BYTES, 16 * 1024 * 1024);
  });

  it("uploads a private English clone and never requests public access", async () => {
    let request: RequestInit | undefined;
    const result = await clonePrivateCartesiaVoice({
      apiKey: "test-secret",
      clip: Buffer.alloc(12_000, 1),
      mimeType: "audio/wav",
      filename: "sample.wav",
      name: "My voice",
      fetcher: async (_input, init) => {
        request = init;
        return new Response(JSON.stringify({ id: "voice-12345678-1234-1234", name: "My voice", language: "en", access: "private" }), { status: 200 });
      },
    });
    assert.equal(result.access, "private");
    assert.equal(result.id, "voice-12345678-1234-1234");
    assert.ok(request?.body instanceof FormData);
    assert.equal((request?.body as FormData).get("access"), "private");
    assert.equal((request?.body as FormData).get("language"), "en");
  });

  it("validates voice IDs before deleting", async () => {
    await assert.rejects(() => deleteCartesiaVoice("key", "bad", async () => new Response(null, { status: 204 })));
  });
});
