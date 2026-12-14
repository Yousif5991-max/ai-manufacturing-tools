import { guard, callInterfaze, sendError, clip, inspectUpload, num, str, list } from "./_lib.js";

const pt = (c, W, H) => Array.isArray(c) && c.length >= 2 && num(c[0], -1, (W || 5000) + 1) != null && num(c[1], -1, (H || 5000) + 1) != null ? [Number(c[0]), Number(c[1])] : null;
const pts = (v, W, H) => (Array.isArray(v) ? v.slice(0, 200).map(c => pt(c, W, H)).filter(Boolean) : null);
// Validate / coerce the model output: finite numbers within plausible ranges, capped arrays and strings, unknown keys dropped.
function sanitize(x) {
  const W = num(x.overall_width_mm, 0.1, 6000), H = num(x.overall_height_mm, 0.1, 6000);
  const fam = ["mild_steel", "stainless", "aluminium", "galvanized", "copper", "brass"].includes(x.material_family) ? x.material_family : null;
  const outline = pts(x.outline, W, H);
  return {
    part_name: str(x.part_name, 120), drawing_number: str(x.drawing_number, 60), revision: str(x.revision, 20),
    material: str(x.material, 120), material_family: fam, thickness_mm: num(x.thickness_mm, 0.3, 30), quantity: num(x.quantity, 1, 1e6),
    units: x.units === "inch" ? "inch" : "mm", overall_width_mm: W, overall_height_mm: H,
    outline: outline && outline.length >= 3 ? outline : null, corner_radius_mm: num(x.corner_radius_mm, 0, 1000),
    holes: list(x.holes, 60).map(h => ({ diameter_mm: num(h && h.diameter_mm, 0.1, 3000), count: num(h && h.count, 1, 2000) || 1, centers: pts(h && h.centers, W, H), tolerance: str(h && h.tolerance, 80) })).filter(h => h.diameter_mm),
    slots: list(x.slots, 40).map(s => ({ length_mm: num(s && s.length_mm, 0.1, 6000), width_mm: num(s && s.width_mm, 0.1, 3000), count: num(s && s.count, 1, 2000) || 1, centers: pts(s && s.centers, W, H), angle_deg: num(s && s.angle_deg, -360, 360) || 0 })).filter(s => s.length_mm && s.width_mm),
    cutouts: list(x.cutouts, 40).map(c => ({ shape: str(c && c.shape, 60), width_mm: num(c && c.width_mm, 0.1, 6000), height_mm: num(c && c.height_mm, 0.1, 6000), count: num(c && c.count, 1, 2000) || 1, centers: pts(c && c.centers, W, H), perimeter_mm: num(c && c.perimeter_mm, 0.1, 50000) })),
    // an angle or radius of 0 means "not read", not a real bend value
    bends: list(x.bends, 40).map(b => { const a = num(b && b.angle_deg, 0.5, 180), r = num(b && b.inner_radius_mm, 0.01, 500); return { angle_deg: a, inner_radius_mm: r, count: num(b && b.count, 0, 500) ?? 0 }; }),
    dimensions: list(x.dimensions, 60).map(d => ({ feature: str(d && d.feature, 120), value: str(d && d.value, 60), tolerance: str(d && d.tolerance, 60) })),
    gdt: list(x.gdt, 30).map(g => ({ characteristic: str(g && g.characteristic, 60), tolerance: str(g && g.tolerance, 60), datums: str(g && g.datums, 40), feature: str(g && g.feature, 120) })),
    general_tolerance: str(x.general_tolerance, 120), surface_finish: str(x.surface_finish, 120), finish_coating: str(x.finish_coating, 120),
    notes: list(x.notes, 30).map(n => str(n, 300)), process_hints: list(x.process_hints, 20).map(n => str(n, 200)),
    warnings: list(x.warnings, 20).map(n => str(n, 300)), confidence: ["high", "medium", "low"].includes(x.confidence) ? x.confidence : "low",
  };
}

const SYSTEM = `You are a manufacturing engineer reading a 2D sheet-metal part drawing for laser cutting / CNC punching quotation.
Extract everything you can read. Never guess values that are not on the drawing: use null and add a warning instead.
If the document is NOT a part drawing (blank, random text, a photo of something else, unreadable), return every value null / empty list, confidence "low" and a warning saying so. Never invent a part.
For regular hole patterns (rows x columns, or a pitch/grid note) compute EVERY hole centre from the first-hole position and the pitch and list them all; use null only if the pitch or origin is really missing. Give "centers" for rectangular windows/cut-outs too (centre of the cut-out).
Use the GD&T characteristic exactly as drawn (perpendicularity, flatness, position, profile are different symbols; do not substitute one for another).
Coordinates: millimetres, origin at the bottom-left corner of the part's bounding box, X to the right, Y up. Derive hole centres from the dimensions when they are given (chain or baseline dimensions); if a centre cannot be derived, set it to null.
If the outer contour is not a plain rectangle, give "outline" as a closed polygon of [x,y] points (approximate arcs with 3-6 points); otherwise outline = null.
Output ONLY one JSON object with exactly these keys:
{
 "part_name": string|null, "drawing_number": string|null, "revision": string|null,
 "material": string|null, "material_family": "mild_steel"|"stainless"|"aluminium"|"galvanized"|"copper"|"brass"|null,
 "thickness_mm": number|null, "quantity": number|null, "units": "mm"|"inch",
 "overall_width_mm": number|null, "overall_height_mm": number|null,
 "outline": [[number,number]]|null, "corner_radius_mm": number|null,
 "holes": [{"diameter_mm": number, "count": number, "centers": [[number,number]]|null, "tolerance": string|null}],
 "slots": [{"length_mm": number, "width_mm": number, "count": number, "centers": [[number,number]]|null, "angle_deg": number}],
 "cutouts": [{"shape": string, "width_mm": number|null, "height_mm": number|null, "count": number, "centers": [[number,number]]|null, "perimeter_mm": number|null}],
 "bends": [{"angle_deg": number|null, "inner_radius_mm": number|null, "count": number}],
 "dimensions": [{"feature": string, "value": string, "tolerance": string|null}],
 "gdt": [{"characteristic": string, "tolerance": string, "datums": string|null, "feature": string|null}],
 "general_tolerance": string|null, "surface_finish": string|null, "finish_coating": string|null,
 "notes": [string], "process_hints": [string],
 "warnings": [string], "confidence": "high"|"medium"|"low"
}`;

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const b = req.body || {};
    const content = [];
    const hint = clip(b.hint, 1500);
    const isFile = b.file != null && b.file !== "";
    if (isFile) {
      const up = inspectUpload(b.file, ["image/png", "image/jpeg", "image/webp", "application/pdf"]);
      if (!up.ok) return res.status(up.status).json({ error: up.error });
      content.push({ type: "text", text: "Read this part drawing and extract the data." + (hint ? "\nUser hint: " + hint : "") });
      if (up.mime === "application/pdf") content.push({ type: "file", file: { filename: (clip(b.filename, 120) || "drawing.pdf").replace(/[^\w.\- ]/g, "_"), file_data: up.data } });
      else content.push({ type: "image_url", image_url: { url: up.data } });
    } else if (b.dxfText !== undefined || b.dxfSummary !== undefined) {
      const sm = b.dxfSummary && typeof b.dxfSummary === "object" ? b.dxfSummary : null;
      const W = sm && num(sm.width_mm, 0.01, 1e5), H = sm && num(sm.height_mm, 0.01, 1e5), CL = sm && num(sm.cut_length_mm, 0.01, 1e7);
      if (!W || !H || !CL) return res.status(400).json({ error: "This DXF has no readable cut geometry (no closed contours). Export a 2D flat pattern as DXF and try again." });
      const text = typeof b.dxfText === "string" ? b.dxfText.trim() : "";
      if (text.length < 3 && hint.trim().length < 3) return res.status(400).json({ error: "This DXF has no title text to read. Enter material, thickness and quantity in the form (no AI reading needed)." });
      content.push({ type: "text", text:
        "The drawing is a DXF file. Its geometry was already measured exactly by the app; use the summary for the geometry fields." +
        "\nGeometry summary (exact): " + JSON.stringify({ width_mm: W, height_mm: H, cut_length_mm: CL,
          pierces: num(sm.pierces, 0, 1e5), bend_lines: num(sm.bend_lines, 0, 1e4), inner_contours: list(sm.inner_contours, 80).map(s => str(s, 60)) }) +
        "\nText entities found in the DXF (title block, notes, dimensions):\n" + clip(text || "(none)", 6000) +
        "\nIf material, thickness or quantity are not stated in the text or the hint, return null for them. Return bends only if the text or hint mentions bends (angle and radius null when unknown, never 0)." +
        (hint ? "\nUser hint: " + hint : "") });
    } else return res.status(400).json({ error: "Nothing to analyse: upload a drawing." });
    const { data, meta } = await callInterfaze({ system: SYSTEM, content, maxTokens: 6000, temperature: 0.1 });
    const ex = sanitize(data);
    if (isFile) {
      const empty = !ex.overall_width_mm && !ex.overall_height_mm && !ex.holes.length && !ex.slots.length && !ex.cutouts.length && !ex.thickness_mm && !ex.material && !ex.part_name && !ex.drawing_number;
      if (empty) return res.status(422).json({ error: "Could not read a part drawing from this file (nothing that looks like a drawing was found). Upload a clear PDF or image of the drawing, or the DXF." });
      if ((!ex.overall_width_mm || !ex.overall_height_mm) && ex.confidence === "high") { ex.confidence = "low"; ex.warnings.push("Overall size not found: confidence lowered."); }
    }
    res.status(200).json({ extraction: ex, meta });
  } catch (e) { sendError(res, e); }
}
