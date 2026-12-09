import { GoogleGenAI, Type } from "@google/genai";
import { config } from "../config";
import { createTokenThrottle, withModelFallback, withRetry, type RetryOptions } from "./rateLimit";

const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

// ---------------------------------------------------------------------------
// Embeddings (gemini-embedding-2)
// The model takes its task as a text prefix, and queries and documents use
// different (asymmetric) formats. Use the same pair everywhere.
// ---------------------------------------------------------------------------
const queryText = (q: string) => `task: question answering | query: ${q}`;
const documentText = (title: string, text: string) => `title: ${title || "none"} | text: ${text}`;

class CountMismatch extends Error {}

const throttle = createTokenThrottle(config.EMBEDDING_TPM);
// Deliberately pessimistic for Arabic (~2.5 characters per token) so we stay under the limit.
const estimateTokens = (texts: string[]) => texts.reduce((n, t) => n + Math.ceil(t.length / 2.5), 0);

// Interactive requests fail fast; bulk ingestion is willing to wait out a rate limit.
const FAST = { tries: 3, maxWaitMs: 8_000 };
const PATIENT = { tries: 8, maxWaitMs: 120_000 };

async function embedRaw(inputs: string[], patient = false): Promise<number[][]> {
  const res = await withRetry(async () => {
    await throttle(estimateTokens(inputs));
    return ai.models.embedContent({
      model: config.EMBEDDING_MODEL,
      contents: inputs,
      config: { outputDimensionality: config.EMBEDDING_DIMS },
    });
  }, patient ? PATIENT : FAST);
  const vecs = (res.embeddings ?? []).map((e) => e.values ?? []);
  if (vecs.length !== inputs.length) {
    throw new CountMismatch(`sent ${inputs.length} inputs, got ${vecs.length} embeddings`);
  }
  for (const v of vecs) {
    if (v.length !== config.EMBEDDING_DIMS) {
      throw new Error(
        `embedding has ${v.length} dimensions but EMBEDDING_DIMS=${config.EMBEDDING_DIMS}. ` +
          `The database column is vector(${config.EMBEDDING_DIMS}); both must match the model's output.`
      );
    }
  }
  return vecs;
}

// Batches normally return one vector per input. If a batch is ever merged into a
// single embedding, fall back to one request per input instead of storing wrong vectors.
async function embedBatch(inputs: string[]): Promise<number[][]> {
  if (inputs.length === 1) return embedRaw(inputs, true);
  try {
    return await embedRaw(inputs, true);
  } catch (e) {
    if (!(e instanceof CountMismatch)) throw e;
    const out: number[][] = [];
    for (const input of inputs) out.push(...(await embedRaw([input], true)));
    return out;
  }
}

export async function embedQuery(text: string): Promise<number[]> {
  return (await embedRaw([queryText(text)]))[0];
}

// Used by src/rag/ingest.ts (batches of ~64 are safe).
export async function embedDocuments(items: { title: string; text: string }[]): Promise<number[][]> {
  return embedBatch(items.map((i) => documentText(i.title, i.text)));
}

// ---------------------------------------------------------------------------
// Chat (JSON out)
// ---------------------------------------------------------------------------
const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: { type: Type.STRING },
    grounded: { type: Type.BOOLEAN },
    follow_ups: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["answer", "grounded", "follow_ups"],
};

// Gemini 3.x rejects sampling params and uses thinking levels; gemini-2.x is the opposite.
function modelTuning(model: string = config.CHAT_MODEL) {
  const legacy = /^gemini-2\./.test(model);
  return legacy
    ? { temperature: 0, thinkingConfig: { thinkingBudget: 0 } }
    : { thinkingConfig: { thinkingLevel: config.GEMINI_THINKING as any } };
}

// Returns the raw JSON string produced by the model.
export async function completeJson(messages: ChatMsg[]): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));

  // Quotas and overload are per model, so if the main model is out of quota or busy, try the next.
  const models = [
    ...new Set([
      config.CHAT_MODEL,
      ...config.CHAT_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean),
    ]),
  ];

  const { value, model } = await withModelFallback(
    models,
    async (model) => {
      const res = await withRetry(
        () =>
          ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction: system,
              responseMimeType: "application/json",
              responseSchema: RESPONSE_SCHEMA,
              ...modelTuning(model),
            },
          }),
        FAST
      );
      // Empty text (e.g. blocked response) -> "{}" -> parsed as ungrounded -> safe refusal.
      return res.text ?? "{}";
    },
    { rounds: 1, log: (m) => console.warn(m) } // a student is waiting: one pass over the models, no long pauses
  );
  if (model !== models[0]) console.warn(`chat: answered with fallback model ${model}`);
  return value;
}

// ---------------------------------------------------------------------------
// PDF transcription (used when a PDF's own text layer is damaged or missing)
// ---------------------------------------------------------------------------
const PAGE_SEPARATOR = "<<<PAGE>>>";

const transcribePrompt = (pages: number) => `You are a precise transcription engine. The attached PDF has ${pages} page(s).
Transcribe ALL text on every page exactly as written, in natural reading order.

Rules:
- Keep the original language. Arabic stays Arabic. Never translate, summarize, correct spelling, or add anything.
- Keep headings such as "المادة (5)" or "Article 5" on their own line.
- Join the lines of one paragraph into a single line. Put each paragraph and each list item on its own line.
- Tables: one row per line, cells separated by " | ".
- Leave out page numbers, running headers and footers, watermarks and decorative graphics. Do not describe images.
- Output exactly ${pages} page(s), separated by a line containing only ${PAGE_SEPARATOR} (between pages, never at the start or end). A page without text is an empty section.
- Plain text only: no markdown, no code fences, no commentary.`;

/** Sends a (small) PDF to Gemini and returns the transcription of all its pages. */
export async function transcribePdf(
  pdf: Uint8Array,
  pageCount: number,
  model: string = config.CHAT_MODEL,
  retry: RetryOptions = PATIENT
): Promise<string> {
  const res = await withRetry(
    () =>
      ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: "application/pdf", data: Buffer.from(pdf).toString("base64") } },
              { text: transcribePrompt(pageCount) },
            ],
          },
        ],
        config: { ...modelTuning(model) },
      }),
    retry
  );
  return res.text ?? "";
}
