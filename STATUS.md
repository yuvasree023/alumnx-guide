# Build status — 29 Dec 2026, 19:41 IST

## Done and verified
- Knowledge base indexed: 32 chunks (`npm run ingest`, writes to local.db).
- Retrieval: fee question scored 0.761 and answered correctly from the document;
  off-topic question scored 0.470, below the 0.55 floor, so the refusal path fires.
- Alumnx Jobs MCP: resume search returns 8 jobs; local re-rank scored them 70/60/55
  with real location and experience parsed out of the portal's text response.
- Sentiment labelling works.
- Cost estimate: 620 in / 100 out tokens = about Rs 0.04 at paid rates.

## Fixed during testing
- `parseJobs` now matches the real per-tool formats: `search_jobs_by_resume` returns
  `Experience: ... | Location: ... | Skills: ...` with no Mode field, while
  `search_jobs_by_keyword` returns `Mode: ... | Location: ... | Experience: ...`.
  Both shapes are handled; skills are used for the re-rank.
- The source line under a knowledge answer is now set from the retrieved chunk heading,
  not from what the model writes (the model had cited the wrong section).

## Blocker
`npm install next` does not finish inside the 2-minute per-command limit in this
environment, and `node_modules/next` is left half-extracted. Everything except the
framework is installed (@libsql/client, mammoth, react, react-dom).

Two ways out, in order of preference:
1. `rm -rf node_modules/next node_modules/@next` then install next alone with a longer
   window (e.g. from a shell that is not limited to 120s per command).
2. Drop Next.js for a single `server.js` on node:http that serves the same HTML/CSS/JS
   and the same four endpoints. No build step, no framework install; deploy on Render
   or Koyeb free tier instead of Vercel. The lib/ layer does not change.

## Not started
- Turso database (free plan, no card) and the two env vars.
- Public GitHub repo under yuvasree023 and the push.
- Deploy, then the four-flow test on the live link.
- Architecture form submission (gated on her go), video script.

## Where things live
- Project: /workspace/alumnx-guide (persistent).
- Credentials: `.env.local` in the project (Gemini key, name "alumnx-guide" in her AI Studio).
  The personal MCP link is also at `~/.alumnx/mcp_url.txt`. Neither is in git.
- Draft architecture document + flowchart: /downloads/alumnx/.
