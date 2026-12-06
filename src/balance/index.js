// Balance system module (KAIZEN-2 F25): the ONE owner of every balancing number in Kaizen.
// defaults.json (shipped) + the user's edits (settings core/balance) → get(path). Changes go through set(), are logged in
// balance_log, and anything that makes the game EASIER (per meta.json) needs the guardrail path (force: true from it).
import fs from "node:fs";
import { getDb, setting, setSetting, cached } from "../db.js";
import { moduleJson } from "../module-files.js";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./${f}`, import.meta.url), "utf8"));
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
/** Deep merge: objects merge key by key, arrays and numbers are replaced whole. */
function merge(a, b) { if (!isObj(a) || !isObj(b)) return b === undefined ? a : b; const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = merge(a[k], v); return o; }
const clone = (x) => JSON.parse(JSON.stringify(x));
const at = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
function put(obj, path, value) { const ks = path.split("."), o = ks.slice(0, -1).reduce((x, k) => (x[k] = isObj(x[k]) ? x[k] : {}), obj); o[ks.at(-1)] = value; return obj; }
// Shipped defaults = the core's + each installed module's balance.json (its numbers; "_append" adds to a core list, e.g. a gate).
const DEF = moduleJson("balance.json").reduce((d, { data }) => {
  const { _append = {}, ...rest } = data; let o = merge(d, rest);
  for (const [p, add] of Object.entries(_append)) o = put(o, p, [...new Set([...(at(o, p) || []), ...add])]);
  return o;
}, read("defaults.json"));
// Harsher-direction rules: each module's own (balance-meta.json) are checked before the core's.
const META = (() => { const m = read("meta.json"); return { ...m, rules: [...moduleJson("balance-meta.json").flatMap(({ data }) => data.rules || []), ...m.rules] }; })();

const table = () => getDb().exec(`CREATE TABLE IF NOT EXISTS balance_log (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, path TEXT NOT NULL,
  before TEXT, after TEXT, reason TEXT, direction TEXT NOT NULL)`);

/** Older settings that predate this module (read here only, folded in by migrateOld()). */
function legacy() {
  const o = {}, m = setting("core", "match_rules", null), l = setting("core", "ladder_rules", null), c = setting("core", "rp_costs", null);
  if (m) { const { resets, ...rest } = m; o.match = rest; if (resets) o.rank = { resets }; }
  if (l) o.ladder = l;
  if (c) o.costs = c;
  return o;
}
/** Everything: shipped defaults ← older settings ← your edits (core/balance). New default keys appear automatically.
 * Merged ONCE and reused until a setting changes (it was rebuilt + deep-copied on every get: ~half of a page's time with a
 * few months of history, ). Callers always get their own copy of what they asked for, so nobody can change the cache. */
const merged = cached(() => merge(merge(clone(DEF), legacy()), setting("core", "balance", {}) || {}));
export const all = () => clone(merged());
/** One number or group, e.g. get("rank.resets"), get("match.gates"), get("quests.deal.season"). */
export function get(path, fallback) { const v = at(merged(), path); return v === undefined ? fallback : v && typeof v === "object" ? clone(v) : v; }
export const defaults = () => clone(DEF);

/** Which way is harsher for a path, from meta.json ('up' | 'down' | 'more' | 'on' | 'ask'). */
export function rule(path) {
  const parts = path.split(".");
  const match = (pat) => { const p = pat.split("."); const go = (i, j) => { if (i === p.length) return j === parts.length;
    if (p[i] === "**") { for (let k = j; k <= parts.length; k++) if (go(i + 1, k)) return true; return false; }
    return j < parts.length && (p[i] === "*" || p[i] === parts[j]) && go(i + 1, j + 1); }; return go(0, 0); };
  return (META.rules.find(([pat]) => match(pat)) || [null, "ask"])[1];
}
/** "harsher" | "easier" | "same" | "ask" for a change of one value (numbers, lists and switches; objects compare leaf by leaf). */
export function direction(path, before, after) {
  if (JSON.stringify(before) === JSON.stringify(after)) return "same";
  if (isObj(before) || isObj(after)) {
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    const ds = [...keys].map((k) => direction(`${path}.${k}`, before?.[k], after?.[k])).filter((d) => d !== "same");
    return ds.includes("easier") ? "easier" : ds.includes("ask") ? "ask" : ds.length ? "harsher" : "same";
  }
  if (Array.isArray(before) && Array.isArray(after) && rule(path) !== "more") {
    const ds = after.map((v, i) => direction(`${path}.${i}`, before[i], v)).filter((d) => d !== "same");
    return ds.includes("easier") ? "easier" : ds.includes("ask") ? "ask" : ds.length ? "harsher" : "same";
  }
  const r = rule(path);
  if (r === "up") return after > before ? "harsher" : "easier";
  if (r === "down") return after < before ? "harsher" : "easier";
  if (r === "more") return (after || []).length > (before || []).length && (before || []).every((x) => (after || []).includes(x)) ? "harsher" : "easier";
  if (r === "on") return after ? "harsher" : "easier";
  return "ask";
}

/**
 * Change one number or group. Harsher → applied now. Easier → refused unless it comes from the guardrail path
 * (force: true after the wait). 'ask' (weights, shares) → applied only with force (the player's explicit call). Always logged.
 */
export function set(path, value, { reason = "", force = false } = {}) {
  table();
  const before = get(path), dir = direction(path, before, value);
  if (dir === "same") return { path, direction: dir, changed: false };
  if ((dir === "easier" || dir === "ask") && !force) {
    const e = new Error(dir === "easier" ? `${path}: this makes the game easier, so it goes through guardrails (reason + wait)` : `${path}: a weight/share call: only the player sets it (pass force with his OK)`);
    e.direction = dir; throw e;
  }
  const mine = setting("core", "balance", {}) || {};
  setSetting("core", "balance", put(mine, path, value));
  getDb().prepare("INSERT INTO balance_log (ts, path, before, after, reason, direction) VALUES (?, ?, ?, ?, ?, ?)")
    .run(Date.now(), path, JSON.stringify(before ?? null), JSON.stringify(value), reason, dir);
  return { path, direction: dir, changed: true, before, after: value };
}
/** The change log, newest first. */
export function history(limit = 100) { table(); return getDb().prepare("SELECT * FROM balance_log ORDER BY id DESC LIMIT ?").all(limit)
  .map((r) => ({ ...r, before: JSON.parse(r.before), after: JSON.parse(r.after) })); }
/** Version stamp: shipped version + number of changes made since. Seasons store it. */
export function version() { table(); return `${DEF.version}.${getDb().prepare("SELECT COUNT(*) AS n FROM balance_log").get().n}`; }

/** One-time move of the old scattered settings (core/match_rules, core/ladder_rules) into core/balance. */
export function migrateOld() {
  if (setting("core", "balance_migrated", false)) return false;
  setSetting("core", "balance", merge(legacy(), setting("core", "balance", {}) || {}));
  for (const k of ["match_rules", "ladder_rules", "rp_costs"]) if (setting("core", k, null) != null) setSetting("core", k, null);
  setSetting("core", "balance_migrated", true);
  return true;
}
