# Build status — 1 Jan 2027, 10:50 IST

## Runs end to end, verified locally
- `npm run dev` serves the chat at / and the analytics at /dashboard.
- `/api/health`: ok, 32 knowledge-base chunks indexed, Gemini key present, MCP link present.
- Knowledge question ("How much does the AI FDE Accelerator cost?") returns the right two
  prices with `Source: 3.1 AI FDE Accelerator`, category "Fees and plans", cost Rs 0.05.
- Off-topic question ("capital of France") returns the refusal, no invented answer.
- Resume upload (PDF) parsed, 6 jobs ranked, top match scored 80 with matched skills shown,
  each card carrying the portal's apply link.
- Feedback (Happy) stored as human; dashboard shows human and AI sentiment separately.
- Token ledger by stage: resume-extraction, knowledge-answer, resume-answer, sentiment,
  routing, query-embedding, each with its own cost.

## Framework blocker: resolved by removing the framework
Next.js would not install inside the per-command limit (the volume's disk I/O is very slow;
a 44MB tarball extract alone exceeded 90 seconds). Replaced with a no-build Node app:
`dev-server.js` for local, `api/*.js` for Vercel Node functions, one `lib/` shared.
Dependencies are now only `@libsql/client` and `mammoth`.

## Next
1. Public GitHub repo under yuvasree023 and the push.
2. Vercel deploy (Node functions), env vars: GEMINI_API_KEY, ALUMNX_MCP_URL,
   TURSO_DATABASE_URL, TURSO_AUTH_TOKEN.
3. Turso database (waiting on main / her go) — until then the deployed app has no
   persistent store, so conversations would not survive a cold start.
4. Re-run the four flows on the live link, then the video.
