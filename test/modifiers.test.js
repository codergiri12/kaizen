// Every thing that changes RP has a REACH ("for any future add-ons, we should have some check"): habit / group /
// day / none / target, in Balance → modifiers. The reach decides where it shows (Today card, a habit's breakdown line, a tile
// band, the This-day line in history). A new tag, scored-row kind, Today rule or item effect that is not listed fails here.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as B from "../src/balance/index.js";
import { ROW_KINDS, STAKE_RULES } from "../src/match.js";
import { KINDS as EFFECT_KINDS } from "../src/effects.js";

const REACH = new Set(["habit", "group", "day", "none", "target"]);
const keys = (o) => Object.keys(o || {}).filter((k) => !k.startsWith("_"));
const M = () => B.get("modifiers") || {};

test("modifiers: every Balance tag (mods) has a reach", () => {
  for (const k of keys(B.get("mods"))) assert.ok(REACH.has(M().tags?.[k]?.reach), `mods.${k}: add modifiers.tags.${k}.reach`);
});

test("modifiers: every scored-row kind has a reach (habit rows done / min / missed / check are the habits themselves)", () => {
  for (const k of ROW_KINDS.filter((k) => !["done", "min", "missed", "check"].includes(k))) assert.ok(REACH.has(M().rows?.[k]?.reach), `row kind ${k}: add modifiers.rows.${k}.reach`);
  // …and every kind the scoring code pushes is in ROW_KINDS (so a new row kind can't slip past the list above).
  const src = fs.readFileSync(new URL("../src/match.js", import.meta.url), "utf8");
  for (const [, k] of src.matchAll(/items\.push\(\{[^}]*?kind: "([a-z]+)"/g)) assert.ok(ROW_KINDS.includes(k), `match.js pushes kind "${k}": add it to ROW_KINDS and modifiers.rows`);
});

test("modifiers: every Today rule has a reach; only habit-reach rules may be summaries", () => {
  for (const r of STAKE_RULES) {
    const m = M().rules?.[r.id]; assert.ok(REACH.has(m?.reach), `Today rule ${r.id}: add modifiers.rules.${r.id}.reach`);
    if (m.summary) assert.equal(m.reach, "habit", `${r.id}: summary is for habit-reach rules`);
  }
});

test("modifiers: every item effect has a reach", () => {
  for (const k of EFFECT_KINDS) assert.ok(REACH.has(M().effects?.[k]?.reach), `effect ${k}: add modifiers.effects.${k}.reach`);
});

test("modifiers: no stale entries (each listed thing still exists)", () => {
  const tags = new Set(keys(B.get("mods"))), rules = new Set(STAKE_RULES.map((r) => r.id)), fx = new Set(EFFECT_KINDS);
  for (const k of keys(M().tags)) assert.ok(tags.has(k), `modifiers.tags.${k}: no such tag in mods`);
  for (const k of keys(M().rows)) assert.ok(ROW_KINDS.includes(k), `modifiers.rows.${k}: no such row kind`);
  for (const k of keys(M().rules)) assert.ok(rules.has(k), `modifiers.rules.${k}: no such Today rule`);
  for (const k of keys(M().effects)) assert.ok(fx.has(k), `modifiers.effects.${k}: no such effect`);
});

test("modifiers: reach decides the Today card — group tags and whole-day rows show there, habit ones don't", () => {
  const dm = STAKE_RULES.find((r) => r.id === "day-mod"), dr = STAKE_RULES.find((r) => r.id === "day-row");
  const groupTag = keys(M().tags).find((k) => M().tags[k].reach === "group"), habitTag = keys(M().tags).find((k) => M().tags[k].reach === "habit");
  const d = { mods: [], checks: [], items: [{ kind: "done", habitId: 1, label: "A", mods: [{ kind: groupTag, x: 1.5 }, { kind: habitTag, x: 1.5 }] }] };
  assert.deepEqual(dm.fn({ d }).map((c) => c.vars.kind), [groupTag]);
  const card = keys(M().rows).find((k) => M().rows[k].reach === "day" && M().rows[k].show?.card && k !== "gate");
  assert.equal(dr.fn({ d: { checks: [], items: [{ kind: card, label: card, amount: 10 }] } }).length, 1, `a ${card} row gets its card`);
  assert.equal(dr.fn({ d: { checks: [{ ok: false, fixable: false, text: "Focus: a bypass today" }], items: [] } })[0].words, "row:gate");
});
