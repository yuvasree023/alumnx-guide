// Two clients, picked at load time: the HTTP client in production, which has no
// native bindings to bundle, and the file client for local development.
function config() {
  // One JSON variable can carry the same values when the separate variables are
  // not available; it keeps a deployment to a single setting.
  try {
    if (process.env.ALUMNX_CONFIG) return JSON.parse(process.env.ALUMNX_CONFIG);
  } catch {
    /* fall through to the individual variables */
  }
  return {};
}
const cfg = config();
const remote = process.env.TURSO_DATABASE_URL || cfg.tursoUrl || '';
const authToken = process.env.TURSO_AUTH_TOKEN || cfg.tursoToken || undefined;
const url = remote || 'file:local.db';

const createClient = remote
  ? (await import('@libsql/client/web')).createClient
  : (await import('@libsql/client')).createClient;

const httpUrl = remote ? remote.replace(/^libsql:\/\//, 'https://') : url;

// On a serverless host the filesystem is read-only and every request is a new
// process, so a local file would silently lose every conversation. Say so in
// one place instead of failing halfway through a reply.
export const storageWarning = remote
  ? null
  : (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)
    ? 'No remote database configured: conversations will not survive a cold start. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.'
    : null;

export const db = createClient({ url: httpUrl, authToken });

let schemaReady = null;

async function createSchema() {
  await db.batch(
    [
      `CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        last_seen TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT,
        sentiment TEXT,
        sentiment_source TEXT,
        jobs_json TEXT,
        input_tokens INTEGER DEFAULT 0,
        output_tokens INTEGER DEFAULT 0,
        cost_usd REAL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        message_id INTEGER,
        value TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS token_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        message_id INTEGER,
        stage TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER DEFAULT 0,
        output_tokens INTEGER DEFAULT 0,
        cost_usd REAL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS profiles (
        conversation_id TEXT PRIMARY KEY,
        profile_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kb_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        idx INTEGER NOT NULL,
        heading TEXT,
        content TEXT NOT NULL,
        embedding TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id)`,
      `CREATE INDEX IF NOT EXISTS idx_ledger_conv ON token_ledger(conversation_id)`,
    ],
    'write'
  );
}

export function ready() {
  if (!schemaReady) {
    schemaReady = createSchema().catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

export const now = () => new Date().toISOString();

export async function ensureConversation(id) {
  await ready();
  const stamp = now();
  await db.execute({
    sql: `INSERT INTO conversations (id, created_at, last_seen) VALUES (?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen`,
    args: [id, stamp, stamp],
  });
}

export async function addMessage(m) {
  await ready();
  const res = await db.execute({
    sql: `INSERT INTO messages
      (conversation_id, role, content, category, sentiment, sentiment_source, jobs_json, input_tokens, output_tokens, cost_usd, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      m.conversationId, m.role, m.content, m.category || null, m.sentiment || null,
      m.sentimentSource || null, m.jobs ? JSON.stringify(m.jobs) : null,
      m.inputTokens || 0, m.outputTokens || 0, m.costUsd || 0, now(),
    ],
  });
  return Number(res.lastInsertRowid);
}

export async function addLedger(entries) {
  if (!entries.length) return;
  await ready();
  const stamp = now();
  await db.batch(
    entries.map((e) => ({
      sql: `INSERT INTO token_ledger (conversation_id, message_id, stage, model, input_tokens, output_tokens, cost_usd, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [e.conversationId, e.messageId || null, e.stage, e.model, e.inputTokens || 0, e.outputTokens || 0, e.costUsd || 0, stamp],
    })),
    'write'
  );
}

export async function history(conversationId, limit = 12) {
  await ready();
  const res = await db.execute({
    sql: `SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?`,
    args: [conversationId, limit],
  });
  return res.rows.map((r) => ({ role: r.role, content: r.content })).reverse();
}

export async function getProfile(conversationId) {
  await ready();
  const res = await db.execute({ sql: `SELECT profile_json FROM profiles WHERE conversation_id = ?`, args: [conversationId] });
  if (!res.rows.length) return null;
  try { return JSON.parse(res.rows[0].profile_json); } catch { return null; }
}

export async function setProfile(conversationId, profile) {
  await ready();
  await db.execute({
    sql: `INSERT INTO profiles (conversation_id, profile_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(conversation_id) DO UPDATE SET profile_json = excluded.profile_json, updated_at = excluded.updated_at`,
    args: [conversationId, JSON.stringify(profile), now()],
  });
}

export async function conversationTotal(conversationId) {
  await ready();
  const res = await db.execute({
    sql: `SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o, COALESCE(SUM(cost_usd),0) AS c
          FROM token_ledger WHERE conversation_id = ?`,
    args: [conversationId],
  });
  const r = res.rows[0];
  return { inputTokens: Number(r.i), outputTokens: Number(r.o), costUsd: Number(r.c) };
}

export async function addFeedback(conversationId, messageId, value) {
  await ready();
  await db.execute({
    sql: `INSERT INTO feedback (conversation_id, message_id, value, created_at) VALUES (?, ?, ?, ?)`,
    args: [conversationId, messageId || null, value, now()],
  });
  if (messageId) {
    await db.execute({
      sql: `UPDATE messages SET sentiment = ?, sentiment_source = 'human' WHERE id = ?`,
      args: [value, messageId],
    });
  }
}
