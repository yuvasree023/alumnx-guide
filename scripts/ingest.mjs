// Build the retrieval index from the Alumnx knowledge base.
// Usage: npm run ingest
import fs from 'node:fs';
import path from 'node:path';
import { db, ready } from '../lib/db.js';
import { chunkKnowledgeBase } from '../lib/retrieval.js';
import { embed } from '../lib/gemini.js';

const file = process.argv[2] || 'data/knowledge-base.txt';
const text = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
const chunks = chunkKnowledgeBase(text);
console.log(`chunks: ${chunks.length}`);

await ready();
await db.execute('DELETE FROM kb_chunks');

let i = 0;
for (const chunk of chunks) {
  const { values } = await embed(`${chunk.heading}\n${chunk.content}`);
  await db.execute({
    sql: 'INSERT INTO kb_chunks (idx, heading, content, embedding) VALUES (?, ?, ?, ?)',
    args: [i, chunk.heading, chunk.content, JSON.stringify(values)],
  });
  i += 1;
  process.stdout.write(`\rindexed ${i}/${chunks.length}`);
}
console.log('\ndone');
