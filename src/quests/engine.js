// Quest engine (F29; v2 ). One system for season quests, the weekly mega quest, rescues and events.
// Quests are DATA (src/quests/pack.js loads data/quests/*.json + approved proposals). This is the pub/sub subscriber "quests":
//  · habit/raw-data events → recompute the quests they can move (instant progress, instant completion → quest.completed)
//  · day.scored → recompute match quests; a losing streak of rescue.afterLosses brings a rescue; finished windows expire
//  · any event → ensure(): deal season quests (src/quests/deal.js), this week's mega quest, plan events (plan-events.js)
// Rewards are paid by src/rewards.js on quest.completed. Everything here is idempotent (unique keys, status checks).
import { getDb, tx, setting, setSetting } from "../db.js";
import { localDate, now } from "../time.js";
import * as E from "../events.js";
import * as B from "../balance/index.js";
import { seasonFor, rescueToday } from "../match.js";
import { progressOf, metricOn } from "./metrics.js";
import { load, validate as validateDef, rewardOf, fits, addDays, daysBetween } from "./pack.js";
import { deal, nextDeal as nextDealOf, rng, shuffle } from "./deal.js";
import { planEvents } from "./plan-events.js";

export { validateDef as validate };
const weekday = (day) => new Date(day + "T12:00:00").getDay();
const mondayOf = (day) => addDays(day, -((weekday(day) + 6) % 7));
const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });

let PACK = { quests: new Map(), events: new Map() }, PACK_ARG = null;
export const defs = () => [...PACK.quests.values()];
export const eventDefs = () => [...PACK.events.values()];
/** Reload the pack (after a proposal is approved). */
export function reload() { PACK = load(PACK_ARG); }

const parse = (r) => r && ({ ...r, params: JSON.parse(r.params), def: JSON.parse(r.def), progress: JSON.parse(r.progress) });
/** Quests of the current season that aren't expired (all: every quest ever). */
export function list({ all = false, today = localDate() } = {}) {
  const rows = all ? getDb().prepare("SELECT * FROM quest_instances ORDER BY id").all()
    : getDb().prepare("SELECT * FROM quest_instances WHERE season = ? AND status != 'expired' ORDER BY id").all(seasonFor(today).n);
  return rows.map(parse);
}
const get = (id) => parse(getDb().prepare("SELECT * FROM quest_instances WHERE id = ?").get(Number(id)));

function start(key, def, { from, to, season, params = {} }) {
  if (getDb().prepare("SELECT 1 FROM quest_instances WHERE key = ?").get(key)) return null;
  const r = getDb().prepare("INSERT INTO quest_instances (key, def_id, grp, title, start, end, season, params, def, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(key, def.id, def.group, def.title, from, to, season, JSON.stringify(params), JSON.stringify(def), now());
  const id = Number(r.lastInsertRowid);
  E.emit("quests", "quest.started", { questId: id, defId: def.id, group: def.group, title: def.title, start: from, end: to });
  recompute(get(id));
  return id;
}

/** Recompute one quest from history: the bar shows `value`; it completes the moment `best` meets the goal. */
function recompute(q, today = localDate()) {
  if (!q || q.status !== "active") return q;
  const g = q.def.goal, p = progressOf(g, q.start, q.end, today), prog = { value: p.value, target: g.target };
  if (JSON.stringify(prog) !== JSON.stringify(q.progress)) getDb().prepare("UPDATE quest_instances SET progress = ? WHERE id = ?").run(JSON.stringify(prog), q.id);
  if (p.best >= g.target) {
    if (p.value < g.target) getDb().prepare("UPDATE quest_instances SET progress = ? WHERE id = ?").run(JSON.stringify({ value: g.target, target: g.target }), q.id);
    getDb().prepare("UPDATE quest_instances SET status = 'done', resolved_at = ? WHERE id = ? AND status = 'active'").run(now(), q.id);
    E.emit("quests", "quest.completed", { questId: q.id, defId: q.def_id, group: q.grp, title: q.title, reward: rewardOf(q.def), effort: q.def.effort ?? null, season: q.season, day: today });
  }
  return get(q.id);
}
/** SANDBOX / tests only: finish an active quest now, through the same path as a real completion (status done + quest.completed,
 * so XP, the pass and Home's quest animation all follow). Never reachable in the real app (the route exists only in a sandbox). */
export function _completeNow(id, today = localDate()) {
  return tx(() => {
    const q = get(Number(id)); if (!q || q.status !== "active") throw Object.assign(new Error("No such active quest."), { code: "missing" });
    getDb().prepare("UPDATE quest_instances SET progress = ?, status = 'done', resolved_at = ? WHERE id = ? AND status = 'active'").run(JSON.stringify({ value: q.def.goal.target, target: q.def.goal.target }), now(), q.id);
    E.emit("quests", "quest.completed", { questId: q.id, defId: q.def_id, group: q.grp, title: q.title, reward: rewardOf(q.def), effort: q.def.effort ?? null, season: q.season, day: today });
    return get(q.id);
  });
}
/** Recompute every active quest that `type` can move (null = all). */
function recomputeFor(type, today = localDate()) {
  for (const q of list({ all: true }).filter((x) => x.status === "active")) if (!type || metricOn(q.def.goal).includes(type)) recompute(q, today);
}
export const recomputeAll = () => tx(() => recomputeFor(null));

/** Once a quest's last day is scored, a final recompute; unfinished → expired (no fee: quests are optional). */
function expire(today) {
  for (const q of list({ all: true }).filter((x) => x.status === "active" && x.end < today)) {
    if (!getDb().prepare("SELECT 1 FROM rank_days WHERE date = ?").get(q.end)) continue;    // its last day isn't scored yet
    if (recompute(q, today).status !== "active") continue;
    getDb().prepare("UPDATE quest_instances SET status = 'expired', resolved_at = ? WHERE id = ?").run(now(), q.id);
    E.emit("quests", "quest.expired", { questId: q.id, defId: q.def_id, title: q.title });
  }
}

// ---------- events (boosts) ----------
export function gameEvents(today = localDate()) {
  return getDb().prepare("SELECT * FROM game_events WHERE season = ? ORDER BY start").all(seasonFor(today).n).map((g) => ({ ...JSON.parse(g.def), ...g, def: undefined, id: g.id, def_id: g.def_id }));
}
/** The event banner for `day`: live now, or starting within the notice days. */
export function banner(day = localDate()) {
  const notice = B.get("quests.events.noticeDays") || 1;
  for (const g of gameEvents(day)) {
    if (g.start <= day && g.end >= day) return { ...g, when: "now", left: daysBetween(day, g.end) + 1 };
    const until = daysBetween(day, g.start);
    if (until > 0 && until <= notice) return { ...g, when: until === 1 ? "tomorrow" : `in ${until} days` };
  }
  return null;
}

// ---------- spawning ----------
const firstDay = (s, today) => { const since = setting("core", "quests_since", null) || today, f = since > s.start ? since : s.start; return f > today ? today : f; };
const pool = (group) => defs().filter((q) => q.group === group);
/** When the season quests' next deal arrives (for the Quests header): { day, count, in } or null. */
export function nextDeal(group, today = localDate()) { const s = seasonFor(today); return nextDealOf(group, s, firstDay(s, today), today, pool(group)); }

/** Make sure today's quests exist: dealt season quests, this week's mega quest, the season's events, live event quests. */
export function ensure(today = localDate()) {
  const s = seasonFor(today);
  if (!setting("core", "quests_since", null)) setSetting("core", "quests_since", today);
  const from = firstDay(s, today);
  deal("season", s, from, today, pool("season"), start);
  // One mega quest per week of this season (also for weeks missed while the Mac was off: they stay open until season end;
  // never for weeks before the install). Options = mega quests that can still be finished, not already held; switchable.
  for (let mon = mondayOf(from); mon <= mondayOf(today); mon = addDays(mon, 7)) {
    const key = `mega:${s.n}:${mon}`;
    if (getDb().prepare("SELECT 1 FROM quest_instances WHERE key = ?").get(key)) continue;
    const begin = [mon, from].sort().at(-1), used = new Set(list({ today }).filter((q) => q.grp === "mega").map((q) => q.def_id));
    const options = shuffle(pool("mega").filter((q) => !used.has(q.id) && fits(q, begin, s.end)), rng(key)).slice(0, B.get("quests.mega.choices") || 3).map((q) => q.id);
    if (options.length) start(key, PACK.quests.get(options[0]), { from: begin, to: s.end, season: s.n, params: { week: mon, options } });
  }
  planEvents(s, today, eventDefs(), (p) => E.emit("quests", "game.planned", p));
  for (const g of gameEvents(today)) {
    const q = g.quest && PACK.quests.get(g.quest);
    if (q && g.start <= today && g.end >= today) start(`event:${g.id}`, q, { from: g.start, to: g.end, season: s.n, params: { event: g.def_id } });
  }
  expire(today);
}

/** Switch the week's mega quest to another of its choices: it restarts from today (progress on the old one is gone). */
export function switchMega(id, defId, today = localDate()) {
  return tx(() => {
    const q = get(id);
    if (!q || q.grp !== "mega") throw err("No such mega quest.", "missing");
    if (q.status !== "active") throw err("This quest is finished; it can't be switched.", "locked");
    if (!q.params.options?.includes(defId)) throw err(`"${defId}" is not one of this quest's choices.`);
    if (list({ today }).some((x) => x.grp === "mega" && x.id !== q.id && x.def_id === defId)) throw err("That one is already one of your mega quests this season.");
    const d = PACK.quests.get(defId); if (!d) throw err(`Quest "${defId}" isn't in the pack any more.`, "missing");
    getDb().prepare("UPDATE quest_instances SET def_id = ?, title = ?, def = ?, start = ?, progress = '{}' WHERE id = ?").run(d.id, d.title, JSON.stringify(d), today, q.id);
    E.emit("quests", "quest.switched", { questId: q.id, from: q.def_id, to: d.id, start: today });
    return recompute(get(q.id), today);
  });
}
export function markSeen(id) { getDb().prepare("UPDATE quest_instances SET seen = 1 WHERE id = ?").run(Number(id)); return { ok: true }; }

function apply(ev) {
  const today = localDate();
  ensure(today);
  if (ev.type === "day.scored") {
    recomputeFor("day.scored", today);
    // A rescue (every day while the streak lasts, not once per streak): once a losing streak reaches
    // rescue.afterLosses, the next day gets a rescue, as long as that day is still to come. Winning it multiplies that day's RP
    // (match.js rescueBoost); the step (1st, 2nd … rescue of the streak) comes from the streak length.
    // Offered only when the scoring would pay it (one rule, match.rescueToday — same season-only streak, rest
    // days skipped and never offered on a rest day), so a card never promises what the day can't pay.
    const next = addDays(ev.payload.day, 1), r = pool("rescue")[0];
    const given = getDb().prepare("SELECT 1 FROM quest_instances WHERE grp = 'rescue' AND start = ?").get(next);   // one per day
    if (r && ev.payload.result !== "win" && next >= today && !given && rescueToday(next)) start(`rescue:${next}`, r, { from: next, to: next, season: seasonFor(next).n });
    expire(today);
  } else if (!["day.ended", "week.ended", "month.ended"].includes(ev.type)) recomputeFor(ev.type, today);
}

export function wire({ pack = null } = {}) {
  PACK_ARG = pack; PACK = load(pack);
  const types = ["day.ended", "week.ended", "month.ended", "day.scored", "habit.changed", ...E.typesWhere((c) => c.measures)];
  E.subscribe("quests", [...new Set(types)], { apply });
  tx(() => ensure());
}
export function _reset() { PACK = { quests: new Map(), events: new Map() }; PACK_ARG = null; }
