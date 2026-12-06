// Learning engine: targets, measured intervals (sessions + timer), self-added minutes (capped), goals, chat.
import { execFile } from "node:child_process";
import { now, localDate, startOfDay, dayStart, addDays } from "../../src/time.js";
import { activeIntervals, readMessages, locate, minutesByDay, excerpt, readingGaps, backfillDays } from "./transcript.js";
import { matchGoal } from "./goalparse.js";
import * as B from "../../src/balance/index.js";

// Learning's numbers are Balance numbers (modules/learning/balance.json → learning.*): the day's target (Full), Min and Over
// around it (F26), and how many self-added minutes a day can count. Read live, so an edit applies without a restart.
const live = (p) => new Proxy({}, { get: (_, k) => B.get(p)?.[k], ownKeys: () => Reflect.ownKeys(B.get(p) || {}), getOwnPropertyDescriptor: (_, k) => ({ value: B.get(p)?.[k], enumerable: true, configurable: true }) });
export const DEFAULT_TARGET = live("learning.target");
export const DEFAULT_LEVELS = live("learning.levels");
const uCap = () => B.get("learning.unverifiedCap");   // self-added minutes per day (typed offline, an assistant's report)

const IDLE_PAUSE_S = 180, IDLE_STOP_S = 1200;

export const MIGRATIONS = [
  `CREATE TABLE learn_intervals (
     id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
     source TEXT NOT NULL,                -- session | timer
     session_id TEXT, learning INTEGER,   -- 1 counts · 0 not learning · NULL waiting for a note (timer)
     topic TEXT, summary TEXT, goal_id INTEGER, created_at INTEGER NOT NULL
   );
   CREATE INDEX learn_intervals_day ON learn_intervals(day);
   CREATE TABLE learn_extra (
     id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, minutes INTEGER NOT NULL,
     kind TEXT NOT NULL,                  -- reading | typed
     topic TEXT, learned TEXT, goal_id INTEGER, session_id TEXT, created_at INTEGER NOT NULL
   );
   CREATE TABLE learn_bookmarks (session_id TEXT PRIMARY KEY, last_ts INTEGER NOT NULL, transcript TEXT NOT NULL, updated_at INTEGER NOT NULL);
   CREATE TABLE learn_targets (day TEXT PRIMARY KEY, minutes INTEGER NOT NULL);
   CREATE TABLE learn_goals (
     id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, target INTEGER, unit TEXT, due TEXT,
     status TEXT NOT NULL DEFAULT 'todo', created_at INTEGER NOT NULL, done_at INTEGER
   );
   CREATE TABLE learn_timer (id INTEGER PRIMARY KEY CHECK (id = 1), running INTEGER NOT NULL, started_at INTEGER, last_tick INTEGER, current_interval INTEGER, last_stop INTEGER);
   CREATE TABLE learn_chat (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL);`,
  `CREATE TABLE learn_goal_units (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL, day TEXT NOT NULL, units INTEGER NOT NULL, source TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL);`,
  `ALTER TABLE learn_goals ADD COLUMN color TEXT; ALTER TABLE learn_goals ADD COLUMN pos INTEGER;`,
  `-- Pub/sub: the day totals Learning last announced (learning.minutes_changed fires only on a real change).
   CREATE TABLE learn_announced (day TEXT PRIMARY KEY, minutes INTEGER NOT NULL);`,
];

export class LearnError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

const isWeekend = (day) => { const d = new Date(day + "T12:00:00"); return d.getDay() === 0 || d.getDay() === 6; };
const daysBack = (n) => Array.from({ length: n }, (_, i) => localDate(now() - (n - 1 - i) * 86400000));
const withinBackfill = (day) => day >= addDays(localDate(), -backfillDays()) && day <= localDate();

export function createEngine(ctx) {
  const db = ctx.db;
  const emit = (t, p) => ctx.events.emit(t, p);
  const tx = ctx.tx || ((fn) => fn());
  /** Raw source for the "Learn" habit: announce a day's minute total when it changed. Call inside the writing transaction. */
  function announce(...days) {
    // A goal starts by itself (no "Start" button): the first time counted learning or added time is logged to it.
    db.prepare(`UPDATE learn_goals SET status = 'learning' WHERE status = 'todo' AND (EXISTS (SELECT 1 FROM learn_intervals i WHERE i.goal_id = learn_goals.id AND i.learning = 1)
      OR EXISTS (SELECT 1 FROM learn_extra x WHERE x.goal_id = learn_goals.id))`).run();
    for (const day of new Set(days.filter(Boolean))) {
      const minutes = dayStatus(day).minutes, prev = db.prepare("SELECT minutes FROM learn_announced WHERE day = ?").get(day)?.minutes;
      if (prev === minutes) continue;
      db.prepare("INSERT INTO learn_announced (day, minutes) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET minutes = excluded.minutes").run(day, minutes);
      emit("learning.minutes_changed", { day, minutes, prev: prev ?? null });
    }
  }
  db.prepare("INSERT OR IGNORE INTO learn_timer (id, running) VALUES (1, 0)").run();
  // Days before Learning existed are "not tracked", never misses.
  if (!ctx.setting("started_day")) ctx.setSetting("started_day", localDate());
  const startedDay = () => ctx.setting("started_day");

  // ---------- targets ----------
  const defaultTarget = (day) => (isWeekend(day) ? DEFAULT_TARGET.weekend : DEFAULT_TARGET.weekday);
  const targetFor = (day) => db.prepare("SELECT minutes FROM learn_targets WHERE day = ?").get(day)?.minutes ?? defaultTarget(day);
  function setTarget(day, minutes) {
    minutes = Math.round(Number(minutes));
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < localDate()) throw new LearnError("invalid", "Targets can be set for today or future days.");
    if (!(minutes >= defaultTarget(day))) throw new LearnError("lower", `Targets can only go up. ${day} is at least ${defaultTarget(day)} min.`);
    if (minutes < targetFor(day)) throw new LearnError("lower", `Already ${targetFor(day)} min that day; targets only go up.`);
    tx(() => {
      db.prepare("INSERT INTO learn_targets (day, minutes) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET minutes = excluded.minutes").run(day, minutes);
      emit("learning.target", { day, minutes });
    });
    return { day, minutes };
  }

  // ---------- minutes per day ----------
  function measuredMinutes(day) {
    const ivs = db.prepare("SELECT start, end FROM learn_intervals WHERE day = ? AND learning = 1 ORDER BY start").all(day);
    let total = 0, curS = null, curE = null; // merge overlaps (session + timer at the same time count once)
    for (const iv of ivs) {
      if (curE === null || iv.start > curE) { if (curE !== null) total += curE - curS; curS = iv.start; curE = iv.end; }
      else curE = Math.max(curE, iv.end);
    }
    if (curE !== null) total += curE - curS;
    return Math.round(total / 60000);
  }
  const unverifiedRaw = (day) => db.prepare("SELECT COALESCE(SUM(minutes), 0) AS m FROM learn_extra WHERE day = ?").get(day).m;
  function dayStatus(day) {
    const measured = measuredMinutes(day), unverified = Math.min(uCap(), unverifiedRaw(day));
    const minutes = measured + unverified, target = targetFor(day);
    const hit = minutes >= target;
    const extraRp = 0;   // F26: extra learning is Over now (scored by the habit engine)
    return { day, target, minutes, measured, unverified, unverifiedRaw: unverifiedRaw(day), hit, extraRp, weekend: isWeekend(day), tracked: day >= startedDay() };
  }

  // ---------- goals ----------
  const goals = () => db.prepare("SELECT * FROM learn_goals ORDER BY status = 'done', COALESCE(pos, 1e9), created_at").all();
  function findGoal(name) {
    if (!name) return null;
    const n = String(name).toLowerCase(), all = goals();
    const exact = all.find((g) => g.title.toLowerCase() === n);
    if (exact) return exact;
    const best = matchGoal(name, all.map((g) => g.title));
    return best ? all.find((g) => g.title === best) : null;
  }
  function addGoal({ title, target = null, unit = null, due = null }) {
    if (!title) throw new LearnError("invalid", "A goal needs a title.");
    const r = db.prepare("INSERT INTO learn_goals (title, target, unit, due, status, created_at) VALUES (?, ?, ?, ?, 'todo', ?)").run(String(title).slice(0, 120), target, unit, due, now());
    emit("learning.goal", { id: Number(r.lastInsertRowid), title, status: "todo" });
    return Number(r.lastInsertRowid);
  }
  const GOAL_COLORS = ["red", "orange", "yellow", "green", "sky", "purple"];
  function setGoalColor(id, color) {
    db.prepare("UPDATE learn_goals SET color = ? WHERE id = ?").run(GOAL_COLORS.includes(color) ? color : null, id);
  }
  /** Drag order from the dashboard: ids in the order shown. */
  function reorderGoals(ids) {
    const st = db.prepare("UPDATE learn_goals SET pos = ? WHERE id = ?");
    ids.map(Number).filter(Number.isInteger).forEach((id, i) => st.run(i, id));
  }
  function setGoalStatus(id, status) {
    if (!["todo", "learning", "done"].includes(status)) throw new LearnError("invalid", "status must be todo, learning or done");
    db.prepare("UPDATE learn_goals SET status = ?, done_at = ? WHERE id = ?").run(status, status === "done" ? now() : null, id);
    emit("learning.goal", { id, status });
  }
  /** Units completed toward a counted goal (e.g. +1 LLD design). */
  function addUnits({ goal, units, source, note = null, day = null }) {
    const g = typeof goal === "number" ? db.prepare("SELECT * FROM learn_goals WHERE id = ?").get(goal) : findGoal(goal);
    units = Math.round(Number(units));
    if (!g || !(units > 0) || units > 50) return null;
    day = day && withinBackfill(day) ? day : localDate();
    db.prepare("INSERT INTO learn_goal_units (goal_id, day, units, source, note, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(g.id, day, units, source, note, now());
    const done = goalUnits(g.id);
    emit("learning.units", { goal: g.title, units, total: done });
    if (g.target && done >= g.target && g.status !== "done") setGoalStatus(g.id, "done");
    else if (g.status === "todo") setGoalStatus(g.id, "learning");
    return { goal: g.title, added: units, total: done, target: g.target };
  }
  const goalUnits = (id) => db.prepare("SELECT COALESCE(SUM(units), 0) AS n FROM learn_goal_units WHERE goal_id = ?").get(id).n;
  function removeGoal(id) {
    db.prepare("DELETE FROM learn_goal_units WHERE goal_id = ?").run(id);
    db.prepare("UPDATE learn_intervals SET goal_id = NULL WHERE goal_id = ?").run(id);
    db.prepare("UPDATE learn_extra SET goal_id = NULL WHERE goal_id = ?").run(id);
    db.prepare("DELETE FROM learn_goals WHERE id = ?").run(id);
    emit("learning.goal", { id, removed: true });
  }
  function goalTime(id, sinceMs = 0) {
    const iv = db.prepare("SELECT COALESCE(SUM(end - start), 0) AS ms FROM learn_intervals WHERE goal_id = ? AND learning = 1 AND start >= ?").get(id, sinceMs).ms / 60000;
    const ex = db.prepare("SELECT COALESCE(SUM(minutes), 0) AS m FROM learn_extra WHERE goal_id = ? AND created_at >= ?").get(id, sinceMs).m;
    return Math.round(iv + ex);
  }

  // ---------- /learned: scan + submit (minutes always recomputed here from the transcript) ----------
  function scan({ sessionId, cwd, transcript }) {
    const file = transcript || locate({ sessionId, cwd });
    if (!file) throw new LearnError("missing", "Couldn't find this Claude Code session's transcript.");
    const msgs = readMessages(file);
    const sid = sessionId || msgs.find((m) => m.sessionId)?.sessionId || file.split("/").pop().replace(".jsonl", "");
    const since = db.prepare("SELECT last_ts FROM learn_bookmarks WHERE session_id = ?").get(sid)?.last_ts ?? 0;
    const until = msgs.length ? msgs[msgs.length - 1].ts : since;
    const ivs = activeIntervals(msgs, { sinceTs: since, untilTs: until, now: now() });
    const from = Math.max(since, dayStart(addDays(localDate(), -backfillDays()))); // only the countable part is shown for judging
    return { sessionId: sid, transcript: file, since, until, days: minutesByDay(ivs), excerpt: excerpt(msgs, from, until), readingGaps: readingGaps(msgs, from).slice(-5),
      goals: goals().filter((g) => g.status !== "done").map((g) => g.title),
      backfillFrom: addDays(localDate(), -backfillDays()), unverifiedLeft: Object.fromEntries(minutesByDay(ivs).map((d) => [d.day, Math.max(0, uCap() - unverifiedRaw(d.day))])) };
  }
  function submit({ sessionId, transcript, until, days = [], extra = null }) {
    if (!sessionId || !transcript) throw new LearnError("invalid", "sessionId and transcript are required (run scan first).");
    const msgs = readMessages(transcript);
    const since = db.prepare("SELECT last_ts FROM learn_bookmarks WHERE session_id = ?").get(sessionId)?.last_ts ?? 0;
    const upTo = Math.min(Number(until) || Infinity, msgs.length ? msgs[msgs.length - 1].ts : 0);
    if (upTo <= since) return { counted: [], note: "Nothing new since the last /learned." };
    return tx(() => submitTx({ sessionId, transcript, msgs, since, upTo, days, extra }));
  }
  function submitTx({ sessionId, transcript, msgs, since, upTo, days, extra }) {
    const verdict = Object.fromEntries(days.map((d) => [d.day, d]));
    const ivs = activeIntervals(msgs, { sinceTs: since, untilTs: upTo, now: now() });
    const ins = db.prepare("INSERT INTO learn_intervals (day, start, end, source, session_id, learning, topic, summary, goal_id, created_at) VALUES (?, ?, ?, 'session', ?, ?, ?, ?, ?, ?)");
    for (const iv of ivs) {
      const v = verdict[iv.day] || {};
      ins.run(iv.day, iv.start, iv.end, sessionId, v.learning ? 1 : 0, v.topic || null, v.summary || null, findGoal(v.goal)?.id ?? null, now());
    }
    const counted = minutesByDay(ivs).map((d) => ({ ...d, learning: !!verdict[d.day]?.learning, summary: verdict[d.day]?.summary || "" }));
    const unitsAdded = [];
    for (const d of days) if (d.learning && d.goal && d.units > 0) { const u = addUnits({ goal: d.goal, units: d.units, source: "session", note: d.summary, day: d.day }); if (u) unitsAdded.push(u); }
    let extraResult = null;
    if (extra && Number(extra.minutes) > 0) {
      const day = extra.day && withinBackfill(extra.day) ? extra.day : localDate();
      const left = Math.max(0, uCap() - unverifiedRaw(day));
      const mins = Math.min(Math.round(Number(extra.minutes)), left);
      if (mins > 0) db.prepare("INSERT INTO learn_extra (day, minutes, kind, topic, learned, goal_id, session_id, created_at) VALUES (?, ?, 'reading', ?, ?, ?, ?, ?)").run(day, mins, extra.topic || null, extra.reason || "", findGoal(extra.goal)?.id ?? null, sessionId, now());
      extraResult = { day, asked: Number(extra.minutes), added: mins, capLeft: left - mins };
    }
    db.prepare("INSERT INTO learn_bookmarks (session_id, last_ts, transcript, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET last_ts = excluded.last_ts, transcript = excluded.transcript, updated_at = excluded.updated_at").run(sessionId, upTo, transcript, now());
    emit("learning.session", { sessionId, counted, extra: extraResult });
    announce(...ivs.map((iv) => iv.day), extraResult?.day);
    return { counted, units: unitsAdded, extra: extraResult, today: dayStatus(localDate()) };
  }

  // ---------- timer (counts only active Mac time) ----------
  const idleSeconds = () => new Promise((ok) => execFile("/usr/sbin/ioreg", ["-c", "IOHIDSystem"], { timeout: 4000 }, (e, out) => {
    const m = String(out || "").match(/"HIDIdleTime" = (\d+)/); ok(m ? Number(m[1]) / 1e9 : 0);
  }));
  const timer = () => db.prepare("SELECT * FROM learn_timer WHERE id = 1").get();
  function startTimer() {
    const t = timer(); if (t.running) return timerStatus();
    db.prepare("UPDATE learn_timer SET running = 1, started_at = ?, last_tick = ?, current_interval = NULL WHERE id = 1").run(now(), now());
    emit("learning.timer", { state: "started" });
    return timerStatus();
  }
  async function tickTimer(idleOverride) {
    const t = timer(); if (!t.running) return;
    const idle = idleOverride ?? (await idleSeconds());
    const tNow = now();
    if (idle >= IDLE_STOP_S) return stopTimer({ auto: true });
    tx(() => tickWrite(t, idle, tNow));
  }
  function tickWrite(t, idle, tNow) {
    if (idle < IDLE_PAUSE_S) {
      const from = t.last_tick, day = localDate(from);
      const cur = t.current_interval && db.prepare("SELECT * FROM learn_intervals WHERE id = ?").get(t.current_interval);
      if (cur && cur.day === localDate(tNow) && cur.end >= from - 1000) db.prepare("UPDATE learn_intervals SET end = ? WHERE id = ?").run(tNow, cur.id);
      else {
        const r = db.prepare("INSERT INTO learn_intervals (day, start, end, source, learning, created_at) VALUES (?, ?, ?, 'timer', NULL, ?)").run(localDate(tNow), Math.max(from, startOfDay(tNow)), tNow, tNow);
        db.prepare("UPDATE learn_timer SET current_interval = ? WHERE id = 1").run(Number(r.lastInsertRowid));
      }
    } else db.prepare("UPDATE learn_timer SET current_interval = NULL WHERE id = 1").run(); // idle: pause, next active tick starts a new interval
    db.prepare("UPDATE learn_timer SET last_tick = ? WHERE id = 1").run(tNow);
    announce(localDate(tNow));
  }
  function stopTimer({ auto = false } = {}) {
    const t = timer(); if (!t.running) return timerStatus();
    db.prepare("UPDATE learn_timer SET running = 0, current_interval = NULL, last_stop = ? WHERE id = 1").run(now());
    emit("learning.timer", { state: "stopped", auto });
    if (auto) ctx.notify("Kaizen · Learning", "Timer stopped after 20 minutes idle. Add a line about what you learned.");
    return timerStatus();
  }
  // Timer time waiting for a note. Time marked "not learning" in the backfill window can be noted again (a rejected
  // note used to throw the time away with no way back).
  const pendingTimer = () => db.prepare("SELECT * FROM learn_intervals WHERE source = 'timer' AND (learning IS NULL OR learning = 0) AND day >= ? ORDER BY start").all(addDays(localDate(), -backfillDays()));   // un-noted time from an ENDED day can't be noted later (it used to credit the old day)
  // A note must actually describe something learned: 3+ meaningful words, not "nothing"/"test".
  const meaningful = (t) => String(t || "").toLowerCase().match(/[a-z0-9+#]{3,}/g)?.filter((w) => !["nothing", "test", "testing", "none", "done", "stuff", "things", "studied", "study", "learning", "learned", "the", "and"].includes(w)) || [];
  function noteTimer({ learned, topic = null, goal = null, learning = true }) {
    let rows = pendingTimer();
    if (!rows.length) throw new LearnError("missing", "No timer time waiting for a note.");
    const ok = learning && meaningful(learned).length >= 3;
    // A note that doesn't describe learning changes NOTHING: the time keeps waiting and the note can be rewritten.
    if (learning && !ok) return { counted: false, rejected: true, pendingMinutes: Math.round(rows.reduce((s, r) => s + (r.end - r.start), 0) / 60000) };
    // Writing the note ends the session: a running timer stops, and the button goes back to Start for the next one.
    if (timer().running) { stopTimer(); rows = pendingTimer(); }
    const autoTopic = topic || (ok ? String(learned).split(/[,.;:]/)[0].trim().split(/\s+/).slice(0, 4).join(" ") : null);
    tx(() => {
      const upd = db.prepare("UPDATE learn_intervals SET learning = ?, summary = ?, topic = ?, goal_id = ? WHERE id = ?");
      for (const r of rows) upd.run(ok ? 1 : 0, learned || "", autoTopic, findGoal(goal)?.id ?? null, r.id);
      // Noted while the timer still runs: the note covers the time up to now; the next active minute starts a new stretch.
      db.prepare("UPDATE learn_timer SET current_interval = NULL WHERE id = 1").run();
      emit("learning.logged", { source: "timer", minutes: Math.round(rows.reduce((s, r) => s + (r.end - r.start), 0) / 60000), learning: ok });
      announce(...rows.map((r) => r.day));
    });
    return { counted: ok };
  }
  /** Throw away the timer time waiting for a note ("I don't want that to be counted at all"): a running timer
   * stops; the time is marked discarded (learning = -1): never counted, never asked about again, still shown in the day log. */
  function discardTimer() {
    if (timer().running) stopTimer();
    const rows = pendingTimer(); if (!rows.length) throw new LearnError("missing", "No timer time to discard.");
    tx(() => {
      const upd = db.prepare("UPDATE learn_intervals SET learning = -1, summary = COALESCE(NULLIF(summary, ''), 'discarded') WHERE id = ?");
      for (const r of rows) upd.run(r.id);
      emit("learning.logged", { source: "timer", minutes: Math.round(rows.reduce((s, r) => s + (r.end - r.start), 0) / 60000), learning: false, discarded: true });
      announce(...rows.map((r) => r.day));
    });
    return { discarded: Math.round(rows.reduce((s, r) => s + (r.end - r.start), 0) / 60000) };
  }
  function timerStatus() {
    const t = timer();
    const pending = pendingTimer();
    return { running: !!t.running, startedAt: t.started_at, activeMinutesToday: Math.round(db.prepare("SELECT COALESCE(SUM(end - start), 0) AS ms FROM learn_intervals WHERE source = 'timer' AND day = ? AND (learning IS NULL OR learning = 1)").get(localDate()).ms / 60000),
      pendingMinutes: Math.round(pending.reduce((s, r) => s + (r.end - r.start), 0) / 60000),
      // This session only (since Start), for the Stop button (the day's total there was confusing).
      sessionMinutes: t.running ? Math.round(db.prepare("SELECT COALESCE(SUM(end - MAX(start, ?)), 0) AS ms FROM learn_intervals WHERE source = 'timer' AND end > ?").get(t.started_at, t.started_at).ms / 60000) : 0 };
  }

  // ---------- typed offline entries (unverified, capped, must say what was learned) ----------
  function logTyped({ day, minutes, topic, learned, goal }) {
    day = day && withinBackfill(day) ? day : localDate();
    minutes = Math.round(Number(minutes));
    if (!(minutes > 0)) throw new LearnError("invalid", "How many minutes?");
    if (!learned || learned.trim().length < 8) throw new LearnError("vague", "Add a line about what you actually learned, then it counts.");
    const left = Math.max(0, uCap() - unverifiedRaw(day));
    const add = Math.min(minutes, left);
    tx(() => {
      if (add > 0) db.prepare("INSERT INTO learn_extra (day, minutes, kind, topic, learned, goal_id, created_at) VALUES (?, ?, 'typed', ?, ?, ?, ?)").run(day, add, topic || null, learned, findGoal(goal)?.id ?? null, now());
      emit("learning.logged", { source: "typed", day, minutes: add });
      announce(day);
    });
    return { day, asked: minutes, added: add, capLeft: left - add };
  }

  // ---------- views ----------
  /** A day's log ("how is that 60 minutes made up?"): every timed stretch (timer, Claude session) as a block
   * with its time range, minutes, source, note and whether it counts, plus typed / reading minutes; and how the day's
   * total follows (overlaps count once, typed + reading capped). */
  function dayLog(day = localDate()) {
    const ivs = db.prepare("SELECT source, session_id, learning, topic, summary, start, end FROM learn_intervals WHERE day = ? ORDER BY start").all(day);
    const blocks = [];
    for (const iv of ivs) {
      const b = blocks[blocks.length - 1];
      if (b && b.source === iv.source && b.session === iv.session_id && b.learning === iv.learning && b.summary === iv.summary && iv.start - b.end <= 10 * 60000) { b.end = Math.max(b.end, iv.end); b.ms += iv.end - iv.start; }
      else blocks.push({ source: iv.source, session: iv.session_id, learning: iv.learning, topic: iv.topic, summary: iv.summary, start: iv.start, end: iv.end, ms: iv.end - iv.start });
    }
    const extra = db.prepare("SELECT kind, minutes, topic, learned, created_at FROM learn_extra WHERE day = ? ORDER BY created_at").all(day);
    const st = dayStatus(day), logged = blocks.filter((b) => b.learning === 1).reduce((a, b) => a + b.ms, 0) / 60000;
    return { day, status: st, loggedMinutes: Math.round(logged), overlapMinutes: Math.max(0, Math.round(logged) - st.measured),
      blocks: blocks.map(({ ms, session, ...b }) => ({ ...b, minutes: Math.round(ms / 60000) })),
      extra: extra.map((x) => ({ kind: x.kind, minutes: x.minutes, topic: x.topic, learned: x.learned, at: x.created_at })), cap: uCap() };
  }
  function overview() {
    const today = dayStatus(localDate());
    const week = daysBack(7).map(dayStatus), month = daysBack(30).map(dayStatus);
    const since30 = now() - 30 * 86400000;
    const topicRows = db.prepare("SELECT COALESCE(topic, 'Unlabelled') AS topic, SUM(end - start) / 60000.0 AS m FROM learn_intervals WHERE learning = 1 AND start >= ? GROUP BY 1").all(since30);
    const extraRows = db.prepare("SELECT COALESCE(topic, 'Unlabelled') AS topic, SUM(minutes) AS m FROM learn_extra WHERE created_at >= ? GROUP BY 1").all(since30);
    const byTopic = {}; for (const r of [...topicRows, ...extraRows]) byTopic[r.topic] = (byTopic[r.topic] || 0) + r.m;
    const g = goals().map((x) => {
      const last = Math.max(db.prepare("SELECT COALESCE(MAX(end), 0) AS t FROM learn_intervals WHERE goal_id = ? AND learning = 1").get(x.id).t, db.prepare("SELECT COALESCE(MAX(created_at), 0) AS t FROM learn_extra WHERE goal_id = ?").get(x.id).t);
      const days14 = daysBack(14).map((day) => {
        const iv = db.prepare("SELECT COALESCE(SUM(end - start), 0) AS ms FROM learn_intervals WHERE goal_id = ? AND learning = 1 AND day = ?").get(x.id, day).ms / 60000;
        const ex = db.prepare("SELECT COALESCE(SUM(minutes), 0) AS m FROM learn_extra WHERE goal_id = ? AND day = ?").get(x.id, day).m;
        return { day, minutes: Math.round(iv + ex), units: db.prepare("SELECT COALESCE(SUM(units), 0) AS n FROM learn_goal_units WHERE goal_id = ? AND day = ?").get(x.id, day).n };
      });
      const units = goalUnits(x.id);
      const daysLeft = x.due ? Math.ceil((dayStart(addDays(x.due, 1)) - now()) / 86400000) : null;
      const pace = x.target && x.due && daysLeft > 0 && units < x.target ? Math.round(((x.target - units) / daysLeft) * 10) / 10 : null;
      const notes = [...db.prepare("SELECT summary AS text, start AS ts FROM learn_intervals WHERE goal_id = ? AND learning = 1 AND summary IS NOT NULL AND summary != '' GROUP BY summary ORDER BY start DESC LIMIT 3").all(x.id),
        ...db.prepare("SELECT learned AS text, created_at AS ts FROM learn_extra WHERE goal_id = ? AND learned != '' ORDER BY created_at DESC LIMIT 3").all(x.id)].sort((a, b) => b.ts - a.ts).slice(0, 3);
      return { ...x, units, days14, daysLeft, pace, notes, minutes: goalTime(x.id), minutes30: goalTime(x.id, since30), lastActivity: last || null, neglected: x.status !== "done" && (!last || now() - last > 14 * 86400000) && now() - x.created_at > 3 * 86400000 };
    });
    const recent = [
      ...db.prepare("SELECT day, source, (end - start) / 60000.0 AS minutes, topic, summary, learning, start AS ts FROM learn_intervals ORDER BY start DESC LIMIT 40").all(),
      ...db.prepare("SELECT day, kind AS source, minutes, topic, learned AS summary, 1 AS learning, created_at AS ts FROM learn_extra ORDER BY created_at DESC LIMIT 20").all(),
    ].sort((a, b) => b.ts - a.ts);
    // collapse consecutive rows of the same session/day into one entry for display
    const entries = []; for (const r of recent) { const last = entries[entries.length - 1]; if (last && last.day === r.day && last.source === r.source && last.summary === r.summary) last.minutes += r.minutes; else entries.push({ ...r }); }
    return { today, week, month, byTopic: Object.entries(byTopic).map(([topic, m]) => ({ topic, minutes: Math.round(m) })).sort((a, b) => b.minutes - a.minutes).slice(0, 8),
      goals: g, lacking: g.filter((x) => x.neglected), timer: timerStatus(), entries: entries.slice(0, 15).map((e) => ({ ...e, minutes: Math.round(e.minutes) })),
      chat: db.prepare("SELECT * FROM learn_chat ORDER BY id DESC LIMIT 8").all().reverse(), defaults: DEFAULT_TARGET, unverifiedCap: uCap() };
  }

  /** The day's Min / Full / Over (Full = the day's target, which only goes up). */
  const levelsFor = (day) => { const l = { ...DEFAULT_LEVELS, ...(ctx.setting("levels", {}) || {}) }[isWeekend(day) ? "weekend" : "weekday"], full = targetFor(day);
    return { min: Math.min(l.min, full), full, over: Math.max(l.over, full + 1) }; };
  return { dayLog, discardTimer, levelsFor, setGoalColor, reorderGoals, addUnits, goalUnits, removeGoal, scan, submit, setTarget, targetFor, dayStatus, overview, addGoal, setGoalStatus, findGoal, goals, startTimer, stopTimer, tickTimer, noteTimer, timerStatus, logTyped, goalTime };
}
