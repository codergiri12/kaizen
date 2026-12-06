// Analytics on every Discipline page: pick a month, then RP per day · calendar · month overview (worst first).
// Generic: works for any Discipline in the registry, from scored days only.
import { dayEndText } from "/kzday.js";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const GAIN = "#2fe3c0", LOSS = "#ff7a59", YEL = "#ffd23f";
const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
const state = { month: {}, day: {} };
/** Day details a Discipline adds under the calendar ("click any day … see what I logged"). Keyed by the
 * Discipline's id; a function (api, day) → HTML. With one, every past day and today is clickable (not only scored days). */
export const DAY_DETAIL = {};
const DN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const fmt = (day, o) => new Date(day + "T12:00:00").toLocaleDateString("en-GB", o);

function rpChart(a) {
  const W = 620, H = 170, L = 34, R = 6, T = 10, B = 22, n = a.days.length, step = (W - L - R) / n;
  const max = Math.max(20, ...a.days.map((d) => Math.abs(d.net)));
  const z = T + (H - T - B) / 2, y = (v) => z - (v / max) * ((H - T - B) / 2 - 2);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="an-svg" role="img" aria-label="RP per day in ${esc(a.label)}">`;
  s += `<line x1="${L}" x2="${W - R}" y1="${z}" y2="${z}" stroke="rgba(255,255,255,.35)"/>`;
  s += `<text x="${L - 6}" y="${y(max) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${sign(max)}</text><text x="${L - 6}" y="${y(-max) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${sign(-max)}</text>`;
  a.days.forEach((d, i) => {
    const x = L + i * step + step * 0.15, w = step * 0.7;
    if (d.played && d.net) s += `<rect x="${x}" y="${Math.min(z, y(d.net))}" width="${w}" height="${Math.max(2, Math.abs(y(d.net) - z))}" rx="2" fill="${d.net >= 0 ? GAIN : LOSS}"><title>${fmt(d.date, { weekday: "short", day: "numeric", month: "short" })}: ${sign(d.net)} RP</title></rect>`;
    if (d.today) s += `<rect x="${x}" y="${T}" width="${w}" height="${H - T - B}" fill="none" stroke="rgba(255,255,255,.5)" stroke-dasharray="3 3" rx="2"><title>Today (scored at ${dayEndText()})</title></rect>`;
    const dn = Number(d.date.slice(8));
    if (dn === 1 || dn % 5 === 0) s += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">${dn}</text>`;
  });
  return s + "</svg>";
}
function calendar(a, sel, open = false) {
  const lead = (new Date(a.days[0].date + "T12:00:00").getDay() + 6) % 7;
  const cells = [...Array(lead).fill(`<span class="an-c pad"></span>`), ...a.days.map((d) => {
    const cls = d.today ? "today" : d.future || !d.played ? "none" : d.r;
    return `<button type="button" class="an-c ${cls}${sel === d.date ? " sel" : ""}" data-an-day="${d.date}" ${d.played || (open && !d.future) ? "" : "disabled"} title="${fmt(d.date, { weekday: "short", day: "numeric", month: "short" })}: ${d.today ? "today" : !d.played ? "not played" : `${d.r} day · ${sign(d.net)} RP`}">${Number(d.date.slice(8))}</button>`; })];
  return `<div class="an-cal"><div class="an-dn">${DN.map((n) => `<span>${n}</span>`).join("")}</div><div class="an-grid">${cells.join("")}</div></div>`;
}
function dayDetail(a, sel) {
  const d = a.days.find((x) => x.date === sel); if (!d) return `<p class="small muted" style="margin:0">Click a day for what happened.</p>`;
  if (!d.played) return `<div class="an-day"><b>${fmt(d.date, { weekday: "long", day: "numeric", month: "short" })}${d.today ? ` · today (scored at ${dayEndText()})` : " · not scored"}</b></div>`;
  const g = (i) => i.kind === "done" ? (i.outcome === "over" ? "★" : "✓") : i.kind === "min" ? "M" : i.kind === "missed" ? "✗" : i.kind === "bonus" || i.kind === "boss" ? "+" : i.kind === "void" ? "∅" : "!";
  return `<div class="an-day"><b>${fmt(d.date, { weekday: "long", day: "numeric", month: "short" })} · <span style="color:${d.r === "good" ? GAIN : LOSS}">${d.r}</span> · ${sign(d.net)} RP</b>
    <div class="an-chips">${d.items.filter((i) => i.kind !== "rest" && i.kind !== "check").map((i) => `<span class="an-chip ${i.amount >= 0 ? "good" : "bad"}${i.kind === "min" ? " min" : ""}"><i>${g(i)}</i>${esc(i.label.replace(/ · (Over|Min)$/, ""))} <b>${sign(i.amount)}</b></span>`).join("")}</div></div>`;
}
function overview(a) {
  if (!a.overview.length) return "";
  const worst = a.overview.filter((o) => o.lost < 0).slice(0, 2).map((o) => o.label);
  return `<table class="an-ov"><thead><tr><th>Quest / habit</th><th title="Full (done)">✓</th><th title="Min">M</th><th title="Zero (missed)">✗</th><th title="RP gained">+RP</th><th title="RP lost">−RP</th></tr></thead><tbody>
    ${a.overview.map((o) => `<tr class="${worst.includes(o.label) ? "worst" : ""}"><td>${esc(o.label)}${worst.includes(o.label) ? ` <em class="an-flag">${worst[0] === o.label ? "worst" : "2nd worst"}</em>` : ""}</td>
      <td style="color:${GAIN}">${o.full || "·"}</td><td style="color:${YEL}">${o.min || "·"}</td><td style="color:${LOSS}">${o.zero || "·"}</td>
      <td style="color:${GAIN}">${o.gained ? sign(o.gained) : "·"}</td><td style="color:${LOSS}">${o.lost ? sign(o.lost) : "·"}</td></tr>`).join("")}</tbody></table>`;
}
export async function analyticsSection(api, d) {
  const a = await api(`/api/analytics/${encodeURIComponent(d.id)}${state.month[d.id] ? `?month=${state.month[d.id]}` : ""}`);
  const sel = state.day[d.id]?.startsWith(a.month) ? state.day[d.id] : null, t = a.totals, extra = DAY_DETAIL[d.id];
  const more = sel && extra ? await extra(api, sel).catch(() => "") : "";
  return `<section class="panel an" data-mod="${esc(d.id)}" aria-label="${esc(d.name)} analytics">
    <div class="row" style="align-items:center;gap:12px"><h2 class="grow" style="font-size:22px">Analytics</h2>
      <div class="an-mon"><button type="button" class="btn small" data-an-mon="${d.id}:${a.prev || ""}" ${a.prev ? "" : "disabled"} aria-label="Previous month">‹</button>
        <strong>${esc(a.label)}</strong><button type="button" class="btn small" data-an-mon="${d.id}:${a.next || ""}" ${a.next ? "" : "disabled"} aria-label="Next month">›</button></div></div>
    ${t.played || extra ? `<p class="small muted" style="margin:0"><b style="color:${GAIN}">${t.good} good</b> · <b style="color:${LOSS}">${t.bad} bad</b> of ${t.played} played · net <b style="color:${t.net >= 0 ? GAIN : LOSS}">${sign(t.net)} RP</b> (${sign(t.gained)} earned, ${sign(t.lost)} lost)</p>
    <div class="an-top"><div class="an-box"><h3>RP per day</h3>${rpChart(a)}</div><div class="an-box"><h3>Calendar</h3>${calendar(a, sel, !!extra)}${dayDetail(a, sel)}</div></div>
    ${more ? `<div class="an-box an-more">${more}</div>` : ""}
    <div class="an-box"><h3>Month overview <span class="small muted">worst first</span></h3>${overview(a)}</div>`
    : `<p class="muted" style="margin:0">No days played in ${esc(a.label)}.</p>`}
  </section>`;
}
export function bindAnalytics(rerender) {
  document.addEventListener("click", (e) => {
    const m = e.target.closest?.("[data-an-mon]"); if (m) { const [id, mon] = m.dataset.anMon.split(":"); if (mon) { state.month[id] = mon; rerender(); } return; }
    const c = e.target.closest?.("[data-an-day]"); if (c) { const id = c.closest(".an").dataset.mod; state.day[id] = state.day[id] === c.dataset.anDay ? null : c.dataset.anDay; rerender(); }
  });
}
