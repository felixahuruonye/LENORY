import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [proxy, routes, context, whisper, whisperTests, audio, ttsTests] = await Promise.all([
  readFile(new URL("server/liveAiFlux.ts", root), "utf8"),
  readFile(new URL("server/routes.ts", root), "utf8"),
  readFile(new URL("client/src/contexts/VoiceCallContext.tsx", root), "utf8"),
  readFile(new URL("server/groqWhisper.ts", root), "utf8"),
  readFile(new URL("server/groqWhisper.test.ts", root), "utf8"),
  readFile(new URL("client/src/lib/liveAiAudio.ts", root), "utf8"),
  readFile(new URL("server/deepgramTts.ts", root), "utf8"),
]);

describe("Live AI Groq Whisper STT provider contracts", () => {
  it("requires Groq STT and Deepgram TTS before reserving a Live AI trial", () => {
    const start = routes.slice(routes.indexOf("app.post('/api/live-ai/voice-start'"));
    const groqGuard = start.indexOf('error: "GROQ_STT_NOT_CONFIGURED"');
    const ttsGuard = start.indexOf('error: "DEEPGRAM_TTS_NOT_CONFIGURED"');
    const trial = start.indexOf('consumeFeatureTrial(userId, "live_ai")');
    assert.ok(groqGuard >= 0 && groqGuard < trial);
    assert.ok(ttsGuard >= 0 && ttsGuard < trial);
  });

  it("exposes an authenticated transcription endpoint scoped to the active user's session", () => {
    assert.ok(routes.includes("app.post('/api/live-ai/transcribe'"));
    assert.ok(routes.includes('eq("user_id", req.userId)'));
    assert.ok(routes.includes('.is("ended_at", null)'));
    assert.ok(routes.includes("transcribeWithGroqWhisper(file.buffer"));
  });

  it("uses Groq Whisper Large v3 by default and never exposes its API key to the browser", () => {
    assert.ok(whisper.includes("https://api.groq.com/openai/v1/audio/transcriptions"));
    assert.ok(whisper.includes('"whisper-large-v3"'));
    assert.ok(whisper.includes("Authorization:"));
    assert.ok(whisperTests.includes("whisper-large-v3"));
    assert.ok(!context.includes("GROQ_API_KEY"));
  });

  it("keeps Deepgram only as TTS and removes its STT WebSocket path", () => {
    assert.ok(proxy.includes("wss://api.deepgram.com/v2/speak"));
    assert.ok(proxy.includes("DEEPGRAM_API_KEY"));
    assert.ok(!proxy.includes("/v2/listen"));
    assert.ok(!proxy.includes("flux-general-en"));
    assert.ok(!context.includes("/ws/live-ai-flux"));
    assert.ok(!context.includes("/api/live-ai/ws-ticket"));
    assert.ok(context.includes("/ws/live-ai-tts"));
  });

  it("captures low-volume microphone speech and sends WAV audio to Whisper", () => {
    assert.ok(context.includes("VOICE_RMS_THRESHOLD = 0.0025"));
    assert.ok(context.includes("encodePcm16Wav(samples, SAMPLE_RATE)"));
    assert.ok(context.includes('apiRequest("POST", "/api/live-ai/transcribe", form)'));
    assert.ok(audio.includes('write(0, "RIFF")'));
    assert.ok(audio.includes("setInt16"));
  });

  it("preserves streamed AI response and Deepgram TTS output", () => {
    assert.ok(context.includes("parseLiveAiSseChunk"));
    assert.ok(context.includes("takeLiveAiSentences"));
    assert.ok(context.includes("connectFluxTts"));
    assert.ok(context.includes('type: "Speak"'));
    assert.ok(ttsTests.includes("buildDeepgramFluxTtsUrl"));
  });
});
