// Shared helpers for the serverless API routes.
// The Interfaze API key is read from process.env on the server only and is never sent to the browser.

const API_URL = process.env.INTERFAZE_BASE_URL || "https://api.interfaze.ai/v1";
const MODEL = process.env.INTERFAZE_MODEL || "interfaze-1";
const EXTRA_ORIGINS = (process.env.ALLOWED_ORIGINS || "https://youss.is-a.dev").split(",").map(s => s.trim()).filter(Boolean);

// Best-effort, per-instance rate limit (serverless instances are short-lived; this only blunts bursts).
const hits = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_HITS = Number(process.env.RATE_LIMIT_PER_10MIN || 30);

export function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  return (Array.isArray(xf) ? xf[0] : (xf || "")).split(",")[0].trim() || "unknown";
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients (curl, tests) are still rate limited
  try {
    const u = new URL(origin);
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    if (u.host === host) return true;
    if (EXTRA_ORIGINS.includes(u.origin)) return true;
    if (u.hostname.endsWith(".vercel.app") && u.hostname.startsWith("yousif-ai-tools")) return true;
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
  } catch { /* fallthrough */ }
  return false;
}

export function guard(req, res, { maxBytes = 4_200_000 } = {}) {
  if (req.method === "OPTIONS") { res.status(204).end(); return false; }
  if (req.method !== "POST") { res.status(405).json({ error: "Use POST" }); return false; }
  if (!originAllowed(req)) { res.status(403).json({ error: "Origin not allowed" }); return false; }
  const len = Number(req.headers["content-length"] || 0);
  if (len > maxBytes) { res.status(413).json({ error: "Payload too large. Compress the image or upload a smaller file." }); return false; }
  const ip = clientIp(req);
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  if (arr.length >= MAX_HITS) { res.status(429).json({ error: "Too many requests, please wait a few minutes." }); return false; }
  arr.push(now); hits.set(ip, arr);
  if (!process.env.INTERFAZE_API_KEY) { res.status(500).json({ error: "Server is missing INTERFAZE_API_KEY" }); return false; }
  return true;
}

export function parseJsonLoose(text) {
  if (text == null) throw new Error("Empty AI response");
  if (typeof text === "object") return text;
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try { return JSON.parse(t); } catch { /* cut to outer braces */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("AI did not return valid JSON");
}

export async function callInterfaze({ system, content, maxTokens = 8000, temperature = 0.2, timeoutMs = 110_000 }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const r = await fetch(API_URL + "/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.INTERFAZE_API_KEY },
      body: JSON.stringify({
        model: MODEL, temperature, max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages: [ { role: "system", content: system }, { role: "user", content } ],
      }),
    });
    const raw = await r.text();
    if (!r.ok) {
      let msg = raw.slice(0, 300);
      try { msg = JSON.parse(raw).error?.message || msg; } catch {}
      const err = new Error("AI provider error " + r.status + ": " + msg);
      err.status = r.status === 429 ? 429 : 502;
      throw err;
    }
    const j = JSON.parse(raw);
    const data = parseJsonLoose(j.choices?.[0]?.message?.content);
    return { data, meta: { provider: "Interfaze", model: j.model || MODEL, requestId: j.id, usage: j.usage, ms: Date.now() - t0 } };
  } catch (e) {
    if (e.name === "AbortError") { const err = new Error("AI request timed out, please retry."); err.status = 504; throw err; }
    throw e;
  } finally { clearTimeout(timer); }
}

export function sendError(res, e) {
  res.status(e.status || 500).json({ error: e.message || "Server error" });
}

export const clip = (s, n) => (typeof s === "string" ? s.slice(0, n) : "");

export function dataUrlOk(u, kinds) {
  if (typeof u !== "string") return false;
  const m = u.match(/^data:([a-z0-9.+\/-]+);base64,/i);
  return !!m && kinds.some(k => m[1].toLowerCase().startsWith(k));
}
