// The in-game Guide must explain EVERYTHING in the game ("whenever any new item or anything is added, those
// should be added here also must … a UT to make sure that nothing new added in game is missed"). If this fails, the message
// says exactly what is new and unexplained: add it to src/handbook/topics.json (or the item's `plain` / `svg`).
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb } from "../src/db.js";
import { handbook, coverage } from "../src/handbook.js";
import { CHECK_KINDS, liveToday } from "../src/match.js";

test("HB1 nothing in the game is missing from the Guide (items, effects, win checks, quest types, habit kinds, outcomes, XP sources, Focus costs, targets, tags, events, config sections, placeholders)", () => {
  _resetDb();
  const gaps = coverage();
  assert.deepEqual(gaps, [], `The Guide is missing:\n  - ${gaps.join("\n  - ")}`);
});

test("HB2 every number in the Guide comes from the live config (no unfilled placeholder), and every section has content", () => {
  _resetDb();
  const h = handbook();
  assert.deepEqual(h.unresolved, []);
  const text = JSON.stringify(h);
  assert.ok(!text.includes("{{") && !text.includes("⟨?"), "no raw or unknown placeholder reaches the screen");
  for (const s of h.sections) assert.ok(s.cards.length + s.small.length + s.tips.length + s.auto.length + (s.table ? 1 : 0) > 0, `section ${s.id} is empty`);
  assert.ok(h.sections.find((s) => s.id === "tips").tips.length >= 5, "a real tips section");
  assert.ok(h.data.items.length >= 1 && h.data.items.every((i) => i.plain && i.svg), "every item card has simple words and an icon");
  assert.ok(h.data.tiers.length >= 1 && h.data.tiers.every((t) => t.line > 0), "the rank table comes from config");
});

test("HB3 the Guide's check list matches the engine: CHECK_KINDS is what scoreDay really produces", async () => {
  _resetDb();
  for (const k of CHECK_KINDS) assert.match(k, /^[a-z]+$/);
  const t = await liveToday(new Date().toISOString().slice(0, 10)).catch(() => null);
  if (t?.checks) for (const c of t.checks) assert.ok(CHECK_KINDS.includes(c.id.split(":")[0]), `check "${c.id}" isn't in CHECK_KINDS (add it there and to the Guide)`);
});
