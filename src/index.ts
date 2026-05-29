/**
 * llm-quote-extractor — parse any AI-generated response (ChatGPT,
 * Claude, Gemini, Perplexity, Google AI Overview) for structured
 * brand mentions, cited URLs, ranked recommendations, and platform
 * fingerprint. Pure CPU regex + heuristics — no LLM call required.
 *
 * Output shape:
 *   - brandsNamed:           Title-Case tokens ranked by mention count
 *   - citedUrls:             URL citations with surrounding context
 *   - rankedRecommendations: numbered list items, position-ordered
 *   - detectedPlatform:      chatgpt / claude / gemini / perplexity / aio / unknown
 *   - inputWordCount, sentenceCount, brandDiversity
 *
 * Usage:
 *   import { extractFromLlmText } from "llm-quote-extractor";
 *   const result = extractFromLlmText(pastedResponse);
 *
 * License: MIT
 * Maintainer: Ravi Pillai <ravirdp@gmail.com>
 * Originally extracted from the open-source surface of Citare
 * (https://www.citare.ai/tools/llm-quote-extractor).
 */

export type ExtractedMention = {
  brand: string;
  count: number;
  firstSeenIndex: number;
  context: string; // ~140 char snippet around first mention
};

export type ExtractedUrl = {
  url: string;
  domain: string;
  contextSnippet: string;
};

export type ExtractedRanking = {
  position: number;
  text: string; // the line content
};

export type LlmQuoteExtractionResult = {
  inputWordCount: number;
  inputCharCount: number;
  sentenceCount: number;
  brandsNamed: ExtractedMention[];
  citedUrls: ExtractedUrl[];
  rankedRecommendations: ExtractedRanking[];
  detectedPlatform: "chatgpt" | "claude" | "gemini" | "perplexity" | "aio" | "unknown";
  hasMarkdownLinks: boolean;
  hasNumberedList: boolean;
  // Top-of-output summary insights
  topBrand: string | null;
  brandDiversity: number; // unique brands named
};

// ──────────────────────────────────────────────────────────────────────
// Heuristics

// Common brand-shaped tokens — Title-Case words 2+ chars, NOT at
// sentence starts (start-of-sentence Title-Case is a noise source).
// We pair this with a stopword filter for common non-brand Title words.
const BRAND_CANDIDATE_RE = /\b([A-Z][a-zA-Z0-9]{1,}(?:[.][a-zA-Z]{2,})?)\b/g;

const NON_BRAND_TITLE_WORDS = new Set([
  // Articles, conjunctions, pronouns
  "A", "An", "The", "And", "Or", "But", "If", "When", "While", "Where",
  "I", "You", "They", "We", "It", "He", "She", "This", "That", "These", "Those",
  // Months + days
  "January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December",
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  // Common single-word non-brands that appear capitalised
  "AI", "LLM", "API", "SDK", "URL", "HTTP", "HTTPS", "JSON", "XML", "HTML", "CSS", "JS",
  "SaaS", "B2B", "B2C", "SEO", "GEO", "AEO", "AIO", "CMS", "CRM", "PPC", "ROI", "KPI",
  "OS", "UI", "UX", "PM", "TPM", "EM", "IC", "CTO", "CEO", "CMO", "CFO",
  "US", "USA", "UK", "EU", "EU.", "UK.", "India", "China", "Europe", "USA.",
  "Note", "Tip", "Warning", "Example", "Conclusion", "Summary", "Introduction",
  "What", "How", "Why", "When", "Where", "Which", "Who",
  "Yes", "No", "OK", "Okay",
  "First", "Second", "Third", "Fourth", "Fifth", "Sixth",
  "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Step", "Steps", "Phase", "Stage", "Level", "Tier",
  "Free", "Pro", "Plus", "Premium", "Enterprise", "Standard", "Basic", "Lite",
  "Source", "Sources", "Article", "Articles", "Post", "Posts", "Page", "Pages",
  "Best", "Top", "Better", "Great", "Good",
  // Sentence-leading prepositions
  "In", "On", "At", "By", "For", "With", "From", "To", "Of",
]);

const URL_RE = /https?:\/\/[^\s<>"'\)]+/g;

// Numbered list lines: "1.", "1)", "1 -", "**1.**", etc.
const NUMBERED_LIST_RE = /^\s*(?:\*\*)?(\d{1,2})[\.\)]\s*(?:\*\*)?\s*(.+)$/gm;

// Platform fingerprints — look for telltale signature phrases
const PLATFORM_FINGERPRINTS: Array<{
  platform: LlmQuoteExtractionResult["detectedPlatform"];
  patterns: RegExp[];
}> = [
  {
    platform: "perplexity",
    patterns: [/^\[\d+\]/m, /\b(Pro Search|Perplexity)\b/i, /Sources:\s*$/m],
  },
  {
    platform: "claude",
    patterns: [/I'd be happy to help|I'd like to help/i, /\bClaude\b/, /I should note|It's worth noting/i],
  },
  {
    platform: "chatgpt",
    patterns: [/As an AI language model/i, /ChatGPT|GPT-[345]/i, /Certainly!|Sure!/i],
  },
  {
    platform: "gemini",
    patterns: [/\bGemini\b/, /Google Search/i, /This is a great question/i],
  },
  {
    platform: "aio",
    patterns: [/AI Overview/i, /Generative AI is experimental/i, /Generated overview/i],
  },
];

function detectPlatform(text: string): LlmQuoteExtractionResult["detectedPlatform"] {
  for (const { platform, patterns } of PLATFORM_FINGERPRINTS) {
    const matchCount = patterns.filter((p) => p.test(text)).length;
    if (matchCount >= 1) return platform;
  }
  return "unknown";
}

function extractUrls(text: string): ExtractedUrl[] {
  const found = new Map<string, ExtractedUrl>();
  let m: RegExpExecArray | null;
  const re = new RegExp(URL_RE.source, "g");
  while ((m = re.exec(text))) {
    const raw = m[0].replace(/[.,;!?\)\]]+$/, "");
    if (found.has(raw)) continue;
    let domain = "";
    try {
      domain = new URL(raw).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    const startCtx = Math.max(0, m.index - 60);
    const endCtx = Math.min(text.length, m.index + raw.length + 60);
    const context = text.slice(startCtx, endCtx).replace(/\s+/g, " ").trim();
    found.set(raw, { url: raw, domain, contextSnippet: context });
  }
  return Array.from(found.values());
}

function extractBrands(text: string): ExtractedMention[] {
  const counts = new Map<string, { count: number; firstIdx: number }>();
  let m: RegExpExecArray | null;
  const re = new RegExp(BRAND_CANDIDATE_RE.source, "g");
  while ((m = re.exec(text))) {
    const candidate = m[1];

    // Skip sentence-start Title-Case (likely not a brand)
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    const isSentenceStart = /^\s*$|[.!?]\s+$|^\s*[-*•]\s+$/.test(before);
    if (isSentenceStart) continue;

    // Filter common non-brand title words
    if (NON_BRAND_TITLE_WORDS.has(candidate)) continue;

    // Skip single-letter "brands"
    if (candidate.length < 2) continue;

    const existing = counts.get(candidate);
    if (existing) {
      existing.count++;
    } else {
      counts.set(candidate, { count: 1, firstIdx: m.index });
    }
  }

  return Array.from(counts.entries())
    .filter(([, v]) => v.count >= 1)
    .map(([brand, v]) => {
      const startCtx = Math.max(0, v.firstIdx - 70);
      const endCtx = Math.min(text.length, v.firstIdx + brand.length + 70);
      const context = text.slice(startCtx, endCtx).replace(/\s+/g, " ").trim();
      return { brand, count: v.count, firstSeenIndex: v.firstIdx, context };
    })
    .sort((a, b) => {
      // Primary: count desc. Tiebreak: first-seen asc.
      if (b.count !== a.count) return b.count - a.count;
      return a.firstSeenIndex - b.firstSeenIndex;
    });
}

function extractRankings(text: string): ExtractedRanking[] {
  const items: ExtractedRanking[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(NUMBERED_LIST_RE.source, "gm");
  while ((m = re.exec(text))) {
    const pos = parseInt(m[1], 10);
    const itemText = m[2].trim().slice(0, 250);
    if (pos >= 1 && pos <= 20 && itemText.length > 5) {
      items.push({ position: pos, text: itemText });
    }
  }
  // Sort + de-dupe consecutive same-position numbers (LLMs sometimes
  // restart numbering after a header)
  return items
    .sort((a, b) => a.position - b.position)
    .slice(0, 15);
}

function countSentences(text: string): number {
  // Count [.!?] followed by whitespace OR end-of-string.
  return (text.match(/[.!?]+(?=\s|$)/g) ?? []).length;
}

export function extractFromLlmText(
  input: string | { text: string },
): LlmQuoteExtractionResult {
  const raw = typeof input === "string" ? input : input.text;
  const text = raw.trim();
  if (!text || text.length < 1) {
    throw new Error("Text is empty.");
  }
  if (text.length > 50_000) {
    throw new Error("Text is too long. Max 50,000 characters per extraction.");
  }

  const brandsNamed = extractBrands(text);
  const citedUrls = extractUrls(text);
  const rankedRecommendations = extractRankings(text);
  const detectedPlatform = detectPlatform(text);

  return {
    inputWordCount: text.split(/\s+/).filter(Boolean).length,
    inputCharCount: text.length,
    sentenceCount: countSentences(text),
    brandsNamed: brandsNamed.slice(0, 30), // cap at 30 brand candidates
    citedUrls: citedUrls.slice(0, 30),
    rankedRecommendations,
    detectedPlatform,
    hasMarkdownLinks: /\[[^\]]+\]\([^\)]+\)/.test(text),
    hasNumberedList: rankedRecommendations.length >= 3,
    topBrand: brandsNamed[0]?.brand ?? null,
    brandDiversity: brandsNamed.length,
  };
}
