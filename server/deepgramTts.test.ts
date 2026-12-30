import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeepgramFluxTtsUrl } from "./deepgramTts";

describe("Deepgram Flux TTS URL", () => {
  it("uses the Flux v2 speak batch endpoint and MP3 output", () => {
    const url = new URL(buildDeepgramFluxTtsUrl("Tobi"));
    assert.equal(url.origin, "https://api.deepgram.com");
    assert.equal(url.pathname, "/v2/speak");
    assert.equal(url.searchParams.get("model"), "flux-tobi-en");
    assert.equal(url.searchParams.get("encoding"), "mp3");
  });

  it("defaults to Bukola and rejects unrecognized voice IDs safely", () => {
    assert.equal(new URL(buildDeepgramFluxTtsUrl()).searchParams.get("model"), "flux-bukola-en");
    assert.equal(new URL(buildDeepgramFluxTtsUrl("not-a-real-voice")).searchParams.get("model"), "flux-bukola-en");
  });
});
