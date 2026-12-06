// F32 drops ( E-F): step 1 a rarity from economy.drops.odds (at least the drop's minimum: lower
// rarities are removed and the rest re-weighted), step 2 a prize from that rarity's table by weight. Decided on the server
// at the first open and stored: opening again returns the same result (no re-roll by refresh). Never empty.
import { getDb, tx } from "../db.js";
import { now } from "../time.js";
import * as B from "../balance/index.js";
import * as E from "../events.js";
import { grant, rarities } from "./grant.js";

const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });
let RNG = Math.random;
/** Tests / simulator: a seeded random source (null = Math.random). */
export const _setRandom = (f) => { RNG = f || Math.random; };

const pick = (entries) => {                 // [[value, weight]] → value
  const total = entries.reduce((a, [, w]) => a + Math.max(0, w), 0); if (!(total > 0)) return entries[0]?.[0];
  let x = RNG() * total; for (const [v, w] of entries) { x -= Math.max(0, w); if (x < 0) return v; } return entries[entries.length - 1][0];
};
/** Step 1: a rarity at least `min`. */
export function rollRarity(min) {
  const ids = rarities(), from = Math.max(0, ids.indexOf(min)), odds = B.get("economy.drops.odds") || {};
  return pick(ids.slice(from).map((id) => [id, odds[id] ?? 0])) || ids[from];
}
/** Step 2: a prize (a give) from that rarity's table. */
export function rollPrize(rarity) {
  const t = B.get(`economy.drops.tables.${rarity}`) || [];
  if (!t.length) throw err(`Drop table "${rarity}" is empty (Balance economy.drops.tables).`);
  return pick(t.map((row) => [row.give, row.w ?? 1]));
}
export const rarityInfo = (id) => (B.get("economy.drops.rarities") || []).find((r) => r.id === id) || { id, name: id, color: "#fff" };

export const unopened = (season) => getDb().prepare(`SELECT * FROM drops WHERE opened_at IS NULL${season != null ? " AND season = ?" : ""} ORDER BY id`).all(...(season != null ? [season] : []));
const row = (id) => getDb().prepare("SELECT * FROM drops WHERE id = ?").get(Number(id));
const view = (d) => ({ id: d.id, min: d.min, source: d.source, rarity: d.rarity, rarityName: d.rarity ? rarityInfo(d.rarity).name : null, color: d.rarity ? rarityInfo(d.rarity).color : null, prize: d.prize ? JSON.parse(d.prize) : null, opened: !!d.opened_at });

/** Open a drop (idempotent: an opened drop returns its stored result). Runs in its own transaction unless nested. */
export function open(id) {
  return tx(() => {
    const d = row(id); if (!d) throw err("No such drop.", "missing");
    if (d.opened_at) return { ...view(d), again: true };
    const rarity = rollRarity(d.min || rarities()[0]), give = rollPrize(rarity);
    const got = grant(give, { source: "drop", ref: `drop:${d.id}`, rarity });
    const prize = { give, got };
    getDb().prepare("UPDATE drops SET rarity = ?, prize = ?, opened_at = ? WHERE id = ?").run(rarity, JSON.stringify(prize), now(), d.id);
    E.emit("economy", "drop.opened", { id: d.id, rarity, give, source: d.source });
    return view(row(d.id));
  });
}
