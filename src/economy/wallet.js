// F32 wallet ( E-A): ONE ledger for XP, coins and gems. Every movement is a row; a ref is paid once per
// currency (UNIQUE), so a replayed event never pays twice. Balances are sums of the ledger, never loose counters.
// XP counts per season (the pass resets); coins and gems carry over.
import { getDb } from "../db.js";
import { localDate, now } from "../time.js";
import { seasonFor } from "../match.js";
import * as E from "../events.js";
import * as B from "../balance/index.js";

/** Spendable currencies from config (Balance economy.currencies); XP is the pass's own per-season counter. */
export const currencyDefs = () => (B.get("economy.currencies") || []).filter((c) => c && c.id);
export const currencies = () => ["xp", ...currencyDefs().map((c) => c.id)];
const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });

/** Balance: a spendable currency all time; xp for one season (default: today's). */
export function balance(cur, { season } = {}) {
  if (cur === "xp") { const s = season ?? seasonFor(localDate()).n; return getDb().prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_ledger WHERE cur = 'xp' AND season = ?").get(s).s; }
  return getDb().prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_ledger WHERE cur = ?").get(cur).s;
}
export const wallet = () => ({ ...Object.fromEntries(currencyDefs().map((c) => [c.id, balance(c.id)])), xp: balance("xp") });
export const paid = (cur, ref) => !!getDb().prepare("SELECT 1 FROM wallet_ledger WHERE cur = ? AND ref = ?").get(cur, String(ref));

/** Add (or with a negative amount, take) currency. Idempotent by ref: returns { duplicate: true } when already booked.
 * Taking below 0 is refused. Call inside the caller's transaction. */
export function book(cur, amount, { source, ref, note = null, day = localDate(), season } = {}) {
  if (!currencies().includes(cur)) throw err(`Unknown currency "${cur}".`);
  if (!source || ref == null) throw err("wallet: source and ref are required");
  amount = Math.round(Number(amount) || 0);
  if (!amount) return { amount: 0, skipped: true };
  if (paid(cur, ref)) return { duplicate: true };
  const s = season ?? seasonFor(day).n;
  if (amount < 0 && balance(cur, { season: s }) + amount < 0) throw err(`Not enough ${cur}: you have ${balance(cur, { season: s })}, this costs ${-amount}.`, "funds");
  getDb().prepare("INSERT INTO wallet_ledger (ts, day, season, cur, amount, source, ref, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(now(), day, s, cur, amount, source, String(ref), note);
  if (cur !== "xp") E.emit("economy", "wallet.changed", { cur, amount, source, ref: String(ref), balance: balance(cur) });
  return { amount, season: s };
}

export const history = (limit = 100) => getDb().prepare("SELECT * FROM wallet_ledger ORDER BY id DESC LIMIT ?").all(limit);
