# Build status — 1 Jan 2027, 10:53 IST

## Working and verified locally
- `npm run dev` serves the chat at / and analytics at /dashboard; four endpoints:
  chat, feedback, dashboard, health.
- Health: ok, 32 chunks indexed, Gemini key present, MCP link present, database "local file".
- Fees question: correct two prices, `Source: 3.1 AI FDE Accelerator`, category "Fees and plans".
- Off-topic question: refusal (0.470 against the 0.55 floor).
- Resume PDF: parsed, six jobs ranked, top score 80, matched skills and apply links shown.
- Unpaid roles are flagged and pushed down the ranking (Daleel AI dropped out of the top six).
- Feedback stored as human; dashboard separates human-given from agent-inferred sentiment.
- Token ledger by stage with per-stage cost.

## Waiting on
1. Turso (TURSO_DATABASE_URL, TURSO_AUTH_TOKEN) — blocks the deploy, because a serverless
   host cannot keep the SQLite file and the "return to previous conversations" requirement
   would fail in front of a reviewer. Fallback if she says no: Vercel Blob storage.
2. GitHub token from her vault link — repo https://github.com/yuvasree023/alumnx-guide exists
   and is empty; one push fills it.
3. Her go on the architecture document before the form is submitted.

## Ready to go
- `DEPLOY.md`: exact Vercel steps, the env var list, and the one-time `npm run ingest` against
  the hosted database (without it the deployed app refuses every knowledge question).
- `architecture-form-answers.md`: the four form boxes, ready to paste.
- `video-script.md`: 2m30 shot list with the real numbers.
