# Deploy runbook

The app is a plain Node project: no framework, no build step. Two ways to run it.

## 1. Local

```bash
npm install
cp .env.example .env.local     # fill in GEMINI_API_KEY and ALUMNX_MCP_URL
npm run ingest                 # builds the knowledge-base index into the database
npm run dev                    # http://localhost:3000
```

## 2. Vercel (production)

The four endpoints in `api/` are Vercel Node functions; `public/` is served as static
files. `vercel.json` only turns on clean URLs and gives `/api/chat` a 60 second budget.

1. Import the GitHub repo into a new Vercel project (framework preset: Other).
2. Environment variables, Production and Preview:
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` = `gemini-3.5-flash-lite`
   - `GEMINI_EMBED_MODEL` = `gemini-embedding-001`
   - `ALUMNX_MCP_URL` (the personal MCP link — never in the repo)
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
3. Build the index **into the hosted database**, once, from a machine that has the same
   two Turso values set:
   ```bash
   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... npm run ingest
   ```
   The index lives in the database, not in the repo, so a deploy without this step shows
   `indexedChunks: 0` on `/api/health` and the agent will refuse every knowledge question.
4. Deploy, then check `https://<project>.vercel.app/api/health`: it must report
   `ok: true`, `indexedChunks: 32`, `database: "remote"` and no `warning` field.

## The four checks to run on the live link

1. Ask a question that is in the document (fees): answer with the right numbers and a
   `Source:` line naming the section.
2. Ask something that is not in the document: clean refusal, no invented answer.
3. Attach a resume (PDF): parsed, job cards with apply links and matched skills.
4. Press a feedback button, then open `/dashboard`: the press appears under human-provided
   sentiment, the rest under AI-evaluated, and the stage table shows the token cost.

## What must never be committed

`.env.local`, any API key, and the personal MCP link. `.gitignore` covers `.env*` and the
local database file. If a key ever lands in a commit, rotate it — deleting the commit is not
enough.
