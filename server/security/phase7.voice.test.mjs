import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [proxy, routes, context, livePage, migration, readAloud, gallery, queryClient, storage, voiceCatalog, settings, appSource, heySource] = await Promise.all([
  readFile(new URL("server/liveAiFlux.ts", root), "utf8"),
  readFile(new URL("server/routes.ts", root), "utf8"),
  readFile(new URL("client/src/contexts/VoiceCallContext.tsx", root), "utf8"),
  readFile(new URL("client/src/pages/LiveAI.tsx", root), "utf8"),
  readFile(new URL("migrations/20261229_live_ai_turn_records.sql", root), "utf8"),
  readFile(new URL("client/src/lib/useVoice.ts", root), "utf8"),
  readFile(new URL("client/src/pages/VoiceGallery.tsx", root), "utf8"),
  readFile(new URL("client/src/lib/queryClient.ts", root), "utf8"),
  readFile(new URL("server/storage.ts", root), "utf8"),
  readFile(new URL("shared/voiceCatalog.ts", root), "utf8"),
  readFile(new URL("client/src/pages/SettingsPanel.tsx", root), "utf8"),
  readFile(new URL("client/src/App.tsx", root), "utf8"),
  readFile(new URL("client/src/components/HeyLenoryButton.tsx", root), "utf8"),
]);

describe("Phase 7 Live AI provider, security and billing contracts", () => {
  it("requires Deepgram before reserving a Live AI trial and does not require YarnGPT", () => {
    const start = routes.slice(routes.indexOf("app.post('/api/live-ai/voice-start'"));
    const deepgramGuard = start.indexOf('error: "DEEPGRAM_NOT_CONFIGURED"');
    const trialReservation = start.indexOf('consumeFeatureTrial(userId, "live_ai")');
    assert.ok(deepgramGuard >= 0 && deepgramGuard < trialReservation);
    assert.doesNotMatch(start, /YARNGPT|yarngpt/i);
  });

  it("authenticates Flux using a one-time LENORY ticket and an owned active session", () => {
    assert.ok(proxy.includes("verifyTicket(ticket)"));
    assert.ok(proxy.includes("authorizeSession(identity.userId, sessionId)"));
    assert.ok(proxy.includes("process.env.DEEPGRAM_API_KEY"));
    assert.ok(proxy.includes("buildDeepgramFluxUrl()"));
  });

  it("limits unauthenticated WebSocket use and concurrent connections", () => {
    assert.ok(proxy.includes("maxPayload: MAX_CLIENT_PAYLOAD_BYTES"));
    assert.ok(proxy.includes("MAX_SESSION_MS"));
    assert.ok(proxy.includes("activeByUser"));
  });

  it("uses Deepgram Aura as Live AI TTS and Azure as Nigerian fallback", () => {
    const start = routes.indexOf("app.post('/api/live-ai/speak'");
    const end = routes.indexOf("app.post('/api/live-ai/document-upload'", start);
    const speak = routes.slice(start, end);
    assert.ok(speak.includes("api.deepgram.com/v1/speak"));
    assert.ok(speak.includes("aura-2-thalia-en"));
    assert.ok(speak.includes("AZURE_SPEECH_KEY"));
    assert.ok(speak.includes("AZURE_SPEECH_REGION"));
    assert.ok(speak.includes("buildAzureSpeechSsml"));
    assert.doesNotMatch(speak, /yarngpt/i);
  });

  it("uses Microsoft Azure for Read Aloud with idempotent billing and non-empty audio checks", () => {
    const start = routes.indexOf("app.post('/api/tts/azure'");
    const end = routes.indexOf("// ─── ELEVENLABS TTS", start);
    const azure = routes.slice(start, end);
    assert.ok(start >= 0 && end > start);
    assert.ok(azure.includes("AZURE_SPEECH_KEY"));
    assert.ok(azure.includes("AZURE_SPEECH_REGION"));
    assert.ok(azure.includes('req.get("Idempotency-Key")'));
    assert.ok(azure.includes('eq("reference", walletReference)'));
    assert.ok(azure.includes("audio.byteLength"));
    assert.ok(readAloud.includes('"/api/tts/azure"'));
    assert.ok(gallery.includes("await speak(sample, voiceId)"));
  });

  it("keeps Nigerian Azure voice choices allow-listed", () => {
    assert.ok(voiceCatalog.includes("en-NG-EzinneNeural"));
    assert.ok(voiceCatalog.includes("en-NG-AbeoNeural"));
    assert.ok(voiceCatalog.includes("resolveNigerianVoiceId"));
    assert.doesNotMatch(voiceCatalog, /YarnGPT/i);
  });

  it("preserves processed-turn ownership and charges only after first audio bytes", () => {
    assert.ok(routes.includes('from("live_ai_turns")'));
    assert.ok(routes.includes("TURN_NOT_PROCESSED"));
    assert.ok(routes.includes("live-ai-turn:"));
    assert.ok(routes.includes("Commit the wallet debit only after the first real audio bytes arrive"));
    assert.ok(routes.includes('eq("user_id", req.userId)'));
    assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.live_ai_turns"));
    assert.ok(migration.includes("REVOKE ALL PRIVILEGES"));
    assert.ok(storage.includes('from("voice_conversations")'));
  });

  it("keeps shared chat routing, interruptions, output device support and wake phrase", () => {
    assert.ok(context.includes('fetch("/api/chat/send"'));
    assert.ok(context.includes('fetch("/api/live-ai/turn"'));
    assert.ok(context.includes('fetch("/api/live-ai/speak"'));
    assert.ok(context.includes('eventName === "StartOfTurn"'));
    assert.ok(context.includes("stopPlayback()"));
    assert.ok(context.includes("setSinkId"));
    assert.ok(context.includes("No background/silence audio is sent to Deepgram"));
    assert.ok(heySource.includes("hey\\s+lenor"));
    assert.ok(livePage.toLowerCase().includes("end the call"));
    assert.ok(appSource.includes("HeyLenoryButton"));
  });

  it("does not expose the retired YarnGPT route in active Read Aloud or Live AI clients", () => {
    assert.doesNotMatch(readAloud, /yarngpt/i);
    assert.doesNotMatch(context, /yarngpt/i);
    assert.doesNotMatch(gallery, /yarngpt/i);
    assert.ok(queryClient.includes("extraHeaders: Record<string, string> = {}"));
    assert.ok(settings.includes("Microsoft Speech"));
  });
});
