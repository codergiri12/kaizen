import { getDb } from "./db.js";
import { emit } from "./events.js";
import { now, nextMidnight, weekStart } from "./time.js";

// Asymmetric friction, reusable by any module:
//   tightening = instant (modules just do it),
//   loosening  = a reason + a 1 hour wait (cancellable) + max 2 per week.
// Temporary kinds (pause) switch back at the next local midnight after they go active.
import fs from "node:fs";
// Guardrail numbers come from src/defaults.json (shipped config), never from code.
const G = JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8")).guardrails;
export const WAIT_MS = G.waitMinutes * 60 * 1000;
export const WEEKLY_LIMIT = G.weeklyLimit;
const DAY = 24 * WAIT_MS;
const TEMPORARY = new Set(G.temporaryKinds);
// Kinds with their own wait. Uninstall has a week to cool off and doesn't use a weekly slot.
const KIND_WAIT = { uninstall: G.uninstallWaitDays * DAY };
const NO_WEEKLY_LIMIT = new Set(G.noWeeklyLimitKinds);
export const waitFor = (kind) => KIND_WAIT[kind] ?? WAIT_MS;

const handlers = new Map(); // module -> { apply(row), revert(row) }
export function register(module, h) { handlers.set(module, h); }

const parse = (r) => r && { ...r, meta: JSON.parse(r.meta || "{}") };

export class LoosenError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function usedThisWeek() {
  return getDb().prepare(`SELECT COUNT(*) AS n FROM loosens
                          WHERE requested_at >= ? AND status NOT IN ('cancelled') AND kind NOT IN ('uninstall')`).get(weekStart()).n;
}

export function request({ module, kind, target, reason, meta = {} }) {
  if (!reason || String(reason).trim().length < 3) throw new LoosenError("reason", "Write a short reason first.");
  const open = getDb().prepare(`SELECT * FROM loosens WHERE module = ? AND kind = ? AND target = ?
                                AND status IN ('pending','active')`).get(module, kind, target);
  if (open) return parse(open);
  if (!NO_WEEKLY_LIMIT.has(kind) && usedThisWeek() >= WEEKLY_LIMIT) throw new LoosenError("limit", `You've used ${WEEKLY_LIMIT} of ${WEEKLY_LIMIT} loosens this week. More open on Monday.`);
  const t = now();
  const r = getDb().prepare(`INSERT INTO loosens (module, kind, target, reason, meta, requested_at, effective_at, status)
                             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`)
    .run(module, kind, target, String(reason).trim(), JSON.stringify(meta), t, t + waitFor(kind));
  const row = get(Number(r.lastInsertRowid));
  emit(module, "loosen.requested", { id: row.id, kind, target });
  return row;
}

export function get(id) { return parse(getDb().prepare("SELECT * FROM loosens WHERE id = ?").get(id)); }

export function list({ module, statuses = ["pending", "active"] } = {}) {
  const q = `SELECT * FROM loosens WHERE status IN (${statuses.map(() => "?").join(",")})` + (module ? " AND module = ?" : "") + " ORDER BY id DESC";
  return getDb().prepare(q).all(...statuses, ...(module ? [module] : [])).map(parse);
}

/** Mark an approved one-time loosen as used (e.g. the uninstall), so it can't be used twice. Owner of the loosens table. */
export function markUsed(id) {
  getDb().prepare("UPDATE loosens SET meta = json_set(meta, '$.used', 1) WHERE id = ?").run(id);
  return get(id);
}
/** Cancel a pending loosen (earns the "stayed focused" event), or end an active pause early. */
export function cancel(id) {
  const row = get(id);
  if (!row) throw new LoosenError("missing", "No such request.");
  if (["done", "cancelled", "ended", "expired"].includes(row.status)) throw new LoosenError("over", row.status === "done" ? "Too late: that change already applied." : "That request is already closed.");
  if (row.status === "pending") {
    getDb().prepare("UPDATE loosens SET status = 'cancelled' WHERE id = ?").run(id);
    emit(row.module, "loosen.cancelled", { id, kind: row.kind, target: row.target });
  } else if (row.status === "active") {
    getDb().prepare("UPDATE loosens SET status = 'ended', expires_at = ? WHERE id = ?").run(now(), id);
    handlers.get(row.module)?.revert?.(row);
    emit(row.module, "loosen.ended", { id, kind: row.kind, target: row.target });
  }
  return get(id);
}

/** Move pending → active/done and active → expired. Called by the scheduler and before reads. */
export function tick() {
  const t = now();
  let changed = false;
  for (const row of getDb().prepare("SELECT * FROM loosens WHERE status = 'pending' AND effective_at <= ?").all(t).map(parse)) {
    const temp = TEMPORARY.has(row.kind);
    const expires = temp ? nextMidnight(row.effective_at) : null;
    if (temp && expires <= t) { // computer was asleep past midnight: it would already be over
      getDb().prepare("UPDATE loosens SET status = 'expired', expires_at = ? WHERE id = ?").run(expires, row.id);
      changed = true; continue;
    }
    getDb().prepare("UPDATE loosens SET status = ?, expires_at = ? WHERE id = ?").run(temp ? "active" : "done", expires, row.id);
    handlers.get(row.module)?.apply?.({ ...row, expires_at: expires });
    emit(row.module, "loosen.applied", { id: row.id, kind: row.kind, target: row.target });
    changed = true;
  }
  for (const row of getDb().prepare("SELECT * FROM loosens WHERE status = 'active' AND expires_at <= ?").all(t).map(parse)) {
    getDb().prepare("UPDATE loosens SET status = 'expired' WHERE id = ?").run(row.id);
    handlers.get(row.module)?.revert?.(row);
    emit(row.module, "loosen.expired", { id: row.id, kind: row.kind, target: row.target });
    changed = true;
  }
  return changed;
}
