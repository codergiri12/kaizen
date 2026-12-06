// Profile screen: who the player is: rank, peak, stats, discipline power, achievement showcase + collection, seasons.
import { dayEndText } from "/kzday.js";
import { emblem, medal, RARITY, RARITY_TEXT } from "/emblems.js";
import { chipIcon, fire } from "/ranked.js";
import { powerBadge } from "/power-badge.js";
const GAIN = "#2fe3c0", LOSS = "#ff7a59";
const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const date = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const RC = RARITY_TEXT; // rarity text colours (readable on Arena blue)

export const profileState = { filter: "all" };
const ORDER = ["common", "rare", "epic", "legendary", "ascended"];

export async function profileScreen(api) {
  const p = await api("/api/profile");
  const shown = p.achievements.filter((a) => profileState.filter === "all" || a.discipline === profileState.filter)
    // earned first (rarest first), then what's next: easiest first
    .sort((a, b) => (b.earned - a.earned) || (a.earned ? ORDER.indexOf(b.rarity) - ORDER.indexOf(a.rarity) : ORDER.indexOf(a.rarity) - ORDER.indexOf(b.rarity)) || b.progress / b.target - a.progress / a.target);
  const filters = [{ id: "all", name: "All" }, ...p.disciplines.filter((d) => d.active)];
  return `
  <div class="row" style="align-items:baseline">
    <h1 style="font-size:34px">Profile</h1>
    ${p.preview ? `<span class="grow"></span><span style="color:var(--accent);font-weight:700">Sample data. Real progress starts.</span>` : ""}
  </div>

  <section class="panel rk-hero pf-hero" aria-label="Player">
    <div class="rk-emblem">${emblem(p.rank.tier, p.rank.div, 150)}</div>
    <div class="rk-hero-main">
      <div class="h rk-name">${esc(p.player.name)}</div>
      <div style="color:var(--accent);font-family:var(--head);font-weight:600;font-size:18px;margin-top:6px">“${esc(p.player.title)}”</div>
      <div class="rk-mini">
        <span class="rk-chip" title="Current rank: ${esc(p.rank.label)}"><i class="rk-emb">${emblem(p.rank.tier, p.rank.div, 40)}</i><b>${esc(p.rank.label)}</b></span>
        <span class="rk-chip" title="Highest rank ever: ${esc(p.peakAllTime.label)}">${chipIcon("crown", "#ffd23f")}<b>${esc(p.peakAllTime.label)}</b></span>
      </div>
    </div>
    <div class="rk-badges">
      <div class="rk-fire" title="Best win streak ${p.stats.bestStreak}">${fire(p.stats.bestStreak)}<small>best streak</small></div>
      <div class="rk-chips">
        <span class="rk-chip" title="Days won">${chipIcon("trophy", GAIN)}<b>${p.stats.wins}</b></span>
        <span class="rk-chip" title="Days lost">${chipIcon("skull", LOSS)}<b>${p.stats.losses}</b></span>
        <span class="rk-chip" title="Weekly bosses beaten">${chipIcon("boss", "#b69cff")}<b>${p.stats.bosses}</b></span>
        <span class="rk-chip" title="Achievements earned">${chipIcon("medal", "#ffd23f")}<b>${p.stats.achievements}<span class="muted" style="font-size:14px"> / ${p.stats.achievementsTotal}</span></b></span>
        <span class="rk-chip" title="Seasons played">${chipIcon("season", "#9fb2ff")}<b>${p.stats.seasons}</b></span>
        <span class="rk-chip" title="Days played · playing since ${date(p.player.since)}">${chipIcon("clock", "#9fb2ff")}<b>${p.player.daysPlayed}</b></span>
      </div>
    </div>
  </section>

  <section aria-label="Discipline cards">
    <div class="pf-powers">${p.power.map((d) => powerCard(d, p.season)).join("")}</div>
    ${p.coming.length ? `<p class="small muted" style="margin:10px 2px 0">Coming next: ${p.coming.map((c) => esc(c.name)).join(" · ")}</p>` : ""}
  </section>

  <div class="cols">
    <section class="main">
      <div class="panel" aria-label="Showcase">
        <h2 style="font-size:22px">Showcase</h2>
        <div class="pf-showcase">${p.showcase.length ? "" : `<span class="muted">Nothing earned yet. Your first one is probably “First Win”: win a day on Ranked.</span>`}${p.showcase.map((a) => `<div>${medal(a.rarity, a.discipline, 96, { num: a.badge })}<strong>${esc(a.title)}</strong><span class="small" style="color:${RC[a.rarity]};font-weight:800">${RARITY[a.rarity].name}</span><span class="small muted">${esc(a.disciplineName)} · ${date(a.earnedOn)}</span></div>`).join("")}</div>
        <span class="small muted">Your three rarest achievements so far.</span>
      </div>

      <div class="panel" aria-label="Achievements">
        <div class="row"><h2 class="grow" style="font-size:22px">Achievements</h2>
          <div class="seg" role="group" aria-label="Discipline">${filters.map((f) => `<button type="button" data-pf="${esc(f.id)}" aria-pressed="${profileState.filter === f.id}">${esc(f.name)}</button>`).join("")}</div></div>
        <p class="small" style="margin:0;display:flex;flex-wrap:wrap;gap:16px">${p.byRarity.map((r) => `<span><strong style="color:${RC[r.rarity]}">${RARITY[r.rarity].name}</strong> <span class="muted">${r.earned}/${r.total}</span></span>`).join("")}</p>
        <div class="pf-ach">${shown.map((a) => `<div class="pf-a${a.earned ? " earned" : ""}">
          ${medal(a.rarity, a.discipline, 70, { earned: a.earned, num: a.badge })}
          <div class="grow" style="min-width:0">
            <div class="row" style="gap:8px;flex-wrap:nowrap"><strong class="pf-title">${esc(a.title)}</strong><span class="small" style="color:${RC[a.rarity]};font-weight:800;white-space:nowrap">${RARITY[a.rarity].name}</span></div>
            <div class="small muted clamp2">${esc(a.desc)}</div>
            ${a.earned ? `<div class="small" style="color:#2fe3c0;font-weight:800;margin-top:4px">Earned ${date(a.earnedOn)}${profileState.filter === "all" ? ` · ${esc(a.disciplineName)}` : ""}</div>`
              : `<div class="row" style="gap:8px;margin-top:6px;flex-wrap:nowrap"><div class="bar grow" style="height:8px"><span style="width:${Math.round((a.progress / a.target) * 100)}%;background:${RC[a.rarity]}"></span></div><span class="small muted" style="white-space:nowrap">${esc(a.progressText)}</span></div>`}
          </div></div>`).join("")}</div>
      </div>
    </section>

    <section class="side">
      <div class="panel pf-power-side" aria-label="Discipline power"><h2 style="font-size:22px" title="Hover a corner for its Power, level and points to the next level">Discipline Power</h2>
        <div class="pf-radar-only">${radar(navOrder(p.power))}</div></div>
      <div class="panel" aria-label="Seasons"><h2 style="font-size:22px">Seasons</h2>
        ${p.seasons.map((s) => `<div class="pf-mini">${emblem(s.tier, s.div, 44)}<div><strong>Season ${s.n}</strong> <span class="small muted">· ${esc(s.month)}${s.live ? " · in progress" : ""}</span><br><span class="small">Peak ${esc(s.peak)}</span></div></div>`).join("")}
      </div>
    </section>
  </div>`;
}

// One tile per day this season: green = good day, coral = bad day, dim = rest. Hover: what it did to Power.
// Profile is all time: a 12-month heatmap, weeks as columns (Mon on top), months labelled. No season strip.
function yearHeat(d) {
  const days = d.heat || []; if (!days.length) return "";
  const lead = (new Date(days[0].date + "T12:00:00").getDay() + 6) % 7, cells = [...Array(lead).fill(null), ...days];
  const weeks = []; for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const col = (x) => !x ? "transparent" : x.r === "good" ? "#2fe3c0" : x.r === "bad" ? "#ff7a59" : x.r === "rest" ? "rgba(255,255,255,.3)" : "rgba(255,255,255,.07)";
  let lastM = "";
  const months = weeks.map((w) => { const f = w.find(Boolean); const m = f ? new Date(f.date + "T12:00:00").toLocaleDateString("en-GB", { month: "short" }) : ""; const show = m !== lastM && f && Number(f.date.slice(8)) <= 7; if (show) lastM = m; return `<span>${show ? m : ""}</span>`; }).join("");
  const good = days.filter((x) => x.r === "good").length, bad = days.filter((x) => x.r === "bad").length;
  return `<div class="pf-heat-wrap"><div class="pf-heat-m" style="grid-template-columns:repeat(${weeks.length},1fr)">${months}</div>
    <div class="pf-heat" style="grid-template-columns:repeat(${weeks.length},1fr)" aria-label="Last 12 months: ${good} good days, ${bad} bad days">${weeks.map((w) => `<span class="pf-wk">${w.map((x) => `<i style="background:${col(x)}" title="${x ? `${new Date(x.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}: ${x.r ? `${x.r} day${x.net ? ` · ${x.net > 0 ? "+" : "−"}${Math.abs(x.net)} RP` : ""}` : "not played"}` : ""}"></i>`).join("")}</span>`).join("")}</div>
    <div class="row small muted" style="justify-content:space-between;margin-top:4px"><span>last 12 months</span><span><span style="color:#2fe3c0;font-weight:800">■</span> good ${good} · <span style="color:#ff7a59;font-weight:800">■</span> bad ${bad} · best run ${d.bestStreak || 0}</span></div></div>`;
}
// One slot per season day: played days green/coral, today outlined, future faint, so day 1 never looks like a full bar.
function dayTiles(series, season) {
  const len = season?.length || series.length; if (!len) return "";
  const dateOf = (n) => { if (!season?.start) return `Day ${n}`; const d = new Date(season.start + "T12:00:00"); d.setDate(d.getDate() + n - 1); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); };
  const by = new Map(series.map((pt) => [pt.day, pt]));
  const tiles = Array.from({ length: len }, (_, k) => {
    const n = k + 1, pt = by.get(n), prevPt = series.filter((x) => x.day < n).pop(), prev = prevPt ? prevPt.power : 0;
    if (!pt) { const today = season && n === season.day;
      return `<span class="${today ? "today" : "future"}" title="${dateOf(n)}: ${today ? `today (scored at ${dayEndText()})` : "not played yet"}"></span>`; }
    const d = pt.power - prev, col = pt.result === "good" ? "#2fe3c0" : pt.result === "bad" ? "#ff7a59" : "rgba(255,255,255,.18)";
    const word = pt.result === "good" ? "good day" : pt.result === "bad" ? "bad day" : "rest day";
    return `<span title="${dateOf(n)}: ${word} · Power ${prev} → ${pt.power} (${d >= 0 ? "+" : "−"}${Math.abs(d)})" style="background:${col}"></span>`;
  }).join("");
  const good = series.filter((x) => x.result === "good").length, bad = series.filter((x) => x.result === "bad").length;
  const short = (n) => dateOf(n).replace(/^\w+ /, "");
  return `<div><div class="pf-days" aria-label="${good} good days, ${bad} bad days so far this season">${tiles}</div>
    <div class="row small muted" style="justify-content:space-between;margin-top:4px"><span>${short(1)}</span><span><span style="color:#2fe3c0;font-weight:800">■</span> good ${good} · <span style="color:#ff7a59;font-weight:800">■</span> bad ${bad}</span><span>${short(len)}</span></div></div>`;
}
// Same order as the sidebar: solo Disciplines, then grouped ones together (Body · Mind · Home form one side).
const GROUP_ORDER = { body: 0, mind: 1, home: 2 };
const navOrder = (list) => [...list.filter((d) => !d.ui.group), ...list.filter((d) => d.ui.group).sort((a, b) => (GROUP_ORDER[a.id] ?? 9) - (GROUP_ORDER[b.id] ?? 9))];
// Radar ("hexagon") of Discipline Power: one corner per Discipline (from the registry, so it reshapes as Disciplines change).
// Rings are the Power levels. Single series → no legend; hover a corner for details; the list beside it is the exact data.
function radar(list) {
  const n = list.length; if (n < 3) return "";
  const C = 180, R = 112, pt = (i, v) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [C + Math.cos(a) * R * v, C + Math.sin(a) * R * v]; };
  const poly = (v) => list.map((_, i) => pt(i, v).map((x) => x.toFixed(1)).join(",")).join(" ");
  const rings = [[20, "Apprentice"], [40, "Adept"], [60, "Expert"], [80, "Master"], [95, "Grandmaster"]];
  const data = list.map((d, i) => pt(i, Math.max(0.02, d.power / 100)));
  const tip = (d) => `${esc(d.name)}: Power ${d.power} / 100 · ${esc(d.level)}${d.next ? ` · ${d.next.at - d.power} to ${esc(d.next.level)}` : ""}`;
  return `<svg viewBox="0 0 360 360" class="pf-radar" role="img" aria-label="Discipline Power: ${list.map((d) => `${esc(d.name)} ${d.power}`).join(", ")}">
    <polygon points="${poly(1)}" fill="rgba(6,14,48,.35)" stroke="rgba(255,255,255,.22)" stroke-width="1.5"/>
    ${rings.map(([v, name]) => `<polygon points="${poly(v / 100)}" fill="none" stroke="rgba(255,255,255,${v === 95 ? ".28" : ".13"})" stroke-width="1" ${v === 95 ? 'stroke-dasharray="3 3"' : ""}><title>${name}: ${v}</title></polygon>`).join("")}
    ${list.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${C}" y1="${C}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,.13)" stroke-width="1"/>`; }).join("")}
    <polygon points="${data.map((p) => p.map((x) => x.toFixed(1)).join(",")).join(" ")}" fill="rgba(255,210,63,.28)" stroke="#ffd23f" stroke-width="2" stroke-linejoin="round"/>
    ${list.map((d, i) => { const [x, y] = data[i]; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${d.ui.color}" stroke="#10162e" stroke-width="2.5"><title>${tip(d)}</title></circle>`; }).join("")}
    ${list.map((d, i) => { const [x, y] = pt(i, 1.3); return `<g class="pf-corner" transform="translate(${(x - 17).toFixed(1)} ${(y - 17).toFixed(1)})"><title>${tip(d)}</title>
      <rect width="34" height="34" rx="10" fill="${d.ui.color}" stroke="#10162e" stroke-width="3"/><svg x="6" y="6" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#10162e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${d.ui.icon}</svg>
      <text x="17" y="52" text-anchor="middle" style="font-family:var(--head)" font-weight="700" font-size="17" fill="#fff" stroke="#10162e" stroke-width="4" paint-order="stroke">${d.power}</text></g>`; }).join("")}
  </svg>`;
}

function powerCard(d, season) {
  const c = d.ui.color;
  const trend = d.change7 > 0 ? `<span style="color:${GAIN};font-weight:800">▲ ${d.change7} this week</span>` : d.change7 < 0 ? `<span style="color:${LOSS};font-weight:800">▼ ${Math.abs(d.change7)} this week</span>` : `<span class="muted">no change this week</span>`;
  // All-time run (across seasons), from the heatmap: the latest played days.
  let good = 0, bad = 0; for (const x of [...(d.heat || [])].reverse()) { if (!x.r || x.r === "rest") { if (good || bad) continue; else continue; } if (x.r === "good" && !bad) good++; else if (x.r === "bad" && !good) bad++; else break; }
  const run = good ? `${good} good day${good > 1 ? "s" : ""} in a row` : bad ? `<span style="color:${LOSS};font-weight:800">${bad} bad day${bad > 1 ? "s" : ""} in a row</span>` : "";
  return `<article class="panel pf-pcard">
    <div class="row" style="flex-wrap:nowrap;gap:12px;align-items:center">
      <i class="rk-disc-icon" style="background:${c}"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#10162e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.ui.icon}</svg></i>
      <div class="grow" style="min-width:0"><div class="h" style="font-size:22px">${esc(d.name)}</div><strong style="color:${c}">${esc(d.level)}</strong>${d.next ? `<span class="small muted"> · ${d.next.at - d.power} to ${esc(d.next.level)}</span>` : ""}</div>
      <div class="pb-card" title="${esc(d.level)} · Power ${d.power} / 100${d.next ? ` · ${d.next.at - d.power} to ${esc(d.next.level)}` : ""}">${powerBadge(d.badge?.n || 1, { name: d.level, colors: d.badge?.colors, label: d.power }, 84)}</div>
    </div>
    <div class="row small" style="justify-content:space-between;flex-wrap:nowrap"><span>${run}</span>${trend}</div>
    ${yearHeat(d)}
    <div class="rk-mini" style="margin-top:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px">
      ${(() => { const played = (d.heat || []).filter((x) => x.r).length, good = (d.heat || []).filter((x) => x.r === "good").length;
        return `<span class="rk-chip" title="Good days, last 12 months: ${good} of ${played} · ${esc(d.goodDay)}">${chipIcon("trophy", c)}<b>${played ? `${Math.round((good / played) * 100)}%` : "–"}</b></span>`; })()}
      <span class="rk-chip" title="Net rank points this season">${chipIcon("netrp", d.net >= 0 ? GAIN : LOSS)}<b style="color:${d.net >= 0 ? GAIN : LOSS}">${sign(d.net)}</b></span>
      ${d.extra.map((x) => `<span class="rk-chip" title="${esc(x.label)}">${chipIcon(x.icon, x.tone === "loss" ? LOSS : c)}<b style="${x.tone === "loss" ? `color:${LOSS}` : ""}">${x.tone === "loss" ? sign(x.value) : esc(x.value)}</b></span>`).join("")}
    </div>
    <span class="small muted">Good day: ${esc(d.goodDay)}</span>
  </article>`;
}

export function bindProfile(rerender) {
  document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-pf]"); if (b) { profileState.filter = b.dataset.pf; rerender(); } });
}
