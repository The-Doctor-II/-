/**
 * RAG benchmark runner. Runs the exact production pipeline (rag/answer.ts) on a
 * question set and reports retrieval quality, answer quality, and refusal behaviour.
 *
 * Usage (from server/):
 *   cp scripts/eval/questions.example.json scripts/eval/questions.json   # then edit
 *   npm run evaluate                         # full run (retrieval + LLM answers)
 *   npm run evaluate -- --retrieval-only     # no LLM calls, cheap and fast
 *   npm run evaluate -- --sweep              # tune RAG_MIN_SIMILARITY (retrieval only)
 *   npm run evaluate -- --verbose --out eval-results/run1.json --min-pass 0.8
 *
 * Flags: --file <path>  --tag <tag>  --limit <n>  --concurrency <n>
 *        --verbose (show every failure's retrieved chunks)  --out <json>  --min-pass <0-1>
 *
 * Question format (JSON array):
 *   {
 *     "id": "attendance-ar",
 *     "question": "...",
 *     "answerable": true,            // false = out-of-scope, the bot MUST refuse (default true)
 *     "evidence": ["الحضور", "75%"], // a chunk is "relevant" if it contains ALL of these strings
 *     "mustContain": ["75"],         // facts the final answer must include
 *     "tags": ["attendance"]
 *   }
 * Evidence is matched on text (not chunk ids), so it survives re-chunking and re-ingesting.
 * Matching ignores diacritics, whitespace, Arabic-Indic digits and alef/ya/ta-marbuta variants.
 *
 * Write evidence/mustContain by reading the real PDF, NOT by copying the bot's answer.
 */
import fs from "node:fs";
import path from "node:path";
import { normalize } from "../src/rag/ingest";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface Question {
  id: string;
  question: string;
  answerable?: boolean;
  evidence?: string[];
  mustContain?: string[];
  tags?: string[];
}

export interface RetrievedInfo {
  title: string;
  page: number | null;
  similarity: number;
  relevant: boolean | null; // null when the question has no evidence
}

export interface Result {
  id: string;
  question: string;
  lang: "ar" | "en";
  tags: string[];
  answerable: boolean;
  hasEvidence: boolean;
  ms: number;
  rank: number | null; // 1-based rank of first relevant chunk
  retrieved: RetrievedInfo[];
  grounded?: boolean;
  factsOk?: boolean;
  missingFacts?: string[];
  citedRelevant?: boolean;
  citationPrecision?: number | null;
  answer?: string;
  rawAnswer?: string;
  pass: boolean;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Matching helpers
// ---------------------------------------------------------------------------
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export const fold = (s: string): string =>
  normalize(s)
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, "") // compact: "المادة (5)" == "المادة(5)"
    .toLowerCase();

export const isRelevant = (chunkText: string, evidence: string[]): boolean => {
  const hay = fold(chunkText);
  return evidence.every((e) => hay.includes(fold(e)));
};

const detectLang = (s: string): "ar" | "en" => (/[\u0600-\u06FF]/.test(s) ? "ar" : "en");

// ---------------------------------------------------------------------------
// Scoring (pure functions, no I/O)
// ---------------------------------------------------------------------------
interface ChunkLike { title: string; page: number | null; content: string; similarity: number }

function retrievalInfo(q: Question, chunks: ChunkLike[]) {
  const rel = q.evidence?.length ? chunks.map((c) => isRelevant(c.content, q.evidence!)) : null;
  const idx = rel ? rel.indexOf(true) : -1;
  return {
    rel,
    rank: idx >= 0 ? idx + 1 : null,
    retrieved: chunks.map((c, i) => ({
      title: c.title,
      page: c.page,
      similarity: Number(c.similarity.toFixed(3)),
      relevant: rel ? rel[i] : null,
    })),
  };
}

export function scoreRetrievalOnly(q: Question, chunks: ChunkLike[], ms: number): Result {
  const answerable = q.answerable !== false;
  const { rank, retrieved } = retrievalInfo(q, chunks);
  let pass: boolean;
  let reason: string | undefined;
  if (!answerable) {
    pass = chunks.length === 0;
    if (!pass) reason = `out-of-scope question still retrieved ${chunks.length} chunk(s)`;
  } else if (q.evidence?.length) {
    pass = rank !== null;
    if (!pass) reason = chunks.length ? "retrieval miss (evidence not in retrieved chunks)" : "nothing retrieved";
  } else {
    pass = chunks.length > 0;
    if (!pass) reason = "nothing retrieved";
  }
  return base(q, answerable, ms, rank, retrieved, pass, reason);
}

export function scoreFull(
  q: Question,
  r: {
    answer: string;
    rawAnswer?: string;
    grounded: boolean;
    citedIndexes: number[]; // 0-based index of each cited passage (markers are renumbered for display)
    chunks: ChunkLike[];
  },
  ms: number
): Result {
  const answerable = q.answerable !== false;
  const { rel, rank, retrieved } = retrievalInfo(q, r.chunks);
  const res = base(q, answerable, ms, rank, retrieved, false);
  res.grounded = r.grounded;
  res.answer = r.answer;
  res.rawAnswer = r.rawAnswer;

  if (!answerable) {
    res.pass = !r.grounded;
    if (!res.pass) res.reason = "answered an out-of-scope question instead of refusing";
    return res;
  }

  const answerFold = fold(r.answer);
  const missing = (q.mustContain ?? []).filter((f) => !answerFold.includes(fold(f)));
  res.missingFacts = missing;
  res.factsOk = missing.length === 0;

  const cited = r.citedIndexes;
  if (rel) {
    const good = cited.filter((i) => rel[i]).length;
    res.citedRelevant = good > 0;
    res.citationPrecision = cited.length ? good / cited.length : null;
  } else {
    res.citedRelevant = cited.length > 0; // no evidence given: at least require a citation
    res.citationPrecision = null;
  }

  if (!r.grounded) {
    res.reason =
      q.evidence?.length && rank === null
        ? "refused: retrieval miss (evidence never retrieved)"
        : "refused although the answer was available";
  } else if (!res.factsOk) {
    res.reason = `missing facts: ${missing.join(", ")}`;
  } else if (!res.citedRelevant) {
    res.reason = "no citation points to a relevant chunk";
  }
  res.pass = r.grounded && res.factsOk && !!res.citedRelevant;
  return res;
}

function base(
  q: Question, answerable: boolean, ms: number, rank: number | null,
  retrieved: RetrievedInfo[], pass: boolean, reason?: string
): Result {
  return {
    id: q.id, question: q.question, lang: detectLang(q.question), tags: q.tags ?? [],
    answerable, hasEvidence: !!q.evidence?.length, ms, rank, retrieved, pass, reason,
  };
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
const percentile = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

export function summarize(results: Result[], k: number, full: boolean) {
  const answerable = results.filter((r) => r.answerable);
  const oos = results.filter((r) => !r.answerable);
  const withEv = answerable.filter((r) => r.hasEvidence);
  const hits = withEv.filter((r) => r.rank !== null);
  const mrr = withEv.length ? withEv.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / withEv.length : 0;

  const out: Record<string, unknown> = {
    total: results.length,
    answerable: answerable.length,
    outOfScope: oos.length,
    retrievalEvaluated: withEv.length,
    [`hit@${k}`]: withEv.length ? hits.length / withEv.length : null,
    mrr,
    overallPass: results.length ? results.filter((r) => r.pass).length / results.length : 0,
    latencyP50: percentile(results.map((r) => r.ms), 50),
    latencyP95: percentile(results.map((r) => r.ms), 95),
  };
  if (full) {
    out.answeredRate = answerable.length ? answerable.filter((r) => r.grounded).length / answerable.length : null;
    out.factsOkRate = answerable.length ? answerable.filter((r) => r.factsOk).length / answerable.length : null;
    out.citedRelevantRate = answerable.length ? answerable.filter((r) => r.citedRelevant).length / answerable.length : null;
    out.refusalCorrectRate = oos.length ? oos.filter((r) => r.pass).length / oos.length : null;
  }
  return out;
}

export interface SweepRow { threshold: number; recall: number | null; falseAccept: number | null; score: number }

// Re-filters the SAME retrieved chunks (fetched with minSimilarity=0) at each threshold.
export function sweep(results: Result[], thresholds: number[]): SweepRow[] {
  const ans = results.filter((r) => r.answerable && r.hasEvidence);
  const oos = results.filter((r) => !r.answerable);
  return thresholds.map((t) => {
    const recall = ans.length
      ? ans.filter((r) => r.retrieved.some((x) => x.similarity >= t && x.relevant)).length / ans.length
      : null;
    const falseAccept = oos.length
      ? oos.filter((r) => r.retrieved.some((x) => x.similarity >= t)).length / oos.length
      : null;
    return { threshold: t, recall, falseAccept, score: (recall ?? 0) - (falseAccept ?? 0) };
  });
}

// ---------------------------------------------------------------------------
// Runner utilities
// ---------------------------------------------------------------------------
async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, n) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}

function loadQuestions(file: string): Question[] {
  if (!fs.existsSync(file)) {
    throw new Error(
      `Question file not found: ${file}\nCopy scripts/eval/questions.example.json to scripts/eval/questions.json and edit it.`
    );
  }
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data)) throw new Error("question file must be a JSON array");
  const ids = new Set<string>();
  for (const q of data) {
    if (!q.id || !q.question) throw new Error(`every question needs "id" and "question": ${JSON.stringify(q)}`);
    if (ids.has(q.id)) throw new Error(`duplicate id: ${q.id}`);
    ids.add(q.id);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------
const P = (v: unknown) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "n/a");

function printReport(results: Result[], k: number, full: boolean, verbose: boolean) {
  const s = summarize(results, k, full) as any;
  console.log("\n══════════════ RAG evaluation ══════════════");
  console.log(`Questions: ${s.total}  (answerable ${s.answerable}, out-of-scope ${s.outOfScope})`);
  console.log(`\nRetrieval (${s.retrievalEvaluated} questions with evidence)`);
  console.log(`  hit@${k}: ${P(s[`hit@${k}`])}    MRR: ${s.mrr.toFixed(3)}`);
  if (full) {
    console.log("\nAnswers (answerable questions)");
    console.log(`  answered (not refused):   ${P(s.answeredRate)}`);
    console.log(`  required facts present:   ${P(s.factsOkRate)}`);
    console.log(`  cites a relevant chunk:   ${P(s.citedRelevantRate)}`);
    console.log("\nRefusals");
    console.log(`  out-of-scope refused:     ${P(s.refusalCorrectRate)}`);
  }
  console.log(`\nOVERALL PASS: ${P(s.overallPass)}   latency p50 ${s.latencyP50}ms / p95 ${s.latencyP95}ms`);

  // breakdowns
  const groups = new Map<string, Result[]>();
  const add = (key: string, r: Result) => groups.set(key, [...(groups.get(key) ?? []), r]);
  for (const r of results) {
    add(`lang:${r.lang}`, r);
    for (const t of r.tags) add(`tag:${t}`, r);
  }
  console.log("\nBy group");
  for (const [key, rs] of [...groups].sort()) {
    const ok = rs.filter((r) => r.pass).length;
    console.log(`  ${key.padEnd(24)} ${String(ok).padStart(3)}/${String(rs.length).padEnd(3)} ${pct(ok, rs.length)}`);
  }

  const failures = results.filter((r) => !r.pass);
  if (failures.length) {
    console.log(`\nFailures (${failures.length})`);
    for (const r of failures) {
      console.log(`  ✗ ${r.id}: ${r.reason ?? "failed"}\n      Q: ${r.question}`);
      if (verbose) {
        for (const x of r.retrieved) {
          const mark = x.relevant === null ? " " : x.relevant ? "✓" : "·";
          console.log(`      ${mark} ${x.similarity.toFixed(3)}  ${x.title}${x.page ? ` p.${x.page}` : ""}`);
        }
        if (r.rawAnswer) console.log(`      model said: ${r.rawAnswer.slice(0, 200)}`);
      }
    }
  }
}

function printSweep(rows: SweepRow[]) {
  console.log("\nThreshold sweep (RAG_MIN_SIMILARITY)");
  console.log("  threshold   recall(answerable)   false-accept(out-of-scope)");
  const best = rows.reduce((b, r) => (r.score > b.score + 1e-9 ? r : b), rows[0]);
  for (const r of rows) {
    console.log(
      `  ${r.threshold.toFixed(2).padEnd(11)} ${P(r.recall).padEnd(20)} ${P(r.falseAccept).padEnd(14)}${r === best ? " ← best (recall − false-accept)" : ""}`
    );
  }
  console.log(
    "\n  The LLM's own 'grounded' check is a second gate, so prefer a threshold that keeps recall high.\n" +
      "  A lower false-accept rate here just saves LLM calls; a lower recall silently loses answers."
  );
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const opt = {
    file: path.resolve(process.cwd(), "scripts/eval/questions.json"),
    tag: undefined as string | undefined,
    limit: undefined as number | undefined,
    concurrency: 3,
    retrievalOnly: false,
    sweep: false,
    verbose: false,
    out: undefined as string | undefined,
    minPass: undefined as number | undefined,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--file") opt.file = path.resolve(args[++i]);
    else if (a === "--tag") opt.tag = args[++i];
    else if (a === "--limit") opt.limit = Number(args[++i]);
    else if (a === "--concurrency") opt.concurrency = Number(args[++i]);
    else if (a === "--retrieval-only") opt.retrievalOnly = true;
    else if (a === "--sweep") { opt.sweep = true; opt.retrievalOnly = true; }
    else if (a === "--verbose") opt.verbose = true;
    else if (a === "--out") opt.out = path.resolve(args[++i]);
    else if (a === "--min-pass") opt.minPass = Number(args[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }

  let questions = loadQuestions(opt.file);
  if (opt.tag) questions = questions.filter((q) => q.tags?.includes(opt.tag!));
  if (opt.limit) questions = questions.slice(0, opt.limit);
  if (!questions.length) throw new Error("no questions to run");

  // Lazy imports: the pure scoring functions above stay usable without env vars.
  const { config } = await import("../src/config");
  const { retrieve } = await import("../src/rag/retrieve");
  const { answerQuestion } = await import("../src/rag/answer");

  const k = config.RAG_TOP_K;
  const mode = opt.sweep ? "sweep (retrieval only, threshold 0)" : opt.retrievalOnly ? "retrieval only" : "full";
  console.log(`Running ${questions.length} questions · mode: ${mode} · top-k ${k} · min similarity ${config.RAG_MIN_SIMILARITY} · chat model ${config.CHAT_MODEL}`);

  let done = 0;
  const results = await pool(questions, opt.concurrency, async (q) => {
    const t0 = Date.now();
    let res: Result;
    try {
      if (opt.retrievalOnly) {
        const chunks = await retry(() => retrieve(q.question, { minSimilarity: opt.sweep ? 0 : undefined }));
        res = scoreRetrievalOnly(q, chunks, Date.now() - t0);
      } else {
        const r = await retry(() => answerQuestion(q.question));
        res = scoreFull(q, r, Date.now() - t0);
      }
    } catch (e) {
      res = base(q, q.answerable !== false, Date.now() - t0, null, [], false, `error: ${(e as Error).message}`);
    }
    process.stdout.write(`\r  ${++done}/${questions.length}`);
    return res;
  });
  process.stdout.write("\n");

  if (opt.sweep) {
    // Pass/fail is meaningless at threshold 0, so show retrieval quality plus the sweep table only.
    const s = summarize(results, k, false) as any;
    console.log(`\nRetrieval at threshold 0 (${s.retrievalEvaluated} questions with evidence): hit@${k} ${P(s[`hit@${k}`])}  MRR ${s.mrr.toFixed(3)}`);
    const thresholds = Array.from({ length: 10 }, (_, i) => Number((0.15 + i * 0.05).toFixed(2)));
    printSweep(sweep(results, thresholds));
  } else {
    printReport(results, k, !opt.retrievalOnly, opt.verbose);
  }

  const summary = summarize(results, k, !opt.retrievalOnly);
  if (opt.out) {
    fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    fs.writeFileSync(
      opt.out,
      JSON.stringify(
        {
          date: new Date().toISOString(),
          mode,
          config: { topK: k, minSimilarity: config.RAG_MIN_SIMILARITY, chatModel: config.CHAT_MODEL, embeddingModel: config.EMBEDDING_MODEL },
          summary,
          results,
        },
        null,
        2
      )
    );
    console.log(`\nSaved ${opt.out}`);
  }

  const overall = summary.overallPass as number;
  if (opt.minPass !== undefined && !opt.sweep && overall < opt.minPass) {
    console.error(`\nFAIL: overall pass ${(overall * 100).toFixed(1)}% < required ${(opt.minPass * 100).toFixed(1)}%`);
    process.exit(1);
  }
}

if (process.argv[1] && /evaluate\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
