import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../aiRouter.ts", import.meta.url), "utf8");

describe("Strict V1 Free/Paid model routing", () => {
  it("keeps Free mode on Flash-Lite and Groq only, and disables Ultra", () => {
    assert.match(source, /ultra:\s*\{\s*heavy:\s*\[\],\s*simple:\s*\[\]\s*\}/);
    const fastBlock = source.match(/fast:\s*\{([\s\S]*?)\n  \},\n  vision:/)?.[1] || "";
    assert.match(fastBlock, /heavy: \[G35L, OSS120, QWEN, OSS20\]/);
    assert.match(fastBlock, /simple: \[G35L, OSS20, QWEN, OSS120\]/);
    assert.doesNotMatch(fastBlock, /G31L|G38|G36|openrouter|GLM/i);
  });

  it("filters the failing Gemini 2.0 Flash model from environment overrides", () => {
    assert.ok(source.includes("!/^gemini-2\\.0-flash"));
  });
});
