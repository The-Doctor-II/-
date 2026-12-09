import { config } from "../config";
import { embedQuery } from "../lib/llm";
import { supabase } from "../lib/supabase";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  title: string;
  page: number | null;
  content: string;
  similarity: number;
}

export interface RetrieveOptions {
  topK?: number;
  minSimilarity?: number;
}

export async function retrieve(
  query: string,
  opts: RetrieveOptions = {}
): Promise<RetrievedChunk[]> {
  const queryEmbedding = await embedQuery(query);

  const { data, error } = await supabase.rpc("match_document_chunks", {
    query_embedding: queryEmbedding,
    match_count: opts.topK ?? config.RAG_TOP_K,
    min_similarity: opts.minSimilarity ?? config.RAG_MIN_SIMILARITY,
  });
  if (error) throw new Error(`retrieval failed: ${error.message}`);

  return (data ?? []).map((r: any) => ({
    id: r.id,
    documentId: r.document_id,
    title: r.title,
    page: r.page,
    content: r.content,
    similarity: r.similarity,
  }));
}
