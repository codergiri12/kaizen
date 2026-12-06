// F32 shop ( E-I): fixed prices (in one configured currency) from Balance economy.shop.offers, purchase limits per
// season or per Mon–Sun week, a purchase never overflows a hold cap (refused instead). A daily freebie rotates by day.
import { getDb, tx } from "../db.js";
import { localDate, now, dayEndText } from "../time.js";
import * as B from "../balance/index.js";
import * as E from "../events.js";
import { seasonFor } from "../match.js";
import { itemDefs } from "../effects.js";
import { book, balance, currencyDefs } from "./wallet.js";
import { grant, held, capOf } from "./grant.js";

const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mondayOf = (day) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
const FREE = "freebie";

export const offerDefs = () => B.get("economy.shop.offers") || [];
function boughtCount(o, day) {
  if (o.perWeek) return getDb().prepare("SELECT COUNT(*) AS c FROM shop_buys WHERE offer = ? AND day >= ? AND day <= ?").get(o.id, mondayOf(day), day).c;
  return getDb().prepare("SELECT COUNT(*) AS c FROM shop_buys WHERE offer = ? AND season = ?").get(o.id, seasonFor(day).n).c;
}
/** Every offer as the Shop shows it: price, limit left, whether it can be bought now and why not. */
export function offers(day = localDate()) {
  const defs = itemDefs();
  return offerDefs().map((o) => {
    const [cur, price] = Object.entries(o.price)[0], limit = o.perWeek ?? o.perSeason ?? null, used = boughtCount(o, day);
    const item = o.give.item ? defs[o.give.item] : null, full = item && held(o.give.item) + (o.give.n ?? 1) > capOf(o.give.item);
    const why = limit != null && used >= limit ? `${o.perWeek ? "This week's" : "This season's"} limit reached` : balance(cur) < price ? `Not enough ${cur}` : full ? `${item.name} is full` : null;
    return { id: o.id, give: o.give, cur, price, limit, per: o.perWeek ? "week" : o.perSeason ? "season" : null, left: limit == null ? null : Math.max(0, limit - used),
      plain: item?.plain || null, svg: item?.svg || currencyDefs().find((c) => o.give[c.id])?.svg || null, name: item ? `${item.name}${item.unit ? ` +${o.give.n}${item.unit}` : o.give.n > 1 ? ` ×${o.give.n}` : ""}` : o.give.drop ? `${o.give.drop} drop` : o.id, icon: item?.icon || (o.give.drop ? "drop" : currencyDefs().find((c) => o.give[c.id])?.icon || null), what: item?.what || "", canBuy: !why, why };
  });
}
export function buy(id, day = localDate()) {
  return tx(() => {
    const o = offerDefs().find((x) => x.id === id); if (!o) throw err(`No such offer "${id}".`, "missing");
    const v = offers(day).find((x) => x.id === id); if (!v.canBuy) throw err(v.why, "refused");
    const r = getDb().prepare("INSERT INTO shop_buys (ts, day, season, offer, price) VALUES (?, ?, ?, ?, ?)").run(now(), day, seasonFor(day).n, o.id, JSON.stringify(o.price));
    const ref = `shop:${Number(r.lastInsertRowid)}`;
    book(v.cur, -v.price, { source: "shop", ref: `${ref}:pay`, day, note: v.name });
    const got = grant(o.give, { source: "shop", ref, strict: true, day });
    E.emit("economy", "shop.bought", { offer: o.id, price: o.price, give: o.give });
    return { offer: o.id, paid: { [v.cur]: v.price }, got };
  });
}

// ---------- daily freebie ----------
const dayNo = (day) => Math.floor(new Date(day + "T12:00:00").getTime() / 864e5);
const mix = (x) => { let h = x * 2654435761 % 4294967296; h ^= h >>> 15; return Math.abs(h); };
/** Lucky day: one seeded day in every `lucky.every` days pays `lucky.give` instead of the usual freebie. */
export function isLucky(day) { const L = B.get("economy.shop.lucky"); if (!L?.every || !L.give) return false; const n = dayNo(day), w = Math.floor(n / L.every); return n % L.every === mix(w + 1) % L.every; }
const clean = (g) => g && Object.fromEntries(Object.entries(g).filter(([, v]) => v != null));
const freebieOf = (day) => { if (isLucky(day)) return clean(B.get("economy.shop.lucky").give); const list = B.get("economy.shop.freebie") || []; if (!list.length) return null; return list[dayNo(day) % list.length]; };
export const freebieTaken = (day = localDate()) => !!getDb().prepare("SELECT 1 FROM shop_buys WHERE offer = ? AND day = ?").get(FREE, day);
export const freebie = (day = localDate()) => ({ give: freebieOf(day), taken: freebieTaken(day), lucky: isLucky(day) });
export function takeFreebie(day = localDate()) {
  return tx(() => {
    const give = freebieOf(day); if (!give) throw err("No freebie today.", "missing");
    if (freebieTaken(day)) throw err(`Today's freebie is already taken. A new one comes at ${dayEndText()}.`, "done");
    getDb().prepare("INSERT INTO shop_buys (ts, day, season, offer, price) VALUES (?, ?, ?, ?, ?)").run(now(), day, seasonFor(day).n, FREE, "{}");
    const got = grant(give, { source: "freebie", ref: `freebie:${day}`, day });
    E.emit("economy", "shop.bought", { offer: FREE, price: {}, give });
    return { give, got };
  });
}
