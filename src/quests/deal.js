// Dealing quests over a season ( R-C). ALL numbers are Balance config `quests.deal.<group>`:
//   { every: days between deals, count: quests per deal, maxHeld: most active at once, maxPerDiscipline: most active per bucket
//     (bucket = the quest's Discipline, or "general"), maxPer: { <bucket>: n } overrides, repeatAfterDays: a finished quest can come
//     back this many days after it finished (null = never again this season), lasts: "season" | N days }
// false / missing = every quest of the group on the first day (the plain default). Deal days are first, first + every, …; a missed
// one (Mac off) is dealt later from its own day; each deal is one transaction and the last deal day done is remembered, so a
// restart or a crash never deals twice. Picks are seeded (a restart deals the same).
import { getDb, tx, setting, setSetting } from "../db.js";
import { localDate } from "../time.js";
import * as B from "../balance/index.js";
import { disciplineOf, fits, endOf, addDays } from "./pack.js";

const rng = (seed) => { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
export const shuffle = (xs, r) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export { rng };

export const dealCfg = (group) => B.get(`quests.deal.${group}`) || null;
const instances = (season, group) => getDb().prepare("SELECT def_id, status, def, resolved_at FROM quest_instances WHERE season = ? AND grp = ?").all(season, group)
  .map((r) => ({ ...r, def: JSON.parse(r.def) }));

/** The quests one deal on `day` would hand out (pure: reads state, writes nothing). */
export function picksFor(group, s, day, pool, cfg = dealCfg(group)) {
  if (!cfg) return [];
  const all = instances(s.n, group), active = all.filter((i) => i.status === "active");
  const held = new Map(); for (const i of active) { const b = disciplineOf(i.def); held.set(b, (held.get(b) || 0) + 1); }
  const capFor = (b) => cfg.maxPer?.[b] ?? cfg.maxPerDiscipline ?? Infinity;
  const repeatOk = (q) => {
    const prev = all.filter((i) => i.def_id === q.id);
    if (!prev.length) return true;
    if (prev.some((i) => i.status === "active") || cfg.repeatAfterDays == null) return false;
    const last = prev.map((i) => (i.resolved_at ? localDate(i.resolved_at) : day)).sort().at(-1);
    return day >= addDays(last, cfg.repeatAfterDays);
  };
  const cands = pool.filter((q) => repeatOk(q) && fits(q, day, endOf(q, day, s.end, cfg.lasts)));
  const out = [], taken = new Map();
  for (const q of shuffle(cands, rng(`${group}:${s.n}:${day}`))) {
    if (out.length >= (cfg.count ?? 1) || active.length + out.length >= (cfg.maxHeld ?? Infinity)) break;
    const b = disciplineOf(q);
    if ((held.get(b) || 0) + (taken.get(b) || 0) >= capFor(b)) continue;
    out.push(q); taken.set(b, (taken.get(b) || 0) + 1);
  }
  return out;
}

/** Hand out the group's quests for every deal day up to today (idempotent). `start(key, def, opts)` creates one instance. */
export function deal(group, s, first, today, pool, start) {
  const cfg = dealCfg(group);
  if (!cfg) { for (const d of pool) start(`${group}:${s.n}:${d.id}`, d, { from: first, to: s.end, season: s.n }); return; }
  const every = Math.max(1, cfg.every || 1), mark = `deal_${group}_${s.n}`, last = setting("quests", mark, null);
  for (let day = first; day <= today && day <= s.end; day = addDays(day, every)) {
    if (last && day <= last) continue;
    tx(() => {
      for (const q of picksFor(group, s, day, pool, cfg)) start(`${group}:${s.n}:${q.id}:${day}`, q, { from: day, to: endOf(q, day, s.end, cfg.lasts), season: s.n });
      setSetting("quests", mark, day);
    });
  }
}

/** When the group's next quests arrive and how many (for the Quests header), or null. */
export function nextDeal(group, s, first, today, pool) {
  const cfg = dealCfg(group); if (!cfg) return null;
  const every = Math.max(1, cfg.every || 1);
  let day = first; while (day <= today) day = addDays(day, every);
  if (day > s.end) return null;
  const n = picksFor(group, s, day, pool, cfg).length;
  return n > 0 ? { day, count: n, in: Math.round((new Date(day + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5) } : null;
}
