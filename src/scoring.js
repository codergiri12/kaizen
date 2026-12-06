// The scoring layer every Discipline plugs into. A module registers ONE function: quests(day) → what happened that day.
// The daily match (src/match.js) turns those into the day's score, win/loss and RP. New Disciplines need nothing else.
//
// quest = { key, label, type: "core" | "bonus", done: boolean,
//           rp?: { gain, miss }   // absolute RP (the player's numbers, e.g. a habit counted from another app); otherwise level weights from settings
//           amount?: number }     // bonus RP when type = "bonus"
const scorers = new Map();
export function provide(moduleId, fn) { scorers.set(moduleId, fn); }
export function scorerIds() { return [...scorers.keys()]; }
export async function questsFor(moduleId, day, opts = {}) {
  const fn = scorers.get(moduleId);
  const qs = fn ? (await fn(day, opts)) || [] : null;
  // What-if (F27 win plan): opts.override = Map "module:key" → outcome. Only this calculation sees it; nothing is saved.
  if (!qs || !opts.override) return qs;
  return qs.map((q) => { const o = opts.override.get(`${moduleId}:${q.key}`); return o ? { ...q, type: q.type === "skip" ? "core" : q.type, outcome: o, done: o === "full" || o === "over", zero: undefined, comeback: undefined } : q; });
}
export function _resetScorers() { scorers.clear(); }

// Achievement metrics a Discipline adds beyond the generic good-day ones: fn({ from, today }) → { metric: value }.
const metricFns = new Map();
export function provideMetrics(moduleId, fn) { metricFns.set(moduleId, fn); }
export function metricsFor(moduleId, args) { const fn = metricFns.get(moduleId); return fn ? fn(args) || {} : {}; }
