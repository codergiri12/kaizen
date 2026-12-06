// The Guide page ("any dumb person … can read what each item will do, how ranking works … not just a bunch
// of text … icons … a tips section"). Everything comes from /api/handbook: words from src/handbook/topics.json (numbers filled
// from the live config) and the rank table, Disciplines, items, odds, currencies, XP sources, events and tags from config.
// Nothing here names an item, a rank or a number.
import { S } from "/home.js";
import { emblem } from "/emblems.js";
import { itemPic } from "/economy.js";
import { dropIcon } from "/drop.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let TAB = "start";   // kept across the 5-second refresh

export async function handbookPage(api) {
  const [h, ops] = await Promise.all([api("/api/handbook"), api("/api/ops").catch(() => null)]);   // ops: the System dashboard's status dot
  const I = (name, s = 30) => S(h.icons[name] || h.icons.info || "", s);
  const sec = h.sections.find((s) => s.id === TAB) || h.sections[0]; TAB = sec.id;
  const card = (t) => t.missing ? "" : `<div class="hb-card"><i class="hb-ic">${I(t.icon, 34)}</i><div><b>${esc(t.title)}</b>${t.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div></div>`;
  const D = h.data, auto = {
    flow: () => `<div class="hb-flow">${(h.flow || []).map((f, i) => `${i ? `<span class="hb-arrow">→</span>` : ""}<span class="hb-step"><i class="hb-ic">${I(f.icon, 34)}</i><b>${esc(f.label)}</b></span>`).join("")}</div>`,
    disciplines: () => `<div class="hb-block"><h3>Who's worth what (out of 100 marks)</h3><div class="hb-share">${D.disciplines.map((d) => `<span style="flex:${d.share};background:${esc(d.color)}" title="${esc(d.name)}: ${d.share} marks${d.mustDo ? " · must-do" : ""}">${d.share >= 8 ? `${esc(d.name)} ${d.share}` : d.share}</span>`).join("")}</div>
      <div class="hb-chips">${D.disciplines.map((d) => `<span class="hb-chip"><i style="background:${esc(d.color)}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#1c2a6e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d.icon}</svg></i>${esc(d.name)} · ${d.share}${d.mustDo ? ` · <b class="hb-must">must-do</b>` : ""}${d.boss ? ` · boss: ${d.boss.need} good days` : ""}</span>`).join("")}</div></div>`,
    tiers: () => `<div class="hb-block"><h3>The ranks</h3><div class="hb-tiers">${D.tiers.map((t) => `<div class="hb-tier"><span class="hb-em">${emblem(t.name, t.step ? "I" : "", 64)}</span><b style="color:${esc(t.color)}">${esc(t.name)}</b>
      <span class="hb-line">Win line <b>${t.line}</b></span><span class="hb-pay"><em class="g">+${t.winDay}</em> perfect day</span><span class="hb-pay"><em class="l">−${t.lossDay}</em> all missed</span>${t.step ? `<small>${t.step} RP per step · 3 steps</small>` : `<small>top rank</small>`}</div>`).join("")}</div></div>`,
    items: () => `<div class="hb-items">${D.items.map((it) => `<div class="hb-item">${itemPic(it, 52)}<div><b>${esc(it.name)}</b><p>${esc(it.plain || "")}</p>${it.catch?.length ? `<div class="hb-catch">${it.catch.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}${it.rules.length ? `<div class="hb-rules">${it.rules.map((r) => `<span>${esc(r)}</span>`).join("")}</div>` : ""}</div></div>`).join("")}</div>`,
    odds: () => `<div class="hb-block"><h3>Drop rarity odds</h3><div class="hb-share">${D.rarities.map((r) => `<span style="flex:${Math.max(r.odds, 3)};background:${esc(r.color)}" title="${esc(r.name)} ${r.odds}%">${r.odds >= 9 ? `${esc(r.name)} ${r.odds}%` : `${r.odds}%`}</span>`).join("")}</div><div class="hb-drops">${D.rarities.map((r) => `<span>${dropIcon(r, 44, { idle: false })}<small>${esc(r.name)} · ${r.odds}%</small></span>`).join("")}</div></div>`,
    currencies: () => `<div class="hb-block"><h3>Money</h3><div class="hb-chips">${D.currencies.map((x) => `<span class="hb-chip big">${S(x.svg || "", 22)}<b>${esc(x.name)}</b> ${esc(x.about)}</span>`).join("")}</div></div>`,
    xpsources: () => `<div class="hb-block"><h3>XP sources</h3><div class="hb-chips">${D.xpSources.map((x) => `<span class="hb-chip">${esc(x.id.replace(/\./g, " "))}: <b>${Array.isArray(x.amount) ? `${Math.min(...x.amount)}–${Math.max(...x.amount)} XP` : x.amount != null ? `${x.amount} XP` : "varies"}</b></span>`).join("")}</div></div>`,
    events: () => `<div class="hb-block"><h3>Events you may see</h3><div class="hb-chips">${D.events.map((e) => `<span class="hb-chip" title="${esc(e.what)}"><b>${esc(e.title)}</b> ${esc(e.what)}</span>`).join("")}</div></div>`,
    mods: () => `<div class="hb-block"><h3>Tags on habit cards</h3><div class="hb-chips">${D.mods.map((m) => `<span class="hb-chip hb-tone-${esc(m.tone || "")}"><b>${esc(m.word || m.id)}</b> ${esc(m.what || "")}</span>`).join("")}</div></div>`,
  };
  const results = sec.table === "results" ? `<div class="hb-block"><h3>Every kind of day</h3><div class="hb-results">${h.results.map((r) => `<div class="hb-res"><i>${I(r.icon, 26)}</i><b>${esc(r.when)}</b><span>${esc(r.rp)}</span></div>`).join("")}</div></div>` : "";
  return `<div class="hb">
    <nav class="hb-tabs" aria-label="Guide sections">${h.sections.map((s) => `<button type="button" class="hb-tab${s.id === sec.id ? " on" : ""}" data-hbtab="${esc(s.id)}">${I(s.icon, 22)}<span>${esc(s.title)}</span></button>`).join("")}<a class="hb-tab hb-sys" href="#/system" title="System dashboard: backups, background jobs, releases, database${ops ? ` — ${ops.status === "ok" ? "all OK" : ops.status === "warn" ? "something to watch" : "PROBLEM"}` : ""}"><i class="hb-sysdot ${ops?.status || "na"}"></i><span>System</span></a></nav>
    <p class="hb-intro">${esc(sec.intro)}</p>
    ${sec.auto.map((a) => auto[a]?.() || "").join("")}
    ${results}
    ${sec.cards.length ? `<div class="hb-cards">${sec.cards.map(card).join("")}</div>` : ""}
    ${sec.auto2.map((a) => auto[a]?.() || "").join("")}
    ${sec.small.length ? `<div class="hb-block"><h3>What items can do (the effects)</h3><div class="hb-chips">${sec.small.map((t) => `<span class="hb-chip">${I(t.icon, 18)}<b>${esc(t.title)}</b> ${esc(t.lines.join(" "))}</span>`).join("")}</div></div>` : ""}
    ${sec.tips.length ? `<div class="hb-tips">${sec.tips.map((t, i) => `<div class="hb-tip"><span class="hb-n">${i + 1}</span><i class="hb-ic">${I(t.icon, 28)}</i><div><b>${esc(t.title)}</b>${t.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div></div>`).join("")}</div>` : ""}
  </div>`;
}

export function bindHandbook(rerender) {
  document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-hbtab]"); if (!b) return; TAB = b.dataset.hbtab; rerender(); document.querySelector(".ibody")?.scrollTo(0, 0); });
}
