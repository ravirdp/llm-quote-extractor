import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractFromLlmText } from "../src/index.js";

describe("extractFromLlmText", () => {
  it("extracts brand candidates (mid-sentence Title-Case)", () => {
    // Brands extracted only when mid-sentence (sentence-start tokens are
    // intentionally skipped to reduce false positives).
    const text =
      "For project management, I recommend Linear because it is fast. For knowledge base needs, choose Notion since it is flexible.";
    const r = extractFromLlmText(text);
    const brands = r.brandsNamed.map((b) => b.brand);
    assert.ok(brands.includes("Linear"), `should extract Linear; got ${brands.join(",")}`);
    assert.ok(brands.includes("Notion"), `should extract Notion; got ${brands.join(",")}`);
  });

  it("extracts cited URLs", () => {
    const text = "Check out https://linear.app for fast issue tracking.";
    const r = extractFromLlmText(text);
    assert.equal(r.citedUrls.length, 1);
    assert.equal(r.citedUrls[0]?.domain, "linear.app");
  });

  it("detects numbered recommendations", () => {
    const text = `Top picks:
1. Linear — fast modern issue tracker
2. Notion — flexible knowledge base
3. Asana — broad PM tool`;
    const r = extractFromLlmText(text);
    assert.equal(r.rankedRecommendations.length, 3);
    assert.equal(r.rankedRecommendations[0]?.position, 1);
  });

  it("fingerprints Claude signature", () => {
    const text =
      "I'd be happy to help! Here are some great options for project management.";
    const r = extractFromLlmText(text);
    assert.equal(r.detectedPlatform, "claude");
  });

  it("fingerprints Perplexity footnotes (line-start brackets)", () => {
    const text = `Linear is popular for engineering teams.

[1] https://linear.app
[2] https://blog.linear.app`;
    const r = extractFromLlmText(text);
    assert.equal(r.detectedPlatform, "perplexity");
  });

  it("returns sensible stats", () => {
    const text = "One. Two. Three.";
    const r = extractFromLlmText(text);
    assert.equal(r.sentenceCount, 3);
    assert.equal(r.inputWordCount, 3);
  });

  it("accepts both string and {text} input shapes", () => {
    const stringResult = extractFromLlmText("Hello world.");
    const objectResult = extractFromLlmText({ text: "Hello world." });
    assert.equal(stringResult.inputWordCount, objectResult.inputWordCount);
  });

  it("throws on empty input", () => {
    assert.throws(() => extractFromLlmText(""), /empty/i);
  });
});
