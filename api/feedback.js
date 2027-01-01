import { runFeedback } from '../lib/handlers.js';
import { send, readJson } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  try {
    const out = await runFeedback(await readJson(req));
    return send(res, out.status, out.body);
  } catch (err) {
    return send(res, 500, { error: err.message });
  }
}
