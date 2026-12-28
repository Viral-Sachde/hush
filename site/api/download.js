import { tally, visitor } from "./_tally.js";

const VERSION = "0.1.0";

// Counts the person, then hands over the file. A counting problem never blocks a download.
export default async function handler(req, res) {
  const browser = req.query.browser;
  if (browser !== "chrome" && browser !== "firefox") return res.status(404).send("No such download");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    const late = new Promise((_, no) => setTimeout(no, 2500, new Error("slow")));
    await Promise.race([tally(visitor(req), "download"), late]).catch((e) => console.error("count failed:", e.code || e.name));
  }
  res.redirect(302, `https://github.com/Viral-Sachde/hush/releases/download/v${VERSION}/hush-${browser}-${VERSION}.zip`);
}
