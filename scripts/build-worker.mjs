// Builds worker/bundle/_worker.js: one self-contained ES module for Cloudflare Workers / Pages.
// Usage: node scripts/build-worker.mjs
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const rd = f => fs.readFileSync(path.join(root, f), "utf8");
const strip = src => src.replace(/^import .*$/gm, "").replace(/^export default (async )?function/gm, "$1function").replace(/^export (async )?function/gm, "$1function").replace(/^export const/gm, "const");
const files = {};
const add = (rel, binary) => { const full = path.join(root, rel); files[rel.replace(/\.b64$/, "")] = binary ? { b: 1, d: fs.readFileSync(full, "utf8").trim() } : { d: fs.readFileSync(full, "utf8") }; };
add("index.html");
for (const d of ["assets", "quality-agent", "drawing-to-production", "visual-inspector", "spec-auditor", "cnc-ai", "sheet-qc", "holographic-cad", "lean-certificate", "engineering-tracks"]) (function walk(rel) { for (const f of fs.readdirSync(path.join(root, rel))) { const r = rel + "/" + f; if (fs.statSync(path.join(root, r)).isDirectory()) walk(r); else if (/\.(png|jpe?g|webp|ico)$/.test(f)) files[r] = { b: 1, d: fs.readFileSync(path.join(root, r)).toString("base64") }; else if (f.endsWith(".b64") && /\.(png|jpe?g|webp|ico)\.b64$/.test(f)) { if (!files[r.slice(0, -4)]) files[r.slice(0, -4)] = { b: 1, d: fs.readFileSync(path.join(root, r), "utf8").trim() }; } else add(r); } })(d);
for (const f of fs.readdirSync(path.join(root, "samples"))) { if (f.endsWith(".b64")) { if (f.startsWith("MB-204-drawing.pdf")) add("samples/" + f, true); } else if (!/\.(png|pdf|svg)$/.test(f)) add("samples/" + f); }
const out = rd("worker/template.js").replace("/*__LIB__*/", () => strip(rd("api/_lib.js"))).replace("/*__QUALITY__*/", () => strip(rd("api/quality.js"))).replace("/*__DRAWING__*/", () => strip(rd("api/drawing.js"))).replace("/*__CNC__*/", () => strip(rd("api/cnc.js"))).replace("/*__FILES__*/", () => JSON.stringify(files));
fs.mkdirSync(path.join(root, "worker/bundle"), { recursive: true });
fs.writeFileSync(path.join(root, "worker/bundle/_worker.js"), out);
console.log("built", (out.length / 1024).toFixed(0) + " KB,", Object.keys(files).length, "files");
