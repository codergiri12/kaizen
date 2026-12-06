// Daily match engine. At midnight each finished day is scored ONCE and locked into permanent history (src/history.js).
// If the Mac slept through midnight, missed days are scored in order on wake. Until Season 1 this runs as a
// PRACTICE season (n = 0) that doesn't carry into Season 1.
import { getDb, setting, setSetting } from "./db.js";
import { localDate } from "./time.js";
import { STEPS, rankInfo, stepOf, floorOf } from "./rank.js";
import { openSeason, recordDay, closeSeason, seasonRow } from "./history.js";
import { registry, nameFor } from "./disciplines.js";
import { questsFor } from "./scoring.js";
import { ladderRules } from "./ladder.js";
import { checkLevelUps, zeroMods, pickedIcons, pickedColors, plug as plugHabits, freezeDay } from "./habits.js";
import * as B from "./balance/index.js";
import * as backup from "./backup.js";
import { effectsOn, forQuest, bossMult, floors, shieldPct, isRestDay, losesDay, HOLD_KINDS } from "./effects.js";

// Habits asks Match whether a day is already scored (final): a scored day's measured values are frozen (no backfill).
plugHabits({ scored: (day) => !!getDb().prepare("SELECT 1 FROM rank_days WHERE date = ?").get(day) });
export const SEASON_ONE = "2027-01-01";
// Every number here comes from the Balance module (src/balance, KAIZEN-2 F25): shares, weight levels, gates, streaks,
// top-tier gain cut, loss size, climb limit. Nothing balancing is written in this file.
// Shares are RELATIVE weights: the installed Disciplines' shares are scaled to add up to 100, so adding or removing a
// module never needs every share re-tuned (all installed and totalling 100 already → nothing changes). No installed module
// among the shares (a bare test setup) → the shares as they are.
export function normShares(shares = {}, ids = registry().map((m) => m.id)) {
  const mine = ids.filter((i) => (shares[i] ?? 0) > 0), t = mine.reduce((a, i) => a + shares[i], 0);
  return t ? Object.fromEntries(mine.map((i) => [i, (shares[i] * 100) / t])) : shares;
}
export const rules = () => { const m = B.get("match"); return { ...m, shares: normShares(m.shares) }; };
export const DEFAULT_RULES = B.defaults().match;
const LEVEL = new Proxy({}, { get: (_, k) => B.get("match.weightLevels")[k] });

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };
const label = (day) => new Date(day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** Season that contains `day`: Practice (n 0) before Season 1, then one season per calendar month. */
/** Every kind of win check scoreDay can produce (a check's id is "<kind>" or "<kind>:<detail>"). The Guide must explain each
 * (test/handbook.test.js), and the match tests assert no check outside this list is ever produced. */
export const CHECK_KINDS = ["marks", "gate", "minheavy", "hold"];

export function seasonFor(day) {
  if (day < SEASON_ONE) return { n: 0, name: "Test season", start: setting("core", "practice_start", day), end: addDays(SEASON_ONE, -1) };
  const d = new Date(day + "T12:00:00"), n = (d.getFullYear() - 2027) * 12 + d.getMonth() + 1;
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return { n, name: `Season ${n}`, start: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`, end: iso(end) };
}

/** Make sure the season for `day` is open; close the previous one when a new one starts. */
function ensureSeason(day) {
  const s = seasonFor(day);
  if (seasonRow(s.n)) return s;
  const prev = getDb().prepare("SELECT * FROM rank_seasons WHERE n < ? ORDER BY n DESC LIMIT 1").get(s.n);
  let startRp = 0;
  if (prev) {
    const c = prev.closed_at ? { resetRp: prev.reset_to_rp } : closeSeason(prev.n);
    startRp = s.n === 1 ? 0 : c.resetRp;           // practice never carries into Season 1
  }
  openSeason({ n: s.n, name: s.name, start: s.start, end: s.end, startRp, rules: rules() });
  return s;
}

/** Weekly bosses for the Mon–Sun week holding `day`: per Discipline with a share and a boss, its good days so far (that
 * week's scored days + `dayItems` for `day` itself), how many it can still reach (unscored days, today if not good yet,
 * and the days left), beaten / lost, and the RP it pays (boss RP × share × Boss rush etc. on Sunday). Pure.
 * Sunday's scoring pays from this, and Day's boss cards show it, so the two can never disagree. */
export function bossWeek(day, dayItems, rpBefore) {
  const r = rules(), tier = STEPS[rankInfo(rpBefore).step].tier;
  const tierNo = [...new Set(STEPS.map((x) => x.tier))].indexOf(tier), gm = (r.gainDecay ?? 1) ** tierNo * (r.tierGain?.[tier.name] ?? 1);
  const mon = addDays(day, -((new Date(day + "T12:00:00").getDay() + 6) % 7)), sun = addDays(mon, 6), bx = bossMult(effectsOn(sun));
  const rows = new Map(getDb().prepare("SELECT date, items FROM rank_days WHERE date >= ? AND date < ?").all(mon, day).map((x) => [x.date, JSON.parse(x.items)]));
  const seasonStart = seasonFor(day).start;
  const good = (its, id) => { const mine = its.filter((i) => i.module === id); return mine.some((i) => i.kind === "done" || i.kind === "bonus") && !mine.some((i) => i.kind === "missed" || i.kind === "bypass" || i.kind === "minheavy"); };
  // F32 rest days don't exist for the boss: neither good nor bad, and the need drops by one for each (min 1).
  let ahead = 0, rest = 0;
  for (let d = mon; d <= sun; d = addDays(d, 1)) { if (isRestDay(d)) rest++; else if (d > day) ahead++; }
  const out = [];
  for (const id of registry().map((m) => m.id)) {
    const share = r.shares[id] ?? 0; if (!share) continue;
    const m = getDb().prepare("SELECT manifest FROM modules WHERE id = ?").get(id), boss = m && JSON.parse(m.manifest).progression?.boss?.[0];
    if (!boss?.need) continue;
    let n = 0, open = ahead;
    // A past day with no score is still open (being scored), except before the season started: those days never count.
    for (let d = mon; d < day; d = addDays(d, 1)) { if (isRestDay(d)) continue; const its = rows.get(d); if (!its) { if (d >= seasonStart) open++; } else if (good(its, id)) n++; }
    if (!isRestDay(day)) { if (good(dayItems, id)) n++; else open++; }
    const need = Math.max(1, boss.need - rest);
    out.push({ module: id, key: boss.key, title: boss.title, desc: boss.desc || "", need, rest, good: n, possible: n + open, beaten: n >= need, lost: n + open < need,
      start: mon, end: sun, rp: Math.round(tier.boss * gm * share / 100 * bx.x), mods: bx.mods });
  }
  return out;
}

/** The weekly bosses right now (Day's boss cards): today's live items as the boss check will see them. Scored Mon–Sat
 * rows hold that day's bypasses; Sunday's own bypasses are added after Sunday's boss check, so they're left out here too. */
export async function bossesNow(today = localDate()) {
  const d = await liveToday(today), sunday = new Date(today + "T12:00:00").getDay() === 0;
  return bossWeek(today, sunday ? d.items.filter((i) => i.kind !== "bypass") : d.items, d.rpBefore);
}

/** Score one day (pure: reads the modules, writes nothing). */
export async function scoreDay(day, { rpBefore, history = [], override = null } = {}) {
  const r = rules();
  const tier = STEPS[rankInfo(rpBefore).step].tier, isLive = day >= localDate();
  // F32 rest day: the day never happened: no score, no win, no loss, 0 RP. Bypasses that day still cost (paid choices).
  if (isRestDay(day)) {
    const items = getDb().prepare("SELECT module, reason, amount FROM rp_ledger WHERE day = ?").all(day).map((b) => ({ kind: "bypass", module: b.module, label: b.reason, amount: b.amount }));
    items.unshift({ kind: "rest", label: "Rest day: this day doesn't count", amount: 0 });
    const delta = items.reduce((a, i) => a + i.amount, 0);
    return { date: day, label: label(day), tier: tier.name, gainKept: 1, mods: [], score: 0, expected: Math.round(tier.E * 100), minHeavy: null, blocked: [], result: "rest", rest: true, delta, rpBefore, rpAfter: Math.max(0, rpBefore + delta), items };
  }
  const tierNo = [...new Set(STEPS.map((x) => x.tier))].indexOf(tier), gm = (r.gainDecay ?? 1) ** tierNo * (r.tierGain?.[tier.name] ?? 1);
  // The tier's "wins pay less" — ONE tag for the day and every pay row (same x and words → one Today card).
  const cutMod = gm < 1 ? [{ kind: "cut", x: Number(gm.toFixed(3)), why: `${tier.name}: every win pays ${Math.round(gm * 100)}%` }] : [];
  const items = [];
  // F28/F29: items used on this day and live events (Booster, ×2 saver, Loss shield, Double Learning…) as generic effects.
  const effs = effectsOn(day);
  // A whole-day hold (Emergency day: Balance modifiers.effects.hold_day reach day) shows as one day card, not inside each habit;
  // only a habit-reach hold (Streak shield) marks the habit's own line.
  const MFX = B.get("modifiers.effects") || {}, dayHold = effs.some((e) => MFX[e.kind]?.reach === "day" && HOLD_KINDS.includes(e.kind));
  let G = 0, M = 0, minHeavy = null, minPct = 0; const skips = [];
  const live = registry().map((m) => m.id);
  // Kaizen 2.0 (F17): Disciplines in one pool (Body + Mind + Home) share their weights, so Tiny vs Big means the same across them.
  // Every item keeps its own module, so per-Discipline views (Power, cards, achievements) still work.
  const lr = ladderRules(), groups = [], pooled = new Set();
  for (const [pool, ms] of Object.entries(lr.pools || {})) {
    const ids = ms.filter((m) => live.includes(m)); if (!ids.length) continue;
    groups.push({ pool, ids }); ids.forEach((i) => pooled.add(i));
  }
  for (const id of live) if (!pooled.has(id)) groups.push({ pool: null, ids: [id] });
  for (const grp of groups) {
    const share = grp.ids.reduce((a, i) => a + (r.shares[i] ?? 0), 0);
    if (!share) continue;
    const qs = [];
    for (const id of grp.ids) { if (!(r.shares[id] ?? 0)) continue; const list = await questsFor(id, day, { live: isLive, ...(override ? { override } : {}) }); if (list) qs.push(...list.map((q) => ({ ...q, module: id }))); }
    for (const q of qs) if (q.type === "skip") skips.push({ module: q.module, key: q.key, habitId: q.habitId, label: q.label });   // free skips (live only)
    const core = qs.filter((q) => q.type !== "bonus" && q.type !== "skip");
    // Weights: absolute RP (q.rp), else levels carried by the quest (habits), else level weights from the rules.
    const lv = (q) => q.levels || r.levels[`${q.module}:${q.key}`] || { gain: "medium", miss: "medium" };
    // q.weight: the quest's own relative weights (e.g. 50/70 between two quests); paid through the share like every quest.
    const wGain = (q) => q.rp ? q.rp.gain : q.weight ? q.weight.gain : LEVEL[lv(q).gain];
    const wMiss = (q) => q.rp ? q.rp.miss : q.weight ? q.weight.miss : LEVEL[lv(q).miss];
    const gSum = core.reduce((a, q) => a + wGain(q), 0) || 1, mSum = core.reduce((a, q) => a + wMiss(q), 0) || 1;
    // GAIN0 = the plain pay rate; the tier's "wins pay less" (gm) is a visible multiplier on each pay (reach group).
    const GAIN0 = tier.K * (1 - tier.E), GAIN = GAIN0 * gm, LOSS = tier.K * tier.E * (r.lossScale ?? 1);
    for (let q of qs) {
      if (q.type === "skip") continue;
      if (q.type === "bonus") { if (q.amount) items.push({ kind: "bonus", module: q.module, label: q.label, amount: Math.round(q.amount) }); continue; }
      const g = (share / 100) * wGain(q) / gSum, m = (share / 100) * wMiss(q) / mSum;
      // What it counts as comes from Habits (items included: a held Zero is already Min); the match only labels it.
      const outcome = q.outcome || (q.done ? "full" : "zero");
      if (q.heldBy) q = { ...q, label: `${q.label} (${q.heldBy})` };
      // Effects change the RP only, never the win line (G / M): a gain multiplier, or a miss multiplier cancelled.
      const fx = forQuest(effs, q), X = fx.x;
      if (q.zero && fx.cancel.size) q = { ...q, zero: { ...q.zero, ...(fx.cancel.has("twice") ? { twice: false } : {}), ...(fx.cancel.has("old") ? { seniority: 1 } : {}) } };
      if (q.zero) q.zero.mult = (q.zero.seniority || 1) * (q.zero.twice ? lr.doubleMult : 1);
      const qm = [...(q.mods || []), ...fx.mods, ...(q.rp ? [] : cutMod)];
      // Multipliers work on the SHOWN (rounded) plain pay ("how can ×2 become 51?"): P0 = the plain pay, PM = its
      // Min pay; pm = the pay multipliers (weekend pays × items / events), so Done ×2 of 8 is 16, never 17.
      const P0 = Math.round(q.rp ? q.rp.gain : GAIN0 * g), PM = Math.round((q.rp ? q.rp.gain : GAIN0 * g) * lr.minPays), pm = (q.rp ? 1 : (q.pays || 1) * gm) * X;
      const ov = q.overWhat && !["over"].includes(outcome) ? { overPay: Math.round(P0 * pm * (q.overPays || lr.overPays)), overX: q.overPays || lr.overPays, overWhat: q.overWhat } : {};   // what Over would pay instead
      if (outcome === "full" || outcome === "over") {
        G += g;
        const base = P0 * pm, k = outcome === "over" ? (q.overPays || lr.overPays) : 1;
        items.push({ _g: g, kind: "done", module: q.module, key: q.key, habitId: q.habitId, label: outcome === "over" ? `${q.label} · Over` : q.label, outcome, amount: Math.round(base * k), full: Math.round(base), plain: P0, ...ov, ...(q.pays > 1 ? { pays: q.pays } : {}), mods: [...qm, ...(outcome === "over" ? [{ kind: "over", x: q.overPays || lr.overPays }] : [])] });
      } else if (outcome === "min") {
        // Min (F1/F18): keeps the streak, pays very little, and counts only minPays toward the win line.
        G += g * lr.minPays; M += m * (1 - lr.minPays);
        items.push({ _g: g * lr.minPays, kind: "min", module: q.module, key: q.key, habitId: q.habitId, label: `${q.label} · Min`, outcome, ...(q.heldBy && !dayHold ? { held: q.heldBy } : {}), amount: Math.round(PM * pm), plain: PM, fullPlain: P0, full: Math.round(P0 * pm), ...ov, ...(q.pays > 1 ? { pays: q.pays } : {}), mods: qm });
      } else {
        const mult = q.zero?.mult || 1;
        // The multiplier works on the shown (rounded) base: −26 ×2 must read −52, not −51.
        M += m * mult;
        const why = [q.zero?.seniority > 1 ? `old habit ×${q.zero.seniority}` : "", q.zero?.twice ? `missed twice ×${lr.doubleMult}` : "", ...(fx.why.length ? [`saved by ${fx.why.join(", ")}`] : [])].filter(Boolean).join(", ");
        // comeback: what doing it now would add as a comeback (the live "Today's stakes" line reads it; 0-RP field, display only).
        items.push({ kind: "missed", ...(q.noMin || !q.habitId ? {} : { minPay: Math.round(PM * pm), minPlain: PM }), ...(q.comebackIfDone ? { comeback: Math.round((q.rp ? q.rp.gain : GAIN * g) * lr.comebackPays) } : {}), module: q.module, key: q.key, habitId: q.habitId, slot: q.slot, label: why ? `${q.label} (${why})` : q.label, outcome: "zero", mult, sen: q.zero?.seniority || 1, twice: !!q.zero?.twice, base: q.rp ? -q.rp.miss : -Math.round(LOSS * m), amount: q.rp ? -q.rp.miss : -Math.round(Math.round(LOSS * m) * mult), full: Math.round(P0 * pm), fullPlain: P0, ...ov, progress: q.progress || null, ...(q.pays > 1 ? { pays: q.pays } : {}), mods: [...(q.mods || []), ...fx.mods.filter((m) => B.get("mods")?.[m.kind]?.tone === "pay"), ...(q.rp ? [] : cutMod), ...zeroMods(q.zero)] });   // a booster etc. on an open habit shows
      }
      if (q.comeback && outcome !== "zero") items.push({ kind: "bonus", module: q.module, habitId: q.habitId, icon: "comeback", label: `Comeback: ${q.label}`, amount: Math.round((q.rp ? q.rp.gain : GAIN * g) * lr.comebackPays) });
    }
    // Min-heavy (F18): if Min carries ≥ minHeavy of a pool's weight, the day can't be a win, whatever other Disciplines did.
    if (grp.pool && core.length) {
      const minW = core.filter((q) => q.outcome === "min").reduce((a, q) => a + wGain(q), 0) / gSum;
      minPct = Math.max(minPct, Math.round(minW * 100));
      if (minW >= lr.minHeavy) {
        minHeavy = Math.round(minW * 100);
        for (const id of new Set(core.map((q) => q.module))) items.push({ kind: "minheavy", module: id, label: `Min-heavy day (${minHeavy}% Min): can't win`, amount: 0 });
      }
    }
  }
  // Weekly bosses, checked on Sunday for Mon–Sun: a Discipline's boss is beaten with ≥ `need` good days that week.
  // Reward = the rank's boss RP × that Discipline's share (all bosses together = one full boss reward). bossWeek() is the
  // one rule: Day's boss cards show the same numbers live.
  if (new Date(day + "T12:00:00").getDay() === 0)
    for (const b of bossWeek(day, items, rpBefore)) if (b.beaten) items.push({ kind: "boss", module: b.module, label: `Weekly boss beaten: ${b.title} (${b.good}/7)`, amount: b.rp, ...(b.mods.length ? { mods: b.mods } : {}) });
  // Bypasses charged that day (Focus passes, sessions, tamper…) always count.
  for (const b of getDb().prepare("SELECT module, reason, amount FROM rp_ledger WHERE day = ?").all(day)) items.push({ kind: "bypass", module: b.module, label: b.reason, amount: b.amount });
  // Quest rewards (F29): paid the moment a quest completes, as a row in that day's match. Never voided (earned over many days).
  // F32: quests pay XP (src/economy/xp.js), never RP: no "Quest" row any more.
  // Gates (dry runs): each gated Discipline that has quests today needs one done (Full, Over or Min) and no bypass.
  const blocked = [];
  for (const id of (r.gates || []).filter((g) => live.includes(g))) {
    const mine = items.filter((i) => i.module === id); if (!mine.some((i) => ["done", "min", "missed"].includes(i.kind))) continue;
    if (mine.some((i) => i.kind === "done" || i.kind === "min") && !mine.some((i) => i.kind === "bypass")) continue;
    blocked.push(id);
    items.push({ kind: "gate", module: id, label: mine.some((i) => i.kind === "bypass") ? "Bypass today: can't win" : "Nothing done yet: can't win", amount: 0 });
  }
  const score = Math.round((G / (G + M || 1)) * 100), expected = Math.round(tier.E * 100);
  // Each done / Min item's share of today's marks ("the math is not mathing"): the score split by the same weights
  // (its G part), rounded so the shares add up to `score` exactly (largest remainder). Shown as "n pts" on its row.
  { const got = items.filter((i) => i._g != null), raw = got.map((i) => (i._g / (G + M || 1)) * 100), fl = raw.map(Math.floor);
    let left = score - fl.reduce((a, v) => a + v, 0);
    raw.map((v, k) => [v - fl[k], k]).sort((a, b) => b[0] - a[0]).forEach(([, k]) => { if (left > 0) { fl[k]++; left--; } });
    got.forEach((i, k) => { i.marks = fl[k]; delete i._g; }); }
  // The win conditions, as ONE list ("you have hard coded the conditions in the info button"): the day is a win
  // only when every check passes, and the ⓘ shows exactly this list. A new rule = a new entry here, with its own words;
  // it then decides the day AND explains itself, with nothing to add anywhere else.
  const checks = [
    // fixable: can doing habits today still turn this check green? (false = the day can't be won, whatever you do now)
    { id: "marks", ok: score >= expected, fixable: true, text: `Marks: ${score} of ${expected} needed`,
      help: score >= expected ? `Enough marks for ${tier.name} (${expected} needed).` : `${expected - score} more needed. Habits not done yet count as missed until you do them; a Min counts only a little.` },
    ...(r.gates || []).filter((g) => live.includes(g) && items.some((i) => i.module === g && ["done", "min", "missed", "gate"].includes(i.kind))).map((g) => {
      const gate = items.find((i) => i.kind === "gate" && i.module === g), byp = !!gate && items.some((i) => i.module === g && i.kind === "bypass");
      return { id: `gate:${g}`, module: g, ok: !gate, fixable: !byp, text: !gate ? `${nameFor(g)}: something done` : byp ? `${nameFor(g)}: a bypass today` : `${nameFor(g)}: nothing done yet`,
        help: !gate ? "" : byp ? "A bypass in a must-do Discipline means the day can't be won." : "Must-do: one thing here (even a Min) is needed to win." };
    }),
    ...(lr.minHeavy != null && lr.minHeavy < 1 ? [{ id: "minheavy", ok: !minHeavy, fixable: true, text: `Min share: ${minHeavy ?? minPct}% (must stay under ${Math.round(lr.minHeavy * 100)}%)`,
      help: minHeavy ? "Too many habits done only at Min: do some at Full." : "" }] : []),
  ];
  // lose_day (Emergency day = hold_day + lose_day): the Match's own part of the item: the day is a loss.
  { const ld = losesDay(effectsOn(day)); if (ld) checks.push({ id: `hold:${ld.source.id}`, ok: false, fixable: false, text: `${ld.source.name} used: today counts as a loss`,
    help: "Everything not done counts as Min: streaks kept, no RP lost for misses. Bypasses still cost." }); }
  const win = checks.every((c) => c.ok);
  // The failed checks are kept on the day as 0-RP rows (a past day must say WHY it was lost, like the live card;
  // scored days keep only their rows). Screens skip kind "check" except where the reason is shown.
  for (const c of checks) if (!c.ok) items.push({ kind: "check", id: c.id, label: c.text, amount: 0 });
  // A lost day pays nothing (dry runs): every gain that day is voided per Discipline; only misses and bypasses count.
  // The weekly boss is earned over the week, and quest rewards over many days, so they stay.
  if (!win) {
    const paid = new Map();
    for (const i of items) if (i.amount > 0 && i.kind !== "boss" && i.kind !== "quest") paid.set(i.module || "", (paid.get(i.module || "") || 0) + i.amount);
    for (const [m, a] of paid) items.push({ kind: "void", ...(m ? { module: m } : {}), label: "Day lost: gains not paid", amount: -a });
  }
  // Losses in a row (within the season) multiply the damage (×1.5, ×2). No win-streak bonus ("this type of extra
  // logic handling should not exist": RP comes from doing the habits, plus boosters).
  let lossRun = 0;
  const hist = history.filter((h) => h.result !== "rest");      // F32: a rest day never happened (streaks run across it)
  for (let i = hist.length - 1; i >= 0 && hist[i].result === "loss"; i--) lossRun++;
  // Losses in a row: ×(rank's value) on the day's misses from the 2nd lost day in a row, the same each day.
  // Losses in a row never STACK with missed again: each miss costs the bigger of the two. A first miss gets the
  // streak's extra; a repeat miss (already ×doubleMult) gets only what the streak adds above that (Legendary ×2.5 / Pro ×3 > ×2),
  // so a repeat can never cost less than a first miss. Focus passes and the weekly boss are never multiplied.
  const streakExtra = (mult) => items.filter((i) => i.kind === "missed").reduce((a, i) => a + (i.twice ? Math.min(0, Math.round(i.base * (i.sen || 1) * mult) - i.amount) : i.amount * (mult - 1)), 0);
  const base = items.filter((i) => i.kind === "missed").reduce((a, i) => a + i.amount, 0);
  if (!win && lossRun > 0) { const mult = lossMult(tier.name); const ex = Math.round(streakExtra(mult)); if (mult > 1 && base < 0 && ex < 0) items.push({ kind: "penalty", label: `Losses in a row ×${mult}`, amount: ex, mods: [{ kind: "streak", x: mult, why: `${lossRun + 1} losses in a row: today's loss ×${mult}` }] }); }
  // Rescue: winning a day that ends a losing streak longer than quests.rescue.afterLosses multiplies the day's RP.
  // Step = 1st, 2nd … rescue of the streak; the list's last value is the cap; from the tier named in rpBoostFrom upward its list.
  // The base is the DAY's RP: the weekly boss and quest lines are earned over many days and are not multiplied.
  // Words ("what is #10?"): say the losing run it ends and the sum, not an internal step number.
  { const run = rescueRun(history), rb = rescueBoost(run, tier.name), t = items.filter((i) => i.kind !== "boss" && i.kind !== "quest").reduce((a, i) => a + i.amount, 0);
    if (win && rb && t > 0) { const extra = Math.round(t * (rb.x - 1));
      items.push({ kind: "rescue", label: `Rescue win after ${run} lost days: RP ×${rb.x}`, amount: extra, mods: [{ kind: "rescue", x: rb.x, why: `today's ${t} RP × ${rb.x} = ${t + extra} (+${extra} extra)` }] }); } }
  // Loss shield (F28 item, waive_loss algorithm): a lost day costs no RP. It's still a loss (streaks, win rate).
  { const fl = floors(effs), t = items.reduce((a, i) => a + i.amount, 0); if (!win && fl && t < 0) items.push({ kind: "shield", label: `${fl.source.name}: no RP lost today`, amount: -t }); }
  // F32 Shield (cut_loss algorithm, spent by hand): a lost day's RP cost is cut by the % spent today (at most 100).
  { const pct = Math.min(100, shieldPct(effs)), t = items.reduce((a, i) => a + i.amount, 0);
    if (!win && pct > 0 && t < 0) items.push({ kind: "shield", label: `Shield ${pct}%: ${pct}% of today's loss cut`, amount: Math.round(-t * pct / 100), mods: [{ kind: "shield", x: pct / 100, why: `Shield: −${pct}% of the loss` }] }); }
  // Daily loss limit ("cap one day's loss"): after every multiplier and shield, one day never costs more than
  // match.dayLossCap divisions of your current rank (a slump with "missed again ×2" × losing streak ×2 could reach −3,200).
  { const cap = r.dayLossCap, t = items.reduce((a, i) => a + i.amount, 0);
    if (cap > 0 && t < 0) { const size = rankInfo(rpBefore).stepSize || STEPS.filter((x) => x.tier.step !== Infinity).at(-1).tier.step, lim = Math.round(cap * size);
      if (-t > lim) items.push({ kind: "cap", label: `Daily loss limit: at most ${cap} divisions a day`, amount: -t - lim }); } }
  // Season climb limit (balance knob, "nobody rushes to Pro"): at most N divisions above where the season began.
  if (r.seasonClimbCap) {
    const row = seasonRow(seasonFor(day).n), from = stepOf(row?.start_rp ?? 0), top = from + r.seasonClimbCap + 1;
    const ceiling = top < STEPS.length ? floorOf(top) - 1 : Infinity, after = rpBefore + items.reduce((a, i) => a + i.amount, 0);
    if (after > ceiling) items.push({ kind: "cap", label: `Season climb limit: +${r.seasonClimbCap} divisions this season`, amount: -(after - Math.max(rpBefore, ceiling)) });
  }
  const delta = items.reduce((a, i) => a + i.amount, 0);
  return { skips, date: day, label: label(day), tier: tier.name, gainKept: gm, mods: cutMod, score, expected, minHeavy, blocked,
    // For the "why" pop-up: the must-do Disciplines today, and the Min share vs its limit.
    checks,
    result: win ? "win" : "loss", delta, rpBefore, rpAfter: Math.max(0, rpBefore + delta), items };
}

const lastRp = (n) => { const d = getDb().prepare("SELECT rp_after FROM rank_days WHERE season = ? ORDER BY day DESC LIMIT 1").get(n); return d ? d.rp_after : seasonRow(n).start_rp; };
const seasonHistory = (n) => getDb().prepare("SELECT date, result FROM rank_days WHERE season = ? ORDER BY day").all(n);

/**
 * Step 1 of scoring: work out the FIRST unscored finished day up to `upTo`, without locking it.
 * Async (Disciplines' scorers may be). Safe to repeat: the only writes are idempotent season rows / the rules snapshot.
 * Returns null when there is nothing to score.
 */
export async function prepareNext(upTo, today = localDate()) {
  if (!setting("core", "practice_start", null)) setSetting("core", "practice_start", today);
  // The open season's rules snapshot follows the current rules (shares can change mid-season); it freezes when the season closes.
  getDb().prepare("UPDATE rank_seasons SET rules = ? WHERE closed_at IS NULL").run(JSON.stringify(rules()));
  const last = getDb().prepare("SELECT MAX(date) AS d FROM rank_days").get().d;
  const day = last ? addDays(last, 1) : setting("core", "practice_start");
  if (day > upTo || day >= today) return null;
  const s = ensureSeason(day);
  const d = await scoreDay(day, { rpBefore: lastRp(s.n), history: seasonHistory(s.n) });
  return { day, last, season: s.n, d };
}
/** Step 2: lock what prepareNext worked out (synchronous; runs inside the subscriber's transaction). */
/** Losses-in-a-row multiplier at tier `tierName` (Balance match.lossStreak.from = { tier: x }: that tier and up), 1 when off. */
export function lossMult(tierName) {
  const from = B.get("match.lossStreak.from") || {}, names = (B.get("rank.tiers") || []).map((x) => x.name), at = names.indexOf(tierName);
  const hit = Object.entries(from).filter(([n]) => names.indexOf(n) >= 0 && at >= names.indexOf(n)).sort((a, b) => names.indexOf(b[0]) - names.indexOf(a[0]))[0];
  return hit ? Number(hit[1]) || 1 : 1;
}
/** Today's stakes ("should be dynamic enough … if I add any new rule of harshness … it should automatically come
 * there"): every rule whose effect hangs on TODAY's result describes it here, next to the rule itself. Each returns
 * { id, tone: "good"|"bad", vars, habits? } or null; the words live in src/handbook/topics.json → stakes[id] (filled by
 * handbook.stakeTexts; test/handbook.test.js fails if a rule has no words). Screens draw the list and know no rule. */
const habitsOf = (its) => its.map((i) => ({ label: i.label.replace(/ \(.*$/, ""), habitId: i.habitId ?? null, module: i.module }));
/** Every kind of scored row the match can make (test/modifiers.test.js: each non-habit kind needs a reach in Balance modifiers.rows). */
export const ROW_KINDS = ["done", "min", "missed", "check", "bonus", "boss", "penalty", "rescue", "shield", "cap", "void", "gate", "minheavy", "bypass", "quest", "rest"];
export const STAKE_RULES = [
  // Rescue: a win right after a losing streak multiplies the day's RP.
  { id: "rescue", fn: ({ d, history }) => { const run = rescueRun(history), rb = rescueBoost(run, d.tier); return rb && { tone: "good", vars: { x: rb.x, run } }; } },
  // Comeback: habits missed last time pay extra when done today (on a won day).
  { id: "comeback", fn: ({ d }) => { const its = d.items.filter((i) => i.kind === "missed" && i.comeback); return its.length && { tone: "good", vars: { n: its.length, rp: its.reduce((a, i) => a + i.comeback, 0) }, habits: habitsOf(its) }; } },
  // Weekly boss: still reachable this week and today counts.
  { id: "boss", fn: ({ today, d }) => {
    // Only bosses today can still help: not beaten / lost, today not already good for it, and not already spoiled (a bypass or a
    // Min-heavy day makes today a bad day for that Discipline — then there is nothing left to decide).
    const open = bossWeek(today, d.items, d.rpBefore).filter((b) => !b.beaten && !b.lost && !d.items.some((i) => i.module === b.module && ["done", "min", "bypass", "minheavy"].includes(i.kind)));
    if (!open.length) return null;
    const b = open.sort((x, y) => (x.possible - x.need) - (y.possible - y.need))[0];        // the closest call first
    return { tone: b.possible - 1 < b.need ? "bad" : "good", vars: { title: b.title, name: nameFor(b.module), good: b.good, need: b.need, rp: b.rp, left: b.possible - b.good, decisive: b.possible - 1 < b.need ? "yes" : "" } };
  } },
  // Losses in a row: another lost day costs more (by rank).
  { id: "loss-streak", fn: ({ d, lossRun }) => lossRun > 0 && d.items.some((i) => i.kind === "missed" && (!i.twice || lossMult(d.tier) > ladderRules().doubleMult)) && { tone: "bad", vars: { x: lossMult(d.tier), run: lossRun } } },   // only while a miss can still get the streak's extra
  // Day-wide multipliers ("whatever impacts everything should be shown at the top … events … weekend bonuses"): every
  // Balance mods tag with `stake: true` found on today's rows (or on the day itself, e.g. a tier's "wins pay less"), one card per
  // tag + source. A habit-only tag (a booster on one habit, missed again) stays on its habit. A list: one stake per group.
  { id: "day-mod", fn: ({ d }) => {
    const mw = B.get("mods") || {}, MT = B.get("modifiers.tags") || {}, groups = new Map();
    const add = (m, row) => { if (MT[m.kind]?.reach !== "group" || MT[m.kind]?.show?.card === false || m.x === 1) return; const k = `${m.kind}|${m.x}|${m.why || ""}`; const g = groups.get(k) || { m, rows: [] }; if (row) g.rows.push(row); groups.set(k, g); };
    for (const m of d.mods || []) add(m, null);
    for (const i of d.items.filter((i) => ["done", "min", "missed"].includes(i.kind))) for (const m of i.mods || []) add(m, i);
    return [...groups.values()].map(({ m, rows }) => ({ tone: m.x > 1 ? "good" : "bad", vars: { kind: m.kind, x: m.x, title: (mw[m.kind]?.key || m.kind).replace(/^./, (c) => c.toUpperCase()), why: m.why || mw[m.kind]?.what || m.kind, n: rows.length, day: rows.length ? "" : "yes" }, habits: rows.length ? habitsOf(rows) : null }));
  } },
  // Whole-day rows (Balance modifiers.rows reach "day" with show.card) get a card while they apply — e.g. a Shield on today — and a
  // day that can no longer be won says why (its failed checks that can't be fixed). Words: topics.json stakes "row:<kind>".
  { id: "day-row", fn: ({ d }) => {
    const RR = B.get("modifiers.rows") || {}, out = [];
    for (const i of d.items) if (RR[i.kind]?.reach === "day" && RR[i.kind]?.show?.card && i.kind !== "gate") out.push({ words: `row:${i.kind}`, tone: i.amount >= 0 ? "good" : "bad", vars: { kind: i.kind, label: i.label, amt: i.amount >= 0 ? `+${i.amount}` : `−${Math.abs(i.amount)}`, pct: i.mods?.[0]?.x != null ? Math.round(i.mods[0].x * 100) : "" } });
    const why = (d.checks || []).filter((c) => !c.ok && c.fixable === false).map((c) => c.text);
    if (why.length && RR.gate?.show?.card) out.push({ words: "row:gate", tone: "bad", vars: { kind: "gate", why: why.join(" · ") } });
    return out;
  } },
  // Missed again: a habit missed last time costs ×2 if missed again today.
  { id: "missed-again", fn: ({ d }) => { const its = d.items.filter((i) => i.kind === "missed" && i.twice); return its.length && { tone: "bad", vars: { n: its.length, x: ladderRules().doubleMult }, habits: habitsOf(its) }; } },
];
function stakesFor(today, d, args) {
  if (d.result === "rest") return [];
  const plain = args.history.filter((h) => h.result !== "rest");
  let lossRun = 0; for (let i = plain.length - 1; i >= 0 && plain[i].result === "loss"; i--) lossRun++;
  const ctx = { today, d, history: args.history, lossRun };
  const out = [];
  // A day that can no longer be won hides the rules that only matter for a win (Balance modifiers.rules … wins: true).
  const cantWin = (d.checks || []).some((c) => !c.ok && c.fixable === false), MR = B.get("modifiers.rules") || {};
  for (const r of STAKE_RULES) { if (cantWin && MR[r.id]?.wins) continue; let v = null; try { v = r.fn(ctx); } catch {} for (const one of [].concat(v || [])) if (one) out.push({ id: r.id, ...one }); }   // a rule may give a list
  return out.sort((a, b) => (a.tone === "good" ? 0 : 1) - (b.tone === "good" ? 0 : 1));
}
/** Each habit's number, explained ("show the total sum … on clicking … how that number is coming"; "if anything new
 * comes, that also should be added"): every line that belongs to ONE habit folds into that habit's row as a part — its own pay or
 * cost (with its multipliers named), its bounce-back, its share of losses in a row. Lines that fold carry `folded: true` and are
 * not shown on their own. Open habits on the live day also get `win`: what doing it at Full adds if the day is won (incl. the
 * rescue multiplier, exact because the rescue multiplies the day's net). The rescue itself stays one line for the day.
 * Display only: totals are unchanged. */
/** Fill {var}s in a breakdown word (topics.json → breakdown) from a values object. */
export const fillVars = (str, v = {}) => String(str ?? "").replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? `⟨?${k}⟩`));
export function explain(d, { W = {}, dayMults = [], live = false, closed = [] } = {}) {
  if (!d?.items) return d;
  // Every word / icon comes from W (handbook.breakdownWords(): topics.json → breakdown, Balance numbers filled in); the day's
  // multipliers-if-won (dayMults: [{ x, icon, label }]) come from the live stakes rules that have a breakdown.dayMult entry.
  const blk = W.blocks || {}, row = (k) => W.rows?.[k] || { icon: "", label: k }, cap = (t) => t ? t[0].toUpperCase() + t.slice(1) : t;
  const mw = B.get("mods") || {}, modTxt = (i) => (i.mods || []).filter((m) => m.kind !== "cut").map((m) => `${(mw[m.kind]?.show === "pct") ? `${Math.round(m.x * 100)}%` : `×${m.x}`} ${mw[m.kind]?.word || m.kind}`).join(", ");
  const bonusPart = (key, v, label) => { const w = W.bonus?.[key]; return { icon: w?.icon ?? "+", label: w?.label ?? label ?? key, v, bonus: key }; };
  const withMults = (parts) => { const out = [...parts]; for (const m of dayMults) if (m.x > 1) out.push({ icon: m.icon, label: m.label, v: Math.round(out.reduce((a, x) => a + x.v, 0) * (m.x - 1)) }); return out; };
  // Over: a habit that has an Over level gets a pointer under its Full box — what Over pays instead (words: notes.over).
  const overNote = (r) => r.overPay > r.full ? fillVars(W.notes?.over, { what: r.overWhat, x: r.overX, over: r.overPay, full: r.full, more: r.overPay - r.full }) : "";
  const box = (title, parts, note) => ({ title, parts, total: parts.reduce((a, x) => a + x.v, 0), ...(note ? { note } : {}) });
  // A pay = its plain part + one line for the tags that make it pay more (booster, event, weekend, Over … — Balance mods tone
  // "pay"; words per kind from W.mods, else the kind's key). `tag`: the row already shows them, so they're not hint icons too.
  const payMods = (r) => (r.mods || []).filter((m) => m.x !== 1 && ["pay", "cut"].includes(mw[m.kind]?.tone));
  const xOf = (ms) => Number(ms.reduce((a, m) => a * m.x, 1).toFixed(2));
  // A multiplier line's Home band (topics.json → breakdown.bands), by context (pay / miss) and whether it adds or takes RP.
  const band = (ctx, v, x) => fillVars(W.bands?.[ctx === "miss" ? (v < 0 ? "miss" : "missLess") : (v > 0 ? "pays" : "paysLess")] ?? "", { x });
  const modLabel = (ms) => ms.map((m) => W.mods?.[m.kind]?.label ? fillVars(W.mods[m.kind].label, m) : `${cap(mw[m.kind]?.key || m.kind)} ×${m.x}`).join(" · ");
  const split = (w, v, plain, ms) => {
    if (!ms.length) return [{ ...w, v }];
    const p0 = Number.isFinite(plain) ? plain : Math.round(v / ms.reduce((a, m) => a * m.x, 1));   // older saved days: no plain field
    return p0 === v ? [{ ...w, v }] : [{ ...w, v: p0 }, { icon: W.mods?.[ms[0].kind]?.icon ?? "×", label: modLabel(ms), v: v - p0, tag: true, x: xOf(ms), band: band("pay", v - p0, xOf(ms)) }];
  };
  const items = d.items.map((i) => ({ ...i }));
  // Every scored row (habits, and rows without a habit id such as Focus's Clean day) — the same set the scoring uses.
  const list = items.filter((i) => ["done", "min", "missed"].includes(i.kind));
  const byHabit = new Map(list.filter((i) => i.habitId).map((i) => [i.habitId, i]));
  for (const r of list) {
    // A multiplied miss = the plain miss + the multipliers' extra on its own line (words per Balance mods kind; `tag`: the row
    // already shows it as a tag, so it isn't a hint icon too).
    const mm = r.kind === "missed" ? (r.mods || []).filter((m) => m.x !== 1 && mw[m.kind]?.tone === "cost") : [];   // tags that change a miss's cost (Balance mods tone)
    if (mm.length && Number.isFinite(r.base) && r.base !== r.amount) {
      const label = mm.map((m) => W.mods?.[m.kind]?.label ? fillVars(W.mods[m.kind].label, m) : `${cap(mw[m.kind]?.key || m.kind)} ×${m.x}`).join(" · ");
      r.parts = [{ ...row("missed"), v: r.base }, { icon: W.mods?.[mm[0].kind]?.icon ?? "×", label, v: r.amount - r.base, tag: true, x: xOf(mm), band: band("miss", r.amount - r.base, xOf(mm)) }];
      continue;
    }
    const pm = r.kind === "missed" ? [] : payMods(r);
    if (pm.length) { r.parts = split(row(r.kind === "min" ? "min" : "done"), r.amount, r.plain, pm); continue; }
    const m = modTxt(r.kind === "missed" ? { mods: (r.mods || []).filter((x) => mw[x.kind]?.tone === "cost") } : r), w = row(r.kind === "missed" ? "missed" : r.kind === "min" ? "min" : r.outcome === "over" ? "over" : "done");
    r.parts = [{ icon: w.icon, label: `${w.label}${m ? ` (${m})` : ""}`, v: r.amount }];
  }
  // A bonus that belongs to one habit (e.g. bounce-back) → that habit's part.
  for (const b of items) if (b.kind === "bonus" && b.habitId && byHabit.has(b.habitId)) { byHabit.get(b.habitId).parts.push(bonusPart(b.icon || b.kind, b.amount, b.label)); b.folded = true; }
  // A day penalty (e.g. losses in a row) → shared over the misses it multiplied (largest remainder: the shares add up exactly).
  for (const p of items.filter((i) => i.kind === "penalty")) {
    // Each miss's share = what the streak adds to it (the same weights the scoring uses: a repeat miss only above its ×2).
    const M = p.mods?.[0]?.x, wt = (r) => !M ? (r.twice ? 0 : r.amount) : r.twice ? Math.min(0, Math.round((r.base ?? r.amount) * (r.sen || 1) * M) - r.amount) : r.amount * (M - 1);   // no ×x (older saved days): by size, repeat misses out
    const hit = list.filter((r) => r.kind === "missed" && wt(r) < 0), base = hit.reduce((a, r) => a + wt(r), 0);
    if (!hit.length || !base) continue;
    const raw = hit.map((r) => (p.amount * wt(r)) / base), fl = raw.map((x) => Math.trunc(x)); let left = p.amount - fl.reduce((a, x) => a + x, 0);
    raw.map((x, k) => [Math.abs(x - fl[k]), k]).sort((a, b) => b[0] - a[0]).forEach(([, k]) => { if (left !== 0) { const s = Math.sign(left); fl[k] += s; left -= s; } });
    hit.forEach((r, k) => fl[k] && r.parts.push({ icon: W.penalty?.icon ?? "", label: fillVars(W.penalty?.label ?? "{label}", p), v: fl[k] })); p.folded = true;
  }
  // A Min that an item made (Streak shield: the miss counted as Min) says so on its own line — live and in history.
  for (const r of list) if (r.kind === "min" && r.held && r.parts[0]) r.parts[0] = { ...r.parts[0], icon: W.rows?.held?.icon ?? r.parts[0].icon, label: fillVars(W.rows?.held?.label ?? "{by}", { by: r.held }), tag: true, good: true, band: fillVars(W.bands?.held ?? "", { by: r.held }) };
  for (const r of list) { r.total = r.parts.reduce((a, x) => a + x.v, 0); r.made = box(blk.made, r.parts); r.why = [r.made]; }
  if (live) for (const r of list) if (r.kind === "done" && r.outcome !== "over" && r.overPay > r.full) r.why = [r.made = { ...r.made, note: overNote(r) }];
  // The live day, while it can still be won (no failed check that can't be fixed, e.g. a bypass or an Emergency day):
  const cantWin = (d.checks || []).some((c) => !c.ok && c.fixable === false);
  if (live && !cantWin) for (const r of list) {   // only the live day has choices left; history shows what happened
    const cb = r.comeback ? [bonusPart("comeback", r.comeback)] : r.parts.filter((x) => x.bonus);   // its own bonuses (e.g. bounce-back)
    if (r.kind === "missed" && r.full) {
      // An open habit: Full / Min / missed.
      const pm = payMods(r);
      r.win = box(blk.full, withMults([...split(row("doneFull"), r.full, r.fullPlain, pm), ...cb]), overNote(r));
      if (r.minPay != null) r.winMin = box(blk.min, withMults([...split(row("doneMin"), r.minPay, r.minPlain, pm), ...cb]), W.notes?.min);
      r.why = [r.win, ...(r.winMin ? [r.winMin] : []), box(blk.miss, r.parts)];
    } else if (r.kind === "min" && r.full > r.amount) {
      // Done at Min: what it gives now (and with the day's multipliers), and doing it at Full instead.
      const ms = dayMults.filter((m) => m.x > 1), t = r.total, withM = withMults([{ v: t }]).reduce((a, x) => a + x.v, 0);
      r.winFull = box(blk.full, withMults([...split(row("doneFull"), r.full, r.fullPlain, payMods(r)), ...cb]), overNote(r));
      r.why = [box(blk.now, r.parts, ms.length ? fillVars(W.notes?.minDayMult, { mults: ms.map((m) => m.label).join(" and "), total: withM }) : ""), r.winFull];
    }
  }
  // A habit held by an item (Streak shield): it is still open — do it and it pays; leave it and it counts as Min (no miss cost).
  // Its "if the day ends without it" box is the held Min (words: rows.held), and its band says so (bands.held). Live only.
  const heldOpen = (r) => live && !cantWin && r.kind === "min" && r.held && !shut0.has(r.habitId);
  const shut0 = new Set(closed);
  for (const r of list) if (heldOpen(r)) {
    r.heldBox = box(blk.miss, r.made.parts);
    r.why = [r.winFull, r.heldBox].filter(Boolean);
  }
  // Every row says its reach (Balance modifiers.rows): the page shows "day" rows on the This-day line, never inside a habit.
  const RR = B.get("modifiers.rows") || {};
  for (const i of items) if (RR[i.kind]) i.reach = RR[i.kind].reach;
  // ONE summary per row that every screen reads ("a single source of truth … no drift"): state, the + and − to
  // show, what Full adds over a Min, and the bands (one per multiplier line of the boxes that apply). Home and Ranked both draw
  // from `show` and the day's `cantWin`; neither works a number out on its own.
  const shut = new Set(closed), sum = (b, f) => (b?.parts || []).filter((p) => f(p.v)).reduce((a, p) => a + p.v, 0);
  const bandsOf = (bs) => bs.filter(Boolean).flatMap((b) => b.parts || []).filter((p) => p.tag && p.band).map((p) => ({ text: p.band, good: p.good ?? p.v > 0 }));
  for (const r of list) {
    const lost = r.kind === "missed" && (shut.has(r.habitId) || !live);
    if (r.kind === "missed" && !lost) r.show = { state: "open", plus: r.win?.total ?? 0, minus: r.total, upFull: 0, bands: bandsOf([r.win, r.why[r.why.length - 1]]) };
    else if (r.kind === "missed") { r.why = [r.made]; delete r.win; delete r.winMin; r.show = { state: "lost", plus: 0, minus: r.total, upFull: 0, bands: bandsOf([r.made]) }; }   // locked / past: only what happened
    else if (heldOpen(r)) r.show = { state: "open", held: r.held, plus: r.winFull?.total ?? 0, minus: 0, upFull: 0, bands: bandsOf([r.heldBox]) };
    // Done / Min: + = the NET pay (a pay cut like the tier's lowers it, it is not a cost); − only if the row nets negative.
    else if (r.kind === "min") r.show = { state: "min", plus: live && cantWin ? 0 : Math.max(0, r.total), minus: Math.min(0, r.total), upFull: live && !cantWin && r.winFull ? Math.max(0, r.winFull.total - r.total) : 0, bands: bandsOf([r.made]) };
    else r.show = { state: "done", plus: Math.max(0, r.total), minus: Math.min(0, r.total), upFull: 0, bands: bandsOf([r.made]), over: r.outcome === "over" };
  }
  return { ...d, items, cantWin };
}
/** Rescue multiplier for a day that follows `lossRun` lost days, at tier `tierName` (Balance quests.rescue): null when there is
 * no rescue; else { step, x }. Step 1 = the first rescue of the streak; the list's last value is the cap; rpBoostFrom swaps the
 * list from a named tier upward. Shared by the scoring above and the rescue quest card. */
export function rescueBoost(lossRun, tierName) {
  const rc = B.get("quests.rescue") || {}, need = rc.afterLosses ?? 2;
  if (lossRun < need || !Array.isArray(rc.rpBoost) || !rc.rpBoost.length) return null;
  const names = (B.get("rank.tiers") || []).map((x) => x.name), at = names.indexOf(tierName);
  const from = Object.entries(rc.rpBoostFrom || {}).filter(([n]) => names.indexOf(n) >= 0 && at >= names.indexOf(n)).sort((a, b) => names.indexOf(b[0]) - names.indexOf(a[0]))[0];
  const list = from ? from[1] : rc.rpBoost, step = lossRun - need + 1, x = Number(list[Math.min(step, list.length) - 1]) || 1;
  return x > 1 ? { step, x } : null;
}
/** The losing streak that counts for the rescue (newest first): rest days are skipped; an Emergency day (any lose_day item)
 * RESETS it ("make rescue one reset if emergency card is used") — it ends the count, and the losses before it
 * don't count either. The losses-in-a-row penalty still uses the plain streak. */
function rescueRun(history) {
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]; if (h.result === "rest") continue;
    if (h.result !== "loss" || (h.date && losesDay(effectsOn(h.date)))) break;
    n++;
  }
  return n;
}
/** Today's rescue offer, from the live season (for the quest card): { step, x } or null. */
export function rescueToday(today = localDate()) {
  if (isRestDay(today)) return null;                              // a rest day can't be won
  const { rpBefore, history } = liveArgs(today);                  // rank_days holds only finished days
  const run = rescueRun(history), rb = rescueBoost(run, STEPS[rankInfo(rpBefore).step].tier.name);
  return rb && { ...rb, run };                                    // run = lost days in a row it would end (shown in words)
}
export function commitScored(p) {
  const last = getDb().prepare("SELECT MAX(date) AS d FROM rank_days").get().d;
  if (last !== p.last) throw new Error(`scored days changed while ${p.day} was being scored; will redo`);
  const dayNo = Math.round((new Date(p.day + "T12:00:00") - new Date(seasonRow(p.season).start + "T12:00:00")) / 86400000) + 1;
  freezeDay(p.day);                                // Habits records the day's measured values: the scored day stays as scored
  recordDay(p.season, { ...p.d, day: dayNo });
  return { ...p.d, season: p.season };
}

/** Score and lock every finished day not yet scored, directly (sandbox / tests). The app does this through events (src/wire.js). */
export async function tick(today = localDate()) {
  const out = [];
  checkLevelUps(today);       // Kaizen 2.0: a Monday after N steady weeks opens the next level (before that day is scored)
  { const start = setting("core", "practice_start", null) || today, last = getDb().prepare("SELECT MAX(date) AS d FROM rank_days").get().d, first = last ? addDays(last, 1) : start;
    if (first < today) try { backup.beforeScoring(first); } catch (e) { console.error("[backup]", e.message); } }
  for (let p; (p = await prepareNext(addDays(today, -1), today)); ) out.push(commitScored(p));
  return out;
}

/** Today so far (not stored): what the day would score if it ended now. */
/** The arguments today's live score uses (RP before today, this season's results so far). */
export function liveArgs(today = localDate()) { const s = ensureSeason(today); return { rpBefore: lastRp(s.n), history: seasonHistory(s.n) }; }
export async function liveToday(today = localDate()) {
  const s = ensureSeason(today);
  checkLevelUps(today);
  const args = { rpBefore: lastRp(s.n), history: seasonHistory(s.n) }, d = await scoreDay(today, args);
  // Free skips (soft habits): what doing it at Full would pay, priced by the real engine ("it should show the positive").
  const previews = [];
  for (const k of d.skips || []) {
    const r = await scoreDay(today, { ...args, override: new Map([[`${k.module}:${k.key}`, "full"]]) });
    const row = r.items.find((i) => i.habitId === k.habitId && i.kind === "done");
    if (row) previews.push({ habitId: k.habitId, module: k.module, label: k.label, full: row.full ?? row.amount });
  }
  delete d.skips;
  const dayNo = Math.round((new Date(today + "T12:00:00") - new Date(seasonRow(s.n).start + "T12:00:00")) / 86400000) + 1;
  // Items used on today (shown on Today's match, with ↩ to take back until midnight): generic, from the effects themselves.
  // One chip per USE (an item may have several algorithms, e.g. Emergency day = hold_day + lose_day; e2e IFX7, 4 Dec).
  const byUse = new Map();
  for (const e of effectsOn(today).filter((x) => x.source?.type === "item")) {
    const u = byUse.get(e.source.use) || { item: e.source.id, name: e.source.name, use: e.source.use, kind: e.kind, kinds: [], habitId: e.habitId ?? null, amount: e.amount ?? null };
    u.kinds.push(e.kind); byUse.set(e.source.use, u);
  }
  const onToday = [...byUse.values()];
  // Each habit's picked icon (spec.icon), for the live chips only: never saved into the scored day.
  const icons = pickedIcons(), colors = pickedColors();    // from Habits (never its table)
  // Today's stakes ("after a lost day … really highlight what they will get if they work hard"): the live rules
  // that hang on today's result, from the same engine numbers. Shown on Home and above Today's match.
  const stakes = stakesFor(today, d, args);
  return { ...d, stakes, previews, onToday, icons, colors, day: dayNo, live: true, projected: d.delta, delta: null, rpAfter: d.rpBefore, rankAfter: rankInfo(d.rpBefore).label, rankUp: false, rankDown: false };
}
