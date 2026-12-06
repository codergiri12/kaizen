import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { _resetDb, setSetting } from "../src/db.js";
import { setClock, dayStartMinutes } from "../src/time.js";
import { setBackend, setClaudeBackend } from "../src/ai.js";
import { makeContext, validateManifest } from "../src/modules.js";
import manifest from "../modules/learning/manifest.js";
import { createEngine, MIGRATIONS } from "../modules/learning/engine.js";
import { activeIntervals, minutesByDay } from "../modules/learning/transcript.js";
import { handleChat, grounded } from "../modules/learning/chat.js";
import * as B from "../src/balance/index.js";

const MIN = 60000;
let T;
function fresh(day = new Date(2027, 0, 13, 21, 0)) { // Wed 13 Jan 2027, 21:00
  _resetDb(); T = day.getTime(); setClock(() => T);
  // tests set the Learning numbers they rely on (the shipped ones can differ: a public copy starts gentler)
  for (const [k, v] of Object.entries({ "learning.target": { weekday: 60, weekend: 180 }, "learning.levels": { weekday: { min: 20, over: 120 }, weekend: { min: 60, over: 300 } }, "learning.unverifiedCap": 60 })) B.set(k, v, { force: true, reason: "test" });
  const ctx = makeContext(manifest, { log: () => {} }); ctx.migrate(MIGRATIONS);
  return { E: createEngine(ctx), ctx };
}
function transcript(times) { // times: [Date] alternating you/claude
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kz-tr-")), "s1.jsonl");
  fs.writeFileSync(f, times.map((t, i) => JSON.stringify({ type: i % 2 ? "assistant" : "user", timestamp: t.toISOString(), sessionId: "s1", message: { content: i % 2 ? "Here is the elevator design with classes and state…" : "design an elevator" } })).join("\n"));
  return f;
}
const at = (h, m, d = 13) => new Date(2027, 0, d, h, m);

test("learning manifest passes the contract (5 rarities, day-based)", () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.ok(manifest.progression.achievements.every((a) => !/hour/i.test(a.goal.metric)), "no hour-based achievements");
});

test("targets: weekday 60, weekend 180, raise only", () => {
  const { E } = fresh();
  assert.equal(E.targetFor("2027-01-13"), 60);
  assert.equal(E.targetFor("2027-01-16"), 180);
  assert.throws(() => E.setTarget("2027-01-14", 45), /only go up/);
  E.setTarget("2027-01-14", 240);
  assert.throws(() => E.setTarget("2027-01-14", 200), /only go up/);
  assert.equal(E.targetFor("2027-01-14"), 240);
});

test("active time: 10-min gaps, an hour away counts 0, split at the day end", () => {
  setSetting("core", "balance", { ladder: { backfillDays: 3 } });   // this test is about gaps and the split, not the backfill window
  const msgs = [at(19, 0), at(19, 2), at(19, 8), at(19, 9), at(20, 12), at(20, 13), at(23, 55), at(23, 58), at(0, 4, 14)].map((d, i) => ({ ts: d.getTime(), role: i % 2 ? "assistant" : "user", text: "x" }));
  const days = minutesByDay(activeIntervals(msgs, { now: at(10, 0, 14).getTime() }));
  // Split at the day end: midnight → 15 | 4; a 03:30 day start keeps 00:04 in the evening's day → all 19 on the 13th.
  assert.deepEqual(days, dayStartMinutes() > 4 ? [{ day: "2027-01-13", minutes: 19 }] : [{ day: "2027-01-13", minutes: 15 }, { day: "2027-01-14", minutes: 4 }]);
});

test("/learned: minutes from the transcript, bookmark prevents double counting, verdict decides", () => {
  const { E } = fresh();
  const f = transcript([at(19, 0), at(19, 5), at(19, 12), at(19, 20), at(19, 30), at(19, 40)]);
  const s = E.scan({ sessionId: "s1", transcript: f });
  assert.deepEqual(s.days, [{ day: "2027-01-13", minutes: 40 }]);
  E.submit({ sessionId: "s1", transcript: f, until: s.until, days: [{ day: "2027-01-13", learning: true, summary: "elevator LLD: states, dispatcher" }] });
  assert.equal(E.dayStatus("2027-01-13").minutes, 40);
  assert.equal(E.dayStatus("2027-01-13").hit, false);
  assert.equal(E.submit({ sessionId: "s1", transcript: f, until: s.until, days: [{ day: "2027-01-13", learning: true }] }).counted?.length ?? 0, 0, "second run adds nothing");
  assert.equal(E.dayStatus("2027-01-13").minutes, 40);
});

test("not-learning sessions don't count; reading time + typed share the 60-min cap", () => {
  const { E } = fresh();
  const f = transcript([at(18, 0), at(18, 10)]);
  E.submit({ sessionId: "s1", transcript: f, until: at(18, 10).getTime(), days: [{ day: "2027-01-13", learning: false }], extra: { minutes: 40, reason: "reread the design" } });
  assert.equal(E.dayStatus("2027-01-13").measured, 0);
  assert.equal(E.dayStatus("2027-01-13").unverified, 40);
  const r = E.logTyped({ minutes: 45, topic: "DDIA", learned: "replication lag and leader election" });
  assert.equal(r.added, 20, "only 20 left of the 60 cap");
  assert.throws(() => E.logTyped({ minutes: 10, topic: "x", learned: "" }), /what you actually learned/);
});

test("timer counts only active time and needs a note; overlaps with sessions merge", async () => {
  const { E } = fresh();
  T = at(18, 0).getTime(); E.startTimer();
  T = at(18, 30).getTime(); await E.tickTimer(5);      // active
  T = at(18, 45).getTime(); await E.tickTimer(600);    // idle 10 min → paused
  T = at(19, 0).getTime(); await E.tickTimer(10);      // active again
  E.stopTimer();
  assert.equal(E.dayStatus("2027-01-13").minutes, 0, "nothing counts until a note is added");
  E.noteTimer({ learned: "sliding window problems", topic: "DSA" });
  const m = E.dayStatus("2027-01-13").minutes;
  assert.ok(m >= 30 && m <= 46, `timer minutes ${m}`);
  const f = transcript([at(18, 10), at(18, 20)]); // overlaps the timer
  E.submit({ sessionId: "s1", transcript: f, until: at(18, 20).getTime(), days: [{ day: "2027-01-13", learning: true }] });
  assert.equal(E.dayStatus("2027-01-13").minutes, m, "overlapping session time is not counted twice");
});

test("hitting the target; F26 Min / Full / Over around it (extra learning is Over, no extra RP)", () => {
  const { E } = fresh();
  const f = transcript(Array.from({ length: 30 }, (_, i) => new Date(at(14, 0).getTime() + i * 9 * MIN)));
  E.submit({ sessionId: "s1", transcript: f, until: Infinity, days: [{ day: "2027-01-13", learning: true }] });
  const s = E.dayStatus("2027-01-13");
  assert.equal(s.minutes, 261); assert.equal(s.hit, true); assert.equal(s.extraRp, 0);
  assert.deepEqual(E.levelsFor("2027-01-13"), { min: 20, full: 60, over: 120 });
  assert.deepEqual(E.levelsFor("2027-01-16"), { min: 60, full: 180, over: 300 });
});

test("chat: goals and logs, and the AI can't invent what you learned", async () => {
  const { E, ctx } = fresh();
  setClaudeBackend(async () => { throw new Error("offline in tests"); }); // exercise the local fallback with the same guards
  setBackend(async () => ({ actions: [{ action: "add_goal", title: "Learn Kafka", target: 15, unit: "feb", due: "2027-02-15" }] }));
  await handleChat(ctx, E, "add goal: learn kafka by 15 feb");
  assert.equal(E.goals()[0].target, null, "bogus 'feb' unit removed");
  setBackend(async () => ({ actions: [{ action: "update_goal", goal: "Learn Kafka", status: "todo" }] }));
  await handleChat(ctx, E, "started kafka today");
  assert.equal(E.goals()[0].status, "learning");
  setBackend(async () => ({ actions: [{ action: "log", topic: "Kafka", minutes: 60, learned: "Understood Kafka architecture and producer patterns", goal: "Learn Kafka", is_learning: true }] }));
  const r = await handleChat(ctx, E, "studied 1 hour");
  assert.match(r.reply, /what you actually learned/);
  assert.equal(E.dayStatus("2027-01-13").minutes, 0);
  assert.ok(grounded("strategy pattern for pricing", "1h 20m parking lot LLD, strategy pattern for pricing") >= 0.6);
});

test("timer notes must describe real learning", async () => {
  const { E } = fresh();
  T = at(18, 0).getTime(); E.startTimer(); T = at(18, 20).getTime(); await E.tickTimer(5); E.stopTimer();
  assert.equal(E.noteTimer({ learned: "nothing" }).counted, false);
  assert.equal(E.dayStatus("2027-01-13").minutes, 0);
  T = at(19, 0).getTime(); E.startTimer(); T = at(19, 20).getTime(); await E.tickTimer(5); E.stopTimer();
  assert.equal(E.noteTimer({ learned: "consistent hashing, virtual nodes and rebalancing" }).counted, true);
  assert.ok(E.dayStatus("2027-01-13").minutes >= 39, "the rejected first 20 min were kept and counted with the good note");
});

test("a rejected note keeps the time waiting; a note while running covers only up to now; old 'not learning' time can be noted again", async () => {
  const { E, ctx } = fresh(); const db = ctx.db;
  T = at(10, 0).getTime(); E.startTimer(); T = at(10, 10).getTime(); await E.tickTimer(5);
  const r = E.noteTimer({ learned: "build app" });             // 2 words: rejected
  assert.equal(r.counted, false); assert.equal(r.rejected, true);
  assert.equal(E.dayStatus("2027-01-13").minutes, 0); assert.equal(E.timerStatus().pendingMinutes, 10, "the 10 min still wait for a note");
  T = at(10, 20).getTime(); await E.tickTimer(5);              // still running
  assert.equal(E.timerStatus().sessionMinutes, 20, "the Stop button shows this session's minutes");
  assert.equal(E.noteTimer({ learned: "graph traversal with BFS and DFS" }).counted, true);
  assert.equal(E.dayStatus("2027-01-13").minutes, 20, "noted up to now");
  assert.equal(E.timerStatus().running, false, "writing the note ended the session: the button is Start again");
  T = at(10, 30).getTime(); await E.tickTimer(5);              // not running: nothing more is counted
  assert.equal(E.timerStatus().pendingMinutes, 0);
  T = at(11, 0).getTime(); E.startTimer(); T = at(11, 15).getTime(); await E.tickTimer(5);   // the next session
  assert.equal(E.timerStatus().sessionMinutes, 15, "a new session counts from its own Start");
  E.stopTimer(); assert.equal(E.noteTimer({ learned: "tries for prefix search and autocomplete" }).counted, true);
  assert.equal(E.dayStatus("2027-01-13").minutes, 35);
  T = at(11, 20).getTime(); E.startTimer(); T = at(11, 30).getTime(); await E.tickTimer(5); E.stopTimer();
  // Time marked 'not learning' by the old behaviour comes back as waiting and can be noted again.
  db.prepare("UPDATE learn_intervals SET learning = 0, summary = 'build app' WHERE learning IS NULL").run();
  assert.equal(E.timerStatus().pendingMinutes, 10);
  assert.equal(E.noteTimer({ learned: "union find with path compression" }).counted, true);
  assert.equal(E.dayStatus("2027-01-13").minutes, 45);
});

test("@commands: add-goal via code-checked parse, @log counts time and units, @done", async () => {
  const { E, ctx } = fresh();
  const { command } = await import("../modules/learning/chat.js");
  setBackend(async () => ({ title: "LLD Designs", target: 30, unit: "designs" }));
  await command(ctx, E, "add-goal", "30 LLD designs by end of march");
  const g = E.goals()[0];
  assert.equal(g.target, 30); assert.equal(g.due, "2027-03-31");
  setBackend(async () => ({ topic: "Parking lot", minutes: 80, learned: "", goal: "LLD Designs", units: 1 }));
  const r = await command(ctx, E, "log", "finished parking lot LLD in 1h20m, strategy pattern for pricing");
  assert.match(r, /Logged 60 of 80 min/);      // typed time capped at 60
  assert.match(r, /LLD Designs: \+1 \(1\/30\)/);
  assert.equal(E.goals()[0].status, "learning", "first unit starts the goal");
  assert.match(await command(ctx, E, "done", "lld"), /done/);
});

test("goal colors and drag order persist; done goals stay last", () => {
  const { E } = fresh();
  const a = E.addGoal({ title: "A" }), b = E.addGoal({ title: "B" }), c = E.addGoal({ title: "C" });
  E.reorderGoals([c, a, b]);
  assert.deepEqual(E.goals().map((g) => g.title), ["C", "A", "B"]);
  E.setGoalStatus(c, "done");
  assert.deepEqual(E.goals().map((g) => g.title), ["A", "B", "C"]);
  E.setGoalColor(a, "red"); E.setGoalColor(b, "hotpink");
  assert.equal(E.goals()[0].color, "red"); assert.equal(E.goals()[1].color, null, "unknown colors are refused");
});

test("day log: each stretch with its time, source, note and state; overlaps explained; the total matches", async () => {
  const { E } = fresh();
  T = at(10, 0).getTime(); E.startTimer(); T = at(10, 30).getTime(); await E.tickTimer(5); E.stopTimer();
  E.noteTimer({ learned: "graph traversal with BFS and DFS" });
  T = at(11, 0).getTime(); E.startTimer(); T = at(11, 10).getTime(); await E.tickTimer(5); E.stopTimer();   // no note yet
  const f = transcript([at(10, 20), at(10, 25), at(10, 30), at(10, 35), at(10, 40)]);                       // overlaps 10:20–10:30
  const sc = E.scan({ transcript: f }); E.submit({ sessionId: sc.sessionId, transcript: f, until: sc.until, days: [{ day: "2027-01-13", learning: true, summary: "Raft leader election" }] });
  const L = E.dayLog("2027-01-13");
  assert.deepEqual(L.blocks.map((b) => [b.source, b.minutes, b.learning]), [["timer", 30, 1], ["session", 20, 1], ["timer", 10, null]]);
  assert.equal(L.blocks[0].summary, "graph traversal with BFS and DFS");
  assert.equal(L.loggedMinutes, 50); assert.equal(L.overlapMinutes, 10); assert.equal(L.status.minutes, 40, "30 + 20 − 10 overlap; the un-noted 10 min don't count yet");
});

test("discard: waiting timer time can be thrown away: the timer stops, nothing counts, it's not asked about again, the log shows it", async () => {
  const { E } = fresh();
  T = at(10, 0).getTime(); E.startTimer(); T = at(10, 17).getTime(); await E.tickTimer(5);
  assert.equal(E.discardTimer().discarded, 17);
  assert.equal(E.timerStatus().running, false); assert.equal(E.timerStatus().pendingMinutes, 0, "not asked about again");
  assert.equal(E.dayStatus("2027-01-13").minutes, 0);
  assert.deepEqual(E.dayLog("2027-01-13").blocks.map((b) => [b.minutes, b.learning]), [[17, -1]]);
  assert.throws(() => E.noteTimer({ learned: "graph traversal with BFS and DFS" }), /No timer time/);
});

test("goals move by themselves from the logs: time logged to a 'to learn' goal starts it; a numbered goal finishes at its target", async () => {
  const { E } = fresh();
  E.addGoal({ title: "Raft consensus" }); E.addGoal({ title: "Graph problems", target: 2, unit: "problems" });
  const st = (t) => E.goals().find((g) => g.title === t).status;
  assert.equal(st("Raft consensus"), "todo");
  T = at(10, 0).getTime(); E.startTimer(); T = at(10, 20).getTime(); await E.tickTimer(5); E.stopTimer();
  E.noteTimer({ learned: "raft leader election and log replication", goal: "Raft consensus" });
  assert.equal(st("Raft consensus"), "learning", "started by the logged time");
  E.addUnits({ goal: "Graph problems", units: 1, source: "typed" }); assert.equal(st("Graph problems"), "learning");
  E.addUnits({ goal: "Graph problems", units: 1, source: "typed" }); assert.equal(st("Graph problems"), "done", "finished at its target");
});

test("NB8 no backfill: a free-text log for an earlier day is refused, never counted as today's time", async () => {
  const { ctx, E } = fresh();
  setClaudeBackend(async () => { throw new Error("offline in tests"); });
  setBackend(async () => ({ actions: [{ action: "log", topic: "Sliding window", minutes: 30, learned: "sliding window and two pointers", is_learning: true }] }));
  for (const msg of ["30 min yesterday learned sliding window and two pointers", "30 min 2 days ago learned sliding window and two pointers", "30 min day before yesterday learned sliding window and two pointers"]) {
    const r = await handleChat(ctx, E, msg);
    assert.match(String(r.reply ?? r), /Only today can be logged/, msg);
  }
  assert.equal(E.dayStatus(E.today ? E.today() : (await import("../src/time.js")).localDate()).minutes, 0, "nothing was counted for today");
  const ok = await handleChat(ctx, E, "30 min learned sliding window and two pointers");
  assert.match(String(ok.reply ?? ok), /Logged 30 min/, "today's log still works");
});

test("NB9 no backfill: session minutes from an earlier day don't count once that day is over (today's do)", () => {
  setSetting("core", "balance", { ladder: { backfillDays: 0 } });
  const msgs = [at(19, 0, 13), at(19, 5, 13), at(19, 0, 14), at(19, 6, 14)].map((d, i) => ({ ts: d.getTime(), role: i % 2 ? "assistant" : "user", text: "x" }));
  const days = minutesByDay(activeIntervals(msgs, { now: at(21, 0, 14).getTime() }));
  assert.deepEqual(days, [{ day: "2027-01-14", minutes: 6 }], "yesterday's 5 min are gone; today's 6 count");
});

test("NB14 un-noted timer time from an ENDED day can't be noted the next day (it used to credit the old day)", async () => {
  const { E } = fresh();
  E.startTimer(); T = new Date(2027, 0, 13, 22, 0).getTime(); await E.tickTimer(5); E.stopTimer();
  T = new Date(2027, 0, 14, 10, 0).getTime();   // the next Kaizen day
  try { E.noteTimer({ learned: "consistent hashing virtual nodes rebalancing" }); } catch {}
  assert.equal(E.dayStatus("2027-01-13").minutes, 0, "the ended day stays at 0");
});
