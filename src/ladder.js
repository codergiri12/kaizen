// Kaizen 2.0 ladder: levels per pool (e.g. "life" = Body + Mind + Home). Its rules come from the Balance module (src/balance → ladder).
import fs from "node:fs";
import { cached, getDb, setting } from "./db.js";
import * as B from "./balance/index.js";

export const ladderRules = () => B.get("ladder");
/** Pool id a module belongs to (null = scored on its own). */
export const poolOf = (module) => Object.entries(ladderRules().pools || {}).find(([, ms]) => ms.includes(module))?.[0] || null;
/** Level of a pool on a day: the latest level whose start is on or before that day (1 if none yet). */
const levelRows = cached(() => getDb().prepare("SELECT pool, level, from_day FROM ladder_levels").all());
export function levelOn(pool, day) {
  if (!pool) return 1;
  return Math.max(1, ...levelRows().filter((r) => r.pool === pool && r.from_day <= day).map((r) => r.level));
}
export function levelStart(pool, level) {
  return getDb().prepare("SELECT from_day FROM ladder_levels WHERE pool = ? AND level = ?").get(pool, level)?.from_day || null;
}
export function setLevel(pool, level, fromDay) {
  getDb().prepare("INSERT OR IGNORE INTO ladder_levels (pool, level, from_day) VALUES (?, ?, ?)").run(pool, level, fromDay);
}
