// Reminders and to-dos (Kaizen 2.0, F12): shown on the Day screen, optionally a Mac notification at their time. Never scored.
// One-time: on_day (it stays on the Day screen from that day until done). Recurring: a schedule like habits'.
import { getDb, setting, setSetting } from "./db.js";
import { now, localDate, dayMin } from "./time.js";
import { onSchedule, cleanSchedule, scheduleText, addDays } from "./habits.js";

const err = (m) => Object.assign(new Error(m), { code: "bad" });
const parse = (r) => r && { ...r, schedule: r.schedule ? JSON.parse(r.schedule) : null, notify: !!r.notify };
export const get = (id) => parse(getDb().prepare("SELECT * FROM reminders WHERE id = ?").get(Number(id)));
const cleanTime = (t) => (t && /^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, "0") : null);

export function add({ title, note = null, module = null, schedule = null, onDay = null, time = null, notify = true, day = localDate() }) {
  if (!String(title || "").trim()) throw err("A reminder needs a title.");
  if (!schedule && !onDay) onDay = day;
  if (onDay && !/^\d{4}-\d\d-\d\d$/.test(onDay)) throw err("Date must be YYYY-MM-DD.");
  const r = getDb().prepare("INSERT INTO reminders (title, note, module, schedule, on_day, time, notify, created_day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(String(title).trim().slice(0, 80), note ? String(note).slice(0, 200) : null, module, schedule ? JSON.stringify(cleanSchedule(schedule)) : null, schedule ? null : onDay, cleanTime(time), notify ? 1 : 0, day, now());
  return get(r.lastInsertRowid);
}
export function update(id, p) {
  const r = get(id); if (!r) throw err("No such reminder.");
  const set = {};
  if (p.title != null && String(p.title).trim()) set.title = String(p.title).trim().slice(0, 80);
  if (p.note !== undefined) set.note = p.note ? String(p.note).slice(0, 200) : null;
  if (p.time !== undefined) set.time = cleanTime(p.time);
  if (p.notify !== undefined) set.notify = p.notify ? 1 : 0;
  if (p.schedule) { set.schedule = JSON.stringify(cleanSchedule(p.schedule)); set.on_day = null; }
  if (p.onDay) { set.on_day = p.onDay; set.schedule = null; }
  const cols = Object.keys(set); if (cols.length) getDb().prepare(`UPDATE reminders SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).run(...cols.map((c) => set[c]), r.id);
  return get(r.id);
}
export function remove(id) { getDb().prepare("UPDATE reminders SET active = 0 WHERE id = ?").run(Number(id)); return { ok: true }; }
const doneOn = (id, day) => !!getDb().prepare("SELECT 1 FROM reminder_done WHERE reminder_id = ? AND day = ?").get(id, day);
export function done(id, day = localDate()) {
  const r = get(id); if (!r) throw err("No such reminder.");
  getDb().prepare("INSERT OR IGNORE INTO reminder_done (reminder_id, day) VALUES (?, ?)").run(r.id, day);
  if (!r.schedule) getDb().prepare("UPDATE reminders SET active = 0 WHERE id = ?").run(r.id);   // one-time: finished
  return { ok: true };
}
export function undone(id, day = localDate()) {
  getDb().prepare("DELETE FROM reminder_done WHERE reminder_id = ? AND day = ?").run(Number(id), day);
  getDb().prepare("UPDATE reminders SET active = 1 WHERE id = ? AND schedule IS NULL").run(Number(id));
  return { ok: true };
}
/** Today's reminders: recurring ones due today, and one-time ones from their day on until done (overdue shows how late). */
export function forDay(day = localDate()) {
  const out = [];
  for (const r of getDb().prepare("SELECT * FROM reminders WHERE active = 1 OR id IN (SELECT reminder_id FROM reminder_done WHERE day = ?) ORDER BY COALESCE(time, '99'), id").all(day).map(parse)) {
    if (r.schedule) { if (day >= r.created_day && onSchedule(r.schedule, day)) out.push({ ...r, when: scheduleText(r.schedule), done: doneOn(r.id, day) }); }
    else if (r.on_day <= day) out.push({ ...r, when: r.on_day === day ? "today" : `since ${r.on_day}`, overdue: r.on_day < day && !!r.active, done: doneOn(r.id, day) });
  }
  return out;
}
/** Upcoming one-time reminders (next 30 days) for the list view. */
export function upcoming(day = localDate()) {
  return getDb().prepare("SELECT * FROM reminders WHERE active = 1 AND on_day > ? AND on_day <= ? ORDER BY on_day").all(day, addDays(day, 30)).map(parse);
}
export const all = () => getDb().prepare("SELECT * FROM reminders WHERE active = 1 ORDER BY id").all().map(parse);

/** Notifications due now (reminders and habits with a reminder), each once a day. Returns what was sent. */
export function dueNotifications(habitsDue = [], t = now()) {
  const d = new Date(t), day = localDate(t), hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const out = [];
  const once = (kind, ref) => getDb().prepare("INSERT OR IGNORE INTO notified (kind, ref, day) VALUES (?, ?, ?)").run(kind, String(ref), day).changes > 0;
  for (const r of forDay(day)) if (r.notify && r.time && !r.done && dayMin(r.time) <= dayMin(hm) && once("reminder", r.id)) out.push({ title: r.title, message: r.note || "Reminder" });
  for (const h of habitsDue) if (h.time && dayMin(h.time) <= dayMin(hm) && once("habit", h.id)) out.push({ title: h.title, message: h.full ? `Full: ${h.full}${h.min ? ` · Min: ${h.min}` : ""}` : "Time for this habit" });
  return out;
}

/** First run: the starter reminders from data/ladder.json, once. */
export function seedOnce(list = []) {
  if (setting("core", "reminders_seeded", false)) return;
  if (!getDb().prepare("SELECT 1 FROM reminders LIMIT 1").get()) for (const r of list) add(r);
  setSetting("core", "reminders_seeded", true);
}
