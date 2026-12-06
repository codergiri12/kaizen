// New Home (F31; agreed on the mock-home design (removed 4 Dec); checklist F31 H1–H8 · C1–C6 · Q1–Q5).
// Home = a game HUD (the frame lives on Home only) around a borderless centre that IS today's habits. Inner pages (Quests,
// Season, Shop, Bag, Ranked, Profile, Disciplines) have no frame: ← back · title · 🏠 home.
// Everything is read from the same APIs as the old Day (habits, live match, quests, Disciplines); nothing here names a habit,
// Discipline or quest. Logging uses the old Day's own popup and handlers (day.js bindDay: data-hlog / data-rem / data-taster).
import { itemSvg } from "/item-icon.js";   // the ONE item drawing
import { habitIcon, habitColor } from "/habit-icons.js";
import { emblem } from "/emblems.js";
import { questsSection, eventBanner, rescueCard, showChest, repaintQuestPass } from "/quests.js";
import { stakesPill, whyBox } from "/ranked.js";   // Today's stakes after a lost day; the habit breakdown boxes
import { guidePanel, todoStrip, specialQuest, levelMoment, rememberDay } from "/day.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : "0");
export const S = (d, s = 30, c = "#1c2a6e", w = 1.9) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
import { kzNow, hmNow, laterHM, laneTime } from "/kzday.js";   // the Kaizen day (release 1): same rule as the server
const inLane = (t, [, a, b]) => { const x = laneTime(t); return x >= a && x < b; };
const fallbackD = (id) => ({ id, name: id, ui: { color: "#c9d4ff", icon: '<circle cx="12" cy="12" r="8"/>' } });

// Icons (original, Kaizen style; soft navy outlines)
export const ICO = {
  shop: '<path d="M4 9h16l-1.5 11h-13z" fill="#ffd23f"/><path d="M4 9h16l-1.5 11h-13zM8 9V7a4 4 0 0 1 8 0v2"/><path d="M9.5 13.5h5"/>',
  bag: '<path d="M6 8h12a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z" fill="#ff9a6b"/><path d="M6 8h12a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1zM9 8V6a3 3 0 0 1 6 0v2M5 13h14M10.5 13v2.5h3V13"/>',
  pass: '<rect x="2.5" y="6.5" width="19" height="11" rx="2.2" fill="#fff4cc"/><rect x="2.5" y="6.5" width="19" height="11" rx="2.2"/><circle cx="2.5" cy="12" r="2" fill="#f0b018"/><circle cx="21.5" cy="12" r="2" fill="#f0b018"/><path d="M15.5 7v10" stroke-dasharray="1.6 1.6" stroke-width="1.6"/><path d="M9 9.2l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" fill="#ff9d1a" stroke-width="1.3"/>',
  quests: '<rect x="4.5" y="4" width="15" height="17" rx="2.5" fill="#fff"/><rect x="4.5" y="4" width="15" height="17" rx="2.5"/><path d="M9 4V2.8h6V4M9 6h6"/><path d="M8.5 13.2l2.4 2.4 4.8-5" stroke="#2fc28f" stroke-width="3"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="2" fill="#fff6d6"/><path d="M12 9v11M4 13h16M12 9c-1.5-3-5-4-5-1.5S10 9 12 9zm0 0c1.5-3 5-4 5-1.5S14 9 12 9z"/>',
  event: '<path d="M12 2.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16 6.7 18.9l1.2-6L3.4 8.8l6-.7z" fill="#fff"/><path d="M12 2.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16 6.7 18.9l1.2-6L3.4 8.8l6-.7z"/>',
  rescue: '<circle cx="12" cy="12" r="8.5" fill="#fff"/><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M6 6l3.5 3.5M18 6l-3.5 3.5M6 18l3.5-3.5M18 18l-3.5-3.5" stroke="#ff5a6e" stroke-width="3"/>',
  coin: '<circle cx="12" cy="12" r="9.5" fill="#ffd23f"/><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5" stroke="#c98a00" stroke-width="2"/>',
  gem: '<path d="M6 3.5h12l3.5 5.5L12 21 2.5 9z" fill="#3be37a"/><path d="M6 3.5h12l3.5 5.5L12 21 2.5 9zM2.5 9h19"/><path d="M9 3.5 12 21l3-17.5" stroke="#169a4b" stroke-width="1.5"/>',
  shield: '<path d="M12 2.8l7.5 3v5.6c0 5-3.6 8.2-7.5 10-3.9-1.8-7.5-5-7.5-10V5.8z" fill="#5ab0ff"/><path d="M12 2.8l7.5 3v5.6c0 5-3.6 8.2-7.5 10-3.9-1.8-7.5-5-7.5-10V5.8z"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5z" fill="#c7a6ff"/><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5z"/>',
  boost: '<path d="M12 3l6 7h-4v8h-4v-8H6z" fill="#ffd23f"/><path d="M12 3l6 7h-4v8h-4v-8H6z"/><path d="M8 21h8"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z" fill="#ff9a6b"/><path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z"/>',
  drop: '<path d="M4 8l8-4 8 4v9l-8 4-8-4z" fill="#b69cff"/><path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9"/>',
};
/** Item / currency `icon` names in config → pictures (shared with economy.js). */
const GUIDE_ICON = '<path d="M2.5 7.5v12c3.8-.7 7 0 9.5 1.5 2.5-1.5 5.7-2.2 9.5-1.5v-12" fill="#ff9a6b"/><path d="M12 6.5C10 5 7 4.4 3.5 5v13c3.5-.6 6.5 0 8.5 1.5z" fill="#fff4cc"/><path d="M12 6.5c2-1.5 5-2.1 8.5-1.5v13c-3.5-.6-6.5 0-8.5 1.5z" fill="#ffe27a"/><path d="M2.5 7.5v12c3.8-.7 7 0 9.5 1.5 2.5-1.5 5.7-2.2 9.5-1.5v-12M12 6.5C10 5 7 4.4 3.5 5v13c3.5-.6 6.5 0 8.5 1.5zM12 6.5c2-1.5 5-2.1 8.5-1.5v13c-3.5-.6-6.5 0-8.5 1.5zM12 6.5V19.5"/><path d="M6 9c1.5-.2 2.8 0 4 .6M6 12c1.5-.2 2.8 0 4 .6M14 9.6c1.2-.6 2.5-.8 4-.6M14 12.6c1.2-.6 2.5-.8 4-.6" stroke-width="1.4"/>';
/** Does an item (bag row / config row) have algorithm k? Reads the effects list, and still the names from before 4 Dec (an old
 * server: public/ is live from disk, so a page may meet a server not restarted yet). */
const FX_OLD = { boost_pay: "gain_mult", hold_habit: "hold_streak", pause_day: "rest_day", cut_loss: "shield_pct" };
export const hasFx = (b, k) => !!b && ((b.effects || []).some((e) => (e.kind || e) === k) || b.kind === k || b.kind === FX_OLD[k] || b.effect?.kind === k || b.effect?.kind === FX_OLD[k]);
export const ICON_OF = { shield: ICO.shield, moon: ICO.moon, "arrow-up": ICO.boost, flame: ICO.flame, coin: ICO.coin, gem: ICO.gem, drop: ICO.drop, pass: ICO.pass, lifebuoy: ICO.rescue };
const BLUE = "linear-gradient(180deg,#5b8cff,#2f5fe0)";
/** Pop-out tile (H5): the icon half above a sharp box, the label inside at the bottom, a count badge on the corner. */
const pt = ({ href = "", title = "", bg, pic, label, badge = "", free = false, big = false, cls = "", fly = "" }) =>
  `<a class="pt${big ? " big" : ""}${cls ? " " + cls : ""}"${href ? ` href="${href}"` : ""}${fly ? ` data-fly="${fly}"` : ""} title="${esc(title)}"><span class="box" style="background:${bg}"></span><span class="pic">${pic}</span>${label ? `<span class="lb">${esc(label)}</span>` : ""}${badge !== "" ? `<span class="bd${free ? " free" : ""}">${esc(badge)}</span>` : ""}</a>`;
const coin = (d) => `<span class="coinpic" style="background:${d.ui.color}">${S(d.ui.icon, 24, "#1c2a6e", 2)}</span>`;

// ---------- data → per-item stakes (the same numbers as Ranked's live match) ----------
export function model(o, rk, qv) {
  const D = Object.fromEntries((o.disciplines || []).map((d) => [d.id, d]));
  const t = rk?.today || {}, W = new Map();
  for (const i of t.items || []) { const k = i.habitId ? `h:${i.habitId}` : i.key ? `q:${i.module}:${i.key}` : null; if (k && i.kind !== "bonus") W.set(k, i); }
  // Whether today can still be won comes from the engine (match.explain → cantWin), the same flag Ranked reads.
  const noWin = !!t.cantWin;
  const due = (o.items || []).filter((i) => i.due);
  const items = due.map((x) => {
    const k = x.type === "habit" ? `h:${x.id}` : `q:${x.module}:${x.key}`, w = W.get(k), d = D[x.module] || fallbackD(x.module);
    const tags = (w?.mods || []).filter((m) => m.kind === "twice").map(() => "twice");
    let st;
    if (x.waiting) st = { state: "waiting" };
    // No match row: a soft habit whose miss today would be a free skip (it showed "0 0").
    else if (!w) { const pv = (t.previews || []).find((q) => q.habitId === x.id); st = { state: x.done ? "done" : "open", gain: pv?.full || 0, loss: 0, now: 0, free: !x.done && x.pending === "skip" }; }
    // Every number comes from the engine's one summary per row (match.explain → show), the same one Ranked reads (// "a single source of truth"): + / − / Full adds / state. Home only maps it onto the tile.
    else if (w.show) st = { state: w.show.state, gain: w.show.state === "open" ? w.show.plus : w.show.upFull, loss: w.show.minus, now: ["done", "min"].includes(w.show.state) ? w.show.plus : 0, over: w.show.over };
    else st = { state: "open", gain: 0, loss: w.amount || 0, now: 0 };
    // Items on this habit (Booster, Streak shield …) show through the engine's lines and bands (Balance modifiers: reach habit).
    // Late: its time has passed and it is still open. Shown ONLY as the red border (no chip).
    const late = st.state === "open" && x.type === "habit" && !x.done && x.time && laterHM(hmNow(), x.time) && !x.closed;
    const note = x.week && !x.done ? `${x.week.done}/${x.week.times} this week` : x.spec?.measure && x.value != null && st.state !== "done" ? `${x.value} / ${x.spec.measure.full} ${x.spec.measure.unit}` : "";
    const bands = w?.show?.bands || [];   // the engine's bands (one per multiplier line that applies)
    return { ...x, k, d, w, st: { ...st, tags, bands, late, note, noWin } };
  });
  return { D, t, items };
}
const swing = (x) => (x.st.gain || 0) + Math.abs(x.st.loss || 0);
/** A card's colour: a habit wears its own (picked → its icon's → its Discipline's;); anything else its Discipline's. */
export const colorOf = (x) => x.type === "habit" ? habitColor(x.title, x.spec?.icon, x.spec?.color, x.d.ui.color) : x.d.ui.color;
export const iconOf = (x, s = 20) => S(x.type === "habit" ? habitIcon(x.title, x.d.ui.icon, x.spec?.icon) : x.d.ui.icon, s);

// ---------- frame ----------
function topLeft(o, rk) {
  const r = rk?.rank || { tier: "Bronze", div: "I", rp: 0, label: "Bronze I" }, L = o.ladders?.[0];
  return `<div class="tl"><a class="me" href="#/profile" title="Your profile (P)"><span class="face">${esc((window.KZ_USER || "P").slice(0, 1).toUpperCase())}</span>${L ? `<span class="lv">L${L.level}</span>` : ""}</a>
    <a class="pt rankt" href="#/ranked" title="Ranked: ${esc(r.label || "")} · ${r.rp} RP"><span class="box" style="background:rgba(16,22,46,.8)"></span><span class="pic">${emblem(r.tier, r.div, 76)}</span></a></div>`;
}
function topCards(m) {
  const autos = m.items.filter((x) => x.auto || x.type !== "habit");
  return `<div class="tc">${autos.map((x) => { const g = x.progress, st = x.st.state, p = g ? Math.min(1, (g.value || 0) / (g.target || 1)) : st === "done" ? 1 : 0;
    const col = st === "done" ? "#2fe3c0" : st === "min" ? "#ffd23f" : x.d.ui.color;
    const label = x.unavailable ? `${x.unavailable}` : g ? `${g.value || 0} / ${g.target} ${g.unit || ""}` : st === "done" ? "on track ✓" : "not yet";
    const pills = st === "open" ? `<span class="pl g">${n(x.st.gain)}</span><span class="pl l">${n(x.st.loss)}</span>` : st === "min" ? `<span class="pl m" title="Earned at Min">${n(x.st.now)}</span>${x.st.noWin ? "" : `<span class="pl g" title="More if you reach Full">+${x.st.gain}</span>`}` : `<span class="pl g">${n(x.st.now)} ✓</span>`;
    const pk = `${x.module}:${x.key}`, tp = !x.st.noWin && ["open", "min"].includes(st) ? HOME_PTS[pk] || 0 : 0;   // win points (top cards too)
    const did = x.id != null ? String(x.id) : `q:${pk}`; HB_BY_ID.set(did, x);   // right-click → the same detail card
    return `<a class="lcard ${st}" data-pk="${esc(pk)}" data-st="${st}" data-hdet="${esc(did)}" href="#/${x.module}" title="${esc(x.d.name)}: ${esc(x.title)}${g ? ` · Min ${g.min ?? "–"} · Full ${g.target}` : ""} · counted automatically">
      <span class="lt"><span class="li" style="background:${colorOf(x)}">${iconOf(x, 15)}</span><b>${esc(x.title)}</b></span>
      <span class="lrow"><span class="lbar"><i style="width:${Math.round(p * 100)}%;background:${col}"></i><span>${esc(label)}</span></span><span class="pls">${pills}${tp > 0 ? topPts(tp, st) : ""}</span></span></a>`; }).join("")}</div>`;   // pills beside the bar (bigger numbers, full titles)
}
const num = (n) => Number(n || 0).toLocaleString("en-IN");
function topRight(ev) {
  // F32: real wallet and Bag (an older server without /api/economy → the chips show 0). Which items get a chip is DATA
  // (item `hud: true`); every chip is a fly target for collected rewards (public/fly.js), its number in [data-n].
  const n = (v, u = "") => `<b class="rn" data-n="${Number(v || 0)}"${u ? ` data-u="${esc(u)}"` : ""}>${num(v)}${esc(u)}</b>`;
  const hud = (ev?.bag || []).some((b) => "hud" in b)
    ? ev.bag.filter((b) => b.hud).map((b) => `<a class="res" href="#/bag" data-fly="item:${esc(b.id)}" title="${esc(b.name)}: ${esc(b.what || "")} (Bag)">${itemSvg(b, 28)}${n(b.qty, b.unit || "")}</a>`).join("")
    : `<a class="res" href="#/bag" title="Shield: spend some % on a day to cut that day's RP loss if it's lost (Bag)">${S(ICO.shield, 28)}${num(ev?.shieldPct)}%</a>
    <a class="res" href="#/bag" title="Rest days held: plan a day off ahead (Bag)">${S(ICO.moon, 28)}${num(ev?.restDays)}</a>`;   // older server
  return `<div class="tr">${hud}
    ${(ev?.currencies || []).map((c) => `<a class="res" href="#/shop" data-fly="cur:${esc(c.id)}" title="${esc(c.name)}${c.about ? `: ${esc(c.about)}` : ""} (Shop)">${S(c.svg || ICON_OF[c.icon] || ICO[c.icon] || ICO.drop, 28)}${n(ev?.wallet?.[c.id])}</a>`).join("")}</div>`;
}
function rails(o, qv, ev) {
  const disc = o.disciplines || [], solo = disc.filter((d) => !d.ui.group), grp = disc.filter((d) => d.ui.group);
  // Bag badge: items held (a % charge counts as one) + drops waiting to open.
  const free = ev?.shop?.freebie?.give && !ev.shop.freebie.taken;
  const evs = qv?.events || [], today = o.day, nextEv = evs.filter((e) => e.end >= today).sort((a, b) => a.start.localeCompare(b.start))[0];
  const evBadge = nextEv ? (nextEv.start <= today ? "LIVE" : `${Math.round((new Date(nextEv.start + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5)}d`) : "";
  const resc = (qv?.quests || []).find((q) => q.group === "rescue" && q.status === "active");
  // Special quest (a taster of a future habit): a small rail button to the Quests page, not a banner.
  const taste = (o.tasters || []).find((t) => !t.done);
  return `<nav class="rail l">
    ${pt({ href: "#/shop", title: free ? "Shop: today's freebie is waiting" : "Shop", bg: BLUE, pic: S(ICO.shop, 46), label: "SHOP", badge: free ? (ev.shop.freebie.lucky ? "LUCKY" : "FREE") : "", free: true })}
    ${pt({ href: "#/bag", title: "Bag: your items", bg: BLUE, pic: S(ICO.bag, 46), label: "BAG", fly: "bag" /* no count badge ("not required") */ })}
    ${pt({ href: "#/guide", title: "Guide: how everything works (items, ranks, RP, tips)", bg: BLUE, pic: S(GUIDE_ICON, 46), label: "GUIDE" })}
    ${nextEv ? pt({ href: "#/quests", title: `${nextEv.title}: ${nextEv.what || ""} (${nextEv.start}${nextEv.end !== nextEv.start ? ` → ${nextEv.end}` : ""})`, bg: "linear-gradient(135deg,#ff5fae,#a66bff)", pic: S(ICO.event, 46), label: "EVENT", badge: evBadge }) : ""}
    ${taste ? pt({ href: "#/quests", title: `Special quest today: try ${taste.title} (${taste.min}), ${o.xp ? `+${o.xp.taster} XP` : `+${o.rp?.taster ?? ""} RP`} · open Quests`, bg: "linear-gradient(135deg,#ffe27a,#ffb347)", pic: S(ICO.gift, 46), label: "SPECIAL", badge: "1" }) : ""}
  </nav>
  <nav class="rail r">
    ${resc ? pt({ href: "#/quests", title: resc.title, bg: "#ff8a6e", pic: S(ICO.rescue, 46), label: "RESCUE", badge: "!" }) : ""}
    ${solo.map((d) => pt({ href: `#/${d.id}`, title: d.name, bg: "rgba(16,22,46,.55)", pic: coin(d), label: d.name.toUpperCase() })).join("")}
    ${grp.length ? pt({ href: `#/${grp[0].id}`, title: grp.map((d) => d.name).join(" · "), bg: "rgba(16,22,46,.55)", pic: `<span class="coinpic" style="background:linear-gradient(135deg,${grp.map((d) => d.ui.color).join(",")})">${S(grp[0].ui.icon, 22, "#1c2a6e", 2)}</span>`, label: "LIFE" }) : ""}
  </nav>`;
}
function bottomLeft(qv, ev, rk) {
  const open = (qv?.quests || []).filter((q) => q.status === "active").length;
  // F32 season pass: level, XP into the next level, rewards ready to claim (badge).
  const p = ev?.pass || { level: 0, into: 0, need: 0, ready: [] }, pct = p.need ? Math.min(100, Math.round((p.into / p.need) * 100)) : 0;
  // Icon-first: no title text; the ticket, a red badge for rewards ready to claim, the level, and the XP bar.
  // Season number printed on the ticket (no season name or time left on Home; "S1" on the pass is enough).
  const tip = `${rk?.season ? `${rk.season.name} · ` : ""}Season pass: level ${p.level}${p.ready.length ? ` · ${p.ready.length} reward${p.ready.length === 1 ? "" : "s"} to claim` : ""}`;
  return `<div class="bl"><a class="seasonc" href="#/season" title="${tip}" aria-label="${tip}">
      <span class="row1"><span class="sp-ic">${rk?.season ? `${S(ICO.pass.replace(/<path d="M9 9\.2[^>]*>/, ""), 64)}<b class="sn">S${rk.season.n}</b>` : S(ICO.pass, 64)}${p.ready.length ? `<span class="bd">${p.ready.length}</span>` : ""}</span><span class="lvn">${p.level}</span></span>
      <span class="sbar"><em class="xp">XP</em><span class="trk"><i style="width:${pct}%"></i><b>${p.need ? `${num(p.into)} / ${num(p.need)}` : "MAX"}</b></span></span></a>
    ${pt({ href: "#/quests", title: "Quests", bg: BLUE, pic: S(ICO.quests, 62), label: "QUESTS", badge: open ? String(open) : "", big: true })}</div>`;
}
function matchCard(m) {
  if (m.t.result === "rest") return `<div class="br"><a class="matchc rest" href="#/ranked" title="Rest day: this day doesn't count">
    <span class="row1"><b>TODAY'S MATCH</b><em>REST DAY</em><span class="rp" style="color:#c7a6ff">0 RP</span></span>
    <span class="mbar2"><span class="lbl">Doesn't count: no win, no loss</span></span></a><button class="mw-i" type="button" data-matchwhy="1" title="Why is today a win or a loss right now?" aria-label="Why is today a win or a loss right now?">i</button></div>`;
  window.KZ_MATCH_NOW = m.t;   // the ⓘ "why" pop-up reads it (public/match-why.js)
  const t = m.t, goal = t.expected ?? 55, sc = t.score ?? 0, won = sc >= goal && !(t.blocked || []).length && !t.minHeavy, proj = t.projected ?? 0;
  const fill = Math.min(100, Math.round((sc / Math.max(1, goal)) * 100)), more = m.items.filter((x) => x.st.state === "open").reduce((a, x) => a + (x.st.gain || 0), 0);
  return `<div class="br"><a class="matchc" href="#/ranked" title="Today's match: ${sc} of ${goal} points to win · open Ranked for every item">
    <span class="row1"><b>TODAY'S MATCH</b><span class="rp" style="color:${proj >= 0 ? "#2fe3c0" : "#ff7a59"}">${n(proj)} RP</span></span>
    <span class="mbar2"><i class="${won ? "win" : ""}" style="width:${fill}%"></i><span class="lbl">${won ? `WON · +${more} RP still to gain` : `${sc} / ${goal} to win`}</span></span></a><button class="mw-i" type="button" data-matchwhy="1" title="Why is today a win or a loss right now?" aria-label="Why is today a win or a loss right now?">i</button></div>`;
}

// ---------- centre: lanes of habit tiles (option 3) ----------
/** A habit card (, mock round 4 option F): icon tile, + / − pills on the top edge, a green top strip for the best
 * thing working for it (×1.5 / 🛡 / FREE, +n if more), a red bottom strip only for MISS ×2, the state badge; no border, no
 * "late" on the card. Left-click logs (data-hlog, day.js); right-click opens the detailed card (habitDetail). */
const HB_BY_ID = new Map();
let HOME_PTS = {}, HOME_PTS_MIN = {};   // `${module}:${key}` → points at Full / at Min (win plan)
export function tile(x) {
  const st = x.st, s = st.state, k = s === "done" ? (st.over ? "over" : "done") : s, live = s === "open" || s === "min";
  HB_BY_ID.set(String(x.id), x);
  const plus = ["done", "min"].includes(s) ? st.now || 0 : st.gain || 0, minus = Math.abs(st.loss || 0);
  const bad = (st.bands || []).filter((b) => !b.good).map((b) => b.text), twice = bad.length > 0;
  const goods = [...(st.bands || []).filter((b) => b.good).map((b) => b.text), live && st.free ? "FREE SKIP" : ""].filter(Boolean);
  const green = goods.length ? `${goods[0]}${goods.length > 1 ? ` +${goods.length - 1}` : ""}` : "";
  // Points chip: the marks this habit adds toward today's win line if done at Full (from the win plan, Ranked's
  // "+n pts"); yellow, right of the +/− pills; filled in after the plan loads (afterHome → paintPts).
  const ptsN = ptsFor(x);
  const pills = s === "waiting" ? "" : `<span class="hcx-pls">${s !== "lost" ? `<b class="p">${plus ? `+${plus}` : "0"}</b>` : ""}${minus && !st.free ? `<b class="m">−${minus}</b>` : ""}${ptsN > 0 ? ptsChip(x, ptsN) : ""}</span>`;
  const badge = { done: "✓", over: "★", min: "M", lost: "🔒", waiting: "…" }[k];
  return `<div class="hcx ${k}${green ? " goodd" : ""}${twice ? " lined" : ""}"${live && !x.closed ? ` data-hlog="${x.id}" role="button" tabindex="0"` : ""} data-hdet="${x.id}" title="${esc(x.title)} · right-click for details">
    ${pills}<span class="hcx-tile" style="background:${colorOf(x)}">${green ? `<span class="hcx-gd">${esc(green)}</span>` : ""}<span class="hcx-ia">${iconOf(x, 48)}</span>${twice ? `<span class="hcx-pri">${esc(bad[0])}${bad.length > 1 ? ` +${bad.length - 1}` : ""}</span>` : ""}${badge ? `<span class="hcx-st ${k}">${badge}</span>` : ""}</span>
    <span class="hcx-nm">${esc(x.title)}</span></div>`;
}
/** Points this card still adds toward today's win score at Full (open or Min cards only; a Min card shows the Min → Full step). */
function ptsFor(x) { return x.type === "habit" && !x.st?.noWin && ["open", "min"].includes(x.st?.state) ? HOME_PTS[`${x.module}:${x.key}`] || 0 : 0; }   // a day that can't be won: no points to chase
const ptsChip = (x, n) => `<b class="hpts" title="${x.st?.state === "min" ? `Going from Min to Full adds ${n} more point${n === 1 ? "" : "s"}` : `Done at Full, this adds ${n} point${n === 1 ? "" : "s"}`} to today's win score">${n}</b>`;
const topPts = (n, st) => `<span class="pl ptw" title="${st === "min" ? `Going from Min to Full adds ${n} more point${n === 1 ? "" : "s"}` : `Done at Full, this adds ${n} point${n === 1 ? "" : "s"}`} to today's win score">${n}</span>`;
/** Put the points chips on the cards already on screen (the plan arrives after Home is drawn). */
function paintPts() {
  for (const el of document.querySelectorAll(".lcard[data-pk]")) {   // the top cards (Learning and other auto-counted Disciplines)
    const pls = el.querySelector(".pls"); if (!pls) continue; pls.querySelector(".ptw")?.remove();
    const xx = HB_BY_ID.get(el.dataset.hdet), n = !xx?.st?.noWin && ["open", "min"].includes(el.dataset.st) ? HOME_PTS[el.dataset.pk] || 0 : 0; if (n > 0) pls.insertAdjacentHTML("beforeend", topPts(n, el.dataset.st));
  }
  for (const el of document.querySelectorAll(".hcx[data-hdet]")) {
    const x = HB_BY_ID.get(el.dataset.hdet), pls = el.querySelector(".hcx-pls"); if (!x || !pls) continue;
    const n = ptsFor(x), cur = pls.querySelector(".hpts");
    if (cur) cur.remove();
    if (n > 0) pls.insertAdjacentHTML("beforeend", ptsChip(x, n));
  }
}
/** The detailed card (right-click): everything about the habit, in plain words; any number of tags fits. */
function habitDetail(x) {
  const st = x.st, s = st.state, rows = [], twice = st.tags?.includes("twice");
  const say = { open: st.late ? "Late: its time has passed" : "To do", done: st.over ? "Over ★" : "Done at Full ✓", min: `Min done · Full would add +${st.gain || 0}`, lost: "Locked: its check-in closed", waiting: "No weights yet: it doesn't count until you set them" }[s] || s;
  rows.push(["●", say, s === "lost" || st.late ? "bad" : s === "done" ? "good" : ""]);
  rows.push(["⏰", x.fullBy ? `Full by ${x.fullBy} · Min by ${x.deadline}` : x.deadline ? `Check in by ${x.deadline}` : x.time ? `Planned at ${x.time}` : "Any time today", ""]);
  if (st.free) rows.push(["🆓", "Free skip: missing today costs nothing; doing it still pays", "good"]);
  if (st.note) rows.push(["▮", `Progress: ${st.note}`, ""]);
  else if (x.auto && x.progress) { const g = x.progress; rows.push(["▮", `${g.value || 0} / ${g.target} ${g.unit || ""} · Min ${g.min ?? "–"} · Full ${g.target}${g.over != null ? ` · Over ${g.over}` : ""}`, ""]); }
  if (x.streak) rows.push(["🔥", `${x.streak} in a row`, ""]);
  const plus = ["done", "min"].includes(s) ? st.now || 0 : st.gain || 0, minus = Math.abs(st.loss || 0);
  // Win points: the same number as the card's yellow chip, as a third box.
  const pts = ptsFor(x), pmin = s === "open" ? HOME_PTS_MIN[`${x.module}:${x.key}`] : null;
  const ptsBox = pts > 0 ? `<span title="${s === "min" ? `Going from Min to Full adds ${pts} more point${pts === 1 ? "" : "s"}` : `Done at Full, this adds ${pts} point${pts === 1 ? "" : "s"}${pmin != null ? `; done at Min only ${pmin}` : ""}`} to today's win score">${s === "min" ? "Full: win points" : "Win points"}<b class="y">+${pts}</b>${pmin != null ? `<small class="y">Min +${pmin}</small>` : ""}</span>` : "";
  const money = s === "waiting" ? "" : `<div class="hd-money">${s === "lost" ? "" : `<span>${["done", "min"].includes(s) ? "Earned" : "Do it"}<b class="g">+${plus}</b></span>`}${s === "min" ? `<span>Full adds<b class="g">+${st.gain || 0}</b></span>` : `<span>${s === "done" ? "Miss cost" : s === "lost" ? "Missed" : "Miss it"}<b class="l">${s === "done" || st.free ? "—" : minus ? `−${minus}` : "0"}</b></span>`}${ptsBox}</div>`;
  // The same boxes as the Ranked row: the engine's why (Full / Min / missed, or what happened); a locked one = what happened.
  const bx = x.w?.why || [], boxes = bx.length ? `<div class="hd-why">${bx.map(whyBox).join("")}</div>` : "";
  return `<div class="hd-hd"><span class="hd-ic" style="background:${colorOf(x)}">${iconOf(x, 36)}</span><div><h4>${esc(x.title)}</h4><span class="hd-dsc">${esc(x.d.name || x.module)}${x.gain || x.miss ? ` · pays ${esc(st.gain != null && x.gain ? x.gain : x.gain || "—")} · miss costs ${esc(x.miss || "—")}` : ""}</span></div></div>
    ${money}${boxes}<div class="hd-rows">${rows.map(([i, t, c]) => `<div class="hd-r ${c}"><i>${i}</i><span>${esc(t)}</span></div>`).join("")}</div>
    <div class="hd-hint">${x.auto || x.type !== "habit" ? `Counted automatically · click the card to open ${esc(x.d.name || x.module)} · ` : s === "open" || s === "min" ? "Left-click the card to log Full / Min · " : ""}Esc or click elsewhere to close</div>`;
}
function openDetail(el) {
  const x = HB_BY_ID.get(el.dataset.hdet); if (!x) return;
  let d = document.getElementById("hcDet"); if (!d) { d = document.createElement("div"); d.id = "hcDet"; d.className = "hcx-det"; document.body.appendChild(d); }
  d.innerHTML = habitDetail(x); d.classList.add("on");
  const r = el.getBoundingClientRect(), w = 300, left = r.right + 12 + w > innerWidth ? r.left - w - 12 : r.right + 12;
  d.style.left = `${Math.max(8, left)}px`; d.style.top = `${Math.max(8, Math.min(r.top - 10, innerHeight - d.offsetHeight - 8))}px`;
}
const closeDetail = () => document.getElementById("hcDet")?.classList.remove("on");
/** Icons line up on their real shape ("icons are not aligned"): each drawing is re-centred at the same size. */
function centreIcons(root = document) {
  for (const svg of root.querySelectorAll(".hcx-ia > svg")) { if (svg.dataset.c || svg.querySelector("text")) continue; /* a font glyph (Om) is already centred: its box is the font line, not the drawing */ try { const b = svg.getBBox(); if (!b.width) continue; const z = Math.max(b.width, b.height) + 3, cx = b.x + b.width / 2, cy = b.y + b.height / 2; svg.setAttribute("viewBox", `${cx - z / 2} ${cy - z / 2} ${z} ${z}`); svg.dataset.c = "1"; } catch {} }
}
/** The habit lanes (from the day's lane config): [[name, habits]] (exported for the design mocks). */
export function laneGroups(o, m) {
  const cfg = o.lanes || { lanes: [["Morning", "05:00", "12:00"], ["Night", "21:00", "29:00"]], rest: "Rest" };
  const HB = m.items.filter((x) => x.type === "habit" && !x.auto), laneOf = (x) => (x.time && cfg.lanes.find((l) => inLane(x.time, l))?.[0]) || cfg.rest;
  return [...cfg.lanes.map((l) => l[0]), cfg.rest].map((name) => [name, HB.filter((x) => laneOf(x) === name)]).filter(([, xs]) => xs.length);
}
function lanes(o, m) {
  const cfg = o.lanes || { lanes: [["Morning", "05:00", "12:00"], ["Night", "21:00", "29:00"]], rest: "Rest" };
  const HB = m.items.filter((x) => x.type === "habit" && !x.auto), laneOf = (x) => (x.time && cfg.lanes.find((l) => inLane(x.time, l))?.[0]) || cfg.rest;
  const nowL = cfg.lanes.find((l) => inLane(hmNow(), l))?.[0] || cfg.rest, end = (x) => (["done", "lost"].includes(x.st.state) ? 1 : 0);
  // (the lane "?" hint was removed: "it's doing nothing")
  return [...cfg.lanes.map((l) => l[0]), cfg.rest].map((name) => {
    const xs = HB.filter((x) => laneOf(x) === name).sort((a, b) => end(a) - end(b) || swing(b) - swing(a)); if (!xs.length) return "";
    const open = xs.filter((x) => x.st.state === "open"), sg = open.reduce((a, x) => a + (x.st.gain || 0), 0), sl = open.reduce((a, x) => a + Math.min(0, x.st.loss || 0), 0);
    return `<section class="cl cl2${name === nowL ? " now" : ""}"><h3><span>${esc(name)}</span><small>${xs.filter((x) => ["done", "min"].includes(x.st.state)).length}/${xs.length}</small>
      <small class="sum"><b class="g">${n(sg)}</b> <b class="l">${n(sl)}</b></small></h3><div class="ci">${xs.map(tile).join("")}</div></section>`; }).join("");
}

// ---------- public ----------
let HOME_CACHE = null, PLAN_HTML = "";   // the last win plan shows at once on a refresh; the new one replaces it
/** Home: the HUD frame + the centre (today's habits). The win plan fills in afterwards (afterHome). */
export async function homeScreen(api) {
  const [o, rk, qv0, g, ev] = await Promise.all([api("/api/day"), api("/api/rank").catch(() => null), api("/api/quests").catch(() => null), api("/api/guide").catch(() => null), api("/api/economy").catch(() => null)]);
  if (o?.backfillDays != null) globalThis.KZ_BACKFILL = o.backfillDays;   // 0 is a real answer (today only)
  const qv = Array.isArray(qv0?.quests) ? qv0 : null;   // off / an older server → Home without quests, as before
  const m = model(o, rk, qv); HOME_CACHE = { o, m, qv }; rememberDay(o);
  levelMoment(o);
  if (qv) setTimeout(() => showChest(api, qv, ev), 50);
  const slim = `<div class="hud-slim"><form id="dayChat" class="ln-cmd hud-chat" autocomplete="off"><div class="ln-inbox"><input id="dayChatIn" type="text" placeholder="Type @ for commands: @done · @add-habit · @edit · @weights · @remove"><button class="ln-send" type="submit" aria-label="Send" title="Send (Enter)"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#10162e" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button></div><div id="daySuggest" class="ln-suggest" role="listbox" style="display:none"></div></form>${todoStrip(o)}${stakesPill((rk?.days || []).find((d) => d.live))}</div>`;
  const rest = ev?.bag?.find((b) => hasFx(b, "pause_day") && (b.planned || []).some((x) => x.day === o.day));
  const restLine = rest ? `<div class="restday">${S(ICO.moon, 22)} Rest day: today doesn't count. No score, no win, no loss; your streaks carry on.</div>` : "";
  return `<div class="hud">${topLeft(o, rk)}${topCards(m)}${topRight(ev)}${rails(o, qv, ev)}
    <main class="centre">${slim}${restLine}${g?.show ? guidePanel(g) : ""}${lanes(o, m)}</main>
    ${bottomLeft(qv, ev, rk)}<div class="bw">${rest ? `<div class="towin muted">🌙 Rest day: nothing to win or lose today</div>` : PLAN_HTML || `<div class="towin muted">🏆 Working out the cheapest way to win…</div>`}</div>${matchCard(m)}</div>`;
}
/** After Home is on screen: the win plan (slow on the server) fills "To win" without blocking the page. */
let PLAN_KEY = "";
export async function afterHome(api) {
  centreIcons();                                           // habit icons line up on their real shape
  repaintQuestPass();                                      // a quest animation is running: keep its pass value on the new card
  // The win plan is slow on the server (~0.8 s) and blocks other requests: ask again only when today's match changed.
  if (HOME_CACHE?.m.t?.result === "rest") { HOME_PTS = {}; HOME_PTS_MIN = {}; paintPts(); return; }   // rest day: no win plan, no points
  const t = HOME_CACHE?.m.t || {}, key = JSON.stringify([HOME_CACHE?.o.day, t.score, t.projected, (t.items || []).map((i) => i.kind + i.amount)]);
  if (key === PLAN_KEY && PLAN_HTML) return; PLAN_KEY = key;
  const plan = await api("/api/winplan").catch(() => null), el = document.querySelector(".hud .bw"); if (!el || !HOME_CACHE) return;
  const opt = plan?.options?.[0], { o, m } = HOME_CACHE;
  HOME_PTS = plan?.points || {}; HOME_PTS_MIN = plan?.pointsMin || {}; paintPts();                 // no plan → no (stale) numbers
  const chip = (a) => { const h = m.items.find((x) => a.startsWith(x.title)); return `<span class="c"><i style="background:${h ? colorOf(h) : "#c9d4ff"}">${h ? iconOf(h, 14) : ""}</i>${esc(a)}</span>`; };
  // No plan can win: say so, with the engine's reasons (plan.why), and the best damage limit only when it still saves RP.
  if (plan?.state === "lost") { el.innerHTML = PLAN_HTML = `<div class="towin"><span style="color:#ff7a59;font-weight:900">🏆 Can't win today</span>${plan.why?.length ? `<span class="muted">(${esc(plan.why.join(" · "))})</span>` : ""}${opt && opt.gain > 0 ? `<span class="muted"> · doing everything still open saves <span class="g">+${opt.gain} RP</span></span>` : ""}</div>`; return; }
  el.innerHTML = PLAN_HTML = opt ? `<div class="towin" title="Doing these reaches ${opt.score} of ${opt.expected} points (a win); the day then ends at ${n(opt.rp)} RP (missed habits still cost RP)">🏆 To win: ${opt.actions.map(chip).join("")}<span style="font-weight:900">→ <span class="g">win</span> · day ends <span class="${opt.rp >= 0 ? "g" : "l"}">${n(opt.rp)} RP</span></span></div>`
    : plan?.state === "winning" ? `<div class="towin"><span class="g">🏆 Winning: every extra habit still adds its RP</span></div>` : `<div class="towin muted">🏆 No way to win left today: every habit still cuts the loss</div>`;
}

/** Quests page (Q2–Q4): the same quest cards as before, XP rewards, filters. */
export async function questsPage(api) {
  const [qv0, o] = await Promise.all([api("/api/quests").catch(() => null), api("/api/day")]);
  const qv = Array.isArray(qv0?.quests) ? qv0 : null;
  if (!qv) return `<div class="panel"><p class="muted">Quests are off.</p></div>`;
  const F = JSON.parse(sessionStorage.getItem("kzQF") || '{"type":"all","disc":"all","status":"open"}');
  const chip = (k, v, label) => `<button class="fchip${F[k] === v ? " on" : ""}" data-f="${k}:${esc(v)}">${esc(label)}</button>`;
  const names = [...(o.disciplines || []).map((d) => d.name), "General"];
  return `<div class="qfilters"><span class="fg"><small>Type</small>${chip("type", "all", "All")}${[["mega", "Mega"], ["boss", "Boss"], ["season", "Season"], ["event", "Event"], ["rescue", "Rescue"]].map(([v, l]) => chip("type", v, l)).join("")}</span>
    <span class="fg"><small>Discipline</small>${chip("disc", "all", "All")}${names.map((d) => chip("disc", d, d)).join("")}</span>
    <span class="fg"><small>Status</small>${chip("status", "open", "Open")}${chip("status", "done", "Done")}${chip("status", "all", "All")}</span><span class="fcount"></span></div>
    ${specialQuest(o)}${eventBanner(qv)}${rescueCard(qv)}<div class="qpage">${questsSection(qv)}</div>`;
}
export function applyQuestFilters() {
  const F = JSON.parse(sessionStorage.getItem("kzQF") || '{"type":"all","disc":"all","status":"open"}'); let shown = 0;
  for (const c of document.querySelectorAll(".qpage .qs-grid > .qs-card")) {
    const st = c.dataset.status, on = (F.type === "all" || c.dataset.type === F.type) && (F.disc === "all" || c.dataset.disc === F.disc) && (F.status === "all" || (F.status === "open" ? st === "active" || st === "locked" : st === "done"));
    c.style.display = on ? "" : "none"; if (on) shown++;
  }
  const fc = document.querySelector(".fcount"); if (fc) fc.textContent = `${shown} shown`;
}
export function bindHome() {
  // Habit cards: right-click = the detailed card; left-click logs (day.js); Esc / click elsewhere / scroll closes it.
  document.addEventListener("contextmenu", (e) => { const t = e.target.closest?.("[data-hdet]"); if (!t) return; e.preventDefault(); openDetail(t); });
  document.addEventListener("click", (e) => { if (!e.target.closest?.(".hcx-det")) closeDetail(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDetail(); });
  window.addEventListener("hashchange", closeDetail);
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-f]"); if (!b) return;
    const [k, v] = b.dataset.f.split(":"), F = JSON.parse(sessionStorage.getItem("kzQF") || '{"type":"all","disc":"all","status":"open"}');
    F[k] = v; sessionStorage.setItem("kzQF", JSON.stringify(F));
    document.querySelectorAll(`[data-f^="${k}:"]`).forEach((x) => x.classList.toggle("on", x === b)); applyQuestFilters();
  });
  document.addEventListener("keydown", (e) => { const t = e.target.closest?.(".c3[data-hlog], .hcx[data-hlog]"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); t.click(); } });
}
/** Inner-page header (Q1): ← back · title · 🏠 home. */
export const innerHeader = (title) => `<header class="ih${title ? "" : " bare"}"><a href="#" class="ib" data-back="1" title="Back" aria-label="Back">←</a><h1>${esc(title)}</h1><a href="#/lobby" class="ib home" title="Home (H)" aria-label="Home">🏠</a></header>`;
