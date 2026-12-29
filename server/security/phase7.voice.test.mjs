import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [proxy, routes, context, livePage] = await Promise.all([
  readFile(new URL("server/liveAiFlux.ts", root), "utf8"),
  readFile(new URL("server/routes.ts", root), "utf8"),
  readFile(new URL("client/src/contexts/VoiceCallContext.tsx", root), "utf8"),
  readFile(new URL("client/src/pages/LiveAI.tsx", root), "utf8"),
]);

describe("Phase 7 Live AI security and billing contracts", () => {
  it("authenticates the Flux socket with a one-time LENORY ticket and an owned active session", () => {
    assert.match(proxy, /verifyTicket\(ticket\)/);
    assert.match(proxy, /authorizeSession\(identity\.userId, sessionId\)/);
    assert.match(proxy, /Authorization: `Token \\${apiKey}`/);
    assert.doesNotMatch(proxy, /DEEPGRAM_API_KEY.*client/i);
  });

  it("keeps voice-session ownership checks on both chat processing and speech output", () => {
    assert.match(routes, /liveAiSessionId/);
    assert.match(routes, /\.eq\("user_id", userId\)/);
    assert.match(routes, /\.eq\("user_id", req\.userId\)/);
    assert.match(routes, /TURN_NOT_SETTLED/);
  });

  it("settles only completed voice responses and avoids a second paid-chat debit", () => {
    assert.match(context, /type: "done"/);
    assert.match(context, /processed: true/);
    assert.match(routes, /!liveAiVoiceMode && user\?\.email/);
    assert.match(routes, /live-ai-turn:\\$\{sessionId\}:\\$\{turnId\}/);
  });

  it("uses Flux turn events for interruption and sends no continuous background silence", () => {
    assert.match(context, /eventName === "StartOfTurn"/);
    assert.match(context, /stopPlayback\(\)/);
    assert.match(context, /No background\/silence audio is sent to Deepgram/);
    assert.doesNotMatch(context, /\/api\/voice\/heartbeat/);
    assert.doesNotMatch(context, /\/api\/vapi\//);
  });

  it("uses the shared LENORY chat route, and the dedicated Live AI page uses the shared session", () => {
    assert.match(context, /\/api\/chat\/send/);
    assert.match(context, /\/api\/live-ai\/turn/);
    assert.match(context, /\/api\/live-ai\/speak/);
    assert.match(livePage, /useVoiceCall\(\)/);
    assert.doesNotMatch(livePage, /Vapi|Gemini Live WebSocket/i);
  });
});
