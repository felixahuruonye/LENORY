import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildAzureSpeechSsml, resolveAzureSpeechVoice } from "./azureSpeech";

describe("Microsoft Azure Nigerian speech", () => {
  it("allows only the two configured Nigerian neural voices", () => {
    assert.equal(resolveAzureSpeechVoice("Ezinne"), "en-NG-EzinneNeural");
    assert.equal(resolveAzureSpeechVoice("en-NG-AbeoNeural"), "en-NG-AbeoNeural");
    assert.equal(resolveAzureSpeechVoice("unknown"), "en-NG-EzinneNeural");
  });

  it("escapes user text before embedding it in SSML", () => {
    const ssml = buildAzureSpeechSsml("A < B & C", "en-NG-EzinneNeural");
    assert.ok(ssml.includes("A &lt; B &amp; C"));
    assert.ok(ssml.includes('voice name="en-NG-EzinneNeural"'));
    assert.ok(ssml.includes('xml:lang="en-NG"'));
  });

  it("caps synthesis input length", () => {
    const ssml = buildAzureSpeechSsml("x".repeat(13000), "en-NG-AbeoNeural");
    assert.ok(ssml.includes(`>${"x".repeat(12000)}</voice>`));
    assert.ok(!ssml.includes(`>${"x".repeat(12001)}</voice>`));
  });
});
