import { dayEndText } from "/kzday.js";
import { emblem, chest } from "/emblems.js";
import { habitIcon, habitColor } from "/habit-icons.js";
import { powerBadge } from "/power-badge.js";
import { modTags, modIcon, modLegend } from "/mods.js";
import { bossMonster } from "/boss-art.js";
// Ranked screen: rank hero, today's live match, season chart (rank points + daily gain/loss),
// day receipt, match history, road to Pro. Follows.
const GAIN = "#2fe3c0", LOSS = "#ff7a59"; // validated pair on the Arena surface (CVD ΔE 13.2); +/− and direction carry meaning too
// Disciplines come from the registry (CLAUDE.md rule 10), never a hand-written list.
const DISC = (id) => (window.KZ_DISCIPLINES || []).find((d) => d.id === id) || { id, name: id, ui: { color: "#c9d4ff", icon: "" } };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// "20 days 5 h left" (only the time left, with hours); under a day: "5 h 20 min left".
const leftText = (ms) => { const h = Math.floor(ms / 36e5), d = Math.floor(h / 24), m = Math.floor((ms % 36e5) / 6e4);
  return d ? `${d}d ${h % 24}h left` : `${h}h ${m}m left`; };
// A clock whose hand ticks round ("time is going"), drawn in the game's line style.
export const tickClock = (sz = 20) => `<svg class="tick-clock" viewBox="0 0 24 24" width="${sz}" height="${sz}" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#ffd23f" stroke="#10162e" stroke-width="2.4"/><path d="M12 12V7.5" stroke="#10162e" stroke-width="2.4" stroke-linecap="round"/><path class="tc-hand" d="M12 12l3.5 2" stroke="#10162e" stroke-width="2.4" stroke-linecap="round"/></svg>`;
const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
/** One breakdown box from the engine (`match.explain` → why / made: title, parts, total, note). Shared by Ranked rows and the
 *  Home card's right-click detail, so both show the same thing. */
export const whyBox = ({ parts, total, title, note }) => !parts?.length ? "" : `<div class="db-why"><b>${esc(title)}</b>${parts.map((x) => `<span><i>${x.icon}</i>${esc(x.label)}<em class="${x.v >= 0 ? "g" : "l"}">${sign(x.v)}</em></span>`).join("")}<span class="tot">= <em class="${total >= 0 ? "g" : "l"}">${sign(total)}</em></span>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
const ICON = {
  done: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', missed: '<path d="M7 7l10 10M17 7L7 17"/>', bypass: '<path d="M4 12h12M12 6l6 6-6 6"/>',
  bonus: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>', penalty: '<path d="M12 4v10M12 19h.01"/>', rest: '<path d="M4 12h16"/>', todo: '<circle cx="12" cy="12" r="7"/>',
};
const icon = (k, color) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ICON.rest}</svg>`;

// Icon-first hero: chip icons, animated streak fire.
const CHIP = {
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor"/>',
  reset: '<path d="M7 4v5h5" /><path d="M7.5 9A7 7 0 1 1 6 14"/><path d="M12 10v4l2.5 2" />',
  vs: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5L18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/>',
  up: '<path d="M12 19V6M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v13M6 13l6 6 6-6"/>',
  bypass: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M13 7l-3 5h4l-3 5"/>',
  leak: '<path d="M3 6l6 6 4-4 8 8"/><path d="M21 10v6h-6"/>',
  win: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  rankup: '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>',
  star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  form: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9 3v2.5h6V3M8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v3"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="M11.5 12 20 3.5M16 7.5l2.5 2.5M18.5 5l2 2"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 1 0-4V6H3z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  play: '<rect x="3" y="5" width="18" height="14" rx="4"/><path d="M10 9l5 3-5 3z" fill="#10162e"/>',
  bubble: '<path d="M4 5h16v11H9l-5 4z"/><circle cx="9.5" cy="10.5" r="1" fill="#10162e"/><circle cx="14.5" cy="10.5" r="1" fill="#10162e"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  clean: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  cancel: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  goal: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8 3l2.5 7M16 3l-2.5 7"/>',
  season: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  netrp: '<path d="M4 17l5-5 4 4 7-8"/><path d="M15 8h5v5"/>',
  boss: '<path d="M4 14V9.5a8 8 0 0 1 16 0V14z"/><circle cx="12" cy="9.6" r="4.1" fill="#fff" stroke-width="1.7"/><circle cx="12.8" cy="10.2" r="1.45" fill="#10162e" stroke="none"/><path d="M6.6 4.4 12 7.7l5.4-3.3" stroke-width="2.8"/><rect x="10" y="14" width="4" height="2.2" rx=".5" fill="#10162e" stroke="none"/><path d="M5 23v-3.2a2.8 2.8 0 0 1 2.8-2.8h8.4a2.8 2.8 0 0 1 2.8 2.8V23"/><circle cx="12" cy="20.4" r="1.1" fill="#10162e" stroke="none"/>',
  skull: '<path d="M12 3a8 8 0 0 0-8 8c0 3 1.5 5 3.5 6v3h9v-3c2-1 3.5-3 3.5-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11" r="1.6" fill="#10162e"/><circle cx="15" cy="11" r="1.6" fill="#10162e"/><path d="M10 20v-2M14 20v-2"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11"/><path d="M12 14v3M8.5 20.5h7M9.5 20.5c0-2 1-3.5 2.5-3.5s2.5 1.5 2.5 3.5"/>',
  loss: '<path d="M7 7l10 10M17 7L7 17"/>',
};
// The weekly boss chip uses the boss monster (public/boss-art.js), same drawing as the Quests page and the promo.
export const chipIcon = (k, color) => k === "boss" ? `<i style="background:${color}">${bossMonster(28)}</i>` : `<i style="background:${color}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#10162e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CHIP[k]}</svg></i>`;
const tierOf = (label) => { const m = String(label).match(/^(.*?)(?:\s+(I{1,3}))?$/); return [m[1], m[2] || ""]; };
export function fire(n) {
  const lit = n > 0;
  return `<svg viewBox="0 0 64 76" width="92" height="108" aria-hidden="true" class="${lit ? "lit" : ""}">
    <defs><linearGradient id="fireG" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${lit ? "#ff3b2f" : "#5a6aa8"}"/><stop offset=".55" stop-color="${lit ? "#ff8a1f" : "#7d8cc4"}"/><stop offset="1" stop-color="${lit ? "#ffd23f" : "#a3b0e0"}"/></linearGradient>
    <linearGradient id="fireC" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${lit ? "#ffb02e" : "#8796cf"}"/><stop offset="1" stop-color="${lit ? "#fff3a8" : "#c5cdf0"}"/></linearGradient></defs>
    <g class="fl-outer"><path d="M32 3c4 10 16 16 20 29 5 16-5 40-20 40S7 64 9 46c1-9 6-13 8-20 2 6 5 8 8 9-2-12 2-24 7-32z" fill="url(#fireG)" stroke="#10162e" stroke-width="3" stroke-linejoin="round"/></g>
    <g class="fl-inner"><path d="M32 30c3 6 11 10 11 21 0 9-5 16-11 16s-12-6-11-15c1-6 5-9 7-14 1 3 2 4 4 5-1-5-1-9 0-13z" fill="url(#fireC)"/></g>
    <text x="32" y="60" text-anchor="middle" style="font-family:var(--head)" font-weight="700" font-size="${n > 99 ? 18 : 24}" fill="#fff" stroke="#10162e" stroke-width="4" paint-order="stroke">${n}</text>
  </svg>`;
}

const seasonDate = (season, n) => { if (!season?.start) return ""; const x = new Date(season.start + "T12:00:00"); x.setDate(x.getDate() + n - 1); return x.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
function discCard(d, season) {
  const c = d.ui.color;
  const max = Math.max(20, ...d.daily.map((x) => Math.abs(x.net)));
  // One slot per season day (like Profile): a single played day is one bar, not the whole width.
  const byDay = new Map(d.daily.map((x) => [x.day, x])), len = season?.length || d.daily.length;
  const bars = Array.from({ length: len }, (_, k) => { const x = byDay.get(k + 1);
    if (!x) return `<span class="${season && k + 1 === season.day ? "today" : "future"}" title="${season && k + 1 === season.day ? "Today" : "Not played yet"}"></span>`;
    return `<span title="${esc(x.label)}: ${sign(x.net)} RP"><i style="height:${Math.max(3, (Math.abs(x.net) / max) * 50)}%;background:${x.net >= 0 ? GAIN : LOSS};${x.net >= 0 ? "bottom" : "top"}:50%"></i></span>`; }).join("");
  return `<article class="panel rk-disc">
    <div class="row" style="flex-wrap:nowrap;gap:12px">
      <i class="rk-disc-icon" style="background:${c}"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#10162e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.ui.icon}</svg></i>
      <div class="grow" style="min-width:0"><div class="h" style="font-size:20px">${esc(d.name)}${d.sample ? ` <span class="small muted" style="font-family:var(--body)">example</span>` : ""}</div><span class="small muted rk-pw">${d.share}% of the day · ${d.badge ? `<i class="pb-inline" title="${esc(d.level)} · Power ${d.power} / 100">${powerBadge(d.badge.n, { name: d.level, colors: d.badge.colors, label: d.power }, 44)}</i>${esc(d.level)}` : `${esc(d.level)} ${d.power}`}</span></div>
      <div style="text-align:right"><div class="h" style="font-size:28px;color:${d.net >= 0 ? GAIN : LOSS}">${sign(d.net)}</div><span class="small muted">net RP</span></div>
    </div>
    <div class="rk-mini" style="margin-top:0">
      <span class="rk-chip" title="RP earned by doing its quests">${chipIcon("up", GAIN)}<b style="color:${GAIN}">${sign(d.gained)}</b></span>
      <span class="rk-chip" title="RP lost by missing its quests">${chipIcon("down", LOSS)}<b style="color:${LOSS}">${sign(d.missed)}</b></span>
      ${d.bypass ? `<span class="rk-chip" title="RP lost to bypasses">${chipIcon("bypass", LOSS)}<b style="color:${LOSS}">${sign(d.bypass)}</b></span>` : ""}
      <span class="rk-chip" title="Good days this season: ${d.goodDays} of ${d.days}">${chipIcon("trophy", c)}<b>${d.days ? `${Math.round((d.goodDays / d.days) * 100)}%` : "–"}</b></span>
    </div>
    <div><div class="rk-disc-spark" aria-label="Net RP per day this season">${bars}</div><div class="row small muted" style="justify-content:space-between"><span>${esc(seasonDate(season, 1) || d.daily[0]?.label.split(" ").slice(1).join(" ") || "")}</span><span>${esc(seasonDate(season, len) || "")}</span></div></div>
    <div class="list">${d.quests.map((q) => `<div class="row small" style="flex-wrap:nowrap;gap:8px"><span class="grow" style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(q.label)}${d.quests.length > 1 && d.leak && d.leak.label === q.label ? ` <strong style="color:${LOSS}">· leak</strong>` : ""}</span>
      <div class="bar" style="width:50px;height:8px;flex:0 0 50px"><span style="width:${q.of ? (q.done / q.of) * 100 : 0}%;background:${c}"></span></div>
      <span style="width:44px;text-align:right"><strong>${q.done}</strong><span class="muted">/${q.of}</span></span>
      <span style="width:46px;text-align:right;color:${q.cost < 0 ? LOSS : "var(--muted)"}" title="RP lost by missing it">${q.cost < 0 ? sign(q.cost) : "—"}</span></div>`).join("")}</div>
  </article>`;
}

export const rankState = { range: "season", sel: null, data: null, season: null };

export async function rankedScreen(api) {
  // The page never waits for the win plan (~1 s): it shows the last plan at once and afterRanked fills in the fresh one.
  const [v, jr] = await Promise.all([api(`/api/rank${rankState.season ? `?season=${rankState.season}` : ""}`), api("/api/rank/journey").catch(() => null)]);
  rankState.journey = jr;   // afterRanked redraws the climb once it knows the strip's width
  rankState.data = v; rankState.api = api;
  if (rankState.sel == null || !v.days.some((d) => d.day === rankState.sel)) rankState.sel = ([...v.days].reverse().find((d) => !d.live) || v.days[v.days.length - 1])?.day ?? null;
  const r = v.rank, s = v.stats, t = v.today;
  const pct = r.stepSize ? Math.round((r.inStep / r.stepSize) * 100) : 100;
  return `
  <div class="row" style="align-items:baseline">
    <h1 style="font-size:34px">Ranked</h1>
    <span class="rk-season">${v.season.closed ? `<span class="rk-sm">finished at <strong style="color:var(--text)">${esc(r.label)}</strong></span>`
      : `<span class="rk-sl">${tickClock(20)}${leftText(v.season.leftMs ?? v.season.daysLeft * 864e5)}</span>`}</span>
    ${v.seasons.length > 1 ? `<div class="seg" role="group" aria-label="Season" style="margin-left:auto">${v.seasons.map((x) => `<button type="button" data-season="${x.n}" aria-pressed="${x.n === v.season.n}" title="${esc(x.name)} · peak ${esc(x.peak)}${x.final ? ` · finished ${esc(x.final)}` : ""}">S${x.n}</button>`).join("")}</div>` : ""}
    ${v.preview ? `<span class="grow"></span><span style="color:var(--accent);font-weight:700">Sample data. Real matches start.</span>` : v.season.practice ? `<span class="grow"></span><span style="color:var(--accent);font-weight:700" title="Real scoring from your real data, locked at every day end. Season 1 starts fresh at 0 RP.">Practice season · real scoring, doesn't carry into Season 1</span>` : ""}
  </div>

  <section class="panel rk-hero" aria-label="Your rank">
    <div class="rk-emblem">${emblem(r.tier, r.div, 150)}</div>
    <div class="rk-hero-main">
      <div class="h rk-name" style="color:${r.color}">${esc(r.label)}</div>
      <div class="rk-xp" role="progressbar" aria-valuenow="${r.inStep}" aria-valuemax="${r.stepSize || r.inStep}" aria-label="${r.inStep} of ${r.stepSize} RP to ${esc(r.next || "Pro")}" title="${r.inStep} / ${r.stepSize} RP to ${esc(r.next || "Pro")}">
        <div class="rk-xp-track"><span style="width:${pct}%;background:linear-gradient(180deg, ${r.color}, color-mix(in srgb, ${r.color} 70%, #000))"></span><b>${r.inStep} / ${r.stepSize}</b></div>
        ${r.next ? `<span class="rk-xp-next">${emblem(...tierOf(r.next), 46)}</span>` : ""}
      </div>
      <div class="rk-mini">
        <span class="rk-chip" title="Highest rank this season: ${esc(r.peak)}">${chipIcon("crown", "#ffd23f")}<b>${esc(r.peak)}</b></span>
        <span class="rk-chip" title="Highest rank ever: ${esc(r.peakEver)}"><i class="rk-emb">${emblem(...tierOf(r.peakEver), 40)}</i><b>${esc(r.peakEver)}</b></span>
      </div>
    </div>
    <div class="rk-badges">
      <div class="rk-fire" title="Win streak ${s.streak} · best ${s.bestStreak}" aria-label="Win streak ${s.streak}, best ${s.bestStreak}">${fire(s.streak)}<small>best ${s.bestStreak}</small></div>
      <div class="rk-chips">
        <span class="rk-chip" title="Days won this season">${chipIcon("trophy", GAIN)}<b>${s.wins}</b></span>
        <span class="rk-chip" title="Days lost this season">${chipIcon("skull", LOSS)}<b>${s.losses}</b></span>
        <span class="rk-chip" title="Best day: ${esc(s.bestDay.label)}">${chipIcon("up", GAIN)}<b style="color:${GAIN}">${s.bestDay.delta > 0 ? sign(s.bestDay.delta) : "—"}</b></span>
        <span class="rk-chip" title="Worst day: ${esc(s.worstDay.label)}">${chipIcon("down", LOSS)}<b style="color:${LOSS}">${s.worstDay.delta < 0 ? sign(s.worstDay.delta) : "—"}</b></span>
        <span class="rk-chip" title="Rank-ups this season${s.rankDowns ? ` (and ${s.rankDowns} rank-downs)` : ""}">${chipIcon("rankup", "#ffd23f")}<b>${s.rankUps}</b></span>
        <span class="rk-chip" title="Weekly bosses beaten this season">${chipIcon("boss", "#b69cff")}<b>${s.bossesWon}<span class="muted" style="font-size:14px"> / ${s.bossesTotal}</span></b></span>
      </div>
    </div>
  </section>

  ${t ? todayCard(t) : ""}

  <section aria-label="Disciplines">
    <div class="row" style="margin-bottom:12px"><h2 class="grow" style="font-size:24px">Disciplines</h2><span class="small muted">rank points each one earned and lost this season</span></div>
    <div class="rk-discs">${[...v.disciplines].sort((a, b) => b.share - a.share).map((d) => discCard(d, v.season)).join("")}</div>
  </section>

  ${jr ? journeyGraph(jr) : ""}

  <section class="panel" aria-label="Season chart">
    <div class="row">
      <h2 class="grow" style="font-size:22px">Rank points this season</h2>
      <div class="seg" role="group" aria-label="Range">
        <button type="button" data-range="season" aria-pressed="${rankState.range === "season"}">Season</button>
        <button type="button" data-range="week" aria-pressed="${rankState.range === "week"}">Last 7 days</button>
      </div>
    </div>
    <div class="row small" style="gap:16px"><span style="display:inline-flex;align-items:center;gap:6px"><span style="width:14px;height:4px;border-radius:2px;background:${GAIN}"></span>gain day</span><span style="display:inline-flex;align-items:center;gap:6px"><span style="width:14px;height:4px;border-radius:2px;background:${LOSS}"></span>loss day</span><span style="display:inline-flex;align-items:center;gap:6px"><svg width="12" height="10" aria-hidden="true"><path d="M1 9 L6 1 L11 9 Z" fill="var(--accent)" stroke="#10162e"/></svg>ranked up</span><span style="display:inline-flex;align-items:center;gap:6px"><span style="width:14px;height:0;border-top:2px dashed var(--text)"></span>today (live)</span></div>
    <div class="rk-chart" id="rkChart">${v.days.length ? chart(v) : ""}<div class="rk-tip" id="rkTip" hidden></div></div>
    <p class="small muted" style="margin:0">Hover a day for details · click it to open the full breakdown below. Dashed lines are rank boundaries.</p>
  </section>

  <div class="cols">
    <section class="main">${v.days.length ? receipt(v.days.find((d) => d.day === rankState.sel) || t || v.days[v.days.length - 1]) : `<div class="panel"><span class="muted">No matches played yet this season.</span></div>`}</section>
    <section class="side">${history(v.days)}</section>
  </div>

  ${roadHtml(v)}`;
}

// One card per day, boxes per Discipline. Live: what each open item is worth (+if done / −if missed) and what Full
// adds on top of a Min, to pull you up. Past days: what was earned and lost.
function dayBoxes(d, live) {
  const order = (window.KZ_DISCIPLINES || []).map((x) => x.id);
  const mods = [...new Set(d.items.filter((i) => i.module).map((i) => i.module))].sort((a, b) => ((order.indexOf(a) + 99) % 99) - ((order.indexOf(b) + 99) % 99));
  const rank = live ? { gate: 0, missed: 1, min: 2, done: 3, bonus: 4, boss: 4, minheavy: 5, bypass: 6, void: 7 } : { done: 0, min: 1, bonus: 2, boss: 2, missed: 3, gate: 4, minheavy: 4, bypass: 5, void: 6 };
  const clean = (l) => l.replace(/ · (Over|Min)$/, "").replace(/ \((old habit|missed twice)[^)]*\)$/, "");
  const noWin = live && !!d.cantWin;   // from the engine (match.explain), the same flag Home reads   // e.g. an Emergency day: nothing below can win it
  // Each habit's number = its total (engine `explain`: own pay/cost + its bonuses + its share of a day penalty …); open habits show
  // `win` (doing it at Full, with the day's multipliers). Click a row → the engine's boxes.
  const T = (i) => i.total ?? i.amount;
  const why = (parts, total, title, note) => whyBox({ parts, total, title, note });
  const row = (i) => {
    // States from the engine (match.explain → show), the same Home reads.
    const shut = live && i.show?.state === "lost", open = live && i.show?.state === "open", mult = i.mods?.length ? ` ${modTags(i)}` : "";
    const g = shut ? "🔒" : i.kind === "done" ? (i.outcome === "over" ? "★" : "✓") : i.kind === "min" && !open ? "M" : i.kind === "bonus" || i.kind === "boss" || i.kind === "quest" || i.kind === "shield" ? "+" : i.kind === "minheavy" || i.kind === "gate" ? "!" : i.kind === "void" ? "∅" : i.kind === "bypass" ? "⚡" : open ? "" : "✗";
    // Live: what's already done is muted (green made it look like more to get); past receipts stay green.
    const cls = shut ? "shut" : i.kind === "done" || i.kind === "bonus" || i.kind === "boss" || i.kind === "quest" || i.kind === "shield" ? (live ? "got" : "good") : i.kind === "min" && !open ? "min" : open ? "open" : "bad";
    const winV = i.show?.plus ?? 0;   // the same + Home shows
    const worth = shut ? `<span class="db-w" title="Its check-in has closed: it can't be done today"><b class="l">${sign(T(i))}</b></span>` : open ? `<span class="db-w">${noWin ? "" : `<b class="g" title="${esc(i.win?.title || "")}">+${winV}</b>`}${i.show?.minus ? `<b class="l" title="${esc(i.why?.[i.why.length - 1]?.title || "")}">${sign(i.show.minus)}</b>` : ""}</span>`
      : i.kind === "min" && noWin ? `<span class="db-w" title="Counted as Min today: no RP lost, nothing paid (the day can't be won)"><b>0</b></span>`
      : i.kind === "min" && live ? `<span class="db-w"><b class="done" title="What the Min earns (paid if today is won) · click for more">+${i.show?.plus ?? T(i)} RP</b></span>`
      : `<span class="db-w"><b class="${T(i) >= 0 ? "g" : "l"}">${T(i) ? sign(T(i)) : "—"}</b></span>`;
    // Live day ("why is Focus showing day lost"): the void row is a conditional, not a verdict on this Discipline.
    if (noWin && i.kind === "void") return `<div class="db-r bad" title="Today can't be won, so nothing done today is paid."><i class="db-g">∅</i><span class="db-n">Not paid: today can't be won</span><span class="db-w"><b>${sign(i.amount)}</b></span></div>`;
    if (live && i.kind === "void") return `<div class="db-r wait" title="Today isn't won yet (see the status line). If it ends lost, nothing is paid, so this Discipline's ${sign(-i.amount)} would be cancelled."><i class="db-g">⏳</i><span class="db-n">Paid if today is won</span><span class="db-w"><b>${sign(-i.amount)}</b></span></div>`;
    // Marks on every row: done / Min → its share of today's marks (the shares add up to the score in the header);
    // open → "+n" what Full would add; Min also shows "+n" for going Full.
    const k = `${i.module}:${i.key}`, P = rankState.plan;
    const pts = !live || noWin ? "" : open ? ptsTag(P?.points?.[k]) : i.kind === "min" ? `${earnedTag(i.marks)}${ptsTag(P?.points?.[k])}` : i.kind === "done" ? earnedTag(i.marks) : "";
    // The click-open boxes come whole from the engine (`why`: titles, lines, notes — words from topics.json → breakdown); a locked
    // row shows only what happened. Hint icons = the extra lines of the first box (not the ones already shown as a tag).
    const boxes = i.why || [], bd = boxes.map((b) => why(b.parts, b.total, b.title, b.note)).join("");
    const hint = (boxes[0]?.parts || []).slice(1).filter((x) => !x.tag).map((x) => x.icon).join("");
    return `<div class="db-r ${cls}${bd ? " has-why" : ""}" title="${esc(i.label)}${shut ? " · closed for today" : ""}${bd ? " · click for how this number is made" : ""}"${bd ? ` onclick="this.classList.toggle('why-on')"` : ""}><i class="db-g">${g}</i><span class="db-n">${esc(clean(i.label))}${mult}${hint ? ` <span class="db-hint">${hint}</span>` : ""}</span>${pts}${worth}${bd}</div>`;
  };
  const box = (m) => { const D = DISC(m), its = d.items.filter((i) => i.module === m && i.kind !== "rest" && !i.folded).sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || (T(a) - T(b)));
    if (!its.length) return ""; const net = its.reduce((a, i) => a + T(i), 0);
    const left = its.filter((i) => live && i.show?.state === "open").length;
    return `<section class="db-box" aria-label="${esc(D.name)}"><div class="db-top"><i class="db-ic" style="background:${D.ui.color}" title="${esc(D.name)}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#10162e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${D.ui.icon}</svg></i>
      <span class="db-name">${esc(D.name)}</span><span class="grow"></span>${left ? `<span class="small muted">${left} to do</span>` : ""}<b class="db-net" style="color:${net >= 0 ? GAIN : LOSS}" title="${live ? `${esc(D.name)} if the day ended now (open items count as missed)` : `${esc(D.name)} that day`}">${sign(net)}</b></div>${its.map(row).join("")}</section>`; };
  const game = d.items.filter((i) => !i.module && i.kind !== "rest" && i.kind !== "check");
  void game;   // day-level lines are shown in the head's "This day" strip (matchHead), not as chips here
  return `<div class="db-grid">${mods.map(box).join("")}</div>`;
}
/** The live match head: RP if the day ended now, bar with the win line, status, totals, upside. Used by Ranked and Day; the "To win" plan shows only when `plan` is passed (Day; never Ranked). */
/** Points an open item adds to the win score if done at Full (from the win plan's what-ifs). */
const ptW = (n) => `${n} pt${n === 1 ? "" : "s"}`;
export const ptsTag = (n) => (n > 0 ? `<em class="pts" title="Done at Full, this adds ${ptW(n)} to today's win score">+${ptW(n)}</em>` : "");
export const earnedTag = (n) => (n > 0 ? `<em class="pts got" title="Already counted: its share of today's win score (the shares add up to the score above)">${ptW(n)}</em>` : "");
/** F27: one line under the status: how to still win today, or (winning) the 2 actions worth the most. */
/** The win plan as cards ("similar to how Home has, with good cards, easy readability"): each step is a chip
 * with its habit's icon in its Discipline colour, then the RP. `t` = today's match (to find each step's habit). */
export function winPlanLine(p, t = null) {
  if (!p?.options?.length) return "";
  const ico = (d, s = 14) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="#1c2a6e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const chip = (a) => {
    const name = a.split(":")[0].trim(), it = (t?.items || []).find((x) => x.label && x.label.startsWith(name)), d = it ? DISC(it.module) : null;
    return `<span class="wp-c"><i style="background:${d ? habitColor(name, t?.icons?.[it.habitId], t?.colors?.[it.habitId], d.ui.color) : "#c9d4ff"}">${d ? ico(habitIcon(name, d.ui.icon, t?.icons?.[it.habitId])) : ""}</i>${esc(a)}</span>`;
  };
  const tip = (o) => esc(`${o.actions.join(" + ")} → ${o.score} of ${o.expected} points, ${o.rp >= 0 ? "+" : ""}${o.rp} RP`);
  // The end of a row says what doing it means ("how can +20 RP make me win?"): the points vs the win line, then the
  // day's RP at midnight (missed habits still cost RP on a won day).
  const end = (o, pay, more) => `<b class="wp-rp">→ ${o.win ? `<span style="color:${GAIN}">win (${o.score}/${o.expected} pts)</span> · ` : ""}${more ? "+" + pay + " RP more" : `day ends <span style="color:${pay >= 0 ? GAIN : LOSS}">${sign(pay)} RP</span>`}</b>`;
  const row = (o, lead, pay, more = false) => `<div class="wp-row" title="${tip(o)}"><b class="wp-lead">${lead}</b><span class="wp-chips">${o.actions.map(chip).join("")}${end(o, pay, more)}</span></div>`;
  if (p.state === "winning") return `<div class="wp wp-cards">${p.options.map((o, i) => row({ ...o, win: false }, i ? "or" : "⬆ More:", o.gain, true)).join("")}</div>`;
  if (p.state === "lost" && !((p.options[0]?.gain || 0) > 0)) return "";   // the status line already says "Can't win today: …"
  if (p.state === "lost") return `<div class="wp wp-cards"><div class="wp-row"><b class="wp-lead" style="color:${LOSS}">Can't win today</b><span class="muted">${p.why?.length ? `${esc(p.why.join(" · "))}${(p.options[0].gain || 0) > 0 ? " · " : ""}` : ""}${(p.options[0].gain || 0) > 0 ? "best:" : ""}</span></div>${(p.options[0].gain || 0) > 0 ? row({ ...p.options[0], win: false }, "", p.options[0].rp) : ""}</div>`;
  return `<div class="wp wp-cards">${p.options.map((o, i) => row(o, i ? "or" : "🏆 To win:", o.rp)).join("")}</div>`;
}
export function matchHead(t, { compact = false, plan = null, past = false } = {}) {
  // past ("if old days screen is not matching with live screen format then it's a problem"): a scored day uses
  // the SAME head as Today's match — date + result instead of LIVE, the day's RP instead of "if the day ended now".
  const n = past ? { late: true } : t.nudge || { late: true }, rest = t.result === "rest" || !!t.rest, val = past ? (t.delta ?? t.projected) : t.projected;
  // Win / loss comes from the engine's own checks (t.checks), never a copy of the rules here.
  const fails = (t.checks || []).filter((c) => !c.ok), hard = fails.filter((c) => c.fixable === false);
  const winning = t.result === "win", stop = hard.length > 0;
  const sum = (f) => t.items.filter(f).reduce((a, i) => a + (i.amount || 0), 0);
  // The chips are a sum ("not adding up"): ↑ + ★ + ↓ + ∅ + ⚡ + streak = the headline, exactly.
  // rescue counts as a bonus, the daily loss limit as a loss cut (both were in no chip, so the sum didn't add up).
  // A bonus that belongs to one habit (bounce-back) counts with the habits in ↑ — the row shows it inside its number.
  const habitRow = new Set(t.items.filter((i) => i.habitId && i.kind !== "bonus").map((i) => i.habitId)), ownBonus = (i) => i.kind === "bonus" && i.habitId && habitRow.has(i.habitId);
  const earned = sum((i) => i.kind === "done" || i.kind === "min" || ownBonus(i)), bonus = sum((i) => (i.kind === "bonus" && !ownBonus(i)) || i.kind === "boss" || i.kind === "quest" || i.kind === "rescue"), shield = sum((i) => i.kind === "shield" || i.kind === "cap");
  const missed = sum((i) => i.kind === "missed"), voided = sum((i) => i.kind === "void"), bypass = sum((i) => i.kind === "bypass"), streak = sum((i) => i.kind === "penalty");
  const mult = t.items.find((i) => i.kind === "penalty")?.label.match(/×[\d.]+/)?.[0] || "";
  const shutIds = new Set((t.nudge?.todo || []).filter((x) => x.closed).map((x) => x.habitId));
  const upside = t.items.filter((i) => i.kind === "missed" && !shutIds.has(i.habitId)).reduce((a, i) => a + (i.full ?? 0) - i.amount, 0) + t.items.filter((i) => i.kind === "min").reduce((a, i) => a + Math.max(0, (i.full ?? 0) - i.amount), 0);
  // Real numbers: the win score is in points, out of the points the line needs.
  // A past day has no stored checks: its reasons come from its own rows (gates, Min-heavy) and its marks.
  // Days scored from 6 Dec keep their failed checks (kind "check"); older days fall back to their gate / Min-heavy rows (once each).
  const status = rest ? `<strong style="color:#c7a6ff">Rest day</strong> <span class="muted">· ${past ? "it never happened: no score, no win, no loss" : "nothing to win or lose today"}</span>`
    : past ? (winning ? `<strong style="color:${GAIN}">Won: ${t.score - t.expected} points above the line</strong>` : `<strong style="color:${LOSS}">Lost</strong>`)
    : winning ? `<strong style="color:${GAIN}">Winning: ${t.score - t.expected} points above the line</strong>`
    : hard.length ? `<strong style="color:${LOSS}">Can't win today</strong>`
    : `<strong style="color:${n.late ? LOSS : "var(--accent)"}">${n.late ? "Losing" : "Not winning yet"}</strong>`;   // (the reasons are on the bar, the cards and the ⓘ — "remove this")
  // Items on today (from the engine's effects), each with ↩ to take it back until midnight.
  const onToday = past ? [] : (t.onToday || []).filter((u) => u.use);
  const onLine = onToday.length ? `<div class="rk-on">${onToday.map((u) => `<span class="rk-on-c">${esc(u.name)}${u.habitId ? ` · ${esc((t.items.find((i) => i.habitId === u.habitId)?.label || "").replace(/ \(.*$/, ""))}` : ""}${(u.kinds || [u.kind]).some((k) => k === "cut_loss" || k === "shield_pct") ? ` ${u.amount}%` : ""} on today <button class="ec-x" type="button" data-return="${u.use}" title="Take it back (until ${dayEndText()})">↩</button></span>`).join("")}</div>` : "";
  if (!past) window.KZ_MATCH_NOW = t;   // the ⓘ "why" pop-up reads it (public/match-why.js)
  const badge = rest ? ["REST", "#c7a6ff"] : winning ? ["WIN", GAIN] : ["LOSS", LOSS];
  const title = past ? `${esc(t.label)} <span class="small" style="color:${badge[1]};font-family:var(--body);font-weight:800">${badge[0]}</span>` : `Today's match <span class="small" style="color:var(--accent);font-family:var(--body);font-weight:800">LIVE</span>`;
  return `<div class="row" style="align-items:baseline"><h2 class="grow" style="font-size:${compact ? 19 : 22}px">${title}</h2>
      ${past ? `<span class="small muted">${esc(t.rankAfter || "")}</span>` : `<button class="mw-i rk" type="button" data-matchwhy="1" title="Why is today a win or a loss right now?" aria-label="Why is today a win or a loss right now?">i</button><span class="small muted">if the day ended now</span>`}<strong class="h" style="font-size:${compact ? 24 : 30}px;color:${val >= 0 ? GAIN : LOSS}">${sign(val)} RP</strong></div>
    <!-- The bar runs to the win line, like Home: full = won; no middle marker. -->
    <div class="rk-match${compact ? " sm" : ""}" role="img" aria-label="${t.score} points of ${t.expected} needed to win the day.">
      <div class="rk-xp-track rk-match-track">
        <span style="width:${Math.min(100, Math.round((t.score / Math.max(1, t.expected)) * 100))}%;background:linear-gradient(180deg, ${winning ? "#6ff5da" : n.late || stop ? "#ffa08a" : "#ffe27a"}, ${winning ? GAIN : n.late || stop ? LOSS : "#ffd23f"})"></span>
        <b class="rk-match-lbl">${rest ? "REST DAY" : winning ? `WON · ${t.score} / ${t.expected} pts` : past ? `LOST · ${t.score} / ${t.expected} pts` : stop ? `CAN'T WIN TODAY · ${t.score} / ${t.expected}` : `${t.score} / ${t.expected} to win`}</b>
      </div>
    </div>
    ${onLine}<div class="row" style="gap:10px;align-items:center;flex-wrap:wrap"><p style="margin:0" class="grow">${status}${t.mods?.length ? ` <span class="small">· ${modTags(t)}</span>` : ""}${floorNote(t) ? ` <span class="small muted">· ${floorNote(t)}</span>` : ""}</p>
    <div class="rc-sum">
      <span class="rk-chip" title="${winning ? "Habits so far (bounce-backs included)" : "Habits so far (bounce-backs included), paid only if the day is won"}">${chipIcon("up", GAIN)}<b style="color:${GAIN};${winning ? "" : "opacity:.45"}">${sign(earned)}</b></span>
      <span class="rk-chip" title="Separate lines: rescue, weekly bosses (spelled out under the chips)">${chipIcon("star", "#ffd23f")}<b style="color:${GAIN};${winning || !voided ? "" : "opacity:.45"}">${sign(bonus)}</b></span>
      <span class="rk-chip" title="Missed or still open: lost if the day ends like this">${chipIcon("down", LOSS)}<b style="color:${LOSS}">${sign(missed)}</b></span>
      ${voided ? `<span class="rk-chip" title="Losing: a lost day pays nothing, so ↑ and ★ are cancelled">${chipIcon("cancel", LOSS)}<b style="color:${LOSS}">${sign(voided)}</b></span>` : ""}
      ${bypass ? `<span class="rk-chip" title="Bypasses today">${chipIcon("bypass", LOSS)}<b style="color:${LOSS}">${sign(bypass)}</b></span>` : ""}
      ${shield ? `<span class="rk-chip" title="Loss cut: shield or the daily loss limit">${chipIcon("shield", GAIN)}<b style="color:${GAIN}">${sign(shield)}</b></span>` : ""}
      ${streak ? (() => { const pm = t.items.find((i) => i.kind === "penalty")?.mods?.[0]; return `<span class="rk-chip" title="${esc(pm?.why || "Losses in a row")}"><i class="rk-streak" style="background:${LOSS}">${modIcon("streak", 22, "#10162e")}<svg class="rk-streak-n" viewBox="0 0 56 22" width="56" height="22" aria-hidden="true"><text x="28" y="17" text-anchor="middle" style="font-family:var(--head)" font-weight="700" font-size="18" fill="#fff" stroke="#10162e" stroke-width="5" stroke-linejoin="round" paint-order="stroke"><tspan font-size="14">×</tspan><tspan dx="3">${esc(String(mult).replace(/^×/, ""))}</tspan></text></svg></i><b style="color:${LOSS}">${sign(streak)}</b></span>`; })() : ""}
      <span class="rk-eq" title="${past ? "That day's rank points" : "If the day ended now"}">= <b style="color:${val >= 0 ? GAIN : LOSS}">${sign(val)}</b></span>
      ${upside && !stop && !past && !rest ? `<span class="db-up" title="Do everything still open at Full (and turn Mins into Full): this is how much better the day gets">Finish everything at Full → <b>+${upside} RP</b> better</span>` : ""}
    </div></div>${extrasStrip(t)}${plan ? `<div class="wp-slot">${winPlanLine(plan, t)}</div>` : ""}`;
}
/** The day's extra lines in plain words ("clearly showing why multipliers have happened"): every line that isn't
 * one habit's own pay — losses in a row, rescue, shield, the daily loss limit, weekly bosses — with its number and, when the
 * engine gave one, why. They are the ★ / 💀 / 🛡 chips above, spelled out. Generic: any such kind shows up. */
const XK = { penalty: "💀", rescue: "🛟", shield: "🛡", cap: "⛔", boss: "👹", bonus: "↺", quest: "★" };
function extrasStrip(t) {
  // Exactly the whole-day rows (Balance modifiers.rows reach "day", set by the engine), never a habit's own line.
  const xs = t.items.filter((i) => !i.folded && i.reach === "day" && !["check", "rest", "void", "gate", "minheavy"].includes(i.kind)).filter((i) => i.amount);
  // (Bounce-backs are inside their habits' numbers and the ↑ chip, so they are not a separate line here.)
  if (!xs.length) return "";
  return `<div class="xs" aria-label="This day's extra lines"><b class="xs-h">This day</b>${xs.map((i) => { const why = i.mods?.[0]?.why;
    return `<span class="xs-i ${i.amount >= 0 ? "g" : "l"}">${XK[i.kind] || "•"} ${esc(i.label)} <b>${sign(i.amount)}</b>${why ? `<small>${esc(why)}</small>` : ""}</span>`; }).join("")}</div>`;
}
// The tag legend under the head.
function legendOf(t, live) {
  const leg = modLegend([...(t.mods || []), ...t.items.flatMap((i) => i.mods || [])]);
  return leg;   // (the "* more RP if you do it at Full" note went with the blue number: it's in the Min row's breakdown now)
}
/** Today's stakes ("dynamic enough … if I add any new rule … it should automatically come there"): a list from the
 * engine — every rule whose effect hangs on today's result (src/match.js STAKE_RULES), with its words from the Guide text
 * (topics.json → stakes). This draws whatever comes: tone, icon, title, big number, one line (no habit icons:), and "how it works" behind
 * an ⓘ. It knows no rule. Recessed tiles (information, not buttons). */
const STK_IC = {   // icon names used by topics.json stakes (unknown → warning)
  shield: '<path d="M12 3l7.5 3v5.5c0 5-3.6 8.2-7.5 10-3.9-1.8-7.5-5-7.5-10V6z"/>',
  buoy: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M6 6l3.5 3.5M18 6l-3.5 3.5M6 18l3.5-3.5M18 18l-3.5-3.5"/>',
  comeback: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/>',
  skull: '<path d="M12 3a8 8 0 0 0-8 8c0 3 1.5 5 3.5 6v3h9v-3c2-1 3.5-3 3.5-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11" r="1.6" fill="#10162e"/><circle cx="15" cy="11" r="1.6" fill="#10162e"/><path d="M10 20v-2M14 20v-2"/>',
  warning: '<path d="M12 4 3 20h18Z"/><path d="M12 10v4M12 17v.01"/>',
};
const stkIcon = (name, bg) => name === "boss" ? `<i class="stk-ic" style="background:${bg}">${bossMonster(30)}</i>`
  : !STK_IC[name] && (window.KZ_MODS || {})[name] ? `<i class="stk-ic" style="background:${bg}">${modIcon(name, 26, "#10162e")}</i>`   // a Balance mods tag (event, weekend …)
  : `<i class="stk-ic" style="background:${bg}"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#10162e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${STK_IC[name] || STK_IC.warning}</svg></i>`;
export function stakesBanner(t) {
  const list = Array.isArray(t?.stakes) ? t.stakes : []; if (!list.length) return "";
  const won = t.result === "win";
  const tile = (x) => `<div class="stk-c ${x.tone === "bad" ? "bad" : "good"}"><div class="stk-top">${stkIcon(x.icon, x.tone === "bad" ? LOSS : GAIN)}<b>${esc(x.title)}</b>
      ${x.how ? `<button class="stk-i" type="button" aria-label="How ${esc(x.title)} works" title="How it works" onclick="this.closest('.stk-c').classList.toggle('how')">i</button>` : ""}</div>
    <div class="stk-num">${esc(x.big)}</div><p class="stk-line">${esc(x.line)}</p>
    ${x.how ? `<div class="stk-how" role="note"><b>How it works</b><p>${esc(x.how)}</p><button class="stk-x" type="button" aria-label="Close" onclick="this.closest('.stk-c').classList.remove('how')">✕</button></div>` : ""}</div>`;
  return `<section class="panel stk${won ? " won" : ""}" aria-label="Today's stakes"><div class="stk-hd"><h2>What's at stake today</h2>${won ? `<span class="stk-st on">✓ Winning — keep it won</span>` : ""}</div><div class="stk-grid">${list.map(tile).join("")}</div></section>`;
}
/** Home's one-line version ("really small … should not push any other card"): the stakes' short labels, opens Ranked. */
export function stakesPill(t) {
  const list = Array.isArray(t?.stakes) ? t.stakes : []; if (!list.length) return "";
  const won = t.result === "win";
  return `<a class="stakes-pill${won ? " on" : ""}" href="#/ranked" title="${esc(list.map((x) => x.line).join(" · "))}">${won ? "✓ winning · " : "Today: "}${esc(list.map((x) => x.short).join(" · "))}</a>`;
}
function todayCard(t) {
  return `${stakesBanner(t)}<section class="panel" aria-label="Today's match">${matchHead(t)}${legendOf(t, true)}${dayBoxes({ ...t, nudge: t.nudge }, true)}</section>`;
}

/** Your climb, all seasons ("that graph of going up and down … in our ranked section"): one point per scored day,
 * the tier ladder with its emblems on the left and dashed lines where a season starts. (No drop notes: the player, those were for the
 * promo only.) Same look as the promo walkthrough. */
function journeyGraph(j) {
  const D = j.days; if (D.length < 2) return "";
  const pts = [], seasons = [];
  D.forEach((d, i) => {
    const prev = D[i - 1];
    if (!prev || prev.season !== d.season) { seasons.push({ i, n: d.season }); pts.push({ i: i - 0.45, v: d.before }); }
    pts.push({ i, v: d.after });
  });
  const vs = pts.map((p) => p.v), lo = Math.max(0, Math.floor(Math.min(...vs) / 3) * 3), hi = Math.ceil((Math.max(...vs) + 2) / 3) * 3;   // Pro (one step) still gets a full band
  // Many seasons ("I'm expecting scrolling"): a fixed width per day, the tier ladder pinned on the left and the
  // line in a sideways-scrolling strip that opens at the latest day (afterRanked). PX = pixels per scored day (my pick:
  // about two seasons on screen); a short history still fills the width.
  const PX = 14, L = 176, R = 24, T = 18, H = 300, n = D.length, HT = T + H + 30;
  const vis = rankState.climbW || Math.max(600, (globalThis.innerWidth || 1200) - 306);   // the strip's visible width (measured after the first draw)
  const PW = Math.max(vis, n * PX + R), x = (i) => ((i + 0.5) / n) * (PW - R), y = (v) => T + H - ((v - lo + 0.5) / (hi - lo)) * H;
  const tiers = []; for (let k = lo; k < hi && k < j.ladder.length; k += 3) tiers.push(k);
  let axis = `<svg class="jg-axis" width="${L}" height="${HT}" role="img" aria-label="Tiers">`, plot = `<svg width="${PW}" height="${HT}" role="img" aria-label="Your rank over every season" style="display:block;overflow:visible">`;
  tiers.forEach((k, ti) => { const t = j.ladder[k].tier, y0 = y(Math.min(hi, k + 3) - 0.5), y1 = y(k - 0.5);
    plot += `<rect x="0" y="${y0}" width="${PW - R}" height="${y1 - y0}" fill="${ti % 2 ? "rgba(255,255,255,.035)" : "transparent"}"/>`;
    axis += `<g transform="translate(${L - 58} ${(y0 + y1) / 2 - 22})">${emblem(t, "", 44)}</g><text x="${L - 66}" y="${(y0 + y1) / 2 + 6}" text-anchor="end" font-family="var(--head)" font-size="17" fill="var(--muted)">${esc(t)}</text>`; });
  seasons.forEach((s) => { const sx = x(s.i - 0.45); plot += `<line x1="${sx}" x2="${sx}" y1="${T}" y2="${T + H}" stroke="#ff9aa8" stroke-width="2" stroke-dasharray="7 7"/><text x="${sx + 6}" y="${T + 14}" font-size="13" font-weight="800" fill="#ff9aa8">${s.n ? `SEASON ${s.n}` : "PRACTICE"}</text>`; });
  const d = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  plot += `<path d="${d}" fill="none" stroke="#10162e" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#ffd23f" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
  const lst = pts[pts.length - 1], cur = j.ladder[lst.v];
  plot += `<g transform="translate(${x(lst.i) - 24} ${y(lst.v) - 30})">${emblem(cur.tier, cur.div, 48)}</g></svg>`;
  return `<section class="panel" aria-label="Your climb"><div class="row"><h2 class="grow" style="font-size:22px">Your climb · all seasons</h2></div><div class="jg">${axis}</svg><div class="jg-scroll" id="rkClimb">${plot}</div></div></section>`;
}

function chart(v) {
  const all = v.days;
  const days = rankState.range === "week" ? all.slice(-7) : all;
  const first = days[0].day, last = rankState.range === "week" ? days[days.length - 1].day : v.season.length;
  const W = 1000, L = 64, R = 16, H1 = 220, GAP = 44, H2 = 120, T = 12, H = T + H1 + GAP + H2 + 26;
  const n = last - first + 1, xStep = (W - L - R) / n;
  const x = (day) => L + (day - first + 0.5) * xStep;
  // Rank points never go below 0 (the floor), so the line never does either; the gain/loss bars still show the real day score.
  const pts = days.map((d) => ({ d, y: Math.max(0, d.live ? d.rpBefore + d.projected : d.rpAfter) }));
  const ys = [days[0].rpBefore, ...pts.map((p) => p.y)];
  const floors = v.road.map((s) => s.floor);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  lo = Math.max(0, Math.max(...floors.filter((f) => f <= lo)) - 80);
  hi = Math.min(...floors.filter((f) => f > hi).concat(hi + 300)) + 60;
  const y1 = (rp) => T + H1 - ((rp - lo) / (hi - lo)) * H1;
  const maxAbs = Math.max(100, ...days.map((d) => Math.abs(d.delta ?? d.projected ?? 0)));
  const z = T + H1 + GAP + H2 / 2;
  const y2 = (dv) => z - (dv / maxAbs) * (H2 / 2 - 6);
  let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Rank points per day this season, and daily gain or loss" style="width:100%;height:auto;display:block;overflow:visible">`;
  // rank boundary lines
  v.road.forEach((s) => { if (s.floor >= lo && s.floor < hi) out += `<line x1="${L}" x2="${W - R}" y1="${y1(s.floor)}" y2="${y1(s.floor)}" stroke="rgba(255,255,255,.28)" stroke-dasharray="4 6"/><text x="${L - 8}" y="${y1(s.floor) + 4}" text-anchor="end" font-size="12" fill="var(--muted)">${esc(s.label)}</text>`; });
  out += `<text x="${L}" y="${T - 2}" font-size="12" fill="var(--muted)">Rank points</text>`;
  // line segments coloured by that day's direction
  let prev = { x: x(days[0].day) - xStep / 2, y: y1(days[0].rpBefore) };
  for (const p of pts) {
    const cx = x(p.d.day), cy = y1(p.y), up = (p.d.delta ?? p.d.projected) >= 0;
    out += `<line x1="${prev.x}" y1="${prev.y}" x2="${cx}" y2="${cy}" stroke="${up ? GAIN : LOSS}" stroke-width="3" stroke-linecap="round" ${p.d.live ? 'stroke-dasharray="5 5"' : ""}/>`;
    prev = { x: cx, y: cy };
  }
  for (const p of pts) {
    const cx = x(p.d.day), cy = y1(p.y), up = (p.d.delta ?? p.d.projected) >= 0, sel = p.d.day === rankState.sel;
    out += `<circle cx="${cx}" cy="${cy}" r="${sel ? 7 : 5}" fill="${p.d.live ? "var(--panel)" : up ? GAIN : LOSS}" stroke="${p.d.live ? (up ? GAIN : LOSS) : "var(--panel)"}" stroke-width="${p.d.live ? 2.5 : 2}"/>`;
    if (p.d.rankUp) out += `<path d="M${cx - 6} ${cy - 11} L${cx} ${cy - 20} L${cx + 6} ${cy - 11} Z" fill="var(--accent)" stroke="#10162e" stroke-width="1.5"><title>Ranked up to ${esc(p.d.rankAfter)}</title></path>`;
    if (p.d.rankDown) out += `<path d="M${cx - 6} ${cy + 11} L${cx} ${cy + 20} L${cx + 6} ${cy + 11} Z" fill="${LOSS}" stroke="#10162e" stroke-width="1.5"><title>Dropped to ${esc(p.d.rankAfter)}</title></path>`;
  }
  // daily gain / loss bars (second chart, own axis)
  out += `<text x="${L}" y="${T + H1 + GAP - 10}" font-size="12" fill="var(--muted)">Daily gain / loss</text>`;
  out += `<line x1="${L}" x2="${W - R}" y1="${z}" y2="${z}" stroke="rgba(255,255,255,.4)"/><text x="${L - 8}" y="${z + 4}" text-anchor="end" font-size="12" fill="var(--muted)">0</text>`;
  out += `<text x="${L - 8}" y="${y2(maxAbs) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">+${maxAbs}</text><text x="${L - 8}" y="${y2(-maxAbs) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">−${maxAbs}</text>`;
  const bw = Math.min(26, xStep * 0.62);
  const best = Math.max(...days.filter((d) => !d.live).map((d) => d.delta)), worst = Math.min(...days.filter((d) => !d.live).map((d) => d.delta));
  for (const d of days) {
    const dv = d.delta ?? d.projected, cx = x(d.day), top = Math.min(y2(dv), z), h = Math.max(2, Math.abs(y2(dv) - z));
    out += `<rect x="${cx - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="4" fill="${dv >= 0 ? GAIN : LOSS}" ${d.live ? `fill-opacity=".35" stroke="${dv >= 0 ? GAIN : LOSS}" stroke-dasharray="3 3"` : ""}/>`;
    if (!d.live && (d.delta === best || d.delta === worst)) out += `<text x="${cx}" y="${dv >= 0 ? top - 6 : top + h + 14}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--text)">${sign(dv)}</text>`;
  }
  // x axis labels
  for (let dday = first; dday <= last; dday++) if (rankState.range === "week" || (dday - 1) % 3 === 0 || dday === last) out += `<text x="${x(dday)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--muted)">${dday === v.today?.day ? "Today" : rankState.range === "week" ? esc(all.find((q) => q.day === dday)?.label.split(" ").slice(0, 2).join(" ")) : dday}</text>`;
  // crosshair + hit targets
  out += `<line id="rkCross" x1="0" x2="0" y1="${T}" y2="${H - 22}" stroke="rgba(255,255,255,.7)" stroke-width="1" visibility="hidden"/>`;
  for (const d of days) out += `<rect data-hit="${d.day}" data-x="${x(d.day)}" x="${x(d.day) - xStep / 2}" y="${T}" width="${xStep}" height="${H - T - 20}" fill="transparent" style="cursor:pointer"/>`;
  return out + "</svg>";
}

/** "RP can't go below 0" when a day's score is bigger than the RP there was to lose. */
const floorNote = (d) => { const dv = d.delta ?? d.projected; if (!(dv < 0 && d.rpBefore + dv < 0)) return "";
  return d.rpBefore ? `RP can't go below 0: only −${d.rpBefore} ${d.live ? "would count" : "counted"}` : `RP can't go below 0, so ${d.live ? "you'd stay" : "you stayed"} at 0`; };
function tipHtml(d) {
  const dv = d.delta ?? d.projected;
  const top = [...d.items].filter((i) => i.amount).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 4);
  return `<strong>${esc(d.label)}</strong> · ${d.live ? "live" : d.result === "win" ? "WIN" : "LOSS"}<br>
    <span style="color:${dv >= 0 ? GAIN : LOSS};font-weight:800">${sign(dv)} RP</span> <span class="muted">· ${d.score}% vs ${d.expected}%</span><br>${floorNote(d) ? `<span class="small muted">${floorNote(d)}</span><br>` : ""}<span class="small">${d.rankUp ? `<strong style="color:var(--accent)">▲ Ranked up to ${esc(d.rankAfter)}</strong>` : d.rankDown ? `<strong style="color:${LOSS}">▼ Dropped to ${esc(d.rankAfter)}</strong>` : esc(d.rankAfter)}</span>
    <div style="margin-top:6px;display:grid;gap:2px">${top.map((i) => `<span class="small">${esc(i.label)} <strong style="color:${i.amount >= 0 ? GAIN : LOSS}">${sign(i.amount)}</strong></span>`).join("")}</div>`;
}

// Past day breakdown: the SAME card as Today's match (head, bar, status, chips that add up, legend, boxes) for a scored day.
function receipt(d) {
  if (d.live) return `<div class="panel"><span class="muted">Today is the live card above. Pick a past day in Match history to see its breakdown.</span></div>`;
  return `<section class="panel rc" aria-label="Day breakdown">${matchHead(d, { past: true })}${legendOf(d, false)}${d.result === "rest" ? "" : dayBoxes(d, false)}</section>`;
}

function history(days) {
  return `<div class="panel" aria-label="Match history"><h2 style="font-size:22px">Match history</h2>
    <div class="rk-hist">${[...days].reverse().map((d) => { const dv = d.delta ?? d.projected; const sel = d.day === rankState.sel;
      return `<button type="button" data-day="${d.day}" aria-pressed="${sel}">
        <span class="rk-res" style="background:${d.live ? "var(--accent)" : d.result === "win" ? GAIN : d.result === "rest" ? "#c7a6ff" : LOSS}">${d.live ? "LIVE" : d.result === "win" ? "W" : d.result === "rest" ? "R" : "L"}</span>
        <span class="grow" style="text-align:left"><strong>${esc(d.label)}</strong><br><span class="small muted">${d.score}% vs ${d.expected}% · ${esc(d.rankAfter)}</span></span>
        <strong style="color:${dv >= 0 ? GAIN : LOSS}">${sign(dv)}</strong></button>`; }).join("")}</div></div>`;
}

function roadHtml(v) {
  const here = v.rank.step;
  let xPos = 90; const nodes = [], heads = [];
  v.road.forEach((s, i) => {
    const gap = s.tier === "Legendary" ? 160 : s.tier === "Masters" ? 190 : 130;
    if (s.div === "I" || s.tier === "Pro") {
      // Tier reward lives in the tier's emblem, at the START of the tier, always in full colour.
      const reward = v.road.find((q) => q.tier === s.tier && q.reward)?.reward;
      const lastIdx = v.road.findLastIndex((q) => q.tier === s.tier);
      const state = lastIdx < here ? "claimed" : i <= here ? "current" : "locked";
      heads.push({ x: xPos, tier: s.tier, reward, state });
    }
    nodes.push({ ...s, x: xPos, here: i === here });
    xPos += gap;
  });
  const W = xPos + 40, hx = nodes[here].x;
  const stateIcon = { claimed: `<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${GAIN}"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#10162e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    current: `<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="var(--accent)"/><path d="M12 7v6l3 2" fill="none" stroke="#10162e" stroke-width="2.6" stroke-linecap="round"/></svg>`,
    locked: `<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="3" fill="#cfd6e2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#cfd6e2" stroke-width="2.6"/></svg>` };
  return `<section class="panel" aria-label="Road to Pro"><div class="row"><h2 class="grow" style="font-size:22px">Road to Pro</h2><span class="small muted">12,750 RP from Bronze I · each tier's emblem shows its reward</span></div>
    <div class="rk-road" id="rkRoad"><div style="position:relative;width:${W}px;height:370px">
      <div class="rk-track"></div><div class="rk-fill" style="width:${hx - 30}px"></div>
      ${heads.map((h) => `<div class="rk-head rk-head-${h.state}" style="left:${h.x}px">${emblem(h.tier, "", 128)}
        <span class="rk-reward">${stateIcon[h.state]}<strong>${esc(h.tier)}</strong>${h.reward ? ` · ${esc(h.reward)}` : ""}</span></div>`).join("")}
      ${nodes.map((nd) => `<div class="rk-node${nd.here ? " here" : ""}" style="left:${nd.x}px" title="${esc(nd.label)} · ${nd.floor.toLocaleString()} RP">${emblem(nd.tier, nd.tier === "Pro" ? "" : nd.div, nd.here ? 92 : 64)}</div>`).join("")}
      <span class="rk-you" style="left:${hx}px">YOU · ${v.rank.inStep}/${v.rank.stepSize}</span>
    </div></div></section>`;
}

// ---------- interactions (bound once) ----------
export function bindRanked(rerender) {
  document.addEventListener("mouseover", (e) => {
    const hit = e.target.closest?.("[data-hit]"); const tip = document.getElementById("rkTip"); const cross = document.getElementById("rkCross");
    if (!hit || !tip || !rankState.data) return;
    const d = rankState.data.days.find((q) => q.day === Number(hit.dataset.hit));
    tip.innerHTML = tipHtml(d); tip.hidden = false;
    cross.setAttribute("x1", hit.dataset.x); cross.setAttribute("x2", hit.dataset.x); cross.setAttribute("visibility", "visible");
    const box = document.getElementById("rkChart").getBoundingClientRect(), hb = hit.getBoundingClientRect();
    const left = hb.left - box.left + hb.width / 2; const flip = left > box.width - 310;
    tip.style.left = `${flip ? left - 300 : left + 14}px`; tip.style.top = "8px";
  });
  document.addEventListener("mouseout", (e) => {
    if (e.target.closest?.("[data-hit]") && !e.relatedTarget?.closest?.("[data-hit]")) { const tip = document.getElementById("rkTip"); if (tip) tip.hidden = true; document.getElementById("rkCross")?.setAttribute("visibility", "hidden"); }
  });
  document.addEventListener("click", (e) => {
    const sea = e.target.closest?.("[data-season]");
    if (sea) { rankState.season = Number(sea.dataset.season); rankState.sel = null; rerender(); return; }
    const hit = e.target.closest?.("[data-hit],[data-day]"); const rng = e.target.closest?.("[data-range]");
    if (hit) { rankState.sel = Number(hit.dataset.hit || hit.dataset.day); rerender(); }
    if (rng) { rankState.range = rng.dataset.range; rerender(); }
  });
}
export function afterRanked() {
  const climb = document.getElementById("rkClimb");
  if (climb) { const w = climb.clientWidth; if (w && Math.abs(w - (rankState.climbW || 0)) > 4) { rankState.climbW = w; const sec = climb.closest("section"), j = rankState.journey; if (sec && j) sec.outerHTML = journeyGraph(j); } }
  const cl2 = document.getElementById("rkClimb"); if (cl2 && !cl2.dataset.scrolled) { cl2.scrollLeft = cl2.scrollWidth; cl2.dataset.scrolled = "1"; }   // open at the latest day
  const road = document.getElementById("rkRoad"); const you = road?.querySelector(".rk-you");
  if (road && you && !road.dataset.scrolled) { road.scrollLeft = Math.max(0, you.offsetLeft - road.clientWidth / 2); road.dataset.scrolled = "1"; }
  // No "To win" block on Ranked; the win plan is still read for each item's "+n pts" tag. It is slow on the
  // server (~1 s, blocks other requests), so ask again only when today's match changed.
  const t = rankState.data?.today, api = rankState.api;
  const key = t && JSON.stringify([t.score, t.projected, (t.items || []).map((i) => i.kind + i.amount)]);
  if (t && api && key !== rankState.planKey) { rankState.planKey = key; api("/api/winplan").then((plan) => { rankState.plan = plan; }).catch(() => {}); }
}
export { todayCard as rankTodayCard, receipt as rankReceipt };   // public/ranked-scenarios.html (one real day per RP source)
