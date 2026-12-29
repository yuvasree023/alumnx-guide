// Published Gemini Developer API paid-tier prices, USD per 1M tokens.
// Free-tier usage is $0; we still estimate at paid rates so the cost story
// holds if the app runs on Alumnx's credits.
const CHAT_PRICES = {
  'gemini-3.5-flash-lite': { in: 0.30, out: 2.50 },
  'gemini-3.1-flash-lite': { in: 0.30, out: 2.50 },
  'gemini-3.5-flash': { in: 0.60, out: 3.00 },
  'gemini-flash-lite-latest': { in: 0.30, out: 2.50 },
};
const FALLBACK = { in: 0.30, out: 2.50 };
const EMBED_PRICE_PER_M = 0.15; // gemini-embedding-001

export function chatModel() {
  return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
}
export function embedModel() {
  return process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001';
}
export function usdInr() {
  return Number(process.env.USD_INR || 88);
}
export function costUsd({ model, inputTokens = 0, outputTokens = 0, embedding = false }) {
  if (embedding) return (inputTokens / 1e6) * EMBED_PRICE_PER_M;
  const p = CHAT_PRICES[model] || FALLBACK;
  return (inputTokens / 1e6) * p.in + (outputTokens / 1e6) * p.out;
}
export function inr(usd) {
  return usd * usdInr();
}
export function money(usd) {
  const rupees = inr(usd);
  if (usd === 0) return '₹0.00';
  if (rupees < 0.01) return '<₹0.01';
  return `₹${rupees.toFixed(2)}`;
}
