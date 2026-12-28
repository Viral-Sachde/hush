// Small common interface over real Chrome (playwright-core) and real Firefox (WebDriver BiDi).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Gives the popup an active tab, since tests open it as a tab of its own: popup.html#https://site/
const fakeActiveTab = () => {
  if (!location.protocol.endsWith("extension:") || location.hash.length < 2) return;
  const query = chrome.tabs.query.bind(chrome.tabs);
  chrome.tabs.query = (q) => (q.active ? Promise.resolve([{ id: 1, url: location.hash.slice(1) }]) : query(q));
};

export async function chrome({ dist, pages, channel, colorScheme }) {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
  const profile = mkdtempSync(join(tmpdir(), "hush-cr-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel, headless: true, colorScheme, viewport: { width: 1280, height: 800 },
    ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"],
  });
  const cdp = await context.browser().newBrowserCDPSession();
  await context.addInitScript(fakeActiveTab);
  await context.route(/^https?:/, (r) => {
    const body = pages[new URL(r.request().url()).hostname];
    return body ? r.fulfill({ contentType: "text/html", body }) : r.abort();
  });
  const { id } = await cdp.send("Extensions.loadUnpacked", { path: dist });
  const errors = [];
  const open = async (url) => {
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(url);
    return {
      eval: (fn, arg) => page.evaluate(fn, arg),
      move: (x, y) => page.mouse.move(x, y),
      click: async (x, y) => page.mouse.click(x, y),
      front: () => page.bringToFront(),
      shot: (path) => page.screenshot({ path }),
      size: (width, height) => page.setViewportSize({ width, height }),
      close: () => page.close(),
    };
  };
  const worker = async () => context.serviceWorkers()[0] ?? context.waitForEvent("serviceworker", { timeout: 5000 });
  return {
    name: `${channel} ${context.browser().version()}`, errors, open,
    popup: (site = "") => open(`chrome-extension://${id}/popup/popup.html#${site}`),
    // Browser-level shortcuts cannot be typed from a page, so fire the event the browser would.
    shortcut: async (name) => (await worker()).evaluate((n) => chrome.commands.onCommand.dispatch(n), name),
    granted: async (origins) => (await worker()).evaluate((o) => chrome.permissions.onAdded.dispatch({ origins: o }), origins),
    close: async () => { await context.close(); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); },
  };
}

export async function firefox({ dist, pages, colorScheme }) {
  const uuid = "11111111-2222-4333-8444-555555555555";
  const profile = mkdtempSync(join(tmpdir(), "hush-ff-"));
  const prefs = {
    "extensions.webextensions.uuids": JSON.stringify({ "hush@hush.local": uuid }),
    "extensions.webextOptionalPermissionPrompts": false, // say yes to the permission prompt
    "app.update.enabled": false, "datareporting.policy.dataSubmissionEnabled": false,
    "layout.css.prefers-color-scheme.content-override": colorScheme === "dark" ? 0 : 1,
  };
  writeFileSync(join(profile, "user.js"), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n"));
  const bin = process.env.FIREFOX || (process.platform === "darwin" ? "/Applications/Firefox.app/Contents/MacOS/firefox" : "firefox");
  const proc = spawn(bin, ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0", "--remote-allow-system-access", "about:blank"],
    { env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } });
  const url = await new Promise((ok, no) => {
    let log = "";
    proc.stderr.on("data", (d) => { const m = /BiDi listening on (ws:\S+)/.exec((log += d)); if (m) ok(m[1]); });
    proc.on("error", no);
    setTimeout(() => no(new Error("Firefox did not start")), 30000).unref();
  });
  const ws = new WebSocket(`${url}/session`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const waiting = new Map(), errors = [];
  let next = 0;
  const send = (method, params = {}) => new Promise((ok, no) => {
    waiting.set(++next, { ok, no });
    ws.send(JSON.stringify({ id: next, method, params }));
  });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { ok, no } = waiting.get(m.id);
      return m.type === "error" ? no(new Error(`${m.error}: ${m.message}`)) : ok(m.result);
    }
    if (m.method === "log.entryAdded" && m.params.level === "error") errors.push(m.params.text);
    if (m.method !== "network.beforeRequestSent" || !m.params.isBlocked) return;
    const { request, url: target } = m.params.request;
    const body = pages[new URL(target).hostname];
    (body
      ? send("network.provideResponse", { request, statusCode: 200, headers: [{ name: "content-type", value: { type: "string", value: "text/html" } }], body: { type: "string", value: body } })
      : send("network.failRequest", { request })).catch(() => {});
  };
  const evaluate = async (context, expression) => {
    const r = await send("script.evaluate", { expression, target: { context }, awaitPromise: true, userActivation: false });
    if (r.type === "exception") throw new Error(r.exceptionDetails.text);
    return r.result.value === undefined ? undefined : JSON.parse(r.result.value);
  };
  const call = (context, fn, arg) =>
    evaluate(context, `Promise.resolve((${fn})(${JSON.stringify(arg) ?? ""})).then((v) => JSON.stringify(v))`);

  const { capabilities } = await send("session.new", { capabilities: {} });
  await send("session.subscribe", { events: ["network.beforeRequestSent", "log.entryAdded"] });
  await send("network.addIntercept", { phases: ["beforeRequestSent"], urlPatterns: [{ type: "pattern", protocol: "https" }, { type: "pattern", protocol: "http" }] });
  await send("webExtension.install", { extensionData: { type: "path", path: dist } });
  const chromeScope = (await send("browsingContext.getTree", { "moz:scope": "chrome", maxDepth: 0 })).contexts[0].context;

  const wrap = (context) => {
    const pointer = (actions) => send("input.performActions", { context, actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions }] });
    const at = (x, y) => ({ type: "pointerMove", x: Math.round(x), y: Math.round(y) });
    return {
      eval: (fn, arg) => call(context, fn, arg),
      move: (x, y) => pointer([at(x, y)]),
      click: (x, y) => pointer([at(x, y), { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }]),
      front: () => send("browsingContext.activate", { context }),
      shot: async (path) => writeFileSync(path, Buffer.from((await send("browsingContext.captureScreenshot", { context })).data, "base64")),
      size: (width, height) => send("browsingContext.setViewport", { context, viewport: { width, height } }),
      close: () => send("browsingContext.close", { context }),
    };
  };
  const open = async (url) => {
    const { context } = await send("browsingContext.create", { type: "tab" });
    await send("browsingContext.setViewport", { context, viewport: { width: 1280, height: 800 } });
    await send("browsingContext.navigate", { context, url, wait: "complete" });
    return wrap(context);
  };
  return {
    name: `firefox ${capabilities.browserVersion}`, errors, open,
    popup: async (site = "") => {
      const url = `moz-extension://${uuid}/popup/popup.html?${++next}#${site}`;
      const before = new Set((await send("browsingContext.getTree")).contexts.map((c) => c.context));
      await call(chromeScope, (u) => {
        const tab = gBrowser.addTab(u, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
        // With a site, stay on its tab and grant activeTab, as a toolbar click would.
        if (u.endsWith("#")) gBrowser.selectedTab = tab;
        else WebExtensionPolicy.getByID("hush@hush.local").extension.tabManager.addActiveTabPermission(gBrowser.selectedTab);
      }, url);
      for (let i = 0; i < 60; i++) {
        await sleep(50);
        const c = (await send("browsingContext.getTree")).contexts.find((x) => !before.has(x.context) && x.url.startsWith("moz-extension:"));
        if (!c) continue;
        // BiDi refuses input, resizing and screenshots on extension pages, so go around it.
        return {
          ...wrap(c.context),
          size: () => {},
          front: () => {},
          // Firefox only allows permission requests from a genuine click.
          click: (x, y) => call(chromeScope, async ({ u, x, y }) => {
            const tab = gBrowser.tabs.find((t) => t.linkedBrowser.currentURI.spec === u);
            gBrowser.selectedTab = tab;
            await new Promise((r) => setTimeout(r, 120));
            const box = tab.linkedBrowser.getBoundingClientRect();
            for (const type of ["mousedown", "mouseup"]) window.synthesizeMouseEvent(type, box.x + x, box.y + y, { button: 0, clickCount: 1 }, {});
            await new Promise((r) => setTimeout(r, 60));
          }, { u: url, x, y }),
          shot: async (path) => writeFileSync(path, Buffer.from(await call(chromeScope, async (u) => {
            const tab = gBrowser.tabs.find((t) => t.linkedBrowser.currentURI.spec === u);
            const bmp = await tab.linkedBrowser.browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(0, 0, 340, 600), 1, "white");
            const cv = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
            cv.width = 340; cv.height = 600; cv.getContext("2d").drawImage(bmp, 0, 0);
            return cv.toDataURL().split(",")[1];
          }, url), "base64")),
        };
      }
      throw new Error("popup did not open");
    },
    // Runs the key binding Firefox registered for the command.
    shortcut: (name) => call(chromeScope, (key) => {
      const el = [...document.querySelectorAll("keyset[id^=ext-keyset] key")].find((k) => k.getAttribute("key") === key && k.getAttribute("modifiers") === "alt,shift");
      if (!el) throw new Error(`no key ${key}`);
      el.doCommand();
    }, { toggle: "X", panic: "Z" }[name]),
    close: async () => {
      ws.close(); proc.kill();
      if (proc.exitCode === null && !proc.signalCode) await new Promise((r) => proc.on("exit", r));
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
