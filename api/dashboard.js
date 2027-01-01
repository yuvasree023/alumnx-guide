import { runDashboard } from '../lib/handlers.js';
import { send } from '../lib/http.js';

export default async function handler(req, res) {
  try {
    const out = await runDashboard();
    return send(res, out.status, out.body);
  } catch (err) {
    return send(res, 500, { error: err.message });
  }
}
