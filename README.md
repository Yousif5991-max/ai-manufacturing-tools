# AI Tools for the Shop Floor

Two working AI web tools for sheet-metal manufacturing, built by **Yousif Moawad Abd-Elsamad** (Senior Production & Quality Control Engineer: Trumpf fiber laser, CNC punching, QA, Lean Six Sigma).

| Tool | Path | What it does |
|---|---|---|
| **AI Quality Agent: 8D / CAPA Copilot** | `/quality-agent` | NCR text + measurements + optional CSV/photo → full D1–D8 report, 6M Ishikawa diagram, 5-Why (occurrence + escape), containment / corrective / preventive actions, PFMEA row (S/O/D, RPN, AP, before/after), CAPA tracker in localStorage, printable PDF. |
| **Drawing-to-Production AI** | `/drawing-to-production` | PDF / image / DXF drawing → AI extraction (material, thickness, qty, holes, slots, GD&T, notes) → cut length, pierces, laser time, weight, EGP quote (editable rates, printable PDF), real MaxRects nesting with SVG layout and utilisation %, starter G-code. |

## Architecture

- Static HTML/CSS/vanilla JS front end (no build step), mobile-friendly, print styles for PDF export.
- Vercel serverless functions in `/api` (`quality.js`, `drawing.js`, `health.js`).
- AI: [Interfaze](https://interfaze.ai) (`interfaze-1`, OpenAI-compatible chat completions with vision, OCR and native PDF input). The key lives only in the Vercel env var `INTERFAZE_API_KEY`; the browser never sees it.
- Guard rails on the API: POST only, same-origin check, payload size limit, best-effort per-IP rate limit, JSON-only responses.
- AI output is a draft. Numbers that matter are recomputed in code: RPN = S×O×D on the server; Cp/Cpk/σ computed in the browser from the CSV; DXF geometry measured exactly in the browser; nesting, time and cost computed in code.

### Geometry engine (`drawing-to-production/geometry.js`)
- DXF parser (ASCII): LINE, ARC, CIRCLE, LWPOLYLINE/POLYLINE with bulges, ELLIPSE, SPLINE (approximated), TEXT/MTEXT; `$INSUNITS` scaling; non-cutting layers (BEND, DIM…, TEXT, CENTER…) ignored.
- Open segments are chained into closed contours; outer contour = largest, holes = contours inside it; exact area (polygon + circular-segment terms) and length.
- Nesting: MaxRects bin packing (best short-side fit) of the part bounding box + gap, 0°/90° rotation, sheet margin, multi-sheet. Parts are drawn with their true contours.
- G-code: generic ISO (G21/G90, G0/G1/G2/G3 with I/J, M03/M05 beam on/off, pierce dwell, lead-ins on the scrap side, holes before outer contour). **Nominal path, no kerf compensation: simulate and verify before running on any machine.**
- `node tests/geometry.test.mjs` checks the sample DXF against hand calculations (cut length 765.03 mm, net area 131.05 cm², 7 pierces, 120 parts nest without overlap).

## Assumptions (Drawing-to-Production)
- Cutting speeds: **generic 3 kW fiber-laser catalogue tables** (MAX Photonics MFSC-3000X, cross-checked with Raycus/IPG), mid of the published range. **Not Trumpf data** (Trumpf keeps speeds in TruTops technology tables). Mild steel: N2/air ≤ 2 mm, O2 above. Missing combinations (e.g. 0.5 mm, galvanized, 5052-specific) use the nearest row or log-interpolation and show a warning.
- Job-average factor (default **0.6**, editable) converts catalogue speed to a realistic average (corners, small holes, lead-ins).
- Pierce times: **low-confidence estimates** (CadQuoter fitted model, N2 ≈ 1.7× O2). Plus 0.3 s per contour overhead and rapid travel at 60 m/min between contours from the actual nest.
- Densities: steel 7.85, stainless 7.90, aluminium 2.68 g/cm³.
- Material prices (EGP/kg) are dated indicative market quotes (steel 2026-11-05, stainless/aluminium 2026-12-12). Machine rate (1,800 EGP/h), setup (600 EGP), bend hit, margin (20 %) and VAT (14 %) are editable assumptions.
- Material can be charged by nested area per part (bounding box + gap) or by full sheets used.

## Assumptions (Quality Agent)
- PFMEA S/O/D use 1–10 scales in the AIAG-VDA style as interpreted by the AI: **verify against the AIAG-VDA FMEA handbook**. RPN is recomputed in code.
- Cp/Cpk use σ within (average moving range / 1.128); Pp/Ppk use overall σ.
- The CAPA tracker is stored in the browser's localStorage only (export/import JSON for backup).

## Run locally
```bash
INTERFAZE_API_KEY=your_key node scripts/dev.mjs   # http://localhost:3000
node tests/geometry.test.mjs
```

## Deploy (Vercel)
Import the repo in Vercel (framework preset "Other", no build command), add the env var `INTERFAZE_API_KEY`, deploy. Optional env: `ALLOWED_ORIGINS` (comma-separated extra origins), `RATE_LIMIT_PER_10MIN`, `INTERFAZE_MODEL`.

### Railway / any Node host
`npm start` runs `server.mjs` (static files + `/api`), binds to `PORT`; set `INTERFAZE_API_KEY` as a service variable. `railway.json` sets the start command and `/api/health` health check.

### Cloudflare Workers / Pages
`node scripts/build-worker.mjs` builds `worker/bundle/_worker.js` (pages, API and samples in one file, same behaviour as `server.mjs`). Deploy it as a Worker (compatibility flag `nodejs_compat`, secret `INTERFAZE_API_KEY`, optional Rate Limiting binding `RL`) or as the `_worker.js` of a Pages project. `node tests/robustness.test.mjs` checks bad-URL handling and the tracker-import regexes.

## Samples
`samples/` contains a test drawing (`MB-204-drawing.pdf`, 160 × 90 mm S235JR bracket, 3 mm, 120 pcs), the same part as DXF, and three NCR CSV data sets.

## Limitations
- AI extraction from PDF/images can misread or miss values; every value is shown and editable, and missing hole positions are reported (their cut length is still included).
- Nesting is bounding-box based (no true-shape interlocking or common-line cutting).
- Time and cost are estimates for quoting, not a replacement for CAM simulation.
- Uploaded files are sent to the AI provider for analysis and are not stored by this site.

---
Built by **Yousif Moawad Abd-Elsamad** · [GitHub @Yousif5991-max](https://github.com/Yousif5991-max) · [Portfolio](https://yousif5991-max.github.io/) · MIT License

## Upload validation and quote safety (Dec 2026)
- `/api/drawing` validates the file before any AI call: MIME allow-list, magic bytes, size, PDF object/xref/EOF structure, PNG header. Junk, truncated or fake files get a 4xx with a specific message; a valid file with no readable drawing gets 422. Empty or geometry-less DXF input gets 400.
- If a PDF/image extraction has features without a position (counted but not located), the app labels the result "PARTIAL ESTIMATE", disables printing and BLOCKS the G-code download; the DXF gives exact geometry.
- A DXF with no title text is not sent to the AI; material, thickness and quantity are requested in highlighted fields and the quote carries a "placeholder inputs" warning until they are entered.
- G-code exports the whole nest (all sheets, `M00` between sheets) with a configurable linear lead-in. Bending is priced per hit plus a per-order setup (both editable assumptions, not market data).
- `samples/MB-204-bracket.dxf` and `samples/MB-204-drawing.pdf` are fixed assets; check with `cd samples && sha256sum -c SHA256SUMS`.
