// Kaizen pub/sub. One durable event log in SQLite, like a tiny Kafka:
//  · Publishers only announce: emit() writes the event, ideally in the same transaction as the data it describes.
//    Every type is in src/event-catalog.json with ONE publisher; emit() refuses anything else.
//  · Subscribers declare in code: subscribe(name, types, { prepare?, apply, after? }). Each keeps its own place in
//    event_cursors (like a consumer offset). apply(ev) and the cursor move commit in ONE transaction → exactly once.
//    prepare(ev) is optional, runs before that transaction, may be async, and must be safe to repeat (no scoring writes).
//  · A failing handler rolls back, saves the error, retries with backoff, and pauses only that subscriber, in order:
//    it never jumps over an event. `after: [names]` = never handle event N before those subscribers have seen N.
//  · dispatch() runs right after emits (once started), on start/wake and every minute.
import fs from "node:fs";
import { getDb, tx } from "./db.js";
import { now } from "./time.js";
import { moduleJson } from "./module-files.js";

const CATALOG_FILE = new URL("./event-catalog.json", import.meta.url);
// The core's event types + each installed module's own (modules/<id>/events.json; a module may only publish as itself).
const BASE = (() => {
  const o = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"))).filter(([k]) => !k.startsWith("_")));
  for (const { id, data } of moduleJson("events.json")) for (const [k, v] of Object.entries(data)) {
    if (k.startsWith("_")) continue;
    // a bad module file never stops the app: the event is left out (the module's emit then fails loudly, its tests catch it)
    if (o[k]) { console.error(`[events] REFUSED "${k}" (modules/${id}/events.json): already in the catalog`); continue; }
    if (v.publisher !== id) { console.error(`[events] REFUSED "${k}" (modules/${id}/events.json): publisher must be "${id}" (= the folder name)`); continue; }
    o[k] = v;
  }
  return o;
})();
const CFG = JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8")).events;
let CATALOG = { ...BASE };
const subs = new Map();          // name → { name, types, prepare, apply, after, from }
const busy = new Set();          // subscribers being handled right now (async prepare in flight)
const listeners = new Map();     // legacy in-process listeners (on): best effort, same process only
const sources = new Map();       // external sources' health (another app a module reads): name → { error, at }
const faults = new Set();        // sandbox e2e only: subscribers forced to fail
let running = null, again = false, auto = false, scheduled = false;

/** Re-thrown for a handler that did part of its work: commit that part, keep the cursor, run the same event again. */
export const AGAIN = Symbol("again");

export const catalog = () => CATALOG;
export const typesWhere = (pred) => Object.entries(CATALOG).filter(([, v]) => pred(v)).map(([k]) => k);

/** Announce an event. opts.key = dedupe key (the same type + key is stored once). Returns the event (duplicate: true if it existed). */
export function emit(module, type, payload = {}, source = "auto", opts = {}) {
  const c = CATALOG[type];
  if (!c) throw new Error(`event "${type}" is not in the event catalog (src/event-catalog.json)`);
  if (c.publisher !== "*" && c.publisher !== module) throw new Error(`event "${type}" is published only by ${c.publisher}, not ${module}`);
  const ts = now(), key = opts.key == null ? null : String(opts.key), d = getDb();
  if (key != null) {
    const old = d.prepare("SELECT * FROM events WHERE type = ? AND key = ?").get(type, key);
    if (old) return { ...old, payload: JSON.parse(old.payload), duplicate: true };
  }
  const r = d.prepare("INSERT INTO events (ts, module, type, payload, source, key) VALUES (?, ?, ?, ?, ?, ?)").run(ts, module, type, JSON.stringify(payload), source, key);
  const ev = { id: Number(r.lastInsertRowid), ts, module, type, payload, source, key };
  for (const k of [type, "*"]) for (const fn of listeners.get(k) || []) { try { fn(ev); } catch (e) { console.error("[events]", type, e.message); } }
  if (auto && !scheduled) { scheduled = true; setImmediate(() => { scheduled = false; dispatch().catch((e) => console.error("[events] dispatch", e.message)); }); }
  return ev;
}

/** Declare a subscriber (in code, at startup). A new one starts at the newest event unless from: 0 (replay history). */
export function subscribe(name, types, { prepare = null, apply, after = [], from = null } = {}) {
  if (typeof apply !== "function") throw new Error(`subscriber ${name}: apply(ev) is required`);
  for (const t of types) if (!CATALOG[t]) throw new Error(`subscriber ${name}: "${t}" is not in the event catalog`);
  const start = from ?? (getDb().prepare("SELECT MAX(id) AS m FROM events").get().m || 0);
  getDb().prepare("INSERT OR IGNORE INTO event_cursors (subscriber, last_id, updated_at) VALUES (?, ?, ?)").run(name, start, now());
  subs.set(name, { name, types: [...types], prepare, apply, after: [...after] });
}

export const cursors = () => getDb().prepare("SELECT * FROM event_cursors ORDER BY subscriber").all();
const cursorOf = (name) => getDb().prepare("SELECT * FROM event_cursors WHERE subscriber = ?").get(name);
const backoff = (n) => Math.min(CFG.backoffMaxMs, CFG.backoffBaseMs * 2 ** Math.max(0, n - 1));
const isAsync = (f) => f?.constructor?.name === "AsyncFunction";

/** Subscribers in dependency order (after: … first). A cycle is a programming error. */
function ordered() {
  const out = [], seen = new Set(), stack = new Set();
  const visit = (s) => {
    if (seen.has(s.name)) return;
    if (stack.has(s.name)) throw new Error(`subscriber dependency cycle at ${s.name}`);
    stack.add(s.name);
    for (const a of s.after) if (subs.has(a)) visit(subs.get(a));
    stack.delete(s.name); seen.add(s.name); out.push(s);
  };
  for (const s of subs.values()) visit(s);
  return out;
}

function fail(s, ev, e) {
  const c = cursorOf(s.name), retries = (c?.retries || 0) + 1;
  // Everything before the stuck event was handled in order, so it has been "seen up to" ev.id − 1: subscribers that depend
  // on this one may go that far (no wider hold-up than needed); the stuck event itself is retried, never skipped.
  getDb().prepare("UPDATE event_cursors SET last_id = MAX(last_id, ?), last_error = ?, error_event = ?, retries = ?, next_try_at = ?, updated_at = ? WHERE subscriber = ?")
    .run(ev.id - 1, String(e?.message || e).slice(0, 500), ev.id, retries, now() + backoff(retries), now(), s.name);
  if (retries === 1 || retries % 10 === 0) console.error(`[events] ${s.name} failed on #${ev.id} ${ev.type} (try ${retries}): ${e?.message || e}`);
}

/** Handle one subscriber's waiting events. sync = no awaiting (async prepares are left for dispatch()). */
async function runSub(s, sync) {
  if (busy.has(s.name)) return;
  if (sync && isAsync(s.prepare)) return;
  const c = cursorOf(s.name); if (!c) return;
  if (c.last_error && c.next_try_at > now()) return;            // backing off after a failure
  // How far it may go: the newest event, and not past what its dependencies have seen.
  let cap = getDb().prepare("SELECT MAX(id) AS m FROM events").get().m || 0;
  for (const a of s.after) cap = Math.min(cap, cursorOf(a)?.last_id ?? 0);
  if (cap <= c.last_id) return;
  busy.add(s.name);
  try {
    const marks = s.types.map(() => "?").join(", ");
    const q = getDb().prepare(`SELECT * FROM events WHERE id > ? AND id <= ? AND type IN (${marks}) ORDER BY id LIMIT 200`);
    let from = c.last_id;
    for (;;) {
      const batch = q.all(from, cap, ...s.types);
      if (!batch.length) break;
      for (const row of batch) {
        const ev = { ...row, payload: JSON.parse(row.payload) };
        for (let step = 0; ; step++) {
          let data, out;
          try {
            data = s.prepare ? s.prepare(ev) : undefined;
            if (data && typeof data.then === "function") { if (sync) throw new Error("async prepare in a sync dispatch"); data = await data; }
            out = tx(() => {
              if (cursorOf(s.name).last_id >= ev.id) return "seen";   // another dispatch got here first
              if (faults.has(s.name)) throw new Error("sandbox fault switch is on");
              const r = s.apply(ev, data);
              if (r && typeof r.then === "function") throw new Error(`subscriber ${s.name}: apply must be synchronous (use prepare for async work)`);
              if (r === AGAIN) return AGAIN;
              getDb().prepare("UPDATE event_cursors SET last_id = ?, last_error = NULL, error_event = NULL, retries = 0, next_try_at = 0, updated_at = ? WHERE subscriber = ?").run(ev.id, now(), s.name);
              return "done";
            });
          } catch (e) { fail(s, ev, e); return; }
          if (out !== AGAIN) break;
          if (step > 1000) { fail(s, ev, new Error("handler asked to run again more than 1000 times")); return; }
        }
        from = ev.id;
      }
    }
    // Seen up to the cap: move past the events of types it doesn't listen to.
    getDb().prepare("UPDATE event_cursors SET last_id = ?, updated_at = ? WHERE subscriber = ? AND last_id < ? AND last_error IS NULL").run(cap, now(), s.name, cap);
  } finally { busy.delete(s.name); }
}

const maxId = () => getDb().prepare("SELECT MAX(id) AS m FROM events").get().m || 0;
const marks = () => cursors().map((c) => `${c.subscriber}:${c.last_id}:${c.retries}`).join("|");
async function round(sync) {
  for (const s of ordered()) await runSub(s, sync);
}

/** Deliver every waiting event to its subscribers. Concurrent calls share one run (and trigger one more pass). */
export function dispatch() {
  if (running) { again = true; return running; }
  running = (async () => {
    // Repeat while a pass produced new events or moved a cursor (a subscriber's follow-up events reach the others).
    try { for (let n = 0; n < 50; n++) { again = false; const before = `${maxId()}|${marks()}`; await round(false); if (!again && `${maxId()}|${marks()}` === before) break; } }
    finally { running = null; }
  })();
  return running;
}
/** The same, without awaiting (subscribers with an async prepare wait for dispatch()). For request handlers and tests. */
export function dispatchSync() {
  for (let n = 0; n < 50; n++) {
    const before = `${maxId()}|${marks()}`;
    for (const s of ordered()) { if (busy.has(s.name) || (isAsync(s.prepare))) continue; runSub(s, true); }
    if (`${maxId()}|${marks()}` === before) break;
  }
}

/** Dispatch on its own after every emit, and every minute (retries after backoff). */
export function start() {
  auto = true;
  getDb().prepare("UPDATE event_cursors SET next_try_at = 0 WHERE last_error IS NOT NULL").run();   // a (re)start retries everything now
  setInterval(() => dispatch().catch((e) => console.error("[events] dispatch", e.message)), CFG.retryEveryMs).unref();
  return dispatch();
}

/** External sources report reachability (other apps modules read); shown in the top bar with stuck subscribers. */
export function setSourceHealth(name, error = null) {
  if (error) { sources.set(name, { error: String(error), at: now() }); return; }
  if (!sources.delete(name)) return;
  // A source came back: whatever was waiting on it (e.g. Scoring needing another app's numbers) retries now, not after its backoff.
  getDb().prepare("UPDATE event_cursors SET next_try_at = 0 WHERE last_error IS NOT NULL").run();
  if (auto && !scheduled) { scheduled = true; setImmediate(() => { scheduled = false; dispatch().catch((e) => console.error("[events] dispatch", e.message)); }); }
}
export function health() {
  const stuck = getDb().prepare("SELECT c.*, e.type AS event_type FROM event_cursors c LEFT JOIN events e ON e.id = c.error_event WHERE c.last_error IS NOT NULL ORDER BY c.subscriber").all();
  const max = getDb().prepare("SELECT MAX(id) AS m FROM events").get().m || 0;
  const behind = cursors().filter((c) => subs.has(c.subscriber)).map((c) => ({ subscriber: c.subscriber, behind: max - c.last_id }));
  return { ok: !stuck.length && !sources.size, stuck, sources: [...sources].map(([name, v]) => ({ name, ...v })), behind };
}

/** Sandbox e2e: force a subscriber to fail (its events wait, in order) until switched off. */
export function setFault(name, on) { if (!process.env.KAIZEN_SANDBOX && !process.env.NODE_TEST_CONTEXT) throw new Error("fault switch is sandbox-only"); on ? faults.add(name) : faults.delete(name); }

// ---------- reading the log ----------
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
export function recent({ type, since = 0, limit = 100 } = {}) {
  const rows = type
    ? getDb().prepare("SELECT * FROM events WHERE type = ? AND ts >= ? ORDER BY id DESC LIMIT ?").all(type, since, limit)
    : getDb().prepare("SELECT * FROM events WHERE ts >= ? ORDER BY id DESC LIMIT ?").all(since, limit);
  return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) }));
}
export function count(type, since = 0) {
  return getDb().prepare("SELECT COUNT(*) AS n FROM events WHERE type = ? AND ts >= ?").get(type, since).n;
}

// ---------- tests ----------
export function _resetBus() { faults.clear(); subs.clear(); busy.clear(); listeners.clear(); sources.clear(); CATALOG = { ...BASE }; running = null; again = false; auto = false; scheduled = false; }
export function _catalog(extra) { CATALOG = { ...CATALOG, ...extra }; }
