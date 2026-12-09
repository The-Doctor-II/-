/**
 * CLI for indexing PDFs. The real work lives in src/rag/ingest.ts.
 *
 * Usage (run from server/):
 *   npm run ingest                                   # every PDF in ../pdfs
 *   npm run ingest -- ../pdfs/bylaws.pdf --title "اللائحة الأكاديمية"
 *   npm run ingest -- --upload                       # also store PDFs in Supabase Storage,
 *                                                    # so the app can open them from citations
 *   npm run ingest -- --dry-run                      # extract + chunk only, no embeddings, no DB writes
 *   npm run ingest -- --extract gemini               # force Gemini transcription (default: auto)
 *   npm run ingest -- --extract gemini --dry-run     # preview the Gemini transcription
 *
 * Re-running is safe: a document is matched by its file_path and its chunks are replaced.
 */
import fs from "node:fs";
import path from "node:path";
import { describeError } from "../src/lib/rateLimit";
import { ingestPdf, type ExtractMode } from "../src/rag/ingest";

async function main() {
  const args = process.argv.slice(2);
  let dryRun = false;
  let upload = false;
  let extract: ExtractMode = "auto";
  let title: string | undefined;
  let dir = path.resolve(process.cwd(), "../pdfs");
  const files: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--dry-run") dryRun = true;
    else if (a === "--upload") upload = true;
    else if (a === "--title") title = args[++i];
    else if (a === "--extract") {
      const v = args[++i];
      if (v !== "auto" && v !== "pdfjs" && v !== "gemini") throw new Error("--extract must be auto, pdfjs or gemini");
      extract = v;
    }
    else if (a === "--dir") dir = path.resolve(args[++i]);
    else files.push(path.resolve(a));
  }

  console.log("ingest starting…");
  if (files.length === 0) {
    console.log(`Looking for PDFs in ${dir}`);
    if (!fs.existsSync(dir)) throw new Error(`PDF folder not found: ${dir}`);
    files.push(
      ...fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort().map((f) => path.join(dir, f))
    );
  }
  if (files.length === 0) throw new Error(`no PDFs found in ${dir}`);
  console.log(`Found ${files.length} PDF(s)${dryRun ? " (dry run: nothing will be saved)" : ""}:`);
  for (const f of files) console.log(`  - ${f}`);
  if (title && files.length > 1) throw new Error("--title only works with a single file");

  const failed: string[] = [];
  for (const f of files) {
    try {
      await ingestPdf(f, { title, dryRun, extract });
      if (upload && !dryRun) {
        // Key = file name, which is also what ingestPdf stores in documents.file_path.
        const { uploadPdf } = await import("../src/lib/storage");
        await uploadPdf(path.basename(f), fs.readFileSync(f));
        console.log("  ↑ uploaded to storage");
      }
    } catch (err) {
      console.error(`  ✗ ${path.basename(f)}: ${describeError(err)}`);
      failed.push(path.basename(f));
    }
  }
  console.log(`\nDone. ${files.length - failed.length}/${files.length} succeeded.`);
  if (failed.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
