// Module-owned data ("registry, not lists" — the core never names a module). Besides its manifest and code, a
// module folder may ship plain data files that the core merges in at load:
//   events.json         event types it publishes (merged into the event catalog; each must name this module as publisher)
//   balance.json        its balancing numbers (deep-merged into Balance defaults); "_append": { "<path>": [...] } adds to a list
//   balance-meta.json   { rules: [[pattern, direction]] } — which way is harsher for its numbers (checked before the core rules)
//   topics.json         its words for the Guide (merged into the Handbook)
//   ladder.json         { habits, reminders } — its starter habits (seeded once on first run)
//   quests/*.json       its quest packs
//   defaults.json       its own settings (read with moduleDefaults(id))
// A folder whose name starts with "_" or "." is a template (e.g. modules/_example), never loaded.
import fs from "node:fs";
import path from "node:path";

export const MODULES_DIR = process.env.KAIZEN_MODULES_DIR || new URL("../modules/", import.meta.url).pathname;
/** Installed module ids (folders under modules/, templates skipped), sorted. */
export function moduleIds() {
  try { return fs.readdirSync(MODULES_DIR).filter((n) => !/^[_.]/.test(n) && fs.statSync(path.join(MODULES_DIR, n)).isDirectory()).sort(); } catch { return []; }   // a symlinked module folder counts too
}
/** [{ id, data }] for every module that ships <name> (a JSON file). */
export function moduleJson(name) {
  return moduleIds().flatMap((id) => { const f = path.join(MODULES_DIR, id, name); return fs.existsSync(f) ? [{ id, file: f, data: JSON.parse(fs.readFileSync(f, "utf8")) }] : []; });
}
/** [{ id, file }] for every JSON file in modules/<id>/<sub>/ (e.g. quest packs). */
export function moduleDirJson(sub) {
  return moduleIds().flatMap((id) => { const d = path.join(MODULES_DIR, id, sub); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".json") && !f.startsWith("_")).sort().map((f) => ({ id, file: path.join(d, f) })) : []; });
}
/** A module's own settings (modules/<id>/defaults.json), {} if none. */
export function moduleDefaults(id) { const f = path.join(MODULES_DIR, id, "defaults.json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {}; }
