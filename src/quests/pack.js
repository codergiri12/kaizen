// Quest definitions (): load + validate the pack = data files (data/quests/*.json) + quests the player approved
// from the quest proposer (table quest_defs). Also the small pure helpers every part of the engine shares: a quest's bucket
// (its Discipline, or "general"), its reward (own, else by effort from Balance), and whether it can still be finished.
// Nothing here names a quest, habit or Discipline: they're all data.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../db.js";
import * as B from "../balance/index.js";
import { itemDefs, KINDS, effectsOf } from "../effects.js";
import { METRICS, MODES, dayCounts, blockOf } from "./metrics.js";
import { moduleDirJson } from "../module-files.js";

export const DIR = new URL("../../data/quests/", import.meta.url);
/** The groups the engine knows how to run (each has its own spawning rule in engine.js). */
export const GROUPS = ["season", "mega", "rescue", "event"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const pad = (n) => String(n).padStart(2, "0");
export const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);

function goalProblems(g, at = "goal") {
  const p = [];
  if (!METRICS[g?.metric]) p.push(`${at}: unknown metric "${g?.metric}"`);
  if (g?.metric === "all") {
    if (!Array.isArray(g.params?.of) || !g.params.of.length) p.push(`${at}: "all" needs params.of (conditions)`);
    else g.params.of.forEach((c, i) => { if (!METRICS[c?.metric] || c.metric === "all") p.push(`${at}.of[${i}]: unknown metric "${c?.metric}"`); });
  }
  return p;
}
/** Check one quest def; returns problems (an invalid def is refused at load, never half-run). */
export function validate(q) {
  const p = [], g = q.goal;
  if (!q.id || !q.title) p.push("needs id and title");
  if (!GROUPS.includes(q.group)) p.push(`group must be one of ${GROUPS.join(", ")}`);
  p.push(...goalProblems(g));
  if (!MODES.includes(g?.mode)) p.push(`mode must be one of ${MODES.join(", ")}`);
  if (!(g?.target > 0)) p.push("goal.target must be > 0");
  if (g?.per && !["weekend", "week"].includes(g.per)) p.push('goal.per must be "weekend" or "week"');
  if (g?.span != null && !(Number.isInteger(g.span) && g.span > 0)) p.push("goal.span must be a whole number of days");
  if (g?.per && g?.span) p.push("goal.per and goal.span can't be combined");
  if (g?.days && (!Array.isArray(g.days) || !g.days.length || g.days.some((d) => !DAYS.includes(d)))) p.push(`goal.days must list ${DAYS.join("/")}`);
  if (q.effort != null && !(Number.isInteger(q.effort) && q.effort >= 1 && q.effort <= 5)) p.push("effort must be 1–5");
  if (!q.reward && q.effort == null) p.push("needs a reward or an effort (reward by effort)");
  if (q.show != null && !(q.show.divide > 0)) p.push("show.divide must be > 0");
  if (q.lasts != null && q.lasts !== "season" && !(Number.isInteger(q.lasts) && q.lasts > 0)) p.push('lasts must be "season" or a number of days');
  // F32: quests pay XP by effort; a reward field is history only (its items are never paid), so it is not checked.
  return p;
}
export function validateEvent(e, quests) {
  const p = [];
  if (!e.id || !e.title) p.push("needs id and title");
  if (!["weekend", "week"].includes(e.length) && !(e.length > 0)) p.push("length must be weekend, week or a number of days");
  if (e.quest && !quests.has(e.quest)) p.push(`unknown quest ${e.quest}`);
  for (const f of effectsOf(e)) if (!KINDS.includes(f.kind)) p.push(`unknown effect "${f.kind}" (algorithms: src/effects.js)`);
  return p;
}

const approved = () => { try { return getDb().prepare("SELECT def FROM quest_defs ORDER BY created_at").all().map((r) => JSON.parse(r.def)); } catch { return []; } };
/** Load every pack (or one given pack, for tests) + approved proposals. Invalid defs are refused loudly, never half-run. */
export function load(pack = null) {
  // the core packs (data/quests/*.json) + each installed module's own (modules/<id>/quests/*.json)
  const packs = pack ? [pack] : [...(fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "templates.json").sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIR.pathname, f), "utf8"))) : []), ...moduleDirJson("quests").map(({ file }) => JSON.parse(fs.readFileSync(file, "utf8")))];
  const out = { quests: new Map(), events: new Map() };
  const add = (q, from) => { const bad = validate(q); if (bad.length) console.error(`[quests] REFUSED ${q.id} (${from}): ${bad.join("; ")}`); else out.quests.set(q.id, q); };
  for (const pk of packs) for (const q of pk.quests || []) add(q, "pack");
  for (const q of approved()) add(q, "approved");
  for (const pk of packs) for (const e of pk.events || []) {
    const bad = validateEvent(e, out.quests);
    if (bad.length) console.error(`[quests] REFUSED event ${e.id}: ${bad.join("; ")}`); else out.events.set(e.id, e);
  }
  return out;
}

/** A quest's bucket for the per-Discipline cap: its own `discipline`, else the module its goal reads, else "general". */
export const disciplineOf = (q) => q.discipline ?? q.goal?.params?.module ?? q.goal?.params?.of?.find((c) => c.params?.module)?.params.module ?? "general";
/** An event's Discipline (for the share-weighted planner): its own `discipline`, else "general". */
export const eventDiscipline = (e) => e.discipline ?? "general";
/** A quest's own reward field (history only since F32: quests pay XP by effort through economy.xp.sources, never RP/items). */
export const rewardOf = (q) => q.reward ?? {};
/** Days of its goal a quest needs at least: its own `minDays`, else a count / run of N needs N, else 1. */
export const needDays = (q) => q.minDays ?? (["count", "run"].includes(q.goal?.mode) && !q.goal?.per ? q.goal.target : 1);
/** Can the quest still be finished between `from` and `end`? Counted on the days its goal counts; a per-block goal needs a whole block. */
export function fits(q, from, end) {
  const g = q.goal || {};
  if (g.per) {
    for (let d = from; d <= end; d = addDays(d, 1)) {
      if (blockOf(g.per, d) !== d) continue;                                  // a block starts here (Saturday / Monday)
      const last = addDays(d, g.per === "weekend" ? 1 : 6);
      if (last > end) break;
      let n = 0; for (let x = d; x <= last; x = addDays(x, 1)) if (dayCounts(g, x)) n++;
      const need = q.minDays ?? (["count", "run"].includes(g.mode) ? g.target : 1);
      if (n >= need) return true;                                             // this whole block has enough counting days
    }
    return false;
  }
  let n = 0; for (let d = from; d <= end; d = addDays(d, 1)) if (dayCounts(g, d)) n++;
  return n >= needDays(q);
}
/** When a quest dealt on `day` ends: its own `lasts`, else the group's config `lasts` ("season" or N days); never past season end. */
export function endOf(q, day, seasonEnd, cfgLasts = "season") {
  const lasts = q.lasts ?? cfgLasts ?? "season";
  if (lasts === "season") return seasonEnd;
  const e = addDays(day, Number(lasts) - 1);
  return e < seasonEnd ? e : seasonEnd;
}
