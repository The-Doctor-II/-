import { Router } from "express";
import { z } from "zod";
import { supabase } from "../lib/supabase";
import { requireAuth } from "../middleware/auth";

export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

const idSchema = z.string().uuid();
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  before: z.string().datetime({ offset: true }).optional(), // cursor: updated_at of the last item
});

// GET /api/sessions  -> newest activity first, cursor-paginated
sessionsRouter.get("/", async (req, res, next) => {
  try {
    const q = listQuery.safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: "invalid query" });
    const { limit, before } = q.data;

    let query = supabase
      .from("chat_sessions")
      .select("id, title, created_at, updated_at")
      .eq("user_id", res.locals.userId)
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (before) query = query.lt("updated_at", before);

    const { data, error } = await query;
    if (error) throw error;
    const sessions = data ?? [];
    res.json({
      sessions,
      nextBefore: sessions.length === limit ? sessions[sessions.length - 1].updated_at : null,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/sessions/:id  -> session + all messages (with citations), oldest first
sessionsRouter.get("/:id", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "invalid id" });

    const { data: session } = await supabase
      .from("chat_sessions").select("id, title, created_at, updated_at")
      .eq("id", id.data).eq("user_id", res.locals.userId).maybeSingle();
    if (!session) return res.status(404).json({ error: "session not found" });

    const { data: messages, error } = await supabase
      .from("chat_messages").select("id, role, content, citations, created_at")
      .eq("session_id", id.data).order("created_at", { ascending: true });
    if (error) throw error;

    res.json({ session, messages: messages ?? [] });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/sessions/:id
sessionsRouter.delete("/:id", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "invalid id" });

    const { data, error } = await supabase
      .from("chat_sessions").delete()
      .eq("id", id.data).eq("user_id", res.locals.userId).select("id");
    if (error) throw error;
    if (!data?.length) return res.status(404).json({ error: "session not found" });
    res.status(204).end(); // messages are removed by ON DELETE CASCADE
  } catch (err) {
    next(err);
  }
});

// DELETE /api/sessions  -> clear all of the user's history (Profile screen)
sessionsRouter.delete("/", async (_req, res, next) => {
  try {
    const { error } = await supabase.from("chat_sessions").delete().eq("user_id", res.locals.userId);
    if (error) throw error;
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
