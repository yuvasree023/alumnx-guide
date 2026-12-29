import { NextResponse } from 'next/server';
import { db, ready } from '../../../lib/db.js';
import { money } from '../../../lib/pricing.js';

export const runtime = 'nodejs';

export async function GET() {
  try {
    await ready();

    const categories = await db.execute(
      `SELECT COALESCE(category,'Other') AS name, COUNT(*) AS n FROM messages
       WHERE role = 'user' GROUP BY 1 ORDER BY n DESC`
    );

    const sentiment = await db.execute(
      `SELECT COALESCE(sentiment,'neutral') AS name, COALESCE(sentiment_source,'ai') AS source, COUNT(*) AS n
       FROM messages WHERE role = 'assistant' GROUP BY 1, 2 ORDER BY n DESC`
    );

    const totals = await db.execute(
      `SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(cost_usd),0) AS c
       FROM token_ledger`
    );

    const stages = await db.execute(
      `SELECT stage, COUNT(*) AS calls, COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(cost_usd),0) AS c
       FROM token_ledger GROUP BY 1 ORDER BY c DESC`
    );

    const conversations = await db.execute(
      `SELECT c.id, COUNT(m.id) AS messages, COALESCE(SUM(m.cost_usd),0) AS cost,
              MAX(m.created_at) AS last_at
       FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
       GROUP BY c.id ORDER BY last_at DESC LIMIT 20`
    );

    const feedback = await db.execute(
      `SELECT value, COUNT(*) AS n FROM feedback GROUP BY 1`
    );

    const t = totals.rows[0];
    return NextResponse.json({
      totals: {
        inputTokens: Number(t.i),
        outputTokens: Number(t.o),
        costUsd: Number(t.c),
        costLabel: money(Number(t.c)),
        conversations: conversations.rows.length,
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
    });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
