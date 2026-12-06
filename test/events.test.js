// Pub/sub event bus (checklist PS1–PS14). Written BEFORE the implementation (TDD, corner cases first).
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, getDb, tx, inTx } from "../src/db.js";
import { setClock } from "../src/time.js";
import * as E from "../src/events.js";

const T0 = new Date("2027-03-01T10:00:00").getTime();
let clock = T0;
function fresh() {
  _resetDb(); E._resetBus(); clock = T0; setClock(() => clock);
  getDb().exec("CREATE TABLE IF NOT EXISTS t_notes (id INTEGER PRIMARY KEY, note TEXT)");
  E._catalog({ "t.a": { publisher: "pa" }, "t.b": { publisher: "pb" }, "t.c": { publisher: "pa" }, "t.day": { publisher: "clock" } });
}
const notes = () => getDb().prepare("SELECT note FROM t_notes ORDER BY id").all().map((r) => r.note);
const cursor = (name) => E.cursors().find((c) => c.subscriber === name);

test("PS1 an event is saved in the same transaction as its data: a throw keeps neither", () => {
  fresh();
  assert.throws(() => tx(() => { getDb().prepare("INSERT INTO t_notes (note) VALUES ('x')").run(); E.emit("pa", "t.a", { n: 1 }); throw new Error("boom"); }), /boom/);
  assert.deepEqual(notes(), []);
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM events WHERE type = 't.a'").get().n, 0);
  tx(() => { getDb().prepare("INSERT INTO t_notes (note) VALUES ('y')").run(); E.emit("pa", "t.a", { n: 2 }); });
  assert.deepEqual(notes(), ["y"]);
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM events WHERE type = 't.a'").get().n, 1);
});

test("PS2/PS3 the catalog refuses unknown types and the wrong publisher", () => {
  fresh();
  assert.throws(() => E.emit("pa", "no.such", {}), /not in the event catalog/);
  assert.throws(() => E.emit("pb", "t.a", {}), /published only by pa/);
});

test("PS4/PS5 delivery by type, in order; the cursor is 'seen up to', past other types too", async () => {
  fresh();
  const got = { s1: [], s2: [] };
  E.subscribe("s1", ["t.a"], { apply: (ev) => got.s1.push(ev.payload.n) });
  E.subscribe("s2", ["t.a", "t.b"], { apply: (ev) => got.s2.push(ev.payload.n) });
  E.emit("pa", "t.a", { n: 1 }); E.emit("pb", "t.b", { n: 2 }); E.emit("pa", "t.c", { n: 3 }); E.emit("pa", "t.a", { n: 4 });
  await E.dispatch();
  assert.deepEqual(got.s1, [1, 4]); assert.deepEqual(got.s2, [1, 2, 4]);
  const last = getDb().prepare("SELECT MAX(id) m FROM events").get().m;
  assert.equal(cursor("s1").last_id, last, "s1 moved past t.b / t.c it doesn't care about");
});

test("PS6/PS7 a failing handler: its writes roll back, cursor stays, error + backoff saved, others continue; then it recovers once", async () => {
  fresh();
  let broken = true, okCount = 0;
  E.subscribe("bad", ["t.a"], { apply: (ev) => { getDb().prepare("INSERT INTO t_notes (note) VALUES (?)").run(`bad${ev.payload.n}`); if (broken) throw new Error("kaput"); } });
  E.subscribe("good", ["t.a"], { apply: () => okCount++ });
  const e1 = E.emit("pa", "t.a", { n: 1 });
  await E.dispatch();
  assert.deepEqual(notes(), [], "bad's half-done write was rolled back");
  assert.equal(cursor("bad").last_id, e1.id - 1); assert.match(cursor("bad").last_error, /kaput/); assert.equal(cursor("bad").retries, 1);
  assert.ok(cursor("bad").next_try_at > clock, "backoff scheduled");
  assert.equal(okCount, 1, "good was not blocked");
  await E.dispatch(); assert.equal(cursor("bad").retries, 1, "not retried before its backoff time");
  broken = false; clock = cursor("bad").next_try_at + 1;
  await E.dispatch();
  assert.deepEqual(notes(), ["bad1"], "applied exactly once"); assert.equal(cursor("bad").last_error, null); assert.equal(cursor("bad").retries, 0);
});

test("PS8 a poison event pauses that subscriber in order: it never jumps over it", async () => {
  fresh();
  const seen = [];
  E.subscribe("p", ["t.a"], { apply: (ev) => { if (ev.payload.n === 2) throw new Error("poison"); seen.push(ev.payload.n); } });
  E.emit("pa", "t.a", { n: 1 }); E.emit("pa", "t.a", { n: 2 }); E.emit("pa", "t.a", { n: 3 });
  for (let i = 0; i < 8; i++) { clock += 10 * 3600e3; await E.dispatch(); }
  assert.deepEqual(seen, [1], "3 is never handled before 2");
  assert.ok(cursor("p").retries >= 5); assert.match(cursor("p").last_error, /poison/);
  assert.ok(E.health().stuck.some((s) => s.subscriber === "p"), "reported as stuck");
});

test("PS9 exactly once around a crash: before commit → redone; after commit → not redone", async () => {
  fresh();
  let crash = "before";
  E.subscribe("c", ["t.a"], { apply: (ev) => { getDb().prepare("INSERT INTO t_notes (note) VALUES (?)").run(`c${ev.payload.n}`); if (crash === "before") throw new Error("power off"); } });
  E.emit("pa", "t.a", { n: 1 });
  await E.dispatch(); assert.deepEqual(notes(), []);
  crash = "none"; clock += 3600e3; await E.dispatch(); assert.deepEqual(notes(), ["c1"]);
  clock += 3600e3; await E.dispatch(); assert.deepEqual(notes(), ["c1"], "a later dispatch does not redo a committed event");
});

test("PS10 two dispatches at once never handle an event twice", async () => {
  fresh();
  let n = 0;
  E.subscribe("slow", ["t.a"], { prepare: async () => { await new Promise((r) => setTimeout(r, 20)); }, apply: () => n++ });
  E.emit("pa", "t.a", { n: 1 });
  await Promise.all([E.dispatch(), E.dispatch(), E.dispatch()]);
  assert.equal(n, 1);
});

test("PS11 a new subscriber starts at the newest event, or replays from the start when asked", async () => {
  fresh();
  E.emit("pa", "t.a", { n: 1 }); E.emit("pa", "t.a", { n: 2 });
  const late = [], replay = [];
  E.subscribe("late", ["t.a"], { apply: (ev) => late.push(ev.payload.n) });
  E.subscribe("replay", ["t.a"], { from: 0, apply: (ev) => replay.push(ev.payload.n) });
  E.emit("pa", "t.a", { n: 3 });
  await E.dispatch();
  assert.deepEqual(late, [3]); assert.deepEqual(replay, [1, 2, 3]);
});

test("PS12 dependencies: a subscriber never handles event N before the ones it depends on have seen N", async () => {
  fresh();
  const order = [];
  let backupsBroken = true;
  E.subscribe("backups", ["t.day"], { apply: (ev) => { if (backupsBroken) throw new Error("disk full"); order.push(`backup ${ev.payload.day}`); } });
  E.subscribe("scoring", ["t.day"], { after: ["backups"], apply: (ev) => order.push(`score ${ev.payload.day}`) });
  E.emit("clock", "t.day", { day: "D1" }, "auto", { key: "D1" });
  await E.dispatch();
  assert.deepEqual(order, [], "scoring waits for backups");
  assert.equal(cursor("scoring").last_error, null, "waiting is not an error");
  backupsBroken = false; clock = cursor("backups").next_try_at + 1;
  await E.dispatch();
  assert.deepEqual(order, ["backup D1", "score D1"]);
});

test("PS13 dedupe keys: the same keyed event is stored once", () => {
  fresh();
  const a = E.emit("clock", "t.day", { day: "D1" }, "auto", { key: "D1" });
  const b = E.emit("clock", "t.day", { day: "D1" }, "auto", { key: "D1" });
  assert.equal(a.id, b.id); assert.equal(b.duplicate, true);
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM events WHERE type = 't.day'").get().n, 1);
});

test("PS14 async prepare runs outside the transaction; apply + cursor commit together", async () => {
  fresh();
  let inTxSeen = null;
  E.subscribe("a", ["t.a"], {
    prepare: async (ev) => { await new Promise((r) => setTimeout(r, 5)); inTxSeen = inTx(); return ev.payload.n * 10; },
    apply: (ev, data) => { getDb().prepare("INSERT INTO t_notes (note) VALUES (?)").run(String(data)); assert.equal(inTx(), true); },
  });
  E.emit("pa", "t.a", { n: 4 });
  await E.dispatch();
  assert.equal(inTxSeen, false, "prepare is not inside a transaction"); assert.deepEqual(notes(), ["40"]);
});
