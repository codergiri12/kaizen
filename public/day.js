// Day screen (home): today's board across every Discipline, the Guide, to-dos and tasters. Kaizen 2.0:.
import { chipIcon, matchHead, ptsTag } from "/ranked.js";
import { modTags, modLegend } from "/mods.js";
import { registerCommands } from "/learning.js";
import { habitIcon, habitColor, ICON_LIST, COLOR_LIST } from "/habit-icons.js";
import { eventBanner, rescueCard, questsSection, questMarks, showChest } from "/quests.js";
let QMARK = new Map();     // habit id → quests it moves (◆ marker, mock page 3)
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const GAIN = "#2fe3c0", LOSS = "#ff7a59", YEL = "#ffd23f", LAV = "#b69cff", MUTE = "#7d8cc4";
registerCommands("dayChatIn", "daySuggest", [
  ["@done", "log a habit today: add “min”, “over” or a number", "@done meditation min"],
  ["@undo", "un-log a habit", "@undo cold bath"],
  ["@add-habit", "new habit: opens the interview", "@add-habit cold bath at 8am, 2 days a week"],
  ["@weights", "set a habit's gain and miss", "@weights gym big medium"],
  ["@edit", "change habits: several at once", "@edit gym at 7am, meditation soft 3 days"],
  ["@remove", "delete a habit (history kept)", "@remove sunlight"],
]);
// Extra icons for this screen (24px stroke).
const IC = {
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M12 9v11M4 13h16M12 9c-1.5-3-5-4-5-1.5S10 9 12 9zm0 0c1.5-3 5-4 5-1.5S14 9 12 9z"/>',
  ladder: '<path d="M7 3v18M17 3v18M7 7h10M7 12h10M7 17h10"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};
// The browser's "now" follows the sandbox clock when there is one (KZ_OFFSET); otherwise it is just now.
import { kzNow, hmNow, laterHM, laneTime, kzToday, kzAddDays, dayEndText } from "/kzday.js";   // the Kaizen day (release 1): same rule as the server
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const svg = (p, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="#10162e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const tile = (d, icon = d.ui.icon, tip = d.name) => `<i class="day-ic" style="background:${d.ui.color}" title="${esc(tip)}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#10162e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></i>`;
/** A habit's colour: picked (spec.color) → its icon's → its Discipline's ("water can get blue color"). */
const hcolor = (h, d) => habitColor(h.title, h.spec?.icon, h.spec?.color, d.ui.color);
const htile = (h, d) => tile({ ...d, ui: { ...d.ui, color: hcolor(h, d) } }, habitIcon(h.title, d.ui.icon, h.spec?.icon), `${d.name} · ${h.title}`);
const KIND_C = { forcing: LOSS, soft: YEL, bonus: GAIN };
const fallbackD = (id) => ({ id, name: id, ui: { color: "#c9d4ff", icon: "" } });

// Every habit the screen shows, by id (for the log dialog).
const H = new Map();

/** The round button on a card: empty = log; ✓ Full · M Min · ★ Over; 🔒 closed. */
function logBtn(h, st) {
  if (st.locked) return `<span class="day-done locked" title="Unlocks at level ${h.level}">🔒</span>`;
  if (!st.due) return `<span class="day-auto" title="Not due today">–</span>`;
  if (st.done) { const g = st.outcome === "min" ? "M" : st.outcome === "over" ? "★" : "✓";
    return `<button class="day-done on o-${st.outcome}" type="button" data-hlog="${h.id}" title="${st.outcome === "min" ? `Min${st.option ? `: ${esc(st.option)}` : ""}` : st.outcome === "over" ? "Over" : "Full"}${st.value != null ? ` · ${st.value} ${esc(h.spec?.measure?.unit || "")}` : ""} · click to change or undo" aria-label="${esc(h.title)}: logged ${st.outcome}">${g}</button>`; }
  if (st.closed) return `<span class="day-done locked" title="Closed at ${h.deadline}: can't be checked anymore">🔒</span>`;
  return `<button class="day-done" type="button" data-hlog="${h.id}" aria-label="Log ${esc(h.title)}" title="Log it${h.spec?.min?.length ? ` (Min: ${esc(h.spec.min[0])})` : ""}"></button>`;
}
/** Facts for a habit card (option 13): the time goes next to the name; everything else is one small line. */
function facts(h, st) {
  const rest = [];
  const lockOpen = h.deadline && st.due && !st.done && !st.closed;
  if (lockOpen) rest.push(`<em class="lock" title="From ${h.time}; check it by ${h.deadline}, today only">🔒${h.deadline}</em>`);
  if (st.week && !st.done) rest.push(`<em title="This week: ${st.week.done} of ${st.week.times} done, ${st.week.left} day(s) left">${st.week.done}/${st.week.times} wk</em>`);
  if (h.kind === "soft" && st.due && !st.done && st.freeLeft != null) rest.push(`<em>${st.freeLeft ? `${st.freeLeft} skip${st.freeLeft > 1 ? "s" : ""}` : "counts"}</em>`);
  if (st.mods?.length && !st.done) { const w = WORTH.get(`h:${h.id}`); rest.push(modTags({ mods: st.mods, base: w?.base, amount: w?.kind === "missed" ? w.amount : null }, { short: true })); }
  if (st.streak >= 2) rest.push(`<em class="fire" title="${st.streak} due days in a row at Min or better">🔥${st.streak}</em>`);
  if (QMARK.has(h.id) && !st.done) rest.push(`<em class="qmk" title="Moves a quest: ${esc(QMARK.get(h.id).join(", "))}">◆</em>`);
  if (st.tasted && st.due) rest.push(`<em title="You did it ${st.tasted}× as a special quest before it unlocked: ready for this">🎁×${st.tasted}</em>`);
  if (!st.done || st.outcome === "min") rest.unshift(ptsTag(PTS[`${h.module}:${h.key}`]));
  return { time: h.time && !lockOpen ? h.time : lockOpen ? h.time : "", rest: rest.join("") };
}
/** One-string version for the habit pages' cards. */
function meta(h, st) { const f = facts(h, st); return (f.time ? `${f.time}` : "") + f.rest; }
// Worth of an item today, from the live match (same numbers as Ranked): open "+gain −loss", Min "+now +N Full", done "+earned".
let WORTH = new Map(), PTS = {};
function setWorth(rk) {
  WORTH = new Map();
  const shut = new Set((rk?.today?.nudge?.todo || []).filter((x) => x.closed).map((x) => x.habitId));
  for (const i of rk?.today?.items || []) {
    const key = i.habitId ? `h:${i.habitId}` : i.key ? `q:${i.module}:${i.key}` : null; if (!key || i.kind === "bonus") continue;
    WORTH.set(key, { kind: i.kind, amount: i.amount, full: i.full ?? 0, base: i.base, shut: shut.has(i.habitId) });
  }
}
function worth(key) {
  const w = WORTH.get(key); if (!w) return "";
  const n = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : "0");
  if (w.kind === "missed") return w.shut ? `<span class="dc-w" title="Closed for today: this is lost"><b class="l">${n(w.amount)}</b></span>`
    : `<span class="dc-w" title="If you do it (Full) / if the day ends without it"><b class="g">+${w.full}</b><b class="l">${n(w.amount)}</b></span>`;
  if (w.kind === "min") return `<span class="dc-w" title="Min earns / do it Full for this much more"><b class="m">+${w.amount}</b><b class="g">+${Math.max(0, w.full - w.amount)} Full</b></span>`;
  return `<span class="dc-w" title="Earned today"><b class="g">${n(w.amount)}</b></span>`;
}
/** Home (F31) logs through bindDay too: it needs today's habits in the same cache the Day cards fill. */
export function rememberDay(o) { for (const it of o.items || []) if (it.type === "habit") H.set(it.id, it); }
function card(it, D) {
  const d = D[it.module] || fallbackD(it.module);
  H.set(it.id, it);
  const late = !it.done && !it.waiting && it.breach && it.time && laterHM(hmNow(), it.time);
  const tip = `${it.title}${it.spec?.full ? ` · Full: ${it.spec.full}` : ""}${it.spec?.min?.length ? ` · Min: ${it.spec.min.join(" / ")}` : ""}${it.spec?.over ? ` · Over: ${it.spec.over}` : ""} · ${it.schedule}${it.waiting ? " · waiting for weights" : ""}`;
  // Option 13: outline colour = state (open: the habit's kind colour · Min: yellow · done: mint).
  const f = facts(it, it), st = it.done ? (it.outcome === "min" ? "#ffd23f" : "#2fe3c0") : KIND_C[it.kind];
  return `<div class="dc dc13${it.done ? " done" : ""}${it.waiting ? " waiting" : ""}${late ? " late" : ""}" style="--k:${KIND_C[it.kind]};--st:${st}" title="${esc(tip)} · click to edit" data-hedit="${it.id}" role="button" tabindex="0">
    ${htile(it, d)}<div class="dc-t"><strong>${esc(it.title)}</strong>${f.time || f.rest ? `<span>${f.time ? `<small>${f.time}</small>` : ""}${f.rest}</span>` : ""}</div>${worth(`h:${it.id}`)}${logBtn(it, it)}</div>`;
}

// ---------- Auto-counted quests (Learning, other apps) on the board (counted automatically) ----------
/** New Home variant (F31): the Season-pass layout: icon + title (+ pts · min · ⚠) on top, stakes and badge on the
 *  right, and a big full-width progress bar at the bottom with the count inside. Same data as questCard. */
function questCardPass(q, D, stake) {
  const d = D[q.module] || fallbackD(q.module), p = q.progress, pct = p ? Math.min(100, Math.round((p.value / (p.target || 1)) * 100)) : q.done ? 100 : 0;
  const foot = `${!q.done ? ptsTag(PTS[`${q.module}:${q.key}`]) : ""}${p?.min != null ? `<em title="Min ${p.min} · Full ${p.target} · Over ${p.over}">min ${p.min}</em>` : ""}${modTags({ mods: q.mods }, { short: true })}${q.streak >= 2 ? `<em class="fire">🔥${q.streak}</em>` : ""}`;
  const label = q.unavailable ? `${q.unavailable} · counted when it's back` : p ? `${p.value} / ${p.target} ${p.unit}` : q.done ? `On track · counted at ${dayEndText()}` : "Not met yet";
  return `<a class="qx qxp${q.done ? " done" : ""}" href="#/${q.module}" title="${esc(d.name)}: ${esc(q.label)} · counted automatically · click to open ${esc(d.name)}">
    <span class="qxp-top">${tile(d)}<span class="qxp-t"><strong>${esc(q.title)}${q.id && QMARK.has(q.id) && !q.done ? ` <em class="qmk" title="Moves a quest: ${esc(QMARK.get(q.id).join(", "))}">◆</em>` : ""}</strong>${foot ? `<span class="qx-f">${foot}</span>` : ""}</span>
      ${worth(q.wkey || `q:${q.module}:${q.key}`)}${q.done ? `<span class="day-done on" aria-label="Done">✓</span>` : q.min ? `<span class="day-done on" style="background:${YEL}" aria-label="Min">M</span>` : ""}</span>
    <span class="qxp-bar"><i style="width:${pct}%;background:${q.done ? GAIN : q.min ? YEL : d.ui.color}"></i><b>${esc(label)}</b></span></a>`;
}
const TONE = { danger: LOSS, warn: YEL, info: "#8fb3ff", good: GAIN };
const GI = { clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>', loss: '<path d="M7 7l10 10M17 7L7 17"/>', shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/>',
  up: '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>', bonus: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>' };
export function guidePanel(g) {
  if (!g?.show || !g?.findings?.length) return "";
  return `<section class="panel gd" aria-label="Guide">
    <div class="gd-h"><i class="gd-ic" style="background:${LAV}">${svg(IC.compass, 20)}</i><h2>Guide</h2>${g.line ? `<span class="gd-line">${esc(g.line)}</span>` : ""}</div>
    <div class="gd-list">${g.findings.map((f) => `<div class="gd-row" title="${esc(f.why)}">
      <i class="gd-dot" style="background:${TONE[f.tone]}">${svg(f.key.startsWith("taster") ? IC.gift : GI[f.icon] || "", 14)}</i>
      <span class="gd-t"><b>${esc(f.text)}</b><span>${esc(f.why)}</span></span>
      ${f.habitId ? (f.taster ? `<button class="btn small" type="button" data-taster="${f.habitId}">Did it</button>` : `<button class="day-done sm" type="button" data-hlog="${f.habitId}" aria-label="Log it"></button>`) : ""}</div>`).join("")}</div>
  </section>`;
}

// ---------- To-dos and tasters (F12, F7) ----------
export function todoStrip(o) {
  const rem = o.reminders || [];
  return `<div class="day-auto-strip td-strip" aria-label="To-dos">
    <span class="small muted">To-do</span>
    ${rem.map((r) => `<span class="day-achip td${r.done ? " done" : ""}${r.overdue ? " over" : ""}" title="${esc(r.title)}${r.note ? ` · ${esc(r.note)}` : ""} · ${esc(r.when)}${r.time ? ` · ${r.time}` : ""}${r.notify && r.time ? " · notifies" : ""}">
      <i class="day-ic" style="background:${r.overdue ? LOSS : "#8fb3ff"}">${svg(IC.bell, 15)}</i><b>${esc(r.title)}</b>${r.time && !r.done ? `<em class="${laterHM(hmNow(), r.time) ? "" : "muted"}" style="${laterHM(hmNow(), r.time) ? `color:${LOSS}` : ""}" title="${laterHM(hmNow(), r.time) ? "Its time has passed" : ""}">${r.time}</em>` : ""}${r.overdue ? `<em style="color:${LOSS}">late</em>` : ""}
      <button class="td-ok${r.done ? " on" : ""}" type="button" data-rem="${r.id}" data-remdone="${r.done ? 1 : 0}" aria-label="${r.done ? "Undo" : "Done"}: ${esc(r.title)}">${r.done ? "✓" : ""}</button>
      <button class="td-x" type="button" data-remedit="${r.id}" aria-label="Edit ${esc(r.title)}" title="Edit">⋯</button></span>`).join("")}

    <button class="td-add" type="button" data-remnew="1" title="Add a reminder or to-do" aria-label="Add a reminder">${svg(IC.plus, 16)}</button>
  </div>`;
}

// ---------- Special quest (F7: a taster of a habit from a higher level) ----------
/** What a special quest pays: XP since 3 Dec (an older server still says RP). */
const pay = (o) => (o.xp ? `+${o.xp.taster} XP` : `+${o.rp?.taster ?? 0} RP`);
export function specialQuest(o) {
  return (o.tasters || []).map((t) => { const key = `kz-sq-${o.day}-${t.id}`, pop = !sessionStorage.getItem(key); sessionStorage.setItem(key, "1");
    return `<section class="sq${pop ? " pop" : ""}${t.done ? " done" : ""}" aria-label="Special quest">
    <i class="sq-gift" aria-hidden="true">${svg(IC.gift, 34)}</i>
    <div class="sq-body"><span class="sq-kick">Special quest · today only</span>
      <h2>Try ${esc(t.title)}: ${esc(t.min)}</h2>
      <p>${esc(t.title)} unlocks at Level ${t.level}; this is a small taste of it, today only. ${t.done ? "" : "Nothing is lost if you skip it."}</p></div>
    ${t.done ? `<span class="sq-done" aria-label="Done" title="${pay(o)} earned">✓</span>` : `<button class="btn primary sq-do" type="button" data-taster="${t.id}" data-xp="${o.xp?.taster ?? ""}" data-title="${esc(t.title)}">I did it <span class="sq-pay">${pay(o)}</span></button>`}
  </section>`; }).join("");
}

const steadyRule = (L) => L.rules.heldPct != null ? `≥ ${L.rules.heldPct}% of the week's habit check-ins done (Full or Min) and ≥ ${L.rules.fullPct}% at Full`
  : `no Zero on ${L.rules.heldDays} of 7 days, everything Full on ${L.rules.fullDays}`;
/** "Mon 21 Dec" for a YYYY-MM-DD day. */
const dayName = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const weekNow = (L, tw) => L.opensOn ? `<b style="color:#2fe3c0">Level ${(L.nextLevel ?? L.level + 1)} earned · starts ${dayName(L.opensOn)}</b>` : !tw.days ? "this week's count starts tomorrow" : L.rules.heldPct != null ? `this week ${tw.heldPct}% done · ${tw.fullPct}% Full`
  : `this week ${tw.held}/${tw.days} days no Zero · ${tw.full}/${tw.days} all Full`;

// ---------- level-up moment (F15) ----------
export function levelMoment(o) {
  const L = o.ladders?.[0]; if (!L) return;
  const key = `kz-level-seen-${L.pool}`, seen = Number(localStorage.getItem(key) || 0);
  if (!seen) { localStorage.setItem(key, String(L.level)); return; }
  if (L.level <= seen) return;
  localStorage.setItem(key, String(L.level));
  const fresh = o.items.filter((i) => i.type === "habit" && i.level === L.level);
  setTimeout(() => {
    // Short and visual ("very verbose"): the badge, LEVEL N, the new habits as icon tiles, from Monday. A tap
    // anywhere closes it.
    const d = dlg("levelUp", { outside: true }), col = (m) => (o.disciplines || []).find((x) => x.id === m)?.ui || {};
    d.innerHTML = `<div class="lv-up"><div class="lv-badge">L${L.level}</div><h2>LEVEL ${L.level}</h2>
      ${fresh.length ? `<p class="lv-sub">New habits from ${dayName(L.since)}</p><div class="lv-new">${fresh.map((h) => `<span class="lv-h" title="Full: ${esc(h.spec?.full || "")}${h.spec?.min?.length ? ` · Min: ${esc(h.spec.min[0])}` : ""}"><i style="background:${habitColor(h.title, h.spec?.icon, h.spec?.color, col(h.module).color || "#c9d4ff")}">${svg(habitIcon(h.title, col(h.module).icon || IC.gift, h.spec?.icon), 22)}</i>${esc(h.title)}</span>`).join("")}</div>` : ""}
      <small class="lv-tap">tap anywhere</small></div>`;
    d.onclick = () => d.close();
    d.showModal();
  }, 300);
}

// ---------- log dialog: Min / Full / Over / number (F1, F2, F10) ----------
function dlg(id, { outside = false } = {}) {
  let d = document.getElementById(id);
  if (!d) {
    d = document.createElement("dialog"); d.id = id; d.className = "he"; document.body.appendChild(d);
    // A click outside closes it (only where nothing typed can be lost: the log and level-up pop-ups;).
    const out = (e) => { if (e.target !== d) return false; const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    if (outside) { d.addEventListener("mousedown", (e) => { d._down = out(e); }); d.addEventListener("click", (e) => { if (d._down && out(e)) d.close(); }); }
  }
  return d;
}
/** Which day to log: today and the backfill window (Balance ladder.backfillDays, sent with every day view and kept in
 * globalThis.KZ_BACKFILL by whichever page loaded it). 0 since 5 Dec = today only: then no day picker is shown. */
const dayBack = (n = 0) => [["", "Today"], ...Array.from({ length: n }, (_, i) => [String(i + 1), i ? `${i + 1} days ago` : "Yesterday"])];
export function openLog(api, h, rerender, toast) {
  const st = h.today || h, sp = h.spec || {}, m = sp.measure;
  // Past the Full window (e.g. Wake: Full until 07:00, Min until 07:30) only Min can still be logged today.
  const fullBy = st.fullBy || h.fullBy;
  const fullShut = !!fullBy && (st.fullClosed || laterHM(hmNow(), fullBy));
  const d = dlg("habitLog", { outside: true });
  const btn = (out, label, sub, attrs = "") => `<button class="lg-b o-${out}" type="button" data-out="${out}" ${attrs}><b>${label}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</button>`;
  d.innerHTML = `<form method="dialog" class="he-f lg">
    <div class="row" style="align-items:center"><h2 class="grow" style="font-size:22px">${esc(h.title)}</h2>
      ${(globalThis.KZ_BACKFILL || 0) > 0 ? `<select name="back" aria-label="Which day">${dayBack(globalThis.KZ_BACKFILL).map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select>` : ""}</div>
    ${m ? `<label>How much? <span class="muted small">Min ${m.min ?? "–"} · Full ${m.full ?? "–"}${m.over != null ? ` · Over ${m.over}` : ""} ${esc(m.unit)}</span>
      <div class="row" style="gap:8px;align-items:center"><input name="value" type="number" step="0.1" inputmode="decimal" placeholder="${m.full ?? ""}" style="max-width:140px"><span class="muted">${esc(m.unit)}</span><button class="btn primary small" type="button" data-out="value">Log</button></div></label>`
    : `<div class="lg-grid">
      ${fullShut ? "" : btn("full", "✓ Full", sp.full || "done")}
      ${sp.over && !fullShut ? btn("over", "★ Over", sp.over) : ""}
      ${(sp.min || []).map((o) => btn("min", "M Min", o, `data-opt="${esc(o)}"`)).join("")}
    </div>`}
    ${h.gain || h.miss ? `<p class="small muted" style="margin:0" title="Items with light / mid / heavy tiers go by these weights (tiny–small / medium / big–huge)">Weight: pays <b>${esc(h.gain || "—")}</b> · miss costs <b>${esc(h.miss || "—")}</b></p>` : ""}
    ${fullShut ? `<p class="small muted" style="margin:0">Full closed at ${esc(fullBy)} · Min until ${esc(h.deadline || st.deadline || "")}</p>` : ""}
    ${!m && !sp.min?.length && !sp.noMin ? `<p class="small muted" style="margin:0">No Min set for this habit: edit it to add one.</p>` : ""}
    <div class="row" style="gap:8px">${st.done ? `<button class="btn small" type="button" data-out="undo" style="color:${LOSS}">Undo</button>` : ""}<span class="grow"></span><button class="btn small" type="button" data-out="cancel">Cancel</button></div>
  </form>`;
  d.onclick = async (e) => {
    const b = e.target.closest("[data-out]"); if (!b) return;
    const out = b.dataset.out; if (out === "cancel") return d.close();
    const f = d.querySelector("form"), back = Number(f.back?.value || 0);   // no picker (today only) → today
    const day = kzAddDays(kzToday(), -back);   // a Kaizen day (before the day start it is still the evening's day)
    try {
      if (out === "undo") await api(`/api/habits/${h.id}/undo`, { method: "POST", body: { day } });
      else if (out === "value") { if (f.value.value === "") return f.value.focus(); const r = await api(`/api/habits/${h.id}/done`, { method: "POST", body: { day, value: Number(f.value.value) } }); toast(`${h.title}: ${r.outcome === "min" ? "Min" : r.outcome === "over" ? "Over ★" : "Full ✓"}`); }
      else { const r = await api(`/api/habits/${h.id}/done`, { method: "POST", body: { day, outcome: out, option: b.dataset.opt } }); toast(r.capped ? `${h.title}: Min (Full closed at ${r.capped.by})` : `${h.title}: ${out === "min" ? "Min · streak kept" : out === "over" ? "Over ★" : "Full ✓"}`); }
      d.close(); rerender();
    } catch (err) { toast(err.message, true); }
  };
  d.showModal();
  d.querySelector("input[name=value]")?.focus();
}

// ---------- reminders dialog (F12) ----------
const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], LV = ["tiny", "small", "medium", "big", "huge"];
async function openReminder(api, id, rerender, toast) {
  const all = (await api("/api/reminders")).all;
  const r = id ? all.find((x) => x.id === Number(id)) : null;
  const sch = r?.schedule, rep = !r ? "once" : !sch ? "once" : sch.type === "days" ? "days" : sch.type === "monthly" ? "monthly" : sch.type === "every" ? "every" : "daily";
  const today = kzToday();
  const d = dlg("remEdit");
  d.innerHTML = `<form method="dialog" class="he-f">
    <h2 style="font-size:22px">${r ? "Edit reminder" : "New reminder"}</h2>
    <label>What<input name="title" value="${esc(r?.title || "")}" required placeholder="e.g. Restock nuts"></label>
    <label>Note<input name="note" value="${esc(r?.note || "")}" placeholder="optional"></label>
    <div class="he-row"><label>Repeat<select name="rep">${[["once", "One time"], ["daily", "Every day"], ["days", "On days"], ["monthly", "Monthly"], ["every", "Every N weeks"]].map(([v, n]) => `<option value="${v}"${v === rep ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Time<input name="time" type="time" value="${r?.time || ""}"></label></div>
    <label data-rep="once">Date<input name="on" type="date" value="${r?.on_day || today}"></label>
    <fieldset class="he-days" data-rep="days"><legend>Days</legend>${DN.map((n, i) => `<label><input type="checkbox" name="d${i}"${sch?.days?.includes(i) ? " checked" : ""}>${n}</label>`).join("")}</fieldset>
    <label data-rep="monthly">Day of month<input name="dom" type="number" min="1" max="28" value="${sch?.dates?.[0] || 1}"></label>
    <div class="he-row" data-rep="every"><label>Every (weeks)<input name="weeks" type="number" min="1" max="12" value="${sch?.weeks || 2}"></label><label>Starting<input name="anchor" type="date" value="${sch?.anchor || today}"></label></div>
    <label class="he-check"><input type="checkbox" name="notify"${r?.notify === false ? "" : " checked"}> Mac notification at its time</label>
    <div class="row" style="gap:8px">${r ? `<button class="btn small" type="button" data-re="delete" style="color:${LOSS}">Delete</button>` : ""}<span class="grow"></span>
      <button class="btn small" type="button" data-re="cancel">Cancel</button><button class="btn small primary" type="button" data-re="save">Save</button></div></form>`;
  const f = d.querySelector("form");
  const show = () => d.querySelectorAll("[data-rep]").forEach((el) => { el.hidden = el.dataset.rep !== f.rep.value; });
  f.rep.addEventListener("change", show); show();
  d.onclick = async (e) => {
    const b = e.target.closest("[data-re]"); if (!b) return;
    if (b.dataset.re === "cancel") return d.close();
    try {
      if (b.dataset.re === "delete") { await api(`/api/reminders/${r.id}`, { method: "DELETE" }); toast("Reminder deleted"); d.close(); return rerender(); }
      if (!f.title.value.trim()) return f.title.focus();
      const v = f.rep.value, schedule = v === "once" ? null : v === "daily" ? { type: "daily" } : v === "days" ? { type: "days", days: DN.map((_, i) => i).filter((i) => f[`d${i}`].checked) }
        : v === "monthly" ? { type: "monthly", dates: [Number(f.dom.value) || 1] } : { type: "every", weeks: Number(f.weeks.value) || 2, anchor: f.anchor.value || today };
      const body = { title: f.title.value, note: f.note.value || null, time: f.time.value || null, notify: f.notify.checked, ...(schedule ? { schedule } : { onDay: f.on.value || today }) };
      await api(r ? `/api/reminders/${r.id}/edit` : "/api/reminders", { method: "POST", body });
      toast(r ? "Reminder saved" : "Reminder added"); d.close(); rerender();
    } catch (err) { toast(err.message, true); }
  };
  d.showModal();
}

/**
 * New Home (F31): the SAME Discipline row and habit cards as the Day board (card() / questCard(): borders by state,
 * icons, +pts, ⚠×2, ◆ quest marks, +gain/−loss, log box), with lanes passed in. Habits outside the lanes go to "Rest".
 * lanes = [[name, from, to], …] (e.g. Morning 05:00–12:00, Night 21:00–29:00). Clicks are handled by bindDay().
 */
export async function dayBoard(api, { lanes = [["Morning", "05:00", "12:00"], ["Night", "21:00", "29:00"]], rest = "Rest", twoUpFrom = 3 } = {}) {
  const [o, rk, plan, qv] = await Promise.all([api("/api/day"), api("/api/rank").catch(() => null), api("/api/winplan").catch(() => null), api("/api/quests").then((v) => (Array.isArray(v?.quests) ? v : null)).catch(() => null)]);
  if (o?.backfillDays != null) globalThis.KZ_BACKFILL = o.backfillDays;   // 0 is a real answer (today only)
  QMARK = questMarks(qv); PTS = plan?.points || {}; setWorth(rk);
  const D = Object.fromEntries(o.disciplines.map((d) => [d.id, d]));
  const due = o.items.filter((i) => i.due), habitsDue = due.filter((i) => i.type === "habit" && !i.auto);
  const quests = [...due.filter((i) => i.type !== "habit"), ...due.filter((i) => i.type === "habit" && i.auto).map((i) => ({ ...i, wkey: `h:${i.id}`, done: i.outcome === "full" || i.outcome === "over", min: i.outcome === "min" }))];
  const stake = new Map();
  const inLane = (t, [, a, b]) => { const x = laneTime(t); return x >= a && x < b; };
  const laneOf = (i) => (i.time && lanes.find((l) => inLane(i.time, l))?.[0]) || rest;
  const nowHM = hmNow(), nowLane = lanes.find((l) => inLane(nowHM, l))?.[0] || rest;
  const cols = [...lanes.map((l) => l[0]), rest].map((name) => [name, habitsDue.filter((i) => laneOf(i) === name).sort((a, b) => (a.time || "99").localeCompare(b.time || "99"))]);
  return `${quests.length ? `<div class="qx-row" aria-label="Counted automatically">${quests.map((q) => questCardPass(q, D, stake)).join("")}</div>` : ""}
  ${modLegend([...habitsDue.flatMap((i) => (i.done ? [] : i.mods || [])), ...quests.flatMap((q) => (q.done ? [] : q.mods || []))])}
  <div class="day-board" style="grid-template-columns:${cols.map(([, its]) => (its.length ? `minmax(0, ${its.length >= twoUpFrom ? 2 : 1}fr)` : "110px")).join(" ")}">${cols.map(([name, its]) => `<section class="day-col${name === nowLane ? " now" : ""}${its.length ? "" : " empty"}" aria-label="${name}" style="--c:${its.length >= twoUpFrom ? 2 : 1}">
      <h3>${name}${name === nowLane ? ` <em>now</em>` : ""}<span>${its.filter((i) => i.done).length}/${its.length}</span></h3>
      <div class="lane-cards">${its.map((i) => card(i, D)).join("") || `<span class="small muted" style="padding:6px 2px">—</span>`}</div></section>`).join("")}
  </div>`;
}

export function bindDay(api, rerender, toast) {
  document.addEventListener("click", (e) => { const f = e.target.closest?.("[data-hb]"); if (!f) return; const [k, v] = f.dataset.hb.split(":"); hbState[k] = v; rerender(); });
  document.addEventListener("toggle", (e) => { if (e.target.classList?.contains("hb-sec")) localStorage.setItem(e.target.dataset.key, e.target.open ? "1" : "0"); }, true);
  document.addEventListener("click", (e) => { const g = e.target.closest?.("[data-go]"); if (g) location.hash = g.dataset.go; });
  document.addEventListener("click", async (e) => { const t = e.target.closest?.("[data-guide-toggle]"); if (!t) return; await api("/api/guide/show", { method: "POST", body: { on: t.dataset.guideToggle === "1" } }); rerender(); });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.("[data-hlog],[data-rem],[data-remedit],[data-remnew],[data-taster]"); if (!b) return;
    e.stopPropagation();
    try {
      if (b.dataset.hlog) {
        let h = H.get(Number(b.dataset.hlog));
        if (!h) { const all = await api("/api/habits"); h = all.items.find((x) => x.id === Number(b.dataset.hlog)); if (h) H.set(h.id, { ...h, ...h.today }); h = H.get(Number(b.dataset.hlog)); }
        if (!h) return;
        const sp = h.spec || {}, st = h.today || h;
        // One tap logs Full when there's nothing else to choose; otherwise the dialog offers Min / Full / Over or a number.
        if (!st.done && !sp.measure && !sp.over && !sp.min?.length) { await api(`/api/habits/${h.id}/done`, { method: "POST", body: { outcome: "full" } }); toast(`${h.title}: Full ✓`); return rerender(); }
        return openLog(api, h, rerender, toast);
      }
      if (b.dataset.rem) { await api(`/api/reminders/${b.dataset.rem}/${b.dataset.remdone === "1" ? "undo" : "done"}`, { method: "POST", body: {} }); return rerender(); }
      if (b.dataset.remedit || b.dataset.remnew) return openReminder(api, b.dataset.remedit, rerender, toast);
      if (b.dataset.taster) {
        await api(`/api/habits/${b.dataset.taster}/done`, { method: "POST", body: { outcome: "taster" } });
        const xp = Number(b.dataset.xp) || 0;
        if (xp) { const ev = await api("/api/economy").catch(() => null); await rerender(); showChest(api, { chest: [{ id: `taster-${b.dataset.taster}`, local: true, title: `Special quest: ${b.dataset.title || ""}`, xp, target: 1, season: ev?.pass?.season }] }, ev); return; }
        toast("Special quest done! One step closer to that habit"); return rerender();
      }
    } catch (err) { toast(err.message, true); }
  }, true);
  document.addEventListener("submit", async (e) => {
    if (e.target.id !== "dayChat") return;
    e.preventDefault();
    const inp = document.getElementById("dayChatIn"), v = inp.value.trim(); if (!v) return;
    if (/^@add-habit\b/i.test(v)) toast("Drafting it with your local AI…");   // it takes a few seconds ("it did nothing")
    try {
      const r = await api("/api/day/chat", { method: "POST", body: { text: v } });
      toast(r.reply, r.ok === false); if (r.ok !== false) inp.value = "";
      if (r.interview) return openEditor(api, null, rerender, toast, r.interview);
    } catch (err) { toast(err.message, true); }
    rerender();
  });
}

// ---------- habit Discipline screens: the ladder (F3) ----------
export const hbState = { kind: "all", area: "all", group: "level" };
export async function habitsScreen(api, d) {
  const [o, lo] = await Promise.all([api(`/api/habits?module=${encodeURIComponent(d.id)}`), api("/api/loosens").catch(() => null)]);
  // Easier edits / deletes wait (guardrails): show them on the habit and in a banner, with Cancel ("why can't I see anywhere that I'm waiting").
  const WAIT = new Map((lo?.items || []).filter((l) => l.status === "pending" && ["habit_edit", "habit_delete", "habit_weights"].includes(l.kind)).map((l) => [Number(l.target), l]));
  for (const h of o.items) H.set(h.id, { ...h, ...h.today });
  const today = o.days[o.days.length - 1], L = o.ladder;
  const siblings = (window.KZ_DISCIPLINES || []).filter((x) => x.ui.group && x.ui.group === d.ui.group);
  const areas = [...new Set(o.items.map((h) => h.area || "Other"))];
  if (hbState.area !== "all" && !areas.includes(hbState.area)) hbState.area = "all";
  const live = o.items.filter((h) => !h.today.retiredStep);
  const shown = live.filter((h) => (hbState.kind === "all" || (hbState.kind === "waiting" ? h.waiting : h.kind === hbState.kind)) && (hbState.area === "all" || (h.area || "Other") === hbState.area));
  const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, n]) => `<button type="button" data-hb="${key}:${v}" aria-pressed="${hbState[key] === v}">${n}</button>`).join("")}</div>`;
  const dot = (x) => { const pending = x.day === today && x.due && !x.done, c = !x.due ? "transparent" : x.done ? (x.outcome === "min" ? YEL : GAIN) : pending ? "transparent" : x.breach ? LOSS : "rgba(255,255,255,.2)";
    return `<i title="${x.day}: ${x.locked ? "locked" : !x.due ? "not due" : x.done ? x.outcome : pending ? "today, still open" : x.breach ? "Zero (counted)" : "skipped (free)"}" style="background:${c}${x.day === today ? ";border-color:#fff" : ""}"></i>`; };
  // F10: measured habits show their last 14 values as bars against the Full line (hover for the number).
  const bars = (h) => { const m = h.spec.measure, top = Math.max(m.over ?? m.full, ...h.history.map((x) => x.value || 0)) || 1;
    return `<span class="hc-bars" aria-label="Last 14 days, ${esc(m.unit)}"><i class="full" style="bottom:${(m.full / top) * 100}%" title="Full: ${m.full} ${esc(m.unit)}"></i>${h.history.map((x) =>
      `<b class="${x.value ? "" : "empty"}" title="${x.day}: ${x.value != null ? `${x.value} ${esc(m.unit)}` : x.due ? "not logged" : "not due"}" style="${x.value ? `height:${Math.max(8, (x.value / top) * 100)}%;background:${x.outcome === "min" ? YEL : x.outcome === "over" ? "#ffb800" : GAIN}` : ""}"></b>`).join("")}</span>`; };
  // The Discipline page is the habit LIBRARY ("a store of what all levels we have, what habits … and editing those"):
  // one lane per level, each habit an icon tile in its own colour with only its 🔥 streak. Today's state stays on Home.
  // Click = edit · right-click = its rules and last 14 days (habitCard) · "+" adds a habit to that lane's level.
  const lockedOf = (h) => h.today.locked || (L && h.level > L.level);
  const ltile = (h) => { const lk = lockedOf(h), stk = h.today.streak || 0;
    const wt = WAIT.get(h.id);
    return `<div class="hl-t${lk ? " locked" : ""}${wt ? " waiting" : ""}" ${wt ? `data-hwait="${wt.id}"` : `data-hedit="${h.id}"`} data-hlcard="${h.id}" role="button" tabindex="0" title="${esc(h.title)} · ${wt ? `editing locked: a change applies at ${waitAt(wt)}` : "click to edit"} · right-click for details">
      <span class="hl-tile" style="background:${hcolor(h, d)}">${svg(habitIcon(h.title, d.ui.icon, h.spec?.icon), 44)}${wt ? `<span class="hl-wait" title="${wt.kind === "habit_delete" ? "Delete" : "Easier change"} waiting: applies at ${waitAt(wt)}">⏳ ${waitLeft(wt)}</span><span class="hl-lockl" title="Editing locked until the waiting change applies or you cancel it">${svg(IC.lock, 12)}</span>` : ""}${lk ? `<span class="hl-bd" title="Opens at Level ${h.level}">${svg(IC.lock, 13)}</span>` : h.waiting ? `<span class="hl-bd" title="Needs weights">…</span>` : stk ? `<span class="hl-stk" title="${stk} in a row">🔥${stk}</span>` : ""}</span>
      <span class="hl-nm">${esc(h.title)}</span></div>`; };
  // A level not reached yet looks LOCKED (, from the promo): dashed lane, darker, a lock on the title, faded tiles.
  const lane = (title, sub, its, lv) => `<section class="hl-lane${lv && L && lv > L.level ? " lk" : ""}"><div class="hl-side"><b>${lv && L && lv > L.level ? "🔒 " : ""}${title}</b>${sub ? `<span>${sub}</span>` : ""}<span>${its.length} habit${its.length === 1 ? "" : "s"}</span></div>
    <div class="hl-row">${its.map(ltile).join("")}<button class="hl-add" type="button" data-hnew="${d.id}"${lv ? ` data-hlevel="${lv}"` : ""} title="Add a habit${lv ? ` to Level ${lv}` : ""}" aria-label="Add a habit${lv ? ` to Level ${lv}` : ""}">${svg(IC.plus, 26)}</button></div></section>`;
  HL_WAIT.clear(); for (const l of WAIT.values()) HL_WAIT.set(String(l.id), { l, h: o.items.find((x) => x.id === Number(l.target)) });
  HL_CARD.clear(); for (const h of shown) HL_CARD.set(String(h.id), { h, d, locked: lockedOf(h), today, bars, dot, wait: WAIT.get(h.id) });
  let body;
  if (hbState.group === "level") {
    const levels = [...new Set(shown.map((h) => h.level))].sort((a, b) => a - b);
    body = levels.map((lv) => { const its = shown.filter((h) => h.level === lv);
      const state = !L ? "" : lv <= L.level ? (lv === L.level ? "now" : "earned") : lv === (L.nextLevel ?? L.level + 1) ? (L.opensOn ? `earned · starts ${dayName(L.opensOn)}` : `next · ${L.need - L.steadyWeeks} more steady week${L.need - L.steadyWeeks === 1 ? "" : "s"}`) : "locked";
      return lane(`Level ${lv}`, state, its, lv); }).join("");
  } else {
    body = (hbState.area === "all" ? areas : [hbState.area]).map((a) => { const its = shown.filter((h) => (h.area || "Other") === a); return its.length ? lane(esc(a), "", its, null) : ""; }).join("");
  }
  const tw = L?.thisWeek;
  return `
  <div class="row" style="align-items:center;gap:14px">${tile(d)}<h1 style="font-size:34px">${esc(d.name)}</h1><span class="grow"></span>
    <button class="btn small primary" type="button" data-hnew="${d.id}">+ New habit</button>
    ${siblings.length > 1 ? `<div class="seg" role="group" aria-label="Habit Disciplines">${siblings.map((x) => `<button type="button" data-go="#/${x.id}" aria-pressed="${x.id === d.id}">${esc(x.name)}</button>`).join("")}</div>` : ""}</div>
  ${L ? `<section class="panel lv-panel" aria-label="Habit level">
    <div class="lv-badge sm">L${L.level}</div>
    <div class="grow"><div class="lv-title">${L.max ? "Top level" : `Level ${L.level} → ${(L.nextLevel ?? L.level + 1)}`} <span class="muted small">shared by ${siblings.map((x) => esc(x.name)).join(" · ")}</span></div>
      ${L.max ? "" : `<div class="lv-steps">${Array.from({ length: L.need }, (_, i) => `<i class="${i < L.steadyWeeks ? "on" : ""}" title="Steady week ${i + 1}"></i>`).join("")}<span class="small muted">${L.steadyWeeks}/${L.need} steady weeks · ${weekNow(L, tw)}${tw.oldZero ? ` · <b style="color:${LOSS}">old habit hit Zero: this week won't count</b>` : ""}</span></div>`}</div>
    <span class="small muted" style="max-width:260px">A steady week: ${steadyRule(L)}.</span></section>` : ""}
  <div class="row" style="gap:10px">${seg("group", [["level", "By level"], ["area", "By area"]])}${hbState.group === "area" && areas.length > 1 ? seg("area", [["all", "All areas"], ...areas.map((a) => [a, a])]) : ""}
    ${seg("kind", [["all", "All"], ["forcing", "Forcing"], ["soft", "Soft"], ["bonus", "Bonus"], ["waiting", "Needs weights"]])}</div>
  ${[...WAIT.values()].filter((l) => shown.some((h) => h.id === Number(l.target)) || l.module === d.id).map((l) => { const h = o.items.find((x) => x.id === Number(l.target));
    return `<div class="hl-waitbar"><span class="hl-wi">⏳</span><div class="grow"><b>${esc(h?.title || "A habit")}${h ? ` (Level ${h.level})` : ""}: ${l.kind === "habit_delete" ? "delete" : "easier change"} applies at ${waitAt(l)} · in ${waitLeft(l)}</b><span>${esc(waitWhat(l, h))} · editing it is locked until then · your reason: “${esc(l.reason)}” · it used 1 of your ${lo.limit} loosens this week (${lo.usedThisWeek}/${lo.limit} used); cancelling gives it back</span></div><button class="btn small" type="button" data-hlcancel="${l.id}">Cancel change</button></div>`; }).join("")}
  <div class="hl">${body || `<div class="panel"><span class="muted">No habits match this filter.</span></div>`}</div>`;
}

// ---------- the library's right-click card: a habit's rules and its last 14 days (HL7) ----------
const HL_CARD = new Map();
/** Time left on a waiting loosen, on the app's clock (the sandbox can move it). */
const waitLeft = (l) => { const m = Math.max(0, Math.ceil((l.effective_at - kzNow().getTime()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`; };
const waitAt = (l) => { const d = new Date(l.effective_at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const HL_WAIT = new Map();   // loosen id → { l, h } for the "editing locked" pop-up
function showWaitPopup(l, h) {
  const d = dlg("hlWait", { outside: true }), what = l.kind === "habit_delete" ? " delete" : l.kind === "habit_weights" ? " easier weights change" : "n easier change";
  d.innerHTML = `<div class="he-f hl-wd"><h2 style="font-size:22px">⏳ ${esc(h?.title || "Habit")}: editing locked</h2>
    <p>A${what} is waiting. It applies by itself at <b>${waitAt(l)}</b> (in ${waitLeft(l)}).</p>
    <p class="small muted">${esc(l.kind === "habit_weights" ? `weights → gain ${l.meta?.gain}${l.meta?.miss ? `, miss ${l.meta.miss}` : ""}` : waitWhat(l, h))} · your reason: “${esc(l.reason)}”</p>
    <p class="small">To change this habit now, cancel the waiting change (you get the loosen back), then edit it again.</p>
    <div class="row" style="gap:8px"><span class="grow"></span><button class="btn small" type="button" data-hwclose>Keep waiting</button><button class="btn small primary" type="button" data-hlcancel="${l.id}">Cancel change</button></div></div>`;
  d.querySelector("[data-hwclose]").onclick = () => d.close(); d.showModal();
}
/** What a waiting edit changes, in words (its saved patch vs the habit now). */
function waitWhat(l, h) {
  if (l.kind === "habit_delete") return "the habit is removed (history kept)";
  const c = l.meta || {}, sp = c.spec || {}, was = h?.spec || {}, out = [];
  if (sp.full != null && sp.full !== was.full) out.push(`Full → “${sp.full}”`);
  if (sp.min && JSON.stringify(sp.min) !== JSON.stringify(was.min || [])) out.push(`Min → “${sp.min.join(" / ")}”`);
  for (const [k, n] of [["schedule", "days"], ["time", "time"], ["kind", "kind"], ["gain", "gain"], ["miss", "miss"], ["level", "level"], ["lock_minutes", "check-in lock"]])
    if (k in c && JSON.stringify(c[k]) !== JSON.stringify(h?.[k])) out.push(`${n} → ${typeof c[k] === "object" ? (c[k]?.type || "changed") : c[k] ?? "none"}`);
  return out.length ? out.join(" · ") : "changes saved for it";
}
const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : "");
function habitCard({ h, d, locked, today, bars, dot, wait }) {
  const sp = h.spec || {}, st = h.today, rows = [];
  if (locked) rows.push(["🔒", `Opens at Level ${h.level}`]);
  if (h.waiting) rows.push(["…", "No weights yet: it doesn't count until you set them"]);
  if (st.streak) rows.push(["🔥", `${st.streak} in a row`]);
  if (st.record?.value != null) rows.push(["🏆", `Best: ${st.record.value} ${st.record.unit || ""}`.trim()]);
  rows.push(["⏰", [h.time || "Any time", h.scheduleText].filter(Boolean).join(" · ")]);
  if (sp.full) rows.push(["F", `Full: ${sp.full}`]);
  if (sp.min?.length) rows.push(["M", `Min: ${sp.min.join(" / ")}`]); else if (sp.noMin) rows.push(["M", "No Min: done or not"]);
  if (sp.over) rows.push(["★", `Over: ${sp.over}`]);
  if (sp.taster) rows.push(["🎁", "Can appear as a special quest"]);
  if (st.faded) rows.push(["↓", `Gain faded to ${st.gain}`]);
  const hist = locked ? "" : sp.measure?.full ? bars(h) : `<span class="hc-dots" aria-label="Last 14 days">${h.history.map(dot).join("")}</span>`;
  const wt = wait ? `<div class="hd-r bad"><i>⏳</i><span>${wait.kind === "habit_delete" ? "Delete" : "Easier change"} waiting: applies at ${waitAt(wait)} (in ${waitLeft(wait)}) · ${esc(waitWhat(wait, h))} · editing locked until then</span></div>` : "";
  return `<div class="hd-hd"><span class="hd-ic" style="background:${hcolor(h, d)}">${svg(habitIcon(h.title, d.ui.icon, sp.icon), 34)}</span><div><h4>${esc(h.title)}</h4><span class="hd-dsc">${esc(d.name)} · Level ${h.level} · ${esc(h.kind)}</span></div></div>
    ${h.waiting ? "" : `<div class="hd-money"><span>Pays<b class="g">${esc(cap(h.gain)) || "—"}</b></span><span>Miss costs<b class="l">${h.kind === "bonus" ? "—" : esc(cap(h.miss)) || "—"}</b></span></div>`}
    ${hist ? `<div class="hl-hist"><span class="small muted">Last 14 days</span>${hist}</div>` : ""}
    <div class="hd-rows">${wt}${rows.map(([i, t]) => `<div class="hd-r"><i>${i}</i><span>${esc(t)}</span></div>`).join("")}</div>
    <div class="hd-hint">${wait ? "Editing locked until then: click the tile to cancel the change" : "Click the tile to edit"} · Esc or click elsewhere to close</div>`;
}
function openHabitCard(el) {
  const x = HL_CARD.get(el.dataset.hlcard); if (!x) return;
  let c = document.getElementById("hlCard"); if (!c) { c = document.createElement("div"); c.id = "hlCard"; c.className = "hcx-det"; document.body.appendChild(c); }
  c.innerHTML = habitCard(x); c.classList.add("on");
  const r = el.getBoundingClientRect(), w = c.offsetWidth || 300, left = r.right + 12 + w > innerWidth ? r.left - w - 12 : r.right + 12;
  c.style.left = `${Math.max(8, left)}px`; c.style.top = `${Math.max(8, Math.min(r.top - 10, innerHeight - c.offsetHeight - 8))}px`;
}
const closeHabitCard = () => document.getElementById("hlCard")?.classList.remove("on");
document.addEventListener("contextmenu", (e) => { const t = e.target.closest?.("[data-hlcard]"); if (!t) return closeHabitCard(); e.preventDefault(); openHabitCard(t); });
addEventListener("scroll", closeHabitCard, { passive: true, capture: true });
document.addEventListener("click", (e) => { if (!e.target.closest?.("#hlCard")) closeHabitCard(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeHabitCard(); });
addEventListener("hashchange", closeHabitCard);

// ---------- the habit interview: new habits and edits use the same form (F11) ----------
const SCHED = [["daily", "Every day"], ["days", "On set days"], ["weekly", "N times a week"], ["weeklydays", "Min N of set days"], ["floor", "Daily, min N a week"], ["monthly", "Monthly"], ["every", "Every N weeks"]];
const schedKind = (s) => !s ? "daily" : s.type === "weekly" ? (s.days ? "weeklydays" : s.daily ? "floor" : "weekly") : s.type;
let EDITOR_BUSY = false;   // one editor at a time (held Enter / double-click used to open it twice)
async function openEditor(...a) { if (EDITOR_BUSY || document.getElementById("habitEdit")?.open) return; EDITOR_BUSY = true; try { return await openEditorNow(...a); } finally { EDITOR_BUSY = false; } }
async function openEditorNow(api, id, rerender, toast, interview = null, moduleId = null, levelPick = null) {
  const [all, lo] = await Promise.all([api("/api/habits").then((r) => r.items), id ? api("/api/loosens").catch(() => null) : null]);
  const waiting = id && (lo?.items || []).find((l) => l.status === "pending" && ["habit_edit", "habit_delete", "habit_weights"].includes(l.kind) && l.target === String(id));
  if (waiting) return showWaitPopup(waiting, all.find((x) => x.id === Number(id)));   // a change is waiting: editing is locked (from any screen)
  const h = id ? all.find((x) => x.id === Number(id)) : null;
  const draft = interview?.draft || {}, ai = new Set(interview?.aiFields || []);
  const v = h ? { title: h.title, module: h.module, area: h.area, kind: h.kind, softX: h.soft_x, schedule: h.schedule, time: h.time, lockMinutes: h.lock_minutes, gain: h.gain, miss: h.miss, level: h.level, chain: h.chain, spec: h.spec }
    : { title: draft.title || "", module: moduleId || draft.module || "body", area: draft.area || "", kind: draft.kind || "forcing", softX: draft.softX || 3, schedule: draft.schedule || { type: "daily" }, time: draft.time || "",
      lockMinutes: draft.lockMinutes || null, gain: draft.gain || "", miss: draft.miss || "", level: draft.level || levelPick || null, chain: null, spec: draft.spec || {} };
  const sp = v.spec || {}, sk = schedKind(v.schedule), days = v.schedule?.days || [];
  const mods = (window.KZ_DISCIPLINES || []).filter((x) => x.ui.group || x.id === v.module);   // its own Discipline always listed (a Learning habit moved to Body on save)
  const chains = [...new Map(all.filter((x) => x.module === v.module && (!h || x.id !== h.id)).map((x) => [x.chain, x])).values()];
  const opt = (val, cur, label = val) => `<option value="${val}"${String(val) === String(cur ?? "") ? " selected" : ""}>${label}</option>`;
  const tag = (k) => (ai.has(k) ? ` <em class="ai-tag" title="Drafted by your local AI: check it">AI draft</em>` : "");
  const q = (n, title, body) => `<fieldset class="iv-q"><legend><span class="iv-n">${n}</span>${title}</legend>${body}</fieldset>`;
  const d = dlg("habitEdit");
  d.innerHTML = `<form method="dialog" class="he-f iv">
    <h2 style="font-size:22px">${h ? `Edit · ${esc(h.title)}` : "New habit"}</h2>
    ${h ? "" : `<div class="iv-describe"><input name="describe" placeholder="Describe it in your words, e.g. “cold rinse after gym, 2 days a week”" value="${esc(interview?.text || "")}"><button class="btn small" type="button" data-he="draft">Draft</button></div>`}
    ${q(1, "What is it?", `<div class="he-row"><label><span class="lb">Name${tag("title")}</span><input name="title" value="${esc(v.title)}" required></label>
      <label><span class="lb">Discipline${tag("module")}</span><select name="module">${mods.map((m) => opt(m.id, v.module, m.name)).join("")}</select></label></div>
      <label><span class="lb">Area${tag("area")}</span><input name="area" value="${esc(v.area || "")}" placeholder="e.g. Training, Kitchen"></label>
      <div class="he-icons"><span class="lb">Icon <em class="he-icn"></em></span><div class="he-ig">
        <label class="he-ic auto" title="Auto: picked from the name"><input type="radio" name="icon" value=""${sp.icon ? "" : " checked"}><i data-auto></i><small>AUTO</small></label>
        ${ICON_LIST().map(([n, dr]) => `<label class="he-ic" title="${n}"><input type="radio" name="icon" value="${n}"${sp.icon === n ? " checked" : ""}><i>${svg(dr, 22)}</i></label>`).join("")}</div></div>
      <div class="he-icons"><span class="lb">Colour <em class="he-cln"></em></span><div class="he-cg">
        <label class="he-sw auto" title="Auto: the icon's colour"><input type="radio" name="color" value=""${sp.color ? "" : " checked"}><i data-autoc></i><small>AUTO</small></label>
        ${[...COLOR_LIST, ...(sp.color && !COLOR_LIST.includes(sp.color) ? [sp.color] : [])].map((c) => `<label class="he-sw" title="${c}"><input type="radio" name="color" value="${c}"${sp.color === c ? " checked" : ""}><i style="background:${c}"></i></label>`).join("")}</div></div>`)}
    ${q(2, "Full, Min, Over", `<label><span class="lb">Full: the normal target${tag("full")}</span><input name="full" value="${esc(sp.full || "")}" placeholder="e.g. 10 pushups + 30 s plank"></label>
      <label><span class="lb">Min: tiny versions that still keep the streak (one per line)${tag("min")}</span><textarea name="min" rows="2" placeholder="e.g. 1 pushup">${esc((sp.min || []).join("\n"))}</textarea></label>
      <label class="he-check"><input type="checkbox" name="noMin"${sp.noMin ? " checked" : ""}> No Min: it's done or not</label>
      <label><span class="lb">Over: beyond Full (optional)${tag("over")}</span><input name="over" value="${esc(sp.over || "")}" placeholder="e.g. 20 pushups"></label>
      <label class="he-check"><input type="checkbox" name="isMeasure"${sp.measure ? " checked" : ""}> <span class="lb">It's a number (litres, km, minutes…)${tag("measure")}</span></label>
      <div class="he-row" data-measure><label>Unit<input name="mUnit" value="${esc(sp.measure?.unit || "")}" placeholder="L"></label><label>Min<input name="mMin" type="number" step="0.1" value="${sp.measure?.min ?? ""}"></label>
        <label>Full<input name="mFull" type="number" step="0.1" value="${sp.measure?.full ?? ""}"></label><label>Over<input name="mOver" type="number" step="0.1" value="${sp.measure?.over ?? ""}"></label></div>`)}
    ${q(3, "How often?", `<label>Frequency<select name="sk">${SCHED.map(([k, n]) => opt(k, sk, n)).join("")}</select></label>
      <fieldset class="he-days" data-sk="days weeklydays"><legend>Days</legend>${DN.map((n, i) => `<label><input type="checkbox" name="d${i}"${days.includes(i) ? " checked" : ""}>${n}</label>`).join("")}</fieldset>
      <label data-sk="weekly weeklydays floor">Times a week (the Min floor for daily habits)<input name="times" type="number" min="1" max="7" value="${v.schedule?.times || 2}"></label>
      <label data-sk="monthly">Day of month<input name="dom" type="number" min="1" max="28" value="${v.schedule?.dates?.[0] || 1}"></label>
      <div class="he-row" data-sk="every"><label>Every (weeks)<input name="weeks" type="number" min="1" max="12" value="${v.schedule?.weeks || 2}"></label><label>Starting<input name="anchor" type="date" value="${v.schedule?.anchor || ""}"></label></div>
      <div class="he-row"><label>Kind<select name="kind">${["forcing", "soft", "bonus"].map((k) => opt(k, v.kind)).join("")}</select></label><label data-only="soft" title="Skipping is free until this many misses in a row; that miss and the ones after it cost">Misses in a row before it costs (X)<input name="softX" type="number" min="2" max="14" value="${v.softX || 3}"></label></div>`)}
    ${q(4, "When, and should Kaizen remind you?", `<div class="he-row"><label>Time<input name="time" type="time" value="${v.time || ""}"></label><label>Check-in lock (min after the Min time, or the time)<input name="lock" type="number" min="0" max="240" value="${v.lockMinutes || ""}" placeholder="none"></label></div>
      <label class="he-check"><input type="checkbox" name="remind"${sp.remind ? " checked" : ""}> Mac notification at its time</label>`)}
    ${q(5, "Which level, and how does it grow?", `<div class="he-row"><label>Unlocks at level<input name="level" type="number" min="1" max="50" value="${v.level ?? ""}" placeholder="e.g. 1" required></label>
      <label>Harder step of<select name="chain">${opt("", v.chain && chains.some((c) => c.chain === v.chain && c.level < (v.level || 99)) ? v.chain : "", "— a new habit —")}${chains.map((c) => opt(c.chain, h && c.chain === v.chain ? v.chain : "", `${esc(c.title)} (L${c.level})`)).join("")}</select></label></div>
      <p class="small muted" style="margin:0">To make it grow later, add another habit as a “harder step of” this one at a higher level (e.g. Wake 6:30 → 6:00 at L3).</p>
      <div class="he-row"><label>Choice slot (one of these)<input name="slot" value="${esc(sp.slot || "")}" placeholder="e.g. morning move"></label>
        <label class="he-check" style="align-self:end"><input type="checkbox" name="taster"${sp.taster ? " checked" : ""}> Can appear as a taster 🎁</label></div>`)}
    ${q(6, "Weights", `<div class="he-row"><label>Gain (Full)<select name="gain">${opt("", v.gain || "", "— not set —")}${LV.map((l) => opt(l, v.gain)).join("")}</select></label>
      <label data-only="forcing soft">Miss (Zero)<select name="miss">${opt("", v.miss || "", "— not set —")}${LV.map((l) => opt(l, v.miss)).join("")}</select></label></div>
      <p class="small muted" style="margin:0">T not a big thing · B want it in my life surely. Min pays 1/5, Over ×1.5, old habits cost more to miss.</p>`)}
    <label class="he-reason" hidden><span class="small" style="color:var(--accent);font-weight:800"></span><input name="reason" placeholder="Why? (this makes it easier, so it waits 1 hour and uses a weekly loosen)"></label>
    <div class="row" style="gap:8px">${h ? `<button class="btn small" type="button" data-he="delete" style="color:${LOSS}">Delete…</button>` : ""}<span class="grow"></span>
      <button class="btn small" type="button" data-he="cancel">Cancel</button><button class="btn small primary" type="button" data-he="save">${h ? "Save" : "Add habit"}</button></div>
  </form>`;
  const f = d.querySelector("form"), reasonBox = d.querySelector(".he-reason");
  const ui = () => {
    d.querySelectorAll("[data-only]").forEach((el) => { el.hidden = !el.dataset.only.split(" ").includes(f.kind.value); });
    d.querySelectorAll("[data-sk]").forEach((el) => { el.hidden = !el.dataset.sk.split(" ").includes(f.sk.value); });
    d.querySelector("[data-measure]").hidden = !f.isMeasure.checked;
  };
  f.kind.addEventListener("change", ui); f.sk.addEventListener("change", ui); f.isMeasure.addEventListener("change", ui); ui();
  // Icon picker: tiles wear the Discipline colour; AUTO shows what the name gives right now (Teeth showed a dumbbell).
  const icons = () => { const m = mods.find((x) => x.id === f.module.value), pick = f.icon.value, base = m?.ui.color || "#c9d4ff";
    const auto = habitColor(f.title.value, pick || null, null, base), col = habitColor(f.title.value, pick || null, f.color.value || null, base);
    d.querySelector(".he-ig").style.setProperty("--dc", col); d.querySelector("[data-autoc]").style.background = auto;
    d.querySelector(".he-cln").textContent = f.color.value ? "Picked" : "Auto: the icon's colour";
    d.querySelector("[data-auto]").innerHTML = svg(habitIcon(f.title.value, m?.ui.icon || ""), 22);
    d.querySelector(".he-icn").textContent = pick ? pick[0].toUpperCase() + pick.slice(1) : "Auto: picked from the name"; };
  f.title.addEventListener("input", icons); f.module.addEventListener("change", icons); d.querySelector(".he-ig").addEventListener("change", icons); d.querySelector(".he-cg").addEventListener("change", icons); icons();
  f.addEventListener("input", (e) => e.target.closest("label")?.querySelector(".ai-tag")?.remove());
  const ask = (msg) => { reasonBox.hidden = false; reasonBox.querySelector("span").textContent = msg; reasonBox.querySelector("input").focus(); };
  const schedule = () => { const k = f.sk.value, dl = DN.map((_, i) => i).filter((i) => f[`d${i}`].checked), times = Number(f.times.value) || 1;
    return k === "days" ? { type: "days", days: dl } : k === "weekly" ? { type: "weekly", times } : k === "weeklydays" ? { type: "weekly", times, days: dl } : k === "floor" ? { type: "weekly", times, daily: true }
      : k === "monthly" ? { type: "monthly", dates: [Number(f.dom.value) || 1] } : k === "every" ? { type: "every", weeks: Number(f.weeks.value) || 2, anchor: f.anchor.value || kzToday() } : { type: "daily" }; };
  const spec = () => { const num = (x) => (x.value === "" ? undefined : Number(x.value));
    return { full: f.full.value.trim(), min: f.min.value.split("\n").map((x) => x.trim()).filter(Boolean), over: f.over.value.trim() || undefined, noMin: f.noMin.checked || undefined,
      measure: f.isMeasure.checked ? { ...(h?.spec?.measure?.source ? { source: h.spec.measure.source } : {}), unit: f.mUnit.value.trim(), min: num(f.mMin), full: num(f.mFull), over: num(f.mOver) } : undefined,
      slot: f.slot.value.trim() || undefined, taster: f.taster.checked || undefined, remind: f.remind.checked || undefined, icon: f.icon.value || undefined, color: f.color.value || undefined, ...(h?.spec?.retires ? { retires: h.spec.retires } : {}), ...(h?.spec?.fade === false ? { fade: false } : {}),
      ...Object.fromEntries(["overPays", "weekendPays", "slotOver"].filter((k) => h?.spec?.[k] != null).map((k) => [k, h.spec[k]])) }; };   // fields the form doesn't show stay as they were
  d.onclick = async (e) => {
    const b = e.target.closest("[data-he]"); if (!b) return;
    if (b.dataset.he === "cancel") return d.close();
    const reason = f.reason.value.trim();
    try {
      if (b.dataset.he === "draft") { const t = f.describe.value.trim(); if (!t) return f.describe.focus(); b.textContent = "…"; const r = await api("/api/habits/draft", { method: "POST", body: { text: t } }); d.close(); EDITOR_BUSY = false; return openEditorNow(api, null, rerender, toast, r, f.module.value, Number(f.level.value) || levelPick); }
      if (b.dataset.he === "delete") {
        const r = await api(`/api/habits/${h.id}${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`, { method: "DELETE" });
        toast(r.pending ? `Deleting ${h.title}: applies in 1 hour` : `Deleted ${h.title}`); d.close(); return rerender();
      }
      const base = { title: f.title.value, area: f.area.value, kind: f.kind.value, softX: Number(f.softX.value), schedule: schedule(), time: f.time.value || null, lockMinutes: Number(f.lock.value) || null,
        gain: f.gain.value || null, miss: f.miss.value || null, level: Number(f.level.value) || null, spec: spec() };
      if (!h) {
        const r = await api("/api/habits", { method: "POST", body: { module: f.module.value, habit: { ...base, chain: f.chain.value || null } } });
        toast(`Added ${r.title} at level ${r.level}${r.waiting ? " · set its weights to score" : ""}`); d.close(); return rerender();
      }
      const r = await api(`/api/habits/${h.id}/edit`, { method: "POST", body: { patch: { ...base, module: f.module.value }, reason } });
      toast(r.pending ? `Easier change requested: applies in 1 hour (${r.why.join(", ")})` : "Saved"); d.close(); rerender();
    } catch (err) { if (/needs a reason/.test(err.message)) ask(err.message); else toast(err.message, true); }
  };
  d.showModal();
}
export function bindHabitEditor(api, rerender, toast) {
  // A habit with a waiting change: editing is locked; the pop-up says when it applies and offers Cancel (then edit again).
  document.addEventListener("click", (e) => { const t = e.target.closest?.("[data-hwait]"); if (!t) return; const x = HL_WAIT.get(t.dataset.hwait); if (x) showWaitPopup(x.l, x.h); });
  document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat && e.target.matches?.("[data-hwait]")) { e.preventDefault(); const x = HL_WAIT.get(e.target.dataset.hwait); if (x) showWaitPopup(x.l, x.h); } });
  document.addEventListener("click", async (e) => { const b = e.target.closest?.("[data-hlcancel]"); if (!b) return; e.stopPropagation(); b.disabled = true;
    document.getElementById("hlWait")?.close(); try { await api(`/api/loosens/${b.dataset.hlcancel}`, { method: "DELETE" }); toast("Cancelled: the habit stays as it was, and the loosen is back"); } catch (err) { toast(err.message, true); } rerender(); }, true);
  const open = (e) => { if (e.target.closest("button, a, input, select, summary")) return; const c = e.target.closest?.("[data-hedit]"); if (c) openEditor(api, c.dataset.hedit, rerender, toast); };
  document.addEventListener("click", open);
  document.addEventListener("click", (e) => { const n = e.target.closest?.("[data-hnew]"); if (n) openEditor(api, null, rerender, toast, null, n.dataset.hnew, Number(n.dataset.hlevel) || null); });
  document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat && e.target.matches?.("[data-hedit]")) { e.preventDefault(); openEditor(api, e.target.dataset.hedit, rerender, toast); } });
}
