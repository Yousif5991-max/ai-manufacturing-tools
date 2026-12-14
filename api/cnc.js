// Serverless API route: POST /api/cnc — Real AI CNC Fault Diagnosis & PM Work Order Generator.
import { guard, callInterfaze, sendError, clip, list } from "./_lib.js";

const SYSTEM = `You are a senior CNC maintenance and reliability engineer specializing in sheet-metal fabrication machines (Trumpf fiber/CO2 lasers, TruPunch turret punches, CNC press brakes).
Analyze the provided machine event history, sensor indicators, and operator symptom notes.
Return ONLY valid JSON with this exact schema:
{
  "headline": "concise diagnosis title",
  "severity": "critical|warning|healthy",
  "confidence": 88,
  "predicted_failure_mode": "specific mechanical/electrical/optical/pneumatic failure mode",
  "estimated_rul_hours": 14,
  "downtime_risk_min": 180,
  "summary": "2-3 crisp sentences explaining the pattern, recurrence, and physical mechanism.",
  "root_causes": [
    {"cause": "string", "probability": 68, "evidence": "why this matches the logs"}
  ],
  "technician_steps": [
    {"step": "concrete inspection or repair action", "eta_min": 15, "safety": "LOTO / laser interlock / pressure bleed note"}
  ],
  "spare_parts": ["part name + spec"],
  "pm_work_order": {
    "priority": "P1 Immediate|P2 Next Shift|P3 Scheduled PM",
    "interval": "recommended PM interval",
    "check_item": "preventive check to add to TPM checklist"
  }
}`;

export default async function handler(req, res) {
  if (!guard(req, res, { maxBytes: 500_000 })) return;
  try {
    const b = req.body || {};
    const machine = clip(b.machine || "All CNC Fleet", 80);
    const symptom = clip(b.symptom || "", 1200);
    const events = list(b.events, 40).map(e => ({
      t: clip(String(e.t || ""), 32),
      machine: clip(String(e.machine || ""), 48),
      alarm: clip(String(e.alarm || ""), 24),
      down: Number(e.down) || 0,
      cycle: Number(e.cycle) || 0,
      temp: Number(e.temp) || null,
      vib: Number(e.vib) || null
    }));
    const stats = b.stats && typeof b.stats === "object" ? b.stats : {};
    const userPrompt = JSON.stringify({ machine, symptom, stats, recent_events: events });
    const { data, meta } = await callInterfaze({ system: SYSTEM, content: userPrompt, maxTokens: 1800, temperature: 0.2, timeoutMs: 45_000 });
    res.status(200).json({ ok: true, diagnosis: data, meta });
  } catch (e) {
    sendError(res, e);
  }
}
