/**
 * Page-by-page transcription of a PDF with Gemini. Used instead of the PDF's own text layer when
 * that layer is damaged (swapped Arabic letters, reversed text) or missing (scanned PDFs).
 *
 * Pages are sent in small batches. Results are cached on disk (server/.cache/extract), so a failed
 * or repeated run never pays for the same pages twice, and an interrupted run resumes where it stopped.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { withModelFallback } from "../lib/rateLimit";

export const PAGES_PER_REQUEST = 4;
export const PAGE_SEPARATOR = "<<<PAGE>>>";
const CACHE_VERSION = 1;

/** [start, endExclusive) page ranges */
export function batchRanges(total: number, size: number): [number, number][] {
  const out: [number, number][] = [];
  for (let start = 0; start < total; start += size) out.push([start, Math.min(start + size, total)]);
  return out;
}

/** Splits the model output into one string per page, or null if the page count is wrong. */
export function splitTranscription(text: string, expected: number): string[] | null {
  const cleaned = text
    .replace(/^\s*```[a-z]*\s*\n/i, "")
    .replace(/\n\s*```\s*$/, "")
    .trim();
  if (expected === 1) return [cleaned.split(PAGE_SEPARATOR).join("\n").trim()];
  const parts = cleaned.split(/^[ \t]*<<<PAGE>>>[ \t]*$/m).map((p) => p.trim());
  return parts.length === expected ? parts : null;
}

interface CacheFile {
  version: number;
  model: string;
  pageCount: number;
  pages: (string | null)[]; // null = not transcribed yet
}

export async function extractPagesGemini(
  file: string,
  log: (message: string) => void = console.log
): Promise<string[]> {
  // Lazy imports: keeps the pure helpers above usable without env vars or API keys.
  const { PDFDocument } = await import("pdf-lib");
  const { transcribePdf } = await import("../lib/llm");
  const { config } = await import("../config");

  const models = [...new Set([
    config.EXTRACT_MODEL || config.CHAT_MODEL,
    ...config.EXTRACT_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean),
  ])];
  const usedModels = new Set<string>();
  // Per model: one quick retry, then move on. Overload is per model, so another model often works.
  const transcribe = async (pdf: Uint8Array, count: number) => {
    const { value, model } = await withModelFallback(models, (m) =>
      transcribePdf(pdf, count, m, { tries: 2, maxWaitMs: 60_000 })
    );
    if (!usedModels.has(model)) {
      usedModels.add(model);
      if (model !== models[0]) log(`  using fallback model ${model}`);
    }
    return value;
  };

  const bytes = fs.readFileSync(file);
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();

  const hash = crypto
    .createHash("sha256")
    .update(bytes)
    .update(`v${CACHE_VERSION}`)
    .digest("hex")
    .slice(0, 16);
  const cacheFile = path.join(process.cwd(), ".cache", "extract", `${hash}.json`);

  let pages: (string | null)[] = new Array(total).fill(null);
  if (fs.existsSync(cacheFile)) {
    try {
      const cached: CacheFile = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (cached.version === CACHE_VERSION && cached.pageCount === total) pages = cached.pages;
    } catch {
      // unreadable cache: start over
    }
  }
  const alreadyDone = pages.filter((p) => p !== null).length;
  if (alreadyDone > 0) log(`  resuming: ${alreadyDone}/${total} pages already transcribed (cached)`);

  const subPdf = async (indices: number[]) => {
    const doc = await PDFDocument.create();
    for (const page of await doc.copyPages(src, indices)) doc.addPage(page);
    return doc.save();
  };

  for (const [start, end] of batchRanges(total, PAGES_PER_REQUEST)) {
    const indices = Array.from({ length: end - start }, (_, i) => start + i);
    if (indices.every((i) => pages[i] !== null)) continue;

    let texts = splitTranscription(await transcribe(await subPdf(indices), indices.length), indices.length);
    if (!texts) {
      // The model merged or dropped a page separator: redo this batch one page at a time.
      log(`  pages ${start + 1}-${end}: page split mismatch, retrying page by page`);
      texts = [];
      for (const i of indices) {
        const single = splitTranscription(await transcribe(await subPdf([i]), 1), 1);
        texts.push(single ? single[0] : "");
      }
    }
    texts.forEach((t, k) => (pages[start + k] = t));

    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const cache: CacheFile = { version: CACHE_VERSION, model: [...usedModels].join(", "), pageCount: total, pages };
    fs.writeFileSync(cacheFile, JSON.stringify(cache));
    log(`  transcribed pages ${start + 1}-${end} of ${total}`);
  }

  return pages.map((p) => p ?? "");
}
