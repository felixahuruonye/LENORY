import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getYarnGptApiKey } from "./yarnGptApiKey";

describe("YarnGPT deployment credential normalization", () => {
  it("returns the raw token unchanged", () => {
    assert.equal(getYarnGptApiKey("yg_live_example-token"), "yg_live_example-token");
  });

  it("trims copied whitespace", () => {
    assert.equal(getYarnGptApiKey("  yg_live_example-token\n "), "yg_live_example-token");
  });

  it("removes an accidentally copied Bearer prefix", () => {
    assert.equal(getYarnGptApiKey("Bearer yg_live_example-token"), "yg_live_example-token");
    assert.equal(getYarnGptApiKey("  bearer   yg_live_example-token  "), "yg_live_example-token");
  });

  it("treats missing or whitespace-only configuration as unavailable", () => {
    assert.equal(getYarnGptApiKey(undefined), null);
    assert.equal(getYarnGptApiKey("  "), null);
  });
});
