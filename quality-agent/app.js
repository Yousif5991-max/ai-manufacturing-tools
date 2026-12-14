import { $, $$, esc, fmt, banner, postJSON, readAsText, imageToDataURL, setBusy, today, addDays } from "/assets/common.js";
import { SAMPLES } from "./samples.js";

const B = $("#banner");
const KEY = "qa_capa_tracker_v1";
const S = { csv: null, stats: null, photo: null, report: null, meta: null, input: null, currentId: null };
$("#date").value = today();

// ---------- CSV + statistics ----------
function parseCSV(text) {
  const lines = text.replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const sep = [",", ";", "\t"].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const rows = lines.map(l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, "")));
  const hasHeader = rows[0].some(c => c !== "" && isNaN(+c.replace(",", ".")));
  const header = hasHeader ? rows[0] : rows[0].map((_, i) => "col" + (i + 1));
  const body = hasHeader ? rows.slice(1) : rows;
  const cols = header.map((h, i) => ({ name: h, values: body.map(r => +String(r[i] ?? "").replace(",", ".")).filter(v => isFinite(v) && String(v) !== "") }));
  return cols.filter(c => c.values.length >= 2 && c.values.length >= body.length * 0.8);
}
export function stats(v, lsl, usl) {
  const n = v.length, mean = v.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
  // short-term sigma from average moving range (I-MR), d2 = 1.128
  let mr = 0; for (let i = 1; i < n; i++) mr += Math.abs(v[i] - v[i - 1]); mr /= (n - 1);
  const sw = mr / 1.128;
  const o = { n, mean, sd, sigma_within: sw, min: Math.min(...v), max: Math.max(...v) };
  const hasL = isFinite(lsl), hasU = isFinite(usl);
  if (hasL || hasU) {
    o.out_of_spec = v.filter(x => (hasL && x < lsl) || (hasU && x > usl)).length;
    o.pct_out = 100 * o.out_of_spec / n;
    if (hasL && hasU) { o.Cp = (usl - lsl) / (6 * sw); o.Pp = (usl - lsl) / (6 * sd); }
    const k = [hasU ? (usl - mean) / (3 * sw) : Infinity, hasL ? (mean - lsl) / (3 * sw) : Infinity];
    o.Cpk = Math.min(...k);
    o.Ppk = Math.min(hasU ? (usl - mean) / (3 * sd) : Infinity, hasL ? (mean - lsl) / (3 * sd) : Infinity);
  }
  // simple trend check: first half vs second half mean
  const h = Math.floor(n / 2), m1 = v.slice(0, h).reduce((s, x) => s + x, 0) / h, m2 = v.slice(h).reduce((s, x) => s + x, 0) / (n - h);
  o.first_half_mean = m1; o.second_half_mean = m2; o.shift_between_halves = m2 - m1;
  return o;
}
function runChart(v, lsl, usl, st) {
  const W = 520, H = 170, pl = 38, pr = 8, pt = 10, pb = 20;
  const lo = Math.min(st.min, isFinite(lsl) ? lsl : Infinity), hi = Math.max(st.max, isFinite(usl) ? usl : -Infinity);
  const pad = (hi - lo) * 0.1 || 1, y0 = lo - pad, y1 = hi + pad;
  const X = i => pl + i * (W - pl - pr) / Math.max(1, v.length - 1), Y = y => pt + (y1 - y) * (H - pt - pb) / (y1 - y0);
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto">';
  const hl = (y, c, t) => isFinite(y) ? '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + Y(y) + '" y2="' + Y(y) + '" stroke="' + c + '" stroke-dasharray="4 3"/><text x="2" y="' + (Y(y) + 4) + '" font-size="9" fill="' + c + '">' + t + "</text>" : "";
  s += hl(usl, "#ff6b7d", "USL") + hl(lsl, "#ff6b7d", "LSL") + hl(st.mean, "#9cb8de", "mean");
  s += '<polyline fill="none" stroke="#66c8ff" stroke-width="1.5" points="' + v.map((y, i) => X(i).toFixed(1) + "," + Y(y).toFixed(1)).join(" ") + '"/>';
  s += v.map((y, i) => '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(y).toFixed(1) + '" r="2.4" fill="' + ((isFinite(usl) && y > usl) || (isFinite(lsl) && y < lsl) ? "#ff6b7d" : "#66c8ff") + '"/>').join("");
  return s + "</svg>";
}
function refreshStats() {
  if (!S.csv || !S.csv.length) { $("#stats").innerHTML = ""; S.stats = null; return; }
  const col = S.csv[+$("#csvCol").value || 0];
  const lsl = parseFloat($("#lsl").value), usl = parseFloat($("#usl").value), nom = parseFloat($("#nom").value);
  const st = stats(col.values, lsl, usl);
  S.stats = { column: col.name, LSL: isFinite(lsl) ? lsl : null, nominal: isFinite(nom) ? nom : null, USL: isFinite(usl) ? usl : null,
    ...Object.fromEntries(Object.entries(st).map(([k, v]) => [k, typeof v === "number" ? +v.toFixed(4) : v])) , values_preview: col.values.slice(0, 60) };
  const cap = st.Cpk != null ? '<span class="pill ' + (st.Cpk >= 1.33 ? "Verified" : st.Cpk >= 1 ? "In-progress" : "Open") + '">Cpk ' + fmt(st.Cpk, 2) + "</span>" : "";
  $("#stats").innerHTML = '<div style="margin-top:8px">' + runChart(col.values, lsl, usl, st) + "</div>" +
    '<table><tr><th>n</th><th class="num">Mean</th><th class="num">σ (overall)</th><th class="num">Min / Max</th><th class="num">Out of spec</th><th class="num">Cp / Cpk</th></tr><tr><td>' + esc(st.n) + '</td><td class="num">' + fmt(st.mean, 3) + '</td><td class="num">' + fmt(st.sd, 4) + '</td><td class="num">' + fmt(st.min, 3) + " / " + fmt(st.max, 3) + '</td><td class="num">' + (st.out_of_spec != null ? st.out_of_spec + " (" + fmt(st.pct_out, 1) + "%)" : "—") + '</td><td class="num">' + (st.Cp != null ? fmt(st.Cp, 2) + " / " : "") + (st.Cpk != null ? fmt(st.Cpk, 2) : "—") + "</td></tr></table>" +
    '<div class="small muted">' + cap + " Cp/Cpk use σ within (moving range / 1.128); Pp/Ppk use overall σ. Shift between halves: " + fmt(st.shift_between_halves, 4) + "</div>";
}
async function loadCSVText(text, name, pick) {
  S.csv = parseCSV(text);
  if (!S.csv || !S.csv.length) { banner(B, "No numeric column found in " + name); return; }
  $("#csvCol").innerHTML = S.csv.map((c, i) => '<option value="' + i + '">' + esc(c.name) + " (" + c.values.length + ")</option>").join("");
  const idx = pick ? S.csv.findIndex(c => c.name === pick) : S.csv.length - 1;
  $("#csvCol").value = String(Math.max(0, idx));
  refreshStats();
}
$("#csv").addEventListener("change", async e => { const f = e.target.files[0]; if (f) loadCSVText(await readAsText(f), f.name); });
for (const id of ["csvCol", "lsl", "usl", "nom"]) $("#" + id).addEventListener("input", refreshStats);
$("#photo").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) { S.photo = null; $("#photoPrev").innerHTML = ""; return; }
  S.photo = await imageToDataURL(f, 1400, 0.82);
  $("#photoPrev").innerHTML = '<img src="' + S.photo + '" alt="defect photo" style="max-width:100%;border-radius:10px;margin-top:8px;border:1px solid var(--line)">';
});

// ---------- samples ----------
$$("[data-sample]").forEach(b => b.addEventListener("click", async () => {
  const s = SAMPLES[+b.dataset.sample];
  $("#part").value = s.part; $("#process").value = s.process; $("#machine").value = s.machine; $("#source").value = s.source; $("#qty").value = s.qty;
  $("#ncr").value = s.ncr; $("#meas").value = s.meas; $("#lsl").value = s.lsl; $("#nom").value = s.nom; $("#usl").value = s.usl;
  const t = await (await fetch(s.csv)).text(); await loadCSVText(t, s.csv, s.col);
  banner(B, "Sample loaded with " + s.csv.split("/").pop() + ". Press “Run 8D analysis with AI”.", "info");
}));
$("#clear").addEventListener("click", () => { for (const id of ["part", "machine", "qty", "ncr", "meas", "lsl", "nom", "usl"]) $("#" + id).value = ""; S.csv = null; S.photo = null; $("#csv").value = ""; $("#photo").value = ""; $("#photoPrev").innerHTML = ""; $("#csvCol").innerHTML = ""; refreshStats(); banner(B, ""); });

// ---------- run ----------
$("#go").addEventListener("click", async () => {
  const input = { part: $("#part").value, process: $("#process").value, machine: $("#machine").value, source: $("#source").value, qty: $("#qty").value, date: $("#date").value, ncr: $("#ncr").value, measurements: $("#meas").value, stats: S.stats ? { ...S.stats } : null, image: S.photo };
  if (input.ncr.trim().length < 15) return banner(B, "Please describe the nonconformance first (or load a sample).");
  const btn = $("#go"); setBusy(btn, true, "Analysing…"); banner(B, "");
  $("#empty").hidden = true; $("#reportSec").hidden = true; $("#loading").hidden = false;
  try {
    const j = await postJSON("/api/quality", input);
    S.report = j.report; S.meta = j.meta; S.input = { ...input, image: undefined }; S.currentId = null;
    renderReport();
  } catch (e) { banner(B, "Analysis failed: " + e.message); if (!S.report) $("#empty").hidden = false; else $("#reportSec").hidden = false; }
  finally { $("#loading").hidden = true; setBusy(btn, false); }
});

// ---------- report ----------
const arr = v => (Array.isArray(v) ? v : v ? [v] : []);
function fishbone(ish, effect) {
  const cats = ["Man", "Machine", "Method", "Material", "Measurement", "Environment"];
  const W = 1000, H = 440, sy = H / 2, x0 = 30, x1 = 760;
  let s = '<svg class="fishbone" viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI,Arial" font-size="12">';
  s += '<line x1="' + x0 + '" y1="' + sy + '" x2="' + x1 + '" y2="' + sy + '" stroke="#66c8ff" stroke-width="3"/>';
  s += '<rect x="' + x1 + '" y="' + (sy - 50) + '" width="' + (W - x1 - 10) + '" height="100" rx="10" fill="#66c8ff"/>';
  const words = String(effect || "Problem").split(/\s+/); const lines = []; let cur = "";
  for (const w of words) { if ((cur + " " + w).length > 30) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); } lines.push(cur);
  lines.slice(0, 5).forEach((l, i) => (s += '<text x="' + (x1 + 12) + '" y="' + (sy - 30 + i * 16 + (5 - Math.min(5, lines.length)) * 8) + '" fill="#fff" font-weight="600">' + esc(l) + "</text>"));
  cats.forEach((c, i) => {
    const top = i < 3, col = i % 3, bx = 150 + col * 220, ex = bx + 110, ey = top ? 40 : H - 40;
    s += '<line x1="' + bx + '" y1="' + ey + '" x2="' + ex + '" y2="' + sy + '" stroke="#9cb8de" stroke-width="2"/>';
    s += '<text x="' + (bx - 30) + '" y="' + (top ? ey - 12 : ey + 22) + '" font-weight="700" fill="#66c8ff" font-size="13">' + c + "</text>";
    arr(ish && ish[c]).slice(0, 4).forEach((k, j) => {
      const f = (j + 1) / 5, px = bx + (ex - bx) * f, py = ey + (sy - ey) * f;
      const color = k.likelihood === "likely" ? "#ff6b7d" : k.likelihood === "possible" ? "#ffbe5c" : "#7e95b8";
      const t = String(k.cause || k).slice(0, 34) + (String(k.cause || k).length > 34 ? "…" : "");
      s += '<line x1="' + (px - 125) + '" y1="' + py + '" x2="' + px + '" y2="' + py + '" stroke="' + color + '" stroke-width="1"/>';
      s += '<text x="' + (px - 125) + '" y="' + (py - 3) + '" fill="' + color + '" font-size="10.5">' + esc(t) + "</text>";
    });
  });
  return s + "</svg>";
}
function actionsFrom(r) {
  const out = [];
  arr(r.d3_containment).forEach(a => out.push({ type: "Containment", action: a.action, owner: a.owner, due_days: a.due_days, verification: a.verification }));
  arr(r.d5_corrective_actions).forEach(a => out.push({ type: "Corrective (" + (a.addresses || "occurrence") + ")", action: a.action, owner: a.owner, due_days: a.due_days, verification: a.verification }));
  arr(r.d7_preventive_actions).forEach(a => out.push({ type: "Preventive · " + (a.type || ""), action: a.action, owner: a.owner, due_days: a.due_days, verification: "" }));
  return out;
}
function renderReport() {
  const r = S.report, el = $("#reportSec"), d2 = r.d2_problem || {}, d4 = r.d4_root_cause || {}, p = r.pfmea || {}, m = S.meta || {};
  const base = (S.input && S.input.date) || today();
  const li = xs => "<ul>" + arr(xs).map(x => "<li>" + esc(x) + "</li>").join("") + "</ul>";
  const tbl = (rows, cols) => '<div class="tbl-wrap"><table><tr>' + cols.map(c => "<th>" + c[0] + "</th>").join("") + "</tr>" + arr(rows).map(x => "<tr>" + cols.map(c => "<td>" + c[1](x) + "</td>").join("") + "</tr>").join("") + "</table></div>";
  const due = x => esc(addDays(base, x.due_days)) + ' <span class="muted small">(+' + esc(x.due_days) + "d)</span>";
  const sevCls = r.severity_class === "Critical" ? "bad" : r.severity_class === "Major" ? "warn" : "ok";
  let h = '<div class="btns no-print" style="justify-content:flex-end;margin-bottom:8px"><button class="primary" id="saveCapa" type="button">' + (S.currentId ? "Saved ✓ (update)" : "Save to CAPA tracker") + '</button><button id="printR" type="button">Print / Save PDF</button><button class="ghost" id="dlJson" type="button">Download JSON</button></div>';
  h += '<span class="badge ' + sevCls + '">' + esc(r.severity_class || "") + "</span> <span class=\"badge\">8D report</span>";
  h += '<h3 style="font-size:1.35rem;margin:8px 0 4px">' + esc(r.title || "8D Report") + "</h3><p style=\"margin:0 0 6px\">" + esc(r.summary) + "</p>";
  h += '<p class="small muted" style="margin:0">' + esc(S.input.part) + " · " + esc(S.input.process) + " · " + esc(S.input.machine) + " · found " + esc(base) + " (" + esc(S.input.source) + ")</p>";
  h += '<section class="kpis" style="margin-top:12px"><div class="card kpi"><h2>RPN now</h2><div class="v" style="color:var(--bad)">' + esc(p.rpn) + '</div><div class="s">S' + esc(p.severity) + " × O" + esc(p.occurrence) + " × D" + esc(p.detection) + ' · AP ' + esc(p.action_priority) + '</div></div><div class="card kpi"><h2>RPN after</h2><div class="v" style="color:var(--ok)">' + esc(p.revised_rpn) + '</div><div class="s">S' + esc(p.revised_severity) + " × O" + esc(p.revised_occurrence) + " × D" + esc(p.revised_detection) + '</div></div><div class="card kpi"><h2>Actions</h2><div class="v">' + actionsFrom(r).length + '</div><div class="s">containment · corrective · preventive</div></div><div class="card kpi"><h2>Root-cause confidence</h2><div class="v">' + esc(d4.confidence || "—") + '</div><div class="s">verify before closing D4</div></div></section>';
  if (arr(r.assumptions).length) h += '<div class="warnbox"><strong>Assumptions made by the AI:</strong>' + li(r.assumptions) + "</div>";
  h += '<div class="d-sec"><h3><span class="dn">D1</span>Team</h3>' + tbl(r.d1_team, [["Role", x => "<strong>" + esc(x.role) + "</strong>"], ["Responsibility", x => esc(x.responsibility)]]) + "</div>";
  h += '<div class="d-sec"><h3><span class="dn">D2</span>Problem description</h3><p><strong>' + esc(d2.statement) + '</strong></p><div class="tbl-wrap"><table>' + [["What", d2.what], ["Where", d2.where], ["When", d2.when], ["Who", d2.who], ["How detected", d2.how_detected], ["How many", d2.how_many], ["Is / is not", d2.is_not]].map(([k, v]) => "<tr><th style=\"width:150px\">" + k + "</th><td>" + esc(v) + "</td></tr>").join("") + "</table></div>";
  if (S.input.stats) { const st = S.input.stats; h += '<p class="small"><strong>Data (' + esc(st.column) + "):</strong> n=" + esc(st.n) + ", mean " + fmt(st.mean, 3) + ", σ " + fmt(st.sd, 4) + ", range " + fmt(st.min, 3) + "–" + fmt(st.max, 3) + (st.out_of_spec != null ? ", out of spec " + esc(st.out_of_spec) + " (" + fmt(st.pct_out, 1) + "%)" : "") + (st.Cpk != null ? ", Cpk " + fmt(st.Cpk, 2) : "") + "</p>"; }
  if (r.measurement_insight) h += '<p class="small"><strong>Measurement insight:</strong> ' + esc(r.measurement_insight) + "</p>";
  h += "</div>";
  h += '<div class="d-sec"><h3><span class="dn">D3</span>Containment</h3>' + tbl(r.d3_containment, [["Action", x => esc(x.action)], ["Owner", x => esc(x.owner)], ["Due", due], ["Verification", x => esc(x.verification)]]) + "</div>";
  h += '<div class="d-sec"><h3><span class="dn">D4</span>Root cause analysis</h3>' + fishbone(d4.ishikawa, d2.statement || r.title) +
    '<div class="small muted" style="margin:4px 0 8px"><span class="pill likely">likely</span> <span class="pill possible">possible</span> <span class="pill unlikely">unlikely</span></div>' +
    '<div class="tbl-wrap"><table><tr><th>6M</th><th>Cause</th><th>Likelihood</th><th>Evidence</th></tr>' + ["Man", "Machine", "Method", "Material", "Measurement", "Environment"].map(c => arr(d4.ishikawa && d4.ishikawa[c]).map(k => "<tr><td>" + c + "</td><td>" + esc(k.cause) + '</td><td><span class="pill ' + esc(k.likelihood) + '">' + esc(k.likelihood) + "</span></td><td class=\"small\">" + esc(k.evidence) + "</td></tr>").join("")).join("") + "</table></div>" +
    '<div class="grid2" style="margin-top:12px"><div><h3>5 Why · occurrence</h3><ol class="whys">' + arr(d4.five_why_occurrence).map(x => "<li>" + esc(x) + "</li>").join("") + '</ol><div class="okbox"><strong>Root cause (occurrence):</strong> ' + esc(d4.root_cause_occurrence) + '</div></div><div><h3>5 Why · escape</h3><ol class="whys">' + arr(d4.five_why_escape).map(x => "<li>" + esc(x) + "</li>").join("") + '</ol><div class="okbox"><strong>Root cause (escape):</strong> ' + esc(d4.root_cause_escape) + "</div></div></div>" +
    '<p class="small"><strong>Verification of root cause:</strong> ' + esc(d4.verification) + "</p></div>";
  h += '<div class="d-sec"><h3><span class="dn">D5</span>Permanent corrective actions</h3>' + tbl(r.d5_corrective_actions, [["Action", x => esc(x.action)], ["Addresses", x => esc(x.addresses)], ["Owner", x => esc(x.owner)], ["Due", due], ["Verification", x => esc(x.verification)]]) + "</div>";
  h += '<div class="d-sec"><h3><span class="dn">D6</span>Implementation &amp; validation</h3>' + tbl(r.d6_implementation, [["Step", x => esc(x.step)], ["Owner", x => esc(x.owner)], ["Due", due], ["Validation", x => esc(x.validation)]]) + "</div>";
  h += '<div class="d-sec"><h3><span class="dn">D7</span>Prevent recurrence</h3>' + tbl(r.d7_preventive_actions, [["Action", x => esc(x.action)], ["Type", x => '<span class="pill">' + esc(x.type) + "</span>"], ["Owner", x => esc(x.owner)], ["Due", due]]) +
    '<h3>PFMEA update</h3><div class="tbl-wrap"><table><tr><th>Process step / function</th><th>Failure mode</th><th>Effect</th><th class="num">S</th><th>Cause</th><th class="num">O</th><th>Controls (P / D)</th><th class="num">D</th><th class="num">RPN</th><th>AP</th></tr><tr><td>' + esc(p.process_step) + "<br><span class=\"small muted\">" + esc(p.function) + "</span></td><td>" + esc(p.failure_mode) + "</td><td>" + esc(p.effect) + '</td><td class="num">' + esc(p.severity) + "</td><td>" + esc(p.cause) + '</td><td class="num">' + esc(p.occurrence) + "</td><td class=\"small\">P: " + esc(p.prevention_controls) + "<br>D: " + esc(p.detection_controls) + '</td><td class="num">' + esc(p.detection) + '</td><td class="num"><strong>' + esc(p.rpn) + "</strong></td><td>" + esc(p.action_priority) + '</td></tr><tr><td colspan="3"><strong>Recommended action:</strong> ' + esc(p.recommended_action) + '</td><td class="num">' + esc(p.revised_severity) + '</td><td></td><td class="num">' + esc(p.revised_occurrence) + '</td><td></td><td class="num">' + esc(p.revised_detection) + '</td><td class="num"><strong>' + esc(p.revised_rpn) + '</strong></td><td></td></tr></table></div>' + (p.unrated ? '<div class="warnbox">Some S/O/D ratings were missing from the AI answer and were set to 10 (worst case): rate them manually.</div>' : "") + '<p class="small muted">S/O/D on 1–10 scales (AIAG-VDA style, paraphrased by the AI); RPN recomputed in code as S×O×D. Verify ratings against the AIAG-VDA FMEA handbook and your own PFMEA.</p></div>';
  const d8 = r.d8_closure || {};
  h += '<div class="d-sec"><h3><span class="dn">D8</span>Closure &amp; recognition</h3><div class="grid2"><div><strong>Closure criteria</strong>' + li(d8.closure_criteria) + "</div><div><strong>Lessons learned</strong>" + li(d8.lessons_learned) + "</div></div><p>" + esc(d8.recognition) + "</p></div>";
  h += '<p class="meta">Draft generated by AI (' + esc(m.provider || "Interfaze") + " · " + esc(m.model || "") + " · " + fmt((m.ms || 0) / 1000, 1) + " s · request " + esc(m.requestId || "") + (m.usage ? " · " + m.usage.total_tokens + " tokens" : "") + "). Review, correct and approve by the problem-solving team before release. Generated " + new Date().toLocaleString() + ".</p>";
  el.innerHTML = h; el.hidden = false;
  $("#saveCapa").addEventListener("click", saveCapa);
  $("#printR").addEventListener("click", () => { document.body.dataset.print = "report"; window.print(); });
  $("#dlJson").addEventListener("click", () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ input: S.input, report: S.report, meta: S.meta }, null, 2)], { type: "application/json" })); a.download = "8D-" + (r.title || "report").replace(/\W+/g, "_").slice(0, 40) + ".json"; a.click(); });
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}
window.addEventListener("afterprint", () => delete document.body.dataset.print);

// ---------- CAPA tracker (localStorage) ----------
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const store = list => localStorage.setItem(KEY, JSON.stringify(list));
const STATUSES = ["Open", "In-progress", "Done", "Verified"];
// strict schema for imported tracker items (prevents stored XSS / broken state from crafted files)
function validItem(x) {
  if (!x || typeof x !== "object" || !/^CAPA-\d{8}-\d{3}$/.test(String(x.id))) return null;
  const s = (v, n) => String(v ?? "").slice(0, n);
  const actions = (Array.isArray(x.actions) ? x.actions : []).slice(0, 60).map((a, i) => ({ i, type: s(a && a.type, 60), action: s(a && a.action, 600), owner: s(a && a.owner, 80), due: /^\d{4}-\d{2}-\d{2}$/.test(a && a.due) ? a.due : today(), status: STATUSES.includes(a && a.status) ? a.status : "Open", verification: s(a && a.verification, 400) }));
  return { id: x.id, title: s(x.title, 200), severity: ["Critical", "Major", "Minor"].includes(x.severity) ? x.severity : "", created: /^\d{4}-\d{2}-\d{2}$/.test(x.created) ? x.created : today(), input: x.input && typeof x.input === "object" ? x.input : {}, report: x.report && typeof x.report === "object" ? x.report : {}, meta: {}, actions };
}
function saveCapa() {
  const list = load(), r = S.report, base = (S.input && S.input.date) || today();
  if (S.currentId) { const it = list.find(x => x.id === S.currentId); if (it) { it.report = r; it.input = S.input; it.meta = S.meta; store(list); renderTracker(); banner(B, "CAPA updated in tracker.", "ok"); return; } }
  const id = "CAPA-" + today().replace(/-/g, "") + "-" + String(list.length + 1).padStart(3, "0");
  list.unshift({ id, title: r.title, severity: r.severity_class, created: today(), input: S.input, report: r, meta: S.meta,
    actions: actionsFrom(r).map((a, i) => ({ i, ...a, due: addDays(base, a.due_days), status: "Open" })) });
  store(list); S.currentId = id; renderTracker(); $("#saveCapa").textContent = "Saved ✓ (update)";
  banner(B, id + " saved to the CAPA tracker (this browser).", "ok");
}
function renderTracker() {
  const list = load();
  $("#trkCount").textContent = list.length ? "(" + list.length + ")" : "";
  if (!list.length) { $("#tracker").innerHTML = '<div class="empty small" style="padding:16px">No CAPAs saved yet.</div>'; return; }
  $("#tracker").innerHTML = list.map(it => {
    const n = it.actions.length, done = it.actions.filter(a => a.status === "Verified").length, prog = it.actions.filter(a => a.status === "Done" || a.status === "Verified").length;
    const overdue = it.actions.filter(a => a.status !== "Verified" && a.status !== "Done" && a.due < today()).length;
    const closed = n && done === n;
    return '<div class="capa-item" data-id="' + esc(it.id) + '"><div class="h"><div><strong>' + esc(it.id) + "</strong> " + (closed ? '<span class="pill Verified">Closed</span>' : '<span class="pill Open">Open</span>') + (overdue ? ' <span class="pill likely">' + overdue + " overdue</span>" : "") + '<div class="small">' + esc(it.title) + '</div></div><div class="btns"><button class="sm" data-act="open">Open</button><button class="sm ghost" data-act="toggle">Actions</button><button class="sm danger" data-act="del">✕</button></div></div>' +
      '<div class="progress"><i style="width:' + (n ? (100 * prog / n) : 0) + '%"></i></div><div class="small muted">' + prog + "/" + n + " actions done · " + done + " verified · created " + esc(it.created) + "</div>" +
      '<div class="trk-actions" hidden><div class="tbl-wrap"><table><tr><th>Action</th><th>Owner</th><th>Due</th><th>Status</th></tr>' + it.actions.map(a => "<tr><td><span class=\"small muted\">" + esc(a.type) + "</span><br>" + esc(a.action) + "</td><td class=\"small\">" + esc(a.owner) + '</td><td class="small">' + esc(a.due) + '</td><td><select data-i="' + esc(a.i) + '">' + STATUSES.map(s => "<option" + (s === a.status ? " selected" : "") + ">" + s + "</option>").join("") + "</select></td></tr>").join("") + "</table></div>" +
      (closed ? '<div class="okbox small">All actions verified: CAPA can be formally closed (D8).</div>' : "") + "</div></div>";
  }).join("");
}
$("#tracker").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const card = b.closest(".capa-item"), id = card.dataset.id, list = load(), it = list.find(x => x.id === id);
  if (b.dataset.act === "del") { if (confirm("Delete " + id + " from this browser?")) { store(list.filter(x => x.id !== id)); if (S.currentId === id) S.currentId = null; renderTracker(); } }
  if (b.dataset.act === "toggle") { const t = card.querySelector(".trk-actions"); t.hidden = !t.hidden; }
  if (b.dataset.act === "open" && it) { S.report = it.report; S.input = it.input; S.meta = it.meta; S.currentId = id; $("#empty").hidden = true; renderReport(); }
});
$("#tracker").addEventListener("change", e => {
  const sel = e.target.closest("select[data-i]"); if (!sel) return;
  const id = sel.closest(".capa-item").dataset.id, list = load(), it = list.find(x => x.id === id);
  const a = it.actions.find(x => String(x.i) === sel.dataset.i); a.status = sel.value; a.updated = today();
  store(list); const open = sel.closest(".capa-item").querySelector(".trk-actions").hidden === false; renderTracker();
  if (open) document.querySelector('.capa-item[data-id="' + id + '"] .trk-actions').hidden = false;
});
$("#trkExport").addEventListener("click", () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(load(), null, 2)], { type: "application/json" })); a.download = "capa-tracker-" + today() + ".json"; a.click(); });
$("#trkImport").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; try { const data = JSON.parse(await readAsText(f)); if (!Array.isArray(data)) throw 0; const list = load(); const ids = new Set(list.map(x => x.id)); const ok = data.map(validItem).filter(Boolean), fresh = ok.filter(x => !ids.has(x.id)); store([...fresh, ...list]); renderTracker(); banner(B, fresh.length + " imported, " + (data.length - fresh.length) + " skipped (invalid or already present).", fresh.length ? "ok" : "info"); } catch { banner(B, "Invalid tracker JSON file."); } });
renderTracker();
