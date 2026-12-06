// F25 guards: no balancing number outside src/balance/, and the shares always add up to 100%.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { _resetDb } from "../src/db.js";
import * as B from "../src/balance/index.js";

const ROOT = path.join(import.meta.dirname, "..");
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : /\.(js|mjs)$/.test(e.name) ? [path.join(dir, e.name)] : []);
// Fingerprints of the balancing numbers that used to live in code. If one comes back outside src/balance, this fails.
const BANNED = [/\bK: \d{3}/, /\bE: 0\.\d/, /\bfocus: 13\b/, /winStreakBonus: \d/, /seasonKeep: 0\.\d/, /\[4, 9, 14, 20\]/, /weekendX: \d/, /\[6, 8, 10\]/, /minPays: \d/, /gain: 50, miss: 40/, /EXTRA_RP_(PER|CAP) =/];

test("F25 no balancing literals outside src/balance/", () => {
  const hits = [];
  for (const dir of ["src", "modules", "scripts", "public"]) for (const f of files(path.join(ROOT, dir))) {
    if (f.includes(`${path.sep}balance${path.sep}`)) continue;
    fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => { for (const re of BANNED) if (re.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 90)}`); });
  }
  assert.deepEqual(hits, [], "move these numbers into src/balance/defaults.json");
});

test("F25 shares: positive weights; the installed Disciplines' shares are scaled to exactly 100% (any set of modules)", async () => {
  _resetDb();
  const { normShares } = await import("../src/match.js");
  for (const v of Object.values(B.get("match.shares"))) assert.ok(v > 0, "a share is a positive weight");
  const ids = Object.keys(B.get("match.shares")), total = (s) => Object.values(s).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total(normShares(B.get("match.shares"), ids)) - 100) < 1e-9, "all installed → 100%");
  assert.ok(Math.abs(total(normShares(B.get("match.shares"), ids.slice(1))) - 100) < 1e-9, "one module removed → still 100%, never more or less");
  assert.ok(Math.abs(total(normShares({ ...B.get("match.shares"), extra: 10 }, [...ids, "extra"])) - 100) < 1e-9, "one module added → still 100%");
});
