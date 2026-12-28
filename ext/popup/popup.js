"use strict";
(() => {
  const KEY = "hush";
  const $ = (id) => document.getElementById(id);
  const sites = globalThis.HUSH_SITES || [];
  const root = document.documentElement;
  const ruleInputs = [];
  let state = merge();
  const generic = sites.find((s) => s.generic);
  let site = sites.find((s) => !s.generic); // the rules on show
  let here = null; // { host, origin, on } on a page only the generic rules can cover
  let timer = 0;
  let writes = 0;

  function merge(saved) {
    const s = { on: true, panic: false, blur: 8, peek: true, ...saved };
    s.blur = Math.min(20, Math.max(2, Number(s.blur) || 8));
    s.off = { ...s.off };
    return s;
  }

  const offList = (site) => (Array.isArray(state.off[site]) ? state.off[site] : []);

  function build() {
    {
      const group = document.createElement("fieldset");
      const legend = document.createElement("legend");
      legend.textContent = here ? "What to blur" : "Blur on " + site.name;
      const grid = document.createElement("div");
      grid.className = "rules";
      for (const rule of site.rules) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        const text = document.createElement("span");
        input.type = "checkbox";
        text.textContent = rule.label;
        label.append(input, text);
        grid.append(label);
        ruleInputs.push({ input, site: site.id, rule: rule.id });
      }
      group.append(legend, grid);
      $("sites").append(group);
    }
  }

  function render() {
    const { on, panic, blur, peek } = state;
    $("on").checked = on;
    $("peek").checked = peek;
    $("blur").value = blur;
    $("blur").setAttribute("aria-valuetext", blur + " pixels");
    $("blurOut").textContent = blur + " px";
    for (const r of ruleInputs) r.input.checked = !offList(r.site).includes(r.rule);

    root.style.setProperty("--hush-blur", blur + "px");
    root.classList.toggle("hushed", on || panic);
    const status = panic ? "Whole page blurred" : !on ? "Off" : here && !here.on ? "Not on this site" : "On";
    if (here) {
      $("here").hidden = false;
      $("hereText").textContent = "Blur on " + here.host;
      $("hereOn").checked = here.on;
      $("hereHint").hidden = here.on;
      $("sites").hidden = !here.on;
    }
    if ($("status").textContent !== status) $("status").textContent = status;
    $("panic").classList.toggle("active", panic);
    $("panicText").textContent = panic ? "Turn off whole page blur" : "Blur the whole page";

    const off = offList(site.id);
    // The preview is a chat, so on other sites its parts stand for text or media.
    const ruleOf = (el) => !here ? el.dataset.rule : /photos|media/.test(el.dataset.rule) ? "media" : "text";
    $("preview").classList.toggle("panic", panic);
    $("preview").classList.toggle("peek", peek);
    for (const el of $("preview").querySelectorAll("[data-rule]")) {
      el.classList.toggle("blurred", on && !panic && !off.includes(ruleOf(el)));
    }
  }

  function save() {
    clearTimeout(timer);
    timer = 0;
    writes++;
    chrome.storage.local.set({ [KEY]: state }).catch(console.error).then(() => {
      if (--writes === 0) reload();
    });
  }

  // Our own writes echo back late, so storage is only read again once they are all done.
  async function reload() {
    const data = await chrome.storage.local.get(KEY);
    if (writes || timer) return;
    state = merge(data[KEY]);
    render();
  }

  async function findPage() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^https?:/.test(tab.url)) return;
    const { protocol, hostname } = new URL(tab.url);
    const known = sites.find((s) => s.hosts.includes(hostname));
    if (known) return void (site = known);
    const origin = `${protocol}//${hostname}/*`;
    site = generic;
    here = { host: hostname, origin, on: await chrome.permissions.contains({ origins: [origin] }) };
  }

  function bindPage() {
    if (!here) return;
    $("hereOn").addEventListener("change", (e) => {
      // Must be called straight from the click. The background script does the rest,
      // because the permission prompt can close this popup.
      const done = e.target.checked
        ? chrome.permissions.request({ origins: [here.origin] })
        : chrome.runtime.sendMessage({ forget: here.origin }).then(() => false);
      done.catch((err) => (console.error(err), here.on)).then((on) => { here.on = on; render(); });
    });
  }

  function update(patch) {
    state = { ...state, ...patch };
    render();
    save();
  }

  function bind() {
    $("on").addEventListener("change", (e) => update({ on: e.target.checked }));
    $("peek").addEventListener("change", (e) => update({ peek: e.target.checked }));
    $("panic").addEventListener("click", () => update({ panic: !state.panic }));
    $("blur").addEventListener("input", (e) => {
      state = { ...state, blur: Number(e.target.value) };
      render();
      clearTimeout(timer);
      timer = setTimeout(save, 50);
    });
    for (const r of ruleInputs) {
      r.input.addEventListener("change", () => {
        const list = offList(r.site).filter((id) => id !== r.rule);
        if (!r.input.checked) list.push(r.rule);
        update({ off: { ...state.off, [r.site]: list } });
      });
    }
    addEventListener("pagehide", () => { if (timer) save(); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[KEY]) reload();
    });
  }

  render();
  Promise.all([chrome.storage.local.get(KEY), findPage().catch(console.error)]).then(([data]) => {
    state = merge(data[KEY]);
    build();
    render();
    bind();
    bindPage();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("ready")));
  });
})();
