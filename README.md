# Alumnx Guide

A WhatsApp-style chat agent built for the Alumnx AI Labs FDE Talent Hunt.

It does three things:

1. **Answers questions from the Alumnx knowledge base.** Retrieval over the provided
   document, answers written only from the retrieved sections, and a similarity floor
   that makes the agent say "that is not in the knowledge base" instead of guessing.
2. **Reads a resume and recommends jobs.** Upload a PDF or DOCX in the chat; the agent
   extracts a structured profile, searches Alumnx Jobs over MCP, and re-ranks the
   results on skill overlap, experience fit and location before showing them.
3. **Reports what it costs.** Every model call is written to a token ledger by stage,
   so each reply shows its own tokens and cost, and the dashboard shows the totals.

## How it works

```
chat UI (app/page.js)
  -> POST /api/chat
     -> load session (conversation history, stored resume profile)
     -> intent router (rules first, model only for ambiguous text)
     -> knowledge path: embed question -> top-k chunks -> similarity gate -> answer or refuse
     -> resume path: parse file -> extract profile -> MCP search -> local re-rank
     -> sentiment: explicit feedback, or inferred and labelled by source
     -> token + cost ledger
  -> reply in the chat, aggregates in /dashboard
```

| Layer | Choice |
| --- | --- |
| UI | One HTML page, vanilla JS and plain CSS in the WhatsApp palette (no framework, no build step) |
| Model | Gemini (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`) |
| Retrieval | Gemini embeddings + cosine similarity over chunks stored in the database |
| Resume parsing | Gemini reads PDFs directly; DOCX is text-extracted with mammoth |
| Jobs | Alumnx Jobs MCP (`search_jobs_by_resume`, `search_jobs_by_keyword`, `match_jobs`) — never `post_job` |
| State | libSQL / Turso (SQLite-compatible) for conversations, feedback, ledger, profiles, chunks |
| Hosting | Vercel, as Node functions; the same handlers run locally with `npm run dev` |

## Run it locally

```bash
npm install
cp .env.example .env.local        # then fill in the values
npm run ingest                    # builds the knowledge-base index
npm run dev                       # http://localhost:3000
```

There is no build step: `dev-server.js` serves `public/` and routes `/api/*` to the same
handlers that the deployed functions use, so what runs locally is what runs in production.

`.env.local` needs:

- `GEMINI_API_KEY` — from Google AI Studio.
- `ALUMNX_MCP_URL` — the personal MCP link from alumnx.com/jobs (Connect through MCP).
- `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` — only for a remote database. Without
  them the app uses a local SQLite file, which is fine for development.

Secrets live in environment variables only. They are not in this repository, not in
the deployed bundle, and not in the demo video.

## Endpoints

| Route | What it does |
| --- | --- |
| `POST /api/chat` | One turn. JSON `{conversationId, message}`, plus `file: {filename, mimeType, base64}` when a resume is attached. |
| `POST /api/feedback` | `{conversationId, messageId, value}` where value is `happy`, `neutral` or `not_happy`. |
| `GET /api/dashboard` | Aggregates: categories, sentiment by source, stage costs, conversations. |
| `GET /api/health` | Whether the key, the MCP link and the index are in place. |

Files: `public/index.html` (chat), `public/dashboard.html` (analytics), `api/*.js` (the four
functions), `lib/` (agent logic: db, gemini, retrieval, mcp, resume, pricing, handlers),
`scripts/ingest.mjs` (index builder), `data/knowledge-base.txt` (their document).

## Notes on the choices

- **One agent, not three pipelines.** Real questions cross the boundaries ("two years in
  Python, want the AI course, what jobs would that get me?"), so the router picks a path
  per message while the agent keeps one conversation and one ledger.
- **The refusal is a feature.** Below the similarity floor the agent says so, because the
  brief counts an invented answer as a failure.
- **The re-rank is ours.** Passing the portal's list through untouched earns basic marks,
  so skills, experience band and location are scored locally and the top matches shown.
- **Sentiment has two sources.** What the user pressed is stored as `human`; what the
  agent inferred is stored as `ai`. The dashboard never adds them together.

## Cost estimates

Costs are computed at the published Gemini paid-tier rates
(`gemini-3.5-flash-lite`: $0.30 per 1M input, $2.50 per 1M output; embeddings $0.15 per 1M)
and shown in rupees at `USD_INR`. The demo ran on the free tier, so the real spend was
zero; the estimate is what the same traffic would cost on paid credits.

## Limits

This is a one-week build. It is a single-page demo app: sessions are anonymous and live
in the browser's local storage, there are no user accounts or passwords, and only the
provided knowledge base is indexed.
