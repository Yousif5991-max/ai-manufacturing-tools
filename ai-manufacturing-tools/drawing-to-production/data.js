// Process reference data (all values are editable defaults in the UI; sources and caveats in README.md).
//
// Cutting speeds: GENERIC FIBER-LASER catalogue tables for a 3 kW source (MAX Photonics MFSC-3000X table, cross-checked
// against Raycus/IPG tables). These are NOT Trumpf data: Trumpf keeps speeds in its TruTops technology tables.
// Values are straight-line, full-power catalogue speeds (mid of the published range), m/min. Real job average speed is
// lower (corners, small holes, lead-ins), so the app multiplies by an editable job-average factor (default 0.6).
// Pierce times: LOW-CONFIDENCE estimates (CadQuoter fitted model; N2 ≈ 1.7× O2). Calibrate on your machine.
export const SPEED_SOURCE = "Generic 3 kW fiber laser catalogue (MAX/Raycus/IPG tables), not Trumpf data";
export const JOB_FACTOR = 0.6;
export const PRICES_AS_OF = "EGP prices: indicative market quotes observed Nov–Dec 2026 (steel 2026-11-05, stainless/aluminium 2026-12-12)";

const TABLES = {
  // [thickness mm, catalogue speed m/min, pierce s, sampleCutOnly]
  mild_steel_N2: { gas: "N2 / air", rows: [[1, 37.5, 0.34], [2, 22.5, 0.68]] },
  mild_steel_O2: { gas: "O2", rows: [[2, 5.5, 0.4], [3, 4.0, 0.7], [4, 3.6, 1.1], [5, 3.25, 1.5], [6, 2.75, 2.0], [8, 2.15, 3.0], [10, 1.6, 4.2], [12, 1.3, 5.5]] },
  stainless_N2: { gas: "N2", rows: [[1, 50, 0.34], [2, 26, 0.68], [3, 10.5, 1.19], [4, 5.5, 1.87], [5, 3.5, 2.55], [6, 2.65, 3.4], [8, 1.25, 5.1], [10, 0.9, 7.14, true]] },
  aluminium_N2: { gas: "N2", rows: [[1, 45, 0.34], [2, 17.5, 0.68], [3, 9.0, 1.19], [4, 4.5, 1.87], [5, 3.0, 2.55], [6, 2.15, 3.4], [8, 1.05, 5.1, true]] },
};

export const MATERIALS = {
  mild_steel: { label: "Mild steel (S235 / DC01)", density: 7.85, price: 37, priceHR: 32, priceNote: "cold-rolled sheet ≤ 3 mm 37 EGP/kg, hot-rolled 2–12 mm 32 EGP/kg (market tonnage, 2026-11-05); used by thickness" },
  galvanized: { label: "Galvanized steel (DX51D+Z)", density: 7.85, price: 40, priceNote: "galvanized 0.5–2 mm, market tonnage 40,000 EGP/t (2026-11)", noTable: "No galvanized speed data: mild-steel N2 rows are used." },
  stainless: { label: "Stainless steel (304)", density: 7.90, price: 187, priceNote: "304 dealer retail ≈ 187 EGP/kg (2026-12-12)" },
  aluminium: { label: "Aluminium (5052 / 5754)", density: 2.68, price: 355, priceNote: "Al plate/sheet dealer retail ≈ 355 EGP/kg, VAT status unknown (2026-12-12); coil ex-works was 227 EGP/kg excl. VAT", noTable: "No 5052-specific data: generic aluminium rows are used." },
};

function tableFor(fam, t, gasPref) {
  if (fam === "stainless") return TABLES.stainless_N2;
  if (fam === "aluminium") return TABLES.aluminium_N2;
  if (fam === "galvanized") return TABLES.mild_steel_N2;
  // mild steel: user choice, else O2 from 2 mm up (the reference has no N2 mild-steel rows above 2 mm)
  if (gasPref === "N2") return TABLES.mild_steel_N2;
  if (gasPref === "O2") return TABLES.mild_steel_O2;
  return t < 2 ? TABLES.mild_steel_N2 : TABLES.mild_steel_O2;
}
// Returns catalogue speed (m/min), pierce time (s), gas and any warnings for a material/thickness combination.
export function processLookup(fam, t, gasPref = "auto") {
  const tb = tableFor(fam, t, gasPref), rows = tb.rows, warnings = [];
  let outOfRange = false;
  if (MATERIALS[fam] && MATERIALS[fam].noTable) warnings.push(MATERIALS[fam].noTable);
  if (fam === "mild_steel" && gasPref === "auto" && t >= 1.5 && t <= 2.5) warnings.push("Mild steel near 2 mm: Auto uses N2/air below 2 mm and O2 from 2 mm, and the catalogue speed differs about 4× between them (22.5 vs 5.5 m/min at 2 mm). Choose the assist gas you will really use.");
  let speed, pierce, estimate = false;
  const exact = rows.find(r => Math.abs(r[0] - t) < 1e-9);
  if (exact) { speed = exact[1]; pierce = exact[2]; if (exact[3]) warnings.push(t + " mm is a sample-cut-only thickness for this source: avoid for quoting."); }
  else if (t < rows[0][0] || t > rows[rows.length - 1][0]) {
    const r = t < rows[0][0] ? rows[0] : rows[rows.length - 1];
    speed = r[1]; pierce = r[2]; estimate = true; outOfRange = true;
    warnings.push("No table row for " + t + " mm (" + tb.gas + "): nearest row " + r[0] + " mm used. Time a real part to confirm.");
  } else {
    let i = 0; while (rows[i + 1][0] < t) i++;
    const a = rows[i], b = rows[i + 1], f = (t - a[0]) / (b[0] - a[0]);
    speed = Math.exp(Math.log(a[1]) + f * (Math.log(b[1]) - Math.log(a[1]))); // log-interpolation
    pierce = a[2] + f * (b[2] - a[2]); estimate = true;
    warnings.push("Speed for " + t + " mm interpolated between " + a[0] + " and " + b[0] + " mm rows (estimate).");
  }
  return { speed, pierce: Math.round(pierce * 100) / 100, gas: tb.gas, estimate, warnings, outOfRange };
}

export const SHEETS = [
  { id: "1000x2000", w: 2000, h: 1000 },
  { id: "1250x2500", w: 2500, h: 1250 },
  { id: "1500x3000", w: 3000, h: 1500 },
  { id: "1500x6000", w: 6000, h: 1500 },
];
// Shop rates are assumptions (no public source): edit to your own costing.
export const DEFAULT_RATES = { machine: 1800, setup: 600, margin: 20, vat: 14 };
export function familyFrom(text) {
  const s = String(text || "").toLowerCase();
  if (/stainless|inox|ss ?3\d\d|aisi|1\.4301|304|316/.test(s)) return "stainless";
  if (/alu|5052|5754|6061|1050|3003|almg/.test(s)) return "aluminium";
  if (/galv|dx51|z275|\bgi\b/.test(s)) return "galvanized";
  if (/s235|s275|s355|dc0|st ?37|st ?52|steel|crs|hrs|spcc|mild/.test(s)) return "mild_steel";
  return null;
}
