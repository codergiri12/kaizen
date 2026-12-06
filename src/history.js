// Permanent ranked history. The daily-match engine (P1) writes one row per scored day; seasons are opened and
// closed with a snapshot of the rules in force, so any past season can be re-opened exactly as it was.
import { getDb } from "./db.js";
import { now } from "./time.js";
import { rankInfo, resetTo, stepOf, floorOf, STEPS } from "./rank.js";

export function openSeason({ n, name, start, end, startRp, rules }) {
  getDb().prepare("INSERT INTO rank_seasons (n, name, start, end, start_rp, rules, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(n, name, start, end, startRp, JSON.stringify(rules || {}), now());
}

/** Record one scored day. Each date is written once; scored days can never be changed or deleted (DB triggers). */
export function recordDay(season, d) {
  getDb().prepare(`INSERT INTO rank_days (date, season, day, rp_before, rp_after, delta, score, expected, result, rank_before, rank_after, items, scored_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(d.date, season, d.day, d.rpBefore, d.rpAfter, d.delta, d.score, d.expected, d.result, rankInfo(d.rpBefore).label, rankInfo(d.rpAfter).label, JSON.stringify(d.items), now());
}

/** Close a season: store its final and peak RP and where the next season starts (tiered reset). */
export function closeSeason(n) {
  const db = getDb();
  const rows = db.prepare("SELECT rp_after FROM rank_days WHERE season = ? ORDER BY day").all(n);
  const s = db.prepare("SELECT * FROM rank_seasons WHERE n = ?").get(n);
  const end = rows.length ? rows[rows.length - 1].rp_after : s.start_rp;
  const peak = Math.max(s.start_rp, ...rows.map((r) => r.rp_after));
  const resetRp = floorOf(resetTo(stepOf(end)));
  db.prepare("UPDATE rank_seasons SET end_rp = ?, peak_rp = ?, reset_to_rp = ?, closed_at = ? WHERE n = ?").run(end, peak, resetRp, now(), n);
  return { end, peak, resetRp };
}

export function listSeasons() {
  return getDb().prepare("SELECT * FROM rank_seasons ORDER BY n").all().map((s) => {
    const peak = s.peak_rp ?? Math.max(s.start_rp, getDb().prepare("SELECT MAX(rp_after) AS m FROM rank_days WHERE season = ?").get(s.n).m ?? 0);
    const p = rankInfo(peak);
    return { n: s.n, name: s.name, start: s.start, end: s.end, closed: !!s.closed_at, peak: p.label, tier: p.tier, div: p.div,
      final: s.end_rp != null ? rankInfo(s.end_rp).label : null, days: getDb().prepare("SELECT COUNT(*) AS c FROM rank_days WHERE season = ?").get(s.n).c };
  });
}

export function seasonDays(n) {
  return getDb().prepare("SELECT * FROM rank_days WHERE season = ? ORDER BY day").all(n).map((r) => {
    const date = new Date(r.date + "T12:00:00");
    return { day: r.day, date: r.date, label: date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }),
      live: false, result: r.result, score: r.score, expected: r.expected, delta: r.delta, projected: null,
      rpBefore: r.rp_before, rpAfter: r.rp_after, rankAfter: r.rank_after,
      rankUp: stepOf(r.rp_after) > stepOf(r.rp_before), rankDown: stepOf(r.rp_after) < stepOf(r.rp_before), items: JSON.parse(r.items) };
  });
}

export const seasonRow = (n) => getDb().prepare("SELECT * FROM rank_seasons WHERE n = ?").get(n);

/** The whole climb, every scored day of every season (the promo's up-and-down rank graph on Ranked): each day's
 * rank step before / after, so a season reset shows as the drop between one season's last day and the next one's first. */
export function journey() {
  const days = getDb().prepare("SELECT season, day, date, rp_before, rp_after, result FROM rank_days ORDER BY date").all()
    .map((r) => ({ season: r.season, day: r.day, date: r.date, before: stepOf(r.rp_before), after: stepOf(r.rp_after), result: r.result }));
  return { days, ladder: STEPS.map((x) => ({ tier: x.tier.name, div: x.div })) };
}
