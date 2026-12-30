import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeLiveAiText,
  parseLiveAiSseChunk,
  parseLiveAiSseFinal,
  takeLiveAiSentences,
} from "./liveAiSse";

describe("Live AI SSE streaming parser", () => {
  it("parses multiple JSON token events from one network chunk", () => {
    const parsed = parseLiveAiSseChunk(
      "",
      'data: {"type":"token","token":"Hello"}\n\ndata: {"type":"done","answer":"Hello"}\n\n',
    );
    assert.equal(parsed.buffer, "");
    assert.deepEqual(parsed.events.map((event) => event.type), ["token", "done"]);
    assert.equal(parsed.events[0].token, "Hello");
  });

  it("preserves a partial CRLF frame across network chunks", () => {
    const first = parseLiveAiSseChunk("", 'data: {"type":"token","token":"Hi"}\r\n');
    assert.equal(first.events.length, 0);
    const second = parseLiveAiSseChunk(first.buffer, "\r\n");
    assert.equal(second.events.length, 1);
    assert.equal(second.events[0].token, "Hi");
    assert.equal(second.buffer, "");
  });

  it("parses a final frame even when the response closes without a blank line", () => {
    const parsed = parseLiveAiSseFinal('data: {"type":"done","answer":"Finished"}');
    assert.equal(parsed[0].answer, "Finished");
  });

  it("does not emit the [DONE] protocol marker as an application event", () => {
    const parsed = parseLiveAiSseChunk("", "data: [DONE]\n\n");
    assert.deepEqual(parsed.events, []);
  });
});

describe("Live AI sentence streaming", () => {
  it("emits complete sentences and retains the trailing fragment", () => {
    const split = takeLiveAiSentences("Hello there. This is still");
    assert.deepEqual(split.sentences, ["Hello there."]);
    assert.equal(split.remainder, "This is still");
  });

  it("emits a final punctuated sentence without requiring trailing whitespace", () => {
    const split = takeLiveAiSentences("The answer is forty-two.");
    assert.deepEqual(split.sentences, ["The answer is forty-two."]);
    assert.equal(split.remainder, "");
  });

  it("normalizes streamed token whitespace before comparing the final answer", () => {
    assert.equal(normalizeLiveAiText("  Hello\n  there. "), "Hello there.");
  });
});
