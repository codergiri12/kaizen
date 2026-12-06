import { DatabaseSync } from "node:sqlite";
import { DB_FILE } from "./config.js";

// Core migrations. Append only — never edit a shipped one. Modules bring their own (scoped by module id).
const CORE = [
  `CREATE TABLE events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts INTEGER NOT NULL,
     module TEXT NOT NULL,
     type TEXT NOT NULL,
     payload TEXT NOT NULL DEFAULT '{}',
     source TEXT NOT NULL DEFAULT 'auto'      -- auto | log | ai | user
   );
   CREATE INDEX events_type ON events(type, ts);
   CREATE TABLE modules (
     id TEXT PRIMARY KEY, version TEXT, enabled INTEGER NOT NULL DEFAULT 1, manifest TEXT NOT NULL
   );
   CREATE TABLE settings (
     module TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (module, key)
   );
   CREATE TABLE loosens (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     module TEXT NOT NULL,
     kind TEXT NOT NULL,                      -- pause | exception | unprotect | raise_budget
     target TEXT NOT NULL,
     reason TEXT NOT NULL,
     meta TEXT NOT NULL DEFAULT '{}',
     requested_at INTEGER NOT NULL,
     effective_at INTEGER NOT NULL,
     expires_at INTEGER,                      -- set when a temporary loosen goes active
     status TEXT NOT NULL                     -- pending | active | done | expired | cancelled | ended
   );
   CREATE TABLE ai_cache (
     hash TEXT PRIMARY KEY, task TEXT NOT NULL, output TEXT NOT NULL, model TEXT NOT NULL, ts INTEGER NOT NULL
   );`,
  `-- Every bypass of a block costs rank points. P1's daily match adds these to the day's ΔRP.
   CREATE TABLE rp_ledger (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts INTEGER NOT NULL, day TEXT NOT NULL,
     module TEXT NOT NULL, kind TEXT NOT NULL,
     amount INTEGER NOT NULL,                 -- negative = loss
     reason TEXT NOT NULL, ref TEXT
   );
   CREATE INDEX rp_ledger_day ON rp_ledger(day);
   CREATE TABLE system_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, ts INTEGER NOT NULL);`,
  `-- Ranked history: permanent, append-only. A scored day is never rewritten; corrections are new adjustment rows.
   CREATE TABLE rank_seasons (
     n INTEGER PRIMARY KEY, name TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
     start_rp INTEGER NOT NULL, end_rp INTEGER, peak_rp INTEGER, reset_to_rp INTEGER,
     rules TEXT NOT NULL,                     -- JSON snapshot: tiers, shares, quest weights in force (old seasons render with their own rules)
     opened_at INTEGER NOT NULL, closed_at INTEGER
   );
   CREATE TABLE rank_days (
     date TEXT PRIMARY KEY, season INTEGER NOT NULL REFERENCES rank_seasons(n), day INTEGER NOT NULL,
     rp_before INTEGER NOT NULL, rp_after INTEGER NOT NULL, delta INTEGER NOT NULL,
     score INTEGER NOT NULL, expected INTEGER NOT NULL, result TEXT NOT NULL,
     rank_before TEXT NOT NULL, rank_after TEXT NOT NULL,
     items TEXT NOT NULL,                     -- JSON: every line of the day's receipt (module, kind, label, amount)
     scored_at INTEGER NOT NULL
   );
   CREATE INDEX rank_days_season ON rank_days(season, day);
   CREATE TRIGGER rank_days_immutable BEFORE UPDATE ON rank_days BEGIN SELECT RAISE(ABORT, 'scored days are permanent'); END;
   CREATE TRIGGER rank_days_nodelete BEFORE DELETE ON rank_days BEGIN SELECT RAISE(ABORT, 'scored days are permanent'); END;`,
  `-- the blocker Discipline is renamed focusMonk → Focus (module id focusmonk → focus). Move its saved rows.
   UPDATE _migrations SET scope = 'focus' WHERE scope = 'focusmonk';
   UPDATE settings SET module = 'focus' WHERE module = 'focusmonk';
   UPDATE loosens SET module = 'focus' WHERE module = 'focusmonk';
   UPDATE rp_ledger SET module = 'focus' WHERE module = 'focusmonk';
   UPDATE events SET module = 'focus' WHERE module = 'focusmonk';
   DELETE FROM modules WHERE id = 'focusmonk';`,
  `-- Habits: data, not code. Body, Mind and Home are thin Disciplines on top of these tables.
   CREATE TABLE habits (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     module TEXT NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL, area TEXT,
     kind TEXT NOT NULL,                 -- forcing | soft | bonus
     soft_x INTEGER,                     -- soft: the X-th missed due day in a row is a bad day (rolling)
     schedule TEXT NOT NULL,             -- JSON: {"type":"daily"} | {"type":"days","days":[0..6]}
     time TEXT,                          -- "06:30" (shown on the Day timetable), optional
     gain TEXT, miss TEXT,               -- level weights (tiny…huge); NULL = waiting for the player's weights → scores 0
     active INTEGER NOT NULL DEFAULT 1, created_day TEXT NOT NULL, created_at INTEGER NOT NULL,
     UNIQUE (module, key)
   );
   CREATE TABLE habit_logs (
     habit_id INTEGER NOT NULL REFERENCES habits(id), day TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL,
     PRIMARY KEY (habit_id, day)
   );`,
  `-- Check-in lock: a habit with a time + lock can only be ticked TODAY, up to time + lock minutes (no backfill).
   ALTER TABLE habits ADD COLUMN lock_minutes INTEGER;
   UPDATE habits SET lock_minutes = 30 WHERE module = 'body' AND key = 'early-wake';`,
  `-- Achievements earned from REAL data. "epoch" = where counting started: the test season (Dec 2026), then Season 1 (fresh).
   CREATE TABLE achievements_earned (
     epoch TEXT NOT NULL, discipline TEXT NOT NULL, key TEXT NOT NULL, earned_on TEXT NOT NULL,
     PRIMARY KEY (epoch, discipline, key)
   );
   UPDATE rank_seasons SET name = 'Test season' WHERE n = 0;`,
  `-- Kaizen 2.0: levelled habits with Over / Full / Min / Zero. See.
   ALTER TABLE habits ADD COLUMN level INTEGER NOT NULL DEFAULT 1;   -- the ladder level this rung unlocks at
   ALTER TABLE habits ADD COLUMN chain TEXT;                         -- stepping family (Wake 6:30 → 6:00 → 5:30 share a chain)
   ALTER TABLE habits ADD COLUMN spec TEXT;                          -- JSON: { full, min: [options], over, measure, taster, fade }
   UPDATE habits SET chain = key WHERE chain IS NULL;
   ALTER TABLE habit_logs ADD COLUMN outcome TEXT NOT NULL DEFAULT 'full';   -- min | full | over | taster
   ALTER TABLE habit_logs ADD COLUMN value REAL;                             -- measured number (litres, kg, reps)
   CREATE TABLE ladder_levels (pool TEXT NOT NULL, level INTEGER NOT NULL, from_day TEXT NOT NULL, PRIMARY KEY (pool, level));`,
  `-- Kaizen 2.0 F12: reminders and to-dos (not habits: never scored). One-time (on) or recurring (schedule, same shapes as habits).
   CREATE TABLE reminders (
     id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, note TEXT, module TEXT,
     schedule TEXT, on_day TEXT, time TEXT, notify INTEGER NOT NULL DEFAULT 1,
     active INTEGER NOT NULL DEFAULT 1, created_day TEXT NOT NULL, created_at INTEGER NOT NULL
   );
   CREATE TABLE reminder_done (reminder_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (reminder_id, day));
   CREATE TABLE notified (kind TEXT NOT NULL, ref TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (kind, ref, day));`,
  `-- Pub/sub: events can carry a dedupe key (one day.ended per day); each subscriber keeps its own place
   -- (like a Kafka consumer offset), moved in the same transaction as its work.
   ALTER TABLE events ADD COLUMN key TEXT;
   CREATE UNIQUE INDEX events_type_key ON events(type, key) WHERE key IS NOT NULL;
   CREATE TABLE event_cursors (
     subscriber TEXT PRIMARY KEY, last_id INTEGER NOT NULL DEFAULT 0, last_error TEXT, error_event INTEGER,
     retries INTEGER NOT NULL DEFAULT 0, next_try_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER
   );`,
  `-- Pub/sub: the last outcome Habits announced per habit and day (habit.changed only fires when it really changes).
   CREATE TABLE habit_published (habit_id INTEGER NOT NULL, day TEXT NOT NULL, outcome TEXT NOT NULL, value REAL, PRIMARY KEY (habit_id, day));`,
  `-- F29 quests + F28 reward items. Quest definitions are data (data/quests/*.json); these are the runtime state.
   CREATE TABLE quest_instances (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     key TEXT NOT NULL UNIQUE,              -- one per slot: season:<n>:<def> · mega:<monday> · rescue:<day> · event:<gameEventId>
     def_id TEXT NOT NULL, grp TEXT NOT NULL, title TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'active', -- active | done | expired
     start TEXT NOT NULL, end TEXT NOT NULL, season INTEGER NOT NULL,
     params TEXT NOT NULL DEFAULT '{}', def TEXT NOT NULL, progress TEXT NOT NULL DEFAULT '{}',
     created_at INTEGER NOT NULL, resolved_at INTEGER, seen INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX quest_instances_status ON quest_instances(status);
   CREATE TABLE reward_ledger (
     id INTEGER PRIMARY KEY AUTOINCREMENT, quest_id INTEGER NOT NULL UNIQUE, day TEXT NOT NULL, season INTEGER NOT NULL,
     rp INTEGER NOT NULL DEFAULT 0, items TEXT NOT NULL DEFAULT '{}', title TEXT NOT NULL, created_at INTEGER NOT NULL
   );
   CREATE TABLE inventory (item TEXT PRIMARY KEY, qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0));
   CREATE TABLE item_uses (
     id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT NOT NULL, day TEXT NOT NULL, habit_id INTEGER,
     used_at INTEGER NOT NULL, returned_at INTEGER
   );
   CREATE INDEX item_uses_day ON item_uses(day);
   CREATE TABLE game_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT, season INTEGER NOT NULL, def_id TEXT NOT NULL, title TEXT NOT NULL,
     start TEXT NOT NULL, end TEXT NOT NULL, def TEXT NOT NULL, UNIQUE (season, def_id)
   );`,
  `-- Quests v2 (2 Dec): the quest proposer's proposals and the quests the player approved from them.
   CREATE TABLE quest_proposals (
     id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, habit_id INTEGER, def TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
     created_at INTEGER NOT NULL, decided_at INTEGER
   );
   CREATE TABLE quest_defs (id TEXT PRIMARY KEY, def TEXT NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL);`,
  `-- F32 rewards economy (3 Dec): one wallet ledger (XP · coins · gems), season pass claims, drops,
   -- shop purchases, notices for the next app open, and an amount on item uses (shield %).
   CREATE TABLE wallet_ledger (
     id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL, season INTEGER NOT NULL,
     cur TEXT NOT NULL, amount INTEGER NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL, note TEXT,
     UNIQUE (cur, ref)
   );
   CREATE INDEX wallet_ledger_cur ON wallet_ledger(cur, season);
   CREATE TABLE pass_claims (season INTEGER NOT NULL, level INTEGER NOT NULL, give TEXT NOT NULL, claimed_at INTEGER NOT NULL, PRIMARY KEY (season, level));
   CREATE TABLE drops (
     id INTEGER PRIMARY KEY AUTOINCREMENT, season INTEGER NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL UNIQUE,
     min TEXT, rarity TEXT, prize TEXT, created_at INTEGER NOT NULL, opened_at INTEGER
   );
   CREATE TABLE shop_buys (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL, season INTEGER NOT NULL, offer TEXT NOT NULL, price TEXT NOT NULL);
   CREATE TABLE economy_notices (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL, seen_at INTEGER);
   ALTER TABLE item_uses ADD COLUMN amount INTEGER NOT NULL DEFAULT 1;`,
  `-- Edits count from the day they're made: a habit's settings as they were up to until_day (the day before an
   -- edit). Habits judges each past day with the version valid then, so a stricter edit never re-judges weeks already played.
   CREATE TABLE habit_versions (habit_id INTEGER NOT NULL, until_day TEXT NOT NULL, row TEXT NOT NULL, PRIMARY KEY (habit_id, until_day));`,
  `-- Who / what changed a published habit outcome (for analytics): {type:"user"|"auto"|"item"|"event"|"system", id}.
   ALTER TABLE habit_published ADD COLUMN source TEXT;`,
];

let db;
export function getDb() {
  if (db) return db;
  db = new DatabaseSync(DB_FILE);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 3000;
           CREATE TABLE IF NOT EXISTS _migrations (scope TEXT NOT NULL, idx INTEGER NOT NULL, PRIMARY KEY (scope, idx));`);
  migrate("core", CORE);
  return db;
}

export function migrate(scope, list) {
  const d = db || getDb();
  const has = d.prepare("SELECT 1 FROM _migrations WHERE scope = ? AND idx = ?");
  const mark = d.prepare("INSERT INTO _migrations (scope, idx) VALUES (?, ?)");
  list.forEach((sql, i) => {
    if (has.get(scope, i)) return;
    d.exec("BEGIN");
    try { d.exec(sql); mark.run(scope, i); d.exec("COMMIT"); }
    catch (e) { d.exec("ROLLBACK"); throw new Error(`migration ${scope}#${i} failed: ${e.message}`); }
  });
}

/**
 * Run fn in ONE transaction (all or nothing). Nested calls become savepoints, so a helper that uses tx() can be called
 * from inside another tx(). fn must be synchronous: never await inside a transaction (other code would slip in).
 */
let txDepth = 0;
/** True while inside tx() (node:sqlite 22.14 has no isTransaction). */
export const inTx = () => txDepth > 0;
export function tx(fn) {
  const d = getDb(), sp = `sp${txDepth}`;
  d.exec(txDepth ? `SAVEPOINT ${sp}` : "BEGIN IMMEDIATE");
  txDepth++;
  try {
    const out = fn();
    if (out && typeof out.then === "function") throw new Error("tx(fn): fn must be synchronous");
    txDepth--; d.exec(txDepth ? `RELEASE ${sp}` : "COMMIT");
    return out;
  } catch (e) {
    txDepth--; d.exec(txDepth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : "ROLLBACK");
    ROLLBACKS++;   // total_changes() never goes back down: without this, caches would keep what the rollback undid
    throw e;
  }
}

export function setting(module, key, fallback = null) {
  const r = getDb().prepare("SELECT value FROM settings WHERE module = ? AND key = ?").get(module, key);
  return r ? JSON.parse(r.value) : fallback;
}
export function setSetting(module, key, value) {
  getDb().prepare(`INSERT INTO settings (module, key, value) VALUES (?, ?, ?)
                   ON CONFLICT(module, key) DO UPDATE SET value = excluded.value`).run(module, key, JSON.stringify(value));
}

/** For tests: drop the handle so the next getDb() opens a fresh database. */
export function _resetDb() { try { db?.close(); } catch {} db = undefined; txDepth = 0; }

/** "Has anything in the database changed?" stamp for read caches: total_changes() moves on every write through this
 * connection, data_version on every commit by another process (e.g. scripts/fresh-start.mjs while the app runs). */
let STAMP = { db: null, st: null }, ROLLBACKS = 0;
export function stamp() {
  const d = getDb(); if (STAMP.db !== d) STAMP = { db: d, st: d.prepare("SELECT total_changes() AS t, (SELECT data_version FROM pragma_data_version) AS v") };
  const r = STAMP.st.get(); return `${r.t}:${r.v}:${ROLLBACKS}`;
}
/** A value computed from the database, reused until stamp() changes (same connection, nothing written anywhere). */
export function cached(fn) {
  let c = { db: null, s: null, v: undefined };
  return () => { const d = getDb(), s = stamp(); if (c.db !== d || c.s !== s) c = { db: d, s, v: fn() }; return c.v; };
}
