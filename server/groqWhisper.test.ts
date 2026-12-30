import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { transcribeWithGroqWhisper } from "./groqWhisper";

describe("Groq Whisper Live AI transcription", () => {
  it("sends WAV audio to the accurate multilingual Whisper model", async () => {
    let requestUrl = "";
    let requestInit: RequestInit | undefined;
    const result = await transcribeWithGroqWhisper(
      new Uint8Array(3200),
      "test-key",
      async (input, init) => {
        requestUrl = String(input);
        requestInit = init;
        return new Response(JSON.stringify({ text: "Hello LENORY." }), { status: 200 });
      },
    );
    assert.equal(requestUrl, "https://api.groq.com/openai/v1/audio/transcriptions");
    assert.equal(result.text, "Hello LENORY.");
    assert.equal(result.model, "whisper-large-v3");
    assert.equal(requestInit?.method, "POST");
    assert.equal((requestInit?.headers as Record<string, string>).Authorization, "Bearer test-key");
    const form = requestInit?.body as FormData;
    assert.equal(form.get("model"), "whisper-large-v3");
    assert.equal(form.get("response_format"), "json");
    assert.equal(form.get("temperature"), "0");
    assert.ok(form.get("file") instanceof Blob);
  });

  it("rejects empty and oversized audio before provider usage", async () => {
    await assert.rejects(() => transcribeWithGroqWhisper(new Uint8Array(0), "key"), /enough speech/);
    await assert.rejects(() => transcribeWithGroqWhisper(new Uint8Array(8 * 1024 * 1024 + 1), "key"), /too long/);
  });

  it("surfaces a safe retry message when Groq is rate limited", async () => {
    await assert.rejects(
      () => transcribeWithGroqWhisper(new Uint8Array(3200), "key", async () => new Response("busy", { status: 429 })),
      /busy right now/,
    );
  });

  it("rejects unsupported model configuration and empty transcripts", async () => {
    await assert.rejects(() => transcribeWithGroqWhisper(new Uint8Array(3200), "key", fetch, "unknown-model"), /not supported/);
    await assert.rejects(
      () => transcribeWithGroqWhisper(new Uint8Array(3200), "key", async () => new Response(JSON.stringify({ text: " " }), { status: 200 })),
      /couldn't make out any speech/,
    );
  });
});
