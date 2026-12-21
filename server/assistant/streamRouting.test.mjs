import { describe, it } from "node:test";
import assert from "node:assert/strict";

function preferNativeStream(opts) {
  const toolIntentLikely =
    opts.forceDiagram ||
    opts.forceImage ||
    opts.browserIntent.test(opts.lastUser) ||
    opts.heavyIntent.test(opts.lastUser) ||
    opts.toolish.test(opts.lastUser) ||
    opts.toolIntentMatched;
  return opts.step === 0 && opts.toolsUsedCount === 0 && !toolIntentLikely;
}

function mayFailoverToNextProvider(tokensEmitted) {
  return tokensEmitted === 0;
}

const BROWSER = /\b(browser|browse|website)\b|https?:\/\//i;
const HEAVY = /\b(pdf|docx|search|research|image|file|download|generate|create|knowledge base)\b/i;
const TOOLISH = /\b(search|google|browse|browser|web|image|picture|file|pdf|code|run|save|folder|memory|tool|download|generate|create|make|url|http|research|news)\b/i;

describe("preferNativeStream", () => {
  it("streams ordinary educational questions", () => {
    assert.equal(
      preferNativeStream({
        step: 0, toolsUsedCount: 0, forceDiagram: false, forceImage: false,
        lastUser: "Explain photosynthesis in simple terms",
        browserIntent: BROWSER, heavyIntent: HEAVY, toolish: TOOLISH, toolIntentMatched: false,
      }),
      true,
    );
  });

  it("does not stream web search requests", () => {
    assert.equal(
      preferNativeStream({
        step: 0, toolsUsedCount: 0, forceDiagram: false, forceImage: false,
        lastUser: "Search for the latest JAMB syllabus",
        browserIntent: BROWSER, heavyIntent: HEAVY, toolish: TOOLISH, toolIntentMatched: false,
      }),
      false,
    );
  });

  it("does not stream browser/file/image intents", () => {
    for (const lastUser of [
      "Open https://example.com in the browser",
      "Generate a PDF of this lesson",
      "Create an image of the solar system",
    ]) {
      assert.equal(
        preferNativeStream({
          step: 0, toolsUsedCount: 0, forceDiagram: false,
          forceImage: /image/i.test(lastUser),
          lastUser, browserIntent: BROWSER, heavyIntent: HEAVY, toolish: TOOLISH, toolIntentMatched: false,
        }),
        false,
        lastUser,
      );
    }
  });

  it("does not stream after tools already ran", () => {
    assert.equal(
      preferNativeStream({
        step: 1, toolsUsedCount: 1, forceDiagram: false, forceImage: false,
        lastUser: "Explain photosynthesis",
        browserIntent: BROWSER, heavyIntent: HEAVY, toolish: TOOLISH, toolIntentMatched: false,
      }),
      false,
    );
  });
});

describe("mayFailoverToNextProvider", () => {
  it("allows failover before any token", () => {
    assert.equal(mayFailoverToNextProvider(0), true);
  });
  it("blocks failover after partial output", () => {
    assert.equal(mayFailoverToNextProvider(12), false);
    assert.equal(mayFailoverToNextProvider(1), false);
  });
});
