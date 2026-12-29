import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeepgramFluxUrl } from "./liveAiFlux";

describe("Phase 7 Live AI provider boundaries", () => {
  it("uses Deepgram Flux v2 with raw 16 kHz linear PCM", () => {
    const url = new URL(buildDeepgramFluxUrl());
    assert.equal(url.origin, "wss://api.deepgram.com");
    assert.equal(url.pathname, "/v2/listen");
    assert.equal(url.searchParams.get("model"), "flux-general-en");
    assert.equal(url.searchParams.get("encoding"), "linear16");
    assert.equal(url.searchParams.get("sample_rate"), "16000");
    assert.equal(url.searchParams.get("eot_threshold"), "0.7");
    assert.equal(url.searchParams.get("eager_eot_threshold"), null);
  });

  it("clamps invalid end-of-turn timeouts", () => {
    assert.equal(new URL(buildDeepgramFluxUrl(10)).searchParams.get("eot_timeout_ms"), "500");
    assert.equal(new URL(buildDeepgramFluxUrl(120000)).searchParams.get("eot_timeout_ms"), "60000");
    assert.equal(new URL(buildDeepgramFluxUrl(Number.NaN)).searchParams.get("eot_timeout_ms"), "3500");
  });

});
