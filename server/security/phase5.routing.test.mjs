import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../aiRouter.ts", import.meta.url), "utf8");

describe("Strict V1 Free/Paid model routing", () => {
  it("keeps Free mode on Groq only and disables Ultra", () => {
    assert.match(source, /ultra:\s*\{\s*heavy:\s*\[\],\s*simple:\s*\[\]\s*\}/);
    const fastBlock = source.match(/fast:\s*\{([\s\S]*?)\n  \},\n  vision:/)?.[1] || "";
    assert.match(fastBlock, /heavy: \[OSS120, QWEN, OSS20\]/);
    assert.match(fastBlock, /simple: \[OSS20, QWEN, OSS120\]/);
    assert.doesNotMatch(fastBlock, /GEMINI|G35L|G31L|G38|G36|openrouter/i);
  });

  it("filters the failing Gemini 2.0 Flash model from environment overrides", () => {
    assert.ok(source.includes("!/^gemini-2\\.0-flash"));
  });
});
