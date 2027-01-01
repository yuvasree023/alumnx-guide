export default function handler(req, res) {
  const names = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_EMBED_MODEL', 'ALUMNX_MCP_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'];
  const present = {};
  for (const n of names) {
    const v = process.env[n];
    present[n] = v === undefined ? 'missing' : `set (${v.length} chars)`;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ok: true, runtime: process.version, region: process.env.VERCEL_REGION || 'local', env: present }));
}
