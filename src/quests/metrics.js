// Quest metrics (F29): HOW progress is measured. Each metric gives one number per DAY (or null = doesn't apply that day:
// not due, not scored yet, today still open); the engine adds the days up by the quest's mode (count · run · sum · max).
// Always recomputed from real history (habit logs, measured data, scored days), never a counter that can drift.
// `on`: the event types that can change it (so the engine only recomputes what's affected). Habits are named by key or
// chain key in the quest DATA; nothing here knows any habit, Discipline or quest by name.
// `look`: the card's icon (a name the Day UI draws) and colour for quests not tied to one Discipline (a Discipline quest
// wears its Discipline's own registry icon instead; a quest def can override with `icon`).
import { getDb } from "../db.js";
import { localDate } from "../time.js";
import * as H from "../habits.js";
import * as E from "../events.js";
import { stepOf } from "../rank.js";

const pad = (n) => String(n).padStart(2, "0");
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const weekday = (day) => new Date(day + "T12:00:00").getDay();
const HABIT_EVENTS = () => ["habit.changed", ...E.typesWhere((c) => c.measures)];
const SCORED = ["day.scored"];

/** The habit a quest means on `day`: by key or chain key; for a stepping chain (Wake 6:30 → 6:00) the step live that day. */
function habitOn(module, key, day) {
  const all = H.list(module), base = all.find((h) => h.key === key || h.chain === key);
  if (!base) return null;
  const chain = all.filter((h) => (h.chain || h.key) === (base.chain || base.key));
  return chain.filter((h) => H.unlocked(h, day)).sort((a, b) => b.level - a.level)[0] || base;
}
// F32: a rest day never happened: scored metrics see nothing (null = skipped, so "in a row" runs across it).
const scoredRow = (day) => { const r = getDb().prepare("SELECT result, items, rp_after, season FROM rank_days WHERE date = ?").get(day); return r && r.result !== "rest" ? { ...r, items: JSON.parse(r.items) } : null; };

export const METRICS = {
  /** Same-day goal: 1 when EVERY condition in `of` holds that day, 0 when one fails, null when one is unknown. */
  "all": { on: (p = {}) => [...new Set((p.of || []).flatMap((c) => METRICS[c.metric]?.on(c.params || {}) || []))], look: { icon: "sparkle", color: "#ffd23f" }, fn: (day, p, today) => {
    const vs = (p.of || []).map((c) => METRICS[c.metric]?.fn(day, c.params || {}, today));
    if (!vs.length || vs.some((v) => v == null)) return null;
    return vs.every((v) => v > 0) ? 1 : 0;
  } },
  /** 1 if the habit's outcome that day is one of `outcomes` (today: only once it's done). */
  "habit.outcome": { on: HABIT_EVENTS, look: { icon: "check", color: "#2fe3c0" }, fn: (day, p, today) => {
    const h = habitOn(p.module, p.habit, day); if (!h || !H.isDue(h, day)) return null;
    const o = H.outcomeOn(h, day, { live: day === today });
    if (o == null || o === "skip" || (day === today && o === "zero")) return null;
    return (p.outcomes || ["full", "over"]).includes(o) ? 1 : 0;
  } },
  /** The habit's measured number that day (pages, minutes…); a logged plain habit counts 1. null = can't be read. */
  "habit.value": { on: HABIT_EVENTS, look: { icon: "check", color: "#2fe3c0" }, fn: (day, p, today) => {
    const h = habitOn(p.module, p.habit, day); if (!h) return null;
    if (H.isAuto(h)) return H.valueOn(h, day);              // measured: null when the source can't be read
    return H.valueOn(h, day, { live: day === today }) ?? 0;   // asks Habits (items, settings of that day), never its raw logs
  } },
  /** 1 for a won scored day, 0 for a lost one (today: not yet). */
  "match.win": { on: () => SCORED, look: { icon: "trophy", color: "#2fe3c0" }, fn: (day) => { const r = scoredRow(day); return r ? (r.result === "win" ? 1 : 0) : null; } },
  /** Weekly bosses beaten that day. */
  "match.bosses": { on: () => SCORED, look: { icon: "skull", color: "#ff7a59" }, fn: (day) => { const r = scoredRow(day); return r ? r.items.filter((i) => i.kind === "boss").length : null; } },
  /** A Discipline's clean day: something done, nothing missed, no bypass, no closed gate. */
  "match.clean": { on: () => SCORED, look: { icon: "sparkle", color: "#7ef0d0" }, fn: (day, p) => {
    const r = scoredRow(day); if (!r) return null;
    const mine = r.items.filter((i) => i.module === p.module); if (!mine.length) return null;
    return mine.some((i) => i.kind === "done" || i.kind === "min") && !mine.some((i) => ["missed", "bypass", "gate"].includes(i.kind)) ? 1 : 0;
  } },
  /** A perfect day: every scored item at Full or better (no Min, miss, bypass, gate, Min-heavy). */
  "match.perfect": { on: () => SCORED, look: { icon: "sparkle", color: "#ff5fae" }, fn: (day) => {
    const r = scoredRow(day); if (!r) return null;
    return r.items.some((i) => i.kind === "done") && !r.items.some((i) => ["missed", "min", "minheavy", "bypass", "gate"].includes(i.kind)) ? 1 : 0;
  } },
  /** Divisions above where the season began (scored days). */
  "rank.climb": { on: () => SCORED, look: { icon: "rankup", color: "#ffd23f" }, fn: (day) => {
    const r = scoredRow(day); if (!r) return null;
    const s = getDb().prepare("SELECT start_rp FROM rank_seasons WHERE n = ?").get(r.season);
    return stepOf(r.rp_after) - stepOf(s?.start_rp ?? 0);
  } },
  /** On a finished Sunday: 1 if that Mon–Sun week was steady for the pool (Kaizen 2.0 level rule), else 0. */
  "ladder.steady_week": { on: () => SCORED, look: { icon: "ladder", color: "#7fd6ff" }, fn: (day, p, today) => {
    if (weekday(day) !== 0 || day >= today || !scoredRow(day)) return null;
    return H.weekReport(p.pool, addDays(day, -6), today).steady ? 1 : 0;
  } },
};

export const MODES = ["count", "run", "sum", "max"];
/** The event types that can move a goal (its metric's `on`, given the goal's params). */
export const metricOn = (goal) => (typeof goal === "string" ? METRICS[goal]?.on() : METRICS[goal?.metric]?.on(goal?.params || {})) || [];

const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
/** Does the goal count this day? (`days: ["sat","sun"]` = only those weekdays; none = every day.) */
export const dayCounts = (goal, day) => !goal.days?.length || goal.days.map((d) => DOW[d] ?? Number(d)).includes(weekday(day));
/** The calendar block a day belongs to for `per`: weekend → its Saturday (weekdays: none), week → its Monday. */
export function blockOf(per, day) {
  const w = weekday(day);
  if (per === "weekend") return w === 6 ? day : w === 0 ? addDays(day, -1) : null;
  if (per === "week") return addDays(day, -((w + 6) % 7));
  throw new Error(`unknown quest block "${per}"`);
}
function reduce(mode, vals) {
  if (mode === "count") return vals.filter((v) => v > 0).length;
  if (mode === "max") return Math.max(0, ...vals.filter((v) => v != null));
  if (mode === "sum") return vals.reduce((a, v) => a + (v || 0), 0);
  if (mode === "run") { let best = 0, cur = 0; for (const v of vals) { if (v == null) continue; cur = v > 0 ? cur + 1 : 0; best = Math.max(best, cur); } return best; }
  throw new Error(`unknown quest mode "${mode}"`);
}
/** Runs are "in a row": for a block/window we want the CURRENT run (ending at the last counted day), so the bar can fall. */
const currentRun = (vals) => { let cur = 0; for (const v of vals) { if (v == null) continue; cur = v > 0 ? cur + 1 : 0; } return cur; };

/**
 * A goal's progress over [from, to] (to capped at today): { value: what the bar shows, best: what decides completion }.
 * Goal = { metric, params, mode, target, days?, per?, span? }. Days the goal doesn't count (days filter) are null.
 *   per "weekend" | "week": the goal must be met inside ONE calendar block; value = the block holding today (a weekend quest on a
 *   weekday shows the coming weekend: 0); best = the best block.
 *   span N (rolling): value = the N calendar days ending today; best = the best such window.
 *   neither: the whole range (for `run` the bar shows the run going now, so a miss drops it to 0; best = the longest).
 */
export function progressOf(goal, from, to, today = localDate()) {
  const m = METRICS[goal.metric]; if (!m) throw new Error(`unknown quest metric "${goal.metric}"`);
  if (!MODES.includes(goal.mode)) throw new Error(`unknown quest mode "${goal.mode}"`);
  const last = to < today ? to : today, days = [];
  for (let d = from; d <= last; d = addDays(d, 1)) days.push({ day: d, v: dayCounts(goal, d) ? m.fn(d, goal.params || {}, today) : null });
  if (goal.per) {
    const blocks = new Map();
    for (const x of days) { const b = blockOf(goal.per, x.day); if (b) (blocks.get(b) || blocks.set(b, []).get(b)).push(x.v); }
    let best = 0; for (const vs of blocks.values()) best = Math.max(best, reduce(goal.mode, vs));
    const nowBlock = blockOf(goal.per, last), value = nowBlock && blocks.has(nowBlock) ? reduce(goal.mode, blocks.get(nowBlock)) : 0;
    return { value, best };
  }
  if (goal.span) {
    let best = 0, value = 0;
    for (let i = 0; i < days.length; i++) {
      const win = days.slice(Math.max(0, i - goal.span + 1), i + 1).map((x) => x.v);
      const v = goal.mode === "run" ? currentRun(win) : reduce(goal.mode, win);
      best = Math.max(best, v); if (i === days.length - 1) value = v;
    }
    return { value, best };
  }
  const vals = days.map((x) => x.v), v = reduce(goal.mode, vals);
  return { value: goal.mode === "run" ? currentRun(vals) : v, best: v };     // "in a row": the bar shows the run going now
}
/** A goal's value as the bar shows it (kept for callers that only need the number). */
export const measure = (goal, from, to, today = localDate()) => progressOf(goal, from, to, today).value;
