// Focus configuration lives OUTSIDE the code: defaults.json ships with the app, and your own copy lives in the database
// (settings: focus/config). The first run copies the defaults in; new keys added to defaults.json later are merged in,
// and your edits are never overwritten. Code reads only from here; it never holds lists or numbers itself.
import fs from "node:fs";

export const DEFAULTS = JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8"));
let cfg = structuredClone(DEFAULTS);
const listeners = [];
export const config = () => cfg;
export const rules = () => cfg.rules;
export function onConfig(fn) { listeners.push(fn); fn(cfg); }

/** Load (and first time, seed) the saved config from the module's settings. */
export function loadConfig(ctx) {
  const saved = ctx.setting("config", null);
  const merged = saved ? { ...DEFAULTS, ...saved, rules: { ...DEFAULTS.rules, ...(saved.rules || {}) } } : structuredClone(DEFAULTS);
  delete merged._about;
  // Fields added to a shipped category later (e.g. its icon, Focus v2) are filled in by id; your own edits are never overwritten.
  if (saved?.categories) merged.categories = saved.categories.map((c) => ({ ...(DEFAULTS.categories.find((x) => x.id === c.id) || {}), ...c }));
  delete merged.rules.nightGuard;   // Focus v2: the night guard was removed
  if (!saved || JSON.stringify(saved) !== JSON.stringify(merged)) ctx.setSetting("config", merged);
  cfg = merged;
  for (const fn of listeners) fn(cfg);
  return cfg;
}
/** Save a changed part of the config (callers enforce guardrails first). */
export function saveConfig(ctx, patch) {
  const next = { ...cfg, ...patch, rules: { ...cfg.rules, ...(patch.rules || {}) } };
  ctx.setSetting("config", next);
  cfg = next;
  for (const fn of listeners) fn(cfg);
  return cfg;
}
