import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { downsampleToPcm16, encodePcm16Wav, getLiveAiSilenceTailBlocks, LIVE_AI_SILENCE_TAIL_MS } from "./liveAiAudio";

describe("Live AI Whisper microphone audio", () => {
  it("encodes mono 16-bit PCM into a valid WAV container", () => {
    const wav = encodePcm16Wav([0, 1000, -1000], 16000);
    const view = new DataView(wav);
    const text = (offset: number, length: number) => Array.from(new Uint8Array(wav, offset, length), (c) => String.fromCharCode(c)).join("");
    assert.equal(text(0, 4), "RIFF");
    assert.equal(text(8, 4), "WAVE");
    assert.equal(view.getUint32(24, true), 16000);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getUint16(34, true), 16);
    assert.equal(view.getUint32(40, true), 6);
    assert.equal(view.getInt16(46, true), 1000);
    assert.equal(view.getInt16(48, true), -1000);
  });

  it("downsamples microphone audio into signed 16-bit samples", () => {
    const result = downsampleToPcm16(new Float32Array([0, 0.5, -0.5, 1]), 16000, 16000);
    assert.equal(result.length, 4);
    assert.equal(result[1], 16384);
    assert.equal(result[2], -16384);
    assert.equal(result[3], 32767);
  });

  it("uses a short silence tail to finish transcription turns promptly", () => {
    assert.equal(LIVE_AI_SILENCE_TAIL_MS, 1200);
    const blocks = getLiveAiSilenceTailBlocks(48000, 4096);
    assert.ok((blocks * 4096 * 1000) / 48000 >= 1200);
    assert.ok((blocks * 4096 * 1000) / 48000 < 1300);
  });

  it("rejects invalid WAV sample rates", () => {
    assert.throws(() => encodePcm16Wav([1], 0), /Invalid WAV sample rate/);
  });
});
