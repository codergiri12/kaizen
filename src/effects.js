// Effects = ALGORITHMS (;). Items (Balance `items`) and game events
// (data/quests/*.json `events`) are data rows with an `effects` list; each entry names one algorithm below plus its numbers.
// An algorithm is self-contained and reusable by any item or event, alone or combined, and knows which module applies it:
//   owner habits  → what a habit-day COUNTS AS. On use / return it calls Habits.recheck directly (same transaction).
//   owner match   → how a day PAYS. Match reads it when it scores / draws today (nothing to call).
//   owner economy → XP. Economy reads it when it pays XP (nothing to call).
// A new item = a config row; a new algorithm = one entry here + its owner reading / applying it. Old names still read (OLD).
import { getDb, cached } from "./db.js";
import * as B from "./balance/index.js";
import * as H from "./habits.js";

/** The algorithms: what each does, who applies it, and (Habits-owned) what to re-judge on use / return. */
export const ALGORITHMS = {
  hold_habit:     { owner: "habits",  about: "one habit's miss counts as Min (streak, levels, quests, no miss RP)", recheck: "habit" },
  hold_day:       { owner: "habits",  about: "every habit not done that day counts as Min", recheck: "day" },
  pause_day:      { owner: ["habits", "match"], about: "the day is paused: nothing due (Habits), no result and 0 RP (Match)", recheck: "day" },
  lose_day:       { owner: "match",   about: "the day counts as a loss (can't be won)" },
  boost_pay:      { owner: "match",   about: "a habit (id / key / chain) or a Discipline pays ×x" },
  cut_loss:       { owner: "match",   about: "a lost day's RP cost is cut by the % spent" },
  waive_loss:     { owner: "match",   about: "a lost day costs no RP (still a loss)" },
  cancel_penalty: { owner: "match",   about: "removes one miss multiplier (e.g. missed again ×2) from a habit" },
  boost_boss:     { owner: "match",   about: "weekly bosses pay ×x" },
  boost_xp:       { owner: "economy", about: "XP earned that day ×x (capped extra per day)" },
  bank_xp:        { owner: "economy", about: "a stock of extra XP, added to every XP earned until it runs out (works by itself)" },
};
export const KINDS = Object.keys(ALGORITHMS);
/** Names before 4 Dec → algorithm names: saved settings and old data keep working. */
export const OLD = { gain_mult: "boost_pay", cancel_mod: "cancel_penalty", hold_streak: "hold_habit", floor_day: "waive_loss", boss_mult: "boost_boss",
  shield_pct: "cut_loss", rest_day: "pause_day", xp_mult: "boost_xp", xp_doubler: "bank_xp" };
const name = (k) => OLD[k] || k;
/** An item / event row's effects as a list with algorithm names. Old rows: a single `effect`; old hold_day { loss: true } = hold_day + lose_day. */
export function effectsOf(def) {
  const list = Array.isArray(def?.effects) ? def.effects : def?.effect ? [def.effect] : [];
  return list.flatMap((e) => { const k = name(e.kind), { loss, ...rest } = e;
    return k === "hold_day" && loss ? [{ ...rest, kind: k }, { kind: "lose_day" }] : [{ ...e, kind: k }]; });
}
/** Does this row have algorithm k? */
export const has = (def, k) => effectsOf(def).some((e) => e.kind === k);
export const itemDefs = () => Object.fromEntries(Object.entries(B.get("items") || {}).filter(([k]) => !k.startsWith("_")));
/** An item's tier look with its colour resolved (a rarity's colour unless it names its own): every page draws the same. */
export const lookOf = (d) => d?.look ? { ...d.look, color: d.look.color || (B.get("economy.drops.rarities") || []).find((r) => r.id === d.look.rarity)?.color || null } : null;

/** Every effect active on `day`: from items used on it and from events running on it (read once per database change). */
const dayCache = cached(() => new Map());
export function effectsOn(day) {
  const memo = dayCache(); if (memo.has(day)) return memo.get(day);
  const out = [], defs = itemDefs();
  for (const u of getDb().prepare("SELECT * FROM item_uses WHERE day = ? AND returned_at IS NULL").all(day)) {
    const d = defs[u.item]; if (!d) continue;
    for (const e of effectsOf(d)) out.push({ ...e, amount: u.amount, ...(u.habit_id ? { habitId: u.habit_id } : {}), source: { type: "item", id: u.item, name: d.name, use: u.id } });
  }
  for (const g of getDb().prepare("SELECT * FROM game_events WHERE start <= ? AND end >= ?").all(day, day))
    for (const e of effectsOf(JSON.parse(g.def))) out.push({ ...e, source: { type: "event", id: g.def_id, name: g.title } });
  const v = out.filter((e) => KINDS.includes(e.kind)); memo.set(day, v); return v;
}

/** Does effect e target this habit? Matched on the facts Habits hands over (id, key, chain, module): no habits-table read.
 * A habit named by key or chain key covers every step of its chain, so it follows level-ups. */
export const hits = (e, h) => e.habitId != null ? e.habitId === h.habitId || e.habitId === h.id
  : e.habit != null ? e.habit === h.key || e.habit === h.chain || (h.keys || []).includes(e.habit) : e.module ? e.module === h.module : false;
/** For one scored habit row (match): its pay multiplier (with tags) and the miss multipliers cancelled. */
export function forQuest(effs, q) {
  let x = 1; const mods = [], cancel = new Set(), why = [];
  for (const e of effs) {
    if (!hits(e, q)) continue;
    if (e.kind === "boost_pay") { x *= e.x; mods.push({ kind: e.mod || "boost", x: e.x, why: `${e.source.name}: pays ×${e.x}` }); }
    if (e.kind === "cancel_penalty") { cancel.add(e.mod); why.push(e.source.name); }
  }
  return { x, mods, cancel, why };
}
export function bossMult(effs) {
  let x = 1; const mods = [];
  for (const e of effs.filter((f) => f.kind === "boost_boss")) { x *= e.x; mods.push({ kind: e.mod || "event", x: e.x, why: `${e.source.name}: bosses pay ×${e.x}` }); }
  return { x, mods };
}
export const floors = (effs) => effs.find((e) => e.kind === "waive_loss") || null;
/** lose_day: the effect that makes the day a loss, or null. */
export const losesDay = (effs) => effs.find((e) => e.kind === "lose_day") || null;
/** cut_loss: the % of a lost day's RP cost cut on `day` (the sum spent that day). */
export const shieldPct = (effs) => effs.filter((e) => e.kind === "cut_loss").reduce((a, e) => a + (e.amount || 0), 0);

// ---------- the questions Habits asks (plugged in below: habits.js imports nothing from here) ----------
/** What holds this habit's miss on `day` (its name, for labels), or null: hold_habit on it, or hold_day. h = Habits' facts. */
/** Effect kinds that turn a miss into Min (the habit is "held"). */
export const HOLD_KINDS = ["hold_habit", "hold_day"];
export const held = (h, day) => { const e = effectsOn(day).find((x) => (x.kind === "hold_habit" && hits(x, h)) || x.kind === "hold_day"); return e ? e.source?.name || e.kind : null; };
/** pause_day on `day` (from an item or an event), or null. */
export const paused = (day) => effectsOn(day).find((e) => e.kind === "pause_day") || null;
export const isRestDay = (day) => !!paused(day);
/** Items whose effects pause a day (Rest day): the bag and the shop count / plan them. */
export const restItems = () => Object.entries(itemDefs()).filter(([, d]) => has(d, "pause_day")).map(([k]) => k);
export const restDays = () => { const ids = restItems(); return new Set(ids.length ? getDb().prepare(`SELECT day FROM item_uses WHERE returned_at IS NULL AND item IN (${ids.map(() => "?").join(",")})`).all(...ids).map((r) => r.day) : []); };
/** Kept for callers from before the stamp cache: effects are re-read whenever the database changes, so nothing to drop. */
export const restChanged = () => {};
H.plug({ held, paused });   // items / events → Habits, once, whatever else is switched on (Rest days work with quests off too)

/** Run the algorithms of one use (or its undo): Habits-owned ones re-judge the day / habit at once, in the caller's
 * transaction; Match / Economy ones need no call (they read effects when they compute). */
export function applyUse({ def, day, habitId = null, source }) {
  for (const e of effectsOf(def)) {
    const a = ALGORITHMS[e.kind]; if (!a?.recheck) continue;
    H.recheck(day, a.recheck === "habit" ? habitId : null, source);
  }
}
