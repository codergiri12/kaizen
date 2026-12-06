import { dayStart, addDays, now } from "./time.js";
import * as B from "./balance/index.js";
import { powerView, carriedPower } from "./power.js";
import { listSeasons, seasonDays, seasonRow } from "./history.js";
import { registry, uiFor, nameFor } from "./disciplines.js";
// Ranked ladder + the /api/rank data contract.
// Until Season 1 starts the screen runs on clearly-labelled SAMPLE data shaped exactly
// like the real thing; P1's daily-match engine fills the same contract from real events.

// Tiers (step size, day value K, win line E, boss RP, colour) come from the Balance module (src/balance → rank.tiers).
const tierOf = (t) => ({ ...t, step: t.step == null ? Infinity : t.step });
const ALL_TIERS = B.get("rank.tiers").map(tierOf);
export const TIERS = ALL_TIERS.filter((t) => t.step !== Infinity);
const PRO = ALL_TIERS.find((t) => t.step === Infinity);
export const STEPS = [...TIERS.flatMap((t) => ["I", "II", "III"].map((div) => ({ tier: t, div }))), { tier: PRO, div: "" }];
const FLOORS = STEPS.reduce((a, s, i) => (a.push(i ? a[i - 1] + STEPS[i - 1].tier.step : 0), a), []);
// Season reset is tiered: the higher you finish, the further you drop, so Pro must be re-earned
// every month with near-perfect play (the drops per band now live in Balance rank.resets; see src/balance/CHANGES.md).
// Steps dropped at season end per band [Bronze–Diamond, Mythic–Legendary, Masters–Pro] (Balance module: rank.resets).
export function resetSteps(step) {
  const tier = STEPS[step].tier.name, R = B.get("rank.resets");
  return ["Bronze", "Silver", "Gold", "Diamond"].includes(tier) ? R[0] : ["Mythic", "Legendary"].includes(tier) ? R[1] : R[2];
}
/** Where the next season starts. Finishing higher never starts you lower: the bands drop different amounts, so at a
 * band edge one step up could cost more than a step down (Masters I −7 landed below Legendary III −5) — a reason to sandbag.
 * So a rank lands at least where any lower rank lands. */
export const resetTo = (step) => { let best = 0; for (let k = 0; k <= step; k++) best = Math.max(best, k - resetSteps(k)); return best; };

export function stepOf(rp) { let i = 0; while (i + 1 < STEPS.length && rp >= FLOORS[i + 1]) i++; return i; }
export function rankInfo(rp) {
  const i = stepOf(rp), s = STEPS[i];
  return { step: i, tier: s.tier.name, div: s.div, label: `${s.tier.name}${s.div ? " " + s.div : ""}`, color: s.tier.color,
    inStep: rp - FLOORS[i], stepSize: s.tier.step === Infinity ? null : s.tier.step, floor: FLOORS[i],
    next: STEPS[i + 1] ? `${STEPS[i + 1].tier.name}${STEPS[i + 1].div ? " " + STEPS[i + 1].div : ""}` : null };
}
export const stepLabel = (i) => `${STEPS[i].tier.name}${STEPS[i].div ? " " + STEPS[i].div : ""}`;
export const floorOf = (i) => FLOORS[i];
// Season rewards for reaching a tier (placeholders until the player picks the real ones in P1).
export const REWARDS = { Bronze: "Bronze frame", Silver: "Title: Rising", Gold: "Gold frame + title", Diamond: "Avatar form 3", Mythic: "Mythic badge", Legendary: "Animated badge", Masters: "Avatar form 4", Pro: "Pro crest" };
export function road() {
  return STEPS.map((s, i) => ({ step: i, label: stepLabel(i), tier: s.tier.name, div: s.div, color: s.tier.color, floor: FLOORS[i], reward: s.div === "III" || s.tier.name === "Pro" ? REWARDS[s.tier.name] : null }));
}

// ---------------------------------------------------------------- sample season
const MODULES = new Proxy({}, { get: (_, k) => B.get("match.shares")[k], ownKeys: () => Reflect.ownKeys(B.get("match.shares")), getOwnPropertyDescriptor: (_, k) => ({ value: B.get("match.shares")[k], enumerable: true, configurable: true }) }); // sample season: the real shares
const LEVEL = { tiny: 1, small: 2, medium: 3, big: 5, huge: 8, none: 0 };
const QUESTS = [
  { key: "no-ent", module: "focus", label: "Clean day", type: "core", gain: "big", miss: "big" },
  { key: "learn", module: "learning", label: "Learn today", type: "core", gain: "big", miss: "big" },
  { key: "wake", module: "body", label: "Early wake", type: "core", gain: "medium", miss: "medium" },
  { key: "gym", module: "body", label: "Gym", type: "core", gain: "big", miss: "medium" },
  { key: "meditate", module: "mind", label: "Meditation", type: "core", gain: "medium", miss: "medium" },
  { key: "clothes", module: "home", label: "Clean room", type: "chore", gain: "tiny", miss: "big" },
];
// deterministic "random"
const rnd = (seed) => { let x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); };

function scoreDay(dayIdx, weekday, doneSet, tier) {
  const items = [];
  let G = 0, M = 0;
  for (const [mod, share] of Object.entries(MODULES)) {
    const qs = QUESTS.filter((q) => q.module === mod && !(q.rest || []).includes(weekday));
    const gSum = qs.filter((q) => q.type !== "bonus").reduce((s, q) => s + LEVEL[q.gain], 0) || 1;
    const mSum = qs.reduce((s, q) => s + LEVEL[q.miss], 0) || 1;
    for (const q of qs) {
      const done = doneSet.has(q.key);
      if (q.type === "bonus") { if (done) items.push({ kind: "bonus", module: mod, label: q.label, amount: Math.round(tier.K * (1 - tier.E) * 0.06), qtype: q.type }); continue; }
      const g = (share / 100) * LEVEL[q.gain] / gSum, m = (share / 100) * LEVEL[q.miss] / mSum;
      if (done) { G += g; items.push({ kind: "done", module: mod, label: q.label, amount: Math.round(tier.K * (1 - tier.E) * g), qtype: q.type }); }
      else { M += m; items.push({ kind: "missed", module: mod, label: q.label, amount: -Math.round(tier.K * tier.E * m), qtype: q.type }); }
    }
    if (!qs.length) items.push({ kind: "rest", module: mod, label: "Planned rest day", amount: 0 });
  }
  return { items, G, M, score: Math.round((G / (G + M || 1)) * 100) };
}

export function sampleSeason(todayIdx = 16) {
  const start = new Date(2027, 0, 1);
  const days = [];
  let rp = 0, streak = 0, missRun = 0;
  const bypasses = { 3: ["YouTube 30-min session", -60], 9: ["30-min pass: hotstar.com", -60], 12: ["Reddit: 6 min", -12], 15: ["YouTube 30-min session", -60] };
  for (let d = 0; d <= todayIdx; d++) {
    const date = new Date(start); date.setDate(d + 1);
    const weekday = date.getDay();
    const before = rankInfo(rp), tier = STEPS[before.step].tier;
    const quality = [5, 11].includes(d) ? 0.25 : d === 8 ? 0.5 : 0.82 + rnd(d) * 0.18;
    const done = new Set(QUESTS.filter((q, i) => d === todayIdx ? ["no-ent", "learn", "apply", "wake", "meditate"].includes(q.key) : rnd(d * 7 + i) < quality).map((q) => q.key));
    const { items, G, M, score } = scoreDay(d, weekday, done, tier);
    const live = d === todayIdx;
    let base = items.reduce((s, i) => s + i.amount, 0);
    const expected = Math.round(tier.E * 100);
    const win = score >= expected;
    if (!live) {
      if (!win) { missRun++; const mult = Math.min(2, 1 + 0.5 * (missRun - 1)); if (mult > 1) items.push({ kind: "penalty", label: `Losses in a row ×${mult}`, amount: Math.round(Math.min(0, base) * (mult - 1)) }); }
      else { missRun = 0; streak++; }
      if (!win) streak = 0;
      if (weekday === 0) items.push(d === 9 ? { kind: "bonus", label: "Weekly boss beaten: Iron Week", amount: tier.boss } : { kind: "missed", label: "Weekly boss not beaten", amount: 0 });
    }
    if (bypasses[d]) items.push({ kind: "bypass", module: "focus", label: bypasses[d][0], amount: bypasses[d][1] });
    const delta = items.reduce((s, i) => s + i.amount, 0);
    const rpBefore = rp;
    if (!live) rp = Math.max(0, rp + delta);
    const after = rankInfo(live ? rpBefore : rp);
    days.push({
      day: d + 1, date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
      label: date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }),
      live, result: live ? "live" : win ? "win" : "loss", score, expected, delta: live ? null : delta, projected: live ? delta : null,
      rpBefore, rpAfter: live ? rpBefore : rp, rankAfter: after.label, rankUp: !live && after.step > before.step, rankDown: !live && after.step < before.step,
      items: items.filter((i) => i.amount !== 0 || i.kind === "rest" || i.kind === "missed" || i.kind === "minheavy" || i.kind === "min").sort((a, b) => b.amount - a.amount),
    });
  }
  return days;
}

/** The ranked screen for one season: the current one by default, or any past season from permanent history.
 *  Before any real season exists, it shows the clearly-labelled sample season. */
/** A scored day for one Discipline's Power: bad (a bypass, a Min-heavy day or a costed miss), good, or rest (nothing of it). */
const dayResult = (d, id) => { const m = d.items.filter((i) => i.module === id); return m.some((i) => i.kind === "bypass" || i.kind === "minheavy" || (i.kind === "missed" && i.amount < 0)) ? "bad" : m.length ? "good" : "rest"; };
export function rankView({ season = null, live = null } = {}) {
  const stored = listSeasons();
  const preview = !stored.length;
  let days, meta, startRp = 0, peakEverRp;
  if (preview) {
    days = sampleSeason();
    meta = { n: 1, name: "Season 1", start: "2027-01-01", end: "2027-01-31", closed: false };
  } else {
    const n = season != null && stored.some((x) => x.n === Number(season)) ? Number(season) : stored[stored.length - 1].n;
    const row = seasonRow(n);
    days = seasonDays(n); startRp = row.start_rp;
    meta = { n, name: row.name, start: row.start, end: row.end, closed: !!row.closed_at, practice: n === 0 };
    if (live && !row.closed_at && live.date >= row.start && live.date <= row.end) days.push(live);
    peakEverRp = Math.max(...stored.map((x) => Math.max(seasonRow(x.n).start_rp, ...seasonDays(x.n).map((d) => d.rpAfter))));
  }
  const today = days.length && days[days.length - 1].live ? days[days.length - 1] : null;
  const done = days.filter((d) => !d.live);
  const rp = today ? today.rpBefore : done.length ? done[done.length - 1].rpAfter : startRp;
  const r = rankInfo(rp);
  const peakRp = Math.max(startRp, ...done.map((d) => d.rpAfter));
  peakEverRp = Math.max(peakEverRp ?? 0, peakRp);
  const length = Math.round((new Date(meta.end + "T12:00:00") - new Date(meta.start + "T12:00:00")) / 86400000) + 1;
  const dayNo = today ? today.day : done.length;
  const played = done.filter((d) => d.result !== "rest");      // F32: rest days never happened (streaks run across them)
  const wins = played.filter((d) => d.result === "win").length;
  let streak = 0; for (let i = played.length - 1; i >= 0 && played[i].result === "win"; i--) streak++;
  let best = 0, run = 0; for (const d of played) { run = d.result === "win" ? run + 1 : 0; best = Math.max(best, run); }
  const bypassTotal = done.flatMap((d) => d.items).filter((i) => i.kind === "bypass").reduce((s, i) => s + i.amount, 0);
  const missByQuest = {};
  for (const i of done.flatMap((d) => d.items).filter((i) => i.kind === "missed" && i.amount < 0)) missByQuest[i.label] = (missByQuest[i.label] || 0) + i.amount;
  const topLoss = Object.entries(missByQuest).sort((a, b) => a[1] - b[1])[0];
  const none = { label: "—", delta: 0 };
  const bestDay = done.length ? done.reduce((a, d) => (d.delta > a.delta ? d : a), done[0]) : none;
  const worstDay = done.length ? done.reduce((a, d) => (d.delta < a.delta ? d : a), done[0]) : none;
  const resetIdx = resetTo(r.step);
  const bosses = done.flatMap((d) => d.items).filter((i) => i.kind === "boss" || /Weekly boss/.test(i.label));
  const sundays = done.filter((d) => new Date((d.date || "2027-01-01") + "T12:00:00").getDay() === 0).length;
  // Per-Discipline overview: where RP came from and where it leaked.
  const rules = preview ? { shares: MODULES } : JSON.parse(seasonRow(meta.n).rules || "{}");
  const shares = rules.shares || Object.fromEntries([...new Set(done.flatMap((d) => d.items).map((i) => i.module).filter(Boolean))].map((m) => [m, null]));
  const questsOf = (id) => preview ? QUESTS.filter((q) => q.module === id).map((q) => q.label)
    : [...new Set(done.flatMap((d) => d.items).filter((i) => i.module === id && (i.kind === "done" || i.kind === "missed" || i.kind === "min")).map((i) => i.label.replace(/ · (Over|Min)$| \((old habit|missed twice)[^)]*\)$/, "")))];
  const loaded = new Set(registry().map((m) => m.id));
  const disciplines = Object.entries(shares).map(([id, share]) => {
    const mine = (d) => d.items.filter((i) => i.module === id);
    const gained = done.flatMap(mine).filter((i) => i.amount > 0).reduce((a, i) => a + i.amount, 0);
    const missed = done.flatMap(mine).filter((i) => i.kind === "missed").reduce((a, i) => a + i.amount, 0);
    const bypass = done.flatMap(mine).filter((i) => i.kind === "bypass").reduce((a, i) => a + i.amount, 0);
    const quests = questsOf(id).map((label) => {
      const base = (l) => l.replace(/ · (Over|Min)$| \((old habit|missed twice)[^)]*\)$/, "");
      const its = done.map((d) => d.items.find((i) => i.module === id && base(i.label) === label && i.kind !== "bonus")).filter(Boolean);
      const miss = its.filter((i) => i.kind === "missed");
      return { label, done: its.filter((i) => i.kind === "done" || i.kind === "min").length, full: its.filter((i) => i.kind === "done").length, of: its.length, cost: miss.reduce((a, i) => a + i.amount, 0) };
    });
    const daily = done.map((d) => ({ day: d.day, label: d.label, net: mine(d).reduce((a, i) => a + i.amount, 0) }));
    const good = done.map((d) => ({ day: d.day, result: dayResult(d, id) }));
    // Power carries 80% (Balance power.seasonKeep) from the real seasons before this one; the Practice / Test season (n 0) never carries.
    const prior = preview || meta.n < 2 ? [] : stored.filter((x) => x.n >= 1 && x.n < meta.n).map((x) => seasonDays(x.n).map((d) => ({ day: d.day, result: dayResult(d, id) })));
    const pw = powerView(id, nameFor(id), good, carriedPower(prior));
    const leak = [...quests].sort((a, b) => a.cost - b.cost)[0];
    return { id, name: nameFor(id), ui: uiFor(id), sample: !loaded.has(id), share, net: gained + missed + bypass, gained, missed, bypass, quests, daily,
      goodDays: good.filter((g) => g.result === "good").length, days: good.length, power: pw.power, level: pw.level, badge: pw.badge, streak: pw.streak, slump: pw.slump, change7: pw.change7, series: pw.series,
      leak: leak && leak.cost < 0 ? leak : null };
  });
  return {
    preview,
    season: { ...meta, month: meta.practice ? `${new Date(meta.start + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – 31 Dec` : new Date(meta.start + "T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" }), day: dayNo, length, daysLeft: meta.closed ? 0 : length - dayNo,
      leftMs: meta.closed ? 0 : Math.max(0, dayStart(addDays(meta.end, 1)) - now()) },   // time left until the season's last day ends (app clock)
    seasons: preview ? [{ n: 1, name: "Season 1", peak: rankInfo(peakRp).label, sample: true }] : stored,
    rank: { ...r, rp, peak: rankInfo(peakRp).label, peakEver: rankInfo(peakEverRp).label,
       resetTo: stepLabel(resetIdx), resetSteps: resetSteps(r.step) },
    today,
    days,
    stats: { wins, losses: done.length - wins, streak, bestStreak: best, bestDay: { label: bestDay.label, delta: bestDay.delta }, worstDay: { label: worstDay.label, delta: worstDay.delta },
      bypassTotal, rankUps: done.filter((d) => d.rankUp).length, rankDowns: done.filter((d) => d.rankDown).length, bossesWon: bosses.filter((i) => i.amount > 0).length, bossesTotal: preview ? bosses.length : sundays * Object.keys(shares).length, topLoss: topLoss ? { label: topLoss[0], amount: topLoss[1] } : null },
    road: road(),
    modules: Object.entries(MODULES).map(([id, share]) => ({ id, share })),
    disciplines,
  };
}
