// Geometry engine: DXF parsing, contour building, nesting (MaxRects) and G-code generation.
// Pure ES module (no DOM), so it also runs in Node for tests. Units: millimetres.

const TAU = Math.PI * 2;
const hyp = (x, y) => Math.hypot(x, y);
const near = (p, q, tol) => Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol;
const normAng = a => { a %= TAU; return a < 0 ? a + TAU : a; };

// ---------- segments ----------
export const line = (a, b) => ({ t: "L", a, b });
export function arc(c, r, a0, a1, ccw = true) {
  return { t: "A", c, r, a0, a1, ccw, a: [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)], b: [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)] };
}
export const circle = (c, r) => ({ t: "C", c, r });
function sweep(s) { return s.ccw ? (normAng(s.a1 - s.a0) || TAU) : (normAng(s.a0 - s.a1) || TAU); }
function segLen(s) { return s.t === "L" ? hyp(s.b[0] - s.a[0], s.b[1] - s.a[1]) : s.t === "A" ? s.r * sweep(s) : TAU * s.r; }
function revSeg(s) { return s.t === "L" ? line(s.b, s.a) : s.t === "A" ? arc(s.c, s.r, s.a1, s.a0, !s.ccw) : s; }

function bulgeArc(p1, p2, b) {
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1], d = hyp(dx, dy);
  if (d < 1e-9) return null;
  const k = (1 - b * b) / (4 * b); // offset of centre from chord midpoint, in chord lengths
  const c = [(p1[0] + p2[0]) / 2 - k * dy, (p1[1] + p2[1]) / 2 + k * dx];
  const r = d * (1 + b * b) / (4 * Math.abs(b));
  const s = arc(c, r, Math.atan2(p1[1] - c[1], p1[0] - c[0]), Math.atan2(p2[1] - c[1], p2[0] - c[0]), b > 0);
  s.a = p1; s.b = p2; // exact endpoints
  return s;
}

// polygon approximation of a contour (for area / point-in-polygon / SVG fallbacks)
export function contourPoints(ct, step = 6) {
  const pts = [];
  for (const s of ct.segs) {
    if (s.t === "L") { pts.push(s.a); continue; }
    if (s.t === "C") { const n = Math.max(24, Math.ceil(TAU * s.r / step)); for (let i = 0; i < n; i++) { const a = i / n * TAU; pts.push([s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]); } continue; }
    const sw = sweep(s), n = Math.max(4, Math.ceil(sw * s.r / step)), dir = s.ccw ? 1 : -1;
    for (let i = 0; i < n; i++) { const a = s.a0 + dir * sw * i / n; pts.push([s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]); }
  }
  return pts;
}
function signedArea(ct) {
  if (ct.segs.length === 1 && ct.segs[0].t === "C") return Math.PI * ct.segs[0].r ** 2; // circles treated as CCW
  // exact: polygon of vertices + circular segment corrections
  let A = 0;
  for (const s of ct.segs) {
    A += (s.a[0] * s.b[1] - s.b[0] * s.a[1]) / 2;
    if (s.t === "A") { const th = sweep(s); A += (s.ccw ? 1 : -1) * s.r * s.r * (th - Math.sin(th)) / 2; }
  }
  return A;
}
function bboxOf(ct) {
  const pts = contourPoints(ct, 2);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
function pointInPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function makeContour(segs, closed = true) {
  const ct = { segs, closed };
  ct.length = segs.reduce((s, g) => s + segLen(g), 0);
  ct.area = closed ? signedArea(ct) : 0;
  ct.bbox = bboxOf(ct);
  return ct;
}
function orient(ct, wantCCW) {
  if (!ct.closed || ct.segs[0].t === "C") return ct;
  if ((ct.area > 0) === wantCCW) return ct;
  return makeContour(ct.segs.slice().reverse().map(revSeg), true);
}

// ---------- DXF ----------
const UNIT = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
export function parseDXF(text) {
  const raw = text.replace(/\r/g, "").split("\n");
  const pairs = [];
  for (let i = 0; i + 1 < raw.length; i += 2) pairs.push([parseInt(raw[i].trim(), 10), raw[i + 1].trim()]);
  let scale = 1, unitsCode = 0;
  for (let i = 0; i < pairs.length; i++) if (pairs[i][0] === 9 && pairs[i][1] === "$INSUNITS" && pairs[i + 1]) { unitsCode = parseInt(pairs[i + 1][1], 10); scale = UNIT[unitsCode] ?? 1; }
  // entity list from ENTITIES section (or whole file if no sections)
  let start = pairs.findIndex((p, i) => p[0] === 2 && p[1] === "ENTITIES" && pairs[i - 1] && pairs[i - 1][1] === "SECTION");
  start = start < 0 ? 0 : start + 1;
  const ents = []; let cur = null;
  for (let i = start; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) { if (v === "ENDSEC" || v === "EOF") break; cur = { type: v, g: [] }; ents.push(cur); }
    else if (cur) cur.g.push([c, v]);
  }
  const get = (e, c, d = 0) => { const f = e.g.find(p => p[0] === c); return f ? parseFloat(f[1]) : d; };
  const getS = (e, c) => e.g.filter(p => p[0] === c).map(p => p[1]);
  const S = v => v * scale;
  const open = [], closed = [], texts = [], warnings = [], counts = {}, skippedLayers = {};
  let bendLines = 0;
  const NONCUT = /^(BEND|DIM|TEXT|NOTE|CENT|HIDDEN|TITLE|BORDER|FRAME|ANNO|DEFPOINTS|CONSTR|ETCH|MARK)/i;
  const d2r = Math.PI / 180;
  for (let k = 0; k < ents.length; k++) {
    const e = ents[k]; counts[e.type] = (counts[e.type] || 0) + 1;
    const layer = (e.g.find(p => p[0] === 8) || [8, "0"])[1];
    const isGeom = ["LINE", "CIRCLE", "ARC", "LWPOLYLINE", "POLYLINE", "ELLIPSE", "SPLINE"].includes(e.type);
    if (isGeom && NONCUT.test(layer)) {
      skippedLayers[layer] = (skippedLayers[layer] || 0) + 1;
      if (/^BEND/i.test(layer) && e.type === "LINE") bendLines++;
      if (e.type === "POLYLINE") while (ents[k + 1] && (ents[k + 1].type === "VERTEX" || ents[k + 1].type === "SEQEND")) k++;
      continue;
    }
    if (e.type === "LINE") open.push(line([S(get(e, 10)), S(get(e, 20))], [S(get(e, 11)), S(get(e, 21))]));
    else if (e.type === "CIRCLE") closed.push(makeContour([circle([S(get(e, 10)), S(get(e, 20))], S(get(e, 40)))]));
    else if (e.type === "ARC") open.push(arc([S(get(e, 10)), S(get(e, 20))], S(get(e, 40)), get(e, 50) * d2r, get(e, 51) * d2r, true));
    else if (e.type === "LWPOLYLINE" || e.type === "POLYLINE") {
      let verts = [], isClosed;
      if (e.type === "LWPOLYLINE") {
        isClosed = (get(e, 70) & 1) === 1;
        for (const [c, v] of e.g) { if (c === 10) verts.push({ x: S(+v), y: 0, b: 0 }); else if (c === 20 && verts.length) verts[verts.length - 1].y = S(+v); else if (c === 42 && verts.length) verts[verts.length - 1].b = +v; }
      } else {
        isClosed = (get(e, 70) & 1) === 1;
        while (ents[k + 1] && ents[k + 1].type === "VERTEX") { k++; const vx = ents[k]; verts.push({ x: S(get(vx, 10)), y: S(get(vx, 20)), b: get(vx, 42) }); counts.VERTEX = (counts.VERTEX || 0) + 1; }
        if (ents[k + 1] && ents[k + 1].type === "SEQEND") k++;
      }
      const segs = [];
      const n = verts.length, m = isClosed ? n : n - 1;
      for (let i = 0; i < m; i++) {
        const p = verts[i], q = verts[(i + 1) % n];
        const a = [p.x, p.y], b = [q.x, q.y];
        if (near(a, b, 1e-9)) continue;
        segs.push(Math.abs(p.b) > 1e-9 ? bulgeArc(a, b, p.b) : line(a, b));
      }
      if (!segs.length) continue;
      if (isClosed || near(segs[0].a, segs[segs.length - 1].b, 1e-6)) closed.push(makeContour(segs)); else open.push(...segs);
    } else if (e.type === "ELLIPSE") {
      const cx = S(get(e, 10)), cy = S(get(e, 20)), mx = S(get(e, 11)), my = S(get(e, 21)), ratio = get(e, 40, 1);
      let t0 = get(e, 41, 0), t1 = get(e, 42, TAU); if (t1 <= t0) t1 += TAU;
      const ma = hyp(mx, my), rot = Math.atan2(my, mx), n = 72, pts = [];
      for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n; const x = ma * Math.cos(t), y = ma * ratio * Math.sin(t); pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]); }
      const segs = []; for (let i = 0; i < n; i++) segs.push(line(pts[i], pts[i + 1]));
      if (Math.abs(t1 - t0 - TAU) < 1e-6) closed.push(makeContour(segs)); else open.push(...segs);
    } else if (e.type === "SPLINE") {
      const xs = e.g.filter(p => p[0] === 11).map(p => S(+p[1])), ys = e.g.filter(p => p[0] === 21).map(p => S(+p[1]));
      const cx = e.g.filter(p => p[0] === 10).map(p => S(+p[1])), cy = e.g.filter(p => p[0] === 20).map(p => S(+p[1]));
      const X = xs.length > 1 ? xs : cx, Y = xs.length > 1 ? ys : cy;
      const segs = []; for (let i = 0; i + 1 < X.length; i++) segs.push(line([X[i], Y[i]], [X[i + 1], Y[i + 1]]));
      if (segs.length) { warnings.push("SPLINE approximated by its " + (xs.length > 1 ? "fit" : "control") + " points; cut length is approximate."); if ((get(e, 70) & 1) === 1) closed.push(makeContour(segs)); else open.push(...segs); }
    } else if (e.type === "TEXT" || e.type === "MTEXT" || e.type === "ATTRIB") {
      const t = [...getS(e, 3), ...getS(e, 1)].join("").replace(/\\P/g, " ").replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, "");
      if (t.trim()) texts.push(t.trim());
    } else if (e.type === "INSERT") warnings.push("Block references (INSERT) are not exploded; explode blocks in CAD before export.");
    else if (e.type === "DIMENSION") { const t = getS(e, 1).join(""); if (t) texts.push("DIM " + t); }
  }
  const chained = chain(open);
  const contours = [...closed, ...chained.contours];
  if (chained.openCount) warnings.push(chained.openCount + " open contour(s) could not be closed (gaps > tolerance); they are counted in cut length.");
  if (Object.keys(skippedLayers).length) warnings.push("Ignored non-cutting layers: " + Object.entries(skippedLayers).map(([l, n]) => l + " (" + n + ")").join(", ") + ".");
  return { contours, texts: [...new Set(texts)].filter(t => t !== "DIM <>"), warnings: [...new Set(warnings)], entityCounts: counts, unitsCode, scale, bendLines };
}

function chain(segs, tol = 0.05) {
  const left = segs.slice(); const contours = []; let openCount = 0;
  while (left.length) {
    const path = [left.shift()];
    let grew = true;
    while (grew) {
      grew = false;
      const end = path[path.length - 1].b, beg = path[0].a;
      if (path.length > 1 && near(end, beg, tol)) break;
      for (let i = 0; i < left.length; i++) {
        const s = left[i];
        if (near(s.a, end, tol)) { path.push(s); left.splice(i, 1); grew = true; break; }
        if (near(s.b, end, tol)) { path.push(revSeg(s)); left.splice(i, 1); grew = true; break; }
        if (near(s.b, beg, tol)) { path.unshift(s); left.splice(i, 1); grew = true; break; }
        if (near(s.a, beg, tol)) { path.unshift(revSeg(s)); left.splice(i, 1); grew = true; break; }
      }
    }
    const isClosed = near(path[path.length - 1].b, path[0].a, tol);
    if (!isClosed) openCount++;
    contours.push(makeContour(path, isClosed));
  }
  return { contours, openCount };
}

// ---------- part model ----------
// Builds a normalised part: bbox min at (0,0), outer CCW, holes CW.
export function buildPart(contours, name = "Part") {
  const closed = contours.filter(c => c.closed && Math.abs(c.area) > 1e-6);
  const openOnes = contours.filter(c => !c.closed);
  if (!closed.length) throw new Error("No closed contour found in the drawing geometry.");
  const outer0 = closed.reduce((m, c) => (c.bbox.w * c.bbox.h > m.bbox.w * m.bbox.h ? c : m));
  const poly = contourPoints(outer0, 3);
  const inner = [], outside = [];
  for (const c of closed) if (c !== outer0) { const p = c.segs[0].t === "C" ? c.segs[0].c : contourPoints(c, 3)[0]; (pointInPoly(p, poly) ? inner : outside).push(c); }
  const dx = -outer0.bbox.x0, dy = -outer0.bbox.y0;
  const mv = c => transformContour(c, 0, dx, dy);
  const outer = orient(mv(outer0), true);
  const holes = inner.map(c => orient(mv(c), false));
  const extra = [...outside, ...openOnes].map(mv);
  const grossArea = Math.abs(outer.area);
  const holeArea = holes.reduce((s, h) => s + Math.abs(h.area), 0);
  const cutLength = outer.length + holes.reduce((s, h) => s + h.length, 0) + extra.reduce((s, h) => s + h.length, 0);
  return {
    name, outer, holes, extra,
    width: outer.bbox.w, height: outer.bbox.h,
    grossArea, netArea: grossArea - holeArea,
    cutLength, pierces: 1 + holes.length + extra.length,
    smallestFeature: Math.min(Infinity, ...inner.map(c => c.segs[0].t === "C" ? 2 * c.segs[0].r : Math.min(c.bbox.w, c.bbox.h))),
    warnings: outside.length ? [outside.length + " closed contour(s) lie outside the main outline (treated as extra cuts). If the DXF has several parts, export one part per file."] : [],
  };
}

export function transformContour(ct, rot90, dx, dy) {
  const T = p => (rot90 ? [-p[1] + dx, p[0] + dy] : [p[0] + dx, p[1] + dy]);
  const segs = ct.segs.map(s => {
    if (s.t === "L") return line(T(s.a), T(s.b));
    if (s.t === "C") return circle(T(s.c), s.r);
    const add = rot90 ? Math.PI / 2 : 0;
    const n = arc(T(s.c), s.r, s.a0 + add, s.a1 + add, s.ccw); n.a = T(s.a); n.b = T(s.b); return n;
  });
  return makeContour(segs, ct.closed);
}

// Part from AI extraction (PDF/image drawings): rectangle (optionally rounded) or polygon outline + holes + slots.
export function partFromExtraction(x) {
  const warnings = [];
  let W = +x.overall_width_mm || 0, H = +x.overall_height_mm || 0;
  let outer;
  let usePoly = Array.isArray(x.outline) && x.outline.length >= 3;
  if (usePoly && W > 0 && H > 0) {
    // If the AI polygon is essentially the bounding rectangle (e.g. chamfered approximation of rounded corners), use the exact rectangle.
    const pts = x.outline.map(p => [+p[0], +p[1]]);
    let A = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; A += a[0] * b[1] - b[0] * a[1]; }
    if (Math.abs(A / 2) >= 0.97 * W * H) usePoly = false;
  }
  if (usePoly) {
    const pts = x.outline.map(p => [+p[0], +p[1]]).filter(p => isFinite(p[0]) && isFinite(p[1]));
    const segs = pts.map((p, i) => line(p, pts[(i + 1) % pts.length])).filter(s => hyp(s.b[0] - s.a[0], s.b[1] - s.a[1]) > 1e-6);
    outer = makeContour(segs); warnings.push("Outer contour reconstructed from the AI-read polygon (approximate).");
  } else {
    if (!(W > 0 && H > 0)) throw new Error("The AI could not read the overall part size. Enter width and height manually.");
    const r = Math.min(+x.corner_radius_mm || 0, W / 2 - 0.01, H / 2 - 0.01);
    outer = makeContour(roundedRect(0, 0, W, H, r > 0 ? r : 0));
  }
  const contours = [outer];
  let missingLen = 0, missingPierce = 0;
  for (const h of x.holes || []) {
    const d = +h.diameter_mm, n = Math.max(1, Math.round(+h.count || 1));
    if (!(d > 0)) continue;
    const cs = Array.isArray(h.centers) ? h.centers.filter(c => Array.isArray(c) && isFinite(+c[0]) && isFinite(+c[1])) : [];
    cs.slice(0, n).forEach(c => contours.push(makeContour([circle([+c[0], +c[1]], d / 2)])));
    if (cs.length < n) { missingLen += (n - cs.length) * Math.PI * d; missingPierce += n - cs.length; }
  }
  for (const s of x.slots || []) {
    const L = +s.length_mm, w = +s.width_mm, n = Math.max(1, Math.round(+s.count || 1));
    if (!(L > 0 && w > 0)) continue;
    const cs = Array.isArray(s.centers) ? s.centers.filter(c => Array.isArray(c)) : [];
    cs.slice(0, n).forEach(c => contours.push(makeContour(slotSegs(+c[0], +c[1], L, w, (+s.angle_deg || 0) * Math.PI / 180))));
    if (cs.length < n) { missingLen += (n - cs.length) * (2 * (L - w) + Math.PI * w); missingPierce += n - cs.length; }
  }
  for (const c of x.cutouts || []) {
    const n = Math.max(1, Math.round(+c.count || 1));
    const per = +c.perimeter_mm || (c.width_mm && c.height_mm ? 2 * (+c.width_mm + +c.height_mm) : 0);
    const cw = +c.width_mm, ch = +c.height_mm, cs = Array.isArray(c.centers) ? c.centers.filter(q => Array.isArray(q) && isFinite(+q[0]) && isFinite(+q[1])) : [];
    // rectangular cut-out with a known centre and size: place it as a real contour; anything else stays "missing"
    const rectLike = cw > 0 && ch > 0 && /rect|window|square|opening|cut|notch/i.test(c.shape || "rect");
    let placedN = 0;
    if (rectLike) cs.slice(0, n).forEach(q => { contours.push(makeContour(roundedRect(+q[0] - cw / 2, +q[1] - ch / 2, cw, ch, 0))); placedN++; });
    if (placedN < n && per > 0) { missingLen += (n - placedN) * per; missingPierce += n - placedN; }
  }
  if (missingLen) warnings.push("Some features have no readable position; their cut length (" + missingLen.toFixed(1) + " mm, " + missingPierce + " pierces) is included in the totals but not drawn or programmed.");
  const part = buildPart(contours, x.part_name || "Part");
  part.cutLength += missingLen; part.pierces += missingPierce;
  part.missingLen = missingLen; part.missingPierce = missingPierce;
  part.warnings.push(...warnings);
  return part;
}
// slot = 'L' overall length (centre-to-centre + width) along angle, width w
export function slotSegs(cx, cy, L, w, ang = 0) {
  const r = w / 2, h = Math.max(0, L / 2 - r), c = Math.cos(ang), s = Math.sin(ang);
  const P = (x, y) => [cx + x * c - y * s, cy + x * s + y * c];
  return [line(P(-h, -r), P(h, -r)), Object.assign(arc(P(h, 0), r, ang - Math.PI / 2, ang + Math.PI / 2, true), { a: P(h, -r), b: P(h, r) }),
    line(P(h, r), P(-h, r)), Object.assign(arc(P(-h, 0), r, ang + Math.PI / 2, ang + 1.5 * Math.PI, true), { a: P(-h, r), b: P(-h, -r) })];
}
export function roundedRect(x, y, W, H, r) {
  if (!(r > 0)) return [line([x, y], [x + W, y]), line([x + W, y], [x + W, y + H]), line([x + W, y + H], [x, y + H]), line([x, y + H], [x, y])];
  const h = Math.PI / 2;
  const A = (cx, cy, a0) => arc([cx, cy], r, a0, a0 + h, true);
  return [line([x + r, y], [x + W - r, y]), A(x + W - r, y + r, -h), line([x + W, y + r], [x + W, y + H - r]), A(x + W - r, y + H - r, 0),
    line([x + W - r, y + H], [x + r, y + H]), A(x + r, y + H - r, h), line([x, y + H - r], [x, y + r]), A(x + r, y + r, Math.PI)];
}

// ---------- nesting (MaxRects, best-short-side-fit, 0/90° rotation) ----------
export function nest(part, { sheetW, sheetH, qty, gap = 5, margin = 10, allowRotate = true, maxSheets = 200 }) {
  const W = part.width + gap, H = part.height + gap;
  const binW = sheetW - 2 * margin + gap, binH = sheetH - 2 * margin + gap;
  const sheets = [];
  {
    const fitsN = W <= binW && H <= binH, fitsR = allowRotate && H <= binW && W <= binH;
    if (!(part.width > 0) || !(part.height > 0) || (!fitsN && !fitsR)) return { sheets, placed: 0, utilisation: 0, perSheetMax: 0, truncated: false, error: "Part (" + part.width.toFixed(1) + " × " + part.height.toFixed(1) + " mm) does not fit on the " + sheetW + " × " + sheetH + " mm sheet with the chosen margin/gap. Choose a larger sheet or enable rotation." };
  }
  let remaining = qty;
  while (remaining > 0 && sheets.length < maxSheets) {
    let free = [{ x: 0, y: 0, w: binW, h: binH }];
    const placements = [];
    while (remaining > 0) {
      let best = null;
      for (const fr of free) {
        for (const rot of allowRotate ? [0, 1] : [0]) {
          const w = rot ? H : W, h = rot ? W : H;
          if (w <= fr.w + 1e-9 && h <= fr.h + 1e-9) {
            const ss = Math.min(fr.w - w, fr.h - h), ls = Math.max(fr.w - w, fr.h - h);
            const score = [ss, ls, fr.y, fr.x];
            if (!best || score[0] < best.score[0] - 1e-9 || (Math.abs(score[0] - best.score[0]) < 1e-9 && (score[1] < best.score[1] - 1e-9 || (Math.abs(score[1] - best.score[1]) < 1e-9 && (score[2] < best.score[2] || (score[2] === best.score[2] && score[3] < best.score[3])))))) best = { x: fr.x, y: fr.y, w, h, rot, score };
          }
        }
      }
      if (!best) break;
      placements.push({ x: best.x + margin, y: best.y + margin, rot: best.rot });
      remaining--;
      // split free rectangles
      const nf = [];
      for (const fr of free) {
        if (best.x >= fr.x + fr.w || best.x + best.w <= fr.x || best.y >= fr.y + fr.h || best.y + best.h <= fr.y) { nf.push(fr); continue; }
        if (best.x > fr.x) nf.push({ x: fr.x, y: fr.y, w: best.x - fr.x, h: fr.h });
        if (best.x + best.w < fr.x + fr.w) nf.push({ x: best.x + best.w, y: fr.y, w: fr.x + fr.w - best.x - best.w, h: fr.h });
        if (best.y > fr.y) nf.push({ x: fr.x, y: fr.y, w: fr.w, h: best.y - fr.y });
        if (best.y + best.h < fr.y + fr.h) nf.push({ x: fr.x, y: best.y + best.h, w: fr.w, h: fr.y + fr.h - best.y - best.h });
      }
      free = nf.filter((a, i) => !nf.some((b, j) => j !== i && a.x >= b.x - 1e-9 && a.y >= b.y - 1e-9 && a.x + a.w <= b.x + b.w + 1e-9 && a.y + a.h <= b.y + b.h + 1e-9 && (j < i || a.w * a.h < b.w * b.h)));
    }
    if (!placements.length) break;
    sheets.push({ placements, utilisation: placements.length * part.netArea / (sheetW * sheetH) });
  }
  const placed = sheets.reduce((s, sh) => s + sh.placements.length, 0);
  return { sheets, placed, perSheetMax: sheets[0] ? sheets[0].placements.length : 0,
    utilisation: sheets.length ? placed * part.netArea / (sheets.length * sheetW * sheetH) : 0,
    truncated: remaining > 0 };
}

// contours of one placed part (holes first, then outer)
export function placedContours(part, p) {
  const ox = p.rot ? p.x + part.height : p.x, oy = p.y;
  const tf = (c, hole) => Object.assign(transformContour(c, p.rot, ox, oy), { hole });
  return [...part.holes.map(c => tf(c, true)), ...part.extra.map(c => tf(c, false)), tf(part.outer, false)];
}

// ---------- process model ----------
export function interp(table, t) {
  const ks = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (t <= ks[0]) return table[ks[0]];
  if (t >= ks[ks.length - 1]) return table[ks[ks.length - 1]];
  for (let i = 0; i + 1 < ks.length; i++) if (t >= ks[i] && t <= ks[i + 1]) { const f = (t - ks[i]) / (ks[i + 1] - ks[i]); return table[ks[i]] + f * (table[ks[i + 1]] - table[ks[i]]); }
}
// Estimate machine time for one sheet layout: cutting + piercing + rapid travel + per-contour overhead
export function sheetTime(part, sheet, { speedMmMin, pierceS, rapidMmMin = 60000, overheadS = 0.3 }) {
  let cut = 0, pierces = 0, travel = 0, pos = [0, 0];
  for (const p of sheet.placements) for (const c of placedContours(part, p)) {
    const st = c.segs[0].t === "C" ? [c.segs[0].c[0] + c.segs[0].r, c.segs[0].c[1]] : c.segs[0].a;
    travel += hyp(st[0] - pos[0], st[1] - pos[1]); pos = st; cut += c.length; pierces++;
  }
  const s = cut / speedMmMin * 60 + pierces * (pierceS + overheadS) + travel / rapidMmMin * 60;
  return { seconds: s, cut, pierces, travel };
}

// ---------- G-code ----------
const f3 = v => (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3);
function startInfo(c) {
  const s = c.segs[0];
  if (s.t === "C") return { p: [s.c[0] + s.r, s.c[1]], dir: c.cw ? [0, -1] : [0, 1] };
  if (s.t === "L") { const d = hyp(s.b[0] - s.a[0], s.b[1] - s.a[1]) || 1; return { p: s.a, dir: [(s.b[0] - s.a[0]) / d, (s.b[1] - s.a[1]) / d] }; }
  return { p: s.a, dir: s.ccw ? [-Math.sin(s.a0), Math.cos(s.a0)] : [Math.sin(s.a0), -Math.cos(s.a0)] };
}
// placements: flat array of {x,y,rot} (one sheet) or an array of such arrays (one per sheet, whole nest).
export function gcode(part, placementsIn, opt) {
  const { feed, pierceS, thickness = 0, dwell = "sec" } = opt;
  const leadIn = Number.isFinite(+opt.leadIn) ? Math.max(0, +opt.leadIn) : 2;
  if (part.missingPierce && !opt.allowPartial) throw new Error("G-code blocked: " + part.missingPierce + " of " + part.pierces + " contours have no position (AI could not read them). Upload the DXF for exact geometry.");
  const groups = Array.isArray(placementsIn[0]) ? placementsIn : [placementsIn];
  const nParts = groups.reduce((s, g) => s + g.length, 0);
  const clean = v => String(v == null ? "" : v).replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 40);
  const title = clean(opt.title || "PART"), material = clean(opt.material);
  const dw = dwell === "ms" ? "G4 P" + Math.round(pierceS * 1000) : dwell === "siemens" ? "G4 F" + pierceS.toFixed(2) : "G4 P" + pierceS.toFixed(2);
  const o = [];
  o.push("%", "O1001 (" + title.toUpperCase() + ")");
  o.push("(GENERATED BY DRAWING-TO-PRODUCTION AI - " + new Date().toISOString().slice(0, 10) + ")");
  o.push("(!!! UNVERIFIED PROGRAM - SIMULATE AND VERIFY ON THE CONTROL BEFORE RUNNING !!!)");
  o.push("(GENERIC ISO G-CODE. M03 = BEAM ON, M05 = BEAM OFF. ADAPT M-CODES/TECH TABLE TO YOUR MACHINE)");
  o.push("(NOMINAL PATH, NO KERF COMPENSATION APPLIED - SET G41/G42 KERF ON THE CONTROL IF REQUIRED)");
  o.push("(MATERIAL " + material.toUpperCase() + "  T=" + thickness + "MM  PARTS " + nParts + "  SHEETS " + groups.length + ")");
  if (opt.note) o.push("(" + clean(opt.note).toUpperCase() + ")");
  o.push("(LEAD-IN " + leadIn + " MM LINEAR ON THE SCRAP SIDE, PIERCE OFF THE CONTOUR; NO LEAD-OUT / OVERBURN)");
  if (part.missingPierce) o.push("(WARNING: " + part.missingPierce + " FEATURE(S) WITHOUT A READABLE POSITION ARE NOT PROGRAMMED)");
  o.push("(DWELL DIALECT: " + (dwell === "ms" ? "G4 P = MILLISECONDS (FANUC-TYPE)" : dwell === "siemens" ? "G4 F = SECONDS (SIEMENS)" : "G4 P = SECONDS (LINUXCNC/MACH)") + ")", "(NO WORK OFFSET SET: ADD G54 / ZERO AS REQUIRED)", "G21 G90 G94 G17 G40", "F" + Math.round(feed));
  let n = 0;
  groups.forEach((placements, gi) => {
   if (groups.length > 1) { if (gi) o.push("M00 (LOAD NEXT SHEET, THEN CYCLE START)"); o.push("(SHEET " + (gi + 1) + " OF " + groups.length + ", " + placements.length + " PARTS)"); }
   placements.forEach((p, pi) => {
    o.push("(PART " + (pi + 1) + (p.rot ? " ROT 90" : "") + ")");
    for (const c0 of placedContours(part, p)) {
      const c = c0; c.cw = c.hole ? true : c.area < 0;
      const si = startInfo(c);
      const nrm = [si.dir[1], -si.dir[0]]; // right-hand normal = scrap side for CCW outer / CW holes
      // lead-in must stay inside the scrap: limit it by hole radius / feature width (narrow slots)
      const L = c.segs[0].t === "C" ? Math.min(leadIn, c.segs[0].r * 0.7) : c.hole ? Math.min(leadIn, 0.4 * Math.min(c.bbox.w, c.bbox.h)) : leadIn;
      const lp = [si.p[0] + nrm[0] * L, si.p[1] + nrm[1] * L];
      o.push("G0 X" + f3(lp[0]) + " Y" + f3(lp[1]), "M03", dw, "G1 X" + f3(si.p[0]) + " Y" + f3(si.p[1]));
      for (const s of c.segs) {
        if (s.t === "L") o.push("G1 X" + f3(s.b[0]) + " Y" + f3(s.b[1]));
        else if (s.t === "C") o.push((c.cw ? "G2" : "G3") + " X" + f3(si.p[0]) + " Y" + f3(si.p[1]) + " I" + f3(s.c[0] - si.p[0]) + " J" + f3(s.c[1] - si.p[1]));
        else o.push((s.ccw ? "G3" : "G2") + " X" + f3(s.b[0]) + " Y" + f3(s.b[1]) + " I" + f3(s.c[0] - s.a[0]) + " J" + f3(s.c[1] - s.a[1]));
      }
      o.push("M05"); n++;
    }
   });
  });
  o.push("G0 X0 Y0", "M30", "%");
  return o.join("\n");
}

// ---------- SVG ----------
export function contourPath(c, Y, X = x => x) {
  const P = p => X(p[0]).toFixed(2) + " " + Y(p[1]).toFixed(2);
  const s0 = c.segs[0];
  if (s0.t === "C") { const { c: k, r } = s0; return "M" + P([k[0] + r, k[1]]) + "A" + r + " " + r + " 0 1 0 " + P([k[0] - r, k[1]]) + "A" + r + " " + r + " 0 1 0 " + P([k[0] + r, k[1]]) + "Z"; }
  let d = "M" + P(s0.a);
  for (const s of c.segs) {
    if (s.t === "L") d += "L" + P(s.b);
    else { const sw = sweep(s); d += "A" + s.r.toFixed(3) + " " + s.r.toFixed(3) + " 0 " + (sw > Math.PI ? 1 : 0) + " " + (s.ccw ? 0 : 1) + " " + P(s.b); }
  }
  return d + (c.closed ? "Z" : "");
}
