// Pub/sub flows (checklist CL, SC, HB, JP, LN, HL). Written BEFORE the implementation (TDD).
// Real engines, in-memory Kaizen DB: events → subscribers end to end (a module reading another app has its own flow tests in its folder).
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { _resetDb, getDb, setSetting } from "../src/db.js";
import { setClock, localDate } from "../src/time.js";
import { provide, _resetScorers } from "../src/scoring.js";
import * as E from "../src/events.js";
import * as clock from "../src/clock.js";
import * as H from "../src/habits.js";
import { makeContext } from "../src/modules.js";
import lnManifest from "../modules/learning/manifest.js";
import { createEngine as lnEngine, MIGRATIONS as LNM } from "../modules/learning/engine.js";
import * as B from "../src/balance/index.js";

let T;
const at = (iso) => { T = new Date(iso).getTime(); setClock(() => T); };
const evs = (type) => getDb().prepare("SELECT payload FROM events WHERE type = ? ORDER BY id").all(type).map((r) => JSON.parse(r.payload));

function fresh(start = "2027-03-01T08:00:00") {
  _resetDb(); _resetScorers(); E._resetBus(); H._resetMeasures(); at(start);
  // tests set the Learning numbers they rely on (the shipped ones can differ: a public copy starts gentler)
  for (const [k, v] of Object.entries({ "learning.target": { weekday: 60, weekend: 180 }, "learning.levels": { weekday: { min: 20, over: 120 }, weekend: { min: 60, over: 300 } }, "learning.unverifiedCap": 60 })) B.set(k, v, { force: true, reason: "test" });
  setSetting("core", "practice_start", start.slice(0, 10));
}

const habitEvents = (id) => evs("habit.changed").filter((e) => e.habitId === id).map((e) => `${e.day}:${e.outcome}`);

// ---------- CL: the clock ----------
test("CL1/CL2 clock after sleep: every missed day.ended in order, week/month boundaries, never duplicated", () => {
  fresh("2027-03-26T09:00:00");                  // Fri 26 Mar
  setSetting("core", "practice_start", "2027-03-26");
  clock.publishDue(); assert.deepEqual(evs("day.ended"), [], "nothing finished yet today");
  at("2027-04-02T07:30:00");                     // slept until Fri 2 Apr
  clock.publishDue(); clock.publishDue();
  const all = getDb().prepare("SELECT type, payload FROM events WHERE type IN ('day.ended','week.ended','month.ended') ORDER BY id").all().map((r) => `${r.type}:${Object.values(JSON.parse(r.payload))[0]}`);
  assert.deepEqual(all, ["day.ended:2027-03-26", "day.ended:2027-03-27", "day.ended:2027-03-28", "week.ended:2027-03-29",
    "day.ended:2027-03-29", "day.ended:2027-03-30", "day.ended:2027-03-31", "month.ended:2027-03", "day.ended:2027-04-01"]);
});

// ---------- SC: backups → scoring through events ----------
async function withMatch(dir) {
  const { wireCore } = await import("../src/wire.js");
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  ins.run("xx", JSON.stringify({ id: "xx", name: "XX", ui: { color: "#fff", icon: "<path/>" }, progression: { power: { goodDay: "x" } } }));
  setSetting("core", "match_rules", { shares: { xx: 100 }, levels: {}, gates: [] });
  provide("xx", (day) => [{ key: "q", label: "Q", type: "core", done: day.endsWith("2") || day.endsWith("3") }]);
  wireCore({ backupDir: dir });
}
test("SC1/SC3 day.ended → backup first → the day is scored; same results as scoring days one by one", async () => {
  fresh("2027-03-01T08:00:00");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kz-bk-"));
  await withMatch(dir);
  at("2027-03-04T09:00:00");
  await clock.catchUp();
  const days = getDb().prepare("SELECT date, result FROM rank_days ORDER BY date").all().map((r) => `${r.date}:${r.result}`);
  assert.deepEqual(days, ["2027-03-01:loss", "2027-03-02:win", "2027-03-03:win"]);
  const files = fs.readdirSync(path.join(dir, "daily")).sort();
  assert.ok(files.includes("kaizen-2027-03-01-before-scoring.db"), files.join());
  assert.equal(evs("day.scored").length, 3, "Scoring publishes day.scored");
  await clock.catchUp(); assert.equal(getDb().prepare("SELECT COUNT(*) n FROM rank_days").get().n, 3, "never scored twice");
});

test("SC2 a failing backup makes Scoring wait; it scores once Backups recovers", async () => {
  fresh("2027-03-01T08:00:00");
  const bad = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kz-bk-")), "file-not-dir");
  fs.writeFileSync(bad, "x");                    // a FILE where the backup folder should be → mkdir fails
  await withMatch(bad);
  at("2027-03-02T09:00:00");
  await clock.catchUp();
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM rank_days").get().n, 0, "no lock without a backup");
  assert.ok(E.health().stuck.some((s) => s.subscriber === "backups"));
  fs.rmSync(bad); T = E.cursors().find((c) => c.subscriber === "backups").next_try_at + 1;
  await clock.catchUp();
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM rank_days").get().n, 1);
});

// ---------- HB: Habits owns habit.changed ----------
test("HB1 tapping a habit publishes habit.changed in the same transaction; undo too", () => {
  fresh("2027-03-01T08:00:00");
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", spec: { min: ["late"] }, day: "2027-03-01" });
  H.markDone(w.id, "2027-03-01", null, { outcome: "min" });
  H.markDone(w.id, "2027-03-01", null, { outcome: "full" });
  H.undo(w.id, "2027-03-01");
  assert.deepEqual(habitEvents(w.id), ["2027-03-01:min", "2027-03-01:full", "2027-03-01:zero"]);
});

test("HB2/LN1 learning minutes from every path → learning.minutes_changed → habit.changed zero→min→full→over (no repeats)", () => {
  fresh("2027-03-02T09:00:00");
  const ctx = makeContext(lnManifest, { log: () => {} }); ctx.migrate(LNM);
  const L = lnEngine(ctx);
  H.provideMeasure("learning", "minutes", (day) => { const s = L.dayStatus(day); return { value: s.minutes, unit: "min", ...L.levelsFor(day) }; });
  const learn = H.add("learning", { title: "Learn", gain: "big", miss: "big", spec: { measure: { unit: "min", source: "minutes" } }, day: "2027-03-01" });
  H.wireAuto();
  const day = "2027-03-02";
  L.logTyped({ day, minutes: 10, topic: "sql", learned: "SQLite WAL checkpoints and savepoints" }); E.dispatchSync();       // 10 min: still zero (min 20)
  L.logTyped({ day, minutes: 15, topic: "sql", learned: "SQLite WAL checkpoints and savepoints" }); E.dispatchSync();       // 25: min
  L.logTyped({ day, minutes: 15, topic: "sql", learned: "SQLite WAL checkpoints and savepoints" }); E.dispatchSync();       // 40: still min → no new event
  assert.deepEqual(evs("learning.minutes_changed").map((e) => e.minutes), [10, 25, 40]);
  assert.deepEqual(habitEvents(learn.id), [`${day}:zero`, `${day}:min`], "habit.changed only when the outcome changes");
});

test("HB3 raising the target moves the outcome (learning.target → habit.changed)", () => {
  fresh("2027-03-02T09:00:00");
  const ctx = makeContext(lnManifest, { log: () => {} }); ctx.migrate(LNM);
  const L = lnEngine(ctx);
  H.provideMeasure("learning", "minutes", (day) => { const s = L.dayStatus(day); return { value: s.minutes, unit: "min", ...L.levelsFor(day) }; });
  const learn = H.add("learning", { title: "Learn", gain: "big", miss: "big", spec: { measure: { unit: "min", source: "minutes" } }, day: "2027-03-01" });
  H.wireAuto();
  const day = "2027-03-02";
  L.logTyped({ day, minutes: 60, topic: "sql", learned: "SQLite WAL checkpoints and savepoints" }); E.dispatchSync();
  assert.deepEqual(habitEvents(learn.id), [`${day}:full`]);
  L.setTarget(day, 90); E.dispatchSync();
  assert.deepEqual(habitEvents(learn.id), [`${day}:full`, `${day}:min`]);
});

// ---------- HL: health ----------
test("HL1 health lists stuck subscribers and unreachable sources, and clears", () => {
  fresh();
  E._catalog({ "t.x": { publisher: "core" } });
  let broken = true;
  E.subscribe("flaky", ["t.x"], { apply: () => { if (broken) throw new Error("nope"); } });
  E.emit("core", "t.x", {});
  E.dispatchSync();
  assert.ok(E.health().stuck.some((s) => s.subscriber === "flaky" && /nope/.test(s.last_error)));
  broken = false; T = E.cursors().find((c) => c.subscriber === "flaky").next_try_at + 1;
  E.dispatchSync();
  assert.equal(E.health().stuck.length, 0);
});

// ---------- SC4: ladder before scoring ----------
test("SC4 a level-up opens on Monday BEFORE Monday is scored (week.ended → ladder, scoring waits for it)", async () => {
  const W = (n) => `2027-03-${String(n).padStart(2, "0")}`;     // 1 Mar 2027 is a Monday
  fresh(`${W(1)}T08:00:00`); setSetting("core", "ladder_rules", { steadyHeldPct: null });
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  ins.run("body", JSON.stringify({ id: "body", name: "Body", ui: { color: "#fff", icon: "<path/>", group: "life" }, progression: { power: { goodDay: "x" } } }));
  setSetting("core", "match_rules", { shares: { body: 100 }, levels: {}, gates: [] });
  provide("body", (day, o) => H.quests("body", day, o));
  const { wireCore } = await import("../src/wire.js");
  wireCore({ backupDir: null });
  const wake = H.add("body", { title: "Wake", gain: "big", miss: "big", day: W(1) });
  H.add("body", { title: "Pushups", gain: "big", miss: "medium", level: 2, day: W(1) });
  for (let i = 1; i <= 14; i++) { at(`${W(i)}T21:00:00`); H.markDone(wake.id, W(i)); }
  at(`${W(16)}T08:00:00`);                                       // the Mac was closed all of week 3's first day
  E.setFault("ladder", true);                                    // Ladder can't run: Scoring must not race past it
  await clock.catchUp();
  assert.equal(getDb().prepare("SELECT MAX(date) d FROM rank_days").get().d, W(7), "scored only up to the first week.ended Ladder hasn't seen");
  E.setFault("ladder", false); T = E.cursors().find((c) => c.subscriber === "ladder").next_try_at + 1;
  await clock.catchUp();
  const items = (d) => JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = ?").get(d).items).map((i) => i.label);
  assert.ok(!items(W(14)).some((l) => l.startsWith("Pushups")), "Sunday: still level 1");
  assert.ok(items(W(15)).some((l) => l.startsWith("Pushups")), "Monday was scored at level 2 (Pushups due)");
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM rank_days").get().n, 15);
});
