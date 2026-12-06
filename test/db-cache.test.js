// Read caches (db.cached + stamp) must never serve stale data: not after our own writes, and not after ANOTHER process
// writes the same database file (scripts/fresh-start.mjs runs while the app is up). Own file DB, not :memory:.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaizen-cache-"));
process.env.KAIZEN_HOME = dir; process.env.KAIZEN_DB = path.join(dir, "k.db"); process.env.KAIZEN_QUIET = "1";
const test = (await import("node:test")).default, assert = (await import("node:assert/strict")).default;
const { getDb, setSetting } = await import("../src/db.js");
const { levelOn, setLevel } = await import("../src/ladder.js");
const B = await import("../src/balance/index.js");
const { DatabaseSync } = await import("node:sqlite");

test("CACHE1 cached reads follow our own writes and another process's writes (stamp = total_changes + data_version)", () => {
  getDb();
  assert.equal(levelOn("life", "2027-01-10"), 1);
  setLevel("life", 2, "2027-01-04");
  assert.equal(levelOn("life", "2027-01-10"), 2, "own write seen at once");
  const other = new DatabaseSync(process.env.KAIZEN_DB);                  // like scripts/fresh-start.mjs
  other.prepare("UPDATE ladder_levels SET from_day = ? WHERE pool = 'life' AND level = 2").run("2027-01-11");
  assert.equal(levelOn("life", "2027-01-10"), 1, "another process moved Level 2 later: seen at once");
  const before = B.get("ladder.steadyWeeks");
  other.prepare("INSERT INTO settings (module, key, value) VALUES ('core', 'balance', ?) ON CONFLICT(module, key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ladder: { steadyWeeks: before + 1 } }));
  assert.equal(B.get("ladder.steadyWeeks"), before + 1, "Balance edited by another process: seen at once");
  setSetting("core", "balance", { ladder: { steadyWeeks: before + 2 } });
  assert.equal(B.get("ladder.steadyWeeks"), before + 2, "Balance edited here: seen at once");
  const g = B.get("ladder"); g.steadyWeeks = 99;
  assert.equal(B.get("ladder.steadyWeeks"), before + 2, "a caller changing what it got never changes the cache");
  other.close();
});
