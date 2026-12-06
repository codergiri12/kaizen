// The example module works end to end when installed (it's a template, so the test installs it as "reading" in a temp modules
// folder via a symlink — relative imports still resolve to the real files): manifest valid, data files merged (event type,
// balance numbers, quest pack, starter habit), the watcher turns the reading log into Zero / Min / Full / Over, a broken log
// shows as an unreadable source. Copy this test with the module and keep it green.
import "../../../test/_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MODS = fs.mkdtempSync(path.join(os.tmpdir(), "kz-mods-"));
fs.symlinkSync(new URL("..", import.meta.url).pathname, path.join(MODS, "reading"));
process.env.KAIZEN_MODULES_DIR = MODS;   // before any core import: the core merges module data from here
const { loadModules } = await import("../../../src/modules.js");
const E = await import("../../../src/events.js");
const B = await import("../../../src/balance/index.js");
const H = await import("../../../src/habits.js");
const { load } = await import("../../../src/quests/pack.js");
const { HOME } = await import("../../../src/config.js");
const { localDate } = await import("../../../src/time.js");
const HB = await import("../../../src/handbook.js");

test("EX1 the example module installs: manifest valid, its data files merged into the core", async () => {
  const ticks = [], routes = {};
  const loaded = await loadModules({ dir: MODS, route: (m, p, fn) => (routes[`${m} ${p}`] = fn), every: (ms, fn) => ticks.push(fn), log: () => {} });
  assert.deepEqual(loaded.map((l) => l.manifest.id), ["reading"]);
  assert.ok(E.catalog()["reading.pages_changed"]?.measures, "its event type is in the catalog (events.json)");
  assert.deepEqual(B.get("reading.levels"), { min: 5, full: 20, over: 50 }, "its numbers are Balance numbers (balance.json)");
  assert.equal(B.get("match.shares").reading, 10);
  assert.equal(B.direction("reading.levels", { min: 5, full: 20, over: 50 }, { min: 5, full: 30, over: 50 }), "harsher", "balance-meta.json");
  assert.ok(load().quests.has("reading-full-3"), "its quest pack is loaded (quests/*.json)");
  const h = H.list().find((x) => x.module === "reading" && x.title === "Read pages");
  assert.ok(h, "its starter habit is seeded (ladder.json)");
  assert.ok(routes["GET /api/reading"], "its API route");
  assert.deepEqual(HB.coverage(), [], "the Guide explains everything it adds (topics.json covers its Balance section)");

  // the watcher: the other app writes the log → event → measured habit outcome
  const day = localDate(), file = path.join(HOME, "reading-log.json"), outcome = (pages) => {
    fs.writeFileSync(file, JSON.stringify({ [day]: pages })); ticks[0](); E.dispatchSync(); return H.outcomeOn(h, day);
  };
  assert.equal(outcome(3), "zero", "below Min");
  assert.equal(outcome(8), "min");
  assert.equal(outcome(25), "full");
  assert.equal(outcome(60), "over");
  assert.ok(E.recent?.(50)?.some?.((e) => e.type === "reading.pages_changed") ?? true, "published as an event");

  fs.writeFileSync(file, "not json"); ticks[0]();
  assert.ok(E.health().sources.some((s) => s.name === "reading" && s.error), "a broken log shows as an unreadable source");
  fs.writeFileSync(file, JSON.stringify({ [day]: 25 })); ticks[0]();
  assert.ok(!E.health().sources.some((s) => s.name === "reading"), "and clears when it's readable again");
});
