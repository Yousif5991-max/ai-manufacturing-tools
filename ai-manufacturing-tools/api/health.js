export default function handler(req, res) {
  res.status(200).json({ ok: true, ai: Boolean(process.env.INTERFAZE_API_KEY), provider: "Interfaze", time: new Date().toISOString() });
}
