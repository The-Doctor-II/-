# University AI Assistant: Server

An Express + TypeScript API that answers questions about university regulations. Answers come only from your PDFs, and every answer carries citations. This guide shows how to set it up and use it with nothing but a terminal and `curl`; no app needed.

```
PDFs ──ingest──▶ chunks + embeddings (Supabase pgvector)
                          │
question ──▶ POST /api/chat ──▶ retrieve ──▶ Gemini ──▶ validated answer + citations
```

## Contents

1. [Prerequisites](#1-prerequisites)
2. [Set up Supabase](#2-set-up-supabase)
3. [Configure the server](#3-configure-the-server)
4. [Index your PDFs](#4-index-your-pdfs)
5. [Run the server](#5-run-the-server)
6. [Get an access token](#6-get-an-access-token)
7. [Ask questions](#7-ask-questions)
8. [Chat history](#8-chat-history)
9. [Manage documents (admin)](#9-manage-documents-admin)
10. [Measure answer quality](#10-measure-answer-quality)
11. [API reference](#11-api-reference)
12. [Troubleshooting](#12-troubleshooting)

The examples use bash and `curl`. On Windows, use Git Bash or WSL. `jq` is handy for reading JSON but optional.

---

## 1. Prerequisites

- **Node.js 20 or newer**
- A **Supabase** project (free tier is fine)
- A **Gemini API key** from <https://aistudio.google.com/apikey>
- Your regulation PDFs, with a real text layer. Scanned PDFs need OCR first.

## 2. Set up Supabase

**Run all three migrations, in order**, in the Supabase dashboard under **SQL Editor** (or with the Supabase CLI):

1. `supabase/migrations/0001_rag_core.sql`: tables, vector search function, security rules
2. `supabase/migrations/0002_admin_and_storage.sql`: document status columns, history indexes, and a private `documents` storage bucket
3. `supabase/migrations/0003_service_role_grants.sql`: gives the server's `service_role` access to the tables. **Required**: Supabase no longer grants new tables to the API roles automatically.

Then create a user to test with: **Authentication → Users → Add user** (email + password; tick "Auto confirm user").

Collect these from **Project Settings → API**:

| Value | Used for |
|---|---|
| Project URL | server config and token requests |
| `service_role` key | server config. **Server only, never share it or put it in an app.** |
| `anon` public key | only in the token request in step 6 |

## 3. Configure the server

```bash
cd server
npm install
cp .env.example .env
```

Fill in `.env`:

```ini
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
GEMINI_API_KEY=...
```

The rest have working defaults:

| Variable | Default | Notes |
|---|---|---|
| `CHAT_MODEL` | `gemini-3.8-flash` | The model that writes answers. |
| `CHAT_FALLBACK_MODELS` | `gemini-3.5-flash-lite,gemini-2.5-flash-lite` | Used automatically if `CHAT_MODEL` is overloaded or out of quota. Comma-separated; empty = no fallback. |
| `GEMINI_THINKING` | `low` | `low`, `medium` or `high`. Higher is slower; may be more faithful. |
| `EXTRACT_MODEL` | *(empty)* | Model that transcribes damaged or scanned PDFs. Empty = use `CHAT_MODEL`. |
| `EXTRACT_FALLBACK_MODELS` | `gemini-3.5-flash-lite` | Tried in order when the main model is overloaded. Comma-separated. |
| `EMBEDDING_MODEL` | `gemini-embedding-2` | Changing it means re-indexing every PDF. |
| `EMBEDDING_DIMS` | `1536` | **Must equal** the `vector(1536)` size in the migration. |
| `EMBEDDING_TPM` | `25000` | Embedding tokens per minute the server sends. The Gemini free tier allows 30000. Use `0` on a paid plan. |
| `RAG_TOP_K` | `6` | How many passages are sent to the model. |
| `RAG_MIN_SIMILARITY` | `0.3` | Passages scoring lower are dropped. Tune it in step 10. |
| `PORT` | `3000` | |

## 4. Index your PDFs

Put your PDFs in the `pdfs/` folder at the project root (next to `server/`), then:

```bash
# 1. Preview. Extracts and chunks only: no API calls, no database writes.
npm run ingest -- --dry-run

# 2. Index for real, and store the PDFs so citations can link to them
npm run ingest -- --upload
```

**Damaged or scanned PDFs.** Some Arabic PDFs have a broken text layer: letters come out swapped (`االستراتيجية` instead of `الاستراتيجية`, `اإلشراف` instead of `الإشراف`), and scanned PDFs have no text at all. The ingest detects both. A real run then switches automatically to transcribing the pages with Gemini; the result is cached in `server/.cache/`, so a repeat or resumed run doesn't pay again. A 70-page PDF takes several minutes the first time. Options:

```bash
npm run ingest -- --extract gemini --dry-run   # preview the Gemini transcription (calls Gemini, saves nothing)
npm run ingest -- --extract gemini             # force it
npm run ingest -- --extract pdfjs              # force the PDF's own text layer, even if damaged
```

A transcription is a model's reading of the page, so spot-check numbers (percentages, credit hours, deadlines) against the PDF. If you have the original Word file, a freshly exported PDF often has a clean text layer and avoids all of this.

Read the dry-run output before indexing. You want chunk sizes of a few hundred to ~1200 characters, and the first chunks should look like clean text (not reversed Arabic or garbage).

Other forms:

```bash
npm run ingest -- ../pdfs/bylaws.pdf --title "اللائحة الأكاديمية"   # one file, custom title
```

Re-running is safe: a document is matched by file name and its chunks are replaced.

**Check it worked** (SQL Editor):

```sql
select title, status, page_count, chunk_count from documents;
```

## 5. Run the server

```bash
npm run dev          # auto-restarts on changes
# or for production:
npm run build && npm start
```

```bash
curl http://localhost:3000/health
# {"ok":true}
```

## 6. Get an access token

Every `/api/*` route needs a Supabase login token. Request one with the test user's credentials:

```bash
export SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
export ANON_KEY="your-anon-public-key"

export TOKEN=$(curl -s "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"student@example.com","password":"your-password"}' \
  | jq -r .access_token)

export API=http://localhost:3000
echo ${#TOKEN}    # should print a large number, not 4 ("null")
```

Tokens expire after about an hour. If you start getting `401`, run the command again.

Every example below sends `-H "Authorization: Bearer $TOKEN"`.

## 7. Ask questions

```bash
curl -s "$API/api/chat" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"ما هي نسبة الحضور المطلوبة لدخول الاختبار النهائي؟"}' | jq
```

The response (illustrative):

```json
{
  "sessionId": "5b0c…",
  "answer": "يشترط ألا تقل نسبة الحضور عن 75% من المحاضرات [1].",
  "grounded": true,
  "followUps": ["ماذا يحدث إذا تجاوزت نسبة الغياب الحد المسموح؟"],
  "citations": [
    {
      "marker": 1,
      "documentId": "a1f3…",
      "title": "اللائحة الأكاديمية",
      "page": 4,
      "snippet": "المادة (7) يشترط ألا تقل نسبة الحضور…"
    }
  ]
}
```

How to read it:

- **`answer`** contains `[1]`, `[2]` markers. Each matches a `citations[].marker`. Markers are always numbered 1, 2, 3… in order of appearance, so you never see gaps like `[1][3]`.
- **`grounded: false`** means the regulations didn't contain the answer. The server then returns a fixed "not found, contact Student Affairs" message (in the language of the question) with no citations. It never guesses.
- **`snippet`** is the part of the cited passage that best matches the claim (the best-matching sentence plus what follows it, up to about 400 characters). A leading or trailing `…` means the passage continues.
- **`followUps`** are suggested next questions.

**Follow-up questions** keep their context if you pass the `sessionId` back:

```bash
SESSION=$(curl -s "$API/api/chat" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"How do I withdraw from a course?"}' | jq -r .sessionId)

curl -s "$API/api/chat" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"message\":\"What is the deadline?\",\"sessionId\":\"$SESSION\"}" | jq
```

Messages are limited to 1000 characters. One known limit: retrieval searches on the new message alone, so a vague follow-up ("and the deadline?") can miss. Asking a self-contained question works best.

**Open the source PDF** behind a citation. This returns a link valid for 10 minutes, with `#page=` so viewers jump to the page:

```bash
curl -s "$API/api/documents/DOCUMENT_ID/url?page=4" -H "Authorization: Bearer $TOKEN" | jq -r .url
```

This works only for PDFs that are in storage: ones indexed with `--upload`, or uploaded through the admin API.

## 8. Chat history

```bash
# List your conversations (newest first). Optional: ?limit=30 (1-100) and ?before=<nextBefore>
curl -s "$API/api/sessions" -H "Authorization: Bearer $TOKEN" | jq

# One conversation with all messages and citations
curl -s "$API/api/sessions/SESSION_ID" -H "Authorization: Bearer $TOKEN" | jq

# Delete one / delete all of your history (both return 204)
curl -s -X DELETE "$API/api/sessions/SESSION_ID" -H "Authorization: Bearer $TOKEN"
curl -s -X DELETE "$API/api/sessions"            -H "Authorization: Bearer $TOKEN"
```

When a list returns a non-null `nextBefore`, pass it as `?before=` to get the next page. You can only ever see your own sessions.

## 9. Manage documents (admin)

### Make a user an admin

In the SQL Editor:

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
where email = 'you@university.edu';
```

Then log in as that user (step 6). If a request still returns `403 admin only`, request a fresh token.

### Upload a PDF

```bash
curl -s -X POST "$API/api/documents" \
  -H "Authorization: Bearer $TOKEN" \
  -F title="اللائحة الأكاديمية 2026" \
  -F file=@../pdfs/academic-regulations.pdf | jq
```

This returns `202` immediately with `"status": "processing"`. Indexing runs in the background (one document at a time) and can take minutes for large files. Poll until it finishes:

```bash
curl -s "$API/api/documents" -H "Authorization: Bearer $TOKEN" | jq '.documents[] | {title, status, error, chunk_count}'
```

`status` becomes `ready`, or `failed` with a readable `error` (for example, a scanned PDF with no text). Max file size is 50 MB.

### Replace, rename, re-index, delete

```bash
ID=DOCUMENT_ID

# Replace the PDF and re-index it (add -F title=... to rename at the same time)
curl -s -X PUT "$API/api/documents/$ID" -H "Authorization: Bearer $TOKEN" -F file=@new-version.pdf

# Rename only
curl -s -X PUT "$API/api/documents/$ID" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"title":"New title"}'

# Re-chunk and re-embed the stored PDF (e.g. after changing the chunker or the title)
curl -s -X POST "$API/api/documents/$ID/reindex" -H "Authorization: Bearer $TOKEN"

# Delete the document, its indexed content and its stored file (204)
curl -s -X DELETE "$API/api/documents/$ID" -H "Authorization: Bearer $TOKEN"
```

Renaming alone does not refresh the embeddings. Run `reindex` if the new title matters for search.

## 10. Measure answer quality

Spot-checking with `curl` doesn't scale. The benchmark runner executes the same pipeline the API uses against a list of questions you write.

```bash
cp scripts/eval/questions.example.json scripts/eval/questions.json   # then edit it
```

Each question says what a correct result looks like:

```json
{
  "id": "attendance",
  "question": "ما نسبة الحضور المطلوبة؟",
  "evidence": ["الحضور", "75%"],
  "mustContain": ["75"],
  "tags": ["attendance"]
}
```

- `evidence`: text that must appear in a retrieved passage for it to count as the right source (all strings must match)
- `mustContain`: facts the final answer must include
- `"answerable": false`: an out-of-scope question the bot must refuse

Take `evidence` and `mustContain` from the real PDF, not from the bot's own answer. Aim for 30–50 questions, including at least 8 out-of-scope ones.

```bash
npm run evaluate                         # full run: retrieval + answers + refusals
npm run evaluate -- --retrieval-only     # no LLM calls, fast and cheap
npm run evaluate -- --sweep              # shows which RAG_MIN_SIMILARITY works best
npm run evaluate -- --verbose --out eval-results/run1.json --min-pass 0.8
```

Run `--sweep` after your first ingest and set `RAG_MIN_SIMILARITY` from it. The default of `0.3` is only a starting guess. `--min-pass` makes the command exit with an error below that score, which is useful as a check after changing the chunker or prompt. Answers vary slightly between runs, so repeat a run before trusting small differences.

## 11. API reference

All routes need `Authorization: Bearer <token>`.

| Method | Route | Who | Purpose |
|---|---|---|---|
| GET | `/health` | anyone | Liveness check (no token needed) |
| POST | `/api/chat` | user | Ask a question. Body: `{ "message", "sessionId"? }` |
| GET | `/api/sessions` | user | List your conversations (`limit`, `before`) |
| GET | `/api/sessions/:id` | user | One conversation with messages |
| DELETE | `/api/sessions/:id` | user | Delete one conversation |
| DELETE | `/api/sessions` | user | Delete all your conversations |
| GET | `/api/documents/:id/url` | user | Signed link to the source PDF (`?page=N`) |
| GET | `/api/documents` | admin | List documents with status and counts |
| POST | `/api/documents` | admin | Upload + index. Multipart: `file`, `title` |
| PUT | `/api/documents/:id` | admin | Replace PDF and/or rename |
| POST | `/api/documents/:id/reindex` | admin | Re-index the stored PDF |
| DELETE | `/api/documents/:id` | admin | Delete document, chunks and file |

Status codes: `200` OK · `202` accepted, indexing in background · `204` done, no body · `400` invalid input · `401` missing or invalid token · `403` admin only · `404` not found · `413` file over 50 MB · `500` server error (details in the server log).

## 12. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `401 invalid token` | Token expired (about 1 hour). Repeat step 6. |
| `403 admin only` | The user isn't an admin yet (step 9). Request a new token afterwards. |
| Every answer is "I couldn't find an answer" | Nothing indexed (check the SQL query in step 4), or `RAG_MIN_SIMILARITY` is too high. Run `npm run evaluate -- --sweep`. |
| `permission denied for table … [42501]` | Migration `0003` hasn't been run. Run it in the SQL Editor. If it still fails, `SUPABASE_SERVICE_ROLE_KEY` is probably the anon/publishable key; use the secret (`service_role`) key from Project Settings → API. |
| `retrieval failed: function match_document_chunks…` | Migrations not applied. Run both, in order (step 2). |
| `embedding has N dimensions but EMBEDDING_DIMS=…` | Model output and the database column disagree. Set `EMBEDDING_DIMS` and the `vector(N)` size in the migrations to the same number, then re-ingest. |
| Ingest shows `429 … RESOURCE_EXHAUSTED` or pauses with "pacing: waiting…" | Normal on the Gemini free tier (30,000 embedding tokens per minute). Ingest paces itself and resumes automatically. A large PDF takes a few minutes. If it fails with a *daily* quota message, wait for the reset or enable billing. |
| Ingest prints `Warning: TT: undefined function` | Harmless font notice from the PDF reader. Text extraction is not affected. |
| Ingest says the Arabic text layer is damaged (swapped letters) | Expected for some PDFs. A real run transcribes with Gemini automatically; see step 4. |
| `429 … generate_content_free_tier_requests … per day` | The Gemini **free tier** daily cap (20 requests/day for `gemini-3.8-flash`) is used up; it resets at midnight Pacific time. Chat falls back to `CHAT_FALLBACK_MODELS` automatically. For real use, enable billing in AI Studio: limits are per project, and linking a billing account moves you to Tier 1 with far higher limits. |
| `503 UNAVAILABLE … high demand` while transcribing | Google's model is overloaded (temporary). Ingest retries, then tries the fallback models, then waits and goes round again, up to about 3 minutes in total. Just re-run it if it still fails: pages already transcribed are cached and are not paid for again. |
| `fetch failed` | A network problem reaching Gemini or Supabase. Ingest retries and prints the real cause (`ENOTFOUND`, `ETIMEDOUT`…). Test with `Test-NetConnection generativelanguage.googleapis.com -Port 443` in PowerShell. Check VPN, proxy, firewall and DNS. Re-running is safe; transcription progress is cached. |
| Ingest says "almost no text extracted" | Scanned PDF. OCR it first. |
| Ingest warns the Arabic text "looks reversed" | The PDF stores text in visual order. Re-export it from the source document. |
| Document stuck on `failed` with "interrupted by server restart" | The server restarted mid-index. Call `/reindex`. |
| Citations have no "open PDF" link (404 on `/url`) | That PDF isn't in storage. Re-run `npm run ingest -- --upload`, or upload it via the admin API. |
| Occasional 429 / 503 from the model | Gemini rate limit or overload. The server retries automatically a few times. If it persists, lower request volume. |
| `npm run build` shows type errors | Run `npm install` again. I couldn't type-check against the installed packages, so expect to fix a small one around the `pdfjs-dist` import. |

### Before exposing this publicly

CORS is currently open to any origin, and there is no rate limiting on `/api/chat` (every request costs an LLM call). Restrict `cors()` to your app's origin and add rate limiting before you deploy. Use HTTPS, and keep `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` in the server's environment only.
