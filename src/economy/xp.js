// F32 XP ( E-B, E-C). XP comes ONLY from published events listed in Balance economy.xp.sources
// (event type → amount rule). Shipped: quest.completed (by effort) and boss.beaten. A new source (daily play…) is a config
// row; the subscriber listens to whatever the config names. Double XP = the algorithm boost_xp on that day (capped extra).
import { getDb } from "../db.js";
import { localDate } from "../time.js";
import * as B from "../balance/index.js";
import * as E from "../events.js";
import { seasonFor } from "../match.js";
import { effectsOn, itemDefs, has } from "../effects.js";
import { book, balance } from "./wallet.js";
import { levelOf } from "./pass.js";

export const sources = () => Object.fromEntries(Object.entries(B.get("economy.xp.sources") || {}).filter(([k]) => !k.startsWith("_")));
const tableOf = (t) => (typeof t === "string" ? B.get(t) || {} : t || {});

/** The XP a rule gives for one event payload (null = this event doesn't qualify). */
export function amountFor(rule, payload) {
  if (rule.when) for (const [k, v] of Object.entries(rule.when)) if ((Array.isArray(v) ? !v.includes(payload[k]) : payload[k] !== v)) return null;
  if (rule.unless) for (const [k, v] of Object.entries(rule.unless)) if ((Array.isArray(v) ? v.includes(payload[k]) : payload[k] === v)) return null;   // e.g. rescue quests pay RP, not XP
  const a = rule.amount;
  if (typeof a === "number") return a;
  if (a?.config) return Number(B.get(a.config)) || 0;
  if (a?.field) { const v = tableOf(a.table)[payload[a.field]]; return Number(v ?? a.fallback ?? 0) || 0; }
  return 0;
}
/** Double XP: the multiplier on `day` from live effects (events), and the extra already given that day. */
function boost(day, base, season) {
  const x = effectsOn(day).filter((e) => e.kind === "boost_xp").reduce((m, e) => m * (e.x || 1), 1);
  if (x <= 1) return 0;
  const cap = B.get("economy.xp.eventExtraCapPerDay") ?? Infinity;
  const given = getDb().prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_ledger WHERE cur = 'xp' AND day = ? AND season = ? AND source = 'event'").get(day, season).s;
  return Math.max(0, Math.min(Math.round(base * (x - 1)), cap - given));
}

/** Pay XP for one event (idempotent by ref). */
export function earn(ev) {
  const rule = sources()[ev.type]; if (!rule) return null;
  const p = ev.payload || {}, amount = amountFor(rule, p); if (!amount) return null;
  const day = p.day || localDate(), season = p.season ?? seasonFor(day).n;
  const key = Array.isArray(rule.ref) ? rule.ref.map((k) => p[k]).join(":") : p[rule.ref || "id"], ref = `${ev.type}:${key ?? ev.id}`;   // ref: one payload field or several (e.g. habitId + day)
  const before = levelOf(balance("xp", { season })).level;
  const r = book("xp", amount, { source: ev.type, ref, day, season, note: p.title || null });
  if (r.duplicate) return null;
  const extra = boost(day, amount, season);
  if (extra) book("xp", extra, { source: "event", ref: `${ref}:boost`, day, season, note: "Double XP" });
  const doubled = doubler(amount + extra, { ref, day, season });
  const after = levelOf(balance("xp", { season })).level;
  E.emit("economy", "xp.earned", { source: ev.type, ref, amount: amount + extra + doubled, extra, doubled, season, day, title: p.title || null });
  for (let n = before + 1; n <= after; n++) E.emit("economy", "pass.level", { season, level: n }, "auto", { key: `${season}:${n}` });
  return { amount, extra, doubled };
}
/** XP doubler (; his one automatic item): held as a balance (items with the algorithm bank_xp). On every XP
 * payment, min(XP earned incl. a Double XP event's extra, doubler held) is added on top and used up. Once per ref. */
function doubler(earned, { ref, day, season }) {
  let left = earned, used = 0;
  for (const [id, d] of Object.entries(itemDefs())) {
    if (!has(d, "bank_xp") || left <= 0) continue;
    const held = getDb().prepare("SELECT qty FROM inventory WHERE item = ?").get(id)?.qty || 0, n = Math.min(left, held);
    if (n <= 0) continue;
    const r = book("xp", n, { source: "doubler", ref: `${ref}:doubler:${id}`, day, season, note: `${d.name}: +${n}` });
    if (r.duplicate) continue;
    getDb().prepare("UPDATE inventory SET qty = qty - ? WHERE item = ?").run(n, id);
    left -= n; used += n;
  }
  return used;
}

export function wire() {
  const types = Object.keys(sources()); if (!types.length) return;
  E.subscribe("xp", types, { apply: earn });
}
