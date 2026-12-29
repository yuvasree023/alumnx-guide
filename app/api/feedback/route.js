import { NextResponse } from 'next/server';
import { addFeedback } from '../../../lib/db.js';

export const runtime = 'nodejs';

export async function POST(req) {
  try {
    const { conversationId, messageId, value } = await req.json();
    if (!conversationId || !value) return NextResponse.json({ error: 'conversationId and value are required' }, { status: 400 });
    const allowed = ['happy', 'neutral', 'not_happy'];
    if (!allowed.includes(value)) return NextResponse.json({ error: 'value must be happy, neutral or not_happy' }, { status: 400 });
    await addFeedback(conversationId, messageId ? Number(messageId) : null, value);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
