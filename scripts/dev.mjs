// Local dev server that mimics Vercel: serves static files and /api/* handlers.
// Usage: INTERFAZE_API_KEY=... node scripts/dev.mjs  (then open http://localhost:3000)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".pdf": "application/pdf", ".dxf": "application/dxf", ".csv": "text/csv", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    const name = url.pathname.slice(5).replace(/[^a-z]/g, "");
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    res.status = c => { res.statusCode = c; return res; };
    res.json = o => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); return res; };
    try { const mod = await import(path.join(root, "api", name + ".js")); return mod.default(req, res); }
    catch (e) { res.statusCode = 404; return res.end("no api"); }
  }
  let p = path.join(root, decodeURIComponent(url.pathname));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
  else if (!path.extname(p) && fs.existsSync(p + ".html")) p += ".html";
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.statusCode = 404; return res.end("not found"); }
  res.setHeader("Content-Type", types[path.extname(p)] || "application/octet-stream");
  fs.createReadStream(p).pipe(res);
}).listen(process.env.PORT || 3000, () => console.log("dev server on http://localhost:" + (process.env.PORT || 3000)));
