import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { downloadPdf, removePdf, signedUrl, uploadPdf } from "../lib/storage";
import { supabase } from "../lib/supabase";
import { requireAuth } from "../middleware/auth";
import { requireAdmin } from "../middleware/requireAdmin";
import { ingestPdf } from "../rag/ingest";

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
});
const admin = [requireAuth, requireAdmin];

const idSchema = z.string().uuid();
const titleSchema = z.string().trim().min(1).max(200);
const isPdf = (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-";

const LIST_COLUMNS =
  "id, title, status, error, page_count, chunk_count, created_at, updated_at";

// ---------------------------------------------------------------------------
// Background indexing. Embedding a large PDF takes a while, so uploads return
// 202 immediately and the admin dashboard polls GET /api/documents for `status`.
// Jobs run one at a time to stay under embedding-API rate limits.
// ---------------------------------------------------------------------------
let queue: Promise<void> = Promise.resolve();
const enqueue = (job: () => Promise<void>) => {
  queue = queue.then(job, job);
};

async function runIngest(documentId: string, title: string, pdf: Buffer): Promise<void> {
  const tmp = path.join(os.tmpdir(), `${randomUUID()}.pdf`);
  try {
    fs.writeFileSync(tmp, pdf);
    await ingestPdf(tmp, { title, documentId }); // sets status = ready + counts on success
  } catch (err) {
    console.error(`ingest failed for ${documentId}:`, err);
    await supabase
      .from("documents")
      .update({
        status: "failed",
        error: (err as Error).message.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq("id", documentId);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// Jobs live in memory, so a restart orphans anything still "processing". Call once at startup.
export async function markStaleJobs(): Promise<void> {
  await supabase
    .from("documents")
    .update({ status: "failed", error: "interrupted by server restart — re-index it" })
    .eq("status", "processing");
}

// ---------------------------------------------------------------------------
// Any signed-in user: open the source PDF behind a citation.
// GET /api/documents/:id/url?page=12  ->  { url, expiresIn }
// ---------------------------------------------------------------------------
documentsRouter.get("/:id/url", requireAuth, async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "invalid id" });

    const { data } = await supabase.from("documents").select("file_path").eq("id", id.data).maybeSingle();
    if (!data?.file_path) return res.status(404).json({ error: "document not found" });

    const url = await signedUrl(data.file_path, 600);
    if (!url) return res.status(404).json({ error: "source file is not available" });

    const page = Number(req.query.page);
    res.json({
      url: Number.isInteger(page) && page > 0 ? `${url}#page=${page}` : url,
      expiresIn: 600,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

// GET /api/documents
documentsRouter.get("/", admin, async (_req, res, next) => {
  try {
    const { data, error } = await supabase
      .from("documents").select(LIST_COLUMNS).order("created_at", { ascending: false });
    if (error) throw error;
    res.json({ documents: data ?? [] });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents   multipart: file (PDF), title
documentsRouter.post("/", admin, upload.single("file"), async (req, res, next) => {
  try {
    const title = titleSchema.safeParse(req.body?.title);
    if (!title.success) return res.status(400).json({ error: "title is required" });
    const file = req.file;
    if (!file || !isPdf(file.buffer)) return res.status(400).json({ error: "a PDF file is required" });

    const key = `${randomUUID()}.pdf`;
    await uploadPdf(key, file.buffer);

    const { data, error } = await supabase
      .from("documents")
      .insert({ title: title.data, file_path: key, status: "processing" })
      .select(LIST_COLUMNS).single();
    if (error) {
      await removePdf(key);
      throw error;
    }

    enqueue(() => runIngest(data.id, title.data, file.buffer));
    res.status(202).json(data);
  } catch (err) {
    next(err);
  }
});

// PUT /api/documents/:id   multipart: file? (replace PDF + re-index), title? (rename only)
documentsRouter.put("/:id", admin, upload.single("file"), async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "invalid id" });

    const { data: doc } = await supabase
      .from("documents").select("id, title, file_path").eq("id", id.data).maybeSingle();
    if (!doc) return res.status(404).json({ error: "document not found" });

    let title: string | undefined;
    if (req.body?.title !== undefined) {
      const t = titleSchema.safeParse(req.body.title);
      if (!t.success) return res.status(400).json({ error: "invalid title" });
      title = t.data;
    }
    const file = req.file;
    if (!file && !title) return res.status(400).json({ error: "send a file and/or a title" });

    if (!file) {
      // Rename only. (Chunk embeddings include the old title; use /reindex to refresh them.)
      const { data, error } = await supabase
        .from("documents").update({ title, updated_at: new Date().toISOString() })
        .eq("id", id.data).select(LIST_COLUMNS).single();
      if (error) throw error;
      return res.json(data);
    }

    if (!isPdf(file.buffer)) return res.status(400).json({ error: "a PDF file is required" });
    const key = doc.file_path ?? `${randomUUID()}.pdf`;
    await uploadPdf(key, file.buffer);

    const { data, error } = await supabase
      .from("documents")
      .update({
        ...(title ? { title } : {}),
        file_path: key, status: "processing", error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id.data).select(LIST_COLUMNS).single();
    if (error) throw error;

    enqueue(() => runIngest(doc.id, title ?? doc.title, file.buffer));
    res.status(202).json(data);
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/reindex   (re-chunk + re-embed the stored PDF, e.g. after changing the chunker)
documentsRouter.post("/:id/reindex", admin, async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "invalid id" });

    const { data: doc } = await supabase
      .from("documents").select("id, title, file_path").eq("id", id.data).maybeSingle();
    if (!doc) return res.status(404).json({ error: "document not found" });

    let pdf: Buffer;
    try {
      if (!doc.file_path) throw new Error("no file");
      pdf = await downloadPdf(doc.file_path);
    } catch {
      return res.status(404).json({ error: "no stored PDF for this document; upload it again" });
    }

    const { data, error } = await supabase
      .from("documents")
      .update({ status: "processing", error: null, updated_at: new Date().toISOString() })
      .eq("id", id.data).select(LIST_COLUMNS).single();
    if (error) throw error;

    enqueue(() => runIngest(doc.id, doc.title, pdf));
    res.status(202).json(data);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/documents/:id   (chunks are removed by ON DELETE CASCADE)
documentsRouter.delete("/:id", admin, async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "invalid id" });

    const { data: doc } = await supabase
      .from("documents").select("file_path").eq("id", id.data).maybeSingle();
    if (!doc) return res.status(404).json({ error: "document not found" });

    const { error } = await supabase.from("documents").delete().eq("id", id.data);
    if (error) throw error;
    if (doc.file_path) await removePdf(doc.file_path);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
