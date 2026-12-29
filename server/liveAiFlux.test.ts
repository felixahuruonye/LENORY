import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeepgramFluxUrl, normalizeYarnGptVoice } from "./liveAiFlux";

describe("Phase 7 Live AI provider boundaries", () => {
  it("uses Deepgram Flux v2 with raw 16 kHz linear PCM", () => {
    const url = new URL(buildDeepgramFluxUrl());
    assert.equal(url.origin, "wss://api.deepgram.com");
    assert.equal(url.pathname, "/v2/listen");
    assert.equal(url.searchParams.get("model"), "flux-general-en");
    assert.equal(url.searchParams.get("encoding"), "linear16");
    assert.equal(url.searchParams.get("sample_rate"), "16000");
    assert.equal(url.searchParams.get("eager_eot_threshold"), null);
  });

  it("clamps invalid end-of-turn timeouts", () => {
    assert.equal(new URL(buildDeepgramFluxUrl(10)).searchParams.get("eot_timeout_ms"), "500");
    assert.equal(new URL(buildDeepgramFluxUrl(120000)).searchParams.get("eot_timeout_ms"), "60000");
    assert.equal(new URL(buildDeepgramFluxUrl(Number.NaN)).searchParams.get("eot_timeout_ms"), "3500");
  });

  it("normalizes only the configured YarnGPT voice IDs", () => {
    assert.equal(normalizeYarnGptVoice("IDERA"), "idera");
    assert.equal(normalizeYarnGptVoice("  Osagie "), "osagie");
    assert.equal(normalizeYarnGptVoice("Aoede"), "idera");
    assert.equal(normalizeYarnGptVoice(null), "idera");
  });
});
