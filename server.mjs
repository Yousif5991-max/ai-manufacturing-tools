// Production server (Railway / any Node host): static files + /api/* handlers, no dependencies.
// Binds to process.env.PORT. Mirrors the headers configured in vercel.json.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname));
const PUBLIC = new Set(["index.html", "sketch.html", "sketch", "assets", "quality-agent", "drawing-to-production", "samples"]);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".pdf": "application/pdf", ".dxf": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";
const MAX_BODY = 4_500_000;
const apis = {};
async function api(name) { return (apis[name] ||= (await import(path.join(root, "api", name + ".js"))).default); }
function hdrs(res) {
  res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN"); res.setHeader("Content-Security-Policy", CSP);
}
process.on("unhandledRejection", e => console.error("unhandledRejection", e && e.message));
process.on("uncaughtException", e => console.error("uncaughtException", e && e.message));
http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e && e.message); if (!res.headersSent) { res.statusCode = e instanceof URIError ? 400 : 500; res.end(e instanceof URIError ? "bad request" : "server error"); } else res.end(); }); }).listen(process.env.PORT || 3000, "0.0.0.0", () => console.log("listening on " + (process.env.PORT || 3000)));
async function handle(req, res) {
  hdrs(res);
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    const name = url.pathname.slice(5);
    if (!["quality", "drawing", "health"].includes(name)) { res.statusCode = 404; return res.end("not found"); }
    res.setHeader("Cache-Control", "no-store");
    res.status = c => { res.statusCode = c; return res; };
    res.json = o => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); return res; };
    const len = Number(req.headers["content-length"] || 0);
    if (len > MAX_BODY) return res.status(413).json({ error: "Payload too large." });
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_BODY) return res.status(413).json({ error: "Payload too large." }); chunks.push(c); }
    try { req.body = size ? JSON.parse(Buffer.concat(chunks).toString()) : {}; } catch { req.body = { __badJson: true }; }
    try { return await (await api(name))(req, res); } catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ error: "Server error, please retry." }); return; }
  }
  let rel = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
  let p = path.join(root, rel === "/" ? "index.html" : rel);
  const top = path.relative(root, p).split(path.sep)[0];
  if (!p.startsWith(root) || !PUBLIC.has(top)) { res.statusCode = 404; return res.end("not found"); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
  else if (!path.extname(p) && fs.existsSync(p + ".html")) p += ".html";
  // binary samples are stored in git as base64 text (.b64) because the push tool only handles text
  if (!fs.existsSync(p) && fs.existsSync(p + ".b64")) { res.setHeader("Content-Type", types[path.extname(p)] || "application/octet-stream"); return res.end(Buffer.from(fs.readFileSync(p + ".b64", "utf8").trim(), "base64")); }
  if (!fs.existsSync(p)) { res.statusCode = 404; return res.end("not found"); }
  res.setHeader("Content-Type", types[path.extname(p)] || "application/octet-stream");
  fs.createReadStream(p).pipe(res);
}
