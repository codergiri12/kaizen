import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, setSetting } from "../src/db.js";
import { setClock } from "../src/time.js";
import * as H from "../src/habits.js";
import { parseHabitText } from "../src/day.js";

const at = (day) => setClock(() => new Date(day + "T21:00:00").getTime());
function fresh() { _resetDb(); at("2027-01-10"); }

test("waiting for weights: visible but scores nothing", () => {
  fresh();
  H.add("body", { title: "Gym", kind: "forcing", day: "2027-01-01" });
  assert.equal(H.list("body")[0].waiting, true);
  assert.deepEqual(H.quests("body", "2027-01-10"), []);
});

test("forcing: every missed due day is a miss; done is a gain", () => {
  fresh();
  const g = H.add("body", { title: "Gym", kind: "forcing", gain: "big", miss: "medium", day: "2027-01-01" });
  assert.deepEqual(H.quests("body", "2027-01-10").map((q) => q.done), [false]);
  H.markDone(g.id, "2027-01-10");
  assert.deepEqual(H.quests("body", "2027-01-10")[0].levels, { gain: "big", miss: "medium" });
  assert.equal(H.quests("body", "2027-01-10")[0].done, true);
});

test("soft force (X=3): free skips, then the 3rd missed day in a row is a miss, and every day after until done (rolling)", () => {
  fresh();
  const c = H.add("body", { title: "Cold bath", kind: "soft", softX: 3, gain: "small", miss: "medium", day: "2027-01-01" });
  at("2027-01-07"); H.markDone(c.id, "2027-01-07");   // logged ON the day (no backfill since 5 Dec)
  at("2027-01-10");
  assert.deepEqual(H.quests("body", "2027-01-08"), [], "1st miss: free");
  assert.deepEqual(H.quests("body", "2027-01-09"), [], "2nd miss: free");
  assert.equal(H.quests("body", "2027-01-10")[0].done, false, "3rd miss in a row: bad day");
  assert.match(H.quests("body", "2027-01-10")[0].label, /3 days in a row/);
  assert.equal(H.status(c, "2027-01-09").freeLeft, 1);
  H.markDone(c.id, "2027-01-10");
  assert.equal(H.quests("body", "2027-01-10")[0].done, true, "doing it resets the window");
});

test("weekly habit only due on its day; bonus never costs", () => {
  fresh();
  H.add("home", { title: "Wash bedsheets", kind: "forcing", schedule: { type: "days", days: [0] }, gain: "tiny", miss: "big", day: "2027-01-01" });
  const s = H.add("body", { title: "Morning sun", kind: "bonus", gain: "small", day: "2027-01-01" });
  assert.deepEqual(H.quests("home", "2027-01-09"), [], "Saturday: not due");
  assert.equal(H.quests("home", "2027-01-10")[0].done, false, "Sunday: due and missed");
  assert.deepEqual(H.quests("body", "2027-01-10"), [], "bonus skipped: nothing");
  H.markDone(s.id, "2027-01-10");
  assert.equal(H.quests("body", "2027-01-10")[0].amount, 4);
});

test("logging: today only (no backfill); find by what you type", () => {
  fresh();
  H.add("mind", { title: "Stretching", kind: "soft", day: "2027-01-01" });
  H.add("mind", { title: "Meditation", kind: "forcing", day: "2027-01-01" });
  assert.equal(H.find("did stretching").title, "Stretching");
  assert.equal(H.find("meditated 20 min").title, "Meditation");
  assert.equal(H.find("meditatoin").title, "Meditation", "typo still matches by prefix");
  assert.throws(() => H.markDone(H.find("meditation").id, "2027-01-09"), /Only today can be logged/, "yesterday is final");
  assert.throws(() => H.markDone(H.find("meditation").id, "2027-01-11"), /Only today/, "no future days");
  assert.equal(H.markDone(H.find("meditation").id, "2027-01-10").ok, true, "today works");
});

test("weights: first time instant; harsher instant; easier is a guarded loosen", async () => {
  fresh();
  const guardrails = await import("../src/guardrails.js");
  const g = H.add("body", { title: "Gym", kind: "forcing", day: "2027-01-01" });
  assert.equal(H.setWeights(g.id, "big", "medium", guardrails).ok, true);
  assert.equal(H.setWeights(g.id, "big", "big", guardrails).ok, true, "bigger miss = harsher = instant");
  assert.throws(() => H.setWeights(g.id, "huge", "big", guardrails), /reason/);
  assert.equal(H.setWeights(g.id, "big", "small", guardrails, "injury").pending, true);
  assert.equal(H.get(g.id).miss, "big", "unchanged until the wait is over");
});

test("check-in lock: Early wake (06:30 + 30 min) only checkable today by 07:00, no backfill", () => {
  fresh();
  const w = H.add("body", { title: "Early wake", kind: "forcing", time: "06:30", lockMinutes: 30, day: "2027-01-01" });
  assert.equal(H.get(w.id).deadline, "07:00");
  setClock(() => new Date("2027-01-10T06:52:00").getTime());
  assert.equal(H.markDone(w.id, "2027-01-10").ok, true, "06:52: in time");
  H.undo(w.id, "2027-01-10");
  setClock(() => new Date("2027-01-10T07:01:00").getTime());
  assert.throws(() => H.markDone(w.id, "2027-01-10"), /Too late.*07:00/);
  assert.equal(H.status(H.get(w.id), "2027-01-10").closed, true);
  assert.throws(() => H.markDone(w.id, "2027-01-09"), /Only today|day itself/, "no backfill for locked habits");
});

test("check-in lock counts from the Min time (Wake Full 6:30, Min 'up by 7:00', lock 30 → 07:30)", () => {
  fresh();
  const w = H.add("body", { title: "Wake", kind: "forcing", time: "06:30", lockMinutes: 30, day: "2027-01-01", spec: { full: "up by 6:30", min: ["up by 7:00"] } });
  assert.equal(H.get(w.id).minTime, "07:00"); assert.equal(H.get(w.id).deadline, "07:30");
  setClock(() => new Date("2027-01-10T07:20:00").getTime());
  assert.equal(H.markDone(w.id, "2027-01-10", null, { outcome: "min" }).ok, true, "07:20: woke at 7, still time to check in");
  H.undo(w.id, "2027-01-10");
  setClock(() => new Date("2027-01-10T07:31:00").getTime());
  assert.throws(() => H.markDone(w.id, "2027-01-10"), /Too late.*07:30/);
});

test("Full window: Wake Full 6:30 / Min 7:00 / lock 30 → Full until 07:00, Min until 07:30, then locked", async () => {
  fresh();
  const w = H.add("body", { title: "Wake", kind: "forcing", time: "06:30", lockMinutes: 30, day: "2027-01-01", spec: { full: "up by 6:30", min: ["up by 7:00"] } });
  assert.equal(H.get(w.id).fullBy, "07:00");
  setClock(() => new Date("2027-01-10T06:58:00").getTime());
  assert.equal(H.markDone(w.id, "2027-01-10", null, { outcome: "full" }).outcome, "full", "06:58 → Full");
  H.undo(w.id, "2027-01-10");
  setClock(() => new Date("2027-01-10T07:10:00").getTime());
  assert.equal(H.status(H.get(w.id), "2027-01-10").fullClosed, true);
  const r = H.markDone(w.id, "2027-01-10", null, { outcome: "full" });
  assert.equal(r.outcome, "min", "07:10 → Min automatically"); assert.deepEqual(r.capped, { from: "full", by: "07:00" });
  assert.equal(H.status(H.get(w.id), "2027-01-10").option, "up by 7:00", "the timed Min option is recorded");
  H.undo(w.id, "2027-01-10");
  assert.equal(H.markDone(w.id, "2027-01-10", null, { outcome: "min" }).outcome, "min", "Min picked directly: no cap note");
  H.undo(w.id, "2027-01-10");
  setClock(() => new Date("2027-01-10T07:31:00").getTime());
  assert.throws(() => H.markDone(w.id, "2027-01-10", null, { outcome: "min" }), /Too late.*07:30/);
  const plain = H.add("body", { title: "Early walk", kind: "forcing", time: "06:30", lockMinutes: 30, day: "2027-01-01" });
  assert.equal(H.get(plain.id).fullBy, null, "no timed Min → no separate Full window (Full until the lock)");
});

test("clock times are read only when clearly a time; a later Min time on a locked weighted habit is a loosen", async () => {
  const { clockIn, minTimeOf } = H;
  assert.equal(clockIn("up by 7:00"), "07:00"); assert.equal(clockIn("by 6.30"), "06:30"); assert.equal(clockIn("7am"), "07:00"); assert.equal(clockIn("6:45 pm"), "18:45");
  for (const t of ["2 pages", "1.5 L", "10 min", "one dish", "2 mornings a week"]) assert.equal(clockIn(t), null, t);
  assert.equal(minTimeOf({ time: "06:30", spec: { min: ["2 pages"] } }), null, "no clock time → lock counts from the time");
  assert.equal(minTimeOf({ time: "06:30", spec: { min: ["up by 6:00"] } }), null, "a Min time before the time is ignored");
  assert.equal(minTimeOf({ time: "06:30", spec: { minTime: "07:15", min: ["up by 7:00"] } }), "07:15", "spec.minTime wins");
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const w = H.add("body", { title: "Wake", kind: "forcing", time: "06:30", lockMinutes: 30, gain: "big", miss: "big", day: "2027-01-01", spec: { full: "up by 6:30", min: ["up by 7:00"] } });
  assert.ok(H.easierBits(H.get(w.id), { spec: { full: "up by 6:30", min: ["up by 8:00"] } }).includes("later Min time on a locked habit"));
  assert.ok(!H.easierBits(H.get(w.id), { spec: { full: "up by 6:30", min: ["up by 6:45"] } }).includes("later Min time on a locked habit"), "earlier Min time is not a later one (new wording is still guarded by 'new Min option')");
});

test("edit/delete: unweighted = instant; weighted easier = guarded loosen; harsher or neutral = instant; history kept", async () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const guardrails = await import("../src/guardrails.js");
  const a = H.add("body", { title: "Cold bath", kind: "soft", softX: 3, day: "2027-01-01" });
  assert.equal(H.update(a.id, { title: "Ice bath", kind: "bonus", softX: 9 }, guardrails).ok, true, "no weights yet: anything goes");
  assert.equal(H.get(a.id).title, "Ice bath");
  const g = H.add("body", { title: "Gym", kind: "forcing", gain: "big", miss: "medium", time: "07:00", lockMinutes: 30, day: "2027-01-01" });
  assert.equal(H.update(g.id, { title: "Gym session", area: "Training", days: [0, 1, 2, 3, 4, 5, 6] }, guardrails).ok, true, "rename / area: neutral");
  assert.equal(H.update(g.id, { lockMinutes: 15, miss: "big" }, guardrails).ok, true, "tighter lock + bigger miss: harsher");
  assert.throws(() => H.update(g.id, { kind: "soft" }, guardrails), /easier.*needs a reason/);
  const r = H.update(g.id, { days: [1, 3, 5], time: "09:00" }, guardrails, "work shifts");
  assert.equal(r.pending, true); assert.deepEqual(r.why, ["fewer due days", "later time on a locked habit"]);
  assert.equal(H.get(g.id).schedule.type, "daily", "unchanged until the wait is over");
  assert.throws(() => H.remove(g.id, guardrails), (e) => e.code === "waiting", "a waiting edit blocks a delete");
  guardrails.cancel(r.loosen.id);
  assert.throws(() => H.remove(g.id, guardrails), /needs a reason/);
  assert.equal(H.remove(g.id, guardrails, "injury").pending, true);
  H.markDone(a.id, "2027-01-10");
  assert.equal(H.remove(a.id, guardrails).ok, true, "unweighted: deleted at once");
  assert.ok(!H.list("body").some((h) => h.id === a.id));
});

test("@edit parsing: only the fields a clause mentions", async () => {
  const { parseEditText } = await import("../src/day.js");
  assert.deepEqual(parseEditText("move gym to 7:30am"), { time: "07:30" });
  assert.deepEqual(parseEditText("make meditation soft 3 days"), { kind: "soft", softX: 3 });
  assert.deepEqual(parseEditText("cold bath only on weekdays"), { days: [1, 2, 3, 4, 5] });
  assert.deepEqual(parseEditText("no lock on early wake"), { lockMinutes: null });
  assert.deepEqual(parseEditText("sunlight to mind area Rituals"), { module: "mind", area: "Rituals" });
  assert.deepEqual(parseEditText("10 km run forcing on mon wed fri"), { kind: "forcing", days: [1, 3, 5] });
});

test("@add-habit reads weights and level when you say them ('medium weight' was lost)", () => {
  const p = (t) => { const x = parseHabitText(t); return [x.gain, x.miss, x.level]; };
  assert.deepEqual(p("wash dishes after dinner, medium weight"), ["medium", "medium", null]);
  assert.deepEqual(p("wash dishes gain big miss medium level 2"), ["big", "medium", 2]);
  assert.deepEqual(p("plank 2 min, big gain, small miss, L3"), ["big", "small", 3]);
  assert.deepEqual(p("cold bath at 8am 2 days a week"), [null, null, null], "nothing said → nothing guessed");
});

test("a habit's picked icon (spec.icon) is kept, junk is dropped, and changing it is never a loosen (Teeth showed a dumbbell)", async () => {
  assert.equal(H.cleanSpec({ full: "x", icon: "tooth" }).icon, "tooth");
  for (const bad of ["<svg>", "Tooth", "a b", "x".repeat(30), 7, ""]) assert.equal(H.cleanSpec({ full: "x", icon: bad }).icon, undefined, String(bad));
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const t = H.add("body", { title: "Teeth", kind: "forcing", gain: "small", miss: "big", day: "2027-01-01", spec: { full: "brush 2×", min: ["brush 1×"] } });
  const r = H.update(t.id, { spec: { full: "brush 2×", min: ["brush 1×"], icon: "tooth" } }, null);
  assert.ok(r.ok && !r.pending, "icon-only edit applies instantly, no reason asked");
  assert.equal(H.get(t.id).spec.icon, "tooth");
  assert.equal(H.update(t.id, { spec: { full: "brush 2×", min: ["brush 1×"] } }, null).ok, true, "back to Auto: instant too");
  assert.equal(H.get(t.id).spec.icon, undefined);
});
test("HL14–16 a habit's picked colour (spec.color) is kept, junk is dropped, and changing it is never a loosen (colour per habit)", async () => {
  assert.equal(H.cleanSpec({ full: "x", color: "#FF8FB1" }).color, "#ff8fb1");
  for (const bad of ["red", "#fff", "#12345g", "javascript:", "#ff8fb1;x", 7, ""]) assert.equal(H.cleanSpec({ full: "x", color: bad }).color, undefined, String(bad));
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const t = H.add("body", { title: "Teeth", kind: "forcing", gain: "small", miss: "big", day: "2027-01-01", spec: { full: "brush 2×", min: ["brush 1×"] } });
  const r = H.update(t.id, { spec: { full: "brush 2×", min: ["brush 1×"], color: "#ff8fb1" } }, null);
  assert.ok(r.ok && !r.pending, "colour-only edit applies instantly, no reason asked");
  assert.equal(H.get(t.id).spec.color, "#ff8fb1");
  assert.equal(H.update(t.id, { spec: { full: "brush 2×", min: ["brush 1×"] } }, null).ok, true, "back to Auto: instant too");
  assert.equal(H.get(t.id).spec.color, undefined);
});

// "I want to see the icon it is selecting". The draft's icon: name rules first, the model's pick (from the icon list) only when no rule knows the name.
test("AI draft icon: the model's pick fills a gap, never beats a name rule, junk is ignored", async () => {
  const { draftHabit } = await import("../src/day.js");
  const fake = (g) => ({ json: async () => g });
  const r1 = await draftHabit(fake({ title: "Guitar Practice", discipline: "mind", full: "20 min", min: ["2 min"], icon: "book" }), "practice guitar 20 min");
  assert.equal(r1.draft.spec.icon, "book", "no rule for guitar → the model's pick");
  const r2 = await draftHabit(fake({ title: "Brush Teeth", discipline: "body", full: "2 min", min: ["1 min"], icon: "sun" }), "brush teeth");
  assert.equal(r2.draft.spec.icon, undefined, "a name rule (tooth) wins: icon stays AUTO");
  const r3 = await draftHabit(fake({ title: "Guitar Practice", discipline: "mind", full: "20 min", min: ["2 min"], icon: "guitar" }), "practice guitar");
  assert.equal(r3.draft.spec.icon, undefined, "not in the icon list → ignored");
  assert.equal(r3.aiIconSaid, "guitar");
});

test("a habit in a level not reached yet edits freely, like deleting it; once its level opens, an easier edit waits again", () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const t = H.add("body", { title: "Teeth", kind: "forcing", gain: "small", miss: "big", level: 2, day: "2027-01-01", spec: { full: "brush 2× + floss", min: ["tongue scrape"] } });
  assert.equal(H.notOpenYet(H.get(t.id)), true);
  const r = H.update(t.id, { spec: { full: "brush 2× + floss", min: ["brush 2× + tongue scrape"] } }, null);
  assert.ok(r.ok && !r.pending, "locked level: a new Min saves at once, no reason asked");
  assert.deepEqual(H.get(t.id).spec.min, ["brush 2× + tongue scrape"]);
  const live = H.add("body", { title: "Wake", kind: "forcing", gain: "small", miss: "big", level: 1, day: "2027-01-01", spec: { full: "6:30", min: ["7:00"] } });
  assert.throws(() => H.update(live.id, { spec: { full: "6:30", min: ["7:30"] } }, null), /needs a reason/, "an open level still asks for a reason");
});

test("a new Min judged by the local AI: harder / same → saves at once; easier / unsure / no AI → still a loosen", async () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const t = H.add("body", { title: "Teeth", kind: "forcing", gain: "small", miss: "big", level: 1, day: "2027-01-01", spec: { full: "brush 2× + floss", min: ["tongue scrape"] } });
  const patch = { spec: { full: "brush 2× + floss", min: ["brush 2× + tongue scrape"] } }, fake = (v) => ({ json: async () => ({ verdict: v, why: "test" }) });
  const h = H.get(t.id);
  assert.equal((await H.judgeNewMin(fake("harder"), h, patch)).verdict, "harder");
  assert.equal((await H.judgeNewMin(fake("bogus"), h, patch)).verdict, "unsure", "unknown answers are unsure");
  assert.equal((await H.judgeNewMin({ json: async () => { throw new Error("down"); } }, h, patch)).verdict, "unsure", "no AI → unsure");
  assert.equal(await H.judgeNewMin(fake("harder"), h, { spec: { full: "x", min: ["tongue scrape"] } }), null, "no new wording → nothing to judge");
  for (const v of ["easier", "unsure"]) assert.throws(() => H.update(t.id, patch, null, "", { minJudge: { verdict: v, why: "t" } }), /needs a reason/, v);
  const r = H.update(t.id, patch, null, "", { minJudge: { verdict: "harder", why: "t" } });
  assert.ok(r.ok && !r.pending, "harder → instant");
  assert.deepEqual(H.get(t.id).spec.min, ["brush 2× + tongue scrape"]);
  const bare = H.add("body", { title: "Pushups", kind: "forcing", gain: "small", miss: "big", level: 1, day: "2027-01-01", spec: { full: "10", noMin: true } });
  assert.equal(await H.judgeNewMin(fake("harder"), H.get(bare.id), { spec: { full: "10", min: ["9"] } }), null, "a habit with no Min before: adding one is always a loosen");
});

test("while an easier edit is waiting, the habit can't be edited or deleted until it is cancelled", async () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const G = await import("../src/guardrails.js");
  const t = H.add("body", { title: "Teeth", kind: "forcing", gain: "small", miss: "big", level: 1, day: "2027-01-01", spec: { full: "brush 2×", min: ["brush once"] } });
  const r = H.update(t.id, { spec: { full: "brush 2×", min: ["rinse"] } }, G, "tired");
  assert.ok(r.pending, "easier → waits");
  assert.throws(() => H.update(t.id, { spec: { full: "brush 3×", min: ["brush once"] } }, G, ""), (e) => e.code === "waiting" && /already waiting/.test(e.message), "even a harder edit is refused while one waits");
  assert.throws(() => H.remove(t.id, G, "x"), (e) => e.code === "waiting");
  G.cancel(r.loosen.id);
  assert.ok(H.update(t.id, { spec: { full: "brush 3×", min: ["brush once"] } }, G, "").ok, "after Cancel: edits work again");
});

test("parking a live habit in a locked level doesn't make it free to loosen; weights are locked while a change waits; the judge sees the saved Min; a cancel after it applied says so", async () => {
  fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
  const G = await import("../src/guardrails.js");
  const t = H.add("body", { title: "Pushups", kind: "forcing", gain: "small", miss: "big", level: 1, day: "2027-01-01", spec: { full: "20", min: ["5"] } });
  setClock(() => new Date("2027-01-09T21:00:00").getTime()); H.markDone(t.id, "2027-01-09"); setClock(() => new Date("2027-01-10T21:00:00").getTime());
  H.applyPatch(t.id, { level: 9 });                      // as if a "move up" loosen had applied
  assert.equal(H.notOpenYet(H.get(t.id)), true);
  assert.throws(() => H.update(t.id, { kind: "bonus", level: 1 }, G, ""), /needs a reason/, "a parked habit with history stays guarded");
  const n = H.add("body", { title: "Floss", kind: "forcing", gain: "small", miss: "big", level: 9, day: "2027-01-01", spec: { full: "floss all", min: ["1 tooth"] } });
  assert.ok(H.update(n.id, { kind: "bonus" }, G, "").ok, "never opened, never logged: free");
  // weights blocked while a change waits (else the waiting full-form edit would undo a tightening)
  const w = H.add("body", { title: "Wake", kind: "forcing", gain: "small", miss: "medium", level: 1, day: "2027-01-01", spec: { full: "6:30", min: ["7:00"] } });
  const r = H.update(w.id, { kind: "soft" }, G, "sick week"); assert.ok(r.pending);
  assert.throws(() => H.setWeights(w.id, "small", "huge", G), (e) => e.code === "waiting");
  // the judge reads the Min as it will be saved
  const seen = []; const ai = { json: async (_t, p) => { seen.push(p); return { verdict: "harder" }; } };
  const tt = H.add("body", { title: "Teeth", kind: "forcing", gain: "small", miss: "big", level: 1, day: "2027-01-01", spec: { full: "brush", min: ["brush once"] } });
  await H.judgeNewMin(ai, H.get(tt.id), { spec: { full: "brush", min: "1 pushup" + " ".repeat(60) + "then 40 more" } });
  assert.ok(!/then 40 more/.test(seen[0]), "judged text = saved (trimmed) text");
  assert.equal(await H.judgeNewMin(ai, H.get(tt.id), { spec: { full: "brush", min: "rinse or floss" } }).then((x) => x.verdict), "harder", "a Min sent as a string doesn't crash");
  // cancelling after it applied
  const { getDb } = await import("../src/db.js"); getDb().prepare("UPDATE loosens SET status = 'done' WHERE id = ?").run(r.loosen.id);
  assert.throws(() => G.cancel(r.loosen.id), /already applied/);
});

test("DE19 moving a locked habit's time past midnight is a LATER time (needs a reason), in day order", async () => {
  const T = await import("../src/time.js"), was = T.dayStartsAt(); T._setDayStart("03:30");
  try {
    fresh(); setSetting("core", "ladder_rules", { graceHours: 0 });
    const h = H.add("body", { title: "Night walk", kind: "forcing", gain: "small", miss: "big", time: "23:00", lockMinutes: 30, day: "2027-01-01", spec: { full: "20 min", min: ["5 min"] } });
    assert.throws(() => H.update(h.id, { time: "01:00" }, null), /later time on a locked habit/, "23:00 → 01:00 is later (it used to pass as 'earlier')");
    assert.ok(H.update(h.id, { time: "22:30" }, null).ok, "earlier is still instant");
    assert.equal(H.get(h.id).deadline, "23:00", "deadline = time + lock");
  } finally { T._setDayStart(was); }
});

test("NB16 a non-date 'day' (number, null) is refused before any window check", () => {
  fresh();
  const t = H.add("body", { title: "Pushups", kind: "forcing", gain: "small", miss: "big", day: "2027-01-01", spec: { full: "20", min: ["5"] } });
  assert.throws(() => H.markDone(t.id, 20270108), /isn't a day/);
  assert.throws(() => H.markDone(t.id, "2027-1-8"), /isn't a day/);
  assert.throws(() => H.undo(t.id, null), /isn't a day/);
  assert.ok(H.markDone(t.id, "2027-01-10").ok, "a real day still works");
});
