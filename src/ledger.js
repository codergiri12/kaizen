import { getDb, setting, setSetting } from "./db.js";
import * as B from "./balance/index.js";
import { emit, on } from "./events.js";
import { localDate, now } from "./time.js";

// Rank-point cost of each way around a block, scaled by how much it opens up.
// PROPOSED values: the player confirms or changes them (dashboard → Rank costs). Until Season 1
// the ledger only records; P1's daily match subtracts it from the day's RP.
// Starting a timed site (e.g. YouTube −60) is NOT here: each timed site carries its own start cost (Focus → timed sites).
import fs from "node:fs";
// RP costs come from the Balance module (src/balance → costs); labels are plain config (src/defaults.json → costLabels).
const D = JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8"));
export const DEFAULT_COSTS = B.defaults().costs;
export const COST_LABELS = D.costLabels;

export function costs() { return B.get("costs"); }
export function costsConfirmed() { return !!setting("core", "rp_costs_confirmed", false); }
export function setCosts(next) {
  const clean = {};
  for (const k of Object.keys(DEFAULT_COSTS)) if (next[k] !== undefined) clean[k] = Math.max(0, Math.round(Number(next[k]) || 0));
  // Dashboard → Rank costs: written through the Balance module (logged). Kept as before: the dashboard editor may lower too.
  for (const [k, v] of Object.entries(clean)) B.set(`costs.${k}`, v, { reason: "dashboard: Rank costs", force: true });
  setSetting("core", "rp_costs_confirmed", true);
  return costs();
}

export function charge(module, kind, { units = 1, reason, ref = null } = {}) {
  const per = costs()[kind];
  if (per === undefined) throw new Error(`unknown cost kind ${kind}`);
  const amount = -Math.round(per * units);
  if (!amount) return null;
  const t = now();
  const r = getDb().prepare("INSERT INTO rp_ledger (ts, day, module, kind, amount, reason, ref) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(t, localDate(t), module, kind, amount, reason || COST_LABELS[kind] || kind, ref);
  emit(module, "rp.charged", { kind, amount, reason, ref });
  return { id: Number(r.lastInsertRowid), amount };
}

/** A charge whose amount is set by the thing being bought (e.g. a timed site's own start cost). */
export function chargeAmount(module, kind, rp, { reason, ref = null } = {}) {
  const amount = -Math.abs(Math.round(Number(rp) || 0));
  if (!amount) return null;
  const t = now();
  const r = getDb().prepare("INSERT INTO rp_ledger (ts, day, module, kind, amount, reason, ref) VALUES (?, ?, ?, ?, ?, ?, ?)").run(t, localDate(t), module, kind, amount, reason || kind, ref);
  emit(module, "rp.charged", { kind, amount, reason, ref });
  return { id: Number(r.lastInsertRowid), amount };
}

export function day(d = localDate()) {
  const items = getDb().prepare("SELECT * FROM rp_ledger WHERE day = ? ORDER BY id DESC").all(d);
  return { day: d, total: items.reduce((s, i) => s + i.amount, 0), items };
}
export function recent(limit = 50) { return getDb().prepare("SELECT * FROM rp_ledger ORDER BY id DESC LIMIT ?").all(limit); }

// Every applied loosen costs RP by kind (cancelling during the wait costs nothing).
let wired = false;
export function wire() {
  if (wired) return; wired = true;
  on("loosen.applied", (ev) => {
    if (DEFAULT_COSTS[ev.payload.kind] !== undefined) charge(ev.module, ev.payload.kind, { reason: `${COST_LABELS[ev.payload.kind]}: ${ev.payload.target}`, ref: `loosen:${ev.payload.id}` });
  });
}
export function _unwire() { wired = false; }
