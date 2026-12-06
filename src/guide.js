// The Guide (Kaizen 2.0, F14). Layer 1: a rules engine (this file): deterministic, offline, every finding cites real data.
// Layer 2: the local AI rephrases the findings into a short nudge (optional, cached per day; falls back to the plain lines).
// Layer 3: Claude on demand (the kaizen-review skill reads /api/guide/export). Thresholds: src/defaults.json → guide.
// Nothing here ever suggests loosening a rule.
import fs from "node:fs";
import { setting } from "./db.js";
import { localDate, now, dayMin } from "./time.js";
import * as H from "./habits.js";
import * as R from "./reminders.js";
import { ladderRules, poolOf } from "./ladder.js";

export const guideRules = () => G();
const G = () => ({ ...JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8")).guide, ...(setting("core", "guide_rules", {}) || {}) });
const hmNow = () => { const d = new Date(now()); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const mins = (t) => dayMin(t);   // minutes in DAY order (a 03:30 day start puts 01:00 after 23:00)
const DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Findings for today. live = the live match (for RP at stake). Each: { key, tone: danger|warn|info|good, icon, text, why } */
export function guide({ live = null, today = localDate() } = {}) {
  const g = G(), out = [], t = hmNow(), lr = ladderRules();
  const pools = Object.keys(lr.pools || {});
  const habits = H.list().filter((h) => poolOf(h.module) && !h.waiting && h.kind !== "bonus");
  const st = new Map(habits.map((h) => [h.id, H.status(h, today)]));
  const open = habits.filter((h) => { const s = st.get(h.id); return s.due && !s.done && s.pending !== "skip" && !s.closed; });
  const cost = new Map((live?.items || []).filter((i) => i.kind === "missed" && i.habitId).map((i) => [i.habitId, -i.amount]));

  // 1. Closing windows (locked check-ins) — the most urgent thing on the screen.
  for (const h of open) {
    const s = st.get(h.id);
    if (h.deadline && mins(t) <= mins(h.deadline)) {
      const left = mins(h.deadline) - mins(t);
      if (left <= g.closingMinutes) out.push({ key: `close:${h.id}`, tone: "danger", icon: "clock", habitId: h.id, text: `${h.title} locks in ${left} min`, why: `Check-in closes at ${h.deadline}${cost.get(h.id) ? ` · −${cost.get(h.id)} RP if missed` : ""}.` });
    }
  }
  // 2. Don't miss today: open habits by cost (seniority and "missed twice" already inside the cost).
  const ranked = open.filter((h) => !out.some((o) => o.habitId === h.id)).map((h) => ({ h, c: cost.get(h.id) || 0, s: st.get(h.id) })).sort((a, b) => b.c - a.c);
  for (const { h, c, s } of ranked.slice(0, 3)) {
    const tags = [s.zero?.seniority > 1 ? `old habit ×${s.zero.seniority}` : "", s.zero?.twice ? "missed recently: ×2" : "", s.streak >= g.streakRisk ? `🔥${s.streak} streak` : ""].filter(Boolean);
    if (!c && !tags.length) continue;
    out.push({ key: `stake:${h.id}`, tone: s.zero?.mult > 1 || s.streak >= g.streakRisk ? "danger" : "warn", icon: "loss", habitId: h.id,
      text: `Don't miss ${h.title}${h.spec.min?.length ? ` (Min: ${h.spec.min[0]})` : ""}`, why: `${c ? `−${c} RP if missed` : "Counts today"}${tags.length ? ` · ${tags.join(" · ")}` : ""}.` });
  }
  // 3. Worst case for the day: shown by the live match strip on Day now (not repeated here).
  if (false && live && open.length) {
    const atStake = [...cost.values()].reduce((a, b) => a + b, 0);
    if (atStake) out.push({ key: "worst", tone: "info", icon: "shield", text: `${plural(open.length, "habit")} open · ${atStake} RP at stake`, why: `At worst, doing just the Min of each keeps every streak alive. Min-heavy days (≥ ${Math.round(lr.minHeavy * 100)}% Min) can't win.` });
  }
  // 4. Weekly targets that must happen now.
  for (const h of habits) {
    const s = st.get(h.id); if (!s.week || s.done || s.week.met) continue;
    const need = s.week.times - s.week.done;
    if (need >= s.week.left && need > 0) out.push({ key: `week:${h.id}`, tone: "warn", icon: "clock", habitId: h.id, text: `${h.title}: ${need} more this week, ${plural(s.week.left, "day")} left`, why: `Target ${s.week.times}×/week, ${s.week.done} done so far.` });
  }
  // 5. Flaws in the last N days (history, not today).
  const since = H.addDays(today, -g.lookbackDays);
  for (const h of habits) {
    const days = []; for (let d = since; d < today; d = H.addDays(d, 1)) { const o = H.outcomeOn(h, d); if (o && o !== "skip") days.push({ d, o }); }
    const zeros = days.filter((x) => x.o === "zero"), minsOnly = days.filter((x) => x.o === "min");
    if (zeros.length >= g.zerosFlaw) out.push({ key: `flaw:z:${h.id}`, tone: "warn", icon: "loss", habitId: h.id, text: `${h.title} slipped ${zeros.length}× this week`, why: `Zero on ${zeros.map((z) => DN[new Date(z.d + "T12:00:00").getDay()]).join(", ")}. A Zero on an old habit also resets level progress.` });
    else if (minsOnly.length >= g.minOnlyDays && !days.some((x) => x.o === "full" || x.o === "over")) out.push({ key: `flaw:m:${h.id}`, tone: "info", icon: "bonus", habitId: h.id, text: `${h.title}: only Min for ${minsOnly.length} days`, why: `Min keeps the streak but won't level you up (Full on ${lr.fullDays} of 7 days is needed).` });
  }
  // Weekday pattern: one weekday keeps going wrong across habits.
  const byWd = {}; for (let d = H.addDays(today, -21); d < today; d = H.addDays(d, 1)) for (const h of habits) if (H.outcomeOn(h, d) === "zero") { const w = new Date(d + "T12:00:00").getDay(); (byWd[w] ||= new Set()).add(d); }
  const worst = Object.entries(byWd).sort((a, b) => b[1].size - a[1].size)[0];
  if (worst && worst[1].size >= g.weekdayPattern + 1) out.push({ key: "flaw:wd", tone: "info", icon: "loss", text: `${DN[worst[0]]}s keep slipping`, why: `Zeros on ${worst[1].size} of the last 3 ${DN[worst[0]]}s. Plan that day the night before.` });
  // 6. Level progress.
  for (const p of pools) {
    const L = H.ladderStatus(p, today);
    if (L.max) continue;
    const w = L.thisWeek;
    out.push({ key: `level:${p}`, tone: "good", icon: "up", text: `Level ${L.level} → ${L.nextLevel ?? L.level + 1}: ${L.steadyWeeks}/${L.need} steady weeks`, why: `${L.rules.heldPct != null ? (w.days ? `This week: ${w.heldPct}% of check-ins done, ${w.fullPct}% at Full` : "The week's count starts tomorrow") + ` (need ${L.rules.heldPct}% and ${L.rules.fullPct}%)` : `${w.days ? `This week: ${w.held}/${w.days} days with no Zero, ${w.full}/${w.days} all Full` : "The week's count starts tomorrow"} (need ${L.rules.heldDays} and ${L.rules.fullDays} of 7)`}${w.oldZero ? " · an old habit hit Zero: this week won't count" : ""}.${L.next.length ? ` Next: ${L.next.map((n) => n.title).join(", ")}.` : ""}` });
  }
  // 7. Going above: tasters and Over.
  const overable = habits.filter((h) => { const s = st.get(h.id); return s.due && (h.spec.over || h.spec.measure?.over != null) && s.outcome !== "over" && s.streak >= 3; }).sort((a, b) => st.get(b.id).streak - st.get(a.id).streak)[0];
  if (overable) out.push({ key: `over:${overable.id}`, tone: "good", icon: "bonus", habitId: overable.id, text: `Go Over on ${overable.title}`, why: `${overable.spec.over || `${overable.spec.measure.over} ${overable.spec.measure.unit}`} pays ×${lr.overPays} and sets a record. You're on a ${st.get(overable.id).streak}-day streak.` });
  // Reminders overdue.
  const overdue = R.forDay(today).filter((r) => r.overdue && !r.done);
  if (overdue.length) out.push({ key: "todo:overdue", tone: "warn", icon: "clock", text: `${plural(overdue.length, "to-do")} overdue`, why: overdue.map((r) => `${r.title} (${r.when})`).join(" · ") });

  const order = { danger: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, g.maxNudges);
}

/** Layer 2: one or two plain sentences from the local AI, cached per day + findings. Never blocks: returns null until ready. */
const aiCache = new Map();
export function aiLine(ai, findings, today = localDate()) {
  if (!findings.length) return null;
  const key = today + JSON.stringify(findings.map((f) => f.text));
  if (aiCache.has(key)) return aiCache.get(key);
  aiCache.set(key, null);
  const prompt = `You are a strict but kind coach in a habit game. In at most 2 short sentences (under 35 words), tell the player what matters most right now.
Push for Full. Min is only the last resort to keep a streak alive (days that are mostly Min can't win). Use only these facts; never suggest skipping, lowering or loosening anything. Facts:\n${findings.map((f) => `- ${f.text}: ${f.why}`).join("\n")}\nReturn JSON {"line": str}`;
  ai.json("guide-line", prompt, { noCache: false }).then((r) => { if (r?.line && typeof r.line === "string") aiCache.set(key, r.line.slice(0, 240)); }).catch(() => {});
  return null;
}

/** Layer 3 export: two weeks of habit outcomes, level status and findings, for a Claude review. */
export function exportWeek(today = localDate()) {
  const habits = H.list().filter((h) => poolOf(h.module));
  const days = []; for (let i = 13; i >= 0; i--) days.push(H.addDays(today, -i));
  return {
    today, rules: ladderRules(), levels: Object.keys(ladderRules().pools || {}).map((p) => H.ladderStatus(p, today)),
    habits: habits.map((h) => ({ id: h.id, title: h.title, module: h.module, level: h.level, kind: h.kind, schedule: H.scheduleText(h.schedule), weights: { gain: h.gain, miss: h.miss }, spec: h.spec,
      days: Object.fromEntries(days.map((d) => [d, H.outcomeOn(h, d, { live: d === today })])) })),
    findings: guide({ today }),
  };
}

/** F13: today's open items for Today's match, by cost, with what makes each one urgent. */
export function matchTodo(live, today = localDate()) {
  if (!live) return null;
  const g = G(), t = hmNow();
  const todo = live.items.filter((i) => i.kind === "missed").map((i) => {
    const h = i.habitId ? H.get(i.habitId) : null, s = h ? H.status(h, today) : null;
    const closesIn = h?.deadline && mins(t) <= mins(h.deadline) ? mins(h.deadline) - mins(t) : null;
    return { ...i, cost: -i.amount, streak: s?.streak || 0, atRisk: (s?.streak || 0) >= g.streakRisk, closesIn: closesIn != null && closesIn <= g.closingMinutes ? closesIn : null,
      closed: !!s?.closed, deadline: h?.deadline || null, min: h?.spec.min?.[0] || null, time: h?.time || null };
  }).sort((a, b) => (a.closed - b.closed) || ((b.closesIn != null) - (a.closesIn != null)) || b.cost - a.cost);
  return { todo, atStake: todo.filter((x) => !x.closed).reduce((a, x) => a + x.cost, 0), losingFrom: g.losingFrom, late: mins(t) >= mins(g.losingFrom) };
}
