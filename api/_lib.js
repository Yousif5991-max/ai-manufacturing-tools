// Shared helpers for the serverless API routes.
// The Interfaze API key is read from process.env on the server only and is never sent to the browser.

const API_URL = process.env.INTERFAZE_BASE_URL || "https://api.interfaze.ai/v1";
const MODEL = process.env.INTERFAZE_MODEL || "interfaze-1";
const EXTRA_ORIGINS = (process.env.ALLOWED_ORIGINS || "https://youss.is-a.dev").split(",").map(s => s.trim()).filter(Boolean);

// Best-effort, per-instance rate limit (serverless instances are short-lived; this only blunts bursts).
const hits = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_HITS = Number(process.env.RATE_LIMIT_PER_10MIN || 20);
const DAILY_CAP = Number(process.env.DAILY_AI_CAP || 400);
const daily = { day: "", n: 0 };

// Client IP from the platform's trusted header: Vercel / Cloudflare overwrite theirs; for generic proxies use the LAST hop (appended by our own proxy), never the first (client-supplied).
export function clientIp(req) {
  const h = req.headers, one = v => (Array.isArray(v) ? v[0] : v || "").toString().trim();
  const direct = one(h["cf-connecting-ip"]) || one(h["x-vercel-forwarded-for"]).split(",")[0].trim() || one(h["x-real-ip"]);
  if (direct) return direct;
  const parts = one(h["x-forwarded-for"]).split(",").map(s => s.trim()).filter(Boolean);
  return parts[parts.length - 1] || "unknown";
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return false; // browsers always send Origin on POST; block bare scripts (spoofable, but raises the bar)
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
  if (req.body && req.body.__badJson) { res.status(400).json({ error: "The request body is not valid JSON." }); return false; }
  const len = Number(req.headers["content-length"] || 0);
  if (len > maxBytes) { res.status(413).json({ error: "Payload too large. Compress the image or upload a smaller file." }); return false; }
  const ip = clientIp(req);
  const now = Date.now();
  // prune old IPs so the map cannot grow without bound
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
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
  // per-instance daily circuit breaker, counted only for requests that actually reach the provider (set a provider spend cap for real limits)
  const day = new Date().toISOString().slice(0, 10);
  if (daily.day !== day) { daily.day = day; daily.n = 0; }
  if (++daily.n > DAILY_CAP) { const err = new Error("Daily AI quota reached, please try again tomorrow."); err.status = 503; err.safe = true; throw err; }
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
      // never forward provider text to the client (may contain key fragments / account details)
      console.error("AI provider error", r.status, raw.slice(0, 200).replace(/sk-[A-Za-z0-9_-]+/g, "sk-***"));
      const msg = r.status === 401 || r.status === 403 ? "AI service is misconfigured. Please try later." : r.status === 429 ? "AI service is busy, please retry in a minute." : "AI provider error, please retry.";
      const err = new Error(msg);
      err.status = r.status === 429 ? 429 : 502; err.safe = true;
      throw err;
    }
    const j = JSON.parse(raw);
    let data;
    try { data = parseJsonLoose(j.choices?.[0]?.message?.content); }
    catch { const err = new Error("The AI returned an unreadable answer, please retry."); err.status = 502; err.safe = true; throw err; }
    if (!data || typeof data !== "object" || Array.isArray(data)) { const err = new Error("The AI returned an unexpected answer, please retry."); err.status = 502; err.safe = true; throw err; }
    return { data, meta: { provider: "Interfaze", model: j.model || MODEL, requestId: j.id, usage: j.usage, ms: Date.now() - t0 } };
  } catch (e) {
    if (e.name === "AbortError") { const err = new Error("AI request timed out, please retry."); err.status = 504; err.safe = true; throw err; }
    throw e;
  } finally { clearTimeout(timer); }
}

export function sendError(res, e) {
  if (!e.safe) console.error(e);
  res.status(e.status || 500).json({ error: e.safe ? e.message : "Server error, please retry." });
}

export const clip = (s, n) => (typeof s === "string" ? s.slice(0, n) : "");

// Strict upload check: MIME allow-list + magic bytes + decoded size. Returns the normalised MIME type or null.
const ascii = (b, a, z) => String.fromCharCode(...b.slice(a, z));
const MAGIC = {
  "image/png": b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/jpeg": b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": b => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP",
  "application/pdf": b => ascii(b, 0, 5) === "%PDF-",
};
// Decode a slice of the base64 payload (4-char aligned) without touching the whole file (keeps CPU low on Workers).
const b64slice = (s, from, len) => { const a = from - (from % 4); return atob(s.slice(a, a + len - (len % 4))); };
// Returns { ok:true, mime, data } or { ok:false, status, error } with a specific, user-readable reason.
export function inspectUpload(u, allowed, maxBytes = 3_400_000) {
  const bad = (error, status = 415) => ({ ok: false, status, error });
  if (typeof u !== "string" || !u) return bad("No file received.", 400);
  if (u.length > maxBytes * 1.4) return bad("File is too large (max 3.4 MB).", 413);
  const m = u.match(/^data:([a-z0-9.+\/-]+);base64,/i);
  if (!m) return bad("The upload is not a valid file data-URL.");
  const mime = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  if (!allowed.includes(mime)) return bad("Unsupported file type. Upload a PDF or a PNG/JPG/WebP image.");
  const b64 = u.slice(m[0].length);
  if (b64.length % 4 !== 0 || !/^[A-Za-z0-9+\/]+={0,2}$/.test(b64.slice(0, 4096)) || !/^[A-Za-z0-9+\/]*={0,2}$/.test(b64.slice(-4096))) return bad("The file content is not valid base64 data.");
  const decoded = Math.floor(b64.length * 3 / 4);
  if (decoded > maxBytes) return bad("File is too large (max 3.4 MB).", 413);
  let head;
  try { head = Uint8Array.from(atob(b64.slice(0, 32)), c => c.charCodeAt(0)); } catch { return bad("The file content is not valid base64 data."); }
  if (!MAGIC[mime](head)) return bad(mime === "application/pdf" ? "This file is not a PDF (wrong file signature)." : "This file is not a valid " + mime.slice(6).toUpperCase() + " image (wrong file signature).");
  if (decoded < (mime === "application/pdf" ? 400 : 100)) return bad("The file is too small to be a real " + (mime === "application/pdf" ? "PDF drawing." : "image."));
  try {
    if (mime === "application/pdf") {
      // a real PDF has object syntax near the start and an xref trailer + EOF marker at the end
      const headTxt = b64slice(b64, 0, 6144), tailTxt = b64slice(b64, Math.max(0, b64.length - 8192), 8192);
      if (!/\d+\s+\d+\s+obj/.test(headTxt) && !/\d+\s+\d+\s+obj/.test(tailTxt)) return bad("This PDF has no readable page objects. It looks truncated or fake; re-export the drawing as PDF.");
      if (!tailTxt.includes("%%EOF")) return bad("This PDF is incomplete (no end-of-file marker). Re-export or re-download it.");
      if (!tailTxt.includes("startxref")) return bad("This PDF is damaged (no cross-reference table). Re-export the drawing as PDF.");
    } else if (mime === "image/png") {
      if (b64slice(b64, 0, 32).slice(12, 16) !== "IHDR") return bad("This PNG is damaged (no image header).");
    }
  } catch { return bad("The file content could not be decoded."); }
  return { ok: true, mime, data: "data:" + mime + ";base64," + b64 };
}
export function checkUpload(u, allowed, maxBytes = 3_400_000) {
  const r = inspectUpload(u, allowed, maxBytes);
  return r.ok ? { mime: r.mime, data: r.data } : null;
}
export const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
export const str = (v, n = 300) => (v == null ? null : String(v).slice(0, n));
export const list = (v, n = 50) => (Array.isArray(v) ? v.slice(0, n) : []);
