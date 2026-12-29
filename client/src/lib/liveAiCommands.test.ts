import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getLiveAiVoiceCommand } from "./liveAiCommands";

describe("Live AI voice commands", () => {
  it("ends a call on direct end-call phrases", () => {
    for (const phrase of ["end the call", "end call", "end this call", "please end the call", "end the call now", "hang up", "disconnect", "hey Lenory, end the call", "goodbye Lenory"]) {
      assert.equal(getLiveAiVoiceCommand(phrase), "end_call", phrase);
    }
  });

  it("stops playback on direct stop-speaking phrases", () => {
    for (const phrase of ["stop talking", "stop speaking", "please be quiet", "hey Lenory, stop talking"]) {
      assert.equal(getLiveAiVoiceCommand(phrase), "stop_speaking", phrase);
    }
  });

  it("does not mistake questions or unrelated speech for call controls", () => {
    for (const phrase of ["how do I end the call?", "I want to end the call later", "can you stop talking about school?", "end the conversation tomorrow"]) {
      assert.equal(getLiveAiVoiceCommand(phrase), null, phrase);
    }
  });
});
