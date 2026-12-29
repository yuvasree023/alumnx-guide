import { NextResponse } from 'next/server';
import { indexStatus } from '../../../lib/retrieval.js';
import { chatModel } from '../../../lib/pricing.js';

export const runtime = 'nodejs';

export async function GET() {
  const checks = {
    model: chatModel(),
    geminiKey: Boolean(process.env.GEMINI_API_KEY),
    mcpLink: Boolean(process.env.ALUMNX_MCP_URL),
    database: process.env.TURSO_DATABASE_URL ? 'remote' : 'local file',
  };
  try {
    checks.indexedChunks = await indexStatus();
    return NextResponse.json({ ok: checks.indexedChunks > 0 && checks.geminiKey, ...checks });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message, ...checks }, { status: 500 });
  }
}
