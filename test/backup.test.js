// Backups: a copy right before scoring, manual copies, automatic clean-up; never in tests/sandbox real folders.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { _resetDb, setSetting } from "../src/db.js";
import { setClock } from "../src/time.js";
import * as backup from "../src/backup.js";

test("tests never back up (in-memory DB → no folder)", () => { assert.equal(backup.backupDir(), null); });

test("before-scoring copy: one per day, consistent, readable", () => {
  _resetDb(); setSetting("core", "marker", 42);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kz-bk-"));
  const f = backup.beforeScoring("2027-01-05", { dir });
  assert.ok(f.endsWith("daily/kaizen-2027-01-05-before-scoring.db"));
  const d = new DatabaseSync(f, { readOnly: true });
  assert.equal(JSON.parse(d.prepare("SELECT value FROM settings WHERE module='core' AND key='marker'").get().value), 42);
  d.close();
  assert.equal(backup.beforeScoring("2027-01-05", { dir }), f, "once per day");
});

test("clean-up keeps only the newest copies", () => {
  _resetDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kz-bk-"));
  for (let i = 1; i <= 20; i++) backup.beforeScoring(`2027-01-${String(i).padStart(2, "0")}`, { dir });
  const left = fs.readdirSync(path.join(dir, "daily")).sort();
  assert.equal(left.length, backup.keep().daily);
  assert.equal(left[0], `kaizen-2027-01-${String(20 - backup.keep().daily + 1).padStart(2, "0")}-before-scoring.db`, "the oldest went first");
  setClock(() => new Date("2027-01-20T22:10:00").getTime());
  const m = backup.manual("before go-live!", { dir });
  assert.ok(m.endsWith("manual/kaizen-2027-01-20_2210-before-go-live.db"));
});

test("clean-up goes by file time, not name (test-10 is not newer than test-9)", () => {
  _resetDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kz-bk-")), m = path.join(dir, "manual");
  setClock(() => new Date("2027-01-20T22:10:00").getTime());
  for (let i = 1; i <= 12; i++) { const f = backup.manual(`test ${i}`, { dir }); const t = new Date(Date.now() - (12 - i) * 1000); fs.utimesSync(f, t, t); }
  backup.prune(m, backup.keep().manual);
  const left = fs.readdirSync(m).map((n) => Number(n.match(/test-(\d+)/)[1])).sort((a, b) => a - b);
  assert.deepEqual(left, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "the two OLDEST (1, 2) went");
});
