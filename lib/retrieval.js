import { db, ready } from './db.js';
import { embed } from './gemini.js';

export function chunkKnowledgeBase(text, maxChars = 1400) {
  const lines = text.replace(/\r/g, '').split('\n');
  const chunks = [];
  let heading = 'Overview';
  let buf = [];
  let size = 0;

  const flush = () => {
    const body = buf.join('\n').trim();
    if (body.length > 40) chunks.push({ heading, content: body });
    buf = [];
    size = 0;
  };

  for (const line of lines) {
    const isHeading = /^[0-9]+(\.[0-9]+)?\s{1,3}[A-Z]/.test(line.trim()) && line.trim().length < 90;
    if (isHeading) { flush(); heading = line.trim(); }
    buf.push(line);
    size += line.length;
    if (size >= maxChars) flush();
  }
  flush();
  return chunks;
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function indexStatus() {
  await ready();
  const res = await db.execute('SELECT COUNT(*) AS n FROM kb_chunks');
  return Number(res.rows[0].n);
}

export async function search(query, topK = 4) {
  await ready();
  const res = await db.execute('SELECT idx, heading, content, embedding FROM kb_chunks');
  if (!res.rows.length) return { hits: [], best: 0, queryEmbedding: null };
  const q = await embed(query);
  const scored = res.rows.map((r) => {
    let vec = [];
    try { vec = JSON.parse(r.embedding); } catch { vec = []; }
    return { idx: Number(r.idx), heading: r.heading, content: r.content, score: cosine(q.values, vec) };
  });
  scored.sort((a, b) => b.score - a.score);
  return { hits: scored.slice(0, topK), best: scored[0]?.score || 0, queryEmbedding: q };
}
