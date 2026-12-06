// Quests on Day (F29, mock pages 1 · 2 · 3 · 7 · 8 · 9 · 11 · 13 · 15) + reward items (F28 v1).
// Everything comes from /api/quests (data-driven: groups, rewards, items and events are data rows; nothing named here).
import { dayEndText } from "/kzday.js";
import { itemSvg } from "/item-icon.js";   // the ONE item drawing, same as every page
import { bossMonster } from "/boss-art.js";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const GAIN = "#2fe3c0", LOSS = "#ff7a59", YEL = "#ffd23f", LAV = "#b69cff", PINK = "#ff5fae";
const P = {
  star: '<path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.6 6.7 19.4l1.2-6L3.4 9.3l6-.7Z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  buoy: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M6 6l3.5 3.5M18 6l-3.5 3.5M6 18l3.5-3.5M18 18l-3.5-3.5"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/>',
  warning: '<path d="M12 4 3 20h18Z"/><path d="M12 10v4M12 17v.01"/>',
  flame: '<path d="M12 21c-4 0-6.5-2.6-6.5-6.2 0-3.4 2.4-5.4 4-7.8.6 1.6 1.4 2.6 2.6 3.2C12.4 7.6 13.6 5 16 3c-.4 3 2.5 5 2.5 9.6C18.5 18.2 16 21 12 21z"/>',
  "arrow-up": '<path d="M12 20V7M6 12l6-6 6 6"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M12 9v11M4 13h16M12 9c-1.5-3-5-4-5-1.5S10 9 12 9zm0 0c1.5-3 5-4 5-1.5S14 9 12 9z"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11"/><path d="M12 14v3M8.5 20.5h7M9.5 20.5c0-2 1-3.5 2.5-3.5s2.5 1.5 2.5 3.5"/>',
  skull: '<path d="M12 3a8 8 0 0 0-8 8c0 3 1.5 5 3.5 6v3h9v-3c2-1 3.5-3 3.5-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11" r="1.6" fill="#10162e"/><circle cx="15" cy="11" r="1.6" fill="#10162e"/><path d="M10 20v-2M14 20v-2"/>',
  sparkle: '<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/><path d="M19 16c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5z"/>',
  rankup: '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>',
  ladder: '<path d="M7 3v18M17 3v18M7 7h10M7 12h10M7 17h10"/>',
  clipboard: '<rect x="4.5" y="4.5" width="15" height="17" rx="2.5"/><path d="M9 4.5V3h6v1.5M9 6.5h6"/><path d="M8.5 13.5l2.5 2.5 4.8-5"/>',
  rp: '<path d="M12 20V8M6.5 13.5 12 8l5.5 5.5"/><path d="M5 4h14"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="11" rx="3" fill="#fff"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v3"/>',
};
const svg = (d, s = 20, c = "currentColor", w = 2.4) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${String(d || "").startsWith("<") ? d : P[d] || P.star}</svg>`;   // d = a name, or a drawing from config
const GROUP = { rescue: { name: "Rescue", icon: "buoy", col: LOSS }, event: { name: "Event", icon: "star", col: PINK }, mega: { name: "Mega quest", icon: "crown", col: YEL }, boss: { name: "Weekly boss", icon: "skull", col: LOSS }, season: { name: "Season", icon: "flag", col: LAV } };
const g = (k) => GROUP[k] || { name: k, icon: "star", col: LAV };
const tile = (k, s = 18) => `<i class="qs-tile" style="background:${g(k).col}">${svg(g(k).icon, s, "#10162e", 2.6)}</i>`;
const loot = (r) => [r.rp ? `<b style="color:${GAIN}">+${r.rp} RP</b>` : "", ...(r.items || []).map((i) => `<span class="qs-item" title="${esc(i.name)}">${itemSvg(i, 14)}${esc(i.name)}${i.n > 1 ? ` (${i.n})` : ""}</span>`)].filter(Boolean).join(" ");
const fmtDay = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
function left(q) {
  if (q.urgent) return `<span class="qs-left urgent" title="Ends tonight at ${dayEndText()}">${svg("clock", 14, LOSS)}${q.hoursLeft} h left</span>`;
  return `<span class="qs-left" title="Ends ${fmtDay(q.end)}">${svg("clock", 14)}${q.daysLeft + 1} days</span>`;
}
/** A quest's numbers as the bar shows them: raw, or scaled by its data (`show: { divide, unit }`, e.g. minutes → "4 h"). */
const fmtN = (n, show) => { if (!show?.divide) return String(n); const v = n / show.divide; return String(Math.round(v * 10) / 10); };
const ofText = (v, t, show) => `${fmtN(v, show)} / ${fmtN(t, show)}${show?.unit ? ` ${show.unit}` : ""}`;
const pct = (q) => Math.min(100, Math.round(((q.progress?.value || 0) / (q.target || 1)) * 100));

/** Page 2: the event banner, the day before and while it runs. */
export function eventBanner(v) {
  if (v?.off) return "";
  const b = v?.banner; if (!b) return "";
  return `<section class="qe-banner" aria-label="Event">${svg("star", 30, "#10162e", 2.6)}
    <div><b>${esc(b.title)}</b><span>${esc(b.what || "")}</span></div>
    <span class="qe-when">${b.when === "now" ? `LIVE · ${b.left} day${b.left === 1 ? "" : "s"} left` : `Starts ${esc(b.when)}`}</span></section>`;
}
/** Page 13: a rescue quest sits at the top of Day after a lost day. */
export function rescueCard(v) {
  const r = (v?.quests || []).find((q) => q.group === "rescue" && q.status === "active"); if (!r) return "";
  return `<section class="qs-rescue" aria-label="Rescue quest">${tile("rescue", 22)}
    <div><b>${esc(r.title)}</b><span>${r.boost ? `${r.boost.run ?? ""} lost days in a row. Win today: today's RP ×${r.boost.x}` : `Yesterday was lost. ${r.start > v.today ? "Tomorrow" : "Today"}: win the day${loot(r.reward) ? ` · reward ${loot(r.reward)}` : ""}`}</span></div>${left(r)}</section>`;
}
// The card: a strip on top (type · time left · Switch on hover), the quest's big type icon on the left (its
// Discipline's registry icon, or its metric's look), title, progress bar, and the reward as icon tiles bottom right.
const big = (lk, s = 34) => `<i class="qs-big" style="background:${lk?.color || LAV}"><svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="#10162e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${lk?.svg || P[lk?.icon] || P.star}</svg></i>`;
const ends = (q) => { const h = q.hoursLeft, d = Math.floor(h / 24); return d ? `${d}d ${h % 24}h` : `${h}h`; };
const rwTiles = (r) => [r.xp ? `<span class="qs-xp" title="+${r.xp} season-pass XP"><i>XP</i><b>${r.xp}</b></span>` : "", r.rp ? `<span class="qs-rw" title="+${r.rp} rank points"><i class="qs-rpt" style="background:${GAIN}">RP</i><small>+${r.rp}</small></span>` : "",
  ...(r.items || []).map((i) => `<span class="qs-rw" title="${esc(i.name)}${i.n > 1 ? ` ×${i.n}` : ""}"><i style="background:${YEL}">${itemSvg(i, 22)}${i.n > 1 ? `<b>×${i.n}</b>` : ""}</i><small>${esc(i.name)}</small></span>`)].join("");
function card(q) {
  const sw = q.group === "mega" && q.options.length > 1;
  return `<div class="qs-card${q.group === "mega" ? " qs-mega" : ""}" style="--qc:${g(q.group).col}" data-type="${esc(q.group)}" data-disc="${esc(q.look?.label || "General")}" data-status="${esc(q.status)}">
    <div class="qs-strip">${svg(g(q.group).icon, 15, g(q.group).col, 2.6)}<b>${esc(g(q.group).name)}</b>
      <span class="qs-ends${q.urgent ? " urgent" : ""}" title="Ends ${esc(fmtDay(q.end))} at ${dayEndText()}">${svg("clock", 14)}Ends in ${ends(q)}</span>
      ${sw ? `<button type="button" class="qs-sw" data-qswitch="${q.id}" aria-label="Switch this mega quest" title="Pick another of this week's ${q.options.length} mega quests (restarts from today)">${svg("swap", 15)}Switch</button>` : ""}</div>
    <div class="qs-body">${big(q.look)}
      <div class="qs-t">${q.look?.label ? `<small style="color:${q.look.color}">${esc(q.look.label)}</small>` : ""}<strong title="${esc(q.title)}">${esc(q.title)}</strong>${q.note ? `<span class="qs-desc">${esc(q.note)}</span>` : ""}</div>
      <div class="qs-prog" title="${ofText(q.progress?.value || 0, q.target, q.show)}"><div class="qs-bar"><i style="width:${pct(q)}%"></i><b>${ofText(q.progress?.value || 0, q.target, q.show)}</b></div></div>
      <div class="qs-rws" aria-label="Reward">${rwTiles(q.reward) || `<span class="muted small">no reward</span>`}</div></div></div>`;
}
/** The same card for the promo walkthrough (public/promo: "show the quests the way the app does"). */
export const questCard = (q) => card(q);
/** Weekly boss: flashy red card; good days this week / need; RP when beaten on Sunday. A boss that can't
 * be beaten any more this week isn't shown (nothing to do about it; Sunday's match says which were beaten). */
/** Lost weekly bosses are hidden; say so instead of showing nothing ("what is weekly boss, where is it?"). */
function bossesGone(v) {
  const lost = (v.bosses || []).filter((b) => b.lost); if (!lost.length) return "";
  const next = addDaysLocal(lost[0].end, 1), all = lost.length === v.bosses.length;
  return `<div class="qs-gone" title="${esc(lost.map((b) => `${b.title}: ${b.good} good day${b.good === 1 ? "" : "s"}, ${b.need} needed, at most ${b.possible} possible`).join("\n"))}">${bossMonster(20, { beaten: true })}<span><b>Weekly bosses${all ? "" : `: ${lost.length} of ${v.bosses.length}`}</b> out of reach this week (${esc(lost.map((b) => b.title).join(", "))}) · new ones ${esc(fmtDay(next))}. A boss pays RP + XP when you get its good days in one Mon–Sun week; losing one costs nothing.</span></div>`;
}
const addDaysLocal = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function bossCard(b) {
  const state = b.beaten ? `<span class="qs-ends qs-won">${svg("check", 14, "#10162e", 3)}Beaten · paid Sunday</span>`
    : `<span class="qs-ends${b.urgent ? " urgent" : ""}" title="Checked at the end of Sunday (${dayEndText()})">${svg("clock", 14)}Ends in ${ends(b)}</span>`;
  const pct = Math.min(100, Math.round((b.good / b.need) * 100));
  return `<div class="qs-card qs-boss${b.beaten ? " qs-beaten" : ""}" style="--qc:${b.beaten ? GAIN : LOSS}" data-type="boss" data-disc="${esc(b.look?.label || "General")}" data-status="${b.beaten ? "done" : "active"}" title="${esc(`${b.desc} · ${b.good} good day${b.good === 1 ? "" : "s"} so far, ${b.possible - b.good} still possible`)}">
    <div class="qs-strip">${bossMonster(18, { beaten: b.beaten })}<b>Weekly boss</b>${state}</div>
    <div class="qs-body"><i class="qs-big qs-monster">${bossMonster(46, { beaten: b.beaten })}</i>
      <div class="qs-t"><small style="color:${b.look.color}">${esc(b.look.label)}</small><strong>${esc(b.title)}</strong><span class="qs-desc">${esc(b.desc)}</span></div>
      <div class="qs-prog"><div class="qs-bar"><i style="width:${pct}%"></i><b>${b.good} / ${b.need}</b></div></div>
      <div class="qs-rws" aria-label="Reward">${rwTiles({ rp: b.rp, xp: b.xp })}</div></div></div>`;
}
/** Locked (not open yet): grey, a padlock on the corner, and when / why it opens. */
function lockedCard(q) {
  return `<div class="qs-card qs-locked" style="--qc:${g(q.group).col}" title="${esc(q.why)}" data-type="${esc(q.group)}" data-disc="${esc(q.look?.label || "General")}" data-status="locked">
    <i class="qs-lock" aria-label="Locked">${svg("lock", 40, "#10162e", 2.2)}</i>
    <div class="qs-strip"><span class="qs-lockgap"></span><b>${esc(g(q.group).name)}</b><span class="qs-ends">Opens ${esc(fmtDay(q.opens))}</span></div>
    <div class="qs-body">${big(q.look)}
      <div class="qs-t">${q.look?.label ? `<small>${esc(q.look.label)}</small>` : ""}<strong>${esc(q.title)}</strong><span class="qs-desc">${esc(q.why)}</span></div>
      <div class="qs-prog"><div class="qs-bar"><b>0 / ${q.target}</b></div></div>
      <div class="qs-rws" aria-label="Reward">${rwTiles(q.reward)}</div></div></div>`;
}
/** Page 11: the season as a strip of days: won / lost, event days, quest deadlines, today. */
function calendar(v) {
  return `<div class="qs-cal" aria-label="Season calendar">${v.calendar.map((d) => `<span class="${d.result || ""}${d.event ? " ev" : ""}${d.today ? " now" : ""}" title="${esc(fmtDay(d.day))}${d.result ? ` · ${d.result === "win" ? "won" : "lost"}` : ""}${d.event ? ` · ${esc(d.event)}` : ""}${d.deadlines.length ? ` · ends: ${esc(d.deadlines.join(", "))}` : ""}">${Number(d.day.slice(8))}${d.deadlines.length ? `<em>⚑</em>` : ""}</span>`).join("")}</div>`;
}
/** Items: stock, Use, and today's uses (Return until the day end). */
function items(v) {
  const have = v.items.filter((i) => i.qty > 0);
  return `<div class="qs-items" aria-label="Items">
    <span class="small muted">Items</span>
    ${v.items.map((i) => i.qty > 0 ? `<a class="qs-use" href="#/bag" title="${esc(i.what)} · use it from your Bag">${itemSvg(i, 16)}<b>${i.qty}${esc(i.unit || "")}</b> ${esc(i.name)}</a>`
      : `<span class="qs-none" title="${esc(i.what)} · none yet: from the season pass, drops or the Shop">${itemSvg(i, 15)}0${esc(i.unit || "")} ${esc(i.name)}</span>`).join("")}
    ${v.usesToday.map((u) => `<span class="qs-used" title="Used today; you can take it back until ${dayEndText()}">${esc(u.name)}${u.habit ? ` on ${esc(u.habit)}` : ""} <button type="button" class="linkish" data-qreturn="${u.id}">Return</button></span>`).join("")}
    ${have.length ? "" : ""}</div>`;
}
/** Quest proposer (v2): new habits / opened levels got quests proposed; nothing goes live until the player approves. */
function proposalsRow(v) {
  const ps = v.proposals || []; if (!ps.length) return "";
  const habits = [...new Set(ps.map((p) => p.habit).filter(Boolean))];
  return `<div class="qs-props">${svg("clipboard", 18, YEL, 2.4)}<span><b>${ps.length} ${ps.length === 1 ? "quest" : "quests"} proposed</b> for ${esc(habits.slice(0, 3).join(", "))}${habits.length > 3 ? ` +${habits.length - 3}` : ""}: nothing goes live until you approve</span>
    <button type="button" class="btn small" data-qprops="1">Review</button></div>`;
}
function proposalsDialog(ps) {
  return `<div class="qsw"><h2>Proposed quests</h2><p class="muted">Made from your new habits with the quest rules. Approve to add a quest to the pool (dealt like the others), or dismiss it.</p>
    <div class="qp-list">${ps.map((p) => `<div class="qp-row">${big(p.look, 22)}<div class="qs-t"><small>${esc(p.group === "mega" ? "Mega quest" : "Season")} · effort ${p.effort ?? "?"} · for ${esc(p.habit || "")}</small><strong>${esc(p.title)}</strong></div>
      <div class="qs-rws">${rwTiles(p.reward)}</div><div class="qp-act"><button type="button" class="btn small primary" data-qpok="${p.id}">Approve</button><button type="button" class="btn small" data-qpno="${p.id}">Dismiss</button></div></div>`).join("")}</div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn small" data-qclose="1" autofocus>Done</button></div></div>`;
}
/** Page 1 + 7 + 9 + 15: the Quests section under Today's match. */
export function questsSection(v) {
  if (!Array.isArray(v?.quests)) return "";
  const open = v.quests.filter((q) => q.status === "active" && q.group !== "rescue"), done = v.quests.filter((q) => q.status === "done");
  return `<section class="panel qs" aria-label="Quests">
    <div class="qs-head"><i class="qs-tile" style="background:${YEL}">${svg("clipboard", 20, "#10162e", 2.5)}</i><h2>Quests</h2>${v.nextDeal ? `<span class="qs-next" title="New season quests arrive every few days (${esc(fmtDay(v.nextDeal.day))})">${svg("gift", 15, YEL)}${v.nextDeal.count} new ${v.nextDeal.count === 1 ? "quest" : "quests"} ${v.nextDeal.in === 1 ? "tomorrow" : `in ${v.nextDeal.in} days`}</span>` : ""}<span class="small muted">${esc(v.season.name)} · ends ${esc(fmtDay(v.season.end))}</span></div>
    ${proposalsRow(v)}
    ${calendar(v)}
    <div class="qs-grid">${open.filter((q) => q.group !== "season").map(card).join("")}${(v.bosses || []).filter((b) => !b.lost).map(bossCard).join("")}${bossesGone(v)}${open.filter((q) => q.group === "season").map(card).join("")}${(v.locked || []).map(lockedCard).join("")}${open.length || v.bosses?.some((b) => !b.lost) || v.locked?.length ? "" : `<span class="small muted">No open quests.</span>`}</div>
    ${done.length ? `<div class="qs-done" aria-label="Finished quests">${done.map((q) => `<span title="${esc(q.title)} · finished">${svg("check", 14, GAIN, 3)}${esc(q.title)}</span>`).join("")}</div>` : ""}
    ${items(v)}
  </section>`;
}
/** Page 3: habit id → the quests it moves (for the ◆ marker on Day's habit cards). */
export const questMarks = (v) => { const m = new Map(); for (const q of v?.quests || []) for (const id of q.marks || []) m.set(id, [...(m.get(id) || []), q.title]); return m; };

/** A switch choice: the same card as the quests (strip · big icon · title · bar · reward tiles); the whole card is the button. */
function optionCard(q, o) {
  const val = o.current ? q.progress?.value || 0 : 0, pc = Math.min(100, Math.round((val / (o.target || 1)) * 100));
  const tag = o.current ? `<span class="qs-ends">Current</span>` : o.taken ? `<span class="qs-ends">Already yours</span>` : `<span class="qs-ends qsw-go">${svg("swap", 14)}Switch to this</span>`;
  return `<button type="button" class="qs-card qs-mega qsw-card${o.current ? " cur" : ""}${o.taken ? " taken" : ""}" style="--qc:${YEL}" ${o.current || o.taken ? "disabled" : `data-qpick="${q.id}:${esc(o.id)}"`}
      title="${esc(`${o.title}${o.note ? ` · ${o.note}` : ""}\n${o.current ? `Your current mega quest: ${val}/${o.target} so far` : o.taken ? "Already one of your mega quests" : "Switch to this one (counts from today)"}`)}">
    <div class="qs-strip">${svg("crown", 15, "#10162e", 2.6)}<b>Mega quest</b>${tag}</div>
    <div class="qs-body">${big(o.look)}
      <div class="qs-t">${o.look?.label ? `<small style="color:${o.look.color}">${esc(o.look.label)}</small>` : ""}<strong>${esc(o.title)}</strong>${o.note ? `<span class="qs-desc">${esc(o.note)}</span>` : ""}</div>
      <div class="qs-prog"><div class="qs-bar"><i style="width:${pc}%"></i><b>${ofText(val, o.target, o.show)}</b></div></div>
      <div class="qs-rws" aria-label="Reward">${rwTiles(o.reward) || `<span class="muted small">no reward</span>`}</div></div></button>`;
}
function dlg(id) { let d = document.getElementById(id); if (!d) { d = document.createElement("dialog"); d.id = id; d.className = "he qdlg"; document.body.appendChild(d); d.addEventListener("mousedown", (e) => { d._down = e.target === d; }); d.addEventListener("click", (e) => { if (e.target === d && d._down) d.close(); }); } return d; }

/** Quest complete ("not a pop-up … it's not something that needs an action from me"): a card slides in at the
 * bottom-left, the quest's count runs up to its target and turns ✓, then its XP flies into the Season pass card, whose
 * bar fills (and levels up). Several quests play one after another. No buttons; each is marked seen when it starts.
 * `ev` = /api/economy (Home passes it): without it (or for a season that has ended) only the card plays.
 * Returns a promise that ends when the last one is done (the season-end pop-up waits for it). */
const QT_SHOWN = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
function passAt(p, xp) {          // level / into / need for `xp` from the pass's own level totals
  const L = p.levels || []; let level = 0; while (level < L.length && xp >= L[level].total) level++;
  const prev = level ? L[level - 1].total : 0, next = L[level]?.total;
  return { level, into: xp - prev, need: next != null ? next - prev : 0 };
}
let PASS_NOW = null;   // the animated pass value while quest animations run (a Home refresh keeps it, never jumps ahead)
/** Home re-rendered during the quest animation: put the animated pass value back on the new card. */
export function repaintQuestPass() { if (PASS_NOW) paintPass(PASS_NOW.p, PASS_NOW.xp, PASS_NOW.ready, false); }
function paintPass(p, xp, ready, pulse = true) {
  PASS_NOW = { p, xp, ready };
  const c = document.querySelector(".hud .seasonc"); if (!c) return null;
  const a = passAt(p, xp), lv = c.querySelector(".lvn"), bar = c.querySelector(".sbar .trk i") || c.querySelector(".sbar i"), txt = c.querySelector(".sbar .trk b") || c.querySelector(".sbar span");
  const up = lv && Number(lv.textContent) < a.level;
  if (lv) lv.textContent = a.level;
  if (bar) bar.style.width = `${a.need ? Math.min(100, Math.round((a.into / a.need) * 100)) : 100}%`;
  if (txt) txt.textContent = a.need ? `${a.into.toLocaleString("en-IN")} / ${a.need.toLocaleString("en-IN")}${txt.tagName === "B" ? "" : " XP"}` : "MAX";
  let bd = c.querySelector(".bd"); if (ready > 0) { if (!bd) { bd = document.createElement("span"); bd.className = "bd"; (c.querySelector(".sp-ic") || c).appendChild(bd); } bd.textContent = ready; } else bd?.remove();
  if (up && pulse) { c.classList.remove("lvup"); void c.offsetWidth; c.classList.add("lvup"); }
  return c;
}
export function showChest(api, v, ev = null) {
  const list = (v?.chest || []).filter((c) => !QT_SHOWN.has(c.id)); if (!list.length) return window.KZ_QUESTS_ANIM || Promise.resolve();
  for (const c of list) { QT_SHOWN.add(c.id); if (!c.local) api(`/api/quests/${c.id}/seen`, { method: "POST", body: {} }).catch(() => {}); }
  const p = ev?.pass, live = p?.levels && list.every((c) => c.season == null || c.season === p.season);
  const run = async () => {
    await (window.KZ_QUESTS_ANIM || Promise.resolve());
    const gained = list.reduce((a, c) => a + (c.xp || 0), 0), final = live ? passAt(p, p.xp).level : 0, readyEnd = p?.ready?.length || 0;
    let xp = live ? p.xp - gained : 0;
    const readyAt = (x) => Math.max(0, readyEnd - (final - passAt(p, x).level));
    if (live) paintPass(p, xp, readyAt(xp));
    for (const c of list) {
      const el = document.createElement("div"); el.className = "qtoast";
      const host = document.querySelector(".hud .seasonc")?.getBoundingClientRect();
      if (host) { el.style.left = `${host.left}px`; el.style.bottom = `${window.innerHeight - host.top + 12}px`; }
      el.innerHTML = `${big(c.look, 22)}<div class="qt-b"><small>QUEST COMPLETE</small><b>${esc(c.title)}</b>
        <span class="qt-bar"><i></i><em>0 / ${c.target}${c.unit ? ` ${esc(c.unit)}` : ""}</em></span></div>${c.xp ? `<span class="qs-xp qt-xp"><i>XP</i><b>+${c.xp}</b></span>` : ""}`;
      document.body.appendChild(el); await sleep(30); el.classList.add("in");
      const bar = el.querySelector(".qt-bar i"), num = el.querySelector(".qt-bar em"), T = Number(c.target) || 1, dur = calm() ? 0 : 900, t0 = performance.now();
      await new Promise((done) => { const step = (t) => { const k = dur ? Math.min(1, (t - t0) / dur) : 1; bar.style.width = `${k * 100}%`; num.textContent = `${Math.round(k * T)} / ${T}${c.unit ? ` ${c.unit}` : ""}`; k < 1 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); });
      el.classList.add("done"); num.textContent = "✓ Completed"; await sleep(calm() ? 900 : 500);
      const chip = el.querySelector(".qt-xp"), target = document.querySelector(".hud .seasonc");
      if (chip && target && live && !calm()) {
        const a = chip.getBoundingClientRect(), b = target.getBoundingClientRect(), fly = chip.cloneNode(true); fly.classList.add("qt-fly");
        Object.assign(fly.style, { left: `${a.left}px`, top: `${a.top}px` }); document.body.appendChild(fly); chip.style.visibility = "hidden";
        await sleep(20); fly.style.transform = `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(.6)`; fly.style.opacity = ".2";
        await sleep(650); fly.remove();
      }
      if (live) { xp += c.xp || 0; paintPass(p, xp, readyAt(xp)); }
      await sleep(calm() ? 600 : 700); el.classList.remove("in"); await sleep(300); el.remove();
    }
  };
  return (window.KZ_QUESTS_ANIM = run().catch(() => {}).finally(() => { PASS_NOW = null; }));
}

export function bindQuests(api, rerender, toast) {
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.("[data-qswitch],[data-qpick],[data-quse],[data-quseon],[data-qreturn],[data-qclose],[data-qprops],[data-qpok],[data-qpno]"); if (!b) return;
    e.stopPropagation();
    try {
      if (b.dataset.qclose) return b.closest("dialog")?.close();
      if (b.dataset.qprops || b.dataset.qpok || b.dataset.qpno) {
        if (b.dataset.qpok) { await api(`/api/quests/proposals/${b.dataset.qpok}/approve`, { method: "POST", body: {} }); toast("Quest approved: it joins the pool"); }
        if (b.dataset.qpno) { await api(`/api/quests/proposals/${b.dataset.qpno}/reject`, { method: "POST", body: {} }); toast("Proposal dismissed"); }
        const v = await api("/api/quests"), d = dlg("qProps");
        if (!v.proposals?.length) { d.close(); return rerender(); }
        d.innerHTML = proposalsDialog(v.proposals);
        if (!d.open) d.showModal();
        return rerender();
      }
      if (b.dataset.qswitch) {
        const v = await api("/api/quests"), q = v.quests.find((x) => x.id === Number(b.dataset.qswitch)); if (!q) return;
        const d = dlg("qSwitch");
        d.innerHTML = `<div class="qsw"><h2>This week's mega quest</h2><p class="muted">Pick one of ${q.options.length}. Switching restarts it from today: progress on the current one is lost.</p>
          <div class="qsw-cards">${q.options.map((o) => optionCard(q, o)).join("")}</div>
          <div class="row" style="justify-content:flex-end"><button type="button" class="btn small" data-qclose="1" autofocus>Keep current</button></div></div>`;
        return d.showModal();
      }
      if (b.dataset.qpick) { const [id, def] = b.dataset.qpick.split(":"); await api(`/api/quests/${id}/switch`, { method: "POST", body: { def } }); document.getElementById("qSwitch")?.close(); toast("Mega quest switched: it counts from today"); return rerender(); }
      if (b.dataset.quse) {
        const d = dlg("qUse"), name = b.dataset.name;
        if (b.dataset.target === "habit") {
          const day = await api("/api/day"), hs = day.items.filter((i) => i.type === "habit" && i.due);
          d.innerHTML = `<div class="qsw"><h2>Use ${esc(name)}</h2><p class="muted">On which habit, today?</p><div class="qu-list">${hs.map((h) => `<button type="button" class="btn small" data-quseon="${esc(b.dataset.quse)}:${h.id}">${esc(h.title)}</button>`).join("")}</div>
            <div class="row" style="justify-content:flex-end"><button type="button" class="btn small" data-qclose="1">Cancel</button></div></div>`;
        } else d.innerHTML = `<div class="qsw"><h2>Use ${esc(name)} on today?</h2><p class="muted">You can return it until ${dayEndText()}.</p><div class="row" style="justify-content:flex-end;gap:8px"><button type="button" class="btn small" data-qclose="1">Cancel</button><button type="button" class="btn small primary" data-quseon="${esc(b.dataset.quse)}:">Use it</button></div></div>`;
        return d.showModal();
      }
      if (b.dataset.quseon != null) { const [item, hid] = b.dataset.quseon.split(":"); await api("/api/items/use", { method: "POST", body: { item, habitId: hid ? Number(hid) : null } }); document.getElementById("qUse")?.close(); toast("Item used on today"); return rerender(); }
      if (b.dataset.qreturn) { await api("/api/items/return", { method: "POST", body: { id: Number(b.dataset.qreturn) } }); toast("Item returned to stock"); return rerender(); }
    } catch (err) { toast(err.message, true); }
  }, true);
}
