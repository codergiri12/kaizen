// The Bag (F32 E-G, E-H; was F28 v1 rewards). Items are data (Balance `items`), held in `inventory`
// (a % charge for unit "%" items), and EVERY use is by hand: an item_uses row that src/effects.js turns into scoring
// effects. Rules by target, all numbers from the item's config; what an item DOES is its `effects` list (algorithms, effects.js):
//   day   (Shield → cut_loss): spend any amount ≤ held, at most maxPerDay in total per day, on today
//   habit (Booster → boost_pay, Streak shield → hold_habit): one habit, today; cooldownDays = that habit (chain) can't get it again for N days
//   plan  (Rest day → pause_day): a future day ≥ minDaysAhead, one per day, at most perSeason per season
// Using / returning runs the item's algorithms DIRECTLY in the same transaction (effects.applyUse: Habits re-judges the day at
// once; all or nothing), then writes item.used / item.returned as the RECORD (the full fact; nobody has to listen).
// A use can be returned until its day is scored (a planned day: until it starts).
// Quests no longer pay RP or items (F32 R6): their XP comes from src/economy/xp.js. The quest.completed subscriber below only
// keeps the reward history row (the chest shows the XP from the wallet ledger).
import { getDb, tx } from "./db.js";
import * as E from "./events.js";
import * as H from "./habits.js";
import { localDate, now } from "./time.js";
import { itemDefs, effectsOf, isRestDay, applyUse, KINDS, has } from "./effects.js";
import { addItem, held, capOf } from "./economy/grant.js";
// A returned / refunded item comes back only up to its hold cap (spend at the cap, refill, win → above the cap).
const giveBack = (item, n) => { const k = Math.min(n, Math.max(0, capOf(item) - held(item))); if (k > 0) addItem(item, k); return k; };
import { seasonFor } from "./match.js";

const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });
const scored = (day) => !!getDb().prepare("SELECT 1 FROM rank_days WHERE date = ?").get(day);
const pad = (n) => String(n).padStart(2, "0");
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function inventory() {
  const out = Object.fromEntries(Object.keys(itemDefs()).map((k) => [k, 0]));
  for (const r of getDb().prepare("SELECT item, qty FROM inventory").all()) out[r.item] = r.qty;
  return out;
}
export const ledger = () => getDb().prepare("SELECT * FROM reward_ledger ORDER BY id").all().map((r) => ({ ...r, items: JSON.parse(r.items) }));
// Habit titles / chains come from Habits (never its table:).
const withHabit = (u) => ({ ...u, habit: u.habit_id ? H.get(u.habit_id)?.title ?? null : null });
export const usesOn = (day) => getDb().prepare("SELECT * FROM item_uses WHERE day = ? AND returned_at IS NULL ORDER BY id").all(day).map(withHabit);
const usesOf = (item) => getDb().prepare("SELECT * FROM item_uses WHERE item = ? AND returned_at IS NULL ORDER BY day").all(item).map(withHabit);

/** History row for a completed quest (no RP, no items since F32). */
function pay(ev) {
  const p = ev.payload;
  if (getDb().prepare("SELECT 1 FROM reward_ledger WHERE quest_id = ?").get(p.questId)) return;
  const day = localDate();
  getDb().prepare("INSERT INTO reward_ledger (quest_id, day, season, rp, items, title, created_at) VALUES (?, ?, ?, 0, '{}', ?, ?)").run(p.questId, day, p.season, p.title, now());
  E.emit("rewards", "reward.paid", { questId: p.questId, title: p.title, day, rp: 0, items: {} });
}

/** Does a tiered habit item fit habit h? By the habit's gain or miss weight (def.fits = { by, levels }). */
export const fits = (def, h) => !def.fits || def.fits.levels.includes(h[def.fits.by]);
/** Booster-style cooldown: the last day this item was used on any step of this habit's chain (null = never). */
function lastOnChain(item, h) {
  const days = usesOf(item).filter((u) => { const x = u.habit_id ? H.get(u.habit_id) : null; return x && x.module === h.module && x.chain === h.chain; }).map((u) => u.day);
  return days.length ? days.sort().at(-1) : null;
}
/** Planned rest days and how many this season allows. */
export function restPlan(item, day = localDate()) {
  const d = itemDefs()[item] || {}, s = seasonFor(day).n;
  const uses = usesOf(item), inSeason = uses.filter((u) => seasonFor(u.day).n === s);
  return { planned: uses.filter((u) => u.day >= day).map((u) => ({ id: u.id, day: u.day })), usedThisSeason: inSeason.length, perSeason: d.perSeason ?? null, minDaysAhead: d.minDaysAhead ?? 1 };
}

/** Use an item BY HAND. opts: habitId (habit items), amount (a % item), day (planned items). */
export function use(item, { habitId = null, amount = null, day: planDay = null, client = "app" } = {}) {
  const def = itemDefs()[item];
  if (!def) throw err(`Unknown item "${item}".`, "missing");
  if (def.target === "auto") throw err(`${def.name} works by itself: nothing to use.`, "refused");
  const unknown = effectsOf(def).filter((e) => !KINDS.includes(e.kind)).map((e) => e.kind);
  if (unknown.length) throw err(`${def.name} names an unknown effect (${unknown.join(", ")}): see the algorithms in src/effects.js.`, "bad");
  const today = localDate();
  let day = today, hid = null, n = 1;
  if (def.target === "plan") {
    if (!planDay) throw err(`Pick a day for the ${def.name}.`);
    if (!/^\d{4}-\d\d-\d\d$/.test(planDay) || Number.isNaN(new Date(planDay + "T12:00:00").getTime())) throw err(`“${planDay}” isn't a date (YYYY-MM-DD).`);
    const ahead = def.minDaysAhead ?? 1;
    if (planDay < addDays(today, ahead)) throw err(`A ${def.name} must be planned at least ${ahead} day${ahead === 1 ? "" : "s"} ahead (never today or a past day).`, "refused");
    day = planDay;
    if (usesOf(item).some((u) => u.day === day)) throw err(`${day} is already a ${def.name}.`, "refused");
    const p = restPlan(item, day);
    if (p.perSeason != null && p.usedThisSeason >= p.perSeason) throw err(`Only ${p.perSeason} ${def.name}s a season.`, "refused");
  } else if (scored(today)) throw err(`${today} is already scored.`, "locked");
  if (def.target === "habit") {
    if (!habitId) throw err(`Pick a habit for the ${def.name}.`);
    const h = H.get(Number(habitId)); if (!h || !h.active) throw err("No such habit.", "missing");
    hid = h.id;
    // Review an item on a habit that isn't due today (or a hold on one already done) would be wasted.
    if (!H.isDue(h, today)) throw err(`${h.title} isn't due today: the ${def.name} would do nothing.`, "refused");
    if (has(def, "hold_habit") && H.logOn(h.id, today)) throw err(`${h.title} is already done today: no need for a ${def.name}.`, "refused");
    // Tiers: a habit item works only on habits of its weight (by the habit's gain or miss weight).
    if (def.fits && !fits(def, h)) throw err(`${def.name} only works on habits with ${def.fits.by} weight ${def.fits.levels.join("/")} (${h.title} is ${h[def.fits.by] || "unset"}).`, "refused");
    if (usesOn(today).some((u) => u.item === item && u.habit_id === hid)) throw err(`${h.title} already has a ${def.name} today.`, "refused");
    if (def.cooldownDays) { const last = lastOnChain(item, h); if (last && addDays(last, def.cooldownDays) > today) throw err(`${h.title} had a ${def.name} on ${last}: again from ${addDays(last, def.cooldownDays)}.`, "cooldown"); }
  }
  if (def.target === "day" && def.unit !== "%") {
    if (isRestDay(today)) throw err(`Today is a rest day: it doesn't count, so the ${def.name} would do nothing.`, "refused");
    if (usesOn(today).some((u) => u.item === item)) throw err(`${def.name} is already on today (one a day).`, "refused");
  }
  if (def.unit === "%") {
    n = Math.round(Number(amount));
    if (!(n >= 1)) throw err(`How much ${def.name} to use? (in %)`);
    const max = def.maxPerDay ?? Infinity, spent = usesOn(today).filter((u) => u.item === item).reduce((a, u) => a + u.amount, 0);
    if (spent + n > max) throw err(`At most ${max}% of ${def.name} a day (${spent}% used today, ${max - spent}% left).`, "refused");
  }
  return tx(() => {
    if (held(item) < n) throw err(`Not enough: you have ${held(item)}${def.unit || ""} ${def.name}.`, "empty");
    getDb().prepare("UPDATE inventory SET qty = qty - ? WHERE item = ?").run(n, item);
    const r = getDb().prepare("INSERT INTO item_uses (item, day, habit_id, used_at, amount) VALUES (?, ?, ?, ?, ?)").run(item, day, hid, now(), n);
    const id = Number(r.lastInsertRowid);
    applyUse({ def, day, habitId: hid, source: { type: "item", id: item } });   // its algorithms, directly (Habits re-judges now)
    E.emit("rewards", "item.used", record(id, item, def, day, hid, n, client));
    return { id, item, day, habitId: hid, amount: n };
  });
}
/** Take a use back: until its day is scored; a planned day only until it starts. The item returns to stock. */
export function returnUse(id, { client = "app" } = {}) {
  const u = getDb().prepare("SELECT * FROM item_uses WHERE id = ?").get(Number(id));
  if (!u || u.returned_at) throw err("Nothing to return.", "missing");
  const def = itemDefs()[u.item] || {};
  if (def.target === "plan" && u.day <= localDate()) throw err(`${u.day} has started: the ${def.name || u.item} can't be cancelled now.`, "locked");
  if (scored(u.day)) throw err(`${u.day} is already scored: the item was spent.`, "locked");
  if (def.target !== "plan" && u.day < localDate()) throw err(`${u.day} has ended: the item was spent (a day is final at the day end).`, "locked");   // 
  return tx(() => {
    getDb().prepare("UPDATE item_uses SET returned_at = ? WHERE id = ?").run(now(), u.id);
    giveBack(u.item, u.amount || 1);
    applyUse({ def, day: u.day, habitId: u.habit_id, source: { type: "item", id: u.item } });   // undo: re-judge without it
    E.emit("rewards", "item.returned", record(u.id, u.item, def, u.day, u.habit_id, u.amount || 1, client));
    return { ok: true };
  });
}

/** Use an item as the app does: a loss-cut item (cut_loss, the Shield) can't be used while today is winning. */
export async function useNow(item, opts = {}) {
  const def = itemDefs()[item];
  if (def && has(def, "cut_loss")) {
    const { liveToday } = await import("./match.js");
    if ((await liveToday())?.result === "win") throw err(`Today is winning right now: no ${def.name} needed (it only cuts a LOST day's cost).`, "refused");
  }
  return use(item, opts);
}
/** A day that ends WON gets its loss-cut items back ("refund if it's won"): they only matter on a lost day. */
function refundWon(ev) {
  if (ev.payload.result !== "win") return;
  const day = ev.payload.day, defs = itemDefs();
  for (const u of getDb().prepare("SELECT * FROM item_uses WHERE day = ? AND returned_at IS NULL").all(day)) {
    const def = defs[u.item]; if (!def || !has(def, "cut_loss")) continue;
    getDb().prepare("UPDATE item_uses SET returned_at = ? WHERE id = ?").run(now(), u.id);
    giveBack(u.item, u.amount || 1);
    E.emit("rewards", "item.returned", { ...record(u.id, u.item, def, day, u.habit_id, u.amount || 1, null), source: { type: "system", id: "won-day" }, reason: "won" });
  }
}
/** The full fact of a use (the record): what, which effects, on what, how much, what's left, and who did it (source). */
function record(id, item, def, day, habitId, amount, client) {
  return { id, item, name: def.name, day, habitId, amount, left: held(item),
    effects: effectsOf(def), target: { type: def.target, ...(habitId ? { habitId } : {}), day }, source: { type: "user", id: client } };
}

export function wire() {
  E.subscribe("shield-refund", ["day.scored"], { apply: refundWon });
  E.subscribe("rewards", ["quest.completed"], { apply: pay });
}
/** Tests / sandbox only: put items in stock (no cap). */
export function _grant(item, n = 1) { tx(() => addItem(item, n)); }
