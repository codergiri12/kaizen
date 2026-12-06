import * as B from "./balance/index.js";
// Discipline Power (0–100): how strong you are in ONE discipline right now. HARSH by design:
// a perfect month only reaches Adept; Grandmaster needs ~6 near-perfect months; one slip a week keeps you near Novice.
//  • good day: +1 (days 1–9 of a streak), +2 (10–19), +3 (20+), shrinking as you near the top (× (1 − power/110))
//  • bad day:  −4, then −9, −14, −20 for each bad day in a row
//  • rest day: no change · each new season keeps 80%
// Every Power number (gains, losses, season keep, level thresholds, badge colours) comes from the Balance module (src/balance → power).
const P = () => B.get("power");
export const POWER = {
  gain: (streak, power) => { const p = P(); return p.gainSteps[Math.min(p.gainSteps.length - 1, Math.floor(streak / p.gainStreakEvery))] * (1 - power / p.gainDamp); },
  loss: (slump) => { const l = P().losses; return l[Math.min(slump, l.length) - 1]; },
  get seasonKeep() { return P().seasonKeep; },
};
export const LEVELS = B.get("power.levels");
export const levelOf = (p) => LEVELS.find(([min]) => p >= min)[1];
// Power badges: one badge per Power level, Novice = 1 … Grandmaster = 6.
export const badgeOf = (p) => { const n = LEVELS.length - LEVELS.findIndex(([min]) => p >= min), b = P().badges || []; return { n, colors: b[Math.min(n, b.length) - 1] || null }; };

/** days: [{ day, result: "good" | "bad" | "rest", seasonStart? }] → series with power after each day. */
export function powerSeries(days, start = 0) {
  let p = start, streak = 0, slump = 0;
  return days.map((d) => {
    if (d.seasonStart) p = p * POWER.seasonKeep;
    let delta = 0;
    if (d.result === "good") { streak++; slump = 0; delta = POWER.gain(streak, p); }
    else if (d.result === "bad") { slump++; streak = 0; delta = -POWER.loss(slump); }
    p = Math.max(0, Math.min(100, p + delta));
    return { ...d, delta: Math.round(delta * 10) / 10, power: Math.round(p), streak, slump };
  });
}

/** Power a season starts with ("keep 80%"): every earlier REAL season played in order, each starting at
 * seasonKeep × where the one before ended. `seasons` = [[days of season 1], [days of season 2], …] (oldest first). */
export function carriedPower(seasons) {
  let p = 0;
  for (const days of seasons) { const s = powerSeries(days, p * POWER.seasonKeep); if (s.length) p = s[s.length - 1].power; else p *= POWER.seasonKeep; }
  return seasons.length ? p * POWER.seasonKeep : 0;
}
export function powerView(id, name, days, start = 0) {
  const s = powerSeries(days, start);
  const last = s[s.length - 1] || { power: Math.round(start), streak: 0, slump: 0 };
  const weekAgo = s[Math.max(0, s.length - 8)]?.power ?? Math.round(start);
  return { id, name, active: true, power: last.power, level: levelOf(last.power), badge: badgeOf(last.power), change7: last.power - weekAgo,
    streak: last.streak, slump: last.slump, series: s.map((x) => ({ day: x.day, power: x.power, result: x.result })) };
}
