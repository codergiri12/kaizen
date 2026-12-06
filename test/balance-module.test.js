import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, setSetting, setting } from "../src/db.js";
import * as B from "../src/balance/index.js";

test("F25 get: shipped defaults; a user edit wins; new default keys still appear", () => {
  _resetDb();
  assert.deepEqual(B.get("rank.resets"), B.defaults().rank.resets, "shipped defaults (the numbers themselves live in src/balance/defaults.json)");
  assert.equal(B.get("rank.tiers").length, 8, "7 tiers + Pro");
  setSetting("core", "balance", { match: { winStreakBonus: 20 } });
  assert.equal(B.get("match.winStreakBonus"), 20, "user edit wins");
  assert.deepEqual(B.get("match.gates"), B.defaults().match.gates, "untouched siblings keep defaults");
  assert.ok(B.get("match.gates").includes("learning"), "core gates are there; a module adds its own via _append (modules/<id>/balance.json)");
  assert.equal(B.get("nope.missing", 7), 7);
});

test("F25 direction: harsher / easier / ask from meta.json", () => {
  assert.equal(B.direction("rank.resets", [6, 8, 10], [6, 8, 12]), "harsher");
  assert.equal(B.direction("rank.resets", [6, 8, 10], [4, 6, 8]), "easier");
  assert.equal(B.direction("match.tierGain", { Masters: 0.7, Pro: 0.6 }, { Masters: 0.6, Pro: 0.6 }), "harsher");
  assert.equal(B.direction("match.gates", ["learning"], ["learning", "focus"]), "harsher");
  assert.equal(B.direction("match.gates", ["learning", "focus"], ["learning"]), "easier");
  assert.equal(B.direction("ladder.steadyHeldPct", 95, 90), "easier");
  assert.equal(B.direction("match.voidLostDay", true, false), "easier");
  assert.equal(B.direction("match.shares.body", 21, 25), "ask", "shares are the player's weight call");
  assert.equal(B.direction("costs.pass", 60, 80), "harsher");
});

test("F25 set: harsher applies and logs; easier and weight calls need force (guardrails / the player)", () => {
  _resetDb();
  const r = B.set("costs.pass", 80, { reason: "test" });
  assert.equal(r.direction, "harsher"); assert.equal(B.get("costs.pass"), 80);
  assert.throws(() => B.set("costs.pass", 50), /easier.*guardrails/);
  assert.equal(B.get("costs.pass"), 80, "refused change didn't apply");
  assert.throws(() => B.set("match.shares.body", 30), /only the player/);
  B.set("costs.pass", 50, { force: true, reason: "guardrail passed" });
  assert.equal(B.get("costs.pass"), 50);
  const h = B.history();
  assert.deepEqual(h.map((x) => [x.path, x.before, x.after, x.direction]), [["costs.pass", 80, 50, "easier"], ["costs.pass", 60, 80, "harsher"]]);
  assert.equal(B.version(), `${B.defaults().version}.2`);
});

test("F25 migration: old match_rules / ladder_rules move into core/balance once", () => {
  _resetDb();
  setSetting("core", "match_rules", { winStreakBonus: 30, resets: [5, 7, 9] }); setSetting("core", "balance_migrated", false);
  setSetting("core", "ladder_rules", { graceHours: 0 });
  assert.equal(B.migrateOld(), true);
  assert.equal(B.get("match.winStreakBonus"), 30); assert.deepEqual(B.get("rank.resets"), [5, 7, 9]); assert.equal(B.get("ladder.graceHours"), 0);
  assert.equal(B.migrateOld(), false, "only once");
  assert.equal(setting("core", "balance_migrated", false), true);
});
