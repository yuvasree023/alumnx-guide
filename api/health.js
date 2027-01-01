// Kept deliberately defensive: if anything in the agent layer fails to load, this
// endpoint reports the reason instead of a blank invocation failure.
export default async function handler(req, res) {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    const { runHealth } = await import('../lib/handlers.js');
    const out = await runHealth();
    return send(out.status, out.body);
  } catch (err) {
    return send(500, {
      ok: false,
      stage: 'load-or-run',
      error: err && err.message ? err.message : String(err),
      stack: err && err.stack ? String(err.stack).split('\n').slice(0, 6) : null,
      node: process.version,
    });
  }
}
