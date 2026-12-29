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

describe("Phase 7 Live AI security and billing contracts", () => {
  it("checks both speech providers before reserving a free-session trial", () => {
    const start = routes.slice(routes.indexOf("app.post('/api/live-ai/voice-start'"));
    const deepgramGuard = start.indexOf('error: "DEEPGRAM_NOT_CONFIGURED"');
    const yarnGuard = start.indexOf('error: "YARNGPT_NOT_CONFIGURED"');
    const trialReservation = start.indexOf('consumeFeatureTrial(userId, "live_ai")');
    assert.ok(deepgramGuard >= 0 && yarnGuard >= 0, "both provider preflight guards must exist");
    assert.ok(deepgramGuard < trialReservation, "Deepgram must be configured before a free trial is reserved");
    assert.ok(yarnGuard < trialReservation, "YarnGPT must be configured before a free trial is reserved");
  });

  it("validates the YarnGPT API key before consuming a Live AI trial", () => {
    const start = routes.indexOf("app.post('/api/live-ai/voice-start'");
    const end = routes.indexOf("app.post('/api/live-ai/turn'", start);
    const voiceStart = routes.slice(start, end);
    const yarnCheck = voiceStart.indexOf('https://api.yarngpt.ai/api/v1/voices');
    const trialReservation = voiceStart.indexOf('consumeFeatureTrial(userId, "live_ai")');
    assert.ok(yarnCheck >= 0);
    assert.ok(yarnCheck < trialReservation, "YarnGPT authentication must pass before a free trial is reserved");
    assert.ok(voiceStart.includes('error: "YARNGPT_INVALID_API_KEY"'));
  });

  it("authenticates Flux using a one-time LENORY ticket and an owned active session", () => {
    assert.ok(proxy.includes("verifyTicket(ticket)"));
    assert.ok(proxy.includes("authorizeSession(identity.userId, sessionId)"));
    assert.ok(proxy.includes("Authorization:"));
    assert.ok(proxy.includes("process.env.DEEPGRAM_API_KEY"));
    assert.ok(proxy.includes("buildDeepgramFluxUrl()"));
  });

  it("limits unauthenticated WebSocket use and concurrent connections", () => {
    assert.ok(proxy.includes("maxPayload: MAX_CLIENT_PAYLOAD_BYTES"));
    assert.ok(proxy.includes("MAX_SESSION_MS"));
    assert.ok(proxy.includes("activeByUser"));
  });

  it("stores each completed voice turn in a server-only table", () => {
    assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.live_ai_turns"));
    assert.ok(migration.includes("REVOKE ALL PRIVILEGES ON TABLE public.live_ai_turns FROM PUBLIC, anon, authenticated"));
    assert.ok(routes.includes('from("live_ai_turns")'));
    assert.ok(routes.includes("voiceTurnProcessed"));
    assert.ok(routes.includes('select("lane, task_level, used_tool, answer_chars, answer_hash")'));
    assert.ok(routes.includes("turn.used_tool"));
    assert.ok(routes.includes("getFeatureCost"));
    assert.doesNotMatch(context, /usedTool/);
  });

  it("settles only an existing processed turn owned by the authenticated user", () => {
    assert.ok(routes.includes("liveAiTurnId"));
    assert.ok(routes.includes("liveAiSessionId"));
    assert.ok(routes.includes("DEEPGRAM_NOT_CONFIGURED"));
    assert.ok(routes.includes('eq("user_id", req.userId)'));
    assert.ok(routes.includes("TURN_NOT_PROCESSED"));
    assert.ok(routes.includes("live-ai-turn:"));
  });

  it("uses the shared LENORY chat response and avoids duplicate chat billing", () => {
    assert.ok(context.includes('fetch("/api/chat/send"'));
    assert.ok(context.includes('fetch("/api/live-ai/turn"'));
    assert.ok(context.includes('fetch("/api/live-ai/speak"'));
    assert.ok(context.includes('event.type === "done"'));
    assert.ok(context.includes("liveAiTurnId: turnId"));
    assert.ok(routes.includes("!liveAiVoiceMode && user?.email"));
  });

  it("interrupts speech on the next user turn and avoids continuous background silence", () => {
    assert.ok(context.includes('eventName === "StartOfTurn"'));
    assert.ok(context.includes("stopPlayback()"));
    assert.ok(context.includes("No background/silence audio is sent to Deepgram"));
    assert.ok(context.includes("setSinkId"));
    assert.doesNotMatch(context, /\/api\/voice\/heartbeat/);
    assert.doesNotMatch(context, /\/api\/vapi\//);
  });

  it("uses a caller-stable YarnGPT idempotency key and never bills empty audio", () => {
    const start = routes.indexOf("app.post('/api/tts/yarngpt'");
    const end = routes.indexOf("// ─── ELEVENLABS TTS", start);
    assert.ok(start >= 0 && end > start, "YarnGPT TTS route must exist");
    const yarnRoute = routes.slice(start, end);
    const emptyAudioGuard = yarnRoute.indexOf("if (arrayBuffer.byteLength === 0)");
    const walletLedgerLookup = yarnRoute.indexOf('from("wallet_ledger")');
    const creditGate = yarnRoute.indexOf("checkCreditGate(userId");
    const creditDeduction = yarnRoute.indexOf("deductCredits(userId, 1, walletReference");
    assert.ok(yarnRoute.includes('req.get("Idempotency-Key")'));
    assert.ok(yarnRoute.includes('"Idempotency-Key": idempotencyKey'));
    assert.ok(emptyAudioGuard >= 0, "empty provider audio must be rejected");
    assert.ok(creditDeduction > emptyAudioGuard, "empty audio must be rejected before credits are deducted");
    assert.ok(walletLedgerLookup >= 0 && walletLedgerLookup < creditGate, "wallet replay lookup must happen before the credit gate");
    assert.ok(yarnRoute.includes('eq("reference", walletReference)'), "wallet reference must identify one synthesis attempt");
    assert.ok(readAloud.includes('"Idempotency-Key": createRequestId()'));
    assert.ok(readAloud.includes('"/api/tts/yarngpt"'));
    assert.ok(gallery.includes("await speak(sample, voiceId)"));
    assert.ok(queryClient.includes("extraHeaders: Record<string, string> = {}"));
  });

  it("creates and reads Live AI voice sessions through the real Supabase client", () => {
    const start = storage.indexOf("async createVoiceConversation(");
    const end = storage.indexOf("async createDocumentUpload(", start);
    const voiceStorage = storage.slice(start, end);
    assert.ok(voiceStorage.includes("await supabaseDb"));
    assert.ok(voiceStorage.includes('.from("voice_conversations")'));
    assert.ok(voiceStorage.includes('.insert({'));
    assert.ok(voiceStorage.includes('.select("*")'));
    assert.doesNotMatch(voiceStorage, /db\.insert\(voiceConversations\)/);
  });

  it("uses only Nigerian YarnGPT voices and never falls back to browser or OpenAI speech", () => {
    assert.ok(voiceCatalog.includes('id: "idera"'));
    assert.ok(voiceCatalog.includes('id: "umar"'));
    assert.ok(voiceCatalog.includes("resolveNigerianVoiceId"));
    assert.ok(gallery.includes("NIGERIAN_VOICES.map"));
    assert.ok(gallery.includes("await speak(sample, voiceId)"));
    assert.doesNotMatch(gallery, /International Voices|OpenAI TTS|\/api\/tts\/openai|Vapi/);
    assert.doesNotMatch(readAloud, /SpeechSynthesis|speechSynthesis|browserSpeak|\/api\/tts\/openai|Vapi/);
    assert.ok(settings.includes('value={voice.id}'));
    assert.doesNotMatch(settings, /OpenAI|Alloy|Nova/);
  });

  it("selects the same Nigerian voice for Live AI replies", () => {
    assert.ok(context.includes("resolveNigerianVoiceId"));
    assert.ok(context.includes('voice: resolveNigerianVoiceId('));
    const speakStart = routes.indexOf("app.post('/api/live-ai/speak'");
    const speakEnd = routes.indexOf("app.post('/api/live-ai/document-upload'", speakStart);
    const speakRoute = routes.slice(speakStart, speakEnd);
    assert.ok(speakRoute.includes("voice: resolveNigerianVoiceId(req.body?.voice)"));
    assert.ok(speakRoute.includes('error: "YARNGPT_INVALID_API_KEY"'));
  });

  it("releases a failed Free trial only once by closing its billing session", () => {
    const speakStart = routes.indexOf("app.post('/api/live-ai/speak'");
    const speakEnd = routes.indexOf("app.post('/api/live-ai/document-upload'", speakStart);
    const speakRoute = routes.slice(speakStart, speakEnd);
    assert.ok(speakRoute.includes("releaseUnusedTrial = async () =>"));
    assert.ok(speakRoute.includes('.is("ended_at", null)'));
    assert.ok(speakRoute.includes('await releaseFeatureTrial(req.userId, "live_ai", session.trial_resets_at)'));
    assert.ok(speakRoute.includes("await releaseUnusedTrial?.()"));
    assert.ok(speakRoute.includes("let speechAudioStarted = false"));
    assert.ok(speakRoute.includes("if (!speechAudioStarted && releaseUnusedTrial)"));
  });

  it("charges a Live AI turn only after YarnGPT has returned audio bytes", () => {
    const turnStart = routes.indexOf("app.post('/api/live-ai/turn'");
    const turnEnd = routes.indexOf("app.post('/api/live-ai/voice-end'", turnStart);
    const speakStart = routes.indexOf("app.post('/api/live-ai/speak'");
    const speakEnd = routes.indexOf("app.post('/api/live-ai/document-upload'", speakStart);
    const turnRoute = routes.slice(turnStart, turnEnd);
    const speakRoute = routes.slice(speakStart, speakEnd);
    assert.doesNotMatch(turnRoute, /deductCredits\(/);
    assert.ok(speakRoute.indexOf("first.value") < speakRoute.indexOf("deductCredits("));
  });

  it("uses the new Live AI page and provides browser output-device selection", () => {
    assert.ok(livePage.includes("useVoiceCall()"));
    assert.ok(livePage.includes("live-ai-output"));
    assert.ok(livePage.includes("Bluetooth"));
    assert.doesNotMatch(livePage, /Vapi|Gemini Live WebSocket/i);
  });
  it("uses a shorter confirmed end-of-turn window without speculative chat requests", () => {
    assert.ok(proxy.includes("buildDeepgramFluxUrl(eotTimeoutMs = 1800)"));
    assert.ok(proxy.includes('url.searchParams.set("eot_timeout_ms", String(safeTimeout))'));
    assert.doesNotMatch(proxy, /eager_eot_threshold/);
    assert.doesNotMatch(context, /EagerEndOfTurn|TurnResumed|prepareVoiceAnswer|pendingEagerTurnRef/);
    assert.ok(context.includes("getLiveAiVoiceCommand"));
  });

  it("ends a Live AI call on a spoken end-call command without sending it to chat", () => {
    assert.ok(context.includes('command === "end_call"'));
    assert.ok(context.includes('endVoiceCall();'));
    assert.ok(context.includes("getLiveAiVoiceCommand"));
  });

  it("offers explicit foreground-only Hey LENORY wake-word mode", () => {
    const wakeButton = settings; // Settings owns voice preferences; the wake listener is global.
    assert.ok(wakeButton.includes("AI Response Voice"));
    assert.ok(appSource.includes("HeyLenoryButton"));
    assert.ok(heySource.includes("lenory_wake_word_enabled"));
    assert.ok(heySource.includes("visibilitychange"));
    assert.ok(heySource.includes("wakeSuspended"));
    assert.ok(heySource.includes("your browser’s speech-recognition service"));
  });

});
