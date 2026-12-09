import type { NextFunction, Request, Response } from "express";

// Use AFTER requireAuth. The role comes from the user's app_metadata (only settable server-side).
// Grant it in the Supabase SQL editor:
//   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'
//   where email = 'you@university.edu';
export function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  if (res.locals.role !== "admin") return res.status(403).json({ error: "admin only" });
  next();
}
