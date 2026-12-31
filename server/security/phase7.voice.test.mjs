import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const [proxy, stt, context] = await Promise.all(
  ["server/liveAiFlux.ts", "server/liveAiStt.ts", "client/src/contexts/VoiceCallContext.tsx"].map((f) => readFile(new URL(f, root), "utf8")),
);

describe("Live AI Deepgram Flux contracts", () => {
  it("streams STT and TTS through server proxies", () => {
    assert.ok(stt.includes("wss://api.deepgram.com/v2/listen"));
    assert.ok(proxy.includes("wss://api.deepgram.com/v2/speak"));
    assert.ok(context.includes("/ws/live-ai-stt"));
    assert.ok(!context.includes("DEEPGRAM_API_KEY"));
  });
  it("drafts early and cancels when the speaker resumes", () => {
    for (const event of ["EagerEndOfTurn", "TurnResumed", "EndOfTurn"]) assert.ok(context.includes(event));
  });
});
