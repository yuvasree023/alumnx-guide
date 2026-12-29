// End-to-end check of the parts that talk to the outside world.
import { ready, db } from '../lib/db.js';
import { search, indexStatus } from '../lib/retrieval.js';
import { generateText, generateJSON } from '../lib/gemini.js';
import { searchJobsByResume, rankJobs } from '../lib/mcp.js';
import { costUsd, money } from '../lib/pricing.js';

await ready();
console.log('indexed chunks:', await indexStatus());

const q = 'How much does the AI FDE Accelerator cost?';
const found = await search(q, 3);
console.log('\nQ:', q);
console.log('best similarity:', found.best.toFixed(3));
for (const h of found.hits) console.log(`  ${h.score.toFixed(3)}  ${h.heading}`);

const off = await search('What is the capital of France?', 1);
console.log('off-topic best similarity:', off.best.toFixed(3), '(floor 0.55)');

const ctx = found.hits.map((h, i) => `[${i + 1}] ${h.heading}\n${h.content}`).join('\n\n');
const ans = await generateText({
  system: 'Answer only from the excerpts. End with "Source: <section name>". If not in the excerpts, say so.',
  prompt: `Excerpts:\n\n${ctx}\n\nQuestion: ${q}`,
  maxOutputTokens: 300,
});
console.log('\nANSWER:\n' + ans.text);
console.log('usage:', ans.usage, 'cost:', money(costUsd({ model: ans.model, ...ans.usage })));

const profile = { skills: ['Python', 'PyTorch', 'RAG', 'FastAPI', 'SQL', 'LLM evaluation'], years_experience: 0 };
const jobs = await searchJobsByResume(`Skills: ${profile.skills.join(', ')}. Fresher, final year B.Tech AI and Data Science.`, 8);
console.log('\nMCP jobs returned:', jobs.length);
const ranked = rankJobs(jobs, profile, 3);
for (const j of ranked) console.log(`  [${j.score}] ${j.title} — ${j.location} (${j.experience}) ${j.apply}`);

const senti = await generateJSON({
  system: 'Label sentiment as happy, neutral or not_happy.',
  prompt: 'User: thanks, that was exactly what I needed. Assistant: glad it helped.',
  schema: { type: 'OBJECT', properties: { sentiment: { type: 'STRING', enum: ['happy', 'neutral', 'not_happy'] } }, required: ['sentiment'] },
  maxOutputTokens: 40,
});
console.log('\nsentiment:', senti.data);
