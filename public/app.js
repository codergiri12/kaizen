import { dayEndText } from "/kzday.js";
import { rankedScreen, bindRanked, afterRanked, chipIcon } from "/ranked.js";
import { systemPage, afterSystem, bindSystem } from "/system.js";
import { setCustomEmblems } from "/emblems.js";
import { profileScreen, bindProfile } from "/profile.js";
import { analyticsSection, bindAnalytics } from "/analytics.js";
import { learningScreen, bindLearning, bindCommandBox } from "/learning.js";
import { bindDay, habitsScreen, bindHabitEditor } from "/day.js";
import { bindQuests } from "/quests.js";
import { homeScreen, afterHome, questsPage, applyQuestFilters, bindHome, innerHeader } from "/home.js";
import { handbookPage, bindHandbook } from "/handbook.js";
import { bindMatchWhy } from "/match-why.js";
import { seasonPage, shopPage, bagPage, bindEconomy, collectOnOpen, afterSeason } from "/economy.js";
// New UI (F31): Home HUD + frameless inner pages. The old Day page and its ?ui=old comparison switch were removed 4 Dec.
const newUI = () => true;
// Kaizen dashboard (vanilla JS, no build step).
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(path, { ...opts, headers: { "Content-Type": "application/json" }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
};
const mm = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const untilText = (ms) => { const s = Math.max(0, (ms - Date.now()) / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : mm(s); };
const timeText = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function toast(text, err) {
  const t = $("#toast"); t.textContent = text; t.className = "toast show" + (err ? " err" : "");
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = "toast"; }, Math.max(3200, text.length * 60));
}
async function act(fn, ok) { try { const r = await fn(); if (r?.pending) toast("Requested. It applies in 1 hour, unless you cancel."); else if (ok) toast(ok); await render(); return r; } catch (e) { toast(e.message, true); } }

/** Small modal for "why?" and "which site?". Resolves to the text or null. */
function ask({ title, help = "", label = "", value = "", placeholder = "", ok = "Continue", confirm = false }) {
  const d = $("#ask");
  $("#askInput").style.display = $("#askLabel").style.display = confirm ? "none" : "";
  $("#askTitle").textContent = title; $("#askHelp").textContent = help; $("#askLabel").textContent = label;
  $("#askInput").value = value; $("#askInput").placeholder = placeholder; $("#askOk").textContent = ok;
  d.showModal(); $("#askInput").focus();
  return new Promise((res) => { d.onclose = () => res(d.returnValue === "ok" ? (confirm ? "yes" : $("#askInput").value.trim()) : null); });
}

// Click outside a popup closes it, for every <dialog>. Only when the press AND the release land on the dark area,
// so dragging a text selection out of a field doesn't close it. close("cancel") so a prompt never reads as "OK".
let pressOutside = null;
const outsideBox = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
document.addEventListener("pointerdown", (e) => { const d = e.target.closest?.("dialog[open]"); pressOutside = d && e.target === d && outsideBox(d, e) ? d : null; }, true);
document.addEventListener("click", (e) => { const d = pressOutside; pressOutside = null; if (d?.open && e.target === d && outsideBox(d, e)) d.close("cancel"); }, true);

// One look: Arena (set on <html data-theme="arena">).
localStorage.removeItem("kaizen-theme");

// Focus v2: one card. Time today (free minutes + paid time), Blocked (categories + your sites, a box to block more),
// Exceptions. Top chips: Clean day and the Pay & watch price. Icons: categories from config, sites = their real favicon.
// A failed load (server busy restarting, slow first fetch) falls back to the letter tile instead of a blank box.
const siteIcon = (host) => { const h = encodeURIComponent(host); return `<img class="fv-fav" src="/api/focus/icon/${h}" alt="" onerror="this.onerror=null;this.src='/api/focus/icon/${h}?letter=1'">`; };
const minsOf = (sec) => Math.ceil(Math.max(0, sec) / 60);
function fvTimeCard(c) {
  const right = c.paid ? `<b>${minsOf(c.leftSeconds)}</b> / ${minsOf(c.totalSeconds)} min`
    : c.leftSeconds > 0 ? `<b>${minsOf(c.leftSeconds)}</b> / ${minsOf(c.freeSeconds)} min free` : `<b>0</b> / ${minsOf(c.freeSeconds)} min · pay on the site`;
  const pct = c.totalSeconds ? Math.round((100 * c.leftSeconds) / c.totalSeconds) : 0;
  return `<div class="fv-tc${c.running ? " run" : ""}">${siteIcon(c.host)}<div class="fv-tt"><div class="fv-th"><b>${esc(c.name)}</b>${c.paid ? '<span class="fv-tag">● PAID</span>' : ""}<span class="fv-tn">${right}</span></div>
    <span class="fv-tb"><i style="width:${pct}%${c.paid ? ";background:#ffd23f" : ""}${!c.started && !c.paid ? ";opacity:.45" : ""}"></i></span></div></div>`;
}
function fvLeft(sec) { const m = Math.max(1, Math.round(sec / 60)); return m >= 120 ? `${Math.round(m / 60)} h left` : `${m} min left`; }
function focusV2(f) {
  const cat = (c) => `<span class="fv-cat"><span class="fv-ic" style="background:${c.ui?.color || "#7d8cc4"}"><svg viewBox="0 0 24 24">${c.ui?.svg || ""}</svg></span>${esc(c.name)}${c.locked ? '<span class="fv-lock">never</span>' : ""}</span>`;
  const mine = (m) => `<span class="fv-cat">${siteIcon(m.domain)}${esc(m.domain)}${m.until ? `<span class="fv-lock" style="color:#9fb0e6">${fvLeft(m.leftSeconds)}</span>` : ""}</span>`;
  const exc = (x) => `<span class="fv-cat">${siteIcon(x.domain)}${esc(x.domain)}<button class="fv-x" type="button" data-unexc="${esc(x.domain)}" title="Remove (blocks it again now)" aria-label="Remove ${esc(x.domain)}">×</button></span>`;
  return `<div class="panel fv-card">
    ${f.time.length ? `<h2 class="fv-h">Time today</h2><div class="fv-tw">${f.time.map(fvTimeCard).join("")}</div>` : ""}
    <div class="fv-hrow"${f.time.length ? "" : ' style="margin-top:0"'}><h2 class="fv-h">Blocked</h2>
      <form id="fvBlock" class="fv-add"><input id="fvBlockInput" name="text" placeholder="Block a website… e.g. amazon.in" aria-label="Block a website" autocomplete="off"><button class="btn small primary" type="submit">Block</button></form></div>
    <div class="fv-cats">${f.blocked.map(cat).join("")}${f.mine.map(mine).join("")}</div>
    ${f.exceptions.list.length ? `<h2 class="fv-h" style="margin-top:20px">Exceptions <span class="fv-cnt">${f.exceptions.usedThisWeek} / ${f.exceptions.perWeek} new this week</span></h2>
      <div class="fv-cats">${f.exceptions.list.map(exc).join("")}</div>` : ""}
  </div>`;
}
function focusChips(f) {
  const ok = f.cleanToday;
  return `<div class="fv-chips">
    <span class="fv-chip${ok ? "" : " lost"}"><i class="dot"></i>${ok ? "Clean day" : "Clean day lost (paid)"}</span>
    <span class="fv-chip"><span>💸 Watch anything blocked: <span class="y">−${f.rp.costs.pass} RP</span> / ${f.settings.passMinutes} min</span></span>
  </div>`;
}

// ---------- screens ----------
const screens = {
  async lobby() { return homeScreen(api); },   // "lobby", not "home": Home is also a Discipline id
  async quests() { return questsPage(api); },
  async season() { return seasonPage(api); },      // F32: real data (layout to be redesigned later with the player)
  async shop() { return shopPage(api); },
  async bag() { return bagPage(api); },
  async guide() { return handbookPage(api); },   // the Guide
  async ranked() { return rankedScreen(api); },
  async system() { return systemPage(api); },   // System dashboard
  async profile() { return profileScreen(api); },
  async learning() { return learningScreen(api); },

  async focus() {
    const [f, un] = await Promise.all([api("/api/focus"), api("/api/system/uninstall")]);
    state.costs = f.rp.costs; unWaitDays = un.waitDays;
    // Removing the blocker (DNS filter; the game and data stay): a quiet link at the very END of the page, like "delete account"
    // on other sites ("make it look not flashy … keep it in the end"). Rendered after Analytics via pageFooters.
    pageFooters.focus = un.ready ? `<div class="fv-remove">Unlocked: run <code>kaizen uninstall</code> in Terminal to switch the Focus blocker off.</div>`
      : un.pending ? `<div class="fv-remove">Removing the Focus blocker · unlocks in ${untilText(un.pending.effective_at)} · <button type="button" class="fv-link" data-cancel="${un.pending.id}">keep it</button></div>`
      : `<div class="fv-remove"><button type="button" class="fv-link" data-uninstall="1">Remove the Focus blocker</button></div>`;
    return `<div class="row" style="align-items:center;gap:18px"><h1 style="font-size:34px">Focus</h1>${focusChips(f)}</div>${focusV2(f)}`;
  },
};

let unWaitDays = "";
const pageFooters = {};   // quiet links a screen puts at the very end of its page (after Analytics)
const UNWAIT = () => unWaitDays;
const cost = (k) => state.costs?.[k] !== undefined ? `−${state.costs[k]} RP` : "";

// ---------- events ----------
const state = { check: null, used: 0, costs: null };
document.addEventListener("click", async (e) => {
  const t = e.target.closest("button"); if (!t) return;
  const d = t.dataset;
  if (d.cancel) act(() => api(`/api/loosens/${d.cancel}`, { method: "DELETE" }), "Cancelled. Stayed focused.");
  if (d.unexc) act(() => api(`/api/focus/exceptions/${encodeURIComponent(d.unexc)}`, { method: "DELETE" }), `${d.unexc} is blocked again`);
  if (d.uninstall) { const reason = await ask({ title: "Remove the Focus blocker?", help: `This starts a ${UNWAIT()}-day wait you can cancel any time. After it, "kaizen uninstall" switches off the DNS filter (your game and data stay). For something today, use Pay & watch on the blocked page.`, label: "Why? (one line)", ok: "Request removal" }); if (reason) act(() => api("/api/system/uninstall", { method: "POST", body: { reason } }), `Requested. Unlocks in ${UNWAIT()} days.`); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id === "fvBlock") {
    e.preventDefault(); const input = e.target.querySelector("input"), text = input.value.trim(); if (!text) return;
    const btn = e.target.querySelector("button"); btn.disabled = true;
    try {
      let r = await api("/api/focus/block", { method: "POST", body: { text } });
      if (r.needsConfirm) {   // the local AI read a name: show what it understood before anything is blocked
        const how = r.minutes ? `for ${r.minutes >= 120 ? Math.round(r.minutes / 60) + " hours" : r.minutes + " min"}` : r.dayEnd ? "until the day end" : "for good (it can't be taken off by hand)";
        const ok = await ask({ title: `Block ${r.sites.join(", ")} ${how}?`, help: "The local AI read your words as these websites. Check them: Cancel if it's wrong and type the website itself.", ok: "Block", confirm: true });
        if (!ok) { btn.disabled = false; return; }
        r = await api("/api/focus/block", { method: "POST", body: { text, confirm: true } });
      }
      const done = r.results.filter((x) => x.done).map((x) => x.domain), skip = r.results.filter((x) => !x.done);
      toast([done.length ? `✓ ${done.join(", ")} blocked${r.until ? ` until ${new Date(r.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}` : "", ...skip.map((x) => `${x.domain || x.site}: ${x.why}`)].filter(Boolean).join("\n"), !done.length && skip.some((x) => !x.already));
      input.value = ""; await render();
    } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
    return;
  }
});

// ---------- router ----------
async function render() {
  const NEW = newUI(), start = NEW ? "lobby" : "day";
  let name = location.hash.replace("#/", "") || start;
  if (name === "day") name = "lobby";                             // old #/day links open Home
  const habitD = !screens[name] && DISCIPLINES.find((d) => d.id === name);   // Body, Mind, Home… share one habit screen
  if (habitD) screens[name] = () => habitsScreen(api, habitD);
  const screen = screens[name] ? name : start;
  document.body.classList.toggle("mode-home", NEW && screen === "lobby");
  document.body.classList.toggle("mode-inner", NEW && screen !== "lobby");
  document.querySelectorAll("[data-nav]").forEach((a) => { if (a.dataset.nav === screen || (a.dataset.members || "").split(" ").includes(screen)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  // Switching pages ("going into that is taking time"): show this page as it was last time AT ONCE, then replace it
  // with fresh data a moment later. Same page (the 5-second refresh) never repaints from the cache.
  const VC = (render.cache ||= {}), switching = render.last !== screen;
  if (switching && VC[screen]) $("#view").innerHTML = VC[screen];
  try { const l = await api("/api/loosens"); state.used = l.usedThisWeek; } catch {}
  const focused = document.activeElement?.id;
  // Every Discipline page ends with its Analytics (from the registry, so new Disciplines get it too).
  const disc = screen === "lobby" ? null : DISCIPLINES.find((x) => x.id === screen);
  const keep = [".hud .centre", ".ibody"].map((s) => [s, $(s)?.scrollTop || 0]), same = render.last === screen; render.last = screen;
  try {
    delete pageFooters[screen];
    const body = (await screens[screen]()) + (disc ? await analyticsSection(api, disc).catch(() => "") : "") + (pageFooters[screen] || "");
    // New pages carry the title in the header; older pages (Ranked, Profile, Disciplines) already open with their own
    // heading, so ← and 🏠 float beside it instead of repeating it.
    const title = { quests: "Quests", season: "Season pass", shop: "Shop", bag: "Bag", guide: "Guide", system: "System" }[screen] || "";
    // Text typed in a chat box survives a redraw (the 5-second refresh, or the reply's re-render; e2e CH-UI6).
    const typed = ["dayChatIn", "lnChatIn", "jhChatIn"].map((id) => [id, document.getElementById(id)?.value]).filter(([, v]) => v);
    $("#view").innerHTML = NEW && screen !== "lobby" ? `${innerHeader(title)}<main class="ibody${title ? "" : " bare"}">${body}</main>` : body;
    VC[screen] = $("#view").innerHTML;
    for (const [id, v] of typed) { const el = document.getElementById(id); if (el && !el.value) el.value = v; }
  } catch (e) {   // an error page keeps ← and 🏠, so a broken screen never traps you
    const msg = `<div class="panel"><strong class="bad">Couldn't load: ${esc(e.message)}</strong></div>`;
    $("#view").innerHTML = NEW && screen !== "lobby" ? `${innerHeader("")}<main class="ibody bare">${msg}</main>` : NEW ? `${innerHeader("Home")}<main class="ibody">${msg}</main>` : msg;
    if (NEW && screen === "lobby") document.body.classList.replace("mode-home", "mode-inner");
  }
  if (same) for (const [s, y] of keep) if ($(s)) $(s).scrollTop = y;   // the 5-second refresh keeps your place
  if (focused && document.getElementById(focused)) document.getElementById(focused).focus();
  if (screen === "ranked") afterRanked();
  if (screen === "lobby") afterHome(api);
  if (screen === "season") afterSeason();
  if (screen === "quests") applyQuestFilters();
  if (screen === "system") afterSystem(api);
}
bindRanked(() => render());
bindSystem(api, () => render());
bindProfile(() => render());
bindLearning(api, () => render(), ask, toast);
bindCommandBox();
bindDay(api, () => render(), toast);
bindQuests(api, () => render(), toast);
bindHabitEditor(api, () => render(), toast);
bindAnalytics(() => render());
bindHome();
bindMatchWhy(); bindHandbook(() => render()); bindEconomy(api, () => render(), toast);
// Inner pages: ← goes back (or Home when there is nothing to go back to).
document.addEventListener("click", (e) => { if (!e.target.closest?.("[data-back]")) return; e.preventDefault(); if (render.depth > 0) history.back(); else location.hash = "#/lobby"; });
// Header status: silent when healthy, a short red warning only when something needs attention.
async function health() {
  const warn = [];
  try {
    const [h, f] = await Promise.all([api("/api/health"), api("/api/system/filter")]);
    // The Kaizen day's start (release 1): pages use it via /kzday.js. Kept from the last good answer if health fails.
    window.KZ_DAY_START = h.dayStartsAt || window.KZ_DAY_START || "00:00"; try { localStorage.setItem("kz-day-start", window.KZ_DAY_START); } catch {}
    sandboxBar(h);
    // The season line follows the real season (it used to be fixed text).
    if (h.season) $("#seasonLine").textContent = h.season.n === 0 ? `${h.season.name} · Season 1 starts 1 Jan 2027`
      : `${h.season.name} · ends ${new Date(h.season.end + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
    if (!h.ai) warn.push("Local AI is off: new sites aren't being sorted (start Ollama)");
    // Pub/sub: a paused subscriber (its events wait, nothing is lost) or an unreachable source (another app a module reads).
    for (const x of h.events?.stuck || []) warn.push(`${x.subscriber[0].toUpperCase()}${x.subscriber.slice(1)} paused (${x.retries} tries): ${String(x.last_error).slice(0, 80)}`);
    for (const x of h.events?.sources || []) warn.push(x.error);
    const c = f.checks || {};
    if (f.installed && c.at && (c.filter === false || c.dns === false)) warn.push("Filter isn't working: run kaizen status");
    if (f.installed && c.braveDns === false) warn.push("Brave's secure DNS skips the filter");
  } catch { warn.push("Kaizen core is off: run kaizen install-agent"); }
  const el = $("#health");
  el.innerHTML = warn.map((w) => `<span class="bad" style="font-weight:700">${esc(w)}</span>`).join(" · ");
  el.hidden = !warn.length;
  el.previousElementSibling.hidden = !warn.length; // the "·" separator
}
// SANDBOX: a red bar with the time machine (only when the server runs as a sandbox). The browser follows the sandbox clock.
function sandboxBar(h) {
  if (!h.sandbox) return;
  window.KZ_SANDBOX = true;
  window.KZ_OFFSET = h.time - Date.now();
  let b = document.getElementById("sandboxBar");
  if (!b) {
    b = document.createElement("div"); b.id = "sandboxBar"; b.className = "sb-bar"; document.body.prepend(b);
    b.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-sb]"); if (!t) return;
      const body = t.dataset.sb === "h" ? { hours: 1 } : t.dataset.sb === "day" ? { nextDay: true, at: "07:00" } : t.dataset.sb === "mon" ? { nextMonday: true, at: "07:00" }
        : { to: b.querySelector("input").value };
      if (t.dataset.sb === "to" && !body.to) return;
      const r = await api("/api/sandbox/time", { method: "POST", body });
      toast(`Sandbox time: ${new Date(r.now).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${r.scored.length ? ` · scored ${r.scored.map((d) => `${d.date} ${d.result} ${d.delta >= 0 ? "+" : ""}${d.delta}`).join(", ")}` : ""}`);
      await health(); render();
    });
  }
  const at = new Date(h.time).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  b.innerHTML = `<b>SANDBOX</b><span>test copy · nothing here touches your real data</span><span class="grow"></span><span>🕑 ${at}</span>
    <button type="button" data-sb="h">+1 hour</button><button type="button" data-sb="day">Next day 07:00</button><button type="button" data-sb="mon">Next Monday</button>
    <input type="datetime-local" aria-label="Jump to"><button type="button" data-sb="to">Go</button>`;
  document.body.style.setProperty("--sbh", b.offsetHeight + "px");   // the Home HUD and inner pages sit under the bar
}
window.addEventListener("hashchange", () => { render.depth = (render.depth || 0) + 1; render(); });
// A module with its own page (manifest ui.page) ships it in modules/<id>/public/page.js (+ page.css), served at /m/<id>/.
// It exports screen(api) and optionally bind(api, rerender, ask, toast); no module is ever imported here by name.
async function loadModulePages(items) {
  for (const d of items.filter((x) => x.ui?.page)) {
    try {
      if (d.ui.pageCss) document.head.insertAdjacentHTML("beforeend", `<link rel="stylesheet" href="/m/${d.id}/page.css">`);
      const m = await import(`/m/${d.id}/page.js`);
      screens[d.id] = () => m.screen(api); m.bind?.(api, () => render(), ask, toast);
      if (location.hash === `#/${d.id}`) render();
    } catch (e) { console.error(`[module page] ${d.id}:`, e); }
  }
}
// Sidebar Disciplines come from the registry (never a hand-written list), so a new Discipline appears by itself.
let DISCIPLINES = [];
// The avatar shows the first letter of the Profile name (kaizen name "<name>").
fetch("/api/profile").then((r) => r.json()).then((p) => { const n = (p?.player?.name || "Player").trim(); window.KZ_USER = n; document.querySelectorAll(".avatar, .me .face").forEach((a) => (a.textContent = n.charAt(0).toUpperCase())); }).catch(() => {});
const navDisciplines = fetch("/api/disciplines").then((r) => r.json()).then(({ items }) => {
  DISCIPLINES = items; window.KZ_DISCIPLINES = items; loadModulePages(items);
  // Disciplines sharing ui.group (Body · Mind · Home) become ONE tile with their icons in a row; ungrouped ones come first.
  const solo = items.filter((d) => !d.ui.group), groups = {};
  for (const d of items.filter((d) => d.ui.group)) (groups[d.ui.group] ||= []).push(d);
  const one = (d) => `<a href="#/${d.id}" data-nav="${d.id}"><span class="nav-ic" aria-hidden="true"><svg viewBox="0 0 24 24">${d.ui.icon}</svg></span><span class="nav-label">${esc(d.name)}</span></a>`;
  const ORDER = { body: 0, mind: 1, home: 2 };
  const group = (ms) => { ms.sort((a, b) => (ORDER[a.id] ?? 9) - (ORDER[b.id] ?? 9));
    return `<a href="#/${ms[0].id}" data-nav="${ms[0].id}" data-members="${ms.map((m) => m.id).join(" ")}" class="nav-group"><span class="nav-ic nav-ic-group" aria-hidden="true">${ms.map((m) => `<svg viewBox="0 0 24 24">${m.ui.icon}</svg>`).join("")}</span><span class="nav-label">${ms.map((m) => esc(m.name)).join(" · ")}</span></a>`; };
  document.getElementById("navDisciplines").innerHTML = solo.map(one).join("") + Object.values(groups).map(group).join("");
}).catch(() => {});
// The clock offset (sandbox) must be known before the first render, so health() goes first.
// Multiplier kinds (old habit, 2nd miss, loss streak, weekend…) are data from the Balance module; tags render any kind.
const modsReady = fetch("/api/mods").then((r) => r.json()).then((m) => { window.KZ_MODS = m; }).catch(() => {});
Promise.all([fetch("/api/emblems").then((r) => r.json()).then((e) => setCustomEmblems(e.custom)).catch(() => {}), navDisciplines, modsReady, health().catch(() => {})]).finally(async () => {
  await render();
  if (newUI()) collectOnOpen(api).then(() => render()).catch(() => {});   // F32 E-E: pending rewards open on app open, one pop-up
});
setInterval(() => { if (!$("#ask").open && !document.querySelector("dialog[open]") && !document.querySelector(".fm-rules[open]") && !document.getElementById("habitEdit")?.open && !document.getElementById("timedEdit")?.open && document.activeElement?.tagName !== "INPUT" && !document.activeElement?.matches?.("[data-hedit],[data-hwait]") && !document.getElementById("hlWait")?.open && !document.getElementById("hlCard")?.classList.contains("on") && !document.querySelector(".ln-swatches:not([hidden]), .ln-goal.dragging") && !location.hash.includes("ranked") && !location.hash.includes("profile") && !location.hash.includes("bag")) render(); }, 5000);
setInterval(health, 30000);
// Sandbox: time can jump through the API (tests, scripts), so the bar and the page clock catch up within 5 s.
setInterval(() => { if (window.KZ_SANDBOX) health().catch(() => {}); }, 5000);

// ---------- keyboard shortcuts ----------
// p → Profile · ← / → → previous / next tab in the sidebar order (read from the sidebar itself, so new Disciplines join automatically).
// Ignored while typing, in a dialog, or with a modifier key held.
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const t = e.target;
  if (t.closest?.("input, textarea, select, [contenteditable='true'], dialog[open]") || document.querySelector("dialog[open]")) return;
  if (e.key === "p" || e.key === "P") { e.preventDefault(); location.hash = "#/profile"; return; }
  if ((e.key === "h" || e.key === "H") && newUI()) { e.preventDefault(); location.hash = "#/lobby"; return; }
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const links = [...document.querySelectorAll(".side-nav [data-nav]")];
  // A group tile is one stop for ←/→, but inside it the arrows walk its members (Body → Mind → Home) first.
  const tabs = links.flatMap((a) => a.dataset.members ? a.dataset.members.split(" ") : [a.dataset.nav]);
  if (!tabs.length) return;
  const cur = (location.hash.replace("#/", "").replace(/^lobby$/, "day") || "day"), i = tabs.indexOf(cur);
  const next = i < 0 ? (e.key === "ArrowRight" ? 0 : tabs.length - 1) : (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
  e.preventDefault();
  location.hash = "#/" + tabs[next];
});
