import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [source, lanes, routes, credits] = await Promise.all([
  readFile(new URL("../aiRouter.ts", import.meta.url), "utf8"),
  readFile(new URL("../assistant/lanes.ts", import.meta.url), "utf8"),
  readFile(new URL("../routes.ts", import.meta.url), "utf8"),
  readFile(new URL("../creditsStore.ts", import.meta.url), "utf8"),
]);

describe("Strict V1 Free/Paid model routing", () => {
  it("keeps Free mode on Flash-Lite and Groq only, and disables Ultra", () => {
    assert.match(source, /ultra:\s*\{\s*heavy:\s*\[\],\s*simple:\s*\[\]\s*\}/);
    const fastBlock = source.match(/fast:\s*\{([\s\S]*?)\n  \},\n  vision:/)?.[1] || "";
    assert.match(fastBlock, /heavy: \[G35L, OSS120, QWEN, OSS20\]/);
    assert.match(fastBlock, /simple: \[G35L, OSS20, QWEN, OSS120\]/);
    assert.doesNotMatch(fastBlock, /G31L|G38|G36|openrouter|GLM/i);
  });

  it("keeps Paid Mode on Gemini reasoning models with Groq fallback and Ultra disabled", () => {
    const visionBlock = source.match(/vision:\s*\{([\s\S]*?)\n  \},/i)?.[1] || "";
    assert.match(visionBlock, /heavy: \[G38, G36, G35L, G31L, QWEN\]/);
    assert.match(visionBlock, /simple: \[G35L, G38, G31L, G36, QWEN\]/);
    assert.match(source, /const QWEN = M\("groq"/);
    assert.match(source, /const G38 = M\("gemini"/);
    assert.match(source, /const G35L = M\("gemini"/);
    assert.match(source, /ultra: \{ heavy: \[\], simple: \[\] \}/);
  });

  it("gates Paid Mode to Pro or a positive purchased-credit balance", () => {
    assert.match(lanes, /free: \["fast"\], pro: \["fast", "vision"\]/);
    assert.match(lanes, /const paidEligible = isAdmin \|\| plan === "pro" \|\| hasPurchasedCredits/);
    assert.match(lanes, /const allowed: ChatLane\[\] = paidEligible \? \["fast", "vision"\] : \["fast"\]/);
    assert.match(routes, /LENORY Paid Mode requires Pro or purchased credits/);
    assert.match(routes, /const totalCost = laneId === "vision" \? await getFeatureCost/);
    assert.match(credits, /free: \{ dailyAdd: 0/);
    assert.match(credits, /pro: \{ dailyAdd: 0/);
  });

  it("keeps Free Mode cost-free and restricts it to ordinary chat", () => {
    assert.match(routes, /const totalCost = laneId === "vision" \? await getFeatureCost/);
    assert.match(routes, /if \(laneId === "fast" && taskLevel !== "simple"\)/);
    assert.match(routes, /Free Mode is for ordinary chat/);
  });

  it("filters the failing Gemini 2.0 Flash model from environment overrides", () => {
    assert.ok(source.includes("!/^gemini-2\\.0-flash"));
  });
});
