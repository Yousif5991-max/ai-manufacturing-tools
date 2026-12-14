import { $, esc, fmt, banner, postJSON, readAsDataURL, readAsText, imageToDataURL, setBusy, today, addDays } from "/assets/common.js";
import { parseDXF, buildPart, partFromExtraction, nest, sheetTime, gcode, contourPath, placedContours } from "./geometry.js";
import { MATERIALS, SHEETS, DEFAULT_RATES, familyFrom, processLookup, JOB_FACTOR, SPEED_SOURCE, PRICES_AS_OF } from "./data.js";

const S = { needs: new Set(), partial: false, kind: null, fileName: "", dataUrl: null, dxf: null, part: null, ex: null, meta: null, result: null, speedTouched: false, rateTouched: false };
const B = $("#banner");

// ---------- init form ----------
$("#pFam").innerHTML = Object.entries(MATERIALS).map(([k, m]) => '<option value="' + k + '">' + esc(m.label) + "</option>").join("");
$("#sheet").innerHTML = SHEETS.map(s => '<option value="' + s.id + '">' + s.id.replace("x", " × ") + " mm</option>").join("") + '<option value="custom">Custom…</option>';
$("#sheet").value = "1250x2500";
$("#factor").value = JOB_FACTOR; $("#rMach").value = DEFAULT_RATES.machine; $("#rSetup").value = DEFAULT_RATES.setup; $("#rMargin").value = DEFAULT_RATES.margin; $("#rVat").value = DEFAULT_RATES.vat;
function syncDefaults() {
  const m = MATERIALS[$("#pFam").value], t = +$("#pT").value || 1;
  const L = processLookup($("#pFam").value, t, $("#gasSel").value);
  if (!S.speedTouched) $("#speed").value = L.speed.toFixed(2);
  $("#priceNote").textContent = "Material price default: " + m.priceNote + ". " + PRICES_AS_OF + ". Speeds: " + SPEED_SOURCE + "; pierce times are low-confidence estimates.";
  if (!S.rateTouched) $("#rMat").value = ($("#pFam").value === "mild_steel" && t > 3 && m.priceHR) ? m.priceHR : m.price;
}
syncDefaults();
$("#speed").addEventListener("input", () => (S.speedTouched = true));
$("#rMat").addEventListener("input", () => (S.rateTouched = true));
$("#pFam").addEventListener("change", () => { S.speedTouched = false; S.rateTouched = false; syncDefaults(); recompute(); });
$("#pT").addEventListener("input", () => { S.speedTouched = false; syncDefaults(); recompute(); });
for (const id of ["leadIn", "rBendSet", "gasSel", "rGas", "dwell", "pQty", "pBends", "factor", "gap", "margin", "rot", "speed", "rMat", "rMach", "rSetup", "rBend", "rFin", "rMargin", "rVat", "matMode", "cust", "pName", "pDwg", "pMat"]) $("#" + id).addEventListener("input", () => recompute());
$("#sheet").addEventListener("change", () => {
  if ($("#sheet").value === "custom") {
    const v = prompt("Sheet size in mm as WIDTHxHEIGHT (e.g. 3000x1500)", "3000x1500");
    const m = v && v.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
    if (m) { const w = Math.max(+m[1], +m[2]), hh = Math.min(+m[1], +m[2]); const id = hh + "x" + w; SHEETS.push({ id, w, h: hh }); $("#sheet").insertAdjacentHTML("afterbegin", '<option value="' + id + '">' + hh + " × " + w + " mm</option>"); $("#sheet").value = id; }
    else $("#sheet").value = "1250x2500";
  }
  recompute();
});
for (const id of ["pW", "pH"]) $("#" + id).addEventListener("input", () => { if (!S.ex || S.kind === "dxf") return; try { S.part = partFromExtraction({ ...S.ex, overall_width_mm: +$("#pW").value, overall_height_mm: +$("#pH").value }); banner(B, ""); recompute(); } catch (e) { banner(B, e.message); } });
for (const [id, k] of [["pFam", "mat"], ["pMat", "mat"], ["pT", "t"], ["pQty", "qty"]]) $("#" + id).addEventListener("input", () => { S.needs.delete(k); $("#" + id).style.outline = ""; if (k === "mat") { $("#pFam").style.outline = ""; $("#pMat").style.outline = ""; } recompute(); });
$("#sheetPick").addEventListener("change", () => { drawNest(); drawGcode(); });
$("#gMode").addEventListener("change", () => drawGcode());

// ---------- file handling ----------
const drop = $("#drop");
drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });
$("#file").addEventListener("change", e => e.target.files[0] && loadFile(e.target.files[0]));
async function loadSample(path, name, type) {
  const r = await fetch(path); const blob = await r.blob();
  await loadFile(new File([blob], name, { type }));
}
$("#sPdf").addEventListener("click", () => loadSample("/samples/MB-204-drawing.pdf", "MB-204-drawing.pdf", "application/pdf").then(() => analyse()));
$("#sDxf").addEventListener("click", () => loadSample("/samples/MB-204-bracket.dxf", "MB-204-bracket.dxf", "application/dxf").then(() => analyse()));

async function loadFile(f) {
  banner(B, "");
  S.fileName = f.name; S.dataUrl = null; S.dxf = null;
  const ext = f.name.split(".").pop().toLowerCase();
  try {
    if (ext === "dxf") { S.kind = "dxf"; S.dxf = await readAsText(f); }
    else if (ext === "pdf" || f.type === "application/pdf") {
      if (f.size > 3.2e6) throw new Error("PDF is larger than 3 MB. Export only the drawing page, or upload a PNG/JPG screenshot.");
      S.kind = "pdf"; S.dataUrl = await readAsDataURL(f);
    } else if (/^image\//.test(f.type) || ["png", "jpg", "jpeg", "webp"].includes(ext)) { S.kind = "image"; S.dataUrl = await imageToDataURL(f, 2200, 0.9); }
    else throw new Error("Unsupported file type. Use PDF, PNG/JPG/WebP or DXF.");
    $("#fileInfo").innerHTML = "Loaded <strong>" + esc(f.name) + "</strong> (" + fmt(f.size / 1024, 0) + " KB, " + S.kind.toUpperCase() + ")";
    $("#go").disabled = false;
  } catch (e) { banner(B, e.message); $("#go").disabled = true; }
}
$("#go").addEventListener("click", () => analyse());

// ---------- analysis ----------
async function analyse() {
  const btn = $("#go"); setBusy(btn, true, "Analysing…"); banner(B, "");
  $("#empty").hidden = true; $("#loading").hidden = false;
  const hint = [$("#hint").value.trim(), "File name: " + S.fileName].filter(Boolean).join(". ");
  try {
    if (S.kind === "dxf") {
      $("#loadingTxt").textContent = "Measuring DXF geometry, then AI reads the title block…";
      const g = parseDXF(S.dxf);
      S.part = buildPart(g.contours, S.fileName.replace(/\.dxf$/i, ""));
      S.part.warnings.unshift(...g.warnings);
      S.part.bendLines = g.bendLines;
      const summary = { width_mm: +S.part.width.toFixed(2), height_mm: +S.part.height.toFixed(2), cut_length_mm: +S.part.cutLength.toFixed(1), pierces: S.part.pierces,
        inner_contours: S.part.holes.map(h => h.segs[0].t === "C" ? "circle Ø" + (h.segs[0].r * 2).toFixed(2) : "contour " + h.bbox.w.toFixed(1) + "×" + h.bbox.h.toFixed(1)), bend_lines: g.bendLines, units: g.unitsCode };
      const txt = g.texts.join("\n").trim(), userHint = $("#hint").value.trim();
      const nameInfo = !!familyFrom(S.fileName) || /\d(?:[.,]\d+)?\s*mm/i.test(S.fileName);
      if (!txt && !nameInfo && !userHint) {
        // nothing for the AI to read: skip the call and ask the user for the three quote inputs
        S.ex = { part_name: null, drawing_number: null, revision: null, material: null, material_family: null, thickness_mm: null, quantity: null, units: "mm", holes: [], slots: [], cutouts: [], bends: [], dimensions: [], gdt: [], notes: [], process_hints: [], warnings: ["This DXF contains no title text, so material, thickness and quantity cannot be read. Enter them in the form."], confidence: null };
        S.meta = { skipped: true };
      } else {
        const j = await postJSON("/api/drawing", { dxfText: g.texts.join("\n"), dxfSummary: summary, hint: [userHint, nameInfo ? "File name: " + S.fileName : ""].filter(Boolean).join(". "), filename: S.fileName });
        S.ex = j.extraction; S.meta = j.meta;
      }
    } else {
      $("#loadingTxt").textContent = "AI is reading the drawing (vision + OCR)… usually 10–30 s";
      const j = await postJSON("/api/drawing", { file: S.dataUrl, filename: S.fileName, hint });
      S.ex = j.extraction; S.meta = j.meta;
      try { S.part = partFromExtraction(S.ex); }
      catch (e) { S.part = null; banner(B, e.message, "info"); $("#pW").disabled = false; $("#pH").disabled = false; }
    }
    markNeeds(S.ex);
    fillFields(S.ex);
    $("#loading").hidden = true; $("#results").hidden = false;
    recompute();
    renderAI();
  } catch (e) {
    $("#loading").hidden = true; if (!S.part) $("#empty").hidden = false;
    banner(B, "Analysis failed: " + e.message);
    if (S.part) { $("#results").hidden = false; recompute(); }
  } finally { setBusy(btn, false); }
}

function markNeeds(x) {
  S.needs = new Set();
  for (const id of ["pFam", "pMat", "pT", "pQty"]) $("#" + id).style.outline = "";
  if (!(x.material || x.material_family || familyFrom(S.fileName))) S.needs.add("mat");
  if (!(+x.thickness_mm > 0 || /\d(?:[.,]\d+)?\s*mm/i.test(S.fileName))) S.needs.add("t");
  if (!(+x.quantity > 0)) S.needs.add("qty");
  if (S.needs.has("mat")) { $("#pFam").style.outline = "2px solid #ff6b7d"; $("#pMat").style.outline = "2px solid #ff6b7d"; }
  if (S.needs.has("t")) $("#pT").style.outline = "2px solid #ff6b7d";
  if (S.needs.has("qty")) $("#pQty").style.outline = "2px solid #ff6b7d";
  if (S.needs.size) banner(B, "Not found in the file: " + [S.needs.has("mat") && "material", S.needs.has("t") && "thickness", S.needs.has("qty") && "quantity"].filter(Boolean).join(", ") + ". Enter them in the highlighted fields; until then the quote uses placeholder values.", "info");
}
function fillFields(x) {
  if (!x) return;
  const set = (id, v) => { if (v != null && v !== "") $("#" + id).value = v; };
  set("pName", x.part_name || (S.part && S.part.name)); set("pDwg", [x.drawing_number, x.revision ? "Rev " + x.revision : ""].filter(Boolean).join(" "));
  set("pMat", x.material);
  const fam = (x.material_family && MATERIALS[x.material_family]) ? x.material_family : familyFrom(x.material + " " + S.fileName);
  if (fam) $("#pFam").value = fam;
  if (+x.thickness_mm > 0) $("#pT").value = Math.min(30, Math.max(0.3, +x.thickness_mm));
  else { const m = S.fileName.match(/(\d+(?:[.,]\d+)?)\s*mm/i); if (m) $("#pT").value = m[1].replace(",", "."); }
  if (+x.quantity > 0) $("#pQty").value = Math.round(+x.quantity);
  const bends = (x.bends || []).reduce((s, b) => s + (Number.isFinite(+b.count) ? +b.count : 0), 0) || (S.part && S.part.bendLines) || 0;
  $("#pBends").value = bends;
  $("#conf").innerHTML = x.confidence ? '<span class="pill ' + (x.confidence === "high" ? "Verified" : x.confidence === "medium" ? "In-progress" : "Open") + '">AI confidence: ' + esc(x.confidence) + "</span>" : "";
  S.speedTouched = false; S.rateTouched = false; syncDefaults();
}

// ---------- computation ----------
function inputs() {
  const sh = SHEETS.find(s => s.id === $("#sheet").value) || SHEETS[1];
  const fam = $("#pFam").value, m = MATERIALS[fam], t = Math.min(30, Math.max(0.3, +$("#pT").value || 1));
  return { sh, fam, m, t, qty: Math.max(1, Math.round(+$("#pQty").value || 1)), bends: Math.max(0, +$("#pBends").value || 0),
    gap: Math.max(3, +$("#gap").value || 0), margin: Math.max(5, +$("#margin").value || 0), rot: $("#rot").value === "1",
    catSpeed: Math.max(0.05, +$("#speed").value || processLookup(fam, t, $("#gasSel").value).speed), factor: Math.min(1.5, Math.max(0.1, +$("#factor").value || JOB_FACTOR)),
    lookup: processLookup(fam, t, $("#gasSel").value), dwell: $("#dwell").value,
    rGasIn: $("#rGas").value === "" ? null : Math.max(0, +$("#rGas").value || 0),
    rMat: Math.max(0, +$("#rMat").value || 0), rMach: Math.max(0, +$("#rMach").value || 0), rSetup: Math.max(0, +$("#rSetup").value || 0), rBend: Math.max(0, +$("#rBend").value || 0), rBendSet: Math.max(0, +$("#rBendSet").value || 0), leadIn: Math.min(10, Math.max(0, $("#leadIn").value === "" ? 2 : +$("#leadIn").value || 0)), rFin: Math.max(0, +$("#rFin").value || 0),
    rMargin: Math.max(0, +$("#rMargin").value || 0), rVat: Math.max(0, +$("#rVat").value || 0), matMode: $("#matMode").value };
}
function inputsFull() { const I = inputs(); I.speed = I.catSpeed * I.factor * 1000; I.pierce = I.lookup.pierce; I.gas = I.lookup.gas; I.rGas = I.rGasIn != null ? I.rGasIn : (/N2/.test(I.gas) ? 250 : 60); return I; }
function recompute() {
  const p = S.part; if (!p) return;
  const I = inputsFull();
  $("#pW").value = p.width.toFixed(2); $("#pH").value = p.height.toFixed(2);
  const N = nest(p, { sheetW: I.sh.w, sheetH: I.sh.h, qty: I.qty, gap: I.gap, margin: I.margin, allowRotate: I.rot, maxSheets: 300 });
  const full = nest(p, { sheetW: I.sh.w, sheetH: I.sh.h, qty: 100000, gap: I.gap, margin: I.margin, allowRotate: I.rot, maxSheets: 1 });
  if (N.error) {
    S.result = null; banner(B, N.error);
    for (const id of ["kCut", "kTime", "kUtil", "kPrice"]) $("#" + id).textContent = "—";
    $("#kSheets").textContent = "not nestable"; $("#kTotal").textContent = "no quote"; $("#quoteSec").hidden = true;
    $("#nestSvg").innerHTML = '<div class="empty">' + esc(N.error) + "</div>"; $("#sheetPick").innerHTML = ""; drawPart(); return;
  }
  let secs = 0, travel = 0;
  if (N.sheets.length) {
    const first = sheetTime(p, N.sheets[0], { speedMmMin: I.speed, pierceS: I.pierce });
    const last = N.sheets.length > 1 ? sheetTime(p, N.sheets[N.sheets.length - 1], { speedMmMin: I.speed, pierceS: I.pierce }) : null;
    secs = first.seconds * (N.sheets.length - (last ? 1 : 0)) + (last ? last.seconds : 0);
    travel = first.travel;
  }
  const placed = Math.max(1, N.placed);
  // above 300 nested sheets the nest is truncated: count sheets analytically and scale time to the full quantity
  const nSheets = N.truncated ? Math.ceil(I.qty / Math.max(1, full.placed)) : N.sheets.length;
  // features without a readable position are not in the nest geometry: add their cutting + piercing time explicitly
  const missS = (p.missingLen || 0) / I.speed * 60 + (p.missingPierce || 0) * (I.pierce + 0.3);
  if (N.placed) secs += missS * N.placed;
  const tPart = N.placed ? secs / placed : p.cutLength / I.speed * 60 + p.pierces * (I.pierce + 0.3);
  const kgNet = p.netArea * I.t * I.m.density / 1e6;
  const kgNest = (p.width + I.gap) * (p.height + I.gap) * I.t * I.m.density / 1e6;
  const kgSheet = I.sh.w * I.sh.h * I.t * I.m.density / 1e6;
  const kgBilled = I.matMode === "sheets" && nSheets ? kgSheet * nSheets / I.qty : kgNest;
  if (N.truncated && N.placed) secs = tPart * I.qty;
  const c = { material: kgBilled * I.rMat, cutting: tPart / 3600 * I.rMach, gas: tPart / 3600 * I.rGas, bending: I.bends ? I.bends * I.rBend + I.rBendSet / I.qty : 0, finishing: I.rFin, setup: I.rSetup / I.qty };
  c.cost = c.material + c.cutting + c.gas + c.bending + c.finishing + c.setup;
  c.unit = c.cost * (1 + I.rMargin / 100);
  c.subtotal = c.unit * I.qty; c.vat = c.subtotal * I.rVat / 100; c.total = c.subtotal + c.vat;
  S.result = { nSheets, I, N, full, tPart, secs, kgNet, kgNest, kgBilled, kgSheet, c, travel };
  // KPIs
  $("#kCut").textContent = fmt(p.cutLength, 0) + " mm";
  $("#kPierce").textContent = p.pierces + " pierces · " + fmt(p.cutLength * I.qty / 1000, 1) + " m for " + I.qty + " pcs";
  $("#kTime").textContent = tPart >= 60 ? fmt(tPart / 60, 2) + " min" : fmt(tPart, 1) + " s";
  $("#kTimeS").textContent = "batch " + fmt(secs / 60, 1) + " min @ " + fmt(I.speed / 1000, 2) + " m/min (" + fmt(I.catSpeed, 2) + " × " + I.factor + ")";
  $("#kUtil").textContent = N.error ? "—" : fmt(N.utilisation * 100, 1) + " %";
  $("#kSheets").textContent = N.error ? N.error : nSheets + " sheet(s) " + I.sh.id + " · max " + full.placed + "/sheet (" + fmt(full.utilisation * 100, 1) + " %)";
  $("#kPrice").textContent = fmt(c.unit, 2) + " EGP";
  $("#kTotal").textContent = "total " + fmt(c.total, 0) + " EGP incl. VAT";
  if (N.error) banner(B, N.error); else if (N.truncated) banner(B, "Quantity needs more than 300 sheets; only the first 300 were nested.", "info");
  // geometry table
  const holes = p.holes.map(h => h.segs[0].t === "C" ? "Ø" + fmt(h.segs[0].r * 2, 2) : fmt(h.bbox.w, 1) + "×" + fmt(h.bbox.h, 1));
  const counts = {}; holes.forEach(x => (counts[x] = (counts[x] || 0) + 1));
  $("#geoTbl").innerHTML = '<tr><th>Property</th><th class="num">Value</th><th>Basis</th></tr>' + [
    ["Bounding box", fmt(p.width, 2) + " × " + fmt(p.height, 2) + " mm", S.kind === "dxf" ? "DXF (exact)" : "AI-read dimensions"],
    ["Inner cuts", Object.entries(counts).map(([k, v]) => v + "× " + k).join(", ") || "none", ""],
    ["Cut length / part", fmt(p.cutLength, 1) + " mm", "outer + inner contours"],
    ["Pierces / part", p.pierces, "one per contour"],
    ["Net area", fmt(p.netArea / 100, 2) + " cm²", "outer − holes"],
    ["Net weight / part", fmt(kgNet, 3) + " kg", "ρ = " + I.m.density + " g/cm³, t = " + I.t + " mm"],
    ["Billed material / part", fmt(kgBilled, 3) + " kg", I.matMode === "sheets" ? "full sheets ÷ qty" : "bounding box + gap"],
    ["Cutting speed", fmt(I.catSpeed, 2) + " × " + I.factor + " = " + fmt(I.speed / 1000, 2) + " m/min", "generic fiber-laser catalogue × job factor, " + I.gas],
    ["Pierce time", fmt(I.pierce, 2) + " s", "low-confidence estimate"],
  ].map(r => "<tr><td>" + r[0] + '</td><td class="num">' + esc(r[1]) + '</td><td class="small muted">' + r[2] + "</td></tr>").join("");
  $("#geoWarn").innerHTML = p.warnings.length ? '<div class="warnbox">' + p.warnings.map(esc).join("<br>") + "</div>" : '<div class="okbox">Geometry closed and consistent' + (S.kind === "dxf" ? " (measured from DXF)." : " (reconstructed from AI-read dimensions).") + "</div>";
  const minHoleFactor = I.fam === "mild_steel" || I.fam === "galvanized" ? 1 : 1.5;
  const procW = I.lookup.warnings.slice();
  if (isFinite(p.smallestFeature) && p.smallestFeature < minHoleFactor * I.t) procW.push("Smallest inner feature " + fmt(p.smallestFeature, 2) + " mm is below " + minHoleFactor + " × thickness: check laser feasibility (pierce/lead-in may damage the part).");
  S.partial = !!p.missingPierce;
  if (S.partial) procW.unshift("PARTIAL GEOMETRY: " + p.missingPierce + " of " + p.pierces + " contours have no readable position (counted from the AI data, not drawn). Their length and pierces are estimated in the time and price, but they are NOT in the nest view and G-code is BLOCKED. Upload the DXF for an exact quote and program.");
  if (S.needs.size) procW.unshift("PLACEHOLDER INPUTS: " + [S.needs.has("mat") && "material", S.needs.has("t") && "thickness", S.needs.has("qty") && "quantity"].filter(Boolean).join(", ") + " not found in the file and not yet confirmed. Do not use this quote until you enter them.");
  if (I.lookup.outOfRange && !S.speedTouched) procW.unshift("NOT QUOTABLE AS-IS: no table data for this thickness/gas. Enter a measured catalogue speed before using this quote.");
  I.lookup = { ...I.lookup, warnings: procW };
  $("#procWarn").innerHTML = I.lookup.warnings.length ? '<div class="warnbox">' + I.lookup.warnings.map(esc).join("<br>") + "</div>" : "";
  drawPart(); 
  $("#sheetPick").innerHTML = N.sheets.map((s, i) => '<option value="' + i + '">' + (i + 1) + " / " + N.sheets.length + " (" + s.placements.length + " pcs)</option>").join("");
  drawNest(); drawGcode(); renderQuote();
}

// ---------- drawing ----------
function drawPart() {
  const p = S.part, pad = Math.max(p.width, p.height) * 0.08 + 6, W = p.width + 2 * pad, H = p.height + 2 * pad;
  const Y = y => p.height - y + pad, X = x => x + pad;
  const shift = c => contourPath(c, Y, X);
  const sw = Math.max(p.width, p.height) / 300;
  let s = '<svg viewBox="0 0 ' + W.toFixed(1) + " " + H.toFixed(1) + '" xmlns="http://www.w3.org/2000/svg">';
  s += '<path d="' + shift(p.outer) + p.holes.map(shift).join("") + '" fill="rgba(102,200,255,0.14)" fill-rule="evenodd" stroke="none"/>';
  s += '<path d="' + shift(p.outer) + '" fill="none" stroke="#66c8ff" stroke-width="' + sw * 1.6 + '"/>';
  s += p.holes.concat(p.extra).map(h => '<path d="' + shift(h) + '" fill="none" stroke="#ff6b7d" stroke-width="' + sw * 1.3 + '"/>').join("");
  for (const c of [...p.holes, p.outer]) { const s0 = c.segs[0]; const pt = s0.t === "C" ? [s0.c[0] + s0.r, s0.c[1]] : s0.a; s += '<circle cx="' + X(pt[0]) + '" cy="' + Y(pt[1]) + '" r="' + sw * 2.5 + '" fill="#3ee5a0"/>'; }
  const fs = Math.max(p.width, p.height) / 28;
  s += '<text x="' + X(p.width / 2) + '" y="' + (H - pad * 0.25) + '" font-size="' + fs + '" text-anchor="middle" fill="#a6c4e8">' + fmt(p.width, 2) + ' mm</text>';
  s += '<text x="' + (pad * 0.55) + '" y="' + Y(p.height / 2) + '" font-size="' + fs + '" text-anchor="middle" fill="#a6c4e8" transform="rotate(-90 ' + (pad * 0.55) + " " + Y(p.height / 2) + ')">' + fmt(p.height, 2) + " mm</text>";
  $("#partSvg").innerHTML = s + "</svg>";
}
function drawNest() {
  const R = S.result; if (!R || !R.N.sheets.length) { $("#nestSvg").innerHTML = '<div class="empty">' + esc(R && R.N.error || "Nothing nested") + "</div>"; return; }
  const i = +$("#sheetPick").value || 0, sh = R.N.sheets[i], { w, h } = R.I.sh, p = S.part;
  const Y = y => h - y;
  let s = '<svg viewBox="-20 -20 ' + (w + 40) + " " + (h + 40) + '" xmlns="http://www.w3.org/2000/svg">';
  s += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="#091428" stroke="rgba(168,205,255,0.45)" stroke-width="' + (w / 600) + '"/>';
  s += '<rect x="' + R.I.margin + '" y="' + R.I.margin + '" width="' + (w - 2 * R.I.margin) + '" height="' + (h - 2 * R.I.margin) + '" fill="none" stroke="rgba(168,205,255,0.25)" stroke-dasharray="' + w / 150 + '" stroke-width="' + w / 1200 + '"/>';
  let d = "";
  for (const pl of sh.placements) for (const c of placedContours(p, pl)) d += contourPath(c, Y);
  s += '<path d="' + d + '" fill="rgba(102,200,255,0.22)" fill-rule="evenodd" stroke="#66c8ff" stroke-width="' + (w / 900) + '"/>';
  s += '<text x="' + w / 2 + '" y="' + (h + 16) + '" font-size="' + w / 60 + '" text-anchor="middle" fill="#a6c4e8">' + w + " × " + h + " mm · " + sh.placements.length + " parts · utilisation " + fmt(sh.utilisation * 100, 1) + " %</text>";
  $("#nestSvg").innerHTML = s + "</svg>";
  $("#nestInfo").textContent = R.N.placed + " parts on " + R.N.sheets.length + " sheet(s) · overall utilisation " + fmt(R.N.utilisation * 100, 1) + " % · scrap " + fmt(100 - R.N.utilisation * 100, 1) + " %";
}
function gcodeGroups(R) {
  const mode = $("#gMode").value;
  if (mode === "all" && R.N.sheets.length) return { groups: R.N.sheets.map(s => s.placements), mode };
  if (mode === "sheet" && R.N.sheets.length) return { groups: [R.N.sheets[+$("#sheetPick").value || 0].placements], mode };
  return { groups: [[{ x: 0, y: 0, rot: 0 }]], mode: "part" };
}
function gcodeOpts(R, extra = {}) {
  return { feed: R.I.catSpeed * 1000, dwell: R.I.dwell, pierceS: R.I.pierce, leadIn: R.I.leadIn, title: ($("#pName").value || "PART") + " " + ($("#pDwg").value || ""), material: $("#pMat").value || MATERIALS[R.I.fam].label, thickness: R.I.t,
    note: R.N.truncated ? "NEST TRUNCATED AT " + R.N.sheets.length + " SHEETS, " + R.N.placed + " OF " + R.I.qty + " PARTS PROGRAMMED" : "", ...extra };
}
function drawGcode() {
  const R = S.result; if (!R) return;
  const blocked = S.partial;
  $("#gDl").disabled = blocked; $("#gCopy").disabled = blocked;
  if (blocked) { S.gcodeFull = null; S.gcode = null; $("#gcode").textContent = "G-CODE BLOCKED: " + S.part.missingPierce + " of " + S.part.pierces + " contours have no readable position in this drawing (the AI could not give coordinates for them), so a program would silently omit features.\nUpload the DXF of the part for an exact, complete program."; return; }
  const { groups } = gcodeGroups(R);
  S.gcodeFull = () => gcode(S.part, groups, gcodeOpts(R));
  // preview: first sheet only (the download/copy contains every sheet)
  const prev = gcode(S.part, groups.slice(0, 1), gcodeOpts(R)), lines = prev.split("\n");
  S.gcode = prev;
  const total = groups.reduce((s, g) => s + g.length, 0);
  $("#gcode").textContent = (groups.length > 1 ? "(PREVIEW: sheet 1 of " + groups.length + "; the download contains all " + total + " parts on " + groups.length + " sheets)\n" : "") + (lines.length > 1200 ? lines.slice(0, 1200).join("\n") + "\n(... " + (lines.length - 1200) + " more lines in the download ...)" : prev);
}
$("#gDl").addEventListener("click", () => { if (!S.gcodeFull || S.partial) return; if (S.kind !== "dxf" && !confirm("This program was built from AI-read dimensions (not exact CAD). Verify every dimension and simulate before use. Download anyway?")) return; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([S.gcodeFull()], { type: "text/plain" })); a.download = (($("#pName").value || "part").replace(/\W+/g, "_")) + ".nc"; a.click(); });
$("#gCopy").addEventListener("click", () => S.gcodeFull && !S.partial && navigator.clipboard.writeText(S.gcodeFull()).then(() => banner(B, "G-code copied.", "ok")));

// ---------- AI panel ----------
function renderAI() {
  const x = S.ex; if (!x) return;
  const row = (k, v) => v == null || v === "" || (Array.isArray(v) && !v.length) ? "" : "<tr><td>" + k + "</td><td>" + v + "</td></tr>";
  let h = '<div class="tbl-wrap"><table>' +
    row("Part", esc(x.part_name)) + row("Drawing / rev", esc([x.drawing_number, x.revision].filter(Boolean).join(" rev "))) + row("Material", esc(x.material)) +
    row("Thickness", x.thickness_mm != null ? esc(x.thickness_mm) + " mm" : "") + row("Quantity", esc(x.quantity)) +
    row("Overall size", x.overall_width_mm ? esc(x.overall_width_mm) + " × " + esc(x.overall_height_mm) + " mm" : "") +
    row("Holes", (x.holes || []).map(o => esc(o.count) + "× Ø" + esc(o.diameter_mm) + (o.tolerance ? " (" + esc(o.tolerance) + ")" : "") + (Array.isArray(o.centers) ? ' <span class="muted small">@ ' + o.centers.filter(Array.isArray).map(c => "(" + c.map(v => esc(fmt(+v, 1))).join(", ") + ")").join(" ") + "</span>" : "")).join("<br>")) +
    row("Slots", (x.slots || []).map(o => esc(o.count) + "× " + esc(o.length_mm) + " × " + esc(o.width_mm)).join("<br>")) +
    row("Cut-outs", (x.cutouts || []).map(o => esc(o.count) + "× " + esc(o.shape) + " " + esc(o.width_mm || "") + (o.height_mm ? " × " + esc(o.height_mm) : "")).join("<br>")) +
    row("Bends", (x.bends || []).map(o => esc(o.count) + "× " + esc(o.angle_deg ?? "?") + "° R" + esc(o.inner_radius_mm ?? "?")).join("<br>")) +
    row("GD&amp;T", (x.gdt || []).map(g => "<strong>" + esc(g.characteristic) + "</strong> " + esc(g.tolerance) + (g.datums ? " | " + esc(g.datums) : "") + (g.feature ? ' <span class="muted small">(' + esc(g.feature) + ")</span>" : "")).join("<br>")) +
    row("General tolerance", esc(x.general_tolerance)) + row("Finish", esc([x.finish_coating, x.surface_finish].filter(Boolean).join(" · "))) +
    row("Key dimensions", (x.dimensions || []).slice(0, 14).map(d => esc(d.feature) + ": <strong>" + esc(d.value) + "</strong>" + (d.tolerance ? " " + esc(d.tolerance) : "")).join("<br>")) +
    row("Notes", (x.notes || []).map(esc).join("<br>")) + row("Process hints", (x.process_hints || []).map(esc).join("<br>")) + "</table></div>";
  if ((x.warnings || []).length) h += '<div class="warnbox"><strong>AI flagged:</strong><br>' + x.warnings.map(esc).join("<br>") + "</div>";
  $("#aiOut").innerHTML = h;
  const m = S.meta || {};
  if (m.skipped) { $("#aiMeta").textContent = "AI not called: this DXF has no title text to read."; return; }
  $("#aiMeta").textContent = "AI: " + (m.provider || "Interfaze") + " · model " + (m.model || "?") + " · " + fmt((m.ms || 0) / 1000, 1) + " s · request " + (m.requestId || "") + (m.usage ? " · " + m.usage.total_tokens + " tokens" : "");
}

// ---------- quote ----------
function renderQuote() {
  const R = S.result; if (!R) return; const { I, c } = R, p = S.part;
  $("#quoteSec").hidden = false; $("#printQ").disabled = S.partial;
  const qn = S.qn || (S.qn = "Q-" + today().replace(/-/g, "") + "-" + Math.floor(1000 + Math.random() * 9000));
  const line = (d, basis, unit) => "<tr><td>" + d + '</td><td class="small muted">' + basis + '</td><td class="num">' + fmt(unit, 2) + '</td><td class="num">' + fmt(unit * I.qty, 2) + "</td></tr>";
  $("#quote").innerHTML =
    (S.partial ? '<div class="warnbox"><strong>PARTIAL ESTIMATE – NOT A QUOTATION.</strong> ' + p.missingPierce + " of " + p.pierces + " contours have no readable position, so their cut length and pierces are estimated from the AI-read counts. Upload the DXF for an exact quote; printing is disabled.</div>" : "") +
    (S.needs.size ? '<div class="warnbox"><strong>PLACEHOLDER INPUTS.</strong> Material, thickness or quantity were not found in the file; confirm them before using this quote.</div>' : "") +
    '<div class="grid2" style="margin-bottom:8px"><div><strong>' + (S.partial ? "Estimate " : "Quotation ") + qn + "</strong><br>Date: " + today() + " · Valid until " + addDays(today(), 15) + "<br>Customer: " + esc($("#cust").value || "—") + "</div>" +
    "<div><strong>" + esc($("#pName").value || p.name) + "</strong> " + esc($("#pDwg").value) + "<br>" + esc($("#pMat").value || I.m.label) + " · t = " + I.t + " mm · " + fmt(p.width, 1) + " × " + fmt(p.height, 1) + " mm<br>Quantity: <strong>" + I.qty + " pcs</strong> · net " + fmt(R.kgNet, 3) + " kg/pc</div></div>" +
    '<div class="tbl-wrap"><table><tr><th>Item</th><th>Basis</th><th class="num">Per part (EGP)</th><th class="num">Total (EGP)</th></tr>' +
    line("Material", fmt(R.kgBilled, 3) + " kg × " + fmt(I.rMat, 2) + " EGP/kg (" + (I.matMode === "sheets" ? R.nSheets + " full sheet(s)" : "nested area") + ")", c.material) +
    line("Laser cutting", fmt(R.tPart, 1) + " s × " + fmt(I.rMach, 0) + " EGP/h · " + fmt(p.cutLength, 0) + " mm, " + p.pierces + " pierces", c.cutting) +
    line("Assist gas (" + esc(I.gas) + ")", fmt(R.tPart, 1) + " s × " + fmt(I.rGas, 0) + " EGP/h", c.gas) +
    (I.bends ? line("Bending", I.bends + " hits × " + fmt(I.rBend, 2) + " EGP + " + fmt(I.rBendSet, 0) + " EGP setup ÷ " + I.qty + " pcs", c.bending) : "") +
    (I.rFin ? line("Finishing", "per part", c.finishing) : "") +
    line("Setup & programming", fmt(I.rSetup, 0) + " EGP ÷ " + I.qty + " pcs", c.setup) +
    line("Margin", I.rMargin + " %", c.unit - c.cost) +
    '<tr><th colspan="2">Unit price (excl. VAT)</th><th class="num">' + fmt(c.unit, 2) + '</th><th class="num">' + fmt(c.subtotal, 2) + "</th></tr>" +
    '<tr><td colspan="3">VAT ' + I.rVat + ' %</td><td class="num">' + fmt(c.vat, 2) + "</td></tr>" +
    '<tr><th colspan="3">Total (EGP)</th><th class="num">' + fmt(c.total, 2) + "</th></tr></table></div>" +
    '<p class="small muted">Basis: ' + I.m.label + ", " + I.gas + " cutting at " + fmt(I.speed / 1000, 2) + " m/min effective (generic 3 kW fiber-laser table × " + I.factor + " job factor), pierce " + fmt(I.pierce, 2) + " s; nest " + R.nSheets + " × " + I.sh.id + " mm sheet(s), utilisation " + fmt(R.N.utilisation * 100, 1) + " %. Estimated machine time for the batch " + fmt(R.secs / 60, 1) + " min. Material prices are treated as net of VAT (VAT is added once on the sale total; check VAT status of your supplier price). Prices are estimates from editable rates; final price subject to drawing review, material availability and first-article approval.</p>";
}
$("#printQ").addEventListener("click", () => { document.body.dataset.print = "quote"; window.print(); });
window.addEventListener("afterprint", () => delete document.body.dataset.print);
