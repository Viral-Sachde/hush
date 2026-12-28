// Browser tests against local fixtures. No real network is used.
// Usage: node test/run.mjs chrome|chromium|firefox   (after cargo run --release)
// Env: PLAYWRIGHT_CORE=/path/to/playwright-core  FIREFOX=/path/to/firefox  SHOTS=/folder
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as drivers from "./drivers.mjs";

const target = process.argv[2] || "chromium";
const isFirefox = target === "firefox";
const here = fileURLToPath(new URL(".", import.meta.url));
const dist = join(here, "../dist", isFirefox ? "firefox" : "chrome");
if (!existsSync(join(dist, "manifest.json"))) throw new Error("Run cargo run --release first");
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const pages = {
  "web.whatsapp.com": readFileSync(join(here, "fixture.html"), "utf8"),
  "mail.example": readFileSync(join(here, "mail.html"), "utf8"),
  "other.example": readFileSync(join(here, "mail.html"), "utf8"),
};
const RULES = ["messages", "previews", "names", "photos", "media", "composer"];
const DEFAULTS = { on: true, panic: false, blur: 8, peek: true, off: {} };

let failed = 0, passed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function check(name, fn) {
  let bad = "";
  try {
    const r = await Promise.race([fn(), sleep(10000).then(() => "timed out")]);
    if (r !== true) bad = typeof r === "string" ? r : JSON.stringify(r);
  } catch (e) { bad = e.message.split("\n")[0]; }
  bad ? failed++ : passed++;
  console.log(`${bad ? "FAIL" : "pass"}  ${name}${bad ? `: ${bad}` : ""}`);
}
// Retries until true, so storage events and transitions can settle.
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const last = await fn();
    if (last === true || Date.now() > end) return last;
    await sleep(40);
  }
}
const none = (list) => list.length === 0 || list.join(" | ");
const start = (dir, colorScheme = "light") =>
  isFirefox ? drivers.firefox({ dist: dir, pages, colorScheme }) : drivers.chrome({ dist: dir, pages, channel: target, colorScheme });

const snap = async (page, name) => { if (shots) { await sleep(300); await page.shot(join(shots, `${target}-${name}.png`)); } };
const center = (page, sel) => page.eval((s) => {
  const el = document.querySelector(s); el.scrollIntoView({ block: "center" });
  const r = el.getClientRects()[0]; return [r.x + r.width / 2, r.y + r.height / 2];
}, sel);
const hover = async (page, sel) => page.move(...(await center(page, sel)));
const click = async (page, sel) => page.click(...(await center(page, sel)));
const set = (ext, patch) => ext.eval((hush) => chrome.storage.local.set({ hush }), { ...DEFAULTS, ...patch });
const get = (ext) => ext.eval(async () => (await chrome.storage.local.get("hush")).hush ?? {});

// Every private part must match the rules that are off, with exactly one blur each.
const audit = (page, off = []) => page.eval((off) => {
  const bad = [];
  for (const el of document.querySelectorAll("[data-p]")) {
    const want = el.dataset.p.split(" ").some((r) => !off.includes(r)) ? 1 : 0;
    const n = blurOf(el).length;
    if (n !== want) bad.push(`${el.dataset.p} "${(el.textContent.trim() || el.tagName).slice(0, 24)}" blurs=${n} want=${want}`);
  }
  for (const el of document.querySelectorAll("[data-ok]")) if (blurOf(el).length) bad.push(`control "${el.textContent}" blurred`);
  return bad;
}, off);

async function whatsapp() {
  const b = await start(dist);
  console.log(`# ${b.name}`);
  try {
    const page = await b.open("https://web.whatsapp.com/");
    await page.move(2, 798);
    await check("nothing private was readable in any frame while loading", async () => {
      await sleep(300);
      const r = await page.eval(() => ({ leaks: [...leaks], frames, n: document.querySelectorAll("[data-p]").length }));
      return r.frames > 3 && r.n > 45 ? none(r.leaks) : r;
    });
    await check("default: each private part has one blur, controls stay clear", () => until(async () => none(await audit(page))));
    await snap(page, "wa-default");
    await check("new messages never flash readable", async () => {
      await page.eval(async () => { for (let i = 0; i < 40; i++) { addMessage("New secret " + i); await new Promise(requestAnimationFrame); } });
      return none(await page.eval(() => [...leaks]));
    });
    await page.eval(() => { watch = false; });

    const MSG = "#log .selectable-text > [data-p=messages]";
    const n = (sel) => page.eval((s) => blurOf(document.querySelector(s)).length, sel);
    for (const [name, sel] of Object.entries({ message: MSG, preview: "#pane-side [data-p=previews]", name: "#pane-side [data-p=names]", photo: "#pane-side [data-p=photos]", media: "#log [data-testid=image-thumb] img", quote: "#log [data-testid=quoted-message] img", composer: "footer [contenteditable]", "header name": "#main header [data-p=names]", document: "#log [data-testid=document-thumb]" })) {
      await check(`hover reveals ${name}, leaving hides it`, async () => {
        await hover(page, sel);
        const a = await until(async () => (await n(sel)) === 0 || "stayed blurred");
        const others = await page.eval(() => [...document.querySelectorAll("[data-p]")].filter((e) => !blurOf(e).length).length);
        if (a === true && name === "message") await snap(page, "wa-hover");
        await page.move(2, 798);
        const c = await until(async () => (await n(sel)) === 1 || "stayed readable");
        return a === true && c === true ? others <= 3 || `${others} parts revealed at once` : `${a} ${c}`;
      });
    }

    const ext = await b.popup();
    await page.front();
    for (const off of [...RULES.map((r) => [r]), ...RULES.map((r) => RULES.filter((x) => x !== r)), RULES]) {
      await set(ext, { off: { whatsapp: off } });
      await check(`off: ${off.join(" ")}`, () => until(async () => none(await audit(page, off))));
    }
    await check("blur strength applies", async () => {
      await set(ext, { blur: 14 });
      return until(() => page.eval((s) => blurOf(document.querySelector(s))[0] === 14, MSG));
    });
    await check("hover reveal can be turned off", async () => {
      await set(ext, { peek: false });
      await until(() => page.eval(() => document.documentElement.dataset.hushPeek === "off"));
      await hover(page, MSG); await sleep(300);
      return (await n(MSG)) === 1;
    });
    await page.move(2, 798);
    await set(ext, {});
    const flag = (want) => until(async () => { const v = await page.eval(() => document.documentElement.getAttribute("data-hush")); return v === want || `data-hush=${v}`; });
    await check("shortcut turns Hush off and everything is readable", async () => {
      await flag(null); await b.shortcut("toggle");
      const f = await flag("off");
      return f !== true ? f : until(async () => none(await audit(page, RULES)));
    });
    await check("panic shortcut covers the page even when off, and ignores hover", async () => {
      await b.shortcut("panic");
      const f = await flag("panic");
      await hover(page, MSG); await sleep(250);
      await snap(page, "wa-panic");
      await page.move(2, 798);
      return f === true ? page.eval((s) => blurOf(document.querySelector(s))[0] === 28, MSG) : f;
    });
    await check("shortcuts undo themselves", async () => { await b.shortcut("panic"); await flag("off"); await b.shortcut("toggle"); return flag(null); });
    await check("ten quick shortcut presses end where they began", async () => {
      await Promise.all(Array.from({ length: 10 }, () => b.shortcut("toggle")));
      await sleep(400);
      return (await get(ext)).on === true || "ended off";
    });
    await check("broken saved settings still blur", async () => {
      for (const hush of [null, 5, { off: null }, { off: { whatsapp: "x" } }, { blur: "junk" }]) {
        await ext.eval((h) => chrome.storage.local.set({ hush: h }), hush);
        await sleep(80);
        const r = none(await audit(page));
        if (r !== true) return `${JSON.stringify(hush)} ${r}`;
      }
      return true;
    });
    await set(ext, {});

    const popup = await b.popup();
    await popup.size(340, 600);
    await check("popup: WhatsApp rules only, fits the browser's 600px limit", async () => until(() => popup.eval(() => {
      const n = document.querySelectorAll("#sites input").length, h = document.body.scrollHeight, w = document.body.getBoundingClientRect().width;
      return (n === 6 && h <= 600 && w <= 340 && document.getElementById("here").hidden) || `rules=${n} ${w}x${h}`;
    })));
    await snap(popup, "popup");
    await check("popup: every control saves", async () => {
      for (const sel of ["#on", "#peek", "#panic", ...RULES.map((_, i) => `#sites label:nth-child(${i + 1}) input`)]) await click(popup, sel);
      await popup.eval(() => { const e = document.getElementById("blur"); for (let i = 9; i <= 17; i++) { e.value = i; e.dispatchEvent(new Event("input", { bubbles: true })); } });
      return until(async () => {
        const s = await get(ext);
        return (s.on === false && s.peek === false && s.panic === true && s.blur === 17 && s.off.whatsapp?.length === 6) || JSON.stringify(s);
      });
    });
    await check("popup: fast repeated clicks lose nothing", async () => {
      await set(ext, {}); await sleep(200);
      await popup.eval(() => { for (const i of [...document.querySelectorAll("#sites input"), document.getElementById("on")]) i.click(); });
      await sleep(400);
      const s = await get(ext), ui = await popup.eval(() => [...document.querySelectorAll("#sites input, #on")].filter((i) => i.checked).length);
      return (s.off.whatsapp.length === 6 && s.on === false && ui === 0) || JSON.stringify({ s, ui });
    });
    await check("popup: follows a shortcut pressed while open", async () => {
      await b.shortcut("toggle");
      return until(() => popup.eval(() => document.getElementById("on").checked));
    });
    await set(ext, {});
    await page.front();
    await check("a page Hush was not asked to cover is untouched", async () => {
      const p = await b.open("https://other.example/");
      const r = await p.eval(() => ({ hidden: textHidden(bare), attrs: document.documentElement.getAttributeNames().join() }));
      await p.close();
      return (!r.hidden && r.attrs === "lang") || r;
    });
    await page.front();
    await check("a header with no known markers still hides the name", async () => {
      await page.eval(() => { document.querySelector("#main header").innerHTML = "<span id=plain>Orla Fenwick</span>"; });
      return until(() => page.eval(() => blurOf(plain).length === 1));
    });
    await check("speed: 3000 messages", async () => {
      const t = await page.eval(async () => {
        const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        const root = document.documentElement, med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
        for (let i = 0; i < 3000; i++) addMessage("Message " + i);
        await frame();
        const run = async (mode) => {
          mode ? root.setAttribute("data-hush", mode) : root.removeAttribute("data-hush");
          void log.scrollHeight; await frame();
          const out = [];
          for (let i = 0; i < 25; i++) { const t0 = performance.now(); addMessage("x"); getComputedStyle(log.lastElementChild).filter; void log.scrollHeight; out.push(performance.now() - t0); await frame(); }
          return med(out);
        };
        const off = await run("off"), on = await run("");
        const t0 = performance.now(); root.setAttribute("data-hush", "off"); getComputedStyle(log.lastElementChild).filter; void log.scrollHeight;
        return { off, on, toggle: performance.now() - t0 };
      });
      console.log(`      adding a message: ${t.off.toFixed(1)}ms without Hush, ${t.on.toFixed(1)}ms with. Toggle: ${t.toggle.toFixed(0)}ms`);
      return t.on - t.off < 8 || JSON.stringify(t);
    });
    await check("no errors in the page or popup", () => none(b.errors));
  } finally { await b.close(); }
}

async function anySite() {
  // Chrome's permission prompt cannot be clicked by a test, so that build starts with access to
  // mail.example. Firefox goes through the real request with the prompt answered by a pref.
  let dir = dist, tmp;
  if (!isFirefox) {
    tmp = mkdtempSync(join(tmpdir(), "hush-dist-"));
    cpSync(dist, tmp, { recursive: true });
    const m = JSON.parse(readFileSync(join(tmp, "manifest.json")));
    m.host_permissions = ["https://mail.example/*"];
    writeFileSync(join(tmp, "manifest.json"), JSON.stringify(m));
    dir = tmp;
  }
  const b = await start(dir, "dark");
  try {
    let page;
    if (isFirefox) {
      page = await b.open("https://mail.example/");
      await page.front();
    }
    const popup = await b.popup("https://mail.example/inbox");
    await popup.size(340, 600);
    if (isFirefox) {
      await check("any site: popup offers the site and starts off", () => until(() => popup.eval(() => (!here.hidden && !hereOn.checked && sites.hidden && hereText.textContent === "Blur on mail.example") || document.body.innerText)));
      await popup.front();
      await snap(popup, "popup-site-off");
      await click(popup, "#hereOn");
      await check("any site: switching on covers the tab already open", () => until(async () => none(await page.eval(() => unhidden()))));
    }
    const fresh = () => b.open("https://mail.example/");
    await sleep(500);
    page = await fresh();
    await page.move(1200, 700);
    await check("any site: all text is hidden", () => until(async () => none(await page.eval(() => unhidden()))));
    await check("any site: fields, shadow DOM and same-origin frame are hidden", () => until(() => page.eval(() => {
      const bad = [...document.querySelectorAll("input, textarea, button")].filter((e) => !textHidden(e)).map((e) => e.id || e.tagName);
      if (!textHidden(host.shadowRoot.getElementById("shadow"))) bad.push("shadow");
      const f = frame.contentDocument.getElementById("inner");
      if (!f || !textHidden(f)) bad.push("frame");
      return !bad.length || bad.join();
    })));
    await check("any site: pictures, canvas and drawn text are blurred", () => until(() => page.eval(() => {
      const bad = ["photo", "bg", "canvas", "chart"].filter((i) => !/blur\(8px\)/.test(getComputedStyle(document.getElementById(i)).filter));
      return !bad.length || bad.join();
    })));
    await snap(page, "mail");
    await check("any site: hovering shows one paragraph, not the page", async () => {
      await hover(page, "#para");
      const r = await until(() => page.eval(() => !textHidden(para) && !textHidden(para.querySelector("a"))));
      const rest = await page.eval(() => textHidden(bare) && textHidden(subject));
      await snap(page, "mail-hover");
      await page.move(1200, 700);
      return r === true && rest === true && until(() => page.eval(() => textHidden(para)));
    });
    await check("any site: hovering empty page space reveals nothing", async () => { await sleep(150); return none(await page.eval(() => unhidden())); });
    await check("any site: hover works on a picture", async () => {
      return until(async () => {
        await page.move(1200, 700);
        await hover(page, "#photo"); await sleep(150);
        return page.eval(() => getComputedStyle(photo).filter === "none");
      });
    });
    await page.move(1200, 700);
    await check("any site: popup shows its own rules and they work", async () => {
      await popup.front();
      const labels = await until(() => popup.eval(() => (hereOn.checked && [...document.querySelectorAll("#sites label")].map((l) => l.innerText).join() === "Text,Charts and drawn text,Pictures and video") || document.body.innerText));
      if (labels !== true) return labels;
      await snap(popup, "popup-site-on");
      await click(popup, "#sites label:nth-child(1) input");
      const r = await until(() => page.eval(() => !textHidden(bare) && /blur/.test(getComputedStyle(photo).filter)));
      await click(popup, "#sites label:nth-child(1) input");
      return r;
    });
    await check("any site: other sites stay untouched", async () => {
      const p = await b.open("https://other.example/");
      const r = await p.eval(() => !textHidden(bare) && document.documentElement.getAttributeNames().join() === "lang");
      await p.close();
      return r;
    });
    await check("any site: WhatsApp keeps its own rules", async () => {
      const p = await b.open("https://web.whatsapp.com/");
      const r = await until(async () => none(await audit(p)));
      await p.close();
      return r;
    });
    await popup.front();
    await until(async () => none(await page.eval(() => unhidden())));
    await click(popup, "#hereOn");
    await check("any site: switching off clears the open tab", () => until(() => page.eval(() => !textHidden(bare) && getComputedStyle(photo).filter === "none")));
    if (isFirefox) {
      await check("any site: access is given back and a reload stays clear", async () => {
        const has = await until(() => popup.eval(async () => !(await chrome.permissions.contains({ origins: ["https://mail.example/*"] }))));
        const p = await fresh();
        return has === true && p.eval(() => !textHidden(bare));
      });
      await popup.front();
      await click(popup, "#hereOn");
    } else await b.granted(["https://mail.example/*"]);
    await check("any site: switching on again works without a reload", () => until(async () => none(await page.eval(() => unhidden()))));
    await check("any site: no errors", () => none(b.errors));
  } finally {
    await b.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

const results = await Promise.allSettled([whatsapp(), anySite()]);
for (const r of results) if (r.status === "rejected") { failed++; console.error("FAIL  aborted:", r.reason?.stack ?? r.reason); }
console.log(`\n${target}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
