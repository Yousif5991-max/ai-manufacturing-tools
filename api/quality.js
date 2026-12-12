import { guard, callInterfaze, sendError, clip, checkUpload, num, str } from "./_lib.js";

const SYSTEM = `You are a senior Quality Engineer (IATF 16949 / ISO 9001, AIAG-VDA FMEA, Six Sigma Black Belt) at a sheet-metal fabrication plant
(fiber/CO2 laser cutting, CNC punching, press-brake bending, welding, powder coating, zinc plating).
You receive a nonconformance (NCR) and must produce a rigorous, specific, actionable 8D / CAPA analysis.
Rules:
- Base every statement on the evidence given (NCR text, measurements, statistics, photo). Do not invent facts; when you assume something, say so in "assumptions".
- Be specific to sheet-metal processes (e.g. kerf, focus position, assist-gas pressure, nozzle condition, tool wear, die clearance, springback, burr height, flatness, coil set, material certificate, gauge R&R).
- 5 Why chains must be causal and end in a systemic, controllable root cause. Provide one chain for OCCURRENCE (why it happened) and one for ESCAPE (why it was not detected).
- Ishikawa: cover all 6M categories; mark each cause likely / possible / unlikely with a short evidence note.
- PFMEA ratings use the AIAG-VDA 1-10 scales. RPN = S x O x D. Give current and revised (after actions) ratings.
- Actions need an owner ROLE (not a person name), a due date offset in days from today, and a verification method.
- Output ONLY one JSON object matching exactly this schema (all keys required, use [] or "" if unknown):
{
 "title": string, "summary": string, "severity_class": "Critical"|"Major"|"Minor",
 "assumptions": [string],
 "d1_team": [{"role": string, "responsibility": string}],
 "d2_problem": {"statement": string, "what": string, "where": string, "when": string, "who": string, "how_detected": string, "how_many": string, "is_not": string},
 "d3_containment": [{"action": string, "owner": string, "due_days": number, "verification": string}],
 "d4_root_cause": {
   "ishikawa": {"Man": [{"cause": string, "likelihood": "likely"|"possible"|"unlikely", "evidence": string}], "Machine": [], "Method": [], "Material": [], "Measurement": [], "Environment": []},
   "five_why_occurrence": [string], "five_why_escape": [string],
   "root_cause_occurrence": string, "root_cause_escape": string,
   "verification": string, "confidence": "high"|"medium"|"low"
 },
 "d5_corrective_actions": [{"action": string, "addresses": "occurrence"|"escape", "owner": string, "due_days": number, "verification": string}],
 "d6_implementation": [{"step": string, "owner": string, "due_days": number, "validation": string}],
 "d7_preventive_actions": [{"action": string, "type": "FMEA update"|"Control plan"|"Work instruction"|"Training"|"Poka-yoke"|"Supplier"|"Maintenance"|"Other", "owner": string, "due_days": number}],
 "d8_closure": {"closure_criteria": [string], "lessons_learned": [string], "recognition": string},
 "pfmea": {"process_step": string, "function": string, "failure_mode": string, "effect": string, "severity": number, "cause": string, "occurrence": number,
   "prevention_controls": string, "detection_controls": string, "detection": number, "rpn": number, "action_priority": "H"|"M"|"L",
   "recommended_action": string, "revised_severity": number, "revised_occurrence": number, "revised_detection": number, "revised_rpn": number},
 "measurement_insight": string
}`;

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const b = req.body || {};
    const ncr = clip(b.ncr, 8000);
    if (ncr.trim().length < 15) return res.status(400).json({ error: "Please describe the nonconformance (at least a sentence)." });
    const lines = [
      "NONCONFORMANCE REPORT",
      "Part / product: " + clip(b.part, 200),
      "Process / operation: " + clip(b.process, 200),
      "Machine: " + clip(b.machine, 200),
      "Customer / internal: " + clip(b.source, 100),
      "Quantity affected: " + clip(String(b.qty ?? ""), 50),
      "Date found: " + clip(b.date, 40),
      "",
      "Description:", ncr,
    ];
    if (b.measurements) lines.push("", "Measurements / notes:", clip(b.measurements, 6000));
    if (b.stats && typeof b.stats === "object") {
      const s = {}; for (const k of ["column", "n", "mean", "sd", "sigma_within", "min", "max", "LSL", "nominal", "USL", "out_of_spec", "pct_out", "Cp", "Cpk", "Pp", "Ppk", "first_half_mean", "second_half_mean", "shift_between_halves"]) if (b.stats[k] != null) s[k] = k === "column" ? str(b.stats[k], 60) : num(b.stats[k], -1e9, 1e9);
      if (Array.isArray(b.stats.values_preview)) s.values_preview = b.stats.values_preview.slice(0, 60).map(v => num(v, -1e9, 1e9)).filter(v => v != null);
      lines.push("", "Statistics computed by the app from the uploaded CSV (trust these numbers):", JSON.stringify(s));
    }
    lines.push("", "Today's date: " + new Date().toISOString().slice(0, 10));
    const content = [{ type: "text", text: lines.join("\n") }];
    if (b.image) {
      const up = checkUpload(b.image, ["image/png", "image/jpeg", "image/webp"]);
      if (!up) return res.status(415).json({ error: "Photo must be a PNG/JPG/WebP image (max 3.4 MB)." });
      content.push({ type: "text", text: "Photo of the defect is attached. Describe what you see and use it as evidence." });
      content.push({ type: "image_url", image_url: { url: up.data } });
    }
    const { data, meta } = await callInterfaze({ system: SYSTEM, content, maxTokens: 9000 });
    // Normalise PFMEA maths server-side so numbers are always consistent.
    if (data.pfmea && (typeof data.pfmea !== "object" || Array.isArray(data.pfmea))) data.pfmea = null;
    const p = data.pfmea || {};
    // missing / invalid ratings are treated as 10 (worst case) and flagged, never silently 1
    let unrated = false;
    const n = (v, dflt = 10) => { const x = Math.round(Number(v)); if (Number.isFinite(x) && x >= 1 && x <= 10) return x; unrated = true; return dflt; };
    if (data.pfmea) {
      p.severity = n(p.severity); p.occurrence = n(p.occurrence); p.detection = n(p.detection);
      p.rpn = p.severity * p.occurrence * p.detection;
      p.revised_severity = n(p.revised_severity, p.severity); p.revised_occurrence = n(p.revised_occurrence, p.occurrence); p.revised_detection = n(p.revised_detection, p.detection);
      p.revised_rpn = p.revised_severity * p.revised_occurrence * p.revised_detection;
      p.unrated = unrated;
    }
    // clamp due dates (0-365 days) so the front end can never be crashed by huge values
    const days = v => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(365, Math.max(0, x)) : 14; };
    for (const k of ["d3_containment", "d5_corrective_actions", "d6_implementation", "d7_preventive_actions"]) data[k] = (Array.isArray(data[k]) ? data[k] : []).slice(0, 30).filter(a => a && typeof a === "object").map(a => ({ ...a, due_days: days(a.due_days) }));
    res.status(200).json({ report: data, meta });
  } catch (e) { sendError(res, e); }
}
