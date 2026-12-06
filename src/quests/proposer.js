// Quest proposer ( R-J): new habits and newly opened levels get quests PROPOSED, so they're never
// forgotten. A pub/sub subscriber ("quest-proposer") on habit.added and level.opened. The recipe is data
// (data/quests/templates.json); code only fills it from the habit's own settings (schedule, measure, name). Proposals wait as
// PENDING for approve → the quest joins the pack (table quest_defs) and is dealt like the others; reject → gone.
// Never for a habit a quest already covers, a locked habit (its level.opened proposes later) or a too-small habit (Balance
// quests.proposer.skipGain). One proposal per habit + template (unique key): idempotent.
import fs from "node:fs";
import { getDb, tx } from "../db.js";
import { localDate, now } from "../time.js";
import * as E from "../events.js";
import * as B from "../balance/index.js";
import * as H from "../habits.js";
import { ladderRules } from "../ladder.js";
import * as Q from "./engine.js";
import { validate, DIR } from "./pack.js";

const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });
const templates = () => { try { return JSON.parse(fs.readFileSync(new URL("templates.json", DIR), "utf8")).templates || []; } catch { return []; } };
const parse = (r) => r && ({ ...r, def: JSON.parse(r.def) });

/** Every habit a goal reads (module + key/chain), also inside same-day ("all") goals. */
const habitsOf = (g) => [g?.params, ...(g?.params?.of || []).map((c) => c.params)].filter((p) => p?.module && p?.habit);
/** Is this habit already covered by a quest in the pack or a pending/approved proposal? (any step of its chain counts) */
function covered(h) {
  const chainOf = new Map(H.list(h.module, { all: true }).map((x) => [x.key, x.chain || x.key]));
  const mine = h.chain || h.key;
  const goals = [...Q.defs().map((d) => d.goal), ...getDb().prepare("SELECT def FROM quest_proposals WHERE status != 'rejected'").all().map((r) => JSON.parse(r.def).goal)];
  return goals.some((g) => habitsOf(g).some((p) => p.module === h.module && (p.habit === mine || p.habit === h.key || chainOf.get(p.habit) === mine)));
}
const dueWeekend = (h) => { const s = h.schedule || { type: "daily" }; return s.type === "daily" || (s.type === "days" && s.days.includes(0) && s.days.includes(6)); };
function matches(t, h) {
  const w = t.when || {}, type = h.schedule?.type || "daily";
  if (w.schedule && !w.schedule.includes(type)) return false;
  if (w.weekend && !dueWeekend(h)) return false;
  if (w.measured && !h.spec?.measure) return false;
  return true;
}
/** Build one quest def from a template for a habit (numbers from the habit's own settings). */
function build(t, h) {
  const key = h.chain || h.key, m = h.spec?.measure, { outcomes, target, ...g } = t.goal;
  const tgt = typeof target === "object" ? Math.round((m?.full || 0) * (target.full || 1)) : target;
  const title = t.title.replaceAll("{habit}", h.title).replaceAll("{target}", String(tgt)).replaceAll("{unit}", m?.unit || "");
  return { id: `p-${h.module}-${key}-${t.id}`, group: t.group, title, effort: t.effort, discipline: h.module,
    goal: { ...g, params: { module: h.module, habit: key, ...(outcomes ? { outcomes } : {}) }, target: tgt }, proposedFor: { habitId: h.id, template: t.id } };
}

/** Propose quests for one habit (no-op if covered, locked, too small, or already proposed). Returns the new proposals. */
export function proposeFor(h, today = localDate()) {
  if (!h || !h.active || !H.unlocked(h, today) || (B.get("quests.proposer.skipGain") || []).includes(h.gain) || covered(h)) return [];
  const out = [];
  for (const t of templates().filter((x) => matches(x, h))) {
    const def = build(t, h);
    if (validate(def).length) continue;
    const r = getDb().prepare("INSERT OR IGNORE INTO quest_proposals (key, habit_id, def, created_at) VALUES (?, ?, ?, ?)").run(def.id, h.id, JSON.stringify(def), now());
    if (!r.changes) continue;
    out.push(def);
    E.emit("quests", "quest.proposed", { proposalId: Number(r.lastInsertRowid), habitId: h.id, habit: h.title, defId: def.id, title: def.title });
  }
  return out;
}

/** Pending proposals (newest first), with their habit's name. */
export const pending = () => getDb().prepare("SELECT p.*, h.title AS habit FROM quest_proposals p LEFT JOIN habits h ON h.id = p.habit_id WHERE p.status = 'pending' ORDER BY p.id").all().map(parse);

/** Approve a proposal: the quest joins the pack (dealt from the next deal day / week). */
export function approve(id) {
  const res = tx(() => {
    const p = parse(getDb().prepare("SELECT * FROM quest_proposals WHERE id = ?").get(Number(id)));
    if (!p || p.status !== "pending") throw err("No such pending proposal.", "missing");
    const { proposedFor, ...def } = p.def;
    getDb().prepare("INSERT OR IGNORE INTO quest_defs (id, def, source, created_at) VALUES (?, ?, 'proposer', ?)").run(def.id, JSON.stringify(def), now());
    getDb().prepare("UPDATE quest_proposals SET status = 'approved', decided_at = ? WHERE id = ?").run(now(), p.id);
    E.emit("quests", "quest.approved", { proposalId: p.id, defId: def.id, title: def.title });
    return { ok: true, defId: def.id };
  });
  Q.reload();
  return res;
}
/** Dismiss a proposal. */
export function reject(id) {
  return tx(() => {
    const p = getDb().prepare("SELECT * FROM quest_proposals WHERE id = ?").get(Number(id));
    if (!p || p.status !== "pending") throw err("No such pending proposal.", "missing");
    getDb().prepare("UPDATE quest_proposals SET status = 'rejected', decided_at = ? WHERE id = ?").run(now(), p.id);
    E.emit("quests", "quest.rejected", { proposalId: p.id });
    return { ok: true };
  });
}

function apply(ev) {
  if (ev.type === "habit.added") proposeFor(H.get(ev.payload.habitId));
  if (ev.type === "level.opened") {
    const mods = ladderRules().pools?.[ev.payload.pool] || [], day = ev.payload.from > localDate() ? ev.payload.from : localDate();
    for (const h of H.list().filter((x) => mods.includes(x.module) && x.level === ev.payload.level)) proposeFor(h, day);
  }
}
export function wire() { E.subscribe("quest-proposer", ["habit.added", "level.opened"], { apply }); }
