import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, getDb, setSetting } from "../src/db.js";
import { provide, _resetScorers } from "../src/scoring.js";
import { tick, liveToday, scoreDay, bossWeek, explain, STAKE_RULES } from "../src/match.js";
import { breakdownWords } from "../src/handbook.js";
import { rankView } from "../src/rank.js";
import { listSeasons } from "../src/history.js";
import * as B from "../src/balance/index.js";

// Two fake Disciplines: "lv" uses level weights, "ab" uses absolute RP (like a habit counted from another app).
function setup({ start, doneOn = () => true }) {
  _resetDb(); _resetScorers();
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  for (const id of ["lv", "ab"]) ins.run(id, JSON.stringify({ id, name: id.toUpperCase(), ui: { color: "#ffffff", icon: "<path/>" }, progression: { power: { goodDay: "x" }, boss: [{ key: "b", title: "Boss " + id, desc: "x", need: 6 }] } }));
  setSetting("core", "match_rules", { shares: { lv: 50, ab: 50 }, levels: { "lv:q": { gain: "big", miss: "big" } }, winStreakBonus: 40, winStreakFrom: 3 });
  setSetting("core", "practice_start", start);
  provide("lv", (day) => [{ key: "q", label: "Level quest", type: "core", done: doneOn(day, "lv") }]);
  provide("ab", (day) => [{ key: "q", label: "Abs quest", type: "core", done: doneOn(day, "ab"), rp: { gain: 50, miss: 40 } }, { key: "x", label: "Extra", type: "bonus", amount: 3 }]);
}

test("scores each finished day once, locks it, and catches up after sleep", async () => {
  setup({ start: "2026-12-01" });
  const a = await tick("2026-12-04");
  assert.deepEqual(a.map((d) => d.date), ["2026-12-01", "2026-12-02", "2026-12-03"], "slept for days → all scored in order");
  assert.equal((await tick("2026-12-04")).length, 0, "nothing scored twice");
  const d = getDb().prepare("SELECT * FROM rank_days ORDER BY date").all();
  assert.equal(d[0].result, "win"); assert.equal(d[0].score, 100);
  assert.equal(d[1].rp_before, d[0].rp_after, "RP carries day to day");
  assert.ok(JSON.parse(d[0].items).some((i) => i.label === "Abs quest" && i.amount === 50), "absolute RP used as-is");
  assert.equal(listSeasons()[0].name, "Test season");
});

test("losses: absolute miss RP, bypasses always count; no day-level losing-streak multiplier (Balance v6)", async () => {
  setup({ start: "2026-12-01", doneOn: () => false });
  getDb().prepare("INSERT INTO rp_ledger (ts, day, module, kind, amount, reason) VALUES (0, '2026-12-02', 'focus', 'pass', -60, '30-min pass')").run();
  await tick("2026-12-04");
  const d = getDb().prepare("SELECT * FROM rank_days ORDER BY date").all().map((r) => ({ ...r, items: JSON.parse(r.items) }));
  assert.ok(d.every((x) => x.result === "loss"));
  assert.ok(d[0].items.some((i) => i.label === "Abs quest" && i.amount === -40));
  assert.ok(d[1].items.some((i) => i.kind === "bypass" && i.amount === -60));
  // Losses in a row (Balance match.lossStreak.from; by rank, the same every lost day, never on top of "missed again").
  const { lossMult } = await import("../src/match.js"), mult = lossMult(d[1].rank_before.split(" ")[0]);
  if (mult > 1) {
    const pen = d[1].items.find((i) => i.kind === "penalty" && i.label === `Losses in a row ×${mult}`);
    assert.ok(pen, `2nd loss in a row: ×${mult}`);
    // Focus passes are never multiplied (and the weekly boss never shrinks it): the base is the day's other lines
    const base = d[1].items.filter((i) => i.kind === "missed" && !i.twice).reduce((a, i) => a + i.amount, 0);
    assert.ok(d[1].items.some((i) => i.kind === "bypass"), "this day has a −60 pass");
    assert.equal(pen.amount, Math.round(base * (mult - 1)), `penalty = the misses not already ×2 (${base}) × ${mult - 1}; never the pass`);
  }
  else assert.ok(!d[1].items.some((i) => i.kind === "penalty"), "losing streaks off: no extra cost");
});

test("practice rolls into Season 1 at 0 RP; practice is closed and still viewable", async () => {
  setup({ start: "2026-12-30" });
  await tick("2027-01-03");
  const s = listSeasons();
  assert.deepEqual(s.map((x) => [x.n, x.closed]), [[0, true], [1, false]]);
  const first = getDb().prepare("SELECT * FROM rank_days WHERE season = 1 ORDER BY day LIMIT 1").get();
  assert.equal(first.rp_before, 0, "practice never carries into Season 1");
  assert.equal(first.day, 1);
  assert.equal(rankView({ season: 0 }).days.length, 2);
});

test("today is live (not stored) and shows on Ranked", async () => {
  setup({ start: "2026-12-01" });
  await tick("2026-12-03");
  const live = await liveToday("2026-12-03");
  assert.equal(live.live, true); assert.ok(live.projected > 0);
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM rank_days WHERE date = '2026-12-03'").get().n, 0);
  const v = rankView({ live });
  assert.equal(v.today.date, "2026-12-03"); assert.equal(v.season.practice, true);
});

test("weekly boss: Sunday checks Mon–Sun; ≥ need good days → boss RP × share; else nothing", async () => {
  setup({ start: "2027-01-04", doneOn: (day, mod) => mod === "lv" || day !== "2027-01-06" });   // Mon 4 Jan; "ab" misses Wed
  await tick("2027-01-11");
  const sun = getDb().prepare("SELECT items, rp_before FROM rank_days WHERE date = '2027-01-10'").get();
  const bosses = JSON.parse(sun.items).filter((i) => i.kind === "boss");
  assert.deepEqual(bosses.map((b) => b.module).sort(), ["ab", "lv"], "lv 7/7 and ab 6/7 both beat a need of 6");
  assert.ok(bosses.every((b) => b.amount === Math.round(300 * 50 / 100)), "Bronze boss 300 × 50% share");
  assert.match(bosses.find((b) => b.module === "ab").label, /6\/7/);
  const sat = JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = '2027-01-09'").get().items);
  assert.ok(!sat.some((i) => i.kind === "boss"), "only Sundays");
});

// Boss cards: Day shows each weekly boss live. ONE function (bossWeek) feeds both the card and Sunday's pay.
test("BW1 bossWeek mid-week: good days so far, what's still possible, lost once it can't be reached", async () => {
  // Mon 4 Jan start; "ab" misses Mon + Tue → with a need of 6 it can still reach 5 at most → lost by Wednesday.
  setup({ start: "2027-01-04", doneOn: (day, mod) => mod === "lv" || day > "2027-01-05" });
  await tick("2027-01-06");                                    // Mon + Tue scored
  const live = await liveToday("2027-01-06");                  // Wed, today: both done (doneOn says so)
  const w = bossWeek("2027-01-06", live.items, live.rpBefore), by = Object.fromEntries(w.map((b) => [b.module, b]));
  assert.deepEqual(Object.keys(by).sort(), ["ab", "lv"], "one boss per Discipline with a share");
  assert.equal(by.lv.start, "2027-01-04"); assert.equal(by.lv.end, "2027-01-10");
  assert.equal(by.lv.good, 3, "lv: Mon + Tue scored good + today good");
  assert.equal(by.lv.possible, 7); assert.equal(by.lv.lost, false); assert.equal(by.lv.beaten, false);
  assert.equal(by.ab.good, 1, "ab: only today"); assert.equal(by.ab.possible, 5, "1 + Thu–Sun");
  assert.equal(by.ab.lost, true, "5 < 6: can't be beaten this week");
  assert.equal(by.lv.rp, Math.round(300 * 50 / 100), "pays the boss RP × share, as on Sunday");
});

test("BW2b days before the season start never count as possible (a season starting mid-week)", async () => {
  // Season 4 starts Thu 1 Apr 2027; its first boss week is Mon 29 Mar – Sun 4 Apr: Mon–Wed are not this season's days.
  setup({ start: "2027-04-01", doneOn: () => true });
  const live = await liveToday("2027-04-01");
  const lv = bossWeek("2027-04-01", live.items, live.rpBefore).find((b) => b.module === "lv");
  assert.equal(lv.possible, 4, "Thu (today) + Fri–Sun; Mon–Wed are before the season"); assert.equal(lv.lost, true, "4 < 6: shown as out of reach, not as winnable");
});

test("WHY: the engine's win checks are ONE list; win ⇔ every check passes; the ⓘ shows that list", async () => {
  setup({ start: "2027-01-04", doneOn: () => false });
  const lose = await liveToday("2027-01-06");
  assert.ok(Array.isArray(lose.checks) && lose.checks.length >= 1);
  for (const c of lose.checks) { assert.equal(typeof c.ok, "boolean"); assert.ok(c.text); }
  assert.equal(lose.result === "win", lose.checks.every((c) => c.ok));
  for (const id of lose.blocked) assert.ok(lose.checks.some((c) => c.id === `gate:${id}` && !c.ok), `blocked ${id} shows as a failed check`);
  setup({ start: "2027-01-04", doneOn: () => true });
  const won = await liveToday("2027-01-06");
  assert.equal(won.result, "win"); assert.ok(won.checks.every((c) => c.ok), "a won day: every check passes");
});

test("BW2 today not done yet still counts as possible; a Mac-off (unscored) past day is never counted as lost", async () => {
  setup({ start: "2027-01-04", doneOn: () => false });
  // Nothing scored at all (the Mac slept Mon–Tue): those days are unknown, so still possible.
  const live = await liveToday("2027-01-06");
  const lv = bossWeek("2027-01-06", live.items, live.rpBefore).find((b) => b.module === "lv");
  assert.equal(lv.good, 0); assert.equal(lv.possible, 7); assert.equal(lv.lost, false);
});

test("BW3 Sunday's boss rows come from bossWeek: same modules, same counts, same RP", async () => {
  setup({ start: "2027-01-04", doneOn: (day, mod) => mod === "lv" || day !== "2027-01-06" });
  await tick("2027-01-10");                                    // Mon–Sat scored
  const sunday = await scoreDay("2027-01-10", { rpBefore: getDb().prepare("SELECT rp_after FROM rank_days WHERE date = '2027-01-09'").get().rp_after });
  const rows = sunday.items.filter((i) => i.kind === "boss");
  const pre = sunday.items.filter((i) => !["bypass", "quest", "gate", "void", "penalty", "shield", "cap"].includes(i.kind) && !(i.kind === "bonus" && !i.module));
  const w = bossWeek("2027-01-10", pre, sunday.rpBefore).filter((b) => b.beaten);
  assert.deepEqual(rows.map((r) => [r.module, r.amount]).sort(), w.map((b) => [b.module, b.rp]).sort());
  assert.ok(w.every((b) => b.good >= 6 && !b.lost));
});

test("achievements come from real scored days and Discipline counts", async () => {
  setup({ start: "2027-01-04" });
  const { provideMetrics } = await import("../src/scoring.js");
  provideMetrics("ab", () => ({ interviews: 2 }));
  await tick("2027-01-09");
  const { evaluate, context } = await import("../src/achievements.js");
  const groups = [
    { id: "ranked", name: "Ranked", achievements: [{ key: "w3", rarity: "common", goal: { metric: "win_streak", target: 3 } }] },
    { id: "lv", name: "LV", achievements: [{ key: "g", rarity: "common", goal: { metric: "good_days_total", target: 5 } }, { key: "w", rarity: "rare", goal: { metric: "good_days_window", target: 6, window: 7 } }] },
    { id: "ab", name: "AB", achievements: [{ key: "i", rarity: "rare", goal: { metric: "interviews", target: 1 } }] },
  ];
  const a = Object.fromEntries(evaluate(groups, context(groups, "2027-01-09")).map((x) => [x.key, x]));
  assert.equal(a.w3.value, 5); assert.equal(a.w3.earned, true);
  assert.equal(a.g.value, 5); assert.equal(a.g.earned, true); assert.equal(a.g.earnedOn, "2027-01-09");
  assert.equal(a.w.value, 5); assert.equal(a.w.earned, false, "5 of 7 is not 6 of 7 yet");
  assert.equal(a.i.value, 2); assert.equal(a.i.earned, true);
});

// Dry runs: a lost day pays nothing, gates block a win, quest weights are paid through the share.
test("a lost day pays nothing: gains are voided per Discipline, only misses count", async () => {
  setup({ start: "2026-12-01", doneOn: (day, m) => m === "lv" });
  const d = await scoreDay("2026-12-01", { rpBefore: 1000 });
  assert.equal(d.result, "loss");
  const gain = d.items.filter((i) => i.module === "lv" && i.kind === "done").reduce((a, i) => a + i.amount, 0);
  assert.ok(gain > 0);
  assert.ok(d.items.some((i) => i.kind === "void" && i.module === "lv" && i.amount === -gain), "lv's gain voided");
  assert.ok(d.delta < 0, "a lost day can only go down");
});

test("gates: a gated Discipline with nothing done blocks the win; Min opens it; a bypass blocks it", async () => {
  setup({ start: "2026-12-01", doneOn: (day, m) => m === "lv" });
  setSetting("core", "match_rules", { shares: { lv: 90, ab: 10 }, levels: { "lv:q": { gain: "big", miss: "big" } }, gates: ["ab"], winStreakBonus: 40, winStreakFrom: 3 });
  let d = await scoreDay("2026-12-01", { rpBefore: 0 });
  assert.ok(d.score >= d.expected, "score alone would win");
  assert.equal(d.result, "loss"); assert.deepEqual(d.blocked, ["ab"]);
  assert.ok(d.items.some((i) => i.kind === "gate" && i.module === "ab"));
  provide("ab", () => [{ key: "q", label: "Abs quest", type: "core", outcome: "min", weight: { gain: 50, miss: 40 } }]);
  d = await scoreDay("2026-12-01", { rpBefore: 0 });
  assert.equal(d.result, "win", "Min in the gated Discipline is enough to open the gate");
  getDb().prepare("INSERT INTO rp_ledger (ts, day, module, kind, amount, reason) VALUES (0, '2026-12-01', 'ab', 'pass', -60, 'pass')").run();
  d = await scoreDay("2026-12-01", { rpBefore: 0 });
  assert.equal(d.result, "loss", "a bypass in a gated Discipline blocks the win");
});

test("quest weights are relative and paid through the share; pays multiplies (weekend ×1.5)", async () => {
  setup({ start: "2026-12-01" });
  provide("ab", () => [{ key: "a", label: "A", type: "core", done: true, weight: { gain: 50, miss: 40 } }, { key: "b", label: "B", type: "core", done: true, weight: { gain: 70, miss: 30 }, pays: 1.5 }]);
  const d = await scoreDay("2026-12-01", { rpBefore: 0 });
  const a = d.items.find((i) => i.key === "a").amount, b = d.items.find((i) => i.key === "b").amount;
  assert.notEqual(a, 50, "no longer a flat +50");
  assert.ok(Math.abs(b / a - (70 / 50) * 1.5) < 0.05, "ratio follows the weights × pays");
});

test("daily loss limit: one day never costs more than match.dayLossCap divisions", async () => {
  const B = await import("../src/balance/index.js"), { rankInfo } = await import("../src/rank.js");
  setup({ start: "2026-12-01", doneOn: () => false });   // nothing done for a week: every day lost, the streak ×1.5 → ×2
  B.set("match.dayLossCap", 0.1, { force: true, reason: "test: a tiny cap so it must fire" });
  await tick("2026-12-07");
  const days = getDb().prepare("SELECT rp_before, delta, items FROM rank_days ORDER BY date").all().map((d) => ({ ...d, items: JSON.parse(d.items) }));
  for (const d of days) { const lim = Math.round(0.1 * (rankInfo(d.rp_before).stepSize || 1000)); assert.ok(d.delta >= -lim - 1 || d.rp_before + d.delta <= 0, `a day cost ${d.delta}, more than the cap ${lim}`); }
  assert.ok(days.some((d) => d.items.some((i) => i.kind === "cap" && /Daily loss limit/.test(i.label))), "the limit line appears on the receipt");
});

// One number per habit: every row's total = its parts; a day penalty is shared over the non-repeat misses (rows
// without a habit id too) and the shares add up exactly; a habit's own bonus folds into it; the live day shows Full / Min / missed
// boxes with the day's multipliers. All words come from topics.json → breakdown (W) — nothing hard-coded.
const W = breakdownWords();
// The mechanism stays generic: a day multiplier given to explain() becomes a line in the "if" boxes. The shipped config folds none
// (the rescue shows only in its Today-decides-it card), so these tests pass one in by hand.
const RESCUE = (x) => [{ x, icon: "🛟", label: `Rescue ×${x} (if the day is won)` }];
const parts = (b) => b.parts.map((p) => [p.label, p.v]);
test("explain: per-row totals add up to the day", () => {
  const d = { live: true, items: [
    { kind: "missed", habitId: 1, label: "Wake", amount: -26, full: 20, comeback: 5 },
    { kind: "missed", habitId: 2, label: "Teeth", amount: -15, full: 15, twice: true },
    { kind: "missed", label: "Clean day", amount: -43, full: 35 },
    { kind: "done", habitId: 3, label: "Meditation", amount: 10 },
    { kind: "bonus", habitId: 3, icon: "comeback", label: "Bounce-back", amount: 2 },
    { kind: "penalty", label: "Losses in a row ×1.5", amount: -35 },
    { kind: "bypass", label: "Pay & watch", amount: -60 },
  ] };
  const e = explain(d, { W, dayMults: RESCUE(1.5), live: true }), by = (l) => e.items.find((i) => i.label === l);
  const sumAll = d.items.reduce((a, i) => a + i.amount, 0);
  const shown = e.items.filter((i) => !i.folded).reduce((a, i) => a + (i.total ?? i.amount), 0);
  assert.equal(shown, sumAll, "rows + unfolded lines = the day");
  assert.ok(by("Losses in a row ×1.5").folded && by("Bounce-back").folded);
  assert.equal(by("Teeth").total, -15, "a repeat miss takes no share (never stacked)");
  assert.equal(by("Wake").total + by("Clean day").total, -26 - 43 - 35);
  assert.ok(by("Clean day").parts.some((p) => p.label === "Losses in a row ×1.5"), "rows without a habit id get their share");
  assert.deepEqual(parts(by("Meditation").made), [[W.rows.done.label, 10], [W.bonus.comeback.label, 2]]);
  assert.deepEqual(parts(by("Wake").win), [[W.rows.doneFull.label, 20], [W.bonus.comeback.label, 5], [RESCUE(1.5)[0].label, 13]]);
  assert.equal(by("Wake").win.total, 38); assert.equal(by("Wake").win.title, W.blocks.full);
  assert.deepEqual(by("Wake").why.map((b) => b.title), [W.blocks.full, W.blocks.miss], "no Min version → Full and missed only");
  assert.equal(explain(d, { W, live: true }).items.find((i) => i.label === "Wake").win.total, 25, "no day multiplier → no extra line");
});
test("explain: history and can't-win days show only what happened", () => {
  const d = { items: [{ kind: "missed", habitId: 1, label: "Wake", amount: -26, full: 20, minPay: 4 }] };
  assert.deepEqual(explain(d, { W }).items[0].why.map((b) => b.title), [W.blocks.made], "a past day: one box");
  const c = { ...d, checks: [{ ok: false, fixable: false }] };
  assert.equal(explain(c, { W, dayMults: RESCUE(1.5), live: true }).items[0].win, undefined, "can't be won → nothing to gain");
});
test("explain: a multiplied miss shows the plain miss + the multiplier's extra, words by mods kind (−26 −26 = −52)", () => {
  const d = { items: [{ kind: "missed", habitId: 1, label: "Wake", base: -26, amount: -52, mult: 2, mods: [{ kind: "twice", x: 2 }] }] };
  const p = explain(d, { W }).items[0].parts;
  assert.deepEqual(p.map((x) => [x.label, x.v]), [[W.rows.missed.label, -26], [W.mods.twice.label.replace("{x}", 2), -26]]);
  assert.equal(p[1].tag, true, "already a tag on the row → not a hint icon");
});
test("explain: an open habit with a Min version gets the Min box (bonus and day multiplier included) and its note", () => {
  const d = { items: [{ kind: "missed", habitId: 1, label: "Wake", amount: -26, full: 25, minPay: 5, comeback: 5 }, { kind: "missed", habitId: 2, label: "Pills", amount: -10, full: 10 }] };
  const [w, p] = explain(d, { W, dayMults: RESCUE(1.5), live: true }).items;
  assert.deepEqual(parts(w.winMin), [[W.rows.doneMin.label, 5], [W.bonus.comeback.label, 5], [RESCUE(1.5)[0].label, 5]]);
  assert.equal(w.winMin.total, 15); assert.equal(w.winMin.note, W.notes.min); assert.doesNotMatch(w.winMin.note, /\{\{/);
  assert.deepEqual(w.why.map((b) => b.title), [W.blocks.full, W.blocks.min, W.blocks.miss]);
  assert.equal(p.winMin, undefined, "no Min version → no Min box");
});
test("explain: a live Min row shows Now-at-Min (with what the day multiplier makes of it) and the full 'at Full' box", () => {
  const d = { items: [{ kind: "min", habitId: 1, label: "Water", amount: 2, full: 10 }, { kind: "bonus", habitId: 1, icon: "comeback", label: "Bounce-back", amount: 2 }] };
  const w = explain(d, { W, dayMults: RESCUE(1.25), live: true }).items[0];
  assert.deepEqual(parts(w.winFull), [[W.rows.doneFull.label, 10], [W.bonus.comeback.label, 2], [RESCUE(1.25)[0].label, 3]]);
  assert.equal(w.winFull.total, 15);
  assert.deepEqual(w.why.map((b) => b.title), [W.blocks.now, W.blocks.full]); assert.match(w.why[0].note, /\+5/);
  const n = explain(d, { W, live: true }).items[0]; assert.equal(n.winFull.total, 12); assert.equal(n.why[0].note, undefined);
});
test("breakdown config: no day multiplier is folded into habit numbers (Ranked and Home show the same habit values)", () => {
  assert.deepEqual(Object.keys(W.dayMult || {}), []);
});
test("explain: a boosted habit shows its plain pay + a Booster line (live Full box too; older days without `plain` derive it)", () => {
  const boost = [{ kind: "boost", x: 1.5 }];
  const done = explain({ items: [{ kind: "done", habitId: 1, label: "Water", amount: 15, plain: 10, mods: boost }] }, { W }).items[0];
  assert.deepEqual(done.parts.map((p) => [p.label, p.v]), [[W.rows.done.label, 10], [W.mods.boost.label.replace("{x}", 1.5), 5]]);
  assert.equal(done.parts[1].tag, true);
  const old = explain({ items: [{ kind: "done", habitId: 1, label: "Water", amount: 13, mods: boost }] }, { W }).items[0];
  assert.deepEqual(old.parts.map((p) => p.v), [9, 4], "13 / 1.5 → 9 plain + 4");
  const open = explain({ items: [{ kind: "missed", habitId: 1, label: "Water", amount: -26, full: 15, fullPlain: 10, mods: boost }] }, { W, live: true }).items[0];
  assert.deepEqual(open.win.parts.map((p) => [p.label, p.v]), [[W.rows.doneFull.label, 10], [W.mods.boost.label.replace("{x}", 1.5), 5]]);
});
test("explain: multiplier lines carry their Home band (text from config; helps / hurts by sign)", () => {
  const boost = explain({ items: [{ kind: "done", habitId: 1, label: "Water", amount: 15, plain: 10, mods: [{ kind: "boost", x: 1.5 }] }] }, { W }).items[0];
  assert.equal(boost.parts[1].band, W.bands.pays.replace("{x}", 1.5));
  const miss = explain({ items: [{ kind: "missed", habitId: 1, label: "Wake", base: -26, amount: -52, mods: [{ kind: "twice", x: 2 }] }] }, { W }).items[0];
  assert.equal(miss.parts[1].band, W.bands.miss.replace("{x}", 2)); assert.ok(miss.parts[1].v < 0);
});
test("stakes: day-wide tags (Balance mods.stake) get one card per tag + source; a habit-only booster does not", () => {
  const rule = STAKE_RULES.find((r) => r.id === "day-mod");
  const d = { mods: [], items: [
    { kind: "missed", habitId: 1, label: "Calls made", mods: [{ kind: "weekend", x: 1.5 }] },
    { kind: "done", habitId: 2, label: "Pages read", mods: [{ kind: "weekend", x: 1.5 }] },
    { kind: "done", label: "Clean day", mods: [{ kind: "event", x: 1.25, why: "Focus week: pays ×1.25" }] },
    { kind: "done", habitId: 3, label: "Water", mods: [{ kind: "boost", x: 1.5 }] },
  ] };
  const out = rule.fn({ d });
  assert.deepEqual(out.map((o) => [o.vars.kind, o.vars.x, o.vars.n]).sort(), [["event", 1.25, 1], ["weekend", 1.5, 2]]);
  const cut = rule.fn({ d: { mods: [{ kind: "cut", x: 0.8, why: "Legendary: every win pays 80%" }], items: [] } });
  assert.equal(cut[0].tone, "bad"); assert.equal(cut[0].vars.day, "yes");
});
test("explain: a habit with an Over level gets a pointer under its Full box (live: open, Min, done at Full)", () => {
  const open = explain({ items: [{ kind: "missed", habitId: 1, label: "Learn", amount: -99, full: 81, overPay: 97, overX: 1.2, overWhat: "120 min" }] }, { W, live: true }).items[0];
  assert.equal(open.win.note, W.notes.over.replace("{what}", "120 min").replace("{x}", 1.2).replace("{over}", 97).replace("{full}", 81).replace("{more}", 16));
  const done = explain({ items: [{ kind: "done", habitId: 1, label: "Learn", outcome: "full", amount: 81, plain: 81, full: 81, overPay: 97, overX: 1.2, overWhat: "120 min" }] }, { W, live: true }).items[0];
  assert.match(done.why[0].note, /×1\.2/);
  const none = explain({ items: [{ kind: "missed", habitId: 2, label: "Wake", amount: -26, full: 25 }] }, { W, live: true }).items[0];
  assert.equal(none.win.note, undefined, "no Over level → no pointer");
});
test("explain: one summary per row (show) — the numbers every screen reads", () => {
  const d = { items: [
    { kind: "missed", habitId: 1, label: "Wake", amount: -26, base: -26, full: 25, comeback: 5, mods: [] },
    { kind: "missed", habitId: 2, label: "Teeth", amount: -30, base: -15, full: 15, mods: [{ kind: "twice", x: 2 }] },
    { kind: "min", habitId: 3, label: "Water", amount: 2, plain: 2, full: 10 },
    { kind: "done", habitId: 4, label: "Meditation", amount: 15, plain: 10, mods: [{ kind: "boost", x: 1.5 }] },
  ] };
  const [w, t, m, med] = explain(d, { W, live: true, closed: [2] }).items;
  assert.deepEqual([w.show.state, w.show.plus, w.show.minus], ["open", 30, -26]);
  assert.deepEqual([t.show.state, t.show.minus, t.why.length], ["lost", -30, 1], "closed → lost, one box");
  assert.deepEqual(t.show.bands, [{ text: W.bands.miss.replace("{x}", 2), good: false }]);
  assert.deepEqual([m.show.state, m.show.plus, m.show.upFull], ["min", 2, 8]);
  assert.deepEqual([med.show.plus, med.show.bands[0].good], [15, true], "a booster band stays after done");
  const no = explain({ ...d, checks: [{ ok: false, fixable: false }] }, { W, live: true }).items;
  assert.equal(no[2].show.plus, 0, "can't be won → Min pays 0"); assert.equal(no[0].show.plus, 0);
});
test("explain: a pay cut (tier: wins pay less) — done/Min show the NET pay, not the pre-cut one; a missed row's label lists only costs", () => {
  const cut = { kind: "cut", x: 0.8, why: "Mythic: every win pays 80%" };
  const d = { items: [
    { kind: "done", habitId: 1, label: "Wake", amount: 16, plain: 20, mods: [cut] },
    { kind: "min", habitId: 2, label: "Water", amount: 3, plain: 4, full: 16, mods: [cut] },
    { kind: "missed", habitId: 3, label: "Teeth", amount: -26, base: -26, full: 16, mods: [cut, { kind: "boost", x: 1.5 }] },
  ] };
  const [w, m, t] = explain(d, { W }).items;
  assert.deepEqual([w.show.plus, w.show.minus], [16, 0], "done: + is what it really paid");
  assert.deepEqual([m.show.plus, m.show.minus], [3, 0]);
  assert.ok(!/Booster|boost/i.test(t.why[0].parts[0].label), "a pay tag is not part of what a miss cost");
});
test("explain: losses in a row at Pro (×3) — a repeat miss costs ×3, never less than a first miss (bigger of the two, not both)", () => {
  const d = { items: [
    { kind: "missed", habitId: 1, label: "Wake", amount: -26, base: -26, sen: 1, full: 20, mods: [] },
    { kind: "missed", habitId: 2, label: "Teeth", amount: -30, base: -15, sen: 1, twice: true, full: 15, mods: [{ kind: "twice", x: 2 }] },
    { kind: "penalty", label: "Losses in a row ×3", amount: -52 - 15, mods: [{ kind: "streak", x: 3 }] },
  ] };
  const e = explain(d, { W }).items, by = (l) => e.find((i) => i.label === l);
  assert.equal(by("Wake").total, -78); assert.equal(by("Teeth").total, -45, "×3 on the plain miss, not ×2 and not ×6");
  assert.equal(e.filter((i) => !i.folded).reduce((a, i) => a + (i.total ?? i.amount), 0), -26 - 30 - 67, "rows add up to the day");
});
test("stakes: the tier's pay cut is ONE Today card (day + rows carry the same tag)", () => {
  const dm = STAKE_RULES.find((r) => r.id === "day-mod"), cut = { kind: "cut", x: 0.8, why: "Mythic: every win pays 80%" };
  const d = { mods: [cut], checks: [], items: [{ kind: "done", habitId: 1, label: "A", mods: [{ ...cut }] }, { kind: "missed", habitId: 2, label: "B", mods: [{ ...cut }] }] };
  assert.equal(dm.fn({ d }).filter((c) => c.vars.kind === "cut").length, 1);
});
test("explain: a streak-shielded habit — live it stays open (Full box + 'counts as Min' box, no miss cost); in history its line names the shield", () => {
  const d = { items: [{ kind: "min", habitId: 1, label: "Gratitude", amount: 1, plain: 1, full: 5, held: "Streak shield" }] };
  const live = explain(d, { W, live: true }).items[0];
  assert.deepEqual([live.show.state, live.show.minus, live.show.plus], ["open", 0, 5]);
  assert.deepEqual(live.why.map((b) => b.title), [W.blocks.full, W.blocks.miss]);
  assert.equal(live.show.bands[0].text, W.bands.held); assert.equal(live.show.bands[0].good, true);
  const past = explain(d, { W }).items[0];
  assert.equal(past.why[0].parts[0].label, W.rows.held.label.replace("{by}", "Streak shield"));
});
