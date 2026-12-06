// Kaizen Focus — Brave side. The DNS filter does the hard blocking; this adds:
//  • a real block page with unlock buttons (instead of "site can't be reached"),
//  • page titles so the local AI can sort new sites,
//  • closing tabs when a timed site's time ends, and the learning-video restriction.
const CORE = "http://127.0.0.1:4318";
const web = (u) => /^https?:\/\//.test(u || "");
const unknownTabs = new Map(); // tabId -> url waiting for a title

async function api(path, opts) {
  const r = await fetch(CORE + path, { ...opts, headers: { "Content-Type": "application/json" } });
  return r.json();
}
const videoIdOf = (url) => { try { const u = new URL(url); return u.searchParams.get("v") || (u.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/) || [])[2] || null; } catch { return null; } };

async function block(tabId, url) {
  api("/ext/blocked", { method: "POST", body: JSON.stringify({ url }) }).catch(() => {});
  chrome.tabs.update(tabId, { url: chrome.runtime.getURL("block.html?u=" + encodeURIComponent(url)) });
}

async function check(tabId, url, opts = {}) {
  if (!web(url)) return;
  let d;
  try { d = await api("/ext/decide?url=" + encodeURIComponent(url)); } catch { return; } // core down: DNS still enforces
  if (d.action === "block" && d.musicApp) {
    // Music exception (a site ability from its data): a playlist link, or a song inside one, opens in the music app instead.
    try {
      const u = new URL(url), list = u.searchParams.get("list");
      if (list) {
        const m = await api("/ext/decide?url=" + encodeURIComponent(`https://${d.musicApp}/`));
        if (m.action === "allow") {
          const v = u.searchParams.get("v");
          return chrome.tabs.update(tabId, { url: v ? `https://${d.musicApp}/watch?v=${v}&list=${list}` : `https://${d.musicApp}/playlist?list=${list}` });
        }
      }
    } catch {}
  }
  // Paused session (you left it 5+ min): an open tab is left alone (it reopens by itself when you come back to it);
  // a new visit goes to the block page, which reopens it automatically.
  if (d.action === "block" && d.resumable && opts.sweep) return;
  if (d.action === "block") return block(tabId, url);
  if (d.restrictVideo) {
    if (videoIdOf(url) !== d.restrictVideo) return block(tabId, url); // learning pass opens one video only
  }
  if (d.unknown) unknownTabs.set(tabId, url);
}

async function classifyWhenTitled(tabId, tab) {
  const url = unknownTabs.get(tabId);
  if (!url || !tab.title || tab.title === url) return;
  unknownTabs.delete(tabId);
  try {
    const d = await api("/ext/classify", { method: "POST", body: JSON.stringify({ url: tab.url || url, title: tab.title }) });
    if (d.action === "block") block(tabId, tab.url || url);
  } catch {}
}

// Check before loading (DNS-blocked pages never "commit"), and again on errors and commits.
chrome.webNavigation.onBeforeNavigate.addListener((e) => { if (e.frameId === 0) check(e.tabId, e.url); });
chrome.webNavigation.onErrorOccurred.addListener((e) => { if (e.frameId === 0 && !String(e.error).includes("ABORTED")) check(e.tabId, e.url); });
chrome.webNavigation.onCommitted.addListener((e) => { if (e.frameId === 0) check(e.tabId, e.url); });
chrome.webNavigation.onHistoryStateUpdated.addListener((e) => { if (e.frameId === 0) check(e.tabId, e.url); }); // YouTube/SPA navigation
chrome.tabs.onUpdated.addListener((tabId, info, tab) => { if (info.title || info.status === "complete") classifyWhenTitled(tabId, tab); });
chrome.tabs.onRemoved.addListener((tabId) => unknownTabs.delete(tabId));

// In-tab timer (timer.js): foreground seconds are reported here and forwarded to Kaizen (not while the Mac is locked).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "kaizen-timer") {
    api("/ext/decide?url=" + encodeURIComponent(msg.url)).then((d) => reply(d.action === "allow" && d.timer ? d.timer : d.resumable ? { label: d.budget ? (d.budget[0].toUpperCase() + d.budget.slice(1)) : "30-min pass", remainingSeconds: d.remainingSeconds } : null)).catch(() => reply(null));
    return true;
  }
  if (msg?.type === "kaizen-usage") {
    chrome.idle.queryState(60, (state) => {
      const seconds = state === "locked" ? 0 : msg.seconds;
      api("/ext/usage", { method: "POST", body: JSON.stringify({ url: msg.url, seconds }) }).then(reply).catch(() => reply(null));
    });
    return true;
  }
  // Re-check the tab where it is NOW (not where it was when the message was sent).
  if (msg?.type === "kaizen-expired" && sender.tab) setTimeout(async () => { try { const t = await chrome.tabs.get(sender.tab.id); if (web(t.url)) check(t.id, t.url); } catch {} }, 1500);
});


// Sweep open tabs: windows end, pauses expire, new rules land.
async function sweep() {
  const blockPage = chrome.runtime.getURL("block.html");
  for (const t of await chrome.tabs.query({})) {
    if (web(t.url)) check(t.id, t.url, { sweep: true });
    // A block page whose site is allowed again (time started or extended anywhere: dashboard, popup, another tab) reopens by itself.
    else if (t.url?.startsWith(blockPage)) reopenIfAllowed(t.id, new URL(t.url).searchParams.get("u") || "");
  }
}
async function reopenIfAllowed(tabId, url) {
  if (!web(url)) return;
  try {
    const d = await api("/ext/decide?url=" + encodeURIComponent(url));
    if (d.action !== "allow") return;
    const host = new URL(url).hostname;
    for (let i = 0; i < 20; i++) { const r = await api(`/api/focus/ready?host=${encodeURIComponent(host)}`); if (r.ready) break; await new Promise((ok) => setTimeout(ok, 500)); }
    // Once the filter has flushed the cached "blocked" answers, and ONLY if the tab is still on this block page:
    // the block page usually reopens the site itself; never yank a tab that has already moved on (that caused ERR_FAILED).
    setTimeout(async () => {
      try {
        const t = await chrome.tabs.get(tabId);
        const still = t.url?.startsWith(chrome.runtime.getURL("block.html")) && new URL(t.url).searchParams.get("u") === url;
        if (still) chrome.tabs.update(tabId, { url });
      } catch {}
    }, 1_000);   // ready = the filter flushed the caches (see block.js): no long wait any more
  } catch {}
}
chrome.alarms.create("kaizen-sweep", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "kaizen-sweep") { sweep(); selfUpdate(); } });

// Auto-reload when Kaizen's extension files change on disk (no manual reload in each profile).
let loadedVersion = null;
async function selfUpdate() {
  try {
    const { version } = await api("/ext/version");
    if (loadedVersion === null) loadedVersion = version;
    else if (version !== loadedVersion) chrome.runtime.reload();
  } catch {}
}
selfUpdate();
chrome.runtime.onStartup.addListener(sweep);
chrome.runtime.onInstalled.addListener(sweep);
