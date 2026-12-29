import { NextResponse } from 'next/server';
import {
  ensureConversation, addMessage, addLedger, history, getProfile, setProfile, conversationTotal,
} from '../../../lib/db.js';
import { generateText, generateJSON } from '../../../lib/gemini.js';
import { search, indexStatus } from '../../../lib/retrieval.js';
import { searchJobsByResume, searchJobsByKeyword, rankJobs } from '../../../lib/mcp.js';
import { extractProfile } from '../../../lib/resume.js';
import { costUsd, money, chatModel } from '../../../lib/pricing.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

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
- When you use an excerpt, end with the source line in this exact shape: "Source: <section name>".
- If the user asks something unrelated to Alumnx, answer in one line and steer back.`;

const SENTIMENT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    sentiment: { type: 'STRING', enum: ['happy', 'neutral', 'not_happy'] },
    reason: { type: 'STRING' },
  },
  required: ['sentiment'],
};

function ledgerEntry(conversationId, messageId, stage, model, usage, embedding = false) {
  const cost = costUsd({ model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, embedding });
  return { conversationId, messageId, stage, model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: cost };
}

async function classify(text, turns) {
  const out = await generateJSON({
    system: `You route messages for the Alumnx AI Labs assistant. Pick the intent:
knowledge = a question about Alumnx, its programs, fees, cohorts, founders, success stories or AI careers;
jobs = the user wants job matches or job listings;
smalltalk = greetings, thanks, anything else.
Also pick the closest question category.`,
    prompt: `Message: "${text}"`,
    schema: ROUTER_SCHEMA,
    maxOutputTokens: 120,
  });
  return out;
}

export async function POST(req) {
  try {
    const contentType = req.headers.get('content-type') || '';
    let conversationId = '';
    let message = '';
    let file = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      conversationId = String(form.get('conversationId') || '').trim();
      message = String(form.get('message') || '').trim();
      const uploaded = form.get('file');
      if (uploaded && typeof uploaded === 'object' && uploaded.size > 0) {
        file = {
          buffer: Buffer.from(await uploaded.arrayBuffer()),
          mimeType: uploaded.type,
          filename: uploaded.name,
        };
      }
    } else {
      const body = await req.json();
      conversationId = String(body.conversationId || '').trim();
      message = String(body.message || '').trim();
    }

    if (!conversationId) return NextResponse.json({ error: 'conversationId is required' }, { status: 400 });
    if (!message && !file) return NextResponse.json({ error: 'Send a message or a resume.' }, { status: 400 });

    await ensureConversation(conversationId);

    const userText = message || (file ? `Uploaded my resume: ${file.filename}` : '');
    await addMessage({ conversationId, role: 'user', content: userText });

    const turns = (await history(conversationId, 10)).filter((t) => t.content !== userText || t.role !== 'user');
    const ledger = [];
    let answer = '';
    let jobs = [];
    let category = 'Other';
    let profile = await getProfile(conversationId);

    // 1. Resume upload: rules decide this, no model routing needed.
    if (file) {
      const parsed = await extractProfile(file);
      profile = parsed.profile || {};
      await setProfile(conversationId, profile);
      ledger.push(ledgerEntry(conversationId, null, 'resume-extraction', parsed.model, parsed.usage));

      const resumeText = parsed.text
        || `Skills: ${(profile.skills || []).join(', ')}. Roles: ${(profile.roles || []).join('; ')}. Years: ${profile.years_experience}.`;

      const [byResume, ...bySkill] = await Promise.all([
        searchJobsByResume(resumeText, 10).catch(() => []),
        ...(profile.skills || []).slice(0, 2).map((s) => searchJobsByKeyword(s, 6).catch(() => [])),
      ]);
      const ranked = rankJobs([...byResume, ...bySkill.flat()], profile, 6);
      jobs = ranked;

      const lines = ranked.length
        ? ranked.map((j, i) => `${i + 1}. ${j.title} — ${j.mode || 'mode not stated'}, ${j.location || 'location not stated'} (${j.experience || 'experience not stated'})`)
            .join('\n')
        : '';

      const summaryPrompt = ranked.length
        ? `The candidate's resume is parsed. Here are the jobs that survived my ranking:\n${lines}\n\nWrite a short WhatsApp message (max 90 words) that tells them what you read from their resume (top 3 skills, years) and introduces the ${ranked.length} jobs below. Do not repeat the job list, do not invent anything about the jobs.`
        : `The resume is parsed (skills: ${(profile.skills || []).slice(0, 5).join(', ')}; ${profile.years_experience} years). No jobs came back from Alumnx Jobs. Write one short WhatsApp message saying you read the resume and that no matching jobs came back right now, and suggest what to try next.`;

      const out = await generateText({ system: ANSWER_SYSTEM, turns, prompt: summaryPrompt, maxOutputTokens: 350 });
      ledger.push(ledgerEntry(conversationId, null, 'resume-answer', out.model, out.usage));
      answer = out.text;
      category = 'Jobs';
    } else {
      // 2. Text message: classify, then answer.
      const routed = await classify(message, turns);
      category = routed.data?.category || 'Other';
      const intent = routed.data?.intent || 'knowledge';
      ledger.push(ledgerEntry(conversationId, null, 'routing', routed.model, routed.usage));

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
              ? `The user asked about jobs. Here are the matches that survived my ranking:\n${jobs.map((j, i) => `${i + 1}. ${j.title} — ${j.mode}, ${j.location} (${j.experience})`).join('\n')}\n\nReply in under 80 words, introduce the list below, mention the strongest skill overlap if there is one.`
              : 'The user asked about jobs. No jobs came back from Alumnx Jobs just now. Reply in under 60 words and suggest trying a different keyword.',
            maxOutputTokens: 320,
          });
          ledger.push(ledgerEntry(conversationId, null, 'jobs-answer', out.model, out.usage));
          answer = out.text;
        }
      } else {
        // Knowledge path: retrieve, gate on similarity, answer only from evidence.
        const found = await search(message, 4);
        if (found.queryEmbedding) {
          ledger.push(ledgerEntry(conversationId, null, 'query-embedding', found.queryEmbedding.model, {
            inputTokens: found.queryEmbedding.inputTokens, outputTokens: 0,
          }, true));
        }

        if (!found.hits.length || found.best < SIMILARITY_FLOOR) {
          answer = "I could not find that in the Alumnx knowledge base, so I will not guess at it. If you ask the team in the WhatsApp group they can confirm, or I can help with the programs, fees, cohorts and jobs that are in the document.";
        } else {
          const context = found.hits
            .map((h, i) => `[${i + 1}] ${h.heading}\n${h.content}`)
            .join('\n\n');
          const out = await generateText({
            system: ANSWER_SYSTEM,
            turns,
            prompt: `Knowledge base excerpts:\n\n${context}\n\nQuestion: ${message}\n\nAnswer from the excerpts only.`,
            maxOutputTokens: 500,
          });
          ledger.push(ledgerEntry(conversationId, null, 'knowledge-answer', out.model, out.usage));
          // The citation is set from the retrieval result, not from what the model writes,
          // so the source line always names a section that was actually retrieved.
          const top = found.hits[0];
          const body = out.text.replace(/\n*Source:.*$/im, '').trim();
          answer = `${body}\n\nSource: ${top.heading}`;
        }
      }
    }

    // 3. Sentiment: inferred unless the user already pressed a button.
    let sentiment = null;
    let sentimentSource = 'ai';
    try {
      const s = await generateJSON({
        system: 'You label the customer sentiment of the last exchange for an analytics dashboard. happy = satisfied, thanks, praise. not_happy = frustration, complaint, confusion. neutral = plain information seeking.',
        prompt: `User said: "${userText}"\nAssistant replied: "${answer.slice(0, 600)}"\n\nReturn the sentiment.`,
        schema: SENTIMENT_SCHEMA,
        maxOutputTokens: 80,
      });
      sentiment = s.data?.sentiment || 'neutral';
      ledger.push(ledgerEntry(conversationId, null, 'sentiment', s.model, s.usage));
    } catch {
      sentiment = 'neutral';
    }

    const totalsBefore = await conversationTotal(conversationId);
    const messageCost = ledger.reduce((sum, e) => sum + e.costUsd, 0);
    const messageIn = ledger.reduce((sum, e) => sum + e.inputTokens, 0);
    const messageOut = ledger.reduce((sum, e) => sum + e.outputTokens, 0);

    const assistantId = await addMessage({
      conversationId, role: 'assistant', content: answer, category,
      sentiment, sentimentSource, jobs,
      inputTokens: messageIn, outputTokens: messageOut, costUsd: messageCost,
    });
    await addLedger(ledger.map((e) => ({ ...e, messageId: assistantId })));

    return NextResponse.json({
      id: assistantId,
      answer,
      jobs,
      category,
      sentiment,
      sentimentSource,
      usage: {
        inputTokens: messageIn,
        outputTokens: messageOut,
        costUsd: messageCost,
        costLabel: money(messageCost),
        conversationTokens: totalsBefore.inputTokens + totalsBefore.outputTokens + messageIn + messageOut,
        conversationCostLabel: money(totalsBefore.costUsd + messageCost),
      },
      model: chatModel(),
    });
  } catch (err) {
    console.error('chat error', err);
    return NextResponse.json({ error: err.message || 'Something went wrong.' }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, indexedChunks: await indexStatus() });
}
