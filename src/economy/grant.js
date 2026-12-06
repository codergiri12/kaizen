// F32: the ONE way anything is given (pass levels, drops, shop, freebie): currencies · items (with hold caps) · drops.
// A give is data: { <currency id>?: n, item?, n?, drop? } (any mix; currencies = Balance economy.currencies). Above an item's cap the overflow turns into a currency by the
// rarity it came from (economy.overflowValue × units × item.overflowEach, paid in economy.overflowTo), never RP (E-H). Idempotent through refs.
import { getDb } from "../db.js";
import { localDate, now } from "../time.js";
import * as B from "../balance/index.js";
import { itemDefs } from "../effects.js";
import { book, currencyDefs } from "./wallet.js";
import { seasonFor } from "../match.js";

const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });
export const held = (item) => getDb().prepare("SELECT qty FROM inventory WHERE item = ?").get(item)?.qty || 0;
export const capOf = (item) => itemDefs()[item]?.cap ?? Infinity;
export function addItem(item, n) {
  getDb().prepare("INSERT INTO inventory (item, qty) VALUES (?, ?) ON CONFLICT(item) DO UPDATE SET qty = qty + excluded.qty").run(item, n);
}
export const rarities = () => (B.get("economy.drops.rarities") || []).map((r) => r.id);
export const lowest = () => rarities()[0];

/** Give `give` once for `ref`. strict = refuse (instead of converting) what doesn't fit under the cap (purchases).
 * Returns what was received: [{ kind: currency|item|drop, id?, n, min?, overflow? }]. Call inside a transaction. */
export function grant(give, { source, ref, rarity = lowest(), strict = false, day = localDate(), season = seasonFor(day).n } = {}) {
  const out = [], defs = itemDefs();
  for (const { id: cur } of currencyDefs()) if (give[cur]) { const r = book(cur, give[cur], { source, ref: `${ref}:${cur}`, day, season }); if (!r.duplicate) out.push({ kind: "currency", id: cur, n: give[cur] }); }
  if (give.item) {
    const id = give.item, n = Math.max(1, Math.round(give.n ?? 1)), d = defs[id];
    if (!d) throw err(`Unknown item "${id}" (add it to Balance items).`, "missing");
    const room = Math.max(0, capOf(id) - held(id)), keep = Math.min(n, room), over = n - keep;
    if (over > 0 && strict) throw err(`Your ${d.name} is full (${held(id)}${d.unit || ""} / ${capOf(id)}${d.unit || ""}).`, "cap");
    if (!getDb().prepare("SELECT 1 FROM wallet_ledger WHERE cur = 'item' AND ref = ?").get(`${ref}:item`)) {
      if (keep > 0) addItem(id, keep);
      // The item part is booked as a marker row (cur 'item', 0) so a replay never adds the item twice.
      getDb().prepare("INSERT OR IGNORE INTO wallet_ledger (ts, day, season, cur, amount, source, ref, note) VALUES (?, ?, ?, 'item', 0, ?, ?, ?)").run(now(), day, season, source, `${ref}:item`, `${id} ×${n}`);
      let amount = 0; const to = B.get("economy.overflowTo");
      if (over > 0 && to) { amount = Math.round((B.get(`economy.overflowValue.${rarity}`) ?? 0) * over * (d.overflowEach ?? 1)); if (amount) book(to, amount, { source: "overflow", ref: `${ref}:overflow`, note: `${d.name} full: ${over}${d.unit || ""} → ${to}`, day }); }
      out.push({ kind: "item", id, n: keep, ...(over > 0 ? { overflow: { n: over, cur: to, amount } } : {}) });
    }
  }
  if (give.drop) {
    const r = getDb().prepare("INSERT OR IGNORE INTO drops (season, source, ref, min, created_at) VALUES (?, ?, ?, ?, ?)").run(season, source, `${ref}:drop`, give.drop, now());
    if (r.changes) out.push({ kind: "drop", id: Number(r.lastInsertRowid), min: give.drop });
  }
  return out;
}
