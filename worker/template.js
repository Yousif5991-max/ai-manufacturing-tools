// Cloudflare Worker / Pages _worker.js entry (template). Built into one file by scripts/build-worker.mjs.
// Same behaviour as server.mjs: static pages, /api/{quality,drawing,health}, security headers, base64 binary samples.
/*__LIB__*/
const quality = (() => {
/*__QUALITY__*/
return handler; })();
const drawing = (() => {
/*__DRAWING__*/
return handler; })();
const cnc = (() => {
/*__CNC__*/
return handler; })();
const health = (req, res) => res.status(200).json({ ok: true, ai: Boolean(process.env.INTERFAZE_API_KEY), provider: "Interfaze", time: new Date().toISOString() });
const FILES = /*__FILES__*/;
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https://cdn.jsdelivr.net https://storage.googleapis.com; worker-src 'self' blob:; font-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", pdf: "application/pdf", dxf: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", png: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", json: "application/json" };
const API = { quality, drawing, cnc, health };
const MAX_BODY = 4_500_000;
function secure(h) {
  h.set("X-Content-Type-Options", "nosniff"); h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("X-Frame-Options", "SAMEORIGIN"); h.set("Content-Security-Policy", CSP);
  return h;
}
function b64bytes(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function handleApi(request, env, name) {
  const h = secure(new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" }));
  const fn = API[name];
  if (!fn) return new Response("not found", { status: 404, headers: secure(new Headers()) });
  process.env.INTERFAZE_API_KEY = env.INTERFAZE_API_KEY || "";
  for (const k of ["INTERFAZE_BASE_URL", "INTERFAZE_MODEL", "ALLOWED_ORIGINS", "RATE_LIMIT_PER_10MIN", "DAILY_AI_CAP"]) if (env[k]) process.env[k] = env[k];
  // shared (cross-instance) rate limit via the Workers Rate Limiting binding, keyed on the trusted CF-Connecting-IP
  if (env.RL && request.method === "POST") {
    const { success } = await env.RL.limit({ key: request.headers.get("cf-connecting-ip") || "unknown" });
    if (!success) return new Response(JSON.stringify({ error: "Too many requests, please wait a minute." }), { status: 429, headers: h });
  }
  const headers = {}; request.headers.forEach((v, k) => (headers[k] = v));
  headers["x-forwarded-for"] = request.headers.get("cf-connecting-ip") || headers["x-forwarded-for"] || "";
  headers.host = new URL(request.url).host;
  let body = {};
  if (request.method === "POST") {
    const len = Number(headers["content-length"] || 0);
    if (len > MAX_BODY) return new Response(JSON.stringify({ error: "Payload too large." }), { status: 413, headers: h });
    const raw = await request.text();
    if (raw.length > MAX_BODY) return new Response(JSON.stringify({ error: "Payload too large." }), { status: 413, headers: h });
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = { __badJson: true }; }
  }
  const req = { method: request.method, headers, body };
  let status = 200, out = "", done = false;
  const res = { status(c) { status = c; return res; }, json(o) { out = JSON.stringify(o); done = true; return res; }, end(s) { out = s || ""; done = true; return res; }, setHeader(k, v) { h.set(k, v); } };
  try { await fn(req, res); } catch (e) { console.error(e && e.message); status = 500; out = JSON.stringify({ error: "Server error, please retry." }); }
  return new Response(status === 204 ? null : out, { status, headers: h });
}
export default {
  async fetch(request, env) {
    try { return await route(request, env); } catch (e) { console.error(e && e.message); return new Response(e instanceof URIError ? "bad request" : "server error", { status: e instanceof URIError ? 400 : 500, headers: secure(new Headers()) }); }
  },
};
async function route(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url.pathname.slice(5));
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405, headers: secure(new Headers()) });
    let p = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
    p = p === "/" ? "index.html" : p.replace(/^\//, "");
    let f = FILES[p] || FILES[p + ".html"] || FILES[p + "/index.html"];
    if (!f) return new Response("not found", { status: 404, headers: secure(new Headers()) });
    const name = FILES[p] ? p : FILES[p + ".html"] ? p + ".html" : p + "/index.html";
    const h = secure(new Headers({ "Content-Type": TYPES[name.split(".").pop()] || "application/octet-stream", "Cache-Control": "no-cache" }));
    return new Response(request.method === "HEAD" ? null : f.b ? b64bytes(f.d) : f.d, { status: 200, headers: h });
}
