if (typeof importScripts === "function") importScripts("sites.js");

// Work is queued so quick repeats cannot overwrite each other.
let queue = Promise.resolve();
const enqueue = (job) => (queue = queue.then(job).catch(console.error));

chrome.commands.onCommand.addListener((command) =>
  enqueue(async () => {
    const hush = { ...(await chrome.storage.local.get("hush")).hush };
    if (command === "toggle") hush.on = hush.on === false;
    if (command === "panic") hush.panic = !hush.panic;
    await chrome.storage.local.set({ hush });
  }),
);

// Sites the user switched on are exactly the ones the browser says we may access.
const builtIn = HUSH_SITES.flatMap((s) => s.hosts.map((h) => `https://${h}/*`));
const files = { css: ["sites/any.css"], js: ["sites.js", "content.js"] };

const syncSites = async () => {
  const { origins = [] } = await chrome.permissions.getAll();
  const matches = origins.filter((o) => !builtIn.includes(o));
  const old = await chrome.scripting.getRegisteredContentScripts({ ids: ["any"] });
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: ["any"] });
  if (!matches.length) return;
  await chrome.scripting.registerContentScripts([
    { id: "any", matches, excludeMatches: builtIn, ...files, runAt: "document_start", allFrames: true, matchOriginAsFallback: true },
  ]);
};

// Cover tabs that were already open when their site was switched on.
const coverOpenTabs = async (origins) => {
  const url = origins.filter((o) => !builtIn.includes(o));
  if (!url.length) return;
  for (const { id } of await chrome.tabs.query({ url })) {
    const target = { tabId: id, allFrames: true };
    await chrome.scripting.insertCSS({ target, files: files.css }).catch(console.error);
    await chrome.scripting.executeScript({ target, files: files.js }).catch(console.error);
  }
};

chrome.runtime.onInstalled.addListener(() => enqueue(syncSites));
chrome.runtime.onStartup.addListener(() => enqueue(syncSites));
chrome.permissions.onRemoved.addListener(() => enqueue(syncSites));
chrome.permissions.onAdded.addListener(({ origins = [] }) =>
  enqueue(async () => {
    await syncSites();
    await coverOpenTabs(origins);
  }),
);

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (!message?.forget) return;
  enqueue(async () => {
    for (const { id } of await chrome.tabs.query({ url: message.forget })) {
      await chrome.tabs.sendMessage(id, "forget").catch(() => {});
    }
    await chrome.permissions.remove({ origins: [message.forget] });
  }).then(() => reply(true));
  return true;
});
