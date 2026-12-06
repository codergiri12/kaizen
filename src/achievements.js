// Achievements from REAL data. Generic metrics come from each Discipline's GOOD DAYS in the scored history (rank_days);
// Disciplines add their own counts via ctx.metrics(). Counting starts at the "epoch": the test season start during
// December 2026, then 1 Jan 2027 (Season 1 starts fresh, like RP).
import { getDb, setting } from "./db.js";
import { localDate } from "./time.js";
import { metricsFor } from "./scoring.js";
import { stepOf } from "./rank.js";
import { ladderRules } from "./ladder.js";
import { weekReport, mondayOf } from "./habits.js";

export const SEASON_ONE = "2027-01-01";
export const epoch = (today = localDate()) => (today < SEASON_ONE ? setting("core", "practice_start", today) : SEASON_ONE);
const pad = (n) => String(n).padStart(2, "0");
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Scored days since `from`, with each Discipline's good/bad: good = it had quests and nothing missed or bypassed. */
export function scoredDays(from) {
  return getDb().prepare("SELECT date, result, rp_before, rp_after, season, items FROM rank_days WHERE date >= ? ORDER BY date").all(from)
    .map((r) => ({ ...r, items: JSON.parse(r.items) }));
}
export function goodSeries(days, module) {
  return days.map((d) => {
    const mine = d.items.filter((i) => i.module === module);
    return { date: d.date, good: mine.some((i) => i.kind === "done" || i.kind === "bonus" || i.kind === "min") && !mine.some((i) => i.kind === "missed" || i.kind === "bypass" || i.kind === "minheavy") };
  });
}
const total = (s) => s.filter((x) => x.good).length;
const bestStreak = (s) => { let b = 0, r = 0; for (const x of s) { r = x.good ? r + 1 : 0; b = Math.max(b, r); } return b; };
/** Best number of good days inside any `w`-day window (calendar days; unscored days count as not good). */
function bestWindow(s, w) {
  if (!s.length) return 0;
  const good = new Set(s.filter((x) => x.good).map((x) => x.date));
  const days = []; for (let d = s[0].date; d <= s[s.length - 1].date; d = addDays(d, 1)) days.push(good.has(d) ? 1 : 0);
  let best = 0, cur = 0;
  for (let i = 0; i < days.length; i++) { cur += days[i]; if (i >= w) cur -= days[i - w]; best = Math.max(best, cur); }
  return best;
}
// Generic metric names per Discipline (what its "good day" is called in its achievements).
// Each module names its own (manifest goodMetric, e.g. Focus "clean_days"); "good_days" otherwise.
const goodName = (id) => { try { return JSON.parse(getDb().prepare("SELECT manifest FROM modules WHERE id = ?").get(id)?.manifest || "{}").goodMetric || "good_days"; } catch { return "good_days"; } };

/** Value of one achievement goal for a Discipline ("ranked" = the game-wide ladder). */
export function metricValue(discipline, goal, ctx) {
  const { days, extra } = ctx;
  if (discipline === "ranked") return rankedMetric(goal.metric, days);
  if (goal.metric in extra[discipline]) return extra[discipline][goal.metric] || 0;
  const s = goodSeries(days, discipline), base = goodName(discipline);
  if (goal.metric === `${base}_total`) return total(s);
  if (goal.metric === `${base}_window`) return bestWindow(s, goal.window || 7);
  if (goal.metric === `${base === "clean_days" ? "clean" : base === "target_days" ? "target" : base === "full_days" ? "full" : "good"}_streak`) return bestStreak(s);
  return 0;
}
function rankedMetric(m, days) {
  days = days.filter((d) => d.result !== "rest");               // F32: rest days never happened
  const steps = days.map((d) => stepOf(d.rp_after));
  if (m === "wins") return days.filter((d) => d.result === "win").length;
  if (m === "win_streak") { let b = 0, r = 0; for (const d of days) { r = d.result === "win" ? r + 1 : 0; b = Math.max(b, r); } return b; }
  if (m === "peak_step") return steps.length ? Math.max(...steps) : 0;
  if (m === "bosses") return days.reduce((a, d) => a + d.items.filter((i) => i.kind === "boss").length, 0);
  if (m === "season_climb") {
    const by = {}; for (const d of days) { const x = (by[d.season] ||= { start: stepOf(d.rp_before), peak: 0 }); x.peak = Math.max(x.peak, stepOf(d.rp_after)); }
    return Math.max(0, ...Object.values(by).map((x) => x.peak - x.start));
  }
  if (m === "ladder_level" || m === "steady_weeks" || m === "tasters") {
    const pools = Object.keys(ladderRules().pools || {}), from = days[0]?.date || epoch(), today = days[days.length - 1]?.date || from;
    if (m === "ladder_level") return Math.max(1, ...pools.map((p) => getDb().prepare("SELECT MAX(level) AS l FROM ladder_levels WHERE pool = ? AND from_day <= ?").get(p, addDays(today, 1)).l || 1));
    if (m === "tasters") return getDb().prepare("SELECT COUNT(*) AS n FROM habit_logs WHERE outcome = 'taster' AND day >= ?").get(from).n;
    let n = 0; for (const p of pools) for (let mon = mondayOf(from); addDays(mon, 7) <= addDays(today, 1); mon = addDays(mon, 7)) if (weekReport(p, mon, addDays(today, 1)).steady) n++;
    return n;
  }
  if (m === "seasons_gold_plus_2027" || m === "pro_seasons_2027") {
    const rows = getDb().prepare("SELECT end_rp, peak_rp, start FROM rank_seasons WHERE closed_at IS NOT NULL AND start >= '2027-01-01' AND start < '2028-01-01'").all();
    return m === "pro_seasons_2027" ? rows.filter((r) => stepOf(r.peak_rp) >= 21).length : rows.filter((r) => stepOf(r.end_rp) >= 6).length;
  }
  return 0;
}

/** Everything achievements and the Profile need, computed once: scored days since the epoch + each Discipline's own counts. */
export function context(groups, today = localDate()) {
  const from = epoch(today), days = scoredDays(from);
  const extra = Object.fromEntries(groups.filter((g) => g.id !== "ranked").map((g) => [g.id, metricsFor(g.id, { from, today })]));
  return { from, today, days, extra };
}
/** Evaluate every achievement; newly reached ones are recorded (earned date = first day seen). */
export function evaluate(groups, c = context(groups)) {
  const { from, today, days, extra } = c;
  const earnedRows = getDb().prepare("SELECT discipline, key, earned_on FROM achievements_earned WHERE epoch = ?").all(from);
  const earned = new Map(earnedRows.map((r) => [`${r.discipline}:${r.key}`, r.earned_on]));
  const ins = getDb().prepare("INSERT OR IGNORE INTO achievements_earned (epoch, discipline, key, earned_on) VALUES (?, ?, ?, ?)");
  return groups.flatMap((g) => g.achievements.map((a) => {
    const value = metricValue(g.id, a.goal, { days, extra });
    let on = earned.get(`${g.id}:${a.key}`) || null;
    if (!on && value >= a.goal.target) { on = today; ins.run(from, g.id, a.key, today); }
    return { ...a, discipline: g.id, disciplineName: g.name, value, earned: !!on, earnedOn: on };
  }));
}
