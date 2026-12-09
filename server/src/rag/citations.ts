import type { RetrievedChunk } from "./retrieve";

export interface Citation {
  marker: number;        // the [n] used in the answer text; always 1, 2, 3… in order of appearance
  documentId: string;
  title: string;
  page: number | null;
  snippet: string;       // the part of the passage that supports the answer; shown when a card expands
}

export interface ParsedAnswer {
  answer: string;
  grounded: boolean;
  followUps: string[];
  citations: Citation[];
  /**
   * For each citation (same order): the 0-based index of the retrieved passage it came from.
   * Internal. Markers are renumbered for display, so they no longer equal passage positions.
   * Not sent to clients.
   */
  citedIndexes: number[];
}

const SNIPPET_LEN = 400;
const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const normalizeDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)));

// ---------------------------------------------------------------------------
// Matching text: used to find which sentence of a passage supports the answer
// ---------------------------------------------------------------------------
function fold(s: string): string {
  return normalizeDigits(
    s
      .normalize("NFKC")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // diacritics, tatweel
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
  ).toLowerCase();
}

const STOP = new Set(
  [
    "في", "من", "على", "الى", "إلى", "عن", "أن", "ان", "إن", "ما", "هذا", "هذه", "ذلك", "التي", "الذي",
    "الذين", "كل", "او", "أو", "لا", "عند", "ثم", "قد", "كان", "يتم", "هو", "هي", "به", "بها", "له", "لها",
    "كما", "اذا", "إذا", "حيث", "بعد", "قبل", "لكن", "مع", "بين", "اي", "أي", "ذات", "تم", "يكون", "تكون",
    "يجب", "يجوز", "الا", "إلا", "وفي", "ولا",
    "the", "a", "an", "of", "to", "and", "or", "in", "on", "is", "are", "be", "for", "with", "that", "this",
    "it", "as", "by", "at", "from", "not", "may", "must", "shall",
  ].map(fold)
);

/** Content words of a text: folded, light Arabic prefix stemming, stop words removed. */
export function contentTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of fold(text).replace(/\[\d+\]/g, " ").split(/[^\p{L}\p{N}%]+/u)) {
    if (!raw) continue;
    const stem = raw.replace(/^(?:لل|[وفبكل]?ال)(?=.{2,})/, ""); // الطالب / للطالب / والطالب -> طالب
    if (STOP.has(raw) || STOP.has(stem)) continue;
    if (stem.length < 2 && !/\d/.test(stem)) continue;
    out.add(stem);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sentence spans
// ---------------------------------------------------------------------------
interface Span {
  start: number;
  end: number;
}

// A sentence ends at . ؟ ? ! ؛ ; or a line break. A "." between digits (2.5) does not end one.
function spansOf(text: string): Span[] {
  const spans: Span[] = [];
  for (const m of text.matchAll(/(?:[^\n؟?!؛;.]|\.(?=\d))+[؟?!؛;.]?\s*/g)) {
    if (m[0].trim()) spans.push({ start: m.index!, end: m.index! + m[0].length });
  }
  return spans;
}

/** Tokens of the answer sentence(s) that cite source number `n` (original numbering). */
function claimTokens(answer: string, n: number): Set<string> {
  const marker = `[${n}]`;
  const sentences = spansOf(answer)
    .map((sp) => answer.slice(sp.start, sp.end))
    .filter((s) => s.includes(marker));
  return contentTokens(sentences.length ? sentences.join(" ") : answer);
}

/**
 * Picks the part of a passage that best matches the claim: the best-overlapping sentence, plus the
 * sentences that follow it (and one before it) while they fit in `budget` characters.
 */
export function bestSnippet(content: string, claim: Set<string>, budget = SNIPPET_LEN): string {
  const spans = spansOf(content);
  if (spans.length === 0) return content.slice(0, budget).trim();

  let best = 0;
  let bestScore = 0;
  spans.forEach((sp, i) => {
    let score = 0;
    for (const t of contentTokens(content.slice(sp.start, sp.end))) {
      if (claim.has(t)) score += /\d/.test(t) ? 2 : 1; // matching a figure matters more than a word
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  // No overlap at all: fall back to the beginning of the passage.

  let lo = best;
  let hi = best;
  while (hi + 1 < spans.length && spans[hi + 1].end - spans[lo].start <= budget) hi++;
  if (lo > 0 && spans[hi].end - spans[lo - 1].start <= budget) lo--; // one sentence of context before

  let text = content.slice(spans[lo].start, spans[hi].end).trim();
  let cutEnd = spans[hi].end < content.trimEnd().length;
  if (text.length > budget) {
    const cut = text.lastIndexOf(" ", budget);
    text = text.slice(0, cut > budget * 0.6 ? cut : budget).trimEnd();
    cutEnd = true;
  }
  const cutStart = content.slice(0, spans[lo].start).trim().length > 0;
  return `${cutStart ? "… " : ""}${text}${cutEnd ? " …" : ""}`;
}

// ---------------------------------------------------------------------------
// Parsing and validation
// ---------------------------------------------------------------------------

// "[1, 3]" / "[1،3]" / "[ 2 ]"  ->  "[1][3]" / "[2]", so every marker has one shape.
const expandMarkerLists = (text: string) =>
  text.replace(/\[\s*(\d+(?:\s*[,،]\s*\d+)*)\s*\]/g, (_m, list: string) =>
    list.split(/\s*[,،]\s*/).map((n) => `[${n}]`).join("")
  );

export function parseAndValidate(raw: string, chunks: RetrievedChunk[]): ParsedAnswer {
  let obj: any;
  try {
    obj = JSON.parse(raw);
  } catch {
    obj = {};
  }

  const text: string = typeof obj.answer === "string" ? obj.answer.trim() : "";
  let grounded = obj.grounded === true;
  const followUps: string[] = Array.isArray(obj.follow_ups)
    ? obj.follow_ups.filter((q: unknown) => typeof q === "string").slice(0, 3)
    : [];

  // 1. Drop markers that point at passages that don't exist; note valid ones in order of first appearance.
  const order: number[] = []; // 0-based passage indexes
  const original = expandMarkerLists(normalizeDigits(text)).replace(/\[(\d+)\]/g, (m, n) => {
    const i = Number(n);
    if (i < 1 || i > chunks.length) return ""; // hallucinated source
    if (!order.includes(i - 1)) order.push(i - 1);
    return m;
  });

  // 2. Renumber to 1, 2, 3… in order of appearance (so a gap like [1][3][4] never reaches the user).
  const newNumber = new Map(order.map((idx, k) => [idx, k + 1]));
  const answer = original
    .replace(/\[(\d+)\]/g, (_m, n) => `[${newNumber.get(Number(n) - 1)}]`)
    .replace(/(\[\d+\])\1+/g, "$1") // [1][1] -> [1]
    .replace(/[ \t]{2,}/g, " ") // tidy the gap left where an invalid marker was removed
    .replace(/\s+([.،؟?!؛;,:])/g, "$1");

  // 3. One citation per source, with the snippet picked using the ORIGINAL numbering of the answer.
  const citations: Citation[] = order.map((idx, k) => {
    const c = chunks[idx];
    return {
      marker: k + 1,
      documentId: c.documentId,
      title: c.title,
      page: c.page,
      snippet: bestSnippet(c.content, claimTokens(original, idx + 1)),
    };
  });

  // A "grounded" answer with zero valid citations is not trustworthy.
  if (grounded && citations.length === 0) grounded = false;

  return { answer, grounded, followUps, citations, citedIndexes: order };
}
