import { tally, visitor } from "./_tally.js";

// GET reads the numbers. POST from our own page also counts the visit.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).end();
  let own = false;
  try { own = new URL(req.headers.origin).host === req.headers.host; } catch {}
  try {
    res.status(200).json(await tally(req.method === "POST" && own ? visitor(req) : null, "visit"));
  } catch (e) {
    console.error("count failed:", e.code || e.name);
    res.status(503).json({ error: "unavailable" });
  }
}
