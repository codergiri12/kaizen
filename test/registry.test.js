import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModules } from "../src/modules.js";
import { profileView } from "../src/profile.js";
import { rankView } from "../src/rank.js";
import { scorerIds } from "../src/scoring.js";

// Learning was missing from Profile → Discipline Power because that list was hand-written.
// Every Discipline under modules/ must appear on every screen that lists Disciplines.
test("every Discipline in modules/ shows up on Profile (Power + achievements) and Ranked (Disciplines)", async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "modules");
  const ids = fs.readdirSync(dir).filter((d) => !/^[_.]/.test(d) && fs.existsSync(path.join(dir, d, "manifest.js")));   // "_" folders are templates
  const loaded = await loadModules({ dir, route: () => {}, every: () => {}, log: () => {} });
  assert.deepEqual(loaded.map((m) => m.manifest.id).sort(), ids.sort(), "every module loads (manifest valid, incl. ui icon/color)");
  const p = profileView();
  for (const id of ids) {
    assert.ok(p.power.some((d) => d.id === id), `${id} missing from Profile → Discipline Power`);
    assert.ok(p.disciplines.some((d) => d.id === id), `${id} missing from Profile → achievement filters`);
    assert.ok(p.achievements.some((a) => a.discipline === id), `${id} has no achievements on Profile`);
    assert.ok(rankView().disciplines.some((d) => d.id === id), `${id} missing from Ranked → Disciplines`);
  }
  assert.ok(!p.coming.some((c) => ids.includes(c.id)), "a built Discipline is not listed as 'coming'");
  for (const id of ids) assert.ok(scorerIds().includes(id), `${id} doesn't plug into the daily match (call ctx.scoring in its index.js)`);
});
