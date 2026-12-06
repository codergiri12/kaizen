// Guard ("make sure every event we have is actually working"). Static checks over the code, no database:
//  · every event type in src/event-catalog.json is published somewhere in the code (an emit with that type);
//  · every type a subscriber listens to is in the catalog (a typo would silently never fire).
// The flows themselves are tested end to end in pubsub-flows / quests / economy tests: maps them.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
// the core catalog + every module's events.json (templates included: their own code publishes them too)
const CAT = Object.assign(JSON.parse(fs.readFileSync(path.join(ROOT, "src/event-catalog.json"), "utf8")),
  ...fs.readdirSync(path.join(ROOT, "modules")).map((m) => path.join(ROOT, "modules", m, "events.json")).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, "utf8"))));
const TYPES = Object.keys(CAT).filter((k) => !k.startsWith("_"));
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? (d.name === "node_modules" ? [] : files(path.join(dir, d.name))) : d.name.endsWith(".js") ? [path.join(dir, d.name)] : []);
const CODE = [...files(path.join(ROOT, "src")), ...files(path.join(ROOT, "modules"))].map((f) => fs.readFileSync(f, "utf8")).join("\n");

test("EV1 every catalog event type is published somewhere in the code", () => {
  const emits = [...CODE.matchAll(/emit\(([^;]{0,200}?)\)/g)].map((m) => m[1]);
  const missing = TYPES.filter((t) => !emits.some((e) => e.includes(`"${t}"`)));
  assert.deepEqual(missing, [], `catalog types nobody publishes: ${missing.join(", ")}`);
});

test("EV2 every type a subscriber names is in the catalog", () => {
  const named = [...CODE.matchAll(/subscribe\("[^"]+",\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"([a-z._]+)"/g)].map((x) => x[1]));
  const unknown = named.filter((t) => !TYPES.includes(t));
  assert.ok(named.length >= 5, "found the subscribers"); assert.deepEqual(unknown, [], `subscribed but not in the catalog: ${unknown.join(", ")}`);
});
