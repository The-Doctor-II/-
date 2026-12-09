import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().default(3000),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  GEMINI_API_KEY: z.string().min(1),
  CHAT_MODEL: z.string().default("gemini-3.8-flash"),
  // Tried in order when CHAT_MODEL is overloaded or out of quota (limits are per model). Comma-separated.
  CHAT_FALLBACK_MODELS: z.string().default("gemini-3.5-flash-lite,gemini-2.5-flash-lite"),
  // Gemini 3.x only (ignored for gemini-2.x). "minimal" is not supported on 3.8 Flash.
  GEMINI_THINKING: z.enum(["low", "medium", "high"]).default("low"),

  // PDF transcription (only used for damaged/scanned PDFs). Empty = same as CHAT_MODEL.
  EXTRACT_MODEL: z.string().default(""),
  // Tried in order when the main model is overloaded (503) or rate-limited. Comma-separated.
  EXTRACT_FALLBACK_MODELS: z.string().default("gemini-3.5-flash-lite"),

  EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  // Must equal the vector(N) size of document_chunks.embedding (migration 0001 uses 1536).
  EMBEDDING_DIMS: z.coerce.number().default(1536),
  // Embedding tokens allowed per minute. The free tier allows 30000, so 25000 leaves headroom.
  // Set to 0 to disable pacing (paid tier).
  EMBEDDING_TPM: z.coerce.number().default(25000),

  RAG_TOP_K: z.coerce.number().default(6),
  RAG_MIN_SIMILARITY: z.coerce.number().default(0.3),
  HISTORY_TURNS: z.coerce.number().default(6),
});

export const config = schema.parse(process.env);
