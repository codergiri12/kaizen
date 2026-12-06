// Every quest pack is valid — the core's (data/quests/*.json), your own files there, and every module's (modules/<id>/quests/*.json,
// templates included) — so `npm test` catches a bad quest or event before the app would refuse it at runtime.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validate, validateEvent } from "../src/quests/pack.js";

const ROOT = path.join(import.meta.dirname, "..");
const packs = [
  ...fs.readdirSync(path.join(ROOT, "data/quests")).filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "templates.json").map((f) => path.join(ROOT, "data/quests", f)),
  ...fs.readdirSync(path.join(ROOT, "modules")).flatMap((m) => { const d = path.join(ROOT, "modules", m, "quests"); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".json") && !f.startsWith("_")).map((f) => path.join(d, f)) : []; }),
];

test("PK1 every quest and event in every pack is valid (ids unique across packs)", () => {
  assert.ok(packs.length >= 1, "found the packs");
  const quests = new Map(), seen = new Set(), bad = [];
  for (const f of packs) { const p = JSON.parse(fs.readFileSync(f, "utf8")); for (const q of p.quests || []) { quests.set(q.id, q); } }
  for (const f of packs) {
    const p = JSON.parse(fs.readFileSync(f, "utf8")), rel = path.relative(ROOT, f);
    for (const q of p.quests || []) { const e = validate(q); if (e.length) bad.push(`${rel} quest ${q.id}: ${e.join("; ")}`); if (seen.has(`q:${q.id}`)) bad.push(`${rel}: quest id ${q.id} used twice`); seen.add(`q:${q.id}`); }
    for (const ev of p.events || []) { const e = validateEvent(ev, quests); if (e.length) bad.push(`${rel} event ${ev.id}: ${e.join("; ")}`); if (!ev.what) bad.push(`${rel} event ${ev.id}: needs "what" (Guide)`); if (seen.has(`e:${ev.id}`)) bad.push(`${rel}: event id ${ev.id} used twice`); seen.add(`e:${ev.id}`); }
  }
  assert.deepEqual(bad, []);
});
