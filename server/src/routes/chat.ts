import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { supabase } from "../lib/supabase";
import { requireAuth } from "../middleware/auth";
import { answerQuestion } from "../rag/answer";

export const chatRouter = Router();

const body = z.object({
  message: z.string().trim().min(1).max(1000),
  sessionId: z.string().uuid().optional(),
});

chatRouter.post("/", requireAuth, async (req, res, next) => {
  try {
    const parsed = body.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid body" });
    const { message } = parsed.data;
    const userId: string = res.locals.userId;

    // 1. Resolve or create the session (and make sure it belongs to this user).
    let sessionId = parsed.data.sessionId;
    if (sessionId) {
      const { data } = await supabase
        .from("chat_sessions").select("id")
        .eq("id", sessionId).eq("user_id", userId).maybeSingle();
      if (!data) return res.status(404).json({ error: "session not found" });
    } else {
      const { data, error } = await supabase
        .from("chat_sessions")
        .insert({ user_id: userId, title: message.slice(0, 60) })
        .select("id").single();
      if (error) throw error;
      sessionId = data.id;
    }

    // 2. Recent history for conversational context.
    const { data: rows } = await supabase
      .from("chat_messages").select("role, content")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(config.HISTORY_TURNS * 2);
    const history = (rows ?? []).reverse() as { role: "user" | "assistant"; content: string }[];

    // 3. Retrieve + generate + validate (shared with scripts/evaluate.ts).
    const { chunks, rawAnswer, citedIndexes, ...result } = await answerQuestion(message, history);

    // 4. Persist both turns.
    await supabase.from("chat_messages").insert([
      { session_id: sessionId, role: "user", content: message },
      { session_id: sessionId, role: "assistant", content: result.answer, citations: result.citations },
    ]);

    await supabase
      .from("chat_sessions").update({ updated_at: new Date().toISOString() }).eq("id", sessionId);

    res.json({ sessionId, ...result });
  } catch (err) {
    next(err);
  }
});
