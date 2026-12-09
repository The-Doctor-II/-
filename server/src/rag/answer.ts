import { completeJson } from "../lib/llm";
import { parseAndValidate, type ParsedAnswer } from "./citations";
import { NOT_FOUND_AR, NOT_FOUND_EN, buildMessages } from "./prompt";
import { retrieve, type RetrieveOptions, type RetrievedChunk } from "./retrieve";

export type HistoryMsg = { role: "user" | "assistant"; content: string };

export interface RagAnswer extends ParsedAnswer {
  chunks: RetrievedChunk[]; // what was retrieved (not sent to clients; used by evaluate.ts)
  rawAnswer?: string;       // model text before it was replaced by a refusal
}

const isArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

// The single place where retrieve -> prompt -> LLM -> validate -> refuse happens.
export async function answerQuestion(
  question: string,
  history: HistoryMsg[] = [],
  opts: RetrieveOptions = {}
): Promise<RagAnswer> {
  const chunks = await retrieve(question, opts);
  const notFound = isArabic(question) ? NOT_FOUND_AR : NOT_FOUND_EN;

  // Nothing relevant retrieved -> refuse without spending an LLM call.
  if (chunks.length === 0) {
    return { answer: notFound, grounded: false, followUps: [], citations: [], citedIndexes: [], chunks };
  }

  const parsed = parseAndValidate(await completeJson(buildMessages(question, history, chunks)), chunks);
  if (!parsed.grounded) {
    return { answer: notFound, grounded: false, followUps: [], citations: [], citedIndexes: [], chunks, rawAnswer: parsed.answer };
  }
  return { ...parsed, chunks };
}
