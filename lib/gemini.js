import { chatModel, embedModel } from './pricing.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

function key() {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error('GEMINI_API_KEY is not set');
  return k;
}

function usageOf(json) {
  const u = json.usageMetadata || {};
  return { inputTokens: u.promptTokenCount || 0, outputTokens: u.candidatesTokenCount || 0 };
}

async function post(path, body) {
  const res = await fetch(`${BASE}/${path}?key=${key()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const msg = json?.error?.message || text.slice(0, 300);
    const err = new Error(`Gemini ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

function partsText(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('').trim();
}

// Plain answer with optional prior turns.
export async function generateText({ system, turns = [], prompt, temperature = 0.2, maxOutputTokens = 900 }) {
  const model = chatModel();
  const contents = turns.map((t) => ({
    role: t.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: t.content }],
  }));
  contents.push({ role: 'user', parts: [{ text: prompt }] });
  const json = await post(`models/${model}:generateContent`, {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents,
    generationConfig: { temperature, maxOutputTokens },
  });
  return { text: partsText(json), usage: usageOf(json), model };
}

// Structured answer: the model must return JSON matching the schema.
export async function generateJSON({ system, prompt, schema, temperature = 0, maxOutputTokens = 700, extraParts = [] }) {
  const model = chatModel();
  const parts = [{ text: prompt }, ...extraParts];
  const json = await post(`models/${model}:generateContent`, {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens,
      responseMimeType: 'application/json',
      responseSchema: schema,
    },
  });
  const raw = partsText(json);
  let data = null;
  try { data = JSON.parse(raw); } catch { data = null; }
  return { data, raw, usage: usageOf(json), model };
}

export async function embed(text) {
  const model = embedModel();
  const json = await post(`models/${model}:embedContent`, {
    content: { parts: [{ text }] },
  });
  const values = json?.embedding?.values || [];
  return { values, model, inputTokens: Math.max(1, Math.round(text.length / 4)) };
}

export async function countTokens(text) {
  return Math.max(1, Math.round(text.length / 4));
}
