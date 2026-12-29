import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { takeSpeechReadyChunks } from "./cartesiaRealtimeTts";

describe("Cartesia live speech phrase buffering", () => {
  it("keeps short partial text until a phrase boundary is available", () => {
    assert.deepEqual(takeSpeechReadyChunks("This is a short phrase"), {
      chunks: [], remainder: "This is a short phrase",
    });
  });

  it("releases completed phrases without splitting individual words", () => {
    const result = takeSpeechReadyChunks("This is the first complete phrase, and this is still arriving");
    assert.deepEqual(result.chunks, ["This is the first complete phrase,"]);
    assert.equal(result.remainder, "and this is still arriving");
  });

  it("releases remaining text when the model finishes", () => {
    assert.deepEqual(takeSpeechReadyChunks("The final short answer.", true), {
      chunks: ["The final short answer."], remainder: "",
    });
  });

  it("bounds long unpunctuated output at a word boundary", () => {
    const text = "word ".repeat(30).trim();
    const result = takeSpeechReadyChunks(text);
    assert.ok(result.chunks.length > 0);
    assert.ok(result.chunks.every((chunk) => !chunk.endsWith("word") || chunk.split(" ").length > 1));
    assert.ok(result.remainder.length < text.length);
  });
});
