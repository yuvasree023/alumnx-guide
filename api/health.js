import { runHealth } from '../lib/handlers.js';
import { send } from '../lib/http.js';

export default async function handler(req, res) {
  const out = await runHealth();
  return send(res, out.status, out.body);
}
