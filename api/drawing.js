import { guard, callInterfaze, sendError, clip, checkUpload, num, str, list } from "./_lib.js";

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
    cutouts: list(x.cutouts, 40).map(c => ({ shape: str(c && c.shape, 60), width_mm: num(c && c.width_mm, 0.1, 6000), height_mm: num(c && c.height_mm, 0.1, 6000), count: num(c && c.count, 1, 2000) || 1, perimeter_mm: num(c && c.perimeter_mm, 0.1, 50000) })),
    bends: list(x.bends, 40).map(b => ({ angle_deg: num(b && b.angle_deg, 0, 180), inner_radius_mm: num(b && b.inner_radius_mm, 0, 500), count: num(b && b.count, 0, 500) ?? 0 })),
    dimensions: list(x.dimensions, 60).map(d => ({ feature: str(d && d.feature, 120), value: str(d && d.value, 60), tolerance: str(d && d.tolerance, 60) })),
    gdt: list(x.gdt, 30).map(g => ({ characteristic: str(g && g.characteristic, 60), tolerance: str(g && g.tolerance, 60), datums: str(g && g.datums, 40), feature: str(g && g.feature, 120) })),
    general_tolerance: str(x.general_tolerance, 120), surface_finish: str(x.surface_finish, 120), finish_coating: str(x.finish_coating, 120),
    notes: list(x.notes, 30).map(n => str(n, 300)), process_hints: list(x.process_hints, 20).map(n => str(n, 200)),
    warnings: list(x.warnings, 20).map(n => str(n, 300)), confidence: ["high", "medium", "low"].includes(x.confidence) ? x.confidence : "low",
  };
}

const SYSTEM = `You are a manufacturing engineer reading a 2D sheet-metal part drawing for laser cutting / CNC punching quotation.
Extract everything you can read. Never guess values that are not on the drawing: use null and add a warning instead.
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
 "cutouts": [{"shape": string, "width_mm": number|null, "height_mm": number|null, "count": number, "perimeter_mm": number|null}],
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
    if (b.file) {
      const up = checkUpload(b.file, ["image/png", "image/jpeg", "image/webp", "application/pdf"]);
      if (!up) return res.status(415).json({ error: "Upload a PDF or a PNG/JPG/WebP image (max 3.4 MB)." });
      content.push({ type: "text", text: "Read this part drawing and extract the data." + (hint ? "\nUser hint: " + hint : "") });
      if (up.mime === "application/pdf") content.push({ type: "file", file: { filename: (clip(b.filename, 120) || "drawing.pdf").replace(/[^\w.\- ]/g, "_"), file_data: up.data } });
      else content.push({ type: "image_url", image_url: { url: up.data } });
    } else if (b.dxfText || b.dxfSummary) {
      content.push({ type: "text", text:
        "The drawing is a DXF file. Its geometry was already measured exactly by the app; use the summary for the geometry fields." +
        "\nGeometry summary (exact): " + JSON.stringify(b.dxfSummary && typeof b.dxfSummary === "object" ? {
          width_mm: num(b.dxfSummary.width_mm, 0, 1e5), height_mm: num(b.dxfSummary.height_mm, 0, 1e5), cut_length_mm: num(b.dxfSummary.cut_length_mm, 0, 1e7),
          pierces: num(b.dxfSummary.pierces, 0, 1e5), bend_lines: num(b.dxfSummary.bend_lines, 0, 1e4), inner_contours: list(b.dxfSummary.inner_contours, 80).map(s => str(s, 60)) } : {}) +
        "\nText entities found in the DXF (title block, notes, dimensions):\n" + clip(b.dxfText || "(none)", 6000) +
        (hint ? "\nUser hint: " + hint : "") });
    } else return res.status(400).json({ error: "Nothing to analyse: upload a drawing." });
    const { data, meta } = await callInterfaze({ system: SYSTEM, content, maxTokens: 6000, temperature: 0.1 });
    res.status(200).json({ extraction: sanitize(data), meta });
  } catch (e) { sendError(res, e); }
}
