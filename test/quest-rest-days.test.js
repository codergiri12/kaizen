// a rest day is "the day never happened" for quests. Perfect d3, d4, REST d5, perfect d6, d7 must count as
// 4 in a row (run) and 4 of the last 7 days (count + span). Rest days reach the metrics as null (scoredRow skips them).
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { METRICS, progressOf } from "../src/quests/metrics.js";

const D = (n) => `2026-12-0${n}`;
const VALS = { [D(3)]: 1, [D(4)]: 1, [D(5)]: null, [D(6)]: 1, [D(7)]: 1 };   // null = rest day
METRICS["test.restdays"] = { on: () => [], look: {}, fn: (day) => (day in VALS ? VALS[day] : 0) };

test("QR1 run: a rest day inside a run keeps it going (4 in a row), both for completion and for the bar", () => {
  const p = progressOf({ metric: "test.restdays", mode: "run", target: 4 }, D(3), D(7), D(7));
  assert.equal(p.best, 4, "completion sees 4 in a row"); assert.equal(p.value, 4, "the bar shows 4");
});
test("QR2 count + span 7: the rest day isn't counted, the 4 perfect days around it are", () => {
  const p = progressOf({ metric: "test.restdays", mode: "count", target: 4, span: 7 }, D(1), D(7), D(7));
  assert.equal(p.best, 4); assert.equal(p.value, 4);
});
test("QR3 run inside a 7-day window: rest skipped there too", () => {
  const p = progressOf({ metric: "test.restdays", mode: "run", target: 4, span: 7 }, D(1), D(7), D(7));
  assert.equal(p.value, 4); assert.equal(p.best, 4);
});
test("QR4 a real miss (0) still breaks the run", () => {
  const saved = VALS[D(5)]; VALS[D(5)] = 0;
  const p = progressOf({ metric: "test.restdays", mode: "run", target: 4 }, D(3), D(7), D(7));
  VALS[D(5)] = saved; assert.equal(p.best, 2); assert.equal(p.value, 2);
});
