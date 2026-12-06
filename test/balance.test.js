import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { powerSeries, levelOf } from "../src/power.js";
import * as B from "../src/balance/index.js";

// Balance guard: Discipline Power must stay HARSH (the player's call). A change that makes it easier fails here.
const month = (n, pattern) => Array.from({ length: n }, (_, i) => ({ day: i + 1, seasonStart: i > 0 && i % 30 === 0, result: pattern(i) ? "good" : "bad" }));
const at = (n, pattern, day) => powerSeries(month(n, pattern))[day - 1].power;

test("Discipline Power is harsh: perfect month ≈ Adept, Grandmaster takes ~6 months", () => {
  const perfect = () => true;
  assert.ok(at(30, perfect, 30) <= 55, `perfect month should not pass Adept, got ${at(30, perfect, 30)}`);
  assert.notEqual(levelOf(at(90, perfect, 90)), "Grandmaster", "3 perfect months must not reach Grandmaster");
  assert.ok(at(180, perfect, 180) >= 90, "6 perfect months should get near the top");
});

test("slips are expensive: 1 a week stays low, a slump wipes progress", () => {
  assert.ok(at(90, (i) => i % 7 !== 6, 90) < 25, "one slip a week should stay around Novice/Apprentice");
  assert.ok(at(90, (i) => ![2, 6].includes(i % 7), 90) < 10, "two slips a week should stay Novice");
  assert.ok(at(70, (i) => i < 60, 70) < 40, "10 bad days after 2 perfect months should fall below Adept");
});

import { resetTo, stepOf, floorOf, STEPS } from "../src/rank.js";
const labelOf = (i) => `${STEPS[i].tier.name}${STEPS[i].div ? " " + STEPS[i].div : ""}`;
const step = (label) => STEPS.findIndex((s) => `${s.tier.name}${s.div ? " " + s.div : ""}` === label);

test("season reset is tiered: the higher you finish, the further you drop", () => {
  // The drop per band comes from Balance rank.resets ([Bronze–Diamond, Mythic–Legendary, Masters–Pro]); the numbers live in
  // config, this checks the RULE (a balance change must not need a test edit).
  const [low, mid, top] = B.get("rank.resets");
  assert.equal(resetTo(step("Gold II")), Math.max(0, step("Gold II") - low), `Gold II −${low}`);
  assert.equal(resetTo(step("Legendary I")), step("Legendary I") - mid, `Legendary I −${mid}`);
  assert.equal(resetTo(step("Pro")), step("Pro") - top, `Pro −${top}`);
  assert.ok(top >= mid && mid >= low, "the higher you finish, the further you drop");
});

test("finishing higher never starts the next season lower (no reason to sandbag at a band edge)", () => {
  for (let i = 1; i < STEPS.length; i++) assert.ok(resetTo(i) >= resetTo(i - 1), `${labelOf(i)} lands at ${labelOf(resetTo(i))}, below ${labelOf(i - 1)} → ${labelOf(resetTo(i - 1))}`);
  assert.equal(resetTo(step("Masters I")), resetTo(step("Legendary III")), "Masters I lands where Legendary III does (it used to land lower)");
  assert.equal(resetTo(step("Bronze III")), 0, "never below Bronze I");
  assert.equal(stepOf(floorOf(step("Pro"))), step("Pro"));
});

test("Power carries ×seasonKeep into each new real season (keep 80%)", async () => {
  const { carriedPower, powerSeries, POWER } = await import("../src/power.js");
  const good = (n) => Array.from({ length: n }, (_, i) => ({ day: `d${i}`, result: "good" }));
  assert.equal(carriedPower([]), 0, "first real season starts at 0");
  const end1 = powerSeries(good(30)).at(-1).power;
  assert.ok(Math.abs(carriedPower([good(30)]) - end1 * POWER.seasonKeep) < 1e-9, "season 2 starts at keep × season 1's end");
  const end2 = powerSeries(good(30), end1 * POWER.seasonKeep).at(-1).power;
  assert.ok(Math.abs(carriedPower([good(30), good(30)]) - end2 * POWER.seasonKeep) < 1e-9, "and so on, season by season");
  assert.ok(end2 > end1, "kept Power builds up over seasons");
});
