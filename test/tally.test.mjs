// Counting rules, against a small stand-in for Redis. Run: node --test test/tally.test.mjs (after npm install in site/)
import assert from "node:assert/strict";
import test from "node:test";
process.env.COUNT_SALT = "test";
const { tally, visitor } = await import("../site/api/_tally.js");

const fake = () => {
  const s = new Map(), at = (k, make) => s.get(k) ?? (s.set(k, make()), s.get(k));
  const ops = {
    incr: (k) => (s.set(k, (s.get(k) ?? 0) + 1), s.get(k)), expire: () => 1,
    pfAdd: (k, v) => at(k, () => new Set()).add(v) && 1, pfCount: (k) => s.get(k)?.size ?? 0,
    zAdd: (k, { score, value }) => at(k, () => new Map()).set(value, score) && 1, zCard: (k) => s.get(k)?.size ?? 0,
    zRemRangeByScore: (k, a, b) => { for (const [v, t] of s.get(k) ?? []) if (t >= a && t <= b) s.get(k).delete(v); return 0; },
  };
  return { keys: s, multi() { const q = [], m = { exec: async () => q.map((f) => f()) }; for (const o in ops) m[o] = (...a) => (q.push(() => ops[o](...a)), m); return m; } };
};
const FF = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0";
const CH = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36";
const who = (ip, ua, more) => visitor({ headers: { "x-real-ip": ip, "user-agent": ua, ...more } });

test("one person counts once, across refreshes and browser updates", async () => {
  const db = fake();
  for (const ua of [FF, FF, FF.replaceAll("162", "163")]) await tally(who("1.1.1.1", ua), "visit", db);
  assert.deepEqual(await tally(null, "visit", db), { live: 1, visitors: 1, downloads: 0 });
  assert.deepEqual(await tally(who("2.2.2.2", CH), "visit", db), { live: 2, visitors: 2, downloads: 0 });
});
test("downloads are unique and separate from visits", async () => {
  const db = fake(), me = who("1.1.1.1", FF);
  for (let i = 0; i < 3; i++) await tally(me, "download", db);
  assert.deepEqual(await tally(null, "visit", db), { live: 0, visitors: 0, downloads: 1 });
});
test("people leave the live number but stay in the total", async (t) => {
  const db = fake();
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  await tally(who("1.1.1.1", FF), "visit", db);
  t.mock.timers.tick(76_000);
  assert.deepEqual(await tally(null, "visit", db), { live: 0, visitors: 1, downloads: 0 });
});
test("bots, prefetches and missing addresses are not counted", () => {
  for (const ua of ["Googlebot/2.1", "curl/8.0", "Mozilla/5.0 HeadlessChrome/159.0", "WhatsApp/2.2", ""]) assert.equal(who("1.1.1.1", ua), null);
  assert.equal(who("", FF), null);
  assert.equal(who("1.1.1.1", FF, { "sec-purpose": "prefetch" }), null);
});
test("a flood from one address stops counting", async () => {
  const db = fake();
  for (let i = 0; i < 60; i++) await tally(who("1.1.1.1", FF), "visit", db);
  await tally(who("1.1.1.1", CH), "visit", db);
  assert.equal((await tally(null, "visit", db)).visitors, 1);
});
test("only hush keys are touched, and no address is stored", async () => {
  const db = fake();
  await tally(who("9.8.7.6", FF), "visit", db); await tally(who("9.8.7.6", FF), "download", db);
  assert.ok([...db.keys.keys()].every((k) => k.startsWith("hush:")));
  assert.ok(![...db.keys].flatMap(([k, v]) => [k, ...(v.keys?.() ?? [])]).join().includes("9.8.7.6"));
});
