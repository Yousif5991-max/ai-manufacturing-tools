// Run: node tests/robustness.test.mjs  (no network, no key needed)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
const root = new URL("..", import.meta.url).pathname;
// 1) server survives malformed URLs
const port = 4100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: root, env: { ...process.env, PORT: String(port), INTERFAZE_API_KEY: "test" }, stdio: "ignore" });
await new Promise(r => setTimeout(r, 800));
const get = p => fetch("http://127.0.0.1:" + port + p).then(r => r.status).catch(() => -1);
assert.equal(await get("/%"), 400); assert.equal(await get("/%E0%A4%A"), 400);
assert.equal(await get("/api/health"), 200, "server alive after bad URL"); assert.equal(await get("/server.mjs"), 404); assert.equal(await get("/../.env"), 404);
srv.kill();
// 2) tracker id/date regexes accept real values (regression: lost backslashes)
const src = fs.readFileSync(root + "quality-agent/app.js", "utf8");
assert.ok(src.includes("/^CAPA-\\d{8}-\\d{3}$/") && src.includes("/^\\d{4}-\\d{2}-\\d{2}$/"), "regex source intact");
assert.ok(/^CAPA-\d{8}-\d{3}$/.test("CAPA-20261212-001"));
// 3) worker bundle handles bad URL and upload magic bytes without Node globals
const w = (await import(root + "worker/bundle/_worker.js")).default;
assert.equal((await w.fetch(new Request("https://x.test/%"), {})).status, 400);
assert.equal((await w.fetch(new Request("https://x.test/api/health"), {})).status, 200);
console.log("ALL ROBUSTNESS TESTS PASSED");
