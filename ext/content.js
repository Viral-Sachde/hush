// Mirrors saved settings onto <html>. The CSS does all the hiding; page content is never read.
(() => {
  // Injected again after a site was switched off and back on.
  if (globalThis.hushResume) return globalThis.hushResume();

  const root = document.documentElement;
  const site =
    HUSH_SITES.find((s) => s.hosts.includes(location.hostname)) ?? HUSH_SITES.find((s) => s.generic);
  let forgotten = false;

  const set = (name, value) =>
    value ? root.setAttribute(name, value) : root.removeAttribute(name);

  // Damaged settings fall back to blurring.
  const apply = (saved) => {
    const s = saved ?? {};
    const off = s.off?.[site.id];
    const blur = Math.min(20, Math.max(2, Number(s.blur) || 8));
    set("data-hush", forgotten ? "off" : s.panic ? "panic" : s.on === false ? "off" : "");
    set("data-hush-off", Array.isArray(off) ? off.join(" ") : "");
    set("data-hush-peek", s.peek === false ? "off" : "");
    root.style.setProperty("--hush-blur", `${blur}px`);
  };
  const load = () => chrome.storage.local.get("hush").then((r) => apply(r.hush));

  load();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.hush) apply(changes.hush.newValue);
  });
  chrome.runtime.onMessage.addListener((message) => {
    if (message !== "forget") return;
    forgotten = true;
    load();
  });
  globalThis.hushResume = () => {
    forgotten = false;
    load();
  };
})();
