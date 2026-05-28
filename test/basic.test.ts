import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractFromLlmText } from "../src/index.js";

describe("extractFromLlmText", () => {
  it("extracts brand candidates", () => {
    const text = "I recommend Linear for project management. Notion is also good.";
    const r = extractFromLlmText(text);
    const brands = r.brandsNamed.map((b) => b.brand);
    assert.ok(brands.includes("Linear"), "should extract Linear");
    assert.ok(brands.includes("Notion"), "should extract Notion");
  });

  it("extracts cited URLs", () => {
    const text = "Check out https://linear.app for fast issue tracking.";
    const r = extractFromLlmText(text);
    assert.equal(r.citedUrls.length, 1);
    assert.equal(r.citedUrls[0]?.domain, "linear.app");
  });

  it("detects numbered recommendations", () => {
    const text = `Top picks:
1. Linear — fast
2. Notion — flexible
3. Asana — broad`;
    const r = extractFromLlmText(text);
    assert.equal(r.rankedRecommendations.length, 3);
    assert.equal(r.rankedRecommendations[0]?.position, 1);
  });

  it("fingerprints Claude signature", () => {
    const text = "I'd be happy to help! Here are some great options.";
    const r = extractFromLlmText(text);
    assert.equal(r.detectedPlatform, "claude");
  });

  it("fingerprints Perplexity footnotes", () => {
    const text = "Linear is popular [1]. Notion is flexible [2].";
    const r = extractFromLlmText(text);
    assert.equal(r.detectedPlatform, "perplexity");
  });

  it("returns sensible stats", () => {
    const text = "One. Two. Three.";
    const r = extractFromLlmText(text);
    assert.equal(r.sentenceCount, 3);
    assert.equal(r.inputWordCount, 3);
  });
});
