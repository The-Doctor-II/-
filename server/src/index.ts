import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import multer from "multer";
import { config } from "./config";
import { chatRouter } from "./routes/chat";
import { documentsRouter, markStaleJobs } from "./routes/documents";
import { sessionsRouter } from "./routes/sessions";

const app = express();
app.use(cors());
app.use(express.json({ limit: "100kb" }));

app.get("/health", (_req, res) => res.json({ ok: true }));
app.use("/api/chat", chatRouter);
app.use("/api/sessions", sessionsRouter);
app.use("/api/documents", documentsRouter);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
});

markStaleJobs().catch((e) => console.error("startup cleanup failed:", e));
app.listen(config.PORT, () => console.log(`API on :${config.PORT}`));
