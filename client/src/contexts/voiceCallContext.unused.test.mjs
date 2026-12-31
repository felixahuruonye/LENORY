import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("VoiceCallContext CI blockers removed", () => {
  const src = readFileSync(new URL("./VoiceCallContext.tsx", import.meta.url), "utf8");
  for (const sym of ["PCM_FRAME_SAMPLES", "downsampleLinear16", "startSpeculativeDraft"]) {
    it(`does not declare unused ${sym}`, () => {
      assert.equal(src.includes(sym), false);
    });
  }
});
