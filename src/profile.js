// Player profile: identity, rank, discipline power, achievements (game-wide + every discipline), season history.
// Everything here is REAL: achievements and stats come from scored days and each Discipline's own data (src/achievements.js).
import { getDb, setting } from "./db.js";
import { localDate } from "./time.js";
import { listSeasons } from "./history.js";
import { context, evaluate, goodSeries } from "./achievements.js";
import { yearHeat } from "./analytics.js";
import { rankView, rankInfo, stepLabel } from "./rank.js";
import { LEVELS, badgeOf } from "./power.js";
import { registry, roadmap } from "./disciplines.js";

// Game-wide (ranked) achievements — every rarity, like every discipline.
export const RANKED_ACHIEVEMENTS = [
  { key: "first-win", title: "First Win", desc: "Win your first daily match.", rarity: "common", goal: { metric: "wins", target: 1 } },
  { key: "hot-streak", title: "Hot Streak", desc: "Win 3 days in a row.", rarity: "common", goal: { metric: "win_streak", target: 3 } },
  { key: "perfect-week", title: "Perfect Week", desc: "Win 7 days in a row.", rarity: "rare", goal: { metric: "win_streak", target: 7 } },
  { key: "reach-gold", title: "Gold Standard", desc: "Reach Gold in any season.", rarity: "rare", goal: { metric: "peak_step", target: 6 } },
  { key: "boss-slayer", title: "Boss Slayer", desc: "Beat 4 weekly bosses.", rarity: "rare", goal: { metric: "bosses", target: 4 } },
  { key: "reach-diamond", title: "Diamond Mind", desc: "Reach Diamond in any season.", rarity: "epic", goal: { metric: "peak_step", target: 9 } },
  { key: "climber", title: "Climber", desc: "Climb 10 steps within one season.", rarity: "epic", goal: { metric: "season_climb", target: 10 } },
  { key: "reach-pro", title: "Pro", desc: "Reach Pro.", rarity: "legendary", goal: { metric: "peak_step", target: 21 } },
  { key: "year-of-kaizen", title: "Year of Kaizen", desc: "Finish 11 of the 12 seasons of 2027 at Gold or higher.", rarity: "legendary", goal: { metric: "seasons_gold_plus_2027", target: 11, window: 12 } },
  { key: "pro-dynasty", title: "Pro Dynasty", desc: "Reach Pro in 6 seasons of 2027.", rarity: "ascended", goal: { metric: "pro_seasons_2027", target: 6 } },
  // Kaizen 2.0 ladder (Body · Mind · Home): levels are earned with steady weeks, so every one of these is slow by design.
  { key: "first-rung", title: "First Rung", desc: "Reach habit Level 2.", rarity: "common", goal: { metric: "ladder_level", target: 2 } },
  { key: "brave-taste", title: "Brave Taste", desc: "Finish 5 taster quests.", rarity: "common", goal: { metric: "tasters", target: 5 } },
  { key: "foundation", title: "Foundation", desc: "Reach habit Level 3.", rarity: "rare", goal: { metric: "ladder_level", target: 3 } },
  { key: "steady-hands", title: "Steady Hands", desc: "8 steady weeks.", rarity: "rare", goal: { metric: "steady_weeks", target: 8 } },
  { key: "upper-rungs", title: "Upper Rungs", desc: "Reach habit Level 5.", rarity: "epic", goal: { metric: "ladder_level", target: 5 } },
  { key: "full-ladder", title: "Full Ladder", desc: "Reach the top habit level.", rarity: "legendary", goal: { metric: "ladder_level", target: 6 } },
  { key: "unbroken", title: "Unbroken", desc: "48 steady weeks: a near-perfect year of habits.", rarity: "ascended", goal: { metric: "steady_weeks", target: 48, window: 52 } },
];

// Discipline-specific numbers for its Power card, all REAL (since the epoch: the test season, then Season 1). Each module lists
// its own in its manifest (profile: [{ icon, label, from: <extra metric> | "good", unit?: "hours", tone? }]); none are named here.
const DISC_EXTRA = (m, c, good) => {
  const x = c.extra[m.id] || {};
  return (m.profile || []).map((s) => ({ icon: s.icon, label: s.label, value: s.from === "good" ? good : s.unit === "hours" ? Math.round((x[s.from] || 0) / 6) / 10 : x[s.from] || 0, ...(s.tone ? { tone: s.tone } : {}) }));
};
const BADGE = (a) => a.goal.metric === "peak_step" ? ({ 6: "G", 9: "D", 12: "M", 15: "L", 18: "MS", 21: "PRO" }[a.goal.target] || stepLabel(a.goal.target)[0])
  : a.goal.target >= 1000 ? `${Math.round(a.goal.target / 100) / 10}k` : String(a.goal.target);

export function profileView({ live = null } = {}) {
  const rv = rankView({ live });
  const modules = registry().map((m) => getDb().prepare("SELECT manifest FROM modules WHERE id = ?").get(m.id)).map((r) => JSON.parse(r.manifest));
  const groups = [{ id: "ranked", name: "Ranked", achievements: RANKED_ACHIEVEMENTS },
    ...modules.map((m) => ({ id: m.id, name: m.name, achievements: m.progression?.achievements || [] }))];
  const c = context(groups);
  const all = evaluate(groups, c).map((a) => {
    const v = Math.min(a.value, a.goal.target);
    const progressText = a.goal.metric === "peak_step" ? `${stepLabel(a.value)} → ${stepLabel(a.goal.target)}`
      : a.goal.window ? `best ${v} / ${a.goal.target} · within ${a.goal.window} ${a.goal.windowUnit || (/season/.test(a.goal.metric) ? "seasons" : "days")}` : `${v}/${a.goal.target}`;
      return { ...a, badge: BADGE(a), progress: v, target: a.goal.target, progressText };
  });
  const rarityOrder = { ascended: -1, legendary: 0, epic: 1, rare: 2, common: 3 };
  const showcase = all.filter((a) => a.earned).sort((a, b) => rarityOrder[a.rarity] - rarityOrder[b.rarity]).slice(0, 3);
  const byRarity = ["common", "rare", "epic", "legendary", "ascended"].map((r) => ({ rarity: r, earned: all.filter((a) => a.rarity === r && a.earned).length, total: all.filter((a) => a.rarity === r).length }));
  const allRp = getDb().prepare("SELECT MAX(rp_after) AS m FROM rank_days").get().m || 0, peak = rankInfo(allRp);
  const seasons = listSeasons();
  return {
    season: { day: rv.season.day, length: rv.season.length, start: rv.season.start, live: !!live },
    preview: false,
    player: { name: setting("core", "player_name", null) || "Player",   // set with: kaizen name "<your name>"
      title: "Rising", since: setting("core", "practice_start", localDate()), seasons: seasons.length, daysPlayed: c.days.length, disciplines: groups.length - 1 },
    rank: rv.rank, peakAllTime: { label: peak.label, tier: peak.tier, div: peak.div },
    stats: { wins: rv.stats.wins, losses: rv.stats.losses, bestStreak: rv.stats.bestStreak, bosses: rv.stats.bossesWon, seasons: seasons.length,
      achievements: all.filter((a) => a.earned).length, achievementsTotal: all.length },
    // Discipline Power: one card per LOADED Discipline (registry), never a hand-written list.
    power: registry().map((m) => {
      const d = rv.disciplines.find((x) => x.id === m.id) || { power: 0, level: "Novice", streak: 0, slump: 0, change7: 0, series: [], goodDays: 0, days: 0, net: 0, share: null };
      const next = [...LEVELS].reverse().find(([min]) => min > d.power);
      const good = goodSeries(c.days, m.id).filter((x) => x.good).length;
      // All time: a 12-month heatmap and the best good-day run ever, never cut at a season change.
      const heat = yearHeat(m.id).days; let best = 0, run = 0; for (const x of heat) { run = x.r === "good" ? run + 1 : x.r === "bad" ? 0 : run; best = Math.max(best, run); }
      return { id: m.id, name: m.name, ui: m.ui, goodDay: m.goodDay, active: true, heat, bestStreak: best, power: d.power, level: d.level, badge: d.badge || badgeOf(d.power), streak: d.streak, slump: d.slump, change7: d.change7, series: d.series,
        next: next ? { level: next[1], at: next[0] } : null, goodDays: d.goodDays, days: d.days, net: d.net, share: d.share, extra: DISC_EXTRA(m, c, good) };
    }),
    coming: roadmap(),
    disciplines: [...groups.map((g) => ({ id: g.id, name: g.name, active: true }))],
    achievements: all, showcase, byRarity,
    seasons: seasons.map((x) => ({ n: x.n, month: x.n === 0 ? "Test season" : new Date(x.start + "T12:00:00").toLocaleDateString("en-GB", { month: "short", year: "numeric" }), peak: x.peak, tier: x.tier, div: x.div, live: !x.closed })),
  };
}
