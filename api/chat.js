import { runChat } from '../lib/handlers.js';
import { send, readJson } from '../lib/http.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  try {
    const body = await readJson(req);
    const out = await runChat({
      conversationId: body.conversationId,
      message: body.message || '',
      file: body.file && body.file.base64 ? body.file : null,
    });
    return send(res, out.status, out.body);
  } catch (err) {
    console.error('chat error', err);
    return send(res, 500, { error: err.message || 'Something went wrong.' });
  }
}
