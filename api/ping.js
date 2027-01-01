export default function handler(req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ok: true, runtime: process.version, node: process.env.VERCEL_REGION || 'local' }));
}
