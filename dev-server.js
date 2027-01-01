// Local development server: serves public/ and routes /api/* to the same
// handlers the deployed functions use.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { runChat, runFeedback, runDashboard, runHealth } from './lib/handlers.js';
import { send, readJson } from './lib/http.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.resolve('public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/chat' && req.method === 'POST') {
      const body = await readJson(req);
      const out = await runChat({ conversationId: body.conversationId, message: body.message || '', file: body.file && body.file.base64 ? body.file : null });
      return send(res, out.status, out.body);
    }
    if (pathname === '/api/feedback' && req.method === 'POST') {
      const out = await runFeedback(await readJson(req));
      return send(res, out.status, out.body);
    }
    if (pathname === '/api/dashboard') {
      const out = await runDashboard();
      return send(res, out.status, out.body);
    }
    if (pathname === '/api/health') {
      const out = await runHealth();
      return send(res, out.status, out.body);
    }

    let file = pathname === '/' ? '/index.html' : pathname;
    if (!path.extname(file)) file = `${file}.html`;
    const full = path.join(PUBLIC, file);
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) {
      res.statusCode = 404;
      return res.end('Not found');
    }
    res.setHeader('Content-Type', TYPES[path.extname(full)] || 'application/octet-stream');
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Alumnx Guide on http://localhost:${PORT}`));
