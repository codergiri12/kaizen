// System dashboard page (#/system) — "a single place where I can see everything … Grafana-type", then
// "more like graphs with detailed info rather than boxes; a quick overview at the top, and graphs of previous runs".
// Data: /api/ops (latest checks) + /api/ops/graphs (history). Re-renders every 5 s with the app; state lives here.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const COL = { ok: "#2fe3c0", warn: "#ffd23f", fail: "#ff5a6e", na: "#5d6a99" }, WORD = { ok: "OK", warn: "WATCH", fail: "PROBLEM", na: "—" };
const LANE = { ui: "#2fe3c0", fix: "#5ab0ff", balance: "#ffd23f", hotfix: "#ff8a65", rollback: "#ff5a6e" };
const S = { sel: null, days: 7, log: "service", filter: "", confirm: null, msg: "", hist: {}, logs: {}, g: null, gAt: 0 };
const ago = (ms) => { const m = Math.round((Date.now() - ms) / 6e4); return !ms ? "—" : m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const dShort = (t) => new Date(t).toLocaleDateString([], { day: "numeric", month: "short" }), tShort = (t) => new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// ---------- tiny chart kit (thin 2 px lines, ≥ 8 px markers, quiet grid, every mark has a hover tooltip) ----------
const W = 560;
function frame(h, from, to, yTicks, yFmt, body, xTicks = 5, L = 52, W = 560) {
  const R = 10, T = 8, B = 20, x = (t) => L + ((t - from) / Math.max(1, to - from)) * (W - L - R);
  const grid = yTicks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${v.y}" y2="${v.y}" stroke="rgba(201,214,255,.12)"/><text x="${L - 6}" y="${v.y + 4}" text-anchor="end" font-size="10" fill="#9fb0e6">${esc(yFmt(v.v))}</text>`).join("");
  const xs = Array.from({ length: xTicks }, (_, i) => from + ((to - from) * i) / (xTicks - 1)).map((t) => `<text x="${x(t)}" y="${h - 5}" text-anchor="middle" font-size="10" fill="#9fb0e6">${esc((to - from) > 2 * 864e5 ? dShort(t) : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${h}" width="100%" height="${h}" class="sys-svg">${grid}${xs}${body(x, L, R, T, B)}</svg>`;
}
/** Line chart: one series (one unit per chart: never two y-axes). pts = [[t, v], …]. */
function line(pts, { from, to, unit = "", h = 150, color = "#c9d6ff", fmt = (v) => String(Math.round(v * 10) / 10), w = 560 } = {}) {
  if (!pts?.length) return empty("no data in this range yet");
  from = fit(from, to, pts.map((p) => p[0]));
  const vs = pts.map((p) => p[1]), lo = Math.min(0, ...vs), hi = Math.max(...vs, lo + 1), T = 8, B = 20, y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => ({ v, y: y(v) }));
  return frame(h, from, to, ticks, (v) => `${fmt(v)}${unit ? ` ${unit}` : ""}`.trim(), (x) =>
    `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" points="${pts.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ")}"/>` +
    pts.map((p) => `<circle cx="${x(p[0]).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="${pts.length > 60 ? 2 : 4}" fill="${color}" stroke="#0b1130" stroke-width="2"><title>${esc(tShort(p[0]))}: ${esc(fmt(p[1]))} ${esc(unit)}</title></circle>`).join(""), 5, 52, w);
}
/** Dot timeline: rows × time; each dot = one run, coloured by how it went (with its own tooltip). */
function dots(rows, { from, to, h }) {
  from = fit(from, to, rows.flatMap((r) => r.items.map((d) => d.t)));
  const rowH = 30, H = h || rows.length * rowH + 26;
  return frame(H, from, to, [], () => "", (x, L) => rows.map((r, i) => { const cy = 14 + i * rowH;
    return `<text x="${L - 6}" y="${cy + 4}" text-anchor="end" font-size="11" font-weight="700" fill="#dfe7ff">${esc(r.name)}</text><line x1="${L}" x2="${W - 10}" y1="${cy}" y2="${cy}" stroke="rgba(201,214,255,.1)"/>` +
      (r.items.length ? r.items.filter((d) => d.t >= from && d.t <= to).map((d) => `<circle cx="${x(d.t).toFixed(1)}" cy="${cy}" r="6" fill="${d.hollow ? "none" : COL[d.state] || d.color}" stroke="${COL[d.state] || d.color}" stroke-width="2"><title>${esc(d.tip)}</title></circle>`).join("") : `<text x="${(W + L) / 2}" y="${cy + 4}" text-anchor="middle" font-size="11" fill="#9fb0e6">${esc(r.none || "no runs yet")}</text>`); }).join(""), 5, 112);
}
/** State timeline (Grafana-style): each check is a row, time in buckets, colour = worst status in the bucket. */
function states(st, titles, { from, to, w = 560 }) {
  const ids = Object.keys(st); if (!ids.length) return empty("history starts filling now (one sample every 5 min)");
  from = fit(from, to, ids.flatMap((id) => st[id].map((p) => p[0])));
  const N = 48, bucket = (to - from) / N, order = { fail: 3, warn: 2, ok: 1, na: 0 }, rowH = 13, H = ids.length * rowH + 26;
  return frame(H, from, to, [], () => "", (x, L) => ids.map((id, i) => { const y = 6 + i * rowH, cells = Array(N).fill(null);
    for (const [t, s] of st[id]) { const b = Math.min(N - 1, Math.floor((t - from) / bucket)); if (b >= 0 && (!cells[b] || order[s] > order[cells[b]])) cells[b] = s; }
    return `<text x="${L - 6}" y="${y + 9}" text-anchor="end" font-size="9.5" fill="#c9d6ff">${esc((titles[id] || id).slice(0, 22))}</text>` +
      cells.map((s, b) => (s ? `<rect x="${(x(from + b * bucket) + 0.5).toFixed(1)}" y="${y}" width="${Math.max(1, x(from + (b + 1) * bucket) - x(from + b * bucket) - 1).toFixed(1)}" height="${rowH - 3}" rx="2" fill="${COL[s]}"><title>${esc(titles[id] || id)} · ${esc(tShort(from + b * bucket))}: ${WORD[s]}</title></rect>` : "")).join(""); }).join(""), 5, 150, w);
}
/** Bars: one per item (e.g. each simulation run), height = value. */
function bars(items, { from, to, unit, h = 150 }) {
  const its = items.filter((d) => d.t >= from && d.t <= to); if (!its.length) return empty("no runs in this range");
  from = fit(from, to, its.map((d) => d.t));
  const hi = Math.max(...its.map((d) => d.v), 1), T = 8, B = 20, y = (v) => T + (1 - v / hi) * (h - T - B);
  return frame(h, from, to, [0, hi / 2, hi].map((v) => ({ v, y: y(v) })), (v) => `${Math.round(v)}${unit ? ` ${unit}` : ""}`, (x) =>
    its.map((d) => `<rect x="${(x(d.t) - 5).toFixed(1)}" y="${y(d.v).toFixed(1)}" width="10" height="${(h - B - y(d.v)).toFixed(1)}" rx="3" fill="${d.color}"><title>${esc(d.tip)}</title></rect>`).join(""));
}
/** Zoom a chart to where its data is while the history is shorter than the chosen range (it widens as history grows). */
const fit = (from, to, times) => { const ts = times.filter((t) => t >= from && t <= to); if (!ts.length) return from; const mn = Math.min(...ts); return Math.max(from, mn - Math.max((to - mn) * 0.08, 30 * 6e4)); };
const empty = (msg) => `<div class="sys-empty">${esc(msg)}</div>`;
const card = (title, sub, body, legend = "") => `<div class="sys-c"><div class="sys-ch"><b>${esc(title)}</b><span>${esc(sub)}</span></div>${body}${legend ? `<div class="sys-lg">${legend}</div>` : ""}</div>`;
const key = (color, label, hollow) => `<span><i style="${hollow ? `border:2px solid ${color}` : `background:${color}`}"></i>${esc(label)}</span>`;

export async function systemPage(api) {
  const d = await api("/api/ops"), c = (id) => d.checks.find((x) => x.id === id) || {};
  if (!S.g || Date.now() - S.gAt > 60e3 || S.g.days !== Math.max(S.days, 30)) { S.g = await api(`/api/ops/graphs?days=${Math.max(S.days, 30)}`).catch(() => null); S.gAt = Date.now(); }
  const span = S.days === 1 ? "24 h" : `${S.days} days`;
  const g = S.g, to = g?.at || Date.now(), from = to - S.days * 864e5, sel = d.checks.find((x) => x.id === S.sel);   // the app's clock (the sandbox can be in another month)
  const counts = ["fail", "warn", "ok", "na"].map((s) => [s, d.checks.filter((x) => x.status === s).length]).filter(([, n]) => n);
  const kpi = (label, value, id) => `<button class="sys-k ${c(id).status || "na"}" data-opsel="${id}"><small>${esc(label)}</small><b>${esc(value)}</b><i style="background:${COL[c(id).status] || COL.na}"></i></button>`;
  const next = new Date(); next.setHours(3, 30, 0, 0); if (next < new Date()) next.setDate(next.getDate() + 1);
  // ---- graphs (from the history) ----
  let G = "";
  if (g) {
    const sc = g.scoring.map((r) => ({ t: r.at, state: r.state, tip: `${r.day} scored ${tShort(r.at)} (${r.lateMin <= 0 ? "on time" : `${r.lateMin} min after the day end`}) · ${r.result}` }));
    const bk = g.backups.map((b) => ({ t: b.at, state: "ok", tip: `daily backup ${b.day} · ${tShort(b.at)} · ${b.kb} KB` }));
    const of = g.offsite.map((o) => ({ t: o.at, state: o.ok === false ? "fail" : "ok", hollow: !/nightly/.test(o.why), tip: `${tShort(o.at)} · ${o.why} · ${o.ok === false ? "FAILED" : "ok"}` }));
    const mo = g.monthly.map((m) => ({ t: m.at, state: m.drill && m.watch ? "ok" : "fail", tip: `${m.month}: drill ${m.drill ? "passed" : "FAILED"} · watcher ${m.watch ? "ok" : "failed"}` }));
    const rel = g.releases.map((r) => ({ t: r.at, color: LANE[r.lane] || "#c9d6ff", tip: `${r.version} (${r.lane}) · ${tShort(r.at)} · ${r.what}` }));
    const ser = (id) => (g.series[id] || []).filter((p) => p[0] >= from);
    G = `<div class="sys-graphs">
      ${card("Background jobs", `every run, last ${span} · hover a dot`, dots([{ name: "Day scored", items: sc }, { name: "Daily backup", items: bk }, { name: "iCloud copy", items: of, none: "no nightly run yet (first tonight ~03:30)" }, { name: "Monthly drill", items: mo, none: "first run tonight ~03:30" }, { name: "Releases", items: rel.map((r) => ({ ...r, state: null })) }], { from, to }),
        key(COL.ok, "on time / passed") + key(COL.warn, "late") + key(COL.fail, "missed / failed") + key(COL.ok, "release / manual copy", true) + Object.entries(LANE).map(([l, col]) => key(col, `${l} release`)).join(""))}
      ${card("Check history", `every check's status over the last ${span}`, states(Object.fromEntries(Object.entries(g.states).map(([k, v]) => [k, v.filter((p) => p[0] >= from)]).filter(([, v]) => v.length)), g.titles, { from, to }), key(COL.ok, "OK") + key(COL.warn, "watch") + key(COL.fail, "problem") + key(COL.na, "not applicable"))}
      ${card("Database size", "the daily backup copies (each = the database that night)", line(g.backups.filter((b) => b.at >= from).map((b) => [b.at, b.kb]), { from, to, unit: "KB", color: "#7fb2ff" }))}
      ${card("Simulations", "every what-if / gate run · bar = runs played", bars(g.sims.map((s) => ({ t: s.at, v: s.runs || 0, color: s.kind === "gate" ? (s.passed ? COL.ok : COL.fail) : "#b69cff", tip: `${s.kind} ${s.name} · ${s.runs ?? "?"} runs${s.min != null ? ` · ${s.min} min` : ""}${s.kind === "gate" ? ` · ${s.passed ? "PASSED" : "failed"}` : ""}` })), { from, to, unit: "runs" }), key("#b69cff", "what-if") + key(COL.ok, "gate passed") + key(COL.fail, "gate failed"))}
      ${card("Mac load", "1-minute load average (8 cores)", line(ser("svc.mac"), { from, to, color: "#ffb347" }))}
      ${card("Kaizen app memory", "MB used by the live app", line(ser("svc.app"), { from, to, unit: "MB", color: "#5fd3e6" }))}
      ${card("Focus filter speed", "time to answer a DNS question", line(ser("svc.dns"), { from, to, unit: "ms", color: "#8dea7a" }))}
      ${card("Backups on this Mac", "total size of the local copies", line(ser("backups.local"), { from, to, unit: "KB", color: "#a99cff" }))}
    </div>`;
  }
  const row = (x) => `<button class="sys-row-c ${x.status}${S.sel === x.id ? " on" : ""}" data-opsel="${esc(x.id)}"><i style="background:${COL[x.status]}"></i><span class="sys-rg">${esc(x.group)}</span><b>${esc(x.title)}</b><span class="sys-rs">${esc(x.summary)}</span><span class="sys-ra">${ago(x.at)}</span></button>`;
  return `<section class="sys">
    <div class="sys-top">
      <span class="sys-big ${d.status}"><i style="background:${COL[d.status]}"></i>${d.status === "ok" ? "All systems OK" : d.status === "warn" ? "Something to watch" : d.status === "fail" ? "Problem" : "—"}</span>
      <span class="sys-cnt">${counts.map(([s, n]) => `<b style="color:${COL[s]}">${n}</b> ${WORD[s].toLowerCase()}`).join(" · ")}</span>
      <span class="sys-at">checked ${ago(d.at)} · every ${d.config.intervalMinutes} min${d.sandbox ? " · SANDBOX" : ""}</span><span class="sys-sp"></span>
      ${[1, 7, 30].map((n) => `<button class="btn sys-r${S.days === n ? " on" : ""}" data-opdays="${n}">${n === 1 ? "24 h" : `${n} days`}</button>`).join("")}
      <button class="btn sys-btn" data-ops="check">Check now</button>
    </div>
    <div class="sys-kpis">
      ${kpi("Live release", (c("code.live").summary || "—").replace(/^live /, "").replace(/ \(latest\)/, " ✓"), "code.live")}
      ${kpi("Last daily backup", c("jobs.backup").at ? (c("jobs.backup").summary || "").split(" · ").pop() : "—", "jobs.backup")}
      ${kpi("Last iCloud copy", (c("jobs.offsite").summary || "—").replace("last copy ", ""), "jobs.offsite")}
      ${kpi("Database", (c("db.size").summary || "—").split(" + ")[0], "db.size")}
      ${kpi("Unreleased", String(c("code.unreleased").value ?? 0) + " commits", "code.unreleased")}
      ${kpi("Next nightly", `${next.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ${next.getDate() === new Date().getDate() ? "today" : "tonight"}`, "jobs.monthly")}
    </div>
    ${S.msg ? `<div class="sys-msg">${esc(S.msg)}</div>` : ""}
    ${G}
    ${sel ? detail(sel) : ""}
    <div class="sys-list"><h3>All checks <small>(click one for its details)</small></h3>${[...d.checks].sort((a, b) => ({ fail: 0, warn: 1, ok: 2, na: 3 })[a.status] - ({ fail: 0, warn: 1, ok: 2, na: 3 })[b.status]).map(row).join("")}</div>
    <div class="sys-row">
      ${(d.actions || []).length ? `<div class="sys-act"><h3>Run now</h3>${[["offsite", "iCloud copy", "copies code, data, Claude memory and setup to iCloud Drive now"], ["drill", "Restore drill", "fresh backup → iCloud → rebuild on port 4320 → compare with live (about a minute)"], ["audit", "Backup audit", "scans the Mac for anything Kaizen-related not covered"]].filter(([a]) => (d.actions || []).includes(a))
        .map(([a, label, what]) => `<button class="btn sys-a${S.confirm === a ? " sure" : ""}" data-opact="${a}" title="${esc(what)}">${S.confirm === a ? `Sure? Click again to run ${label}` : label}</button>`).join("")}
        <small>${d.real ? "Each asks once, then runs on its own; its output goes to the logs." : "Real app only."}</small></div>` : ""}
      <div class="sys-logs"><h3>Logs</h3><div class="sys-lc">${["service", "offsite", "monthly", "watch"].map((f) => `<button class="btn sys-r${S.log === f ? " on" : ""}" data-oplog="${f}">${f}</button>`).join("")}
        <input class="sys-f" id="sysFilter" placeholder="filter…" value="${esc(S.filter)}"></div>
        <pre class="sys-pre sys-lp" id="sysLog">${logText()}</pre></div>
    </div>
  </section>`;
}
function detail(sel) {
  const k = `${sel.id}:${S.days}`, rows = S.hist[k];
  const to = S.g?.at || Date.now(), from = to - S.days * 864e5;   // the app's clock
  const valueChart = rows?.some((r) => r.value != null) ? line(rows.filter((r) => r.value != null).map((r) => [r.ts, r.value]), { from, to, unit: sel.unit || "", w: 1100, h: 170 }) : "";
  return `<div class="sys-d" data-opdetail="${esc(sel.id)}">
    <div class="sys-dh"><i style="background:${COL[sel.status]}"></i><b>${esc(sel.title)}</b><span class="sys-dw" style="color:${COL[sel.status]}">${WORD[sel.status]}</span>
      <span class="sys-at">${esc(sel.group)} · checked ${ago(sel.at)} · ${sel.ms} ms</span><span class="sys-sp"></span>
      <button class="btn sys-btn" data-ops="recheck">Re-check</button><button class="btn sys-x" data-opsel="">✕</button></div>
    <p class="sys-sum">${esc(sel.summary)}</p>
    <div id="sysDetailChart">${rows ? `${valueChart}${states({ [sel.id]: rows.map((r) => [r.ts, r.status]) }, { [sel.id]: "status" }, { from, to, w: 1100 })}` : empty("loading history…")}</div>
    ${sel.detail ? `<pre class="sys-pre">${esc(sel.detail)}</pre>` : ""}
  </div>`;
}
function logText() { const t = S.logs[S.log]?.text || "", f = S.filter.toLowerCase(); const lines = (f ? t.split("\n").filter((l) => l.toLowerCase().includes(f)) : t.split("\n")).slice(-200); return esc(lines.join("\n") || (S.logs[S.log] ? "(empty)" : "loading…")); }
/** After the page is drawn: the selected check's history and the log, without blocking the 5-second refresh. */
export async function afterSystem(api) {
  if (S.sel) { const k = `${S.sel}:${S.days}`; if (!S.hist[k] || Date.now() - (S.hist[k]._at || 0) > 60e3) { const rows = await api(`/api/ops/history?id=${encodeURIComponent(S.sel)}&hours=${S.days * 24}`).catch(() => []); rows._at = Date.now(); S.hist[k] = rows; S.rerender?.(); } }   // history arrived: redraw once (cached for a minute, so no loop)
  if (!S.logs[S.log] || Date.now() - S.logs[S.log]._at > 10e3) { const l = await api(`/api/ops/logs?file=${S.log}&lines=400`).catch(() => ({ text: "" })); l._at = Date.now(); S.logs[S.log] = l; }
  const lp = document.getElementById("sysLog"); if (lp) { lp.innerHTML = logText(); lp.scrollTop = lp.scrollHeight; }
}
/** Clicks / typing on the page (bound once). `rerender` redraws the page. */
export function bindSystem(api, rerender) {
  S.rerender = rerender;
  document.addEventListener("click", async (e) => {
    const t = e.target.closest?.("[data-opsel],[data-ops],[data-opdays],[data-oplog],[data-opact]"); if (!t || !t.closest(".sys")) return;
    if (t.dataset.opsel !== undefined) { S.sel = t.dataset.opsel || null; S.confirm = null; if (S.sel) requestAnimationFrame(() => document.querySelector(".sys-d")?.scrollIntoView({ behavior: "smooth", block: "nearest" })); }
    else if (t.dataset.opdays) S.days = Number(t.dataset.opdays);
    else if (t.dataset.oplog) S.log = t.dataset.oplog;
    else if (t.dataset.ops === "check" || t.dataset.ops === "recheck") { S.msg = "Checking…"; rerender(); await api("/api/ops/check", { method: "POST", body: t.dataset.ops === "recheck" ? { id: S.sel } : {} }).catch(() => {}); S.msg = ""; S.hist = {}; S.gAt = 0; }
    else if (t.dataset.opact) { const a = t.dataset.opact;
      if (S.confirm !== a) { S.confirm = a; setTimeout(() => { if (S.confirm === a) { S.confirm = null; rerender(); } }, 6000); }
      else { S.confirm = null; try { const r = await api("/api/ops/action", { method: "POST", body: { action: a } }); S.msg = `Started ${r.started} — watch the "${r.log.replace(".log", "")}" log.`; S.log = r.log.replace(".log", ""); S.logs = {}; } catch (err) { S.msg = `Couldn't start: ${err.message}`; } } }
    rerender();
  });
  document.addEventListener("input", (e) => { if (e.target.id === "sysFilter") { S.filter = e.target.value; const lp = document.getElementById("sysLog"); if (lp) lp.innerHTML = logText(); } });
}
