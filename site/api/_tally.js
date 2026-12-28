// Counts for the website only. The extension never talks to this or any other server.
// A visitor becomes a keyed hash. Uniques go into a HyperLogLog, which keeps a rough count and
// not a list. The "here now" set holds hashes for about a minute, then they are deleted.
import { createHmac } from "node:crypto";
import { createClient } from "redis";

const LIVE_MS = 75_000;
const BOT = /bot|crawl|spider|slurp|preview|headless|monitor|curl|wget|python|axios|node|lighthouse|facebookexternalhit|whatsapp/i;

// The database is shared, so every key starts with "hush:".
const K = { all: "hush:visitors", get: "hush:downloads", live: "hush:live", rate: "hush:rate:" };

let ready;
const connect = () =>
  (ready ??= (async () => {
    const client = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 3000, reconnectStrategy: false } });
    client.on("error", () => { ready = undefined; });
    await client.connect();
    return client;
  })().catch((e) => { ready = undefined; throw e; }));

const hash = (text) => createHmac("sha256", process.env.COUNT_SALT).update(text).digest("base64url").slice(0, 22);

// Browser and system family only, so an update does not turn one person into two.
export const family = (ua) => {
  const pick = (list) => list.find(([re]) => re.test(ua))?.[1] ?? "other";
  return pick([[/Edg/, "edge"], [/OPR/, "opera"], [/Firefox|FxiOS/, "firefox"], [/Chrome|CriOS/, "chrome"], [/Safari/, "safari"]]) + "/" +
    pick([[/iPhone|iPad/, "ios"], [/Android/, "android"], [/Windows/, "windows"], [/Mac/, "mac"], [/Linux|CrOS/, "linux"]]);
};
// Homes get a whole IPv6 block and rotate inside it.
export const network = (ip) => (ip.includes(":") && !ip.includes(".") ? ip.split(":").slice(0, 4).join(":") : ip);

export const visitor = (req) => {
  const ua = req.headers["user-agent"] || "", ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (!ua || !ip || BOT.test(ua) || /prefetch/.test(req.headers["sec-purpose"] || "")) return null;
  return { id: hash(network(ip) + "|" + family(ua)), from: hash("rate|" + network(ip)) };
};

export async function tally(who, kind, db) {
  db ??= await connect();
  const now = Date.now();
  if (who) {
    const key = K.rate + who.from + ":" + Math.floor(now / 60_000);
    const [n] = await db.multi().incr(key).expire(key, 90).exec();
    if (n > 60) who = null;
  }
  const m = db.multi().zRemRangeByScore(K.live, 0, now - LIVE_MS);
  if (who && kind === "visit") m.pfAdd(K.all, who.id).zAdd(K.live, { score: now, value: who.id }).expire(K.live, 120);
  if (who && kind === "download") m.pfAdd(K.get, who.id);
  const out = await m.zCard(K.live).pfCount(K.all).pfCount(K.get).exec();
  const [live, visitors, downloads] = out.slice(-3).map(Number);
  return { live, visitors, downloads };
}
