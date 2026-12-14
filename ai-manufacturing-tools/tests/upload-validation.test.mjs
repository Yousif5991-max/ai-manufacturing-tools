import fs from "fs";
import assert from "assert";
import { inspectUpload } from "../api/_lib.js";
import { parseDXF, buildPart, nest, gcode, partFromExtraction } from "../drawing-to-production/geometry.js";
import { processLookup } from "../drawing-to-production/data.js";
const A = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
const url = (mime, buf) => "data:" + mime + ";base64," + Buffer.from(buf).toString("base64");
// real sample PDF passes
const pdf = fs.readFileSync(new URL("../samples/MB-204-drawing.pdf", import.meta.url));
assert.equal(inspectUpload(url("application/pdf", pdf), A).ok, true, "sample PDF must pass");
// junk
const cases = {
  "fake pdf header + junk": url("application/pdf", "%PDF-1.4\n" + "lorem ipsum ".repeat(200)),
  "text as pdf": url("application/pdf", "Hello this is not a PDF"),
  "truncated real pdf": url("application/pdf", pdf.subarray(0, Math.floor(pdf.length / 2))),
  "empty": "", "not a data url": "hello", "bad base64": "data:application/pdf;base64,@@@@",
  "wrong mime": "data:text/plain;base64,SGVsbG8=",
  "png header only": url("image/png", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)])),
  "tiny jpeg": url("image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])),
};
for (const [k, v] of Object.entries(cases)) { const r = inspectUpload(v, A); assert.equal(r.ok, false, k + " must be rejected"); assert.ok(r.status >= 400 && r.error.length > 10, k); console.log("rejected:", k, "->", r.status, r.error); }
const png = fs.readFileSync(new URL("../samples/MB-204-drawing.png", import.meta.url));
assert.equal(inspectUpload(url("image/png", png), A).ok, true, "sample PNG must pass");
// geometry: whole-nest g-code + partial block
const g = parseDXF(fs.readFileSync(new URL("../samples/MB-204-bracket.dxf", import.meta.url), "utf8"));
const p = buildPart(g.contours, "MB-204");
const N = nest(p, { sheetW: 2500, sheetH: 1250, qty: 300, gap: 5, margin: 10, allowRotate: true, maxSheets: 300 });
const code = gcode(p, N.sheets.map(s => s.placements), { feed: 4000, pierceS: 0.7, thickness: 3, title: "T", material: "S235" });
const parts = (code.match(/^\(PART /gm) || []).length;
assert.equal(parts, N.placed, "all nested parts exported");
assert.equal((code.match(/^M03/gm) || []).length, N.placed * p.pierces);
assert.ok(/LEAD-IN 2 MM/.test(code));
const px = partFromExtraction({ overall_width_mm: 220, overall_height_mm: 160, holes: [{ diameter_mm: 5, count: 42, centers: null }], cutouts: [{ shape: "rect window", width_mm: 40, height_mm: 30, count: 1, centers: null, perimeter_mm: 140 }] });
assert.equal(px.missingPierce, 43);
assert.throws(() => gcode(px, [{ x: 0, y: 0, rot: 0 }], { feed: 1000, pierceS: 1 }), /blocked/i);
const py = partFromExtraction({ overall_width_mm: 220, overall_height_mm: 160, holes: [], cutouts: [{ shape: "rect window", width_mm: 40, height_mm: 30, count: 1, centers: [[110, 80]], perimeter_mm: 140 }] });
assert.equal(py.missingPierce, 0); assert.equal(py.holes.length, 1);
assert.ok(processLookup("mild_steel", 2, "auto").warnings.some(w => /4×/.test(w)));
console.log("ALL UPLOAD/GCODE TESTS PASSED");
