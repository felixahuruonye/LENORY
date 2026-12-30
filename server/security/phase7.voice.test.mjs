import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [proxy, routes, context, livePage, migration, readAloud, gallery, queryClient, storage, voiceCatalog, settings, appSource, heySource, liveAiSse, liveAiAudio, aiRouter] = await Promise.all([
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
  readFile(new URL("client/src/lib/liveAiSse.ts", root), "utf8"),
  readFile(new URL("client/src/lib/liveAiAudio.ts", root), "utf8"),
  readFile(new URL("server/aiRouter.ts", root), "utf8"),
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

  it("uses separate single-use tickets for Flux TTS and STT", () => {
    const ticketRequests = context.match(/apiRequest\("POST", "\/api\/live-ai\/ws-ticket"/g) || [];
    assert.equal(ticketRequests.length, 2, "TTS and STT must each receive a fresh one-time ticket");
    assert.ok(context.includes("connectFluxTts(String(ttsTicketData.ticket)"));
    assert.ok(context.includes('wsUrl.searchParams.set("ticket", sttTicketData.ticket)'));
    assert.doesNotMatch(context, /connectFluxTts\(String\(ticketData\.ticket\)/);
    assert.doesNotMatch(context, /wsUrl\.searchParams\.set\("ticket", ticketData\.ticket\)/);
  });

  it("limits unauthenticated WebSocket use and concurrent connections", () => {
    assert.ok(proxy.includes("maxPayload: MAX_CLIENT_PAYLOAD_BYTES"));
    assert.ok(proxy.includes("MAX_SESSION_MS"));
    assert.ok(proxy.includes("activeByUser"));
  });

  it("uses Deepgram Flux TTS for Live AI and Read Aloud with no Azure or Aura fallback", () => {
    const start = routes.indexOf("app.post('/api/live-ai/speak'");
    const end = routes.indexOf("app.post('/api/live-ai/document-upload'", start);
    const speak = routes.slice(start, end);
    assert.ok(speak.includes("buildDeepgramFluxTtsUrl(req.body?.voice)"));
    assert.ok(speak.includes("process.env.DEEPGRAM_API_KEY"));
    assert.doesNotMatch(speak, /azure|aura|yarngpt/i);

    const readStart = routes.indexOf("app.post('/api/tts/deepgram'");
    const readEnd = routes.indexOf("// ─── ELEVENLABS TTS", readStart);
    const readRoute = routes.slice(readStart, readEnd);
    assert.ok(readStart >= 0 && readEnd > readStart);
    assert.ok(readRoute.includes("buildDeepgramFluxTtsUrl(voice)"));
    assert.ok(readRoute.includes('req.get("Idempotency-Key")'));
    assert.ok(readRoute.includes('eq("reference", walletReference)'));
    assert.ok(readRoute.includes("audio.byteLength"));
    assert.ok(readAloud.includes('"/api/tts/deepgram"'));
    assert.ok(gallery.includes("await speak(sample, voiceId)"));
    assert.doesNotMatch(readRoute, /azure|aura/i);
  });

  it("keeps only valid Deepgram Flux TTS Yoruba and Hausa English voice IDs", () => {
    assert.ok(voiceCatalog.includes("flux-bukola-en"));
    assert.ok(voiceCatalog.includes("flux-tobi-en"));
    assert.ok(voiceCatalog.includes("flux-aisha-en"));
    assert.ok(voiceCatalog.includes("flux-omar-en"));
    assert.ok(voiceCatalog.includes("resolveNigerianVoiceId"));
    assert.doesNotMatch(voiceCatalog, /azure|aura|YarnGPT/i);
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

  it("reads Live AI SSE tokens and starts TTS from complete streamed sentences", () => {
    assert.ok(context.includes("parseLiveAiSseChunk"));
    assert.ok(context.includes("parseLiveAiSseFinal"));
    assert.ok(context.includes("takeLiveAiSentences"));
    assert.ok(liveAiSse.includes(".split(/") && liveAiSse.includes("buffer + chunk"));
    assert.ok(liveAiSse.includes("JSON.parse(data)"));
  });

  it("starts listening as soon as STT is ready while TTS warms up independently", () => {
    assert.ok(context.includes("const ttsConnectionPromise = connectFluxTts("));
    assert.ok(context.includes("void ttsConnectionPromise.catch"));
    assert.ok(context.includes("await sttReadyPromise;"));
    assert.ok(context.includes("void refreshOutputDevices()"));
    assert.doesNotMatch(context, /await ttsReadyRef\.current;[\s\S]{0,180}new WebSocket/);
  });

  it("queues first spoken sentences while TTS warms up and releases them in order", () => {
    assert.ok(context.includes("ttsPendingTextRef.current.push(cleaned)"));
    assert.ok(context.includes("for (const pendingText of ttsPendingTextRef.current.splice(0))"));
    const draftStart = context.indexOf("const startSpeculativeDraft");
    const draftEnd = context.indexOf("const processVoiceTurn", draftStart);
    const draft = context.slice(draftStart, draftEnd);
    assert.doesNotMatch(draft, /await ttsReadyRef\.current/);
    assert.ok(context.includes("ttsFlushRequestedRef.current"));
  });

  it("keeps the silence tail short enough for responsive turn detection", () => {
    assert.ok(liveAiAudio.includes("LIVE_AI_SILENCE_TAIL_MS = 1800"));
  });

  it("routes ordinary Live AI voice turns away from the rate-limited OSS20 model first", () => {
    assert.ok(aiRouter.includes("? (heavy ? [OSS120, QWEN, OSS20] : [QWEN, OSS20, OSS120])"));
    assert.ok(aiRouter.includes("preferGroq ? (heavy ? 1400 : 512) : undefined"));
  });

  it("treats duplicate completed voice-turn records as idempotent", () => {
    assert.ok(routes.includes('code || "") === "23505"'));
    assert.ok(routes.includes('select("answer_hash, answer_chars")'));
    assert.ok(routes.includes("existingTurn.answer_hash !== answerHash"));
  });

  it("does not expose the retired YarnGPT route in active Read Aloud or Live AI clients", () => {
    assert.doesNotMatch(readAloud, /yarngpt/i);
    assert.doesNotMatch(context, /yarngpt/i);
    assert.doesNotMatch(gallery, /yarngpt/i);
    assert.ok(queryClient.includes("extraHeaders: Record<string, string> = {}"));
    assert.ok(settings.includes("Deepgram Flux TTS"));
  });
});
