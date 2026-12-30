import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getLiveAiSilenceTailBlocks, LIVE_AI_SILENCE_TAIL_MS } from "./liveAiAudio";

describe("Live AI Flux silence tail", () => {
  it("forwards at least the configured silence duration at 44.1 kHz", () => {
    const blocks = getLiveAiSilenceTailBlocks(44100, 4096, 4500);
    assert.ok((blocks * 4096 * 1000) / 44100 >= 4500);
  });

  it("forwards at least the configured silence duration at 48 kHz", () => {
    const blocks = getLiveAiSilenceTailBlocks(48000, 4096, 4500);
    assert.ok((blocks * 4096 * 1000) / 48000 >= 4500);
  });

  it("uses a short silence tail for low-latency voice turns", () => {
    assert.equal(LIVE_AI_SILENCE_TAIL_MS, 1800);
    const blocks = getLiveAiSilenceTailBlocks(48000, 4096);
    const forwardedMs = (blocks * 4096 * 1000) / 48000;
    assert.ok(forwardedMs >= LIVE_AI_SILENCE_TAIL_MS);
    assert.ok(forwardedMs < 1900);
  });

  it("returns a safe minimum for invalid audio dimensions", () => {
    assert.equal(getLiveAiSilenceTailBlocks(0, 4096), 1);
    assert.equal(getLiveAiSilenceTailBlocks(48000, 0), 1);
    assert.equal(getLiveAiSilenceTailBlocks(48000, 4096, Number.NaN), 1);
  });
});
