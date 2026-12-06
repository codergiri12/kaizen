// Quests + reward items (F29 + F28 v1; checklist QX). Written BEFORE the engine (TDD).
// A small real world: Body (Wake), Learning (auto, minutes), Counter (auto, a count from another app), Focus (clean day);
// real habit engine, real match, real event bus, a test quest pack with small targets.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { _resetDb, getDb, setSetting } from "../src/db.js";
import { setClock, localDate } from "../src/time.js";
import { provide, _resetScorers } from "../src/scoring.js";
import * as E from "../src/events.js";
import * as clock from "../src/clock.js";
import * as H from "../src/habits.js";
import * as B from "../src/balance/index.js";
import { scoreDay, rescueBoost } from "../src/match.js";
import { questsView } from "../src/quests/view.js";
import { wireCore } from "../src/wire.js";
import * as Q from "../src/quests/engine.js";
import * as R from "../src/rewards.js";
import * as P from "../src/quests/proposer.js";
import * as EC from "../src/economy/index.js";
import { setLevel } from "../src/ladder.js";

let T;
const at = (iso) => { T = new Date(iso).getTime(); setClock(() => T); };
const D = (n) => `2027-03-${String(n).padStart(2, "0")}`;        // March 2027 = Season 3; the 1st is a Monday
const LM = {}, AP = {}, BYP = {};

const PACK = {
  quests: [
    { id: "s-wake-2", group: "season", title: "Wake held 2 days", goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["min", "full", "over"] }, mode: "count", target: 2 }, reward: { rp: 50, items: { booster: 1 } } },
    { id: "s-win-2", group: "season", title: "Win 2 days", goal: { metric: "match.win", mode: "count", target: 2 }, reward: { items: { "loss-shield": 1 } } },
    { id: "s-apply-6", group: "season", title: "6 pages", goal: { metric: "habit.value", params: { module: "counter", habit: "pages-read" }, mode: "sum", target: 6 }, reward: { rp: 10 } },
    { id: "s-learn-run-3", group: "season", title: "Learn Full 3 days in a row", goal: { metric: "habit.outcome", params: { module: "learning", habit: "learn", outcomes: ["full", "over"] }, mode: "run", target: 3 }, reward: { rp: 10 } },
    { id: "m-a", group: "mega", title: "Mega A", minDays: 7, goal: { metric: "habit.value", params: { module: "learning", habit: "learn" }, mode: "sum", target: 600 }, reward: { rp: 100 } },
    { id: "m-b", group: "mega", title: "Mega B", minDays: 3, goal: { metric: "match.clean", params: { module: "focus" }, mode: "run", target: 3 }, reward: { items: { "x2-saver": 2 } } },
    { id: "m-c", group: "mega", title: "Mega C", minDays: 14, goal: { metric: "habit.value", params: { module: "counter", habit: "pages-read" }, mode: "sum", span: 7, target: 30 }, reward: { rp: 60 } },
    { id: "m-d", group: "mega", title: "Mega D", minDays: 2, goal: { metric: "match.win", mode: "count", target: 2 }, reward: { rp: 5 } },
    { id: "r-win", group: "rescue", title: "Rescue: win tomorrow", goal: { metric: "match.win", mode: "count", target: 1 }, reward: { items: { "streak-shield": 1 } } },
    { id: "e-wake", group: "event", title: "Early bird", goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["full", "over"] }, mode: "count", target: 7 }, reward: { items: { booster: 1 } } },
  ],
  events: [
    { id: "dlw", title: "Double Learning weekend", length: "weekend", effects: [{ kind: "gain_mult", x: 2, module: "learning", mod: "event" }] },
    { id: "ebw", title: "Early bird week", length: "week", quest: "e-wake" },
    { id: "br", title: "Boss rush", length: "week", effects: [{ kind: "boss_mult", x: 1.5, mod: "event" }] },
  ],
};

function world(start = D(1), { pack = PACK, deal = false, cfg = {} } = {}) {
  _resetDb(); _resetScorers(); E._resetBus(); H._resetMeasures(); Q._reset();
  E._catalog({ "counter.counts_changed": { publisher: "counter", about: "test stand-in: a module that counts something from another app", measures: true } });
  for (const o of [LM, AP, BYP]) for (const k of Object.keys(o)) delete o[k];
  at(`${start}T08:00:00`); setSetting("core", "practice_start", start);
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  for (const id of ["body", "learning", "counter", "focus"])
    ins.run(id, JSON.stringify({ id, name: id, ui: { color: "#fff", icon: "<path/>", ...(id === "body" ? { group: "life" } : {}) }, progression: { power: { goodDay: "x" }, ...(id === "body" ? { boss: [{ title: "Body boss", need: 1 }] } : {}) } }));
  setSetting("core", "match_rules", { shares: { body: 40, learning: 30, counter: 20, focus: 10 }, levels: {}, gates: [] });
  H.provideMeasure("learning", "minutes", (day) => ({ value: LM[day] || 0, unit: "min", min: 20, full: 60, over: 120 }));
  H.provideMeasure("counter", "apply", (day) => ({ value: AP[day] || 0, unit: "applied", min: 2, full: 5, over: 10 }));
  const wake = H.add("body", { title: "Wake", gain: "big", miss: "big", spec: { min: ["late"] }, day: start });
  const learn = H.add("learning", { title: "Learn", gain: "big", miss: "big", spec: { measure: { unit: "min", source: "minutes" } }, day: start });
  const apply = H.add("counter", { title: "Pages read", gain: "big", miss: "medium", spec: { measure: { unit: "applied", source: "apply" } }, day: start });
  for (const id of ["body", "learning", "counter"]) provide(id, (day, o) => H.quests(id, day, o));
  provide("focus", (day) => [{ key: "clean-day", label: "Clean day", type: "core", done: !BYP[day] }]);
  // Dealing season quests is Balance config (quests.deal.season); tests set their own values, never the shipped ones.
  // false = no dealing: every season quest at season start (what the older tests assume).
  B.set("quests.deal.season", deal, { force: true, reason: "test" });
  // Item mechanics here are tier-free (the tiers have their own test in economy.test.js EC31).
  for (const [k, v] of Object.entries({ "quests.rescue.afterLosses": 1, "quests.events.minGapDays": 7, "items.booster": { fits: null }, "items.streak-shield": { fits: null }, ...cfg })) B.set(k, v, { force: true, reason: "test" });
  wireCore({ backupDir: null }); H.wireAuto(); R.wire(); EC.wire(); Q.wire({ pack }); P.wire();
  return { wake, learn, apply };
}
const inst = (defId) => Q.list().find((q) => q.def_id === defId);
const tap = (h, day, outcome = "full") => { at(`${day}T07:00:00`); H.markDone(h.id, day, null, { outcome }); E.dispatchSync(); };
const learnMin = (day, m) => { LM[day] = m; E.emit("learning", "learning.minutes_changed", { day, minutes: m }); E.dispatchSync(); };
const applied = (day, n) => { AP[day] = n; E.emit("counter", "counter.counts_changed", { day, real: n, asked: 0, accepted: 0 }); E.dispatchSync(); };
const nextMorning = async (day) => { at(`${day}T07:00:00`); await clock.catchUp(); };
// F32: quests pay XP (wallet ledger), never RP or items.
const xpFor = (q) => getDb().prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_ledger WHERE cur = 'xp' AND ref = ?").get(`quest.completed:${q.id}`).s;

// ---------- spawning ----------
test("QX1 season quests appear once for the season, ending on its last day", () => {
  world();
  const s = Q.list().filter((q) => q.grp === "season");
  assert.deepEqual(s.map((q) => q.def_id).sort(), ["s-apply-6", "s-learn-run-3", "s-wake-2", "s-win-2"]);
  assert.ok(s.every((q) => q.status === "active" && q.start === D(1) && q.end === D(31)));
  Q.wire({ pack: PACK }); E.dispatchSync();                   // a restart
  assert.equal(Q.list().filter((q) => q.grp === "season").length, 4, "no duplicates");
});

test("QX1b mid-season install: season quests count from the day they appear (not earlier days)", () => {
  world(D(10));
  assert.ok(Q.list().filter((q) => q.grp === "season").every((q) => q.start === D(10)));
});

// ---------- instant progress + reward ----------
test("QX2/QX5 a habit tap moves a quest at once; completing it pays XP at once (F32: no items, no RP row), exactly once", async () => {
  const { wake } = world();
  tap(wake, D(1));
  assert.equal(inst("s-wake-2").progress.value, 1, "instant progress");
  assert.equal(inst("s-wake-2").status, "active");
  tap(wake, D(2), "min");                                     // Min counts as held
  assert.equal(inst("s-wake-2").status, "done", "completes the moment the goal is met");
  assert.ok(xpFor(inst("s-wake-2")) > 0, "XP paid at once");
  assert.equal(R.inventory().booster, 0, "F32: quests give no items (its old reward field is history only)");
  const led = R.ledger(); assert.equal(led.length, 1); assert.equal(led[0].rp, 0); assert.equal(led[0].day, D(2));
  const live = await scoreDay(D(2), { rpBefore: 0 });
  assert.ok(!live.items.some((i) => i.kind === "quest"), "F32: no quest RP row in the match");
  const xp1 = xpFor(inst("s-wake-2"));
  tap(wake, D(2), "full"); E.dispatchSync(); Q.recomputeAll(); E.dispatchSync();
  assert.equal(R.ledger().length, 1, "never paid twice"); assert.equal(xpFor(inst("s-wake-2")), xp1);
});

test("QX3/QX4 raw data (another app's counts, Learning minutes) moves quests instantly; sum and run modes", () => {
  world();
  applied(D(1), 4); assert.equal(inst("s-apply-6").progress.value, 4);
  applied(D(1), 3); assert.equal(inst("s-apply-6").progress.value, 3, "recomputed from data, never a drifting counter");
  at(`${D(2)}T09:00:00`); applied(D(2), 3); assert.equal(inst("s-apply-6").status, "done");
  at(`${D(3)}T09:00:00`); learnMin(D(3), 60); learnMin(D(3), 70);
  at(`${D(4)}T09:00:00`); learnMin(D(4), 65);
  assert.equal(inst("s-learn-run-3").progress.value, 2, "two days in a row so far");
  at(`${D(5)}T09:00:00`); learnMin(D(5), 10);
  assert.equal(inst("s-learn-run-3").status, "active");
  at(`${D(6)}T09:00:00`); learnMin(D(6), 60); assert.equal(inst("s-learn-run-3").progress.value, 1, "v2: the bar shows the run going now (D5 broke it; D6 = 1)");
});

test("QX6 match-based metrics move only when a day is scored", async () => {
  const { wake, learn } = world();
  for (const d of [1, 2]) { at(`${D(d)}T07:00:00`); H.markDone(wake.id, D(d)); LM[D(d)] = 60; AP[D(d)] = 5; }
  E.dispatchSync();
  assert.equal(inst("s-win-2").progress.value, 0, "today's live win doesn't count");
  await nextMorning(D(3));
  const wins = getDb().prepare("SELECT COUNT(*) n FROM rank_days WHERE result = 'win'").get().n;
  assert.equal(wins, 2, "test world wins both days"); assert.equal(inst("s-win-2").status, "done");
  assert.ok(xpFor(inst("s-win-2")) > 0, "XP paid");
  void learn;
});

test("QX7 deadline: unfinished at season end → expired, no reward; a broken run can restart before the deadline", async () => {
  world(D(29)); for (const d of [29, 30, 31]) BYP[D(d)] = true;   // Focus not clean: nothing can finish
  await nextMorning("2027-04-01");
  const s = Q.list({ all: true }).filter((q) => q.grp === "season" && q.end === D(31));
  assert.ok(s.length && s.every((q) => q.status === "expired"), s.map((q) => `${q.def_id}:${q.status}`).join());
  assert.equal(R.ledger().length, 0);
  assert.ok(Q.list().some((q) => q.grp === "season" && q.start === "2027-04-01"), "next season's quests appear");
});

// ---------- mega quest of the week ----------
test("QX8 one mega quest per week with 3 choices; only ones that fit before season end; never two for a week", () => {
  world(D(1));
  const m = Q.list().filter((q) => q.grp === "mega");
  assert.equal(m.length, 1); assert.equal(m[0].params.options.length, 3); assert.equal(new Set(m[0].params.options).size, 3);
  assert.ok(m[0].params.options.includes(m[0].def_id)); assert.equal(m[0].end, D(31));
  Q.ensure(D(1)); assert.equal(Q.list().filter((q) => q.grp === "mega").length, 1);
  world(D(29));                                               // Monday 29 Mar: 3 days left
  const late = Q.list().filter((q) => q.grp === "mega");
  assert.equal(late.length, 1); assert.deepEqual([...late[0].params.options].sort(), ["m-b", "m-d"], "only quests with minDays ≤ 3 days left (fewer than 3 choices is fine)");
});

test("QX8b a new week adds a new mega quest; the old one stays open until season end", async () => {
  world(D(1));
  await nextMorning(D(8));
  const m = Q.list().filter((q) => q.grp === "mega");
  assert.equal(m.length, 2); assert.deepEqual(m.map((q) => q.params.week).sort(), [D(1), D(8)]);
  assert.ok(!m[1].params.options.some((o) => o === m[0].def_id), "this season's earlier pick isn't offered again");
});

test("QX9 switch: another of the 3 starts from today (old progress gone); can switch again; finished can't switch", () => {
  world(D(1));
  const m = Q.list().find((q) => q.grp === "mega"), other = m.params.options.find((o) => o !== m.def_id);
  at(`${D(3)}T10:00:00`);
  const s = Q.switchMega(m.id, other);
  assert.equal(s.def_id, other); assert.equal(s.start, D(3)); assert.equal(s.status, "active");
  assert.throws(() => Q.switchMega(m.id, "m-not-offered"), /not one of this quest's choices/);
  assert.equal(Q.switchMega(m.id, m.def_id).def_id, m.def_id, "switch back is allowed (restarts again)");
  getDb().prepare("UPDATE quest_instances SET status = 'done' WHERE id = ?").run(m.id);
  assert.throws(() => Q.switchMega(m.id, other), /finished/);
});

test("QX10 ignoring the mega quest costs nothing: it just expires at season end", async () => {
  world(D(29)); for (const d of [29, 30, 31]) BYP[D(d)] = true;
  await nextMorning("2027-04-01");
  const m = Q.list({ all: true }).find((q) => q.grp === "mega" && q.end === D(31));
  assert.equal(m.status, "expired"); assert.equal(getDb().prepare("SELECT COUNT(*) n FROM rp_ledger").get().n, 0, "no fee");
});

// ---------- rescue ----------
test("QX11 a lost day brings a rescue for the next day (never for stale days); won → reward, lost → expires", async () => {
  const { wake } = world(D(1));
  await nextMorning(D(2));                                    // 1 Mar lost (nothing done)
  const r = Q.list().find((q) => q.grp === "rescue");
  assert.ok(r); assert.equal(r.start, D(2)); assert.equal(r.end, D(2));
  at(`${D(2)}T07:00:00`); H.markDone(wake.id, D(2)); LM[D(2)] = 60; AP[D(2)] = 5; E.dispatchSync();
  await nextMorning(D(3));
  assert.equal(Q.list({ all: true }).find((q) => q.id === r.id).status, "done");
  assert.equal(xpFor(r), 0, "a rescue pays RP, not XP");
  const rd = JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = ?").get(D(2)).items), resc = rd.find((i) => i.kind === "rescue");
  assert.ok(resc && resc.amount > 0 && /×1\.25/.test(resc.label), "the won rescue day carries the RP ×1.25 line");
  await nextMorning(D(8));                                    // lost 3..7 while away: only a rescue for 8 Mar (today)
  const rescues = Q.list({ all: true }).filter((q) => q.grp === "rescue").map((q) => q.start);
  assert.deepEqual(rescues, [D(2), D(8)]);
});

// ---------- XP audit through the real engine ("are we sure mega, boss … XP are also clearly working?") ----------
test("EC30 every quest type (season, mega, rescue) and every beaten boss pays its XP once, through the real engine", async () => {
  const pick = (ids) => ({ quests: PACK.quests.filter((q) => ids.includes(q.id)), events: [] });
  const { wake, learn, apply } = world(D(1), { pack: pick(["s-wake-2", "m-b", "r-win"]), cfg: { "quests.rescue.afterLosses": 2 } });
  await nextMorning(D(3)); E.dispatchSync();                  // 1–2 Mar lost → a rescue for 3 Mar; Focus clean all along
  assert.ok(Q.list().some((q) => q.grp === "rescue" && q.start === D(3)), "rescue offered");
  at(`${D(3)}T07:00:00`); H.markDone(wake.id, D(3)); LM[D(3)] = 60; AP[D(3)] = 5; E.dispatchSync();
  await nextMorning(D(4)); E.dispatchSync();                  // 3 Mar won → rescue done; 3 clean days → mega B done
  tap(wake, D(4));                                            // wake held on 2 days → season quest done
  await nextMorning(D(8)); E.dispatchSync();                  // the week ends → the body boss (need 1) is beaten
  const rule = EC.xp.sources()["quest.completed"], done = Q.list({ all: true }).filter((q) => q.status === "done");
  assert.deepEqual([...new Set(done.map((q) => q.grp))].sort(), ["mega", "rescue", "season"], "one of each finished");
  for (const q of done) {
    const want = EC.xp.amountFor(rule, { effort: q.def.effort, group: q.grp }), rows = getDb().prepare("SELECT amount FROM wallet_ledger WHERE cur = 'xp' AND ref = ?").all(`quest.completed:${q.id}`);
    if (q.grp === "rescue") { assert.equal(rows.length, 0, "a rescue pays no XP (its reward is the RP multiplier)"); assert.equal(want, null); continue; }
    assert.equal(rows.length, 1, `${q.grp} "${q.title}" paid exactly once`); assert.ok(want > 0); assert.equal(rows[0].amount, want, `${q.grp} pays what its card shows`);
  }
  const bosses = getDb().prepare("SELECT payload FROM events WHERE type = 'boss.beaten'").all(), bossXp = getDb().prepare("SELECT amount FROM wallet_ledger WHERE cur = 'xp' AND source = 'boss.beaten'").all();
  assert.ok(bosses.length >= 1, "a boss was beaten"); assert.equal(bossXp.length, bosses.length, "every beaten boss paid once");
  assert.ok(bossXp.every((r) => r.amount === EC.xp.amountFor(EC.xp.sources()["boss.beaten"], {})), "boss XP from config");
  await nextMorning(D(9)); E.dispatchSync();                  // replays / later days never pay again
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM wallet_ledger WHERE cur = 'xp' AND source IN ('quest.completed', 'boss.beaten')").get().n, done.filter((q) => q.grp !== "rescue").length + bosses.length);
});

// ---------- random events ----------
test("QX12 3 events per season: inside it, never today, no overlap, ≥ 7 days apart, weekend on Sat, week on Mon; stable", () => {
  world(D(1));
  const ev = Q.gameEvents();
  assert.equal(ev.length, 3);
  for (const e of ev) {
    assert.ok(e.start > D(1) && e.end <= D(31), JSON.stringify(e));
    const wd = new Date(e.start + "T12:00:00").getDay();
    assert.equal(wd, e.length === "weekend" ? 6 : 1, `${e.title} starts on the right weekday`);
  }
  const s = [...ev].sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < s.length; i++) { assert.ok(s[i].start > s[i - 1].end, "no overlap"); assert.ok((new Date(s[i].start) - new Date(s[i - 1].start)) / 864e5 >= 7, "≥ 7 days apart"); }
  Q.ensure(D(2)); assert.deepEqual(Q.gameEvents().map((e) => e.start), ev.map((e) => e.start), "planned once");
});

test("QX13 event effects: Learning ×2 on its weekend (tag), Boss rush ×1.5, event quest spawns at its start; banner a day ahead", async () => {
  world(D(1));
  const pin = (id, start, end) => getDb().prepare("UPDATE game_events SET start = ?, end = ? WHERE def_id = ?").run(start, end, id);
  pin("dlw", D(6), D(7)); pin("br", D(8), D(14)); pin("ebw", D(15), D(21));
  LM[D(6)] = 180; LM[D(13)] = 180;
  const a = await scoreDay(D(6), { rpBefore: 0 }), b = await scoreDay(D(13), { rpBefore: 0 });
  const la = a.items.find((i) => i.habitId && i.module === "learning"), lb = b.items.find((i) => i.habitId && i.module === "learning");
  assert.ok(Math.abs(la.amount - 2 * lb.amount) <= 1, `${la.amount} vs ${lb.amount}`); assert.ok(la.mods.some((m) => m.kind === "event" && m.x === 2));
  assert.equal(Q.banner(D(5))?.when, "tomorrow"); assert.equal(Q.banner(D(6))?.when, "now"); assert.equal(Q.banner(D(4)), null);
  at(`${D(15)}T07:00:00`); Q.ensure(D(15));
  assert.ok(Q.list().some((q) => q.grp === "event" && q.def_id === "e-wake" && q.end === D(21)));
});

// ---------- items ----------
const scoredLoss = async (day) => scoreDay(day, { rpBefore: 1000 });
test("QX15 floor_day items (data): a lost day costs no RP (still a loss)", async () => {
  world(D(1));
  B.set("items.loss-shield", { name: "Loss shield", target: "day", effect: { kind: "floor_day" } }, { force: true, reason: "test" });
  R._grant("loss-shield", 1);
  const before = await scoredLoss(D(1)); assert.ok(before.delta < 0 && before.result === "loss");
  R.use("loss-shield");
  const after = await scoredLoss(D(1));
  assert.equal(after.result, "loss"); assert.equal(after.delta, 0); assert.ok(after.items.some((i) => i.kind === "shield"));
  assert.equal(R.inventory()["loss-shield"], 0);
});

test("QX16 ×2 saver cancels 'missed again ×2' on that habit today", async () => {
  const { wake } = world(D(1));
  B.set("items.x2-saver", { name: "×2 saver", target: "habit", effect: { kind: "cancel_mod", mod: "twice" } }, { force: true, reason: "test" });
  R._grant("x2-saver", 1);
  at(`${D(3)}T20:00:00`);
  const twice = (await scoreDay(D(3), { rpBefore: 1000 })).items.find((i) => i.habitId === wake.id);
  assert.ok(twice.mods.some((m) => m.kind === "twice"), "missed 2 and 3 → ×2");
  R.use("x2-saver", { habitId: wake.id });
  const saved = (await scoreDay(D(3), { rpBefore: 1000 })).items.find((i) => i.habitId === wake.id);
  assert.ok(!saved.mods.some((m) => m.kind === "twice")); assert.ok(Math.abs(saved.amount * 2 - twice.amount) <= 1, `${saved.amount} vs ${twice.amount}`);
});

test("QX17 Streak shield: a Zero counts as Min everywhere (the item means it was done): streak, 'missed again', and the match (no miss cost)", async () => {
  const { wake } = world(D(1)); R._grant("streak-shield", 1);
  tap(wake, D(1)); tap(wake, D(2));
  at(`${D(3)}T20:00:00`); R.use("streak-shield", { habitId: wake.id });
  at(`${D(4)}T08:00:00`); tap(wake, D(4));
  assert.equal(H.streak(wake, D(4)), 4, "held through the shielded Zero");
  const d3 = (await scoreDay(D(3), { rpBefore: 1000 })).items.find((i) => i.habitId === wake.id);
  assert.equal(d3.outcome, "min", "the match scores it as Min (was: a Zero that still cost RP)");
  assert.ok(/Streak shield/.test(d3.label), "labelled with the item that held it");
  assert.ok(d3.amount >= 0, "no miss cost");
  at(`${D(5)}T20:00:00`);
  const d5 = (await scoreDay(D(5), { rpBefore: 1000 })).items.find((i) => i.habitId === wake.id);
  assert.ok(!d5.mods.some((m) => m.kind === "twice"), "the shielded Zero doesn't make the next miss 'missed again'");
});

test("QX18 Booster: that habit pays ×1.5 today (tag)", async () => {
  const { wake } = world(D(1)); R._grant("booster", 1);
  tap(wake, D(1));
  const a = (await scoreDay(D(1), { rpBefore: 0 })).items.find((i) => i.habitId === wake.id);
  R.use("booster", { habitId: wake.id });
  const b = (await scoreDay(D(1), { rpBefore: 0 })).items.find((i) => i.habitId === wake.id);
  assert.ok(Math.abs(b.full - a.full * 1.5) <= 1, `${b.full} vs ${a.full}`); assert.ok(b.mods.some((m) => m.kind === "boost" && m.x === 1.5));
});

test("QX19 item rules: none in stock → refused; habit item needs a habit; return before scoring gives it back; a scored day can't change", async () => {
  const { wake } = world(D(1));
  assert.throws(() => R.use("booster", { habitId: wake.id }), /not enough/i);
  R._grant("booster", 1);
  assert.throws(() => R.use("booster"), /pick a habit/i);
  const u = R.use("booster", { habitId: wake.id }); assert.equal(R.inventory().booster, 0);
  R.returnUse(u.id); assert.equal(R.inventory().booster, 1);
  R.use("booster", { habitId: wake.id });
  await nextMorning(D(2));
  const used = getDb().prepare("SELECT id FROM item_uses WHERE returned_at IS NULL").get();
  assert.throws(() => R.returnUse(used.id), /already scored/);
  assert.throws(() => R.use("no-such-item"), /unknown item/i);
});

test("QX14 items are data: a new item row with an existing effect kind works with no code change", async () => {
  const { wake } = world(D(1));
  B.set("items.mega-booster", { name: "Mega booster", icon: "arrow-up", target: "habit", effect: { kind: "gain_mult", x: 3, mod: "boost" }, what: "×3" }, { force: true, reason: "test" });
  R._grant("mega-booster", 1); tap(wake, D(1));
  const a = (await scoreDay(D(1), { rpBefore: 0 })).items.find((i) => i.habitId === wake.id);
  R.use("mega-booster", { habitId: wake.id });
  const b = (await scoreDay(D(1), { rpBefore: 0 })).items.find((i) => i.habitId === wake.id);
  assert.ok(Math.abs(b.full - a.full * 3) <= 1);
});

// ---------- balance ----------
test("QX20 F32: quests never put RP in the match (whatever their reward field says)", async () => {
  const { wake } = world(D(1), { pack: { quests: [{ id: "big", group: "season", title: "Big", effort: 3, goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["full"] }, mode: "count", target: 1 }, reward: { rp: 999 } }], events: [] } });
  tap(wake, D(1));
  assert.equal(R.ledger()[0].rp, 0); assert.ok(xpFor(inst("big")) > 0);
  assert.ok(!(await scoreDay(D(1), { rpBefore: 0 })).items.some((i) => i.kind === "quest"));
});

// ---------- reliability ----------
test("QX30 replaying every event from the start pays nothing twice", async () => {
  const { wake } = world(D(1));
  tap(wake, D(1)); tap(wake, D(2));
  assert.equal(R.ledger().length, 1); const xp1 = xpFor(inst("s-wake-2"));
  getDb().prepare("UPDATE event_cursors SET last_id = 0 WHERE subscriber IN ('quests', 'rewards', 'xp')").run();
  await E.dispatch();
  assert.equal(R.ledger().length, 1); assert.equal(xpFor(inst("s-wake-2")), xp1, "XP not paid twice");
  assert.equal(Q.list({ all: true }).filter((q) => q.def_id === "s-wake-2").length, 1);
});

test("QX13b Boss rush: weekly bosses pay ×1.5 on its days (tag), and only then", async () => {
  const { wake } = world(D(1));
  for (let d = 1; d <= 7; d++) tap(wake, D(d));
  const sunday = async () => (await scoreDay(D(7), { rpBefore: 0 })).items.find((i) => i.kind === "boss");
  const plain = await sunday(); assert.ok(plain, "Body's boss is beaten on Sunday");
  getDb().prepare("UPDATE game_events SET start = ?, end = ? WHERE def_id = 'br'").run(D(1), D(7));
  const rush = await sunday();
  assert.ok(Math.abs(rush.amount - plain.amount * 1.5) <= 1, `${rush.amount} vs ${plain.amount}`); assert.ok(rush.mods?.some((m) => m.kind === "event" && m.x === 1.5));
});

test("QX8c weeks missed while the Mac was off still get their mega quest (they're open until season end)", async () => {
  world(D(1));
  await nextMorning(D(16));                                   // off from 2 to 16 Mar: weeks of 8 and 15 Mar passed unseen
  const weeks = Q.list().filter((q) => q.grp === "mega").map((q) => `${q.params.week}:${q.start}`).sort();
  assert.deepEqual(weeks, [`${D(1)}:${D(1)}`, `${D(8)}:${D(8)}`, `${D(15)}:${D(15)}`]);
  assert.equal(new Set(Q.list().filter((q) => q.grp === "mega").map((q) => q.def_id)).size, 3, "three different quests");
});

test("QX8d first install mid-season: no mega quests for weeks before the install", () => {
  world(D(17));
  assert.deepEqual(Q.list().filter((q) => q.grp === "mega").map((q) => q.params.week), [D(15)]);
});

test("QX9b switching to a quest that is already another week's mega quest is refused", async () => {
  world(D(1)); await nextMorning(D(8));
  const [a, b] = Q.list().filter((q) => q.grp === "mega").sort((x, y) => x.id - y.id);
  getDb().prepare("UPDATE quest_instances SET params = json_set(params, '$.options', json(?)) WHERE id = ?").run(JSON.stringify([b.def_id, ...b.params.options.filter((o) => o !== b.def_id)]), b.id);
  getDb().prepare("UPDATE quest_instances SET params = json_set(params, '$.options', json(?)) WHERE id = ?").run(JSON.stringify([...b.params.options, a.def_id]), b.id);
  assert.throws(() => Q.switchMega(b.id, a.def_id), /already one of your mega quests/);
});

// ---------- dealing: quests arrive slowly (; all numbers are Balance config, nothing in code) ----------
const ids = (grp = "season") => Q.list().filter((q) => q.grp === grp).map((q) => q.def_id).sort();
const POOL = { ...PACK, quests: [...PACK.quests,
  { id: "s-x1", group: "season", title: "X1", goal: { metric: "match.win", mode: "count", target: 1 }, reward: { rp: 5 } },
  { id: "s-x2", group: "season", title: "X2", goal: { metric: "match.win", mode: "count", target: 1 }, reward: { rp: 5 } }] };   // 6 season quests

test("QX37 dealing: `count` quests every `every` days, never more than `maxHeld` held; starts on the day dealt", async () => {
  world(D(1), { pack: POOL, deal: { every: 2, count: 2, maxHeld: 3 } });
  assert.equal(ids().length, 2, "day 1: the first 2");
  assert.ok(Q.list().filter((q) => q.grp === "season").every((q) => q.start === D(1) && q.end === D(31)));
  await nextMorning(D(2)); assert.equal(ids().length, 2, "day 2: not a deal day");
  await nextMorning(D(3)); assert.equal(ids().length, 3, "day 3: only 1 more (maxHeld 3)");
  assert.equal(Q.list().filter((q) => q.grp === "season" && q.start === D(3)).length, 1, "the new one counts from its own day");
  await nextMorning(D(5)); assert.equal(ids().length, 3, "full: nothing dealt");
  assert.equal(Q.nextDeal("season", D(5)), null, "full → no 'next quests' line");
});
test("QX37b nextDeal: when the next quests arrive and how many (null without dealing / when the pool is used up)", async () => {
  world(D(1), { pack: POOL, deal: { every: 2, count: 2, maxHeld: 6 } });
  assert.deepEqual(Q.nextDeal("season", D(1)), { day: D(3), count: 2, in: 2 });
  await nextMorning(D(5)); assert.equal(ids().length, 6); assert.equal(Q.nextDeal("season", D(5)), null, "all 6 dealt");
  assert.equal(Q.nextDeal("mega", D(5)), null, "a group with no deal settings");
});

test("QX38 a finished quest frees its slot; it refills at the next deal day; nothing is dealt twice in a season", async () => {
  const { wake } = world(D(1), { pack: POOL, deal: { every: 2, count: 2, maxHeld: 2 } });
  const first = ids();
  // finish whichever dealt quests we can finish by tapping Wake (s-wake-2 needs 2 days); else force-complete via the DB check below
  const w = inst("s-wake-2");
  if (w) { tap(wake, D(1)); tap(wake, D(2)); assert.equal(inst("s-wake-2")?.status ?? "done", "done"); }
  else getDb().prepare("UPDATE quest_instances SET status = 'done', resolved_at = 1 WHERE grp = 'season' AND def_id = ?").run(first[0]);
  await nextMorning(D(2)); assert.equal(Q.list().filter((q) => q.grp === "season" && q.status === "active").length, 1, "the slot stays empty until the next deal day");
  await nextMorning(D(3));
  const all = Q.list({ all: true }).filter((q) => q.grp === "season");
  assert.equal(all.filter((q) => q.status === "active").length, 2, "refilled on the deal day");
  assert.equal(new Set(all.map((q) => q.def_id)).size, all.length, "never the same quest twice");
});

test("QX39 the deal is seeded: a restart deals the same quests; the deal settings are read live (change config, not code)", async () => {
  world(D(1), { pack: POOL, deal: { every: 2, count: 2, maxHeld: 6 } });
  const a = ids();
  Q._reset(); Q.wire({ pack: POOL }); E.dispatchSync();
  assert.deepEqual(ids(), a, "same picks after a restart, no extras");
  B.set("quests.deal.season", { every: 1, count: 1, maxHeld: 6 }, { force: true, reason: "test" });
  await nextMorning(D(2)); assert.equal(ids().length, 3, "new settings apply from the next day: 1 a day now");
});

test("QX40 never deal a quest that can't be finished in the days left (minDays, else from its goal)", async () => {
  const late = { ...PACK, quests: [
    { id: "s-run-20", group: "season", title: "20 wins in a row", goal: { metric: "match.win", mode: "run", target: 20 }, reward: { rp: 5 } },          // needs 20 days (from its goal)
    { id: "s-min-15", group: "season", title: "Needs 15", minDays: 15, goal: { metric: "match.win", mode: "max", target: 1 }, reward: { rp: 5 } },   // says 15
    { id: "s-ok", group: "season", title: "One win", goal: { metric: "match.win", mode: "count", target: 1 }, reward: { rp: 5 } }] };
  world(D(20), { pack: late, deal: { every: 1, count: 3, maxHeld: 9 } });   // 12 days left (20th–31st)
  assert.deepEqual(ids(), ["s-ok"]);
});

test("QX41 Mac off for days: each missed deal day is dealt in order, from its own day; a restart deals nothing twice", async () => {
  world(D(1), { pack: POOL, deal: { every: 2, count: 1, maxHeld: 6 } });
  assert.equal(ids().length, 1);
  await nextMorning(D(8));                                    // slept through the 3rd, 5th and 7th
  const s = Q.list().filter((q) => q.grp === "season").map((q) => q.start).sort();
  assert.deepEqual(s, [D(1), D(3), D(5), D(7)], "one per missed deal day, each from its own day");
  Q._reset(); Q.wire({ pack: POOL }); E.dispatchSync();       // restart
  assert.equal(ids().length, 4, "nothing dealt twice");
});

test("QX42 no deal settings for a group (false) → all its quests at season start, as before", () => {
  world(D(1), { pack: POOL, deal: false });
  assert.equal(ids().length, 6);
});

// ---------- final list building blocks (, QUESTS-LLD §8) ----------
// D(1) = Mon 1 Mar 2027 → Sat D(6), Sun D(7), Sat D(13), Sun D(14).
const one = (q) => ({ quests: [q] });
const LF = { metric: "habit.outcome", params: { module: "learning", habit: "learn", outcomes: ["full", "over"] } };

test("QX43 per weekend: 'Full on both days of a weekend' counts Sat+Sun of ONE weekend; on weekdays the bar shows the coming weekend (0)", async () => {
  world(D(1), { pack: one({ id: "w2", group: "season", title: "Learning Full on both days of a weekend", effort: 3, goal: { ...LF, per: "weekend", mode: "count", target: 2 } }) });
  at(`${D(1)}T09:00:00`); assert.equal(inst("w2").progress.value, 0);
  at(`${D(6)}T09:00:00`); learnMin(D(6), 60); assert.equal(inst("w2").progress.value, 1, "Saturday Full → 1 of 2");
  at(`${D(8)}T09:00:00`); Q.recomputeAll(); assert.equal(inst("w2").progress.value, 0, "Monday: Sunday was missed → the next weekend starts from 0");
  at(`${D(14)}T09:00:00`); learnMin(D(14), 60);
  assert.equal(inst("w2").status, "active", "Sat D6 + Sun D14 are different weekends: not done");
  at(`${D(20)}T09:00:00`); learnMin(D(20), 60); at(`${D(21)}T09:00:00`); learnMin(D(21), 60);
  assert.equal(inst("w2").status, "done", "Sat D20 + Sun D21 → done");
});

test("QX44 rolling 'in the last 7 days': the bar shows the window ending today; done once any window reaches the target", async () => {
  world(D(1), { pack: one({ id: "r7", group: "season", title: "15 pages in the last 7 days", effort: 2, goal: { metric: "habit.value", params: { module: "counter", habit: "pages-read" }, mode: "sum", span: 7, target: 15 } }) });
  at(`${D(1)}T09:00:00`); applied(D(1), 10);
  assert.equal(inst("r7").progress.value, 10);
  at(`${D(9)}T09:00:00`); Q.recomputeAll();
  assert.equal(inst("r7").progress.value, 0, "D1 dropped out of the window (D3–D9)");
  applied(D(9), 9); at(`${D(10)}T09:00:00`); applied(D(10), 6);
  assert.equal(inst("r7").status, "done", "9 + 6 = 15 within the last 7 days");
});

test("QX45 same-day goal ('all'): every condition on the same day counts once; an unknown day (null) doesn't count", async () => {
  world(D(1), { pack: one({ id: "both", group: "season", title: "Both targets on the same day, 2 days", effort: 2, goal: { metric: "all", params: { of: [LF, { metric: "habit.outcome", params: { module: "counter", habit: "pages-read", outcomes: ["full", "over"] } }] }, mode: "count", target: 2 } }) });
  at(`${D(1)}T09:00:00`); learnMin(D(1), 60); assert.equal(inst("both").progress.value, 0, "only Learning");
  applied(D(1), 5); assert.equal(inst("both").progress.value, 1, "both on D1");
  at(`${D(2)}T09:00:00`); applied(D(2), 5); learnMin(D(2), 60);
  assert.equal(inst("both").status, "done");
});

test("QX46 a day filter (days: sat, sun) counts only those days and 'in a row' skips the others", async () => {
  world(D(1), { pack: one({ id: "wk", group: "season", title: "Learn Full on 3 weekend days in a row", effort: 3, goal: { ...LF, days: ["sat", "sun"], mode: "run", target: 3 } }) });
  for (const d of [D(5), D(6), D(7)]) { at(`${d}T09:00:00`); learnMin(d, 60); }       // Fri doesn't count
  assert.equal(inst("wk").progress.value, 2, "Fri ignored; Sat + Sun = 2");
  at(`${D(13)}T09:00:00`); learnMin(D(13), 60);
  assert.equal(inst("wk").status, "done", "Sun D7 → Sat D13 is 'in a row' when only weekend days count");
});

test("QX47 'no Body habit missed, 3 days in a row' (match.clean): counts only scored days; a miss breaks it; Min is fine", async () => {
  const { wake } = world(D(1), { pack: one({ id: "bc", group: "season", title: "No Body habit missed, 3 days in a row", effort: 3, goal: { metric: "match.clean", params: { module: "body" }, mode: "run", target: 3 } }) });
  tap(wake, D(1)); assert.equal(inst("bc").progress.value, 0, "today isn't counted before midnight");
  await nextMorning(D(2)); assert.equal(inst("bc").progress.value, 1);
  tap(wake, D(2), "min"); await nextMorning(D(3)); assert.equal(inst("bc").progress.value, 2, "Min = not missed");
  await nextMorning(D(4)); assert.equal(inst("bc").progress.value, 0, "D3 missed → the run is broken");
  for (const d of [4, 5, 6]) { tap(wake, D(d)); await nextMorning(D(d + 1)); }
  assert.equal(inst("bc").status, "done");
});

// Dealing pools for caps / repeats (bucket = module the goal reads, else general).
const W1 = (id) => ({ id, group: "season", title: id, effort: 1, goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["min", "full", "over"] }, mode: "count", target: 1 } });
const G1 = (id) => ({ id, group: "season", title: id, effort: 1, goal: { metric: "match.win", mode: "count", target: 1 } });
const sq = () => Q.list().filter((q) => q.grp === "season" && q.status === "active");

test("QX49 caps: at most maxPerDiscipline per bucket and maxHeld overall; general is its own bucket; maxPer overrides one bucket", () => {
  world(D(1), { pack: { quests: [W1("b1"), W1("b2"), W1("b3"), G1("g1"), G1("g2")] }, deal: { every: 1, count: 9, maxHeld: 3, maxPerDiscipline: 2 } });
  const by = (b) => sq().filter((q) => (q.def.goal.params?.module || "general") === b).length;
  assert.equal(sq().length, 3, "maxHeld 3"); assert.ok(by("body") <= 2, "≤ 2 body");
  world(D(1), { pack: { quests: [W1("b1"), W1("b2"), W1("b3"), G1("g1"), G1("g2")] }, deal: { every: 1, count: 9, maxHeld: 9, maxPerDiscipline: 2, maxPer: { general: 0 } } });
  assert.equal(by("general"), 0, "maxPer.general = 0"); assert.equal(by("body"), 2);
});

test("QX50 repeats: a finished quest comes back repeatAfterDays after it finished; never two copies; null = never again", async () => {
  const { wake } = world(D(1), { pack: one(W1("w")), deal: { every: 1, count: 1, maxHeld: 9, repeatAfterDays: 3 } });
  tap(wake, D(1)); assert.equal(sq().length, 0, "done on D1");
  for (const d of [2, 3]) { await nextMorning(D(d)); assert.equal(sq().length, 0, `not back on D${d}`); }
  await nextMorning(D(4)); assert.equal(sq().length, 1, "back 3 days after it finished"); assert.equal(sq()[0].start, D(4));
  await nextMorning(D(5)); assert.equal(Q.list().filter((q) => q.def_id === "w" && q.status === "active").length, 1, "never two copies");
  const { wake: w2 } = world(D(1), { pack: one(W1("w")), deal: { every: 1, count: 1, maxHeld: 9, repeatAfterDays: null } });
  tap(w2, D(1)); await nextMorning(D(9)); assert.equal(sq().length, 0, "null: never again this season");
});

test("QX51 never deal what can't be finished: a weekend quest with no whole weekend left; a 5-day quest with 3 days left", () => {
  const wk = { id: "wk", group: "season", title: "both days of a weekend", effort: 2, goal: { ...LF, per: "weekend", mode: "count", target: 2 } };
  const five = { ...W1("five"), goal: { ...W1("five").goal, target: 5 } };
  world(D(29), { pack: { quests: [wk, five, W1("ok")] }, deal: { every: 1, count: 9, maxHeld: 9 } });   // Mon 29 → Wed 31
  assert.deepEqual(sq().map((q) => q.def_id), ["ok"]);
});

test("QX52 lasts: the group's `lasts` N days ends a dealt quest early; the quest's own `lasts` wins", () => {
  world(D(1), { pack: { quests: [W1("short"), { ...W1("long"), lasts: "season" }] }, deal: { every: 1, count: 9, maxHeld: 9, lasts: 5 } });
  const e = Object.fromEntries(sq().map((q) => [q.def_id, q.end]));
  assert.equal(e.short, D(5)); assert.equal(e.long, D(31));
});

test("QX53 effort: validated 1–5; F32: XP by effort from config (quests.xpByEffort); a reward field pays nothing", async () => {
  const { validate } = await import("../src/quests/pack.js");
  assert.ok(validate({ ...W1("x"), effort: 0 }).length); assert.ok(validate({ ...W1("x"), effort: 6 }).length);
  const { effort, ...noEffort } = W1("x"); assert.ok(validate(noEffort).some((p) => /reward or an effort/.test(p)));
  const { wake } = world(D(1), { pack: { quests: [{ ...W1("byeffort"), effort: 2 }, { ...W1("own"), reward: { rp: 3 } }] }, cfg: { "quests.xpByEffort.2": 7 } });
  tap(wake, D(1));
  const led = Object.fromEntries(R.ledger().map((l) => [l.title, l.rp]));
  assert.equal(led.byeffort, 0); assert.equal(led.own, 0, "no RP from quests");
  assert.equal(xpFor(inst("byeffort")), 7);
});

test("QX54 / BC4 rescue only after 2 losses in a row, then EVERY day of the streak (; was once per streak)", async () => {
  world(D(1), { cfg: { "quests.rescue.afterLosses": 2 } });
  const rescues = () => Q.list({ all: true }).filter((q) => q.grp === "rescue").map((q) => q.start);
  await nextMorning(D(2)); assert.deepEqual(rescues(), [], "1 loss: nothing");
  await nextMorning(D(3)); assert.deepEqual(rescues(), [D(3)], "2 losses in a row → a rescue for the next day");
  await nextMorning(D(4)); await nextMorning(D(5)); assert.deepEqual(rescues(), [D(3), D(4), D(5)], "same streak: a rescue every next day");
  const c = (await questsView(D(5))).quests.find((q) => q.group === "rescue" && q.start === D(5));
  assert.deepEqual(c.boost, { step: 3, x: 1.45, run: 4 }, "the card shows ×1.45 after 4 losses in a row");
});

test("BC5/BC6 rescue multiplier: steps 1.25 → 1.35 → 1.45 → 1.5 (cap), smaller list from Legendary up, none before the streak", () => {
  world(D(1), { cfg: { "quests.rescue.afterLosses": 2 } });
  assert.equal(rescueBoost(1, "Gold"), null, "1 loss: no rescue");
  assert.deepEqual([2, 3, 4, 5, 9].map((n) => rescueBoost(n, "Gold").x), [1.25, 1.35, 1.45, 1.5, 1.5], "rises per rescue, capped at the last value");
  assert.deepEqual([2, 3, 4, 5, 9].map((n) => rescueBoost(n, "Legendary").x), [1.2, 1.3, 1.4, 1.5, 1.5], "Legendary: 5 points lower, same cap");
  const tiers = (B.get("rank.tiers") || []).map((t) => t.name), above = tiers[tiers.indexOf("Legendary") + 1];
  if (above) assert.equal(rescueBoost(2, above).x, 1.2, "tiers above Legendary use the Legendary list");
  assert.equal(rescueBoost(2, tiers[0]).x, 1.25, "the lowest tier uses the base list");
  assert.deepEqual(rescueBoost(3, "Gold"), { step: 2, x: 1.35 });
});

// ---------- events planner (pure, on synthetic seasons) ----------
const { planEvents } = await import("../src/quests/plan-events.js");
const EV = (id, discipline, length) => ({ id, title: id, discipline, length, effects: [] });
const season = (n, start, end) => ({ n, start, end });
const plan = (s, pool, today = addD(s.start, -1)) => planEvents(s, today, pool, () => {}).map((c) => ({ id: c.e.id, d: c.e.discipline, len: c.e.length, start: c.start, end: c.end })).sort((a, b) => a.start.localeCompare(b.start));
const addD = (day, n) => { const x = new Date(day + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const gapOk = (evs, g) => evs.every((e, i) => i === 0 || addD(evs[i - 1].start, g[evs[i - 1].len]) <= e.start);

test("QX55 events: inside the season (incl. a 28-day February), never overlapping, right weekday, gap by the previous kind, up to 3", () => {
  world(D(1), { cfg: { "quests.events.minGapDays": { week: 15, weekend: 7 }, "quests.events.perSeason": 3, "quests.events.weights": { general: 0, body: 50, learning: 50 } } });
  const pool = [EV("bw", "body", "week"), EV("bwe", "body", "weekend"), EV("lw", "learning", "week"), EV("lwe", "learning", "weekend")];
  for (const [n, s, e] of [[201, "2027-02-01", "2027-02-28"], [202, "2027-03-01", "2027-03-31"], [203, "2027-08-01", "2027-08-31"]]) {
    const evs = plan(season(n, s, e), pool);
    assert.ok(evs.length >= 2 && evs.length <= 3, `${s}: ${JSON.stringify(evs)}`);
    for (const x of evs) { assert.ok(x.start > addD(s, -1) && x.end <= e); assert.equal(new Date(x.start + "T12:00:00").getDay(), x.len === "weekend" ? 6 : 1); }
    for (let i = 1; i < evs.length; i++) assert.ok(evs[i].start > evs[i - 1].end, "no overlap");
    assert.ok(gapOk(evs, { week: 15, weekend: 7 }), JSON.stringify(evs));
  }
});

test("QX56 over 40 seasons, events follow the shares (±1), every Discipline appears, its events take turns", () => {
  world(D(1), { cfg: { "quests.events.minGapDays": { week: 15, weekend: 7 }, "quests.events.perSeason": 2, "quests.events.weights": { general: 0 } } });   // shares: body 40 · learning 30 · counter 20 · focus 10
  const pool = ["body", "learning", "counter", "focus"].flatMap((d) => [EV(`${d}-a`, d, "weekend"), EV(`${d}-b`, d, "weekend")]);
  const all = [];
  for (let i = 0; i < 40; i++) { const y = 2040 + Math.floor(i / 12), m = String((i % 12) + 1).padStart(2, "0"), last = new Date(y, (i % 12) + 1, 0).getDate(); all.push(...plan(season(300 + i, `${y}-${m}-01`, `${y}-${m}-${last}`), pool)); }
  assert.equal(all.length, 80);
  const by = (k) => all.filter((x) => x.d === k).length, ev = (id) => all.filter((x) => x.id === id).length;
  for (const [d, share] of [["body", 40], ["learning", 30], ["counter", 20], ["focus", 10]]) {
    assert.ok(Math.abs(by(d) - 80 * share / 100) <= 1, `${d}: ${by(d)} vs ${80 * share / 100}`);
    assert.ok(Math.abs(ev(`${d}-a`) - ev(`${d}-b`)) <= 1, `${d}'s events take turns`);
  }
});

test("QX57 a Discipline whose events don't fit this season is skipped and goes first the next season", () => {
  world(D(1), { cfg: { "quests.events.minGapDays": { week: 15, weekend: 7 }, "quests.events.perSeason": 1, "quests.events.weights": { general: 0, focus: 90, body: 10 } } });
  const pool = [EV("fw", "focus", "week"), EV("bwe", "body", "weekend")];
  const a = plan(season(401, "2041-01-02", "2041-01-06"), pool);       // Wed–Sun: no whole Mon–Sun week inside
  assert.deepEqual(a.map((x) => x.id), ["bwe"], "focus can't fit → body gets the slot");
  const b = plan(season(402, "2041-02-01", "2041-02-28"), pool);
  assert.deepEqual(b.map((x) => x.id), ["fw"], "focus first next season");
});

test("QX58 an event naming a habit by key boosts that habit only; quest rewards are never multiplied", async () => {
  const { wake } = world(D(1), { pack: { quests: [{ ...W1("q"), reward: { rp: 30 } }], events: [{ id: "eb", title: "Early bird", discipline: "body", length: "week", effects: [{ kind: "gain_mult", habit: "wake", x: 2, mod: "event" }] }] } });
  getDb().prepare("UPDATE game_events SET start = ?, end = ? WHERE def_id = 'eb'").run(D(1), D(7));
  if (!getDb().prepare("SELECT 1 FROM game_events WHERE def_id = 'eb'").get()) getDb().prepare("INSERT INTO game_events (season, def_id, title, start, end, def) VALUES (3, 'eb', 'Early bird', ?, ?, ?)").run(D(1), D(7), JSON.stringify({ id: "eb", title: "Early bird", discipline: "body", length: "week", effects: [{ kind: "gain_mult", habit: "wake", x: 2, mod: "event" }] }));
  tap(wake, D(1)); LM[D(1)] = 60;
  const day = await scoreDay(D(1), { rpBefore: 0 });
  const w = day.items.find((i) => i.habitId === wake.id), l = day.items.find((i) => i.habitId && i.module === "learning");
  assert.ok(w.mods?.some((m) => m.kind === "event" && m.x === 2), "Wake ×2"); assert.ok(!l.mods?.some((m) => m.kind === "event"), "Learning untouched");
  assert.ok(!day.items.some((i) => i.kind === "quest"), "F32: quests pay XP, not RP");
});

// ---------- quest proposer (pub/sub: habit.added / level.opened → pending proposals) ----------
const props = () => P.pending().map((p) => p.def.id).sort();
test("QX59 a new habit gets quests proposed by its shape; covered, locked and too-small habits get none; idempotent", () => {
  world(D(1));
  const push = H.add("body", { title: "Pushups", gain: "medium", miss: "medium", spec: { full: "20", min: ["5"] }, day: D(1) }); E.dispatchSync();
  assert.deepEqual(props(), ["full-3", "full-run-3", "full-run-7", "min-3", "weekend-full"].map((t) => `p-body-pushups-${t}`), "daily habit: 5 templates (no measure)");
  assert.equal(P.pending().find((p) => p.def.id.endsWith("full-run-7")).def.group, "mega");
  H.add("body", { title: "Floss", gain: "small", miss: "small", day: D(1) }); E.dispatchSync();
  assert.ok(!props().some((x) => x.includes("floss")), "too small (proposer.skipGain)");
  H.add("body", { title: "Wake 6:00", chain: "wake", level: 1, gain: "big", miss: "big", day: D(1) }); E.dispatchSync();
  assert.ok(!props().some((x) => x.includes("wake")), "covered: a pack quest already reads the Wake chain");
  H.add("body", { title: "Cold shower", level: 3, gain: "medium", miss: "medium", day: D(1) }); E.dispatchSync();
  assert.ok(!props().some((x) => x.includes("cold")), "locked (level 3 not open yet)");
  const n = props().length; P.proposeFor(push); E.dispatchSync(); assert.equal(props().length, n, "idempotent");
  const water = H.add("body", { title: "Water", gain: "medium", miss: "medium", spec: { full: "3 L", min: ["1 L"], measure: { unit: "L", min: 1, full: 3 } }, day: D(1) }); E.dispatchSync();
  const m7 = P.pending().find((p) => p.def.id === "p-body-water-measured-7d");
  assert.ok(m7, "measured habit → a last-7-days total"); assert.equal(m7.def.goal.target, 9); assert.equal(m7.def.title, "9 L of Water in the last 7 days");
});

test("QX60 approve → the quest joins the pack and is dealt; reject → gone; level.opened proposes for the new step", async () => {
  world(D(1), { deal: { every: 1, count: 9, maxHeld: 99 } });
  H.add("body", { title: "Pushups", gain: "medium", miss: "medium", day: D(1) }); E.dispatchSync();
  const [a, b] = P.pending();
  P.approve(a.id); P.reject(b.id);
  assert.ok(Q.defs().some((d) => d.id === a.def.id), "in the pack"); assert.ok(!Q.defs().some((d) => d.id === b.def.id));
  assert.throws(() => P.approve(b.id), /No such pending/);
  await nextMorning(D(2));
  assert.ok(Q.list().some((q) => q.def_id === a.def.id), "dealt on the next deal day");
  Q._reset(); Q.wire({ pack: PACK }); assert.ok(Q.defs().some((d) => d.id === a.def.id), "survives a restart (stored)");
  H.add("body", { title: "Cold shower", level: 2, gain: "medium", miss: "medium", day: D(1) }); E.dispatchSync();
  assert.ok(!props().some((x) => x.includes("cold")), "locked at add");
  setLevel("life", 2, D(2)); E.emit("habits", "level.opened", { pool: "life", level: 2, from: D(2) }); E.dispatchSync();
  assert.ok(props().some((x) => x.includes("cold-shower")), "proposed when its level opens");
});

test("QX61 the shipped list (data/quests/core.json): every quest valid, effort 1–5, a known bucket; events valid with a Discipline", async () => {
  const pack = JSON.parse(fs.readFileSync(new URL("../data/quests/core.json", import.meta.url), "utf8"));
  const { validate, validateEvent, disciplineOf, rewardOf } = await import("../src/quests/pack.js");
  const ids = new Set(), buckets = new Set(["learning", "body", "mind", "home", "focus", "counter", "general"]);
  for (const q of pack.quests) {
    assert.deepEqual(validate(q), [], q.id); assert.ok(!ids.has(q.id), `duplicate ${q.id}`); ids.add(q.id);
    assert.ok(Number.isInteger(q.effort) && q.effort >= 1 && q.effort <= 5, q.id);
    assert.ok(buckets.has(disciplineOf(q)), `${q.id}: bucket ${disciplineOf(q)}`);
    assert.ok(Number.isInteger(q.effort), `${q.id} pays XP by its effort`); void rewardOf;
  }
  for (const g of ["season", "mega", "rescue"]) assert.ok(pack.quests.some((q) => q.group === g), `has ${g}`);
  const qs = new Map(pack.quests.map((q) => [q.id, q]));
  for (const e of pack.events) { assert.deepEqual(validateEvent(e, qs), [], e.id); assert.ok(buckets.has(e.discipline), e.id); }
  assert.ok(!pack.quests.some((q) => q.group === "mega" && disciplineOf(q) === "focus"), "no Focus mega ");
});

test("QX62u the Day view: every card carries reward · look · note · show; options and proposals too (guards the screen)", async () => {
  const { questsView } = await import("../src/quests/view.js");
  world(D(1), { pack: { quests: [...PACK.quests, { ...W1("hrs"), show: { divide: 60, unit: "h" } }], events: PACK.events } });
  H.add("body", { title: "Plank", gain: "medium", miss: "medium", day: D(1) }); E.dispatchSync();
  const v = await questsView(D(1));
  assert.ok(v.quests.length > 0);
  for (const c of v.quests) { assert.ok(c.reward && typeof c.reward.rp === "number" && Array.isArray(c.reward.items), `${c.title}: reward`); assert.ok(c.look && "note" in c && "show" in c, c.title); for (const o of c.options) assert.ok(o.reward && o.look, o.title); }
  assert.ok(v.proposals.length && v.proposals.every((p) => p.reward && p.look && p.title));
  assert.deepEqual(v.quests.find((c) => c.title === "hrs").show, { divide: 60, unit: "h" });
});

test("QX76u F31: quest cards pay XP by effort from config (no RP, no items); bosses add XP; numbers are Balance, not code", async () => {
  const { questsView } = await import("../src/quests/view.js");
  world(D(1));
  B.set("quests.xpByEffort", { 1: 11, 2: 22, 3: 33, 4: 44, 5: 55 }, { force: true, reason: "test" });
  B.set("quests.bossXp", 77, { force: true, reason: "test" });
  const v = await questsView(D(1));
  assert.ok(v.quests.length > 0);
  for (const c of v.quests) {
    if (!c.effort) continue;
    assert.equal(c.reward.xp, [0, 11, 22, 33, 44, 55][c.effort], `${c.title}: xp by effort ${c.effort}`);
    assert.equal(c.reward.rp, 0, `${c.title}: no RP from quests`); assert.deepEqual(c.reward.items, [], `${c.title}: no items`);
    for (const o of c.options || []) if (o.effort) assert.equal(o.reward.xp, [0, 11, 22, 33, 44, 55][o.effort], o.title);
  }
  for (const b of v.bosses || []) assert.equal(b.xp, 77, `${b.title}: boss XP`);
});

test("QX77u F31: Home lanes come from config (defaults.json home.lanes) and a setting overrides them", async () => {
  const { dayView } = await import("../src/day.js");
  world(D(1));
  const def = JSON.parse(fs.readFileSync(new URL("../src/defaults.json", import.meta.url), "utf8")).home;
  assert.deepEqual((await dayView(D(1))).lanes, { lanes: def.lanes, rest: def.rest });
  const mine = { lanes: [["Dawn", "04:00", "08:00"]], rest: "Any time" };
  setSetting("core", "home_lanes", mine);
  assert.deepEqual((await dayView(D(1))).lanes, mine);
});

// ---------- rescue card and payout follow ONE rule; boss not multiplied; shield refund under the cap ----------
{
  const winDay = (h, day) => { tap(h, day); learnMin(day, 60); applied(day, 5); };
  const resOf = (day) => getDb().prepare("SELECT result, delta FROM rank_days WHERE date = ?").get(day);
  const rowsOf = (day) => JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = ?").get(day)?.items || "[]");

  test("BC11 season boundary: losses at the end of a season don't carry a rescue into the next (card and payout agree)", async () => {
    const { wake } = world("2027-02-25", { cfg: { "quests.rescue.afterLosses": 2 } });
    winDay(wake, "2027-02-25"); winDay(wake, "2027-02-26");
    await nextMorning("2027-02-28"); await nextMorning("2027-03-01");      // 27 + 28 Feb lost
    assert.equal(resOf("2027-02-28").result, "loss");
    assert.ok(!Q.list({ all: true }).some((q) => q.grp === "rescue" && q.start === "2027-03-01"), "no rescue card in the new season");
    winDay(wake, "2027-03-01"); await nextMorning("2027-03-02");
    assert.ok(!rowsOf("2027-03-01").some((i) => i.kind === "rescue"), "and no rescue pay");
  });

  test("BC12 a rest day inside a losing streak: no rescue on the rest day, the next day gets the card that matches the pay", async () => {
    const { wake } = world(D(1), { cfg: { "quests.rescue.afterLosses": 2 } });
    R._grant("rest-day", 1); R.use("rest-day", { day: D(4) });
    for (const d of [2, 3, 4, 5]) await nextMorning(D(d));                 // lost 1–3, rest 4
    assert.deepEqual([1, 2, 3, 4].map((d) => resOf(D(d))?.result), ["loss", "loss", "loss", "rest"]);
    const starts = Q.list({ all: true }).filter((q) => q.grp === "rescue").map((q) => q.start);
    assert.ok(!starts.includes(D(4)), "never offered on a rest day"); assert.ok(starts.includes(D(5)), "offered after the rest day");
    const c = (await questsView(D(5))).quests.find((q) => q.group === "rescue" && q.start === D(5));
    assert.deepEqual(c.boost, { step: 2, x: 1.35, run: 3 });
    winDay(wake, D(5)); await nextMorning(D(6));
    assert.ok(rowsOf(D(5)).some((i) => i.kind === "rescue" && /after 3 lost days: RP ×1\.35/.test(i.label)), "pays exactly what the card said");
  });

  test("BC13 the rescue multiplies the day's RP, not the weekly boss or quest lines", async () => {
    const { wake: w2 } = world(D(1), { cfg: { "quests.rescue.afterLosses": 2 } });   // Mon–Thu won (body boss need 1)
    for (const d of [1, 2, 3, 4]) winDay(w2, D(d));
    await nextMorning(D(5)); await nextMorning(D(6)); await nextMorning(D(7));   // Fri 5 + Sat 6 lost
    winDay(w2, D(7)); await nextMorning(D(8));                               // Sunday: rescue win + boss
    const its = rowsOf(D(7)), rc = its.find((i) => i.kind === "rescue");
    assert.ok(rc, "rescue paid"); assert.ok(its.some((i) => i.kind === "boss" && i.amount > 0), "the boss pays on the same day (else this test proves nothing)");
    const day = its.filter((i) => !["boss", "quest", "rescue"].includes(i.kind)).reduce((a, i) => a + i.amount, 0);
    assert.equal(rc.amount, Math.round(day * (rc.mods[0].x - 1)), "base = the day's lines only (boss excluded)");
  });

  test("BC14 a shield given back (won day / return) never goes above its hold cap", async () => {
    const { wake } = world(D(1));
    const cap = B.get("items.shield.cap");
    R._grant("shield", cap); await R.useNow("shield", { amount: 50 });      // spent while today is losing
    R._grant("shield", 50);                                                 // refilled to the cap (a drop / the shop)
    winDay(wake, D(1)); await nextMorning(D(2));                            // won → the 50 come back
    assert.equal(R.inventory().shield, cap, "clipped at the cap");
  });
}

test("BC16 an Emergency day RESETS the rescue count; a booster stacks with the rescue multiplier", async () => {
  const winDay = (h, day) => { tap(h, day); learnMin(day, 60); applied(day, 5); };
  const rowsOf = (day) => JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = ?").get(day)?.items || "[]");
  const { wake } = world(D(1), { cfg: { "quests.rescue.afterLosses": 2 } });
  R._grant("emergency", 1); R._grant("booster", 1);
  await nextMorning(D(2)); await nextMorning(D(3));                         // 1–2 lost → a rescue for 3
  assert.ok(Q.list({ all: true }).some((q) => q.grp === "rescue" && q.start === D(3)));
  at(`${D(3)}T07:00:00`); R.use("emergency"); E.dispatchSync();             // 3: Emergency day (a loss that resets the count)
  await nextMorning(D(4)); await nextMorning(D(5));                         // 4 lost: count 1 → no rescue on 5
  const starts = () => Q.list({ all: true }).filter((q) => q.grp === "rescue").map((q) => q.start);
  assert.ok(!starts().includes(D(4)) && !starts().includes(D(5)), "after the Emergency day the count starts from 0");
  await nextMorning(D(6));                                                  // 5 lost: count 2 → rescue #1 (not #4) on 6
  const c = (await questsView(D(6))).quests.find((q) => q.group === "rescue" && q.start === D(6));
  assert.deepEqual(c.boost, { step: 1, x: 1.25, run: 2 }, "back to ×1.25 (2 losses), not a higher step");
  at(`${D(6)}T06:00:00`); R.use("booster", { habitId: wake.id }); E.dispatchSync();
  winDay(wake, D(6)); await nextMorning(D(7));
  const its = rowsOf(D(6)), rc = its.find((i) => i.kind === "rescue"), w = its.find((i) => i.habitId === wake.id);
  assert.ok(rc && /after 2 lost days: RP ×1\.25/.test(rc.label), "rescue ×1.25 paid (after 2 lost days)");
  assert.ok((w.mods || []).some((m) => m.x === 1.5 || /boost/i.test(m.kind)), "the booster is on the habit line");
  const day = its.filter((i) => !["boss", "quest", "rescue"].includes(i.kind)).reduce((a, i) => a + i.amount, 0);
  assert.equal(rc.amount, Math.round(day * 0.25), "the rescue multiplies the boosted day: they stack");
});
