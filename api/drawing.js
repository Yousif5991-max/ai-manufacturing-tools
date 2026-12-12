import { guard, callInterfaze, sendError, clip, dataUrlOk } from "./_lib.js";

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
      if (!dataUrlOk(b.file, ["image/", "application/pdf"])) return res.status(400).json({ error: "Upload a PDF or an image (PNG/JPG/WebP)." });
      content.push({ type: "text", text: "Read this part drawing and extract the data." + (hint ? "\nUser hint: " + hint : "") });
      if (b.file.startsWith("data:application/pdf")) content.push({ type: "file", file: { filename: clip(b.filename, 120) || "drawing.pdf", file_data: b.file } });
      else content.push({ type: "image_url", image_url: { url: b.file } });
    } else if (b.dxfText || b.dxfSummary) {
      content.push({ type: "text", text:
        "The drawing is a DXF file. Its geometry was already measured exactly by the app; use the summary for the geometry fields." +
        "\nGeometry summary (exact): " + clip(JSON.stringify(b.dxfSummary || {}), 6000) +
        "\nText entities found in the DXF (title block, notes, dimensions):\n" + clip(b.dxfText || "(none)", 6000) +
        (hint ? "\nUser hint: " + hint : "") });
    } else return res.status(400).json({ error: "Nothing to analyse: upload a drawing." });
    const { data, meta } = await callInterfaze({ system: SYSTEM, content, maxTokens: 6000, temperature: 0.1 });
    res.status(200).json({ extraction: data, meta });
  } catch (e) { sendError(res, e); }
}
