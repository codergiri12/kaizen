// Event planner ( R-H). Events are boosts (data: data/quests/*.json `events`, each with a `discipline`, a
// `length` week | weekend | N days, and effects). All numbers are Balance config `quests.events`:
//   perSeason: up to this many a season · minGapDays: { week, weekend, days } = the next event starts at least this many days
//   after the START of the previous one (by the previous one's length; a plain number = the same for all) · noticeDays: announced
//   this many days ahead (so never starting today) · weights: { <discipline>: w } overrides the match shares; general events use
//   weights.general.
// Fair over seasons: each slot goes to the Discipline furthest behind its share of ALL events planned so far (every season),
// inside a Discipline its events take turns (least used first); if none of its events fit the dates, the next one in line gets the
// slot (the skipped one stays furthest behind, so it goes first next season). Dates are seeded per season (a restart plans the same).
import { getDb } from "../db.js";
import * as B from "../balance/index.js";
import { eventDiscipline, addDays } from "./pack.js";
import { rng, shuffle } from "./deal.js";

const weekday = (day) => new Date(day + "T12:00:00").getDay();
export const lengthOf = (e) => (e.length === "weekend" ? 2 : e.length === "week" ? 7 : Number(e.length));
const startsOk = (e, day) => (e.length === "weekend" ? weekday(day) === 6 : e.length === "week" ? weekday(day) === 1 : true);
const kind = (e) => (e.length === "weekend" || e.length === "week" ? e.length : "days");
const gapAfter = (cfg, e) => (typeof cfg.minGapDays === "number" ? cfg.minGapDays : cfg.minGapDays?.[kind(e)] ?? cfg.minGapDays?.days ?? 0);

/** The weight of each Discipline that has events: config override, else the live match shares; general from config. */
export function weights(pool, cfg = B.get("quests.events")) {
  const shares = B.get("match.shares") || {}, w = {};
  for (const d of new Set(pool.map(eventDiscipline))) w[d] = cfg.weights?.[d] ?? (d === "general" ? 0 : shares[d] ?? 0);
  return Object.fromEntries(Object.entries(w).filter(([, v]) => v > 0));
}
/** Events planned so far, every season: count per Discipline and per event. */
function history() {
  const byD = {}, byE = {};
  for (const r of getDb().prepare("SELECT def_id, def FROM game_events").all()) {
    const d = eventDiscipline(JSON.parse(r.def)); byD[d] = (byD[d] || 0) + 1; byE[r.def_id] = (byE[r.def_id] || 0) + 1;
  }
  return { byD, byE };
}

/** Plan a season's events once (no-op if already planned). Returns the planned rows. */
export function planEvents(s, today, pool, emit) {
  if (getDb().prepare("SELECT 1 FROM game_events WHERE season = ?").get(s.n)) return [];
  const cfg = B.get("quests.events") || {}; if (!pool.length || !(cfg.perSeason > 0)) return [];
  const first = addDays(today > s.start ? today : s.start, Math.max(1, cfg.noticeDays ?? 1));
  const w = weights(pool, cfg), W = Object.values(w).reduce((a, b) => a + b, 0); if (!W) return [];
  const { byD, byE } = history();
  const fitsAt = (e, d, chosen) => {
    const end = addDays(d, lengthOf(e) - 1);
    if (!startsOk(e, d) || d < first || end > s.end) return false;
    return chosen.every((c) => (c.start <= d ? d >= addDays(c.start, gapAfter(cfg, c.e)) : c.start >= addDays(d, gapAfter(cfg, e))) && (end < c.start || d > c.end));
  };
  let best = [];
  for (let attempt = 0; attempt < 40 && best.length < cfg.perSeason; attempt++) {
    const r = rng(`events:${s.n}:${attempt}`), cD = { ...byD }, cE = { ...byE }, chosen = [];
    for (let slot = 0; slot < cfg.perSeason; slot++) {
      const total = Object.values(cD).reduce((a, b) => a + b, 0) + 1;
      const order = Object.keys(w).sort((a, b) => (total * w[b] / W - (cD[b] || 0)) - (total * w[a] / W - (cD[a] || 0)) || a.localeCompare(b));
      let placed = null;
      for (const d of order) {
        const evs = shuffle(pool.filter((e) => eventDiscipline(e) === d && !chosen.some((c) => c.e.id === e.id)), rng(`events:${s.n}:${d}`)).sort((a, b) => (cE[a.id] || 0) - (cE[b.id] || 0));
        for (const e of evs) {
          const starts = []; for (let x = first; x <= s.end; x = addDays(x, 1)) if (fitsAt(e, x, chosen)) starts.push(x);
          if (starts.length) { const st = starts[Math.floor(r() * starts.length)]; placed = { e, start: st, end: addDays(st, lengthOf(e) - 1) }; break; }
        }
        if (placed) { cD[d] = (cD[d] || 0) + 1; cE[placed.e.id] = (cE[placed.e.id] || 0) + 1; break; }
      }
      if (!placed) break;
      chosen.push(placed);
    }
    if (chosen.length > best.length) best = chosen;
  }
  for (const c of best) {
    getDb().prepare("INSERT OR IGNORE INTO game_events (season, def_id, title, start, end, def) VALUES (?, ?, ?, ?, ?, ?)").run(s.n, c.e.id, c.e.title, c.start, c.end, JSON.stringify(c.e));
    emit({ season: s.n, id: c.e.id, title: c.e.title, start: c.start, end: c.end, discipline: eventDiscipline(c.e) });
  }
  return best;
}
