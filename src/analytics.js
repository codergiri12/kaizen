// Analytics: Profile = all time (year heatmap), each Discipline page = any month (RP per day, calendar,
// month overview). Built only from scored days (rank_days, permanent), across seasons, so every Discipline gets it the same way.
import { getDb } from "./db.js";
import { localDate } from "./time.js";

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };
const days = (from, to) => getDb().prepare("SELECT date, items FROM rank_days WHERE date >= ? AND date <= ? ORDER BY date").all(from, to)
  .map((r) => ({ date: r.date, items: JSON.parse(r.items) }));
/** A Discipline's day, the same rule as Power: bad = a miss, bypass or Min-heavy; good = it had something done; rest = nothing of it. */
export function dayResult(items, module) {
  const mine = items.filter((i) => i.module === module);
  if (!mine.length) return "rest";
  return mine.some((i) => i.kind === "bypass" || i.kind === "minheavy" || (i.kind === "missed" && i.amount < 0)) ? "bad" : "good";
}
/** One name per quest or habit, without the day's extras: "Pages read (0/5)" → "Pages read", "Wake · Min" → "Wake". */
export const baseLabel = (l) => String(l).replace(/ · (Over|Min)$/, "").replace(/^(Comeback|Special quest): /, "").replace(/\s*\([^)]*\)\s*$/, "").trim();

/** Last 365 days for one Discipline: result per date (null = not played). */
export function yearHeat(module, today = localDate()) {
  const from = addDays(today, -364), map = new Map(days(from, addDays(today, -1)).map((d) => [d.date, d]));
  const out = [];
  for (let d = from; d < today; d = addDays(d, 1)) { const x = map.get(d); out.push({ date: d, r: x ? dayResult(x.items, module) : null, net: x ? x.items.filter((i) => i.module === module).reduce((a, i) => a + i.amount, 0) : 0 }); }
  return { from, to: addDays(today, -1), days: out };
}

/** One month for one Discipline: RP per day, calendar results, and an overview of every quest/habit (worst first). */
export function monthView(module, month = localDate().slice(0, 7), today = localDate()) {
  const first = getDb().prepare("SELECT MIN(date) AS d FROM rank_days").get().d;
  const start = `${month}-01`, d0 = new Date(start + "T12:00:00"), end = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
  const map = new Map(days(start, end).map((d) => [d.date, d]));
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const x = map.get(d), mine = x ? x.items.filter((i) => i.module === module) : [];
    out.push({ date: d, played: !!x, today: d === today, future: d > today, r: x ? dayResult(x.items, module) : null, net: mine.reduce((a, i) => a + i.amount, 0),
      items: mine.map((i) => ({ kind: i.kind, outcome: i.outcome, label: i.label, amount: i.amount })) });
  }
  const by = new Map();
  for (const day of out) for (const i of day.items) {
    if (["rest", "minheavy", "gate", "void"].includes(i.kind)) continue;
    const k = baseLabel(i.label), o = by.get(k) || { label: k, full: 0, min: 0, zero: 0, bonus: 0, gained: 0, lost: 0, days: 0 };
    if (i.kind === "done") o.full++; else if (i.kind === "min") o.min++; else if (i.kind === "missed") o.zero++; else if (i.kind === "bonus" || i.kind === "boss") o.bonus++;
    if (i.kind !== "bonus" && i.kind !== "boss") o.days++;
    if (i.amount > 0) o.gained += i.amount; else o.lost += i.amount;
    by.set(k, o);
  }
  const overview = [...by.values()].filter((o) => o.days || o.bonus).sort((a, b) => a.lost - b.lost || b.zero - a.zero || a.label.localeCompare(b.label));
  const played = out.filter((d) => d.played);
  const m = (k) => { const x = new Date(start + "T12:00:00"); x.setMonth(x.getMonth() + k); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };
  return {
    module, month, label: d0.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    prev: first && m(-1) >= first.slice(0, 7) ? m(-1) : null, next: m(1) <= today.slice(0, 7) ? m(1) : null,
    days: out, overview,
    totals: { played: played.length, good: played.filter((d) => d.r === "good").length, bad: played.filter((d) => d.r === "bad").length,
      net: played.reduce((a, d) => a + d.net, 0), gained: overview.reduce((a, o) => a + o.gained, 0), lost: overview.reduce((a, o) => a + o.lost, 0) },
  };
}
