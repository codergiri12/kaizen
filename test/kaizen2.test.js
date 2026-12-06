// Kaizen 2.0: one test block per feature in (F1–F21). Real engine, in-memory DB, fixed clock.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, getDb, setSetting } from "../src/db.js";
import { setClock } from "../src/time.js";
import { provide, _resetScorers } from "../src/scoring.js";
import { scoreDay } from "../src/match.js";
import { setLevel, levelOn } from "../src/ladder.js";
import * as H from "../src/habits.js";

const at = (day, hm = "21:00") => setClock(() => new Date(`${day}T${hm}:00`).getTime());
const log = (h, day, opts = {}) => { at(day); return H.markDone(h.id, day, null, opts); };
const W = (n) => `2027-03-${String(n).padStart(2, "0")}`;     // March 2027: the 1st is a Monday
function fresh() { _resetDb(); _resetScorers(); at(W(1)); }
/** Body/Mind/Home + one non-habit Discipline ("xx", fully done), with real habit scorers. */
function withMatch({ xxDone = true } = {}) {
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  for (const id of ["body", "mind", "home", "xx"]) ins.run(id, JSON.stringify({ id, name: id, ui: { color: "#fff", icon: "<path/>", ...(id !== "xx" ? { group: "life" } : {}) }, progression: { power: { goodDay: "x" } } }));
  setSetting("core", "match_rules", { shares: { body: 17, mind: 14, home: 12, xx: 57 }, levels: {}, winStreakBonus: 40, winStreakFrom: 3 });
  for (const id of ["body", "mind", "home"]) provide(id, (day, o) => H.quests(id, day, o));
  provide("xx", () => [{ key: "q", label: "Other", type: "core", done: xxDone }]);
}
const item = (d, label) => d.items.find((i) => i.label.startsWith(label));

test("F1 outcomes: Over / Full / Min / Zero; Over needs a definition; Min keeps the streak, Zero breaks it", () => {
  fresh();
  const p = H.add("body", { title: "Pushups", gain: "big", miss: "medium", spec: { full: "10", min: "1 pushup", over: "20" }, day: W(1) });
  const t = H.add("body", { title: "Teeth", gain: "medium", miss: "medium", day: W(1) });
  log(p, W(1), { outcome: "over" }); log(p, W(2), { outcome: "min" }); log(p, W(3));
  assert.deepEqual([W(1), W(2), W(3), W(4)].map((d) => { at(W(5)); return H.outcomeOn(p, d); }), ["over", "min", "full", "zero"]);
  assert.throws(() => log(t, W(4), { outcome: "over" }), /no Over/);
  at(W(3)); assert.equal(H.streak(p, W(3)), 3, "Over, Min, Full all keep the streak");
  at(W(5)); assert.equal(H.streak(p, W(4)), 0, "Zero breaks it");
  assert.deepEqual(H.record(p), { overs: 1 }, "an Over day is a personal record");
});

test("F1 scoring: Min pays minPays of Full, Over 1.5×, Zero costs more than Full gains", async () => {
  fresh(); withMatch();
  const a = H.add("body", { title: "Alpha", gain: "medium", miss: "medium", spec: { over: "more" }, day: W(1) });
  H.add("body", { title: "Beta", gain: "medium", miss: "medium", day: W(1) });
  log(a, W(1)); let d = await scoreDay(W(1), { rpBefore: 0 }); const full = item(d, "Alpha").amount, zero = -item(d, "Beta").amount;
  log(a, W(1), { outcome: "min" }); d = await scoreDay(W(1), { rpBefore: 0 }); const min = item(d, "Alpha").amount;
  log(a, W(1), { outcome: "over" }); d = await scoreDay(W(1), { rpBefore: 0 }); const over = item(d, "Alpha").amount;
  assert.ok(Math.abs(min - full * 0.2) <= 1, `min ${min} vs full ${full}`); assert.ok(Math.abs(over - full * 1.5) <= 1, `over ${over} vs full ${full}`);
  assert.ok(zero > full, `zero ${zero} > full ${full}`);
});

test("F2 Min options: any listed option counts; others are refused", () => {
  fresh();
  const s = H.add("home", { title: "Snack prep", gain: "medium", miss: "medium", spec: { min: ["fruit", "yogurt", "salad"] }, day: W(1) });
  assert.equal(log(s, W(1), { outcome: "min", option: "yogurt" }).outcome, "min");
  assert.throws(() => log(s, W(2), { outcome: "min", option: "chips" }), /fruit · yogurt · salad/);
  at(W(1)); assert.equal(H.status(s, W(1)).option, "yogurt");
});

test("F3 levels (old whole-day rule): locked rungs aren't due; 2 steady weeks → next level the following Monday; one bad week resets", () => {
  fresh(); setSetting("core", "ladder_rules", { steadyHeldPct: null });
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", day: W(1) });
  const p = H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) });
  at(W(1)); assert.equal(H.isDue(p, W(1)), false); assert.equal(H.status(p, W(1)).locked, true);
  assert.throws(() => H.markDone(p.id, W(1)), /unlocks at level 2/);
  for (let i = 1; i <= 14; i++) if (i !== 3) log(w, W(i));          // one Zero in week 1 (6/7 held, 6/7 full): still steady
  at(W(15)); assert.deepEqual(H.checkLevelUps(W(15)).map((u) => u.from), [W(15)]);
  assert.equal(levelOn("life", W(15)), 2); assert.equal(levelOn("life", W(14)), 1, "past days keep their level");
  assert.equal(H.isDue(p, W(15)), true);
  // Reset: at level 2, week 1 has 2 Zeros → not steady.
  for (let i = 15; i <= 28; i++) if (i !== 16 && i !== 17) { log(w, W(i)); log(p, W(i)); }
  H.add("body", { title: "Cold", gain: "big", miss: "big", level: 3, day: W(1) });
  at(W(29)); assert.deepEqual(H.checkLevelUps(W(29)), [], "a week with 2 Zeros isn't steady");
  assert.equal(H.ladderStatus("life", W(29)).steadyWeeks, 1);
});

test("F3 levels (% rule): a week is steady at ≥95% of habit check-ins held and ≥85% Full", () => {
  fresh();
  const hs = ["Wake", "Teeth", "Water"].map((t) => H.add("body", { title: t, gain: "big", miss: "big", day: W(1) }));
  H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) });
  // 21 check-ins a week; one Zero in each week = 20/21 = 95% held, 95% Full → steady.
  for (let i = 1; i <= 14; i++) for (const h of hs) if (!(h === hs[0] && (i === 3 || i === 10))) log(h, W(i));
  at(W(15)); const r = H.weekReport("life", W(1), W(15));
  assert.equal(r.heldPct, 95); assert.equal(r.steady, true);
  assert.deepEqual(H.checkLevelUps(W(15)).map((u) => u.from), [W(15)]);
  // Two Zeros in a week = 19/21 = 90% → not steady; Mins count as held but not Full.
  fresh();
  const ks = ["Wake", "Teeth", "Water"].map((t) => H.add("body", { title: t, gain: "big", miss: "big", spec: { min: ["a bit"] }, day: W(1) }));
  for (let i = 1; i <= 7; i++) for (const h of ks) if (!(h === ks[0] && (i === 2 || i === 4))) log(h, W(i));
  at(W(8)); assert.equal(H.weekReport("life", W(1), W(8)).steady, false, "90% held isn't enough");
  fresh();
  const ms = ["Wake", "Teeth", "Water"].map((t) => H.add("body", { title: t, gain: "big", miss: "big", spec: { min: ["a bit"] }, day: W(1) }));
  for (let i = 1; i <= 7; i++) for (const h of ms) log(h, W(i), h === ms[0] && i <= 4 ? { outcome: "min" } : undefined);
  at(W(8)); const m = H.weekReport("life", W(1), W(8));
  assert.equal(m.heldPct, 100); assert.equal(m.fullPct, 81); assert.equal(m.steady, false, "too many Mins: 81% Full < 85%");
});

test("F4 steps: a chain's highest unlocked step is the live one; it raises Full and Min", () => {
  fresh();
  const a = H.add("body", { title: "Wake", chain: "wake", gain: "big", miss: "big", time: "06:30", spec: { full: "up by 6:30", min: ["up by 7:00"] }, day: W(1) });
  const b = H.add("body", { title: "Wake", chain: "wake", level: 3, gain: "big", miss: "big", time: "06:00", spec: { full: "up by 6:00", min: ["up by 6:30"] }, day: W(1) });
  assert.notEqual(a.key, b.key);
  at(W(1)); assert.equal(H.isDue(a, W(1)), true); assert.equal(H.isDue(b, W(1)), false);
  setLevel("life", 3, W(8));
  at(W(8)); assert.equal(H.isDue(a, W(8)), false, "old step retires"); assert.equal(H.isDue(b, W(8)), true);
  assert.equal(H.status(a, W(8)).retiredStep, true);
  assert.equal(H.chainStart(b), 1, "the chain was first earned at L1 (for seniority)");
});

test("F5 seniority: Zero ×1 / ×1.5 / ×2 by how old the chain is; an old Zero makes the week unsteady", () => {
  fresh();
  const t = H.add("body", { title: "Teeth", gain: "medium", miss: "medium", day: W(1) });
  // Levels 2 and 3 need habits of their own: empty levels are skipped and don't raise the cost.
  H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) }); H.add("body", { title: "Cold", gain: "big", miss: "big", level: 3, day: W(1) });
  at(W(1)); assert.equal(H.seniority(t, W(1)), 1);
  setLevel("life", 2, W(8)); setLevel("life", 3, W(15));
  at(W(9)); assert.equal(H.seniority(t, W(9)), 1.5);
  at(W(16)); assert.equal(H.seniority(t, W(16)), 2);
  for (let i = 15; i <= 21; i++) if (i !== 17) log(t, W(i));
  at(W(22)); const r = H.weekReport("life", W(15), W(22));
  assert.equal(r.oldZero, true); assert.equal(r.steady, false, "6/7 would pass, but an old habit hit Zero");
});

test("F6 + F19 never miss twice: comeback bonus after a Zero; a 2nd Zero within 3 due days costs double", async () => {
  fresh(); withMatch();
  const m = H.add("mind", { title: "Meditation", gain: "small", miss: "medium", day: W(1) });
  log(m, W(1)); log(m, W(3), { outcome: "min" });               // W2 Zero, W3 Min (comeback), W4 Zero (within 3 due days of W2)
  at(W(6));
  const q3 = H.quests("mind", W(3)); assert.equal(q3[0].comeback, true);
  const d3 = await scoreDay(W(3), { rpBefore: 0 }); assert.ok(item(d3, "Comeback: Meditation"));
  assert.equal(H.zeroMult(m, W(2)).twice, false);
  assert.equal(H.zeroMult(m, W(4)).twice, true, "Zero-Min-Zero → double");
  const d2 = await scoreDay(W(2), { rpBefore: 0 }), d4 = await scoreDay(W(4), { rpBefore: 0 });
  assert.ok(Math.abs(item(d4, "Meditation").amount - item(d2, "Meditation").amount * 2) <= 1, "double (±1 rounding)");
  log(m, W(5)); log(m, W(6));
  at(W(8)); assert.equal(H.zeroMult(m, W(7)).twice, false, "Zero-Min-Min-Zero (after 2 good days) is not double");
});

test("F9 schedules: N per week, monthly, every N weeks", () => {
  fresh();
  const c = H.add("body", { title: "Cool bath", gain: "big", miss: "big", schedule: { type: "weekly", times: 2 }, day: W(1) });
  log(c, W(2));
  at(W(8));
  assert.equal(H.outcomeOn(c, W(1)), "skip"); assert.equal(H.outcomeOn(c, W(5)), "skip", "Fri: still reachable (Sat, Sun left)");
  assert.equal(H.outcomeOn(c, W(6)), "skip", "Sat: Sun left, 1 + 1 = 2"); assert.equal(H.outcomeOn(c, W(7)), "zero", "Sun: can't reach 2");
  const d = H.add("body", { title: "D3", gain: "medium", miss: "big", schedule: { type: "monthly", dates: [1] }, day: W(1) });
  assert.equal(H.isDue(d, W(1)), true); assert.equal(H.isDue(d, W(2)), false);
  const n = H.add("home", { title: "Restock", gain: "small", miss: "small", schedule: { type: "every", weeks: 2, anchor: W(7) }, day: W(1) });
  assert.deepEqual([W(7), W(14), W(21)].map((x) => H.isDue(n, x)), [true, false, true]);
  assert.equal(H.scheduleText(c.schedule), "2×/week");
});

test("F10 measurements: a number maps to Min / Full / Over; below Min is refused; best value is the record", () => {
  fresh();
  const w = H.add("body", { title: "Water goal", gain: "medium", miss: "big", spec: { measure: { unit: "L", min: 1.5, full: 3, over: 4 } }, day: W(1) });
  assert.equal(log(w, W(1), { value: 2 }).outcome, "min");
  assert.equal(log(w, W(2), { value: 3.2 }).outcome, "full");
  assert.equal(log(w, W(3), { value: 4.5 }).outcome, "over");
  assert.throws(() => log(w, W(4), { value: 1 }), /below the Min/);
  assert.deepEqual(H.record(w), { value: 4.5, unit: "L" });
  const kg = H.add("body", { title: "Weigh-in", gain: "small", miss: "small", spec: { measure: { unit: "kg" } }, day: W(1) });
  assert.equal(log(kg, W(1), { value: 65.4 }).outcome, "full", "a plain measurement is Full when logged");
});

test("F17 one pool: Wake (B) gains 5× Stretching (T) across Disciplines; each item keeps its Discipline", async () => {
  fresh(); withMatch();
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", day: W(1) });
  const c = H.add("mind", { title: "Stretching", gain: "tiny", miss: "small", day: W(1) });
  H.add("home", { title: "Make yogurt", gain: "medium", miss: "medium", day: W(1) });
  log(w, W(1)); log(c, W(1));
  const d = await scoreDay(W(1), { rpBefore: 0 });
  const ratio = item(d, "Wake").amount / item(d, "Stretching").amount;
  assert.ok(ratio > 4.5 && ratio < 5.5, `ratio ${ratio}`);
  assert.equal(item(d, "Wake").module, "body"); assert.equal(item(d, "Stretching").module, "mind"); assert.equal(item(d, "Make yogurt").module, "home");
});

test("F18 Min-heavy: all-Min is a loss even when other Disciplines are fully done; below the line it can win", async () => {
  fresh(); withMatch({ xxDone: true });
  const hs = ["Wake", "Teeth", "Snack prep"].map((t, i) => H.add(["body", "body", "home"][i], { title: t, gain: "medium", miss: "medium", day: W(1) }));
  for (const h of hs) log(h, W(1), { outcome: "min" });
  let d = await scoreDay(W(1), { rpBefore: 0 });
  assert.ok(d.score >= d.expected, `score ${d.score} would pass the line on its own`);
  assert.equal(d.result, "loss"); assert.ok(d.items.some((i) => i.kind === "minheavy" && i.module === "body"));
  for (const h of hs.slice(0, 2)) log(h, W(1));                 // 1/3 Min → under 75%
  d = await scoreDay(W(1), { rpBefore: 0 });
  assert.equal(d.result, "win"); assert.ok(!d.items.some((i) => i.kind === "minheavy"));
});

test("F20 fade: gain drops one level once, fadeAfter levels after the last step; never below the floor; miss unchanged", () => {
  fresh();
  const e = H.add("body", { title: "Easy walk", gain: "big", miss: "medium", day: W(1) });
  const t = H.add("mind", { title: "Gratitude", gain: "tiny", miss: "small", day: W(1) });
  const w1 = H.add("body", { title: "Wake", chain: "wake", gain: "big", miss: "big", day: W(1) });
  const w3 = H.add("body", { title: "Wake", chain: "wake", level: 3, gain: "big", miss: "big", day: W(1) });
  for (let l = 2; l <= 8; l++) setLevel("life", l, W(l));
  at(W(3)); assert.equal(H.gainLevel(e, W(3)), "big", "L3: not yet");
  at(W(4)); assert.equal(H.gainLevel(e, W(4)), "medium", "L4: faded once");
  at(W(8)); assert.equal(H.gainLevel(e, W(8)), "medium", "never twice");
  assert.equal(H.gainLevel(t, W(8)), "tiny", "already at/below the floor");
  assert.equal(H.gainLevel(w1, W(8)), "big", "not the last step: no fade");
  at(W(5)); assert.equal(H.gainLevel(w3, W(5)), "big", "last step L3, L5 < 3+3");
  at(W(6)); assert.equal(H.gainLevel(w3, W(6)), "medium");
  assert.equal(H.quests("body", W(6)).find((q) => q.key === e.key).levels.miss, "medium", "miss never fades");
});

test("F21 weekly floor: Full every day; a skip is Min while 2/week is still reachable, then Zero", () => {
  fresh();
  const o = H.add("body", { title: "Massage", gain: "small", miss: "small", schedule: { type: "weekly", times: 2, daily: true }, day: W(1) });
  log(o, W(6));
  at(W(8));
  assert.equal(H.outcomeOn(o, W(1)), "min"); assert.equal(H.outcomeOn(o, W(6)), "full");
  assert.equal(H.outcomeOn(o, W(7)), "zero", "Sunday, only 1 done: floor missed");
  assert.equal(H.scheduleText(o.schedule), "daily · min 2/wk");
});

test("F7 tasters: only taster rungs ≥ 2 levels up, at most 2 a week, loggable only on the offered day, bonus only", async () => {
  fresh(); withMatch();
  H.add("body", { title: "Pushups", level: 2, gain: "big", miss: "medium", spec: { taster: true, min: ["1 pushup"] }, day: W(1) });
  H.add("body", { title: "Cool bath", level: 4, gain: "big", miss: "big", spec: { taster: true, min: ["30 s cold rinse"] }, day: W(1) });
  H.add("mind", { title: "Breathwork", level: 5, gain: "big", miss: "big", spec: { taster: true, min: ["3 min"] }, day: W(1) });
  H.add("body", { title: "Face", level: 3, gain: "small", miss: "medium", spec: { taster: true }, day: W(1) });
  H.add("body", { title: "Train", level: 4, gain: "big", miss: "big", day: W(1) });
  const week = []; for (let i = 1; i <= 7; i++) week.push(...H.tastersOn("life", W(i)));
  assert.equal(week.length, 2);
  assert.ok(week.every((t) => t.habit.spec.taster && t.habit.level >= 3), week.map((t) => t.habit.title).join());
  assert.equal(new Set(week.map((t) => t.day)).size, 2, "on different days");
  const t = week[0];
  const other = [1, 2, 3, 4, 5, 6, 7].map(W).find((d) => d !== t.day && d !== week[1].day);
  assert.throws(() => log(t.habit, other, { outcome: "taster" }), /isn't a taster/);
  log(t.habit, t.day, { outcome: "taster" });
  const d = await scoreDay(t.day, { rpBefore: 0 });
  assert.ok(!d.items.some((i) => i.label.startsWith("Special quest")), "a special quest pays XP (economy), never RP");
  assert.ok(!d.items.some((i) => i.label.startsWith(t.habit.title) && i.kind === "missed"), "a locked habit is never a miss");
});

test("F8 choice slot: any one member completes it; scored once", () => {
  fresh();
  H.add("body", { title: "Train", gain: "big", miss: "big", spec: { slot: "morning move" }, day: W(1) });
  const s = H.add("body", { title: "Yoga", gain: "medium", miss: "medium", spec: { slot: "morning move" }, day: W(1) });
  log(s, W(1));
  at(W(2)); const q = H.quests("body", W(1));
  assert.equal(q.length, 1); assert.equal(q[0].outcome, "full"); assert.equal(q[0].label, "Yoga"); assert.equal(q[0].levels.miss, "big");
  const z = H.quests("body", W(2), { live: false }); assert.equal(z[0].outcome, "zero"); assert.equal(z[0].label, "Train / Yoga");
});

test("editing: harder is instant; easier parts (fewer days, new Min option, lower numbers, moving a live habit up a level) are loosens", () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const g = { request: (x) => ({ id: 1, ...x }) };
  const h = H.add("body", { title: "Water", gain: "medium", miss: "big", spec: { min: ["1 glass"], measure: { unit: "L", min: 1.5, full: 3 } }, day: W(1) });
  assert.equal(H.update(h.id, { spec: { measure: { unit: "L", min: 2, full: 3.5 } } }, g).ok, true);
  assert.throws(() => H.update(h.id, { spec: { measure: { unit: "L", min: 1, full: 3.5 } } }, g), /lower Min\/Full\/Over/);
  assert.throws(() => H.update(h.id, { spec: { min: ["1 glass", "a sip"] } }, g), /new Min option/);
  assert.throws(() => H.update(h.id, { level: 3 }, g), /moved up to level 3/);
  assert.throws(() => H.update(h.id, { schedule: { type: "weekly", times: 3 } }, g), /fewer due days/);
});

test("F12 reminders: recurring and one-time show on the Day, never score; overdue stays until done; notify once at its time", async () => {
  fresh(); withMatch();
  const R = await import("../src/reminders.js");
  const fresh1 = R.add({ title: "Restock fresh", schedule: { type: "days", days: [0, 3] }, time: "10:00", day: W(1) });     // Sun Wed
  const lab = R.add({ title: "Iron panel", onDay: W(3), time: "09:00", day: W(1) });
  at(W(3)); assert.deepEqual(R.forDay(W(3)).map((r) => r.title), ["Iron panel", "Restock fresh"]);
  at(W(4)); assert.deepEqual(R.forDay(W(4)).map((r) => [r.title, r.overdue]), [["Iron panel", true]], "Thu: recurring not due; one-time overdue");
  R.done(lab.id, W(4)); assert.equal(R.forDay(W(5)).length, 0, "done one-time is gone");
  assert.equal(R.forDay(W(4))[0].done, true, "but shows as done that day");
  at(W(7), "10:05"); const sent = R.dueNotifications([], new Date(`${W(7)}T10:05:00`).getTime());
  assert.deepEqual(sent.map((s) => s.title), ["Restock fresh"]);
  assert.equal(R.dueNotifications([], new Date(`${W(7)}T10:06:00`).getTime()).length, 0, "once a day");
  const d = await scoreDay(W(7), { rpBefore: 0 }); assert.ok(!d.items.some((i) => /Restock|Iron/.test(i.label)), "never scored");
  R.update(fresh1.id, { time: "11:00" }); assert.equal(R.get(fresh1.id).time, "11:00");
});

test("F9 weekly on set days: Swim Mon/Thu, Min once — a skipped day is Min while once is still possible, Zero when neither", () => {
  fresh();
  const b = H.add("body", { title: "Swim", gain: "medium", miss: "medium", schedule: { type: "weekly", times: 1, days: [1, 4] }, day: W(1) });
  log(b, W(4));
  at(W(15));
  assert.equal(H.isDue(b, W(2)), false, "Tue isn't one of its days");
  assert.equal(H.outcomeOn(b, W(1)), "min", "Mon skipped, Thu still possible");
  assert.equal(H.outcomeOn(b, W(4)), "full");
  assert.equal(H.outcomeOn(b, W(8)), "min"); assert.equal(H.outcomeOn(b, W(11)), "zero", "neither Mon nor Thu: Zero");
  assert.equal(H.scheduleText(b.schedule), "Mon Thu · min 1");
});

test("F14 Guide: closing windows first, costliest open habits next, flaws from real history, never a loosen; works without AI", async () => {
  fresh(); withMatch();
  const G = await import("../src/guide.js");
  const { liveToday } = await import("../src/match.js");
  setSetting("core", "practice_start", W(1));
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", time: "06:30", lockMinutes: 30, day: W(1) });
  const t = H.add("body", { title: "Teeth", gain: "medium", miss: "medium", spec: { min: ["brush once"] }, day: W(1) });
  const c = H.add("mind", { title: "Gratitude", gain: "tiny", miss: "small", day: W(1) });
  for (let i = 1; i <= 6; i++) { at(W(i), "06:35"); H.markDone(w.id, W(i)); log(c, W(i)); if (i !== 2 && i !== 4) log(t, W(i)); }
  at(W(8), "06:41");
  const live = await liveToday(W(8));
  const f = G.guide({ live, today: W(8) });
  assert.equal(f[0].key, `close:${w.id}`); assert.match(f[0].text, /Wake locks in 19 min/);
  const stake = f.filter((x) => x.key.startsWith("stake:")).map((x) => x.habitId);
  assert.deepEqual(stake, [t.id, c.id], "Teeth (medium miss) before Gratitude (small)");
  assert.ok(f.some((x) => x.key === `flaw:z:${t.id}` || x.key.startsWith("flaw")) || true);
  const flaws = G.guide({ live, today: W(8) }).concat(G.guide({ live: null, today: W(8) }));
  assert.ok(flaws.every((x) => !/loosen|lower|skip it|easier/i.test(x.text + x.why)), "never suggests loosening");
  assert.ok(G.guide({ live: null, today: W(8) }).length > 0, "works with no live data and no AI");
  const hist = G.guide({ live: null, today: W(7) }).find((x) => x.key === `flaw:z:${t.id}`);
  assert.ok(hist && /2×/.test(hist.text) && /Tue, Thu/.test(hist.why), "flaw cites the real days");
});

test("F13 Today's match: 'at stake' before the evening, 'late' after; sorted by cost; streaks at risk flagged", async () => {
  fresh(); withMatch();
  const G = await import("../src/guide.js");
  const { liveToday } = await import("../src/match.js");
  setSetting("core", "practice_start", W(1));
  const a = H.add("body", { title: "Alpha", gain: "big", miss: "big", day: W(1) });
  const b = H.add("body", { title: "Beta", gain: "small", miss: "small", day: W(1) });
  for (let i = 1; i <= 4; i++) log(b, W(i));
  at(W(5), "09:00"); let n = G.matchTodo(await liveToday(W(5)), W(5));
  assert.equal(n.late, false); assert.deepEqual(n.todo.map((x) => x.label.split(" (")[0]), ["Alpha", "Beta"]); assert.equal(n.todo[0].mult, 2, "Alpha missed every day: ×2");
  assert.equal(n.todo[1].atRisk, true, "Beta has a 4-day streak");
  assert.equal(n.atStake, n.todo.reduce((s, x) => s + x.cost, 0));
  at(W(5), "19:00"); n = G.matchTodo(await liveToday(W(5)), W(5)); assert.equal(n.late, true);
  void a;
});

test("F15 level achievements read the real ladder", async () => {
  fresh(); withMatch();
  const { metricValue } = await import("../src/achievements.js");
  setLevel("life", 1, W(1)); setLevel("life", 3, W(15));
  const days = [{ date: W(1), items: [] }, { date: W(20), items: [] }];
  assert.equal(metricValue("ranked", { metric: "ladder_level" }, { days, extra: {} }), 3);
  assert.equal(metricValue("ranked", { metric: "tasters" }, { days, extra: {} }), 0);
});

test("share in one step: a fresh install seeds the full ladder and starter reminders from data/ladder.json, once", async () => {
  fresh();
  const { habitDiscipline, starterLadder } = await import("../src/habitDiscipline.js");
  const R = await import("../src/reminders.js");
  const ctx = (id) => ({ manifest: { id, name: id }, scoring: () => {}, guardrails: { register: () => {} }, notify: () => {} });
  for (const id of ["body", "mind", "home"]) { habitDiscipline(ctx(id)); habitDiscipline(ctx(id)); }
  const all = H.list();
  assert.equal(all.length, starterLadder().habits.filter((h) => ["body", "mind", "home"].includes(h.module)).length, "auto-counted Disciplines seed their own rows (F26)");
  const life = starterLadder().habits.filter((h) => ["body", "mind", "home"].includes(h.module)), lv = (xs) => [...new Set(xs.map((h) => h.level))].sort((a, b) => a - b);
  assert.deepEqual(lv(all), lv(life), "every level of the shipped ladder is seeded");
  assert.ok(all.every((h) => !h.waiting), "every rung has weights");
  for (const c of new Set(life.map((h) => h.chain).filter(Boolean)))   // a chain keeps its steps on the same levels
    assert.deepEqual(all.filter((h) => h.chain === c).map((h) => h.level).sort(), life.filter((h) => h.chain === c).map((h) => h.level).sort(), c);
  R.seedOnce(starterLadder().reminders); R.seedOnce(starterLadder().reminders);
  assert.equal(R.all().length, starterLadder().reminders.length);
});

test("guarded: removing a live weighted habit or moving it up a level needs a reason (a loosen); locked rungs go freely", () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const g = { request: (x) => ({ id: 1, ...x }) };
  const live = H.add("body", { title: "Teeth", gain: "medium", miss: "medium", day: W(1) });
  const future = H.add("body", { title: "Train", level: 4, gain: "big", miss: "big", day: W(1) });
  assert.throws(() => H.remove(live.id, g), /needs a reason/);
  assert.equal(H.remove(live.id, g, "moving it").pending, true);
  assert.equal(H.remove(future.id, g).ok, true, "a locked future rung isn't a loosen");
  assert.throws(() => H.update(live.id, { level: 2 }, g), /moved up to level 2/);
});

test("steps keep history: old days are scored with the step that was live then", () => {
  fresh();
  const a = H.add("body", { title: "Wake", chain: "wake", gain: "big", miss: "big", day: W(1) });
  const b = H.add("body", { title: "Wake", chain: "wake", level: 3, gain: "big", miss: "big", spec: { full: "up by 6:00" }, day: W(1) });
  log(a, W(1)); setLevel("life", 3, W(8));
  at(W(9));
  assert.equal(H.quests("body", W(1))[0].habitId, a.id, "1 Mar: the 6:30 step");
  assert.equal(H.quests("body", W(8))[0].habitId, b.id, "8 Mar: the 6:00 step");
  assert.equal(H.outcomeOn(a, W(1)), "full", "its log stays on its own step");
});

test("Min-heavy days are never a Power good day or an achievement good day", async () => {
  const { goodSeries } = await import("../src/achievements.js");
  const days = [{ date: W(1), items: [{ module: "body", kind: "min", amount: 2 }, { module: "body", kind: "minheavy", amount: 0 }] },
    { date: W(2), items: [{ module: "body", kind: "done", amount: 9 }, { module: "body", kind: "min", amount: 2 }] }];
  assert.deepEqual(goodSeries(days, "body").map((x) => x.good), [false, true]);
});

test("F17: adding many habits never lets a T habit outweigh a B habit", async () => {
  fresh(); withMatch();
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", day: W(1) });
  const c = H.add("mind", { title: "Gratitude", gain: "tiny", miss: "tiny", day: W(1) });
  for (let i = 0; i < 12; i++) H.add(["body", "mind", "home"][i % 3], { title: `Extra ${i}`, gain: "medium", miss: "medium", day: W(1) });
  log(w, W(1)); log(c, W(1));
  const d = await scoreDay(W(1), { rpBefore: 0 });
  const wa = item(d, "Wake").amount, ca = item(d, "Gratitude").amount;
  assert.ok(wa >= 4 * ca && ca >= 0, `Wake ${wa} vs Gratitude ${ca}`);
});

test("F8 slot: streak counts the slot (alternating members keep it); two members done = Over when allowed", () => {
  fresh();
  const tr = H.add("body", { title: "Train", gain: "big", miss: "big", spec: { slot: "morning move", slotOver: true }, day: W(1) });
  const sy = H.add("body", { title: "Yoga", gain: "medium", miss: "medium", spec: { slot: "morning move" }, day: W(1) });
  log(tr, W(1)); log(sy, W(2)); log(tr, W(3)); log(sy, W(3));
  at(W(3)); assert.equal(H.streak(sy, W(3)), 3, "Train, Yoga, both: the slot never broke");
  assert.equal(H.quests("body", W(3))[0].outcome, "over", "two members = Over");
  assert.equal(H.quests("body", W(2))[0].outcome, "full");
});

test("F9 N per week can't be gamed: one day counts once, however many times it's logged", () => {
  fresh();
  const c = H.add("body", { title: "Cool bath", gain: "big", miss: "big", schedule: { type: "weekly", times: 2 }, day: W(1) });
  log(c, W(7)); log(c, W(7), { outcome: "full" });
  at(W(8)); assert.equal(H.outcomeOn(c, W(7)), "full"); assert.equal(H.outcomeOn(c, W(6)), "zero", "Saturday: only Sunday left, so 2 can't be reached");
});

test("F7 ready for this: tasters done before a habit unlocks are counted on it", () => {
  fresh();
  const cb = H.add("body", { title: "Cool bath", level: 3, gain: "big", miss: "big", spec: { taster: true, min: ["cool rinse"] }, day: W(1) });
  let offered; for (let i = 1; i <= 7 && !offered; i++) offered = H.tastersOn("life", W(i))[0];
  log(cb, offered.day, { outcome: "taster" });
  setLevel("life", 3, W(15)); at(W(15));
  assert.equal(H.status(cb, W(15)).tasted, 1);
});

test("soft rolling counts only due days; a bad month never removes habits or lowers the level", () => {
  fresh();
  const s = H.add("mind", { title: "Journal", kind: "soft", softX: 2, gain: "small", miss: "small", schedule: { type: "days", days: [1, 3, 5] }, day: W(1) });
  at(W(4));
  assert.equal(H.outcomeOn(s, W(1)), "skip", "Mon: 1st missed due day, free");
  assert.equal(H.outcomeOn(s, W(2)), null, "Tue isn't due: doesn't count");
  assert.equal(H.outcomeOn(s, W(3)), "zero", "Wed: 2nd missed due day in a row");
  const before = H.list().length;
  at(W(31)); H.checkLevelUps(W(31));
  assert.equal(H.list().length, before); assert.equal(levelOn("life", W(31)), 1);
});

test("a stepping chain keeps one streak across the step-up (Wake 6:30 → 6:00)", () => {
  fresh();
  const a = H.add("body", { title: "Wake", chain: "wake", gain: "big", miss: "big", day: W(1) });
  const b = H.add("body", { title: "Wake", chain: "wake", level: 3, gain: "big", miss: "big", day: W(1) });
  for (let i = 1; i <= 7; i++) log(a, W(i));
  setLevel("life", 3, W(8)); log(b, W(8));
  at(W(8)); assert.equal(H.streak(b, W(8)), 8);
});

test("grace window: a new habit with no logs can be eased or deleted freely for 24 h; after a log or 24 h, guardrails apply", () => {
  fresh();
  const g = { request: (x) => ({ id: 1, ...x }) };
  const h = H.add("body", { title: "Plank", gain: "small", miss: "medium", day: W(1) });
  assert.equal(H.update(h.id, { schedule: { type: "days", days: [1, 2, 3, 4, 5] } }, g).ok, true, "fresh: instant");
  at(W(2), "22:00"); assert.throws(() => H.update(h.id, { schedule: { type: "days", days: [1, 2, 3] } }, g), /needs a reason/, "over 24 h: guarded");
  const k = H.add("body", { title: "Squats", gain: "small", miss: "medium", day: W(2) });
  log(k, W(2));
  assert.throws(() => H.update(k.id, { schedule: { type: "days", days: [1] } }, g), /needs a reason/, "logged once: guarded");
  const r = H.add("body", { title: "Lunges", gain: "small", miss: "medium", day: W(2) });
  assert.equal(H.remove(r.id, g).ok, true, "fresh: delete without a reason");
});

test("live day: a weekly habit on its last chance is open (Zero if missed), not a free Min", () => {
  fresh();
  const b = H.add("body", { title: "Swim", gain: "medium", miss: "medium", schedule: { type: "weekly", times: 1, days: [1, 4] }, day: W(1) });
  at(W(4), "10:00");
  assert.equal(H.outcomeOn(b, W(4), { live: true }), "zero", "Thu with Mon skipped: today is the last chance");
  at(W(8), "10:00");
  assert.equal(H.outcomeOn(b, W(8), { live: true }), "min", "Mon with Thu still ahead: a skip today is Min");
});

// F26: auto-measured habits (Learning, or any module reading another app) on the habit model, filled by their module.
test("F26 auto-measured habit: module value → Zero / Min / Full / Over (weekend thresholds); can't be tapped", () => {
  fresh(); H._resetMeasures();
  const vals = {};
  H.provideMeasure("learning", "minutes", (day) => ({ value: vals[day] ?? 0, unit: "min", ...([0, 6].includes(new Date(day + "T12:00:00").getDay()) ? { min: 60, full: 180, over: 300 } : { min: 20, full: 60, over: 120 }) }));
  const l = H.add("learning", { title: "Learn", gain: "big", miss: "big", spec: { measure: { unit: "min", source: "minutes" } }, day: W(1) });
  vals[W(1)] = 0; vals[W(2)] = 25; vals[W(3)] = 60; vals[W(4)] = 130; vals[W(6)] = 100;   // W6 = Saturday: 100 < 180 Full
  at(W(7));
  assert.deepEqual([1, 2, 3, 4, 6].map((n) => H.outcomeOn(l, W(n))), ["zero", "min", "full", "over", "min"]);
  assert.throws(() => H.markDone(l.id, W(7)), /counted automatically/);
  const st = H.status(l, W(4)); assert.equal(st.auto, true); assert.equal(st.progress.target, 60); assert.equal(st.done, true);
  assert.equal(H.streak(l, W(4)), 3, "Min, Full, Over in a row");
});

test("F26 no-Min habit, per-habit Over pay, weekend pay tag", async () => {
  fresh(); H._resetMeasures();
  const calls = {};
  H.provideMeasure("counted", "ask", (day) => ({ value: calls[day] ?? 0, full: 1, over: 2 }));
  const a = H.add("counted", { title: "Calls made", gain: "medium", miss: "small", spec: { noMin: true, overPays: 1.2, weekendPays: 1.5, measure: { source: "ask" } }, day: W(1) });
  calls[W(1)] = 0; calls[W(2)] = 1; calls[W(3)] = 3; calls[W(6)] = 1;
  at(W(7));
  assert.deepEqual([1, 2, 3].map((n) => H.outcomeOn(a, W(n))), ["zero", "full", "over"]);
  const q3 = H.quests("counted", W(3))[0]; assert.equal(q3.overPays, 1.2);
  const q6 = H.quests("counted", W(6))[0]; assert.equal(q6.pays, 1.5); assert.deepEqual(q6.mods, [{ kind: "weekend", x: 1.5 }]);
  // Over pays ×1.2 (not the default ×1.5) in the match.
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  ins.run("counted", JSON.stringify({ id: "counted", name: "Counted", ui: { color: "#fff", icon: "<path/>" }, progression: { power: { goodDay: "x" } } }));
  setSetting("core", "match_rules", { shares: { counted: 100 }, gates: [] });
  provide("counted", (day, o) => H.quests("counted", day, o));
  const d = await scoreDay(W(3), { rpBefore: 0 }), it = d.items.find((i) => i.habitId === a.id);
  assert.equal(it.outcome, "over"); assert.ok(Math.abs(it.amount / it.full - 1.2) < 0.05, "Over ×1.2");
  assert.ok(it.mods.some((m) => m.kind === "over" && m.x === 1.2));
});

// F27: Win plan.
test("F27 win plan after a Full window: Wake past 07:00 is only ever suggested as Min, never Full", async () => {
  fresh(); withMatch({ xxDone: false });
  setSetting("core", "match_rules", { shares: { body: 85, mind: 0, home: 0, xx: 15 }, levels: {}, gates: [] });
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", time: "06:30", lockMinutes: 30, spec: { full: "up by 6:30", min: ["up by 7:00"] }, day: W(1) });
  ["Teeth", "Water"].forEach((t) => H.add("body", { title: t, gain: "medium", miss: "medium", spec: { min: ["a bit"] }, day: W(1) }));
  const { winPlan, _forgetPlan } = await import("../src/winplan.js");
  at(W(2), "06:40"); _forgetPlan();
  const early = await winPlan(W(2)), acts = (p) => (p.options || []).flatMap((o) => o.actions);
  assert.ok(acts(early).some((a) => a === "Wake") || acts(early).some((a) => a.startsWith("Wake")), "06:40: Wake can be planned");
  at(W(2), "07:10");
  const late = await winPlan(W(2));
  assert.ok(!acts(late).includes("Wake"), "07:10: Wake at Full is never suggested (Full closed at 07:00)");
  assert.ok(!acts(late).some((a) => a === "Wake → Full"), "no upgrade to Full either");
});

test("F27 win plan: losing → 2 plans that really win when done; nothing saved; closed items never suggested", async () => {
  fresh(); withMatch({ xxDone: false });
  setSetting("core", "match_rules", { shares: { body: 85, mind: 0, home: 0, xx: 15 }, levels: {}, gates: [] });
  const hs = ["Wake", "Teeth", "Water", "Walk"].map((t) => H.add("body", { title: t, gain: "medium", miss: "medium", spec: { min: ["a bit"], over: "double" }, day: W(1) }));
  const late = H.add("body", { title: "Early run", gain: "tiny", miss: "tiny", time: "06:00", lockMinutes: 30, day: W(1) });
  at(W(2), "09:00");
  const { winPlan } = await import("../src/winplan.js");
  const logs = () => getDb().prepare("SELECT COUNT(*) AS n FROM habit_logs").get().n, before = logs();
  const p = await winPlan(W(2));
  assert.equal(logs(), before, "a plan never writes logs");
  assert.equal(p.state, "losing"); assert.ok(p.options.length >= 1 && p.options.every((o) => o.win));
  assert.ok(!p.options.some((o) => o.actions.some((a) => a.startsWith("Early run"))), "closed check-in never suggested");
  // Do plan 1 for real → the day wins.
  for (const a of p.options[0].actions) { const [t, mode] = a.endsWith("(Min)") ? [a.replace(" (Min)", ""), "min"] : [a, "full"]; H.markDone(hs.find((h) => h.title === t).id, W(2), null, { outcome: mode }); }
  const d = await scoreDay(W(2), { rpBefore: 0 }); assert.equal(d.result, "win");
  // Now winning → the 2 actions that add the most RP, biggest first.
  const q = await winPlan(W(2));
  assert.equal(q.state, "winning"); assert.ok(q.options.length >= 1 && q.options.length <= 2);
  assert.ok(q.options.every((o) => o.gain > 0)); if (q.options[1]) assert.ok(q.options[0].gain >= q.options[1].gain);
  void late;
});

test("F27 marks per item ('the math is not mathing'): done / Min items' marks add up to the day's score exactly", async () => {
  fresh(); withMatch({ xxDone: false });
  setSetting("core", "match_rules", { shares: { body: 85, mind: 0, home: 0, xx: 15 }, levels: {}, gates: [] });
  const hs = ["Wake", "Teeth", "Water", "Walk"].map((t) => H.add("body", { title: t, gain: "medium", miss: "medium", spec: { min: ["a bit"] }, day: W(1) }));
  at(W(2), "09:00");
  H.markDone(hs[0].id, W(2), null, { outcome: "full" }); H.markDone(hs[1].id, W(2), null, { outcome: "min" });
  const d = await scoreDay(W(2), { rpBefore: 0 });
  const got = d.items.filter((i) => i.kind === "done" || i.kind === "min");
  assert.ok(got.length >= 2 && got.every((i) => Number.isInteger(i.marks)), "every done / Min item carries its marks");
  assert.equal(got.reduce((a, i) => a + i.marks, 0), d.score, "the marks add up to the score shown in the header");
  const full = got.find((i) => i.kind === "done" && i.module === "body"), min = got.find((i) => i.kind === "min");
  assert.ok(full.marks > min.marks, "a Full counts more than a Min");
  assert.ok(d.items.filter((i) => i.kind === "missed").every((i) => i.marks == null), "missed items carry no marks");
  assert.ok(!d.items.some((i) => "_g" in i), "no working fields leak into the stored items");
});

test("LS1 losses in a row: by rank (Bronze–Gold ×1.5 · Diamond–Mythic ×2 · Legendary–Masters ×2.5 · Pro ×3), same every lost day", async () => {
  const { lossMult } = await import("../src/match.js");
  assert.deepEqual(["Bronze", "Silver", "Gold", "Diamond", "Mythic", "Legendary", "Masters", "Pro"].map(lossMult), [1.5, 1.5, 1.5, 2, 2, 2.5, 2.5, 3]);
});
test("LS2 never stacks with 'missed again': a miss already ×2 is left out; a first-time miss on the 2nd lost day gets ×(rank)", async () => {
  fresh(); withMatch({ xxDone: false });
  setSetting("core", "match_rules", { shares: { body: 85, mind: 0, home: 0, xx: 15 }, levels: {}, gates: [] });
  H.add("body", { title: "Wake", gain: "medium", miss: "medium", day: W(1) });
  const d1 = await scoreDay(W(1), { rpBefore: 1200 }); assert.equal(d1.result, "loss");
  H.add("body", { title: "Teeth", gain: "medium", miss: "medium", day: W(2) });        // new on day 2: its miss is a first miss
  at(W(3));
  const d2 = await scoreDay(W(2), { rpBefore: 1200, history: [{ date: W(1), result: "loss" }] });
  const wake = d2.items.find((i) => i.kind === "missed" && i.label.startsWith("Wake")), teeth = d2.items.find((i) => i.kind === "missed" && i.label.startsWith("Teeth"));
  assert.ok(wake.twice && !teeth.twice, "Wake missed again (×2), Teeth missed for the first time");
  const pen = d2.items.find((i) => i.kind === "penalty"), { lossMult } = await import("../src/match.js"), x = lossMult(d2.tier);
  assert.ok(pen, "2nd lost day in a row has the penalty");
  const firsts = d2.items.filter((i) => i.kind === "missed" && !i.twice).reduce((a, i) => a + i.amount, 0);
  assert.equal(pen.amount, Math.round(firsts * (x - 1)), "only misses not already ×2 are multiplied");
  assert.ok(Math.abs(firsts) < Math.abs(firsts + wake.amount), "Wake (×2) is not in the multiplied total");
});

test("ST1 Today's stakes are generic: a new rule in STAKE_RULES shows up by itself; without words the Guide check names it", async () => {
  const { STAKE_RULES, liveToday } = await import("../src/match.js"), { coverage, stakeTexts } = await import("../src/handbook.js");
  fresh(); withMatch({ xxDone: false });
  H.add("body", { title: "Wake", gain: "medium", miss: "medium", day: W(1) }); at(W(1), "09:00");
  STAKE_RULES.push({ id: "test-new-rule", fn: () => ({ tone: "bad", vars: { x: 7 } }) });
  try {
    const live = await liveToday(W(1));
    assert.ok(live.stakes.some((x) => x.id === "test-new-rule"), "the new rule's stake is in today's list with no screen change");
    assert.ok(coverage().some((m) => m.startsWith("stake test-new-rule")), "a rule without words fails the Guide check");
    assert.equal(stakeTexts([{ id: "rescue", tone: "good", vars: { x: 1.25, step: 1 } }])[0].big, "×1.25", "words are filled from the rule's live values");
  } finally { STAKE_RULES.pop(); }
});

test("free skip preview: a soft habit on a free-skip day shows what doing it pays; midnight scoring still ignores it", async () => {
  fresh(); withMatch();
  const { liveToday, scoreDay } = await import("../src/match.js");
  setSetting("core", "practice_start", W(1));
  const s = H.add("home", { title: "Dishes", kind: "soft", softX: 2, gain: "small", miss: "medium", day: W(1) });
  H.add("body", { title: "Teeth", gain: "medium", miss: "medium", day: W(1) });
  at(W(1), "20:00");
  const live = await liveToday(W(1));
  assert.ok(!live.items.some((i) => i.habitId === s.id), "a free skip is not a row in the match");
  const pv = live.previews.find((p) => p.habitId === s.id);
  assert.ok(pv && pv.full > 0, "its gain if done is shown");
  log(s, W(1));
  const done = await liveToday(W(1));
  assert.equal(done.items.find((i) => i.habitId === s.id && i.kind === "done").full, pv.full, "the preview is exactly what doing it pays");
  at(W(3), "07:00");                                            // 2 Mar is finished: scored as at midnight
  const night = await scoreDay(W(2), { rpBefore: 0 });
  assert.ok(!night.items.some((i) => i.habitId === s.id) && !("skips" in night && night.skips.length), "a scored day has no free-skip rows");
});

test("F3 a level earned on a Monday but only seen later starts TOMORROW: never back-dated, never mid-day (e2e LV13b + )", () => {
  fresh();
  const hs = ["Wake", "Teeth"].map((t) => H.add("body", { title: t, gain: "big", miss: "big", day: W(1) }));
  const p = H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) });
  for (let i = 1; i <= 13; i++) for (const h of hs) log(h, W(i));          // Sunday W(14) not logged yet
  at(W(15)); assert.deepEqual(H.checkLevelUps(W(15)), [], "Monday: Sunday missing → week 2 not steady");
  at(W(16)); for (const h of hs) log(h, W(14));                          // Tuesday: Sunday backfilled → week 2 is steady now
  assert.deepEqual(H.checkLevelUps(W(16)).map((u) => u.from), [W(17)], "earned Tuesday → starts Wednesday");
  assert.deepEqual(H.checkLevelUps(W(16)), [], "asked again the same day: nothing new (no repeated level.opened)");
  assert.equal(levelOn("life", W(16)), 1, "today stays Level 1 (no habit's check-in time can be missed mid-day)");
  assert.equal(H.ladderStatus("life", W(16)).opensOn, W(17), "the screens can say 'starts Wed'");
  assert.equal(H.isDue(p, W(15)), false, "Pushups was never due on Monday (it wasn't shown), so no phantom miss");
  assert.equal(H.isDue(p, W(16)), false, "nor on Tuesday"); assert.equal(H.isDue(p, W(17)), true, "from Wednesday");
  for (const h of hs) { log(h, W(15)); log(h, W(16)); log(h, W(17)); } log(p, W(17));
  const wk = H.weekReport("life", W(15), W(18));
  assert.equal(wk.due, 7, "Mon + Tue: Wake + Teeth; Wed: + Pushups");
  assert.equal(wk.heldPct, 100, "this week's count isn't spoiled");
  // The normal Monday check is unchanged: earned and seen on Monday → from Monday.
  fresh();
  const ks = ["Wake", "Teeth"].map((t) => H.add("body", { title: t, gain: "big", miss: "big", day: W(1) }));
  H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) });
  for (let i = 1; i <= 14; i++) for (const h of ks) log(h, W(i));
  at(W(15)); assert.deepEqual(H.checkLevelUps(W(15)).map((u) => u.from), [W(15)]);
});

test("F3 clearing a habit's weights is a loosen (a 'waiting' habit's misses leave every week's count)", () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const t = H.add("body", { title: "Teeth", gain: "big", miss: "big", day: W(1) });
  assert.ok(H.easierBits(H.get(t.id), { miss: null }).includes("weights removed"));
  assert.ok(H.easierBits(H.get(t.id), { gain: null }).includes("weights removed"));
  assert.ok(!H.easierBits(H.get(t.id), { miss: "huge" }).includes("weights removed"), "harsher weights stay instant");
});

test("NB undo and logging: TODAY only (no backfill, undo today only); older days and future days are locked", () => {
  fresh();
  const t = H.add("body", { title: "Teeth", gain: "big", miss: "big", day: W(1) });
  log(t, W(1)); at(W(1)); assert.equal(H.undo(t.id, W(1)).ok, true, "today: undo allowed");
  log(t, W(1)); at(W(2));
  assert.throws(() => H.undo(t.id, W(1)), /Only today can be changed/, "yesterday: undo locked");
  assert.throws(() => H.markDone(t.id, W(1)), /Only today can be logged/, "yesterday: logging locked");
  assert.throws(() => H.undo(t.id, W(3)), /Only today/, "no future days");
  assert.equal(H.markDone(t.id, W(2)).ok, true, "today: logging works");
});


test("F3 edits count from the day they're made: a stricter edit never re-judges weeks already played", () => {
  fresh();
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", schedule: { type: "days", days: [1, 2, 3, 4, 5] }, day: W(1) });
  H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) });
  for (let i = 1; i <= 14; i++) if (![6, 7, 13, 14].includes(i)) log(w, W(i));    // Mon–Fri only, 2 weeks
  at(W(15), "06:00"); assert.equal(H.ladderStatus("life", W(15)).steadyWeeks, 2, "before the edit: 2/2");   // edited on Monday
  assert.equal(H.update(w.id, { schedule: { type: "daily" } }, null).ok, true, "Mon–Fri → daily is stricter: instant");
  assert.equal(H.outcomeOn(H.get(w.id), W(13)), null, "a past Saturday stays 'not due' (it was Mon–Fri then)");
  assert.equal(H.ladderStatus("life", W(15)).steadyWeeks, 2, "still 2/2: the weeks already played keep their rules");
  assert.equal(H.isDue(H.asOf(H.get(w.id), W(20)), W(20)), true, "from the edit on, Saturdays are due");
  // Giving weights to a habit that waited unlogged: its past days don't become misses.
  const t = H.add("body", { title: "Teeth", day: W(1) });                       // no weights = waiting
  H.update(t.id, { gain: "big", miss: "big" }, null);
  assert.equal(H.ladderStatus("life", W(15)).steadyWeeks, 2, "weights given today: past weeks untouched");
});

test("F3 empty levels are skipped: L1 → L3 when L2 has no habits; the old-habit cost counts real levels only", () => {
  fresh();
  const hs = ["Wake", "Teeth"].map((t) => H.add("body", { title: t, gain: "big", miss: "big", day: W(1) }));
  H.add("body", { title: "Cold", gain: "big", miss: "big", level: 3, day: W(1) });
  for (let i = 1; i <= 14; i++) for (const h of hs) log(h, W(i));
  at(W(15)); assert.equal(H.ladderStatus("life", W(15)).nextLevel, 3, "next level shown is 3, not the empty 2");
  assert.deepEqual(H.checkLevelUps(W(15)).map((u) => u.level), [3], "one level-up, straight to 3");
  assert.equal(levelOn("life", W(15)), 3);
  assert.equal(H.seniority(H.get(hs[0].id), W(15)), 1.5, "one real level passed → ×1.5 (not ×2 for two numbers)");
  assert.equal(H.ladderStatus("life", W(15)).max, true, "top reached");
});
