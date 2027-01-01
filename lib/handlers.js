// The application logic behind the HTTP routes. Kept separate from the server so
// the same code runs in local development and in the deployed function.
import {
  ensureConversation, addMessage, addLedger, history, getProfile, setProfile,
  conversationTotal, addFeedback, db, ready, storageWarning,
} from './db.js';
import { generateText, generateJSON } from './gemini.js';
import { search, indexStatus } from './retrieval.js';
import { searchJobsByResume, searchJobsByKeyword, rankJobs } from './mcp.js';
import { extractProfile } from './resume.js';
import { costUsd, money, chatModel } from './pricing.js';

const SIMILARITY_FLOOR = Number(process.env.SIMILARITY_FLOOR || 0.55);

const ROUTER_SCHEMA = {
  type: 'OBJECT',
  properties: {
    intent: { type: 'STRING', enum: ['knowledge', 'jobs', 'smalltalk'] },
    category: {
      type: 'STRING',
      enum: ['Programs', 'Fees and plans', 'Cohorts', 'Success stories', 'About Alumnx', 'Jobs', 'Other'],
    },
  },
  required: ['intent', 'category'],
};

const ANSWER_SYSTEM = `You are the Alumnx AI Labs assistant inside a WhatsApp-style chat.

Rules you never break:
- Answer only from the knowledge base excerpts you are given. If they do not contain the answer, say plainly that it is not in the knowledge base and offer to pass the question on. Never invent fees, dates, names or numbers.
- Keep the WhatsApp register: short paragraphs, no headings, no bullet lists longer than three items.
- Do not write a "Source:" line; the app adds it.
- If the user asks something unrelated to Alumnx, answer in one line and steer back.`;

const SENTIMENT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    sentiment: { type: 'STRING', enum: ['happy', 'neutral', 'not_happy'] },
    reason: { type: 'STRING' },
  },
  required: ['sentiment'],
};

function ledgerEntry(conversationId, stage, model, usage, embedding = false) {
  return {
    conversationId, stage, model,
    inputTokens: usage.inputTokens || 0,
    outputTokens: usage.outputTokens || 0,
    costUsd: costUsd({ model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, embedding }),
  };
}

async function classify(text) {
  return generateJSON({
    system: `You route messages for the Alumnx AI Labs assistant. Pick the intent:
knowledge = a question about Alumnx, its programs, fees, cohorts, founders, success stories or AI careers;
jobs = the user wants job matches or job listings;
smalltalk = greetings, thanks, anything else.
Also pick the closest question category.`,
    prompt: `Message: "${text}"`,
    schema: ROUTER_SCHEMA,
    maxOutputTokens: 120,
  });
}

function words(text) {
  return new Set(String(text).toLowerCase().match(/[a-z0-9]{4,}/g) || []);
}

function bestSource(hits, answerText) {
  const answerWords = words(answerText);
  let best = hits[0];
  let bestScore = -1;
  for (const hit of hits) {
    let score = 0;
    for (const w of words(hit.content)) if (answerWords.has(w)) score += 1;
    if (score > bestScore) { bestScore = score; best = hit; }
  }
  return best.heading;
}

export async function runChat({ conversationId, message = '', file = null }) {
  if (!conversationId) return { status: 400, body: { error: 'conversationId is required' } };
  if (!message && !file) return { status: 400, body: { error: 'Send a message or a resume.' } };

  await ensureConversation(conversationId);

  const userText = message || (file ? `Uploaded my resume: ${file.filename}` : '');
  await addMessage({ conversationId, role: 'user', content: userText });

  const turns = (await history(conversationId, 10)).filter((t) => !(t.role === 'user' && t.content === userText));
  const ledger = [];
  let answer = '';
  let jobs = [];
  let category = 'Other';
  let profile = await getProfile(conversationId);

  if (file) {
    const parsed = await extractProfile({
      buffer: Buffer.from(file.base64, 'base64'),
      mimeType: file.mimeType,
      filename: file.filename,
    });
    profile = parsed.profile || {};
    await setProfile(conversationId, profile);
    ledger.push(ledgerEntry(conversationId, 'resume-extraction', parsed.model, parsed.usage));

    const resumeText = parsed.text
      || `Skills: ${(profile.skills || []).join(', ')}. Roles: ${(profile.roles || []).join('; ')}. Years: ${profile.years_experience}.`;

    const [byResume, ...bySkill] = await Promise.all([
      searchJobsByResume(resumeText, 10).catch(() => []),
      ...(profile.skills || []).slice(0, 2).map((s) => searchJobsByKeyword(s, 6).catch(() => [])),
    ]);
    jobs = rankJobs([...byResume, ...bySkill.flat()], profile, 6);

    const lines = jobs.map((j, i) => `${i + 1}. ${j.title} at ${j.company || 'the company'} — ${j.location || 'location not stated'} (${j.experience || 'experience not stated'})`).join('\n');
    const prompt = jobs.length
      ? `The resume is parsed: skills ${(profile.skills || []).slice(0, 5).join(', ')}, ${profile.years_experience} years. Jobs that survived my ranking:\n${lines}\n\nWrite a short WhatsApp message (max 90 words) telling them what you read from the resume and introducing the jobs below. Do not repeat the list, do not invent anything about the jobs.`
      : `The resume is parsed: skills ${(profile.skills || []).slice(0, 5).join(', ')}, ${profile.years_experience} years. No jobs came back from Alumnx Jobs. Write one short WhatsApp message saying you read the resume, that no matching jobs came back right now, and what to try next.`;

    const out = await generateText({ system: ANSWER_SYSTEM, turns, prompt, maxOutputTokens: 350 });
    ledger.push(ledgerEntry(conversationId, 'resume-answer', out.model, out.usage));
    answer = out.text;
    category = 'Jobs';
  } else {
    const routed = await classify(message);
    category = routed.data?.category || 'Other';
    const intent = routed.data?.intent || 'knowledge';
    ledger.push(ledgerEntry(conversationId, 'routing', routed.model, routed.usage));

    if (intent === 'jobs') {
      if (!profile) {
        answer = 'I can match jobs once I have your resume. Attach it here as a PDF or Word file and I will read it and pull the roles from Alumnx Jobs.';
      } else {
        const resumeText = `Skills: ${(profile.skills || []).join(', ')}. Roles: ${(profile.roles || []).join('; ')}. Years: ${profile.years_experience}.`;
        const found = await searchJobsByResume(resumeText, 10).catch(() => []);
        jobs = rankJobs(found, profile, 6);
        const out = await generateText({
          system: ANSWER_SYSTEM,
          turns,
          prompt: jobs.length
            ? `The user asked about jobs. Matches that survived my ranking:\n${jobs.map((j, i) => `${i + 1}. ${j.title} at ${j.company || 'the company'} — ${j.location} (${j.experience})`).join('\n')}\n\nReply in under 80 words, introduce the list below, mention the strongest skill overlap if there is one.`
            : 'The user asked about jobs. No jobs came back from Alumnx Jobs just now. Reply in under 60 words and suggest trying a different keyword.',
          maxOutputTokens: 320,
        });
        ledger.push(ledgerEntry(conversationId, 'jobs-answer', out.model, out.usage));
        answer = out.text;
      }
    } else {
      const found = await search(message, 4);
      if (found.queryEmbedding) {
        ledger.push(ledgerEntry(conversationId, 'query-embedding', found.queryEmbedding.model, {
          inputTokens: found.queryEmbedding.inputTokens, outputTokens: 0,
        }, true));
      }

      if (!found.hits.length || found.best < SIMILARITY_FLOOR) {
        answer = 'I could not find that in the Alumnx knowledge base, so I will not guess at it. If you ask the team in the WhatsApp group they can confirm, or I can help with the programs, fees, cohorts and jobs that are in the document.';
      } else {
        const context = found.hits.map((h, i) => `[${i + 1}] ${h.heading}\n${h.content}`).join('\n\n');
        const out = await generateText({
          system: ANSWER_SYSTEM,
          turns,
          prompt: `Knowledge base excerpts:\n\n${context}\n\nQuestion: ${message}\n\nAnswer from the excerpts only.`,
          maxOutputTokens: 500,
        });
        ledger.push(ledgerEntry(conversationId, 'knowledge-answer', out.model, out.usage));
        const body = out.text.replace(/\n*Source:.*$/im, '').trim();
        // Credit the excerpt the answer actually drew on: the retrieved chunk with the
        // most words in common with the reply, not simply the top-scoring one.
        answer = `${body}\n\nSource: ${bestSource(found.hits, body)}`;
      }
    }
  }

  let sentiment = 'neutral';
  try {
    const s = await generateJSON({
      system: 'You label the customer sentiment of the last exchange for an analytics dashboard. happy = satisfied, thanks, praise. not_happy = frustration, complaint, confusion. neutral = plain information seeking.',
      prompt: `User said: "${userText}"\nAssistant replied: "${answer.slice(0, 600)}"\n\nReturn the sentiment.`,
      schema: SENTIMENT_SCHEMA,
      maxOutputTokens: 80,
    });
    sentiment = s.data?.sentiment || 'neutral';
    ledger.push(ledgerEntry(conversationId, 'sentiment', s.model, s.usage));
  } catch {
    sentiment = 'neutral';
  }

  const totalsBefore = await conversationTotal(conversationId);
  const messageCost = ledger.reduce((sum, e) => sum + e.costUsd, 0);
  const messageIn = ledger.reduce((sum, e) => sum + e.inputTokens, 0);
  const messageOut = ledger.reduce((sum, e) => sum + e.outputTokens, 0);

  const assistantId = await addMessage({
    conversationId, role: 'assistant', content: answer, category,
    sentiment, sentimentSource: 'ai', jobs,
    inputTokens: messageIn, outputTokens: messageOut, costUsd: messageCost,
  });
  await addLedger(ledger.map((e) => ({ ...e, messageId: assistantId })));

  return {
    status: 200,
    body: {
      id: assistantId,
      answer,
      jobs,
      category,
      sentiment,
      sentimentSource: 'ai',
      usage: {
        inputTokens: messageIn,
        outputTokens: messageOut,
        costUsd: messageCost,
        costLabel: money(messageCost),
        conversationCostLabel: money(totalsBefore.costUsd + messageCost),
      },
      model: chatModel(),
    },
  };
}

export async function runFeedback({ conversationId, messageId, value }) {
  if (!conversationId || !value) return { status: 400, body: { error: 'conversationId and value are required' } };
  if (!['happy', 'neutral', 'not_happy'].includes(value)) {
    return { status: 400, body: { error: 'value must be happy, neutral or not_happy' } };
  }
  await addFeedback(conversationId, messageId ? Number(messageId) : null, value);
  return { status: 200, body: { ok: true } };
}

export async function runDashboard() {
  await ready();

  const categories = await db.execute(
    `SELECT COALESCE(category,'Other') AS name, COUNT(*) AS n FROM messages WHERE role = 'assistant' GROUP BY 1 ORDER BY n DESC`
  );
  const sentiment = await db.execute(
    `SELECT COALESCE(sentiment,'neutral') AS name, COALESCE(sentiment_source,'ai') AS source, COUNT(*) AS n
     FROM messages WHERE role = 'assistant' GROUP BY 1, 2 ORDER BY n DESC`
  );
  const totals = await db.execute(
    `SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(cost_usd),0) AS c FROM token_ledger`
  );
  const stages = await db.execute(
    `SELECT stage, COUNT(*) AS calls, COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(cost_usd),0) AS c
     FROM token_ledger GROUP BY 1 ORDER BY c DESC`
  );
  const conversations = await db.execute(
    `SELECT c.id, COUNT(m.id) AS messages, COALESCE(SUM(m.cost_usd),0) AS cost, MAX(m.created_at) AS last_at
     FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
     GROUP BY c.id ORDER BY last_at DESC LIMIT 20`
  );
  const feedback = await db.execute(`SELECT value, COUNT(*) AS n FROM feedback GROUP BY 1`);

  const t = totals.rows[0];
  return {
    status: 200,
    body: {
      totals: {
        inputTokens: Number(t.i), outputTokens: Number(t.o), costUsd: Number(t.c),
        costLabel: money(Number(t.c)), conversations: conversations.rows.length,
      },
      categories: categories.rows.map((r) => ({ name: r.name, n: Number(r.n) })),
      sentiment: sentiment.rows.map((r) => ({ name: r.name, source: r.source, n: Number(r.n) })),
      stages: stages.rows.map((r) => ({
        stage: r.stage, calls: Number(r.calls), inputTokens: Number(r.i), outputTokens: Number(r.o),
        costUsd: Number(r.c), costLabel: money(Number(r.c)),
      })),
      conversations: conversations.rows.map((r) => ({
        id: r.id, messages: Number(r.messages), costLabel: money(Number(r.cost)), lastAt: r.last_at,
      })),
      feedback: feedback.rows.map((r) => ({ value: r.value, n: Number(r.n) })),
    },
  };
}

export async function runHealth() {
  const checks = {
    model: chatModel(),
    geminiKey: Boolean(process.env.GEMINI_API_KEY),
    mcpLink: Boolean(process.env.ALUMNX_MCP_URL),
    database: (process.env.TURSO_DATABASE_URL || (process.env.ALUMNX_CONFIG && process.env.ALUMNX_CONFIG.includes('tursoUrl'))) ? 'remote' : 'local file',
    ...(storageWarning ? { warning: storageWarning } : {}),
  };
  try {
    checks.indexedChunks = await indexStatus();
    return { status: 200, body: { ok: checks.indexedChunks > 0 && checks.geminiKey, ...checks } };
  } catch (err) {
    return { status: 500, body: { ok: false, error: err.message, ...checks } };
  }
}
