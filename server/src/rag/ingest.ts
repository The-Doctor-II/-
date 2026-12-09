/**
 * Ingestion library: PDF -> clean text -> article-aware chunks -> embeddings -> pgvector.
 * Used by scripts/ingest.ts (CLI) and routes/documents.ts (admin uploads).
 * Requires migrations 0001 and 0002.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------
const MAX_CHARS = 1200;      // ~400 tokens of Arabic; keeps one article ≈ one chunk
const MERGE_BELOW = 150;     // sections shorter than this get merged with a neighbour
const EMBED_BATCH = 16; // small batches keep each request well under per-minute token limits
const INSERT_BATCH = 100;

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------
const AR_ORDINALS =
  "الأولى|الاولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة";
// "المادة (5)", "مادة 5", "المادة الأولى", "Article 5"
const ARTICLE_RE = new RegExp(
  `^\\s*(?:(?:المادة|مادة)\\s*(?:\\(?\\s*[\\d٠-٩]+\\s*\\)?|(?:${AR_ORDINALS}))|Article\\s+\\d+)`,
  "i"
);
// list items: "1-", "١.", "(أ)", "أ-"
const ITEM_RE = /^\s*(?:[\d٠-٩]+\s*[-.)–]|[(\[][\d٠-٩\u0621-\u064A]+[)\]]|[\u0621-\u064A]\s*[-–)])/;
const PAGE_NUM_RE =
  /^(?:[-–]\s*)?[\d٠-٩]{1,4}(?:\s*[-–])?$|^(?:صفحة|page)\s*[\d٠-٩]+(?:\s*(?:من|of)\s*[\d٠-٩]+)?$/i;

const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

// ---------------------------------------------------------------------------
// 1. Extraction
// ---------------------------------------------------------------------------
async function extractPages(file: string): Promise<string[]> {
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true, isEvalSupported: false })
    .promise;

  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let out = "";
    let lastY: number | null = null;
    for (const item of content.items as any[]) {
      if (typeof item.str !== "string") continue;
      const y: number | undefined = item.transform?.[5];
      if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 3 && !out.endsWith("\n")) {
        out += "\n"; // new visual line
      }
      out += item.str;
      if (item.hasEOL) out += "\n";
      if (y !== undefined) lastY = y;
    }
    pages.push(out);
    page.cleanup();
  }
  await doc.destroy();
  return pages;
}

// ---------------------------------------------------------------------------
// 2. Cleaning
// ---------------------------------------------------------------------------
export function normalize(s: string): string {
  return s
    .normalize("NFKC") // Arabic presentation forms (FB50–FEFF) -> base letters
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "") // zero-width + bidi marks
    .replace(/\u0640/g, "") // tatweel
    .replace(/[\u064B-\u065F\u0670]/g, "") // harakat
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Drops page numbers and any short line repeated on >60% of pages (headers/footers).
export function stripBoilerplate(pages: string[]): string[] {
  const repeated = new Set<string>();
  if (pages.length >= 4) {
    const counts = new Map<string, number>();
    for (const p of pages) {
      for (const l of new Set(p.split("\n").map((x) => x.trim()))) {
        if (l && l.length < 120) counts.set(l, (counts.get(l) ?? 0) + 1);
      }
    }
    for (const [l, c] of counts) if (c / pages.length > 0.6) repeated.add(l);
  }
  return pages.map((p) =>
    p
      .split("\n")
      .filter((l) => {
        const t = l.trim();
        return !repeated.has(t) && !PAGE_NUM_RE.test(t);
      })
      .join("\n")
  );
}

// ---------------------------------------------------------------------------
// 3. Chunking (article-aware)
// ---------------------------------------------------------------------------
interface Line { text: string; offset: number }
interface Para { text: string; offset: number }
interface Section { heading: string | null; lines: Line[] }
export interface Chunk { chunkIndex: number; page: number; content: string }

function toLines(full: string): Line[] {
  const lines: Line[] = [];
  let off = 0;
  for (const raw of full.split("\n")) {
    const text = raw.trim();
    if (text) lines.push({ text, offset: off + (raw.length - raw.trimStart().length) });
    off += raw.length + 1;
  }
  return lines;
}

function toSections(lines: Line[]): Section[] {
  const out: Section[] = [];
  let cur: Section = { heading: null, lines: [] };
  for (const l of lines) {
    const m = ARTICLE_RE.exec(l.text);
    if (m) {
      if (cur.lines.length) out.push(cur);
      cur = { heading: m[0].trim(), lines: [l] };
    } else {
      cur.lines.push(l);
    }
  }
  if (cur.lines.length) out.push(cur);
  return out;
}

const sectionLen = (s: Section) => s.lines.reduce((n, l) => n + l.text.length + 1, 0);

function mergeTiny(sections: Section[]): Section[] {
  const out: Section[] = [];
  let carry: Section | null = null;
  for (const s of sections) {
    const cur: Section = carry
      ? { heading: carry.heading ?? s.heading, lines: [...carry.lines, ...s.lines] }
      : s;
    carry = null;
    if (sectionLen(cur) < MERGE_BELOW) carry = cur;
    else out.push(cur);
  }
  if (carry) out.push(carry); // trailing short section stays its own chunk (never glued onto an unrelated article)
  return out;
}

// PDF lines are visual, not logical: join wrapped lines into paragraphs.
function toParagraphs(lines: Line[]): Para[] {
  const out: Para[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    const startsNew = ITEM_RE.test(l.text) || ARTICLE_RE.test(l.text);
    if (!prev || startsNew || /[.:؛؟!?]$/.test(prev.text)) out.push({ text: l.text, offset: l.offset });
    else prev.text += " " + l.text;
  }
  return out;
}

// Split an over-long paragraph at sentence boundaries (hard-split as a last resort).
function splitLong(p: Para): Para[] {
  if (p.text.length <= MAX_CHARS) return [p];
  const sentences = p.text.split(/(?<=[.؟?!؛])\s+/);
  const pieces: string[] = [];
  let buf = "";
  const push = (s: string) => {
    while (s.length > MAX_CHARS) {
      let cut = s.lastIndexOf(" ", MAX_CHARS);
      if (cut < MAX_CHARS / 2) cut = MAX_CHARS;
      pieces.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (s) pieces.push(s);
  };
  for (const s of sentences) {
    if (buf && buf.length + s.length + 1 > MAX_CHARS) { push(buf); buf = s; }
    else buf = buf ? `${buf} ${s}` : s;
  }
  if (buf) push(buf);

  let pos = 0;
  return pieces.map((text) => {
    const idx = p.text.indexOf(text.slice(0, 30), pos);
    if (idx >= 0) pos = idx;
    return { text, offset: p.offset + Math.max(idx, 0) };
  });
}

function chunkSection(sec: Section): { text: string; offset: number }[] {
  const paras = toParagraphs(sec.lines).flatMap(splitLong);
  const cont = sec.heading && hasArabic(sec.heading) ? "(تابع)" : "(cont.)";
  const out: { text: string; offset: number }[] = [];
  let buf: Para[] = [];
  let len = 0;
  const flush = () => {
    if (!buf.length) return;
    const body = buf.map((p) => p.text).join("\n");
    // Continuation chunks repeat the article heading so they stay self-explanatory.
    const text = out.length > 0 && sec.heading ? `${sec.heading} ${cont}\n${body}` : body;
    out.push({ text, offset: buf[0].offset });
    buf = [];
    len = 0;
  };
  for (const p of paras) {
    if (buf.length && len + p.text.length > MAX_CHARS) flush();
    buf.push(p);
    len += p.text.length + 1;
  }
  flush();
  return out;
}

export function chunkPages(pages: string[]): Chunk[] {
  const full = pages.join("\n");
  const pageStarts: number[] = [];
  let acc = 0;
  for (const p of pages) { pageStarts.push(acc); acc += p.length + 1; }
  const pageAt = (off: number) => {
    let page = 1;
    for (let i = 0; i < pageStarts.length; i++) if (pageStarts[i] <= off) page = i + 1;
    return page;
  };

  const sections = mergeTiny(toSections(toLines(full)));
  const chunks: Chunk[] = [];
  for (const sec of sections) {
    for (const c of chunkSection(sec)) {
      chunks.push({ chunkIndex: chunks.length, page: pageAt(c.offset), content: c.text });
    }
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// 4. Embed + store
// ---------------------------------------------------------------------------
export interface IngestResult {
  documentId: string | null; // null on dry run
  pages: number;
  chunks: number;
}

// ---------------------------------------------------------------------------
// Database errors
// ---------------------------------------------------------------------------
function dbError(e: { message: string; code?: string }): Error {
  if (e.code === "42501") {
    return new Error(
      `database permission denied (${e.message}). Supabase no longer grants new tables to the API roles ` +
        `automatically: run supabase/migrations/0003_service_role_grants.sql in the SQL Editor. ` +
        `If it still fails, SUPABASE_SERVICE_ROLE_KEY may hold the anon/publishable key instead of the secret (service_role) key.`
    );
  }
  return new Error(`${e.message}${e.code ? ` [${e.code}]` : ""}`);
}

export type ExtractMode = "auto" | "pdfjs" | "gemini";

export interface IngestOptions {
  /** auto (default): use the PDF's text, switch to Gemini transcription if that text is damaged/missing. */
  extract?: ExtractMode;
  title?: string;
  documentId?: string; // admin flow: ingest into this existing documents row
  storedPath?: string; // value saved in documents.file_path (default: file name)
  dryRun?: boolean;
}

// ---------------------------------------------------------------------------
// Extraction quality
// ---------------------------------------------------------------------------

/**
 * Some Arabic PDFs store the lam-alef ligature in the wrong order, so text extraction returns
 * "االستراتيجية" instead of "الاستراتيجية", "اإلشراف" instead of "الإشراف", "ال يجوز" for "لا يجوز".
 * Correct Arabic never contains alef + (alef|hamza-alef) + lam, so counting those is a reliable
 * damage signal. Returns occurrences per 1000 Arabic letters (0 for short or non-Arabic text).
 */
export function ligatureDamage(text: string): number {
  const letters = (text.match(/[\u0621-\u064A]/g) ?? []).length;
  if (letters < 200) return 0;
  const swapped = (text.match(/\u0627[\u0627\u0623\u0625\u0622]\u0644/g) ?? []).length;
  return (swapped / letters) * 1000;
}

/** Returns a human-readable problem with the extracted text, or null if it looks fine. */
export function diagnoseText(pages: string[], pageCount: number): string | null {
  const full = pages.join("\n");
  if (full.length < 200 * pageCount * 0.25) {
    return "almost no text was extracted (probably a scanned PDF)";
  }
  const damage = ligatureDamage(full);
  if (damage >= 2) {
    return `the Arabic text layer is damaged: letters are swapped (e.g. االستراتيجية instead of الاستراتيجية; ${damage.toFixed(0)} per 1000 letters)`;
  }
  const fwd = (full.match(/المادة/g) ?? []).length;
  const rev = (full.match(/ةداملا/g) ?? []).length;
  if (rev > fwd) return "the Arabic text is stored in reversed (visual) order";
  return null;
}

async function readPages(
  file: string,
  opts: IngestOptions
): Promise<{ pages: string[]; pageCount: number; source: "pdfjs" | "gemini" }> {
  const mode = opts.extract ?? "auto";
  const clean = (raw: string[]) => stripBoilerplate(raw.map(normalize));

  if (mode === "gemini") {
    console.log("  transcribing with Gemini (cached after the first run)…");
    const raw = await (await import("./geminiExtract")).extractPagesGemini(file);
    return { pages: clean(raw), pageCount: raw.length, source: "gemini" };
  }

  const raw = await extractPages(file);
  const pages = clean(raw);
  const problem = diagnoseText(pages, raw.length);
  if (!problem) return { pages, pageCount: raw.length, source: "pdfjs" };

  if (mode === "pdfjs") {
    console.warn(`  ⚠ ${problem}. Indexing it anyway (--extract pdfjs).`);
    return { pages, pageCount: raw.length, source: "pdfjs" };
  }
  if (opts.dryRun) {
    console.warn(
      `  ⚠ ${problem}.\n` +
        `    A real run switches to Gemini transcription automatically. To preview that now: --extract gemini --dry-run\n` +
        `    (the chunks below are from the damaged text layer)`
    );
    return { pages, pageCount: raw.length, source: "pdfjs" };
  }
  console.warn(`  ⚠ ${problem}.\n    Transcribing with Gemini instead (slow the first time, cached afterwards)…`);
  const gem = await (await import("./geminiExtract")).extractPagesGemini(file);
  return { pages: clean(gem), pageCount: gem.length, source: "gemini" };
}

export async function ingestPdf(file: string, opts: IngestOptions = {}): Promise<IngestResult> {
  const name = path.basename(file);
  const title = opts.title ?? path.basename(file, path.extname(file)).replace(/[_-]+/g, " ");
  console.log(`\n▶ ${name}  (title: "${title}")`);

  const { pages, pageCount, source } = await readPages(file, opts);
  console.log(`  text source: ${source === "gemini" ? "Gemini transcription" : "PDF text layer"}`);

  const chunks = chunkPages(pages);
  if (chunks.length === 0) throw new Error("no chunks produced");

  const sizes = chunks.map((c) => c.content.length);
  console.log(
    `  ${pageCount} pages → ${chunks.length} chunks ` +
      `(chars: min ${Math.min(...sizes)}, avg ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length)}, max ${Math.max(...sizes)})`
  );

  if (opts.dryRun) {
    for (const c of chunks.slice(0, 3)) {
      console.log(`  ── chunk ${c.chunkIndex} (p.${c.page})\n${c.content.slice(0, 300)}\n`);
    }
    return { documentId: null, pages: pageCount, chunks: chunks.length };
  }

  // Lazy imports so --dry-run works without any env vars.
  const { embedDocuments } = await import("../lib/llm");
  const { supabase } = await import("../lib/supabase");
  const { config } = await import("../config");

  // Embed everything first, so a failure never leaves a document half-replaced.
  // Vectors are cached on disk (server/.cache/embed), so if a later step fails (database, network),
  // re-running does not pay for the same embeddings again. An interrupted run resumes where it stopped.
  const embedKey = crypto
    .createHash("sha256")
    .update(JSON.stringify([config.EMBEDDING_MODEL, config.EMBEDDING_DIMS, title, chunks.map((c) => c.content)]))
    .digest("hex")
    .slice(0, 24);
  const embedCache = path.join(process.cwd(), ".cache", "embed", `${embedKey}.json`);
  let vectors: number[][] = [];
  try {
    const cached = JSON.parse(fs.readFileSync(embedCache, "utf8"));
    if (cached.count === chunks.length && Array.isArray(cached.vectors)) vectors = cached.vectors;
  } catch {
    // no usable cache
  }
  if (vectors.length > 0) console.log(`  reusing ${vectors.length}/${chunks.length} cached embeddings`);

  for (let i = vectors.length; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    // Title is passed in the embedding model's document format; it is not stored in content.
    vectors.push(...(await embedDocuments(batch.map((c) => ({ title, text: c.content })))));
    fs.mkdirSync(path.dirname(embedCache), { recursive: true });
    fs.writeFileSync(embedCache, JSON.stringify({ count: chunks.length, vectors }));
    console.log(`  embedded ${Math.min(i + EMBED_BATCH, chunks.length)}/${chunks.length}`);
  }

  // Resolve the document row: explicit id (admin flow) or match by file_path (CLI flow).
  let documentId: string | null = opts.documentId ?? null;
  if (!documentId) {
    const { data: existing, error: findErr } = await supabase
      .from("documents").select("id").eq("file_path", opts.storedPath ?? name).maybeSingle();
    if (findErr) throw dbError(findErr);
    documentId = existing?.id ?? null;
  }
  if (documentId) {
    await supabase.from("documents").update({ title, status: "processing" }).eq("id", documentId);
    const { error } = await supabase.from("document_chunks").delete().eq("document_id", documentId);
    if (error) throw dbError(error);
    console.log("  replaced existing document");
  } else {
    const { data, error } = await supabase
      .from("documents")
      .insert({ title, file_path: opts.storedPath ?? name, status: "processing" })
      .select("id").single();
    if (error) throw dbError(error);
    documentId = data.id as string;
  }

  for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
    const rows = chunks.slice(i, i + INSERT_BATCH).map((c, j) => ({
      document_id: documentId,
      chunk_index: c.chunkIndex,
      page: c.page,
      content: c.content,
      embedding: JSON.stringify(vectors[i + j]), // pgvector text format: "[0.1,0.2,...]"
    }));
    const { error } = await supabase.from("document_chunks").insert(rows);
    if (error) throw dbError(error);
  }
  await supabase
    .from("documents")
    .update({
      status: "ready", error: null,
      page_count: pageCount, chunk_count: chunks.length,
      updated_at: new Date().toISOString(),
    })
    .eq("id", documentId);
  console.log(`  ✓ stored ${chunks.length} chunks (document ${documentId})`);
  return { documentId, pages: pageCount, chunks: chunks.length };
}

