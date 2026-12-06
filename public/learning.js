// Learning screen: today ring + timer, chat (goals/logs/questions), week & month, goals board, time by topic, recent entries.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const GAIN = "#2fe3c0", LOSS = "#ff7a59";
const ago = (ms) => { if (!ms) return "never"; const d = Math.floor((Date.now() - ms) / 86400000); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
const dayLabel = (day, short) => new Date(day + "T12:00:00").toLocaleDateString("en-GB", short ? { weekday: "short" } : { weekday: "short", day: "numeric", month: "short" });
import { DAY_DETAIL } from "/analytics.js";
let SKILL = false;   // the optional Claude Code /learned skill is installed (the server says)
const SRC = { session: "Claude session", timer: "Timer", typed: "Typed", reading: "Reading (added)" };

function ring(min, target) {
  const pct = Math.min(1, min / target), R = 70, C = 2 * Math.PI * R, hit = min >= target;
  return `<svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="${min} of ${target} minutes">
    <circle cx="90" cy="90" r="${R}" fill="none" stroke="var(--track)" stroke-width="16"/>
    <circle cx="90" cy="90" r="${R}" fill="none" stroke="${hit ? GAIN : "var(--accent)"}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${C * pct} ${C}" transform="rotate(-90 90 90)"/>
    <text x="90" y="88" text-anchor="middle" style="font-family:var(--head)" font-weight="400" font-size="38" fill="var(--text)">${min}</text>
    <text x="90" y="114" text-anchor="middle" font-size="14" fill="var(--muted)">of ${target} min</text></svg>`;
}

function weekChart(week) {
  const W = 700, H = 170, max = Math.max(...week.map((d) => Math.max(d.minutes, d.target))) * 1.1, bw = 56, gap = (W - 40 - bw * 7) / 6;
  const y = (v) => H - 26 - (v / max) * (H - 40);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Learning minutes per day this week">
    ${week.map((d, i) => { const x = 20 + i * (bw + gap), live = d.day === week[week.length - 1].day;
      if (!d.tracked) return `<text x="${x + bw / 2}" y="${H - 34}" text-anchor="middle" font-size="12" fill="var(--muted)">not tracked</text><text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--muted)">${dayLabel(d.day, true)}</text>`;
      return `<line x1="${x - 6}" x2="${x + bw + 6}" y1="${y(d.target)}" y2="${y(d.target)}" stroke="var(--text)" stroke-width="2" stroke-dasharray="4 4"/>
      <rect x="${x}" y="${y(d.minutes)}" width="${bw}" height="${Math.max(2, H - 26 - y(d.minutes))}" rx="6" fill="${d.hit ? GAIN : live ? "var(--accent)" : LOSS}" stroke="#10162e" stroke-width="2.5"><title>${dayLabel(d.day)}: ${d.minutes}/${d.target} min</title></rect>
      <text x="${x + bw / 2}" y="${Math.min(y(d.minutes), y(d.target)) - 8}" text-anchor="middle" font-size="14" font-weight="800" fill="var(--text)">${d.minutes}<tspan fill="var(--muted)" font-weight="600" font-size="11">/${d.target}</tspan></text>
      <text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--muted)">${live ? "Today" : dayLabel(d.day, true)}</text>`; }).join("")}</svg>`;
}

// This week, Mon–Sun (on top, chunky and full). Each day a wide bar against its dashed target, minutes inside.
let LN_DAY = null;   // the day whose log is shown (null = today); set by clicking a day in "This week"
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
/** The day's log ("how is that 60 minutes made up?"): each stretch with its time, source, note and whether it
 * counts; typed / reading minutes; and how the total follows. */
function dayLogBody(L, { today = false } = {}) {
  const st = L.status;
  // Timer time with a rejected note can be noted again (it shows in the note box above); a session judged "not learning" can't.
  const state = (b) => b.learning === 1 ? `<span class="lg-ok">✓ counts</span>` : b.learning === null ? `<span class="lg-wait">waiting for a note</span>`
    : b.learning === -1 ? `<span class="lg-no">discarded</span>` : b.source === "timer" ? `<span class="lg-wait">not counted · add a note above</span>` : `<span class="lg-no">not learning</span>`;
  const rows = [
    ...L.blocks.map((b) => ({ at: b.start, html: `<div class="lg-row${b.learning === 1 ? "" : " off"}"><span class="lg-t">${hhmm(b.start)}–${hhmm(b.end)}</span><b class="lg-m">${b.minutes} min</b><span class="lg-src">${SRC[b.source] || esc(b.source)}</span><span class="lg-what">${esc(b.summary || b.topic || (b.learning === null ? "" : "—"))}</span>${state(b)}</div>` })),
    ...L.extra.map((x) => ({ at: x.at, html: `<div class="lg-row"><span class="lg-t">${hhmm(x.at)}</span><b class="lg-m">+${x.minutes} min</b><span class="lg-src">${SRC[x.kind] || esc(x.kind)}</span><span class="lg-what">${esc(x.learned || x.topic || "")}</span><span class="lg-ok">✓ added</span></div>` })),
  ].sort((a, b) => a.at - b.at).map((r) => r.html).join("");
  const why = [L.overlapMinutes ? `${L.loggedMinutes} min logged − ${L.overlapMinutes} min overlap (a timer and a Claude session at the same time count once)` : `${st.measured} min measured`, st.unverifiedRaw ? `+ ${st.unverified} min added by you${st.unverifiedRaw > st.unverified ? ` (capped at ${L.cap})` : ""}` : ""].filter(Boolean).join(" ");
  return rows ? `<div class="lg-list">${rows}</div><p class="small muted lg-why">${why} = <b>${st.minutes} min</b>.</p>`
    : `<p class="small muted" style="margin:0">${today ? `Nothing logged yet today. Start the timer${SKILL ? ", use /learned in a Claude Code session," : ""} or type "@log 30 min …".` : "Nothing was logged this day."}</p>`;
}
function dayLogPanel(L, today) {
  const isToday = L.day === today;
  return `<section class="panel lg" aria-label="Day log"><div class="lg-head"><h2 style="font-size:22px">${isToday ? "Today's log" : `Log · ${dayLabel(L.day)}`}</h2>
      ${isToday ? "" : `<button class="btn small" type="button" data-lnday="${today}">Back to today</button>`}<span class="grow"></span>
      <b class="lg-total">${L.status.minutes} / ${L.status.target} min</b></div>
    ${dayLogBody(L, { today: isToday })}
  </section>`;
}
/** Learning's detail for a day clicked in the Analytics calendar: what was logged that day. */
export async function learningDayDetail(api, day) {
  const L = await api(`/api/learning/day?day=${day}`).catch(() => null); if (!L) return "";
  return `<div class="lg lg-in"><div class="lg-head"><b>Learning log</b><span class="grow"></span><b class="lg-total">${L.status.minutes} / ${L.status.target} min</b></div>${dayLogBody(L)}</div>`;
}
function weekStrip(o) {
  const today = o.today.day || o.month[o.month.length - 1].day, t0 = new Date(today + "T12:00:00"), mon = new Date(t0); mon.setDate(t0.getDate() - ((t0.getDay() + 6) % 7));
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const by = new Map(o.month.map((d) => [d.day, d]));
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); const k = iso(d), wk = d.getDay() === 0 || d.getDay() === 6;
    const x = by.get(k); return x ? { ...x, future: false } : { day: k, target: o.defaults[wk ? "weekend" : "weekday"], minutes: 0, hit: false, tracked: false, future: k > today }; });
  const counted = days.filter((d) => d.tracked || d.future || d.day === today), mins = days.reduce((a, d) => a + d.minutes, 0), goal = counted.reduce((a, d) => a + d.target, 0);
  const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ""}` : `${m} m`);
  const hit = days.filter((d) => d.hit).length, pct = goal ? Math.min(100, Math.round((mins / goal) * 100)) : 0;
  return `<section class="panel lw" aria-label="This week">
    <div class="lw-head"><h2 style="font-size:22px">This week</h2><span class="grow"></span><span class="lw-hits"><b>${hit}</b>/7 days hit</span></div>
    <div class="lw-total" title="${mins} of ${goal} minutes this week"><span class="lw-total-bar"><i style="width:${pct}%"></i><b>${hm(mins)} / ${hm(goal)}</b></span></div>
    <div class="lw-cols">${days.map((d) => { const isToday = d.day === today, untracked = !d.tracked && !d.future && !isToday;
      const fillPct = Math.min(100, (d.minutes / (d.target || 1)) * 100), over = d.minutes > d.target ? d.minutes - d.target : 0;
      const cls = d.hit ? "hit" : isToday ? "now" : d.minutes ? "part" : "";
      return `<div class="lw-d${isToday ? " today" : ""}${d.future ? " future" : ""}${untracked ? " none" : ""}${d.day === (LN_DAY || today) ? " sel" : ""}"${d.future ? "" : ` data-lnday="${d.day}" role="button" tabindex="0"`} title="Show this day's log · ${dayLabel(d.day)}: ${untracked ? "before tracking started" : `${d.minutes}/${d.target} min${d.hit ? " · target hit" : ""}`}">
        <span class="lw-bar ${cls}">${d.hit ? `<em class="lw-ok">✓</em>` : ""}${untracked ? `<b class="lw-in">–</b>` : `<i class="lw-f" style="height:${fillPct}%"></i><b class="lw-in">${d.minutes}<small>/${d.target}</small></b>${over ? `<small class="lw-over">+${over}</small>` : ""}`}</span>
        <span class="lw-n">${isToday ? "Today" : dayLabel(d.day, true)}</span></div>`; }).join("")}</div>
  </section>`;
}

// This season at a glance (replaces "Time by topic"): a mini Mon–Sun calendar, green good / coral bad learning days.

function monthGrid(month) {
  return `<div class="ln-month">${month.map((d, i) => { const live = i === month.length - 1;
    return `<span title="${dayLabel(d.day)}: ${d.tracked ? `${d.minutes}/${d.target} min` : "not tracked"}" style="background:${!d.tracked ? "var(--track)" : d.hit ? GAIN : live ? "var(--accent)" : LOSS};${live ? "outline:2px solid var(--text);" : ""}"></span>`; }).join("")}</div>`;
}

const GOAL_COLORS = { red: "#ff5a6e", orange: "#ff9f43", yellow: "#ffd23f", green: "#2fe3c0", sky: "#4cc9f0", purple: "#b69cff" };
const GOAL_ICONS = [
  [/\blld\b|low.?level|class|pattern|oop/i, '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 13 9 5 9-5"/>'],
  [/\bhld\b|system design|high.?level|distributed|architecture|scal/i, '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5v4M12 11.5 6.5 17M12 11.5l5.5 5.5"/>'],
  [/\bdsa\b|leetcode|problem|algorithm|\bqns?\b/i, '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'],
  [/kafka|redis|sql|database|\bdb\b|mongo|postgres|cassandra/i, '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'],
  [/book|read|chapter|ddia|clrs/i, '<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM19 19v2H6"/>'],
  [/course|video|udemy|lecture/i, '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>'],
  [/interview|mock/i, '<path d="M4 5h16v11H9l-5 4z"/>'],
];
const goalIcon = (g) => {
  const d = (GOAL_ICONS.find(([re]) => re.test(g.title)) || [null, '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>'])[1];
  return `<span aria-hidden="true" style="width:46px;height:46px;flex:0 0 46px;border-radius:14px;background:${GOAL_COLORS[g.color] || "#c9d4ff"};border:var(--outline);display:grid;place-items:center;box-shadow:0 3px 0 rgba(0,0,0,.25)"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#10162e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg></span>`;
};
const STATUS = { todo: ["To learn", "var(--muted)"], learning: ["Learning", "var(--accent)"], done: ["Done", GAIN] };
function goalCard(g) {
  const [label, color] = STATUS[g.status];
  const maxM = Math.max(30, ...g.days14.map((d) => d.minutes));
  // 14 day tiles, one per day: yellow = studied (minutes inside), green = finished something that day (+N), empty = nothing.
  const active = g.days14.some((d) => d.minutes || d.units);
  const tiles = g.days14.map((d, i) => {
    const bg = d.units ? GAIN : d.minutes ? "#ffd23f" : "rgba(255,255,255,.08)";
    return `<span title="${dayLabel(d.day)}: ${d.minutes} min${d.units ? ` · finished ${d.units}` : ""}" style="background:${bg}${i === 13 ? ";border-color:#fff" : ""}">${d.units ? `+${d.units}` : d.minutes ? d.minutes : ""}</span>`;
  }).join("");
  const progress = g.target
    ? `<div class="row" style="gap:10px;flex-wrap:nowrap"><div class="bar grow" style="height:14px"><span style="width:${Math.min(100, (g.units / g.target) * 100)}%;background:${GAIN}"></span></div><strong class="h" style="font-size:20px;white-space:nowrap">${g.units}<span class="muted" style="font-size:14px"> / ${g.target} ${esc(g.unit || "")}</span></strong></div>`
    : `<div class="h" style="font-size:20px">${Math.round(g.minutes / 6) / 10} h <span class="small muted" style="font-family:var(--body)">spent so far</span></div>`;
  const due = g.due ? (g.daysLeft < 0 && g.status !== "done" ? `<span style="color:${LOSS};font-weight:800">overdue</span>` : `${g.daysLeft} days left`) : "no due date";
  const pace = g.pace ? ` · need <strong style="color:var(--text)">${g.pace >= 1 ? `${g.pace}/day` : `${Math.round(g.pace * 7 * 10) / 10}/week`}</strong>` : "";
  const c = GOAL_COLORS[g.color];
  return `<article class="panel ln-goal" draggable="true" data-gid="${g.id}" style="${c ? `box-shadow:inset 0 6px 0 ${c}, 0 6px 0 rgba(0,0,0,.28)` : ""}">
    <div class="row" style="flex-wrap:nowrap;align-items:flex-start;gap:12px">${goalIcon(g)}<div class="grow" style="min-width:0"><div class="h" style="font-size:20px;line-height:1.2">${esc(g.title)}</div>
      <span class="small" style="color:${color};font-weight:800">${label}</span><span class="small muted"> · ${due}</span></div>
      <div class="ln-colorpick"><button class="ln-swatch" type="button" data-gcolor="${g.id}" aria-label="Card color" title="Card color" style="background:${c || "transparent"}"></button>
        <div class="ln-swatches" hidden>${Object.entries(GOAL_COLORS).map(([k, v]) => `<button type="button" class="ln-swatch" data-setcolor="${k}" data-g="${g.id}" aria-label="${k}" style="background:${v}"></button>`).join("")}<button type="button" class="ln-swatch" data-setcolor="" data-g="${g.id}" aria-label="No color" title="No color">×</button></div></div>
      <button class="btn small" type="button" data-rmgoal="${g.id}" aria-label="Remove ${esc(g.title)}" title="Remove">×</button></div>
    ${progress}${pace ? `<div class="small muted" style="margin-top:-4px">${pace.replace(" · ", "")} to finish on time</div>` : ""}
    ${active ? `<div><div class="small muted" style="margin-bottom:4px">Minutes per day · last 14 days</div><div class="ln-tiles">${tiles}</div><div class="row small muted" style="justify-content:space-between;margin-top:4px"><span>2 weeks ago</span><span>${Math.round(g.minutes30 / 6) / 10} h in 30 days${g.lastActivity ? ` · last ${ago(g.lastActivity)}` : ""}</span><span>today</span></div></div>`
      : `<div class="small muted">No time on this yet. Start the timer, ${SKILL ? 'run <strong style="color:var(--text)">/learned</strong> in a study session, ' : ""}or type <strong style="color:var(--text)">@log</strong>.</div>`}
    ${g.notes.length ? `<div class="list">${g.notes.map((n) => `<div class="small" style="border-top:1px solid rgba(255,255,255,.12);padding-top:6px">${esc(n.text)}</div>`).join("")}</div>` : ""}
    ${/* progress and status come from the logs. A goal starts by itself when time is logged to it; a goal with a
       number target finishes by itself; only a goal without a number needs "Mark done". */ !g.target && g.status !== "done" ? `<button class="btn small" type="button" data-goal="${g.id}" data-st="done">Mark done</button>` : ""}
  </article>`;
}

export async function learningScreen(api) {
  const o = await api("/api/learning"); SKILL = !!o.learnedSkill;
  if (LN_DAY && LN_DAY > o.today.day) LN_DAY = null;
  const log = await api(`/api/learning/day${LN_DAY ? `?day=${LN_DAY}` : ""}`).catch(() => null);   // older server: no log panel
  const t = o.today, left = Math.max(0, t.target - t.minutes);
  const hits = o.week.filter((d) => d.hit).length, monthHits = o.month.filter((d) => d.hit).length;
  const trackedWeek = o.week.filter((d) => d.tracked).length, trackedMonth = o.month.filter((d) => d.tracked).length;
  const groups = [["learning", "Learning"], ["todo", "To learn"], ["done", "Done"]];
  const active = o.goals.filter((g) => g.status !== "done"), done = o.goals.filter((g) => g.status === "done");
  return `
  <div class="row" style="align-items:baseline"><h1 style="font-size:34px">Learning</h1>
    <span class="muted">Today's target ${t.target} min${t.weekend ? " (weekend)" : ""} · on target ${hits}/${trackedWeek} this week · ${monthHits}/${trackedMonth} this month</span></div>

  <div class="ln-top">
      <div class="panel ln-today" aria-label="Today">
        ${ring(t.minutes, t.target)}
        <div class="grow" style="display:flex;flex-direction:column;gap:8px;min-width:0">
          <div class="h" style="font-size:26px;color:${t.hit ? GAIN : "var(--text)"}">${t.hit ? `Target done${t.extraRp ? ` · +${t.extraRp} RP extra` : ""}` : `${left} min to go`}</div>
          <span class="small muted">${t.measured} min measured (${SKILL ? "Claude sessions, timer" : "timer"}) · ${t.unverified}/${o.unverifiedCap} min added by you</span>
          <div class="row" style="gap:10px">
            ${o.timer.running ? `<button class="btn primary" type="button" data-ln="stop">Stop learning · ${o.timer.sessionMinutes ?? o.timer.activeMinutesToday} min this session</button>` : `<button class="btn primary" type="button" data-ln="start">Start learning timer</button>`}
            <button class="btn" type="button" data-ln="raise">Raise today's target…</button>
          </div>
          ${o.timer.pendingMinutes ? `<form id="lnNote" class="ln-note"><label class="small" for="lnNoteIn" style="font-weight:800" title="Timer time waiting for a note">${o.timer.pendingMinutes} min of time</label><input id="lnNoteIn" type="text" placeholder="What did you learn?" title="e.g. sliding window problems, 2 mediums (3+ words)"><button class="btn small primary" type="submit">Count it</button><button class="btn small" type="button" data-ln="discard" title="Don't count this time at all (it stays in the day log as discarded)">Discard</button></form>` : ""}
          ${SKILL ? `<span class="small muted">In a Claude Code study session, type <strong style="color:var(--text)">/learned</strong> to count it (add “+N min why” for reading time).</span>` : ""}
          <form id="lnChat" class="ln-cmd" autocomplete="off"><label for="lnChatIn" class="sr-only">Command</label>
            <div class="ln-inbox"><input id="lnChatIn" type="text" placeholder="Type @ for commands: @log · @add-goal · @start · @done"><button class="ln-send" type="submit" aria-label="Send" title="Send (Enter)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#10162e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button></div>
            <div id="lnSuggest" class="ln-suggest" role="listbox" style="display:none"></div></form>
        </div>
      </div>

    ${weekStrip(o)}
  </div>
  ${log ? dayLogPanel(log, o.today.day) : ""}

  <div class="cols ln-cols">
    <section class="main">
      <div class="row"><h2 style="font-size:24px">Goals</h2><span class="small muted grow">drag to reorder</span>${o.lacking.length ? `<span class="small" style="color:${LOSS};font-weight:800">Neglected: ${o.lacking.map((g) => esc(g.title)).join(", ")}</span>` : ""}<button class="btn small primary" type="button" data-ln="addgoal">+ Add goal</button></div>
      <div class="ln-goals">${active.length ? active.map(goalCard).join("") : `<div class="panel"><span class="muted">No active goals. Use “+ Add goal” or type “@add-goal 30 LLD designs by March”.</span></div>`}</div>
      ${done.length ? `<details class="ln-done"${localStorage.getItem("ln-done-open") === "1" ? " open" : ""}><summary><span class="h" style="font-size:18px">Done</span> <span class="small muted">· ${done.length}</span></summary>
        <div class="list">${done.map((g) => `<div class="item"><span style="color:${GAIN};font-weight:900" aria-hidden="true">✓</span><div class="grow" style="min-width:0"><strong>${esc(g.title)}</strong> <span class="small muted">· ${g.target ? `${g.units}/${g.target} ${esc(g.unit || "")} · ` : ""}${Math.round(g.minutes / 6) / 10} h${g.done_at ? ` · finished ${new Date(g.done_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</span></div><button class="btn small" type="button" data-goal="${g.id}" data-st="learning">Reopen</button></div>`).join("")}</div></details>` : ""}
    </section>

    <!-- no right column. Today's log sits under the top cards; any older day: click it in the Analytics calendar. -->
  </div>`;
}

export function bindLearning(api, rerender, ask, toast) {
  const pickDay = (el) => { LN_DAY = el.dataset.lnday; rerender(); };
  document.addEventListener("click", (e) => { const d = e.target.closest?.("[data-lnday]"); if (d) pickDay(d); });
  document.addEventListener("keydown", (e) => { const d = e.target.closest?.("[data-lnday]"); if (d && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pickDay(d); } });
  document.addEventListener("toggle", (e) => { if (e.target.classList?.contains("ln-done")) localStorage.setItem("ln-done-open", e.target.open ? "1" : "0"); }, true);
  let dragged = null;
  document.addEventListener("dragstart", (e) => { const c = e.target.closest?.(".ln-goal"); if (!c) return; dragged = c; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
  document.addEventListener("dragover", (e) => {
    const over = e.target.closest?.(".ln-goal"); if (!dragged || !over || over === dragged) return;
    e.preventDefault();
    const r = over.getBoundingClientRect(), before = (e.clientY - r.top) / r.height < 0.5 && Math.abs(e.clientX - (r.left + r.width / 2)) < r.width / 2 ? true : e.clientX < r.left + r.width / 2;
    over.parentNode.insertBefore(dragged, before ? over : over.nextSibling);
  });
  document.addEventListener("dragend", async () => {
    if (!dragged) return; dragged.classList.remove("dragging");
    const ids = [...document.querySelectorAll(".ln-goal[data-gid]")].map((x) => Number(x.dataset.gid)); dragged = null;
    try { await api("/api/learning/goals/order", { method: "POST", body: { ids } }); } catch (err) { toast(err.message, true); }
  });
  document.addEventListener("click", async (e) => {
    const sw = e.target.closest?.("[data-gcolor]");
    document.querySelectorAll(".ln-swatches").forEach((x) => { if (!sw || x !== sw.nextElementSibling) x.hidden = true; });
    if (sw) { sw.nextElementSibling.hidden = !sw.nextElementSibling.hidden; return; }
    const b = e.target.closest?.("[data-ln],[data-goal],[data-rmgoal],[data-setcolor]"); if (!b) return;
    try {
      if (b.dataset.ln === "start") await api("/api/learning/timer/start", { method: "POST" });
      if (b.dataset.ln === "stop") await api("/api/learning/timer/stop", { method: "POST" });
      if (b.dataset.ln === "discard") { const r = await api("/api/learning/timer/discard", { method: "POST" }); toast(`${r.discarded} min discarded: not counted`); }
      if (b.dataset.ln === "raise") { const v = await ask({ title: "Raise today's target", help: "Targets can only go up, never below the default.", label: "Minutes today", ok: "Raise" }); if (!v) return; await api("/api/learning/target", { method: "POST", body: { minutes: Number(v) } }); toast("Target raised"); }
      if (b.dataset.goal) await api(`/api/learning/goals/${b.dataset.goal}`, { method: "POST", body: { status: b.dataset.st } });
      if (b.dataset.ln === "addgoal") {
        const title = await ask({ title: "New learning goal", label: "Goal", placeholder: "e.g. 30 LLD designs · Learn Kafka", ok: "Next" }); if (!title) return;
        const target = await ask({ title: title, help: "Optional: a number to reach (leave empty for a topic goal like “Learn Kafka”).", label: "Target number", placeholder: "e.g. 30", ok: "Next" }); if (target === null) return;
        const unit = target ? await ask({ title: title, label: "Counted in", placeholder: "designs · problems · chapters", value: (title.match(/(designs?|problems?|chapters?)/i) || [""])[0].toLowerCase(), ok: "Next" }) : "";
        if (unit === null) return;
        const due = await ask({ title: title, help: "Optional due date.", label: "Due (YYYY-MM-DD)", placeholder: "2027-03-31", ok: "Add goal" }); if (due === null) return;
        await api("/api/learning/goals", { method: "POST", body: { title, target: target || null, unit: unit || null, due: due || null } }); toast("Goal added");
      }
      if (b.dataset.setcolor !== undefined) await api(`/api/learning/goals/${b.dataset.g}`, { method: "POST", body: { color: b.dataset.setcolor || null } });
      if (b.dataset.rmgoal) { const t = b.closest(".ln-goal")?.querySelector(".h")?.textContent; if (!(await ask({ title: `Remove “${t}”?`, help: "Its time and progress history goes too.", ok: "Remove", confirm: true }))) return; }
      if (b.dataset.rmgoal) { await api(`/api/learning/goals/${b.dataset.rmgoal}`, { method: "DELETE" }); toast("Goal removed"); }
      rerender();
    } catch (err) { toast(err.message, true); }
  });
  document.addEventListener("submit", async (e) => {
    if (e.target.id === "lnChat") { e.preventDefault(); const v = document.getElementById("lnChatIn").value.trim(); if (!v) return; toast("Thinking…"); try { const r = await api("/api/learning/chat", { method: "POST", body: { text: v } }); const bad = r.ok === false || /^(No goal|Not counted|Not added|Nothing to count|Your local AI|Neither|Which one|How long|Add a line|Only today|I couldn't|I didn't catch|Write (the goal|what)|Type what)/.test(r.reply || "");
      toast(r.reply, bad); if (!bad) document.getElementById("lnChatIn").value = ""; } catch (err) { toast(err.message, true); } rerender(); }
    if (e.target.id === "lnNote") { e.preventDefault(); const v = document.getElementById("lnNoteIn").value.trim(); try { const r = await api("/api/learning/timer/note", { method: "POST", body: { learned: v } }); toast(r.counted ? `Counted${r.goal ? ` → ${r.goal}` : ""}${r.units ? ` · ${r.units.goal} +${r.units.added}` : ""}` : "Not counted yet: say what you learned in 3+ words (your time is kept)", !r.counted); if (!r.counted) { await rerender(); const i = document.getElementById("lnNoteIn"); if (i) { i.value = v; i.focus(); } return; } } catch (err) { toast(err.message, true); } rerender(); }
  });
}

// @-command autocomplete
const COMMANDS = [
  ["@log", "offline study or things completed", "@log solved 3 DSA problems 45 min, sliding window"],
  ["@add-goal", "create a goal", "@add-goal 30 LLD designs by end of March"],
  ["@start", "start working on a goal", "@start Kafka"],
  ["@done", "mark a goal done", "@done DDIA"],
];
// One autocomplete for every chat box: each input registers its own commands (input id → suggestion box id).
const BOXES = { lnChatIn: { box: "lnSuggest", cmds: COMMANDS } };
export function registerCommands(inputId, boxId, cmds) { BOXES[inputId] = { box: boxId, cmds }; }
export function bindCommandBox() {
  const cfg = (el) => BOXES[el?.id];
  const hide = (c) => { const b = document.getElementById(c.box); if (b) b.style.display = "none"; };
  document.addEventListener("input", (e) => {
    const c = cfg(e.target); if (!c) return;
    const box = document.getElementById(c.box), m = e.target.value.match(/^@([\w-]*)$/);
    if (!m) return hide(c);
    const hits = c.cmds.filter(([k]) => k.startsWith("@" + m[1].toLowerCase()));
    box.innerHTML = hits.map(([k, d, ex], i) => `<button type="button" role="option" data-cmd="${k}" data-for="${e.target.id}" class="${i === 0 ? "active" : ""}"><strong>${k}</strong> <span class="muted">${d}</span><br><span class="small muted">${esc(ex)}</span></button>`).join("");
    box.style.display = hits.length ? "flex" : "none";
  });
  document.addEventListener("keydown", (e) => {
    const c = cfg(e.target); if (!c) return;
    const box = document.getElementById(c.box);
    if (!box || box.style.display !== "flex") return;
    const opts = [...box.querySelectorAll("[data-cmd]")], i = opts.findIndex((o) => o.classList.contains("active"));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); opts[i]?.classList.remove("active"); opts[(i + (e.key === "ArrowDown" ? 1 : opts.length - 1)) % opts.length]?.classList.add("active"); }
    if (e.key === "Tab" || e.key === "Enter") { const pick = opts[i] || opts[0]; if (pick) { e.preventDefault(); e.target.value = pick.dataset.cmd + " "; hide(c); } }
    if (e.key === "Escape") hide(c);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-cmd]"); if (!b) return;
    const inp = document.getElementById(b.dataset.for); inp.value = b.dataset.cmd + " "; inp.focus(); hide(cfg(inp));
  });
}

// The Analytics calendar on this page shows what was logged on a clicked day.
DAY_DETAIL.learning = learningDayDetail;
