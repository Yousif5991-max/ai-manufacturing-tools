// Run: node tests/geometry.test.mjs  — verifies geometry maths on the sample DXF against hand calculations.
import fs from "node:fs";
import assert from "node:assert/strict";
import { parseDXF, buildPart, nest, gcode, sheetTime, partFromExtraction } from "../drawing-to-production/geometry.js";

const dxf = fs.readFileSync(new URL("../samples/MB-204-bracket.dxf", import.meta.url), "utf8");
const g = parseDXF(dxf);
const part = buildPart(g.contours, "MB-204");
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, msg + ": got " + a + ", expected " + b);
// Hand calc: outer 160x90 R8 => perimeter 2*(144+74) + 2*pi*8; area 14400 - (4-pi)*64
close(part.width, 160, 1e-6, "width"); close(part.height, 90, 1e-6, "height");
close(part.outer.length, 436 + 16 * Math.PI, 1e-6, "outer perimeter");
close(part.grossArea, 14400 - (4 - Math.PI) * 64, 1e-6, "gross area");
const holesLen = 4 * Math.PI * 9 + Math.PI * 30 + (40 + Math.PI * 10);
close(part.cutLength, 436 + 16 * Math.PI + holesLen, 1e-6, "total cut length");
close(part.netArea, 14400 - (4 - Math.PI) * 64 - 4 * Math.PI * 20.25 - Math.PI * 225 - (200 + Math.PI * 25), 1e-6, "net area");
assert.equal(part.pierces, 7, "pierces");
assert.ok(part.outer.area > 0, "outer CCW"); assert.ok(part.holes.filter(h => h.segs[0].t !== "C").every(h => h.area < 0), "holes CW");
const n = nest(part, { sheetW: 3000, sheetH: 1500, qty: 120, gap: 5, margin: 10 });
assert.equal(n.placed, 120); assert.equal(n.sheets.length, 1);
// no overlaps
const P0 = n.sheets[0].placements.map(p => ({ x: p.x, y: p.y, w: p.rot ? 90 : 160, h: p.rot ? 160 : 90 }));
for (let i = 0; i < P0.length; i++) for (let j = i + 1; j < P0.length; j++) { const a = P0[i], b = P0[j]; assert.ok(a.x + a.w + 4.99 <= b.x || b.x + b.w + 4.99 <= a.x || a.y + a.h + 4.99 <= b.y || b.y + b.h + 4.99 <= a.y, "overlap " + i + "," + j); }
for (const a of P0) assert.ok(a.x >= 10 - 1e-9 && a.y >= 10 - 1e-9 && a.x + a.w <= 2990 + 1e-9 && a.y + a.h <= 1490 + 1e-9, "inside sheet");
const full = nest(part, { sheetW: 3000, sheetH: 1500, qty: 100000, gap: 5, margin: 10, maxSheets: 1 });
const code = gcode(part, [{ x: 0, y: 0, rot: 0 }], { feed: 4000, pierceS: 0.8, title: "MB-204", material: "S235", thickness: 3 });
assert.equal((code.match(/^M03$/gm) || []).length, 7); assert.equal((code.match(/^M05$/gm) || []).length, 7);
const t = sheetTime(part, n.sheets[0], { speedMmMin: 4000, pierceS: 0.8 });
const ai = partFromExtraction({ overall_width_mm: 160, overall_height_mm: 90, corner_radius_mm: 8, holes: [{ diameter_mm: 9, count: 4, centers: [[15, 15], [145, 15], [15, 75], [145, 75]] }, { diameter_mm: 30, count: 1, centers: [[80, 45]] }], slots: [{ length_mm: 30, width_mm: 10, count: 1, centers: [[80, 20]], angle_deg: 0 }] });
close(ai.cutLength, part.cutLength, 1e-6, "AI-reconstructed part equals DXF part");
console.log(JSON.stringify({ entities: g.entityCounts, cutLength: +part.cutLength.toFixed(2), netArea: +part.netArea.toFixed(2), pierces: part.pierces, nest120: { sheets: n.sheets.length, util: +(n.utilisation * 100).toFixed(1) }, maxPerSheet: full.placed, sheetUtilFull: +(full.utilisation * 100).toFixed(1), timeMin: +(t.seconds / 60).toFixed(1), gcodeLines: code.split("\n").length }));
console.log("ALL GEOMETRY TESTS PASSED");
