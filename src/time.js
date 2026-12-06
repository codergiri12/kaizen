// One clock for the whole app so tests can move time.
// The Kaizen day: a day runs from `day.startsAt` (src/defaults.json, e.g. 03:30) to the same time the next
// morning, so 11 pm – 3:29 am still belongs to the evening's day. EVERY "which day is it / when does it end" goes through
// here; times are read on the wall clock (not "minus 3.5 hours"), so a daylight-saving change never loses or doubles a day.
import fs from "node:fs";

let clock = () => Date.now();
export const now = () => clock();
export function setClock(fn) { clock = fn || (() => Date.now()); }

const pad = (n) => String(n).padStart(2, "0");
const CFG = (() => { try { return JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8")).day || {}; } catch { return {}; } })();
const parseHM = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "")); return m ? Math.min(23 * 60 + 59, Number(m[1]) * 60 + Number(m[2])) : 0; };
// KAIZEN_DAY_START overrides the config (tests that check calendar days set "00:00").
let START = parseHM(process.env.KAIZEN_DAY_START ?? CFG.startsAt ?? "00:00");
/** The day's start as "HH:MM" (for texts: "until 3:30 am"). */
export const dayStartsAt = () => `${pad(Math.floor(START / 60))}:${pad(START % 60)}`;
/** The day end in words for texts: "midnight", or e.g. "3:30 am". */
export function dayEndText() { if (!START) return "midnight"; const h = Math.floor(START / 60), m = START % 60; return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "am" : "pm"}`; }
/** Minutes after midnight when a Kaizen day starts. */
export const dayStartMinutes = () => START;
/** Tests only: set the day start ("HH:MM"). */
export function _setDayStart(hm) { START = parseHM(hm); }

const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Calendar date string + n days (noon-based: safe across daylight-saving changes). */
export function addDays(day, n) { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); }
/** The Kaizen day (YYYY-MM-DD) that the moment `ms` belongs to. */
export function localDate(ms = now()) {
  const d = new Date(ms);
  if (d.getHours() * 60 + d.getMinutes() < START) d.setDate(d.getDate() - 1);
  return ymd(d);
}
/** The moment a Kaizen day starts (its date at day.startsAt). */
export function dayStart(day) { const d = new Date(day + "T12:00:00"); d.setHours(Math.floor(START / 60), START % 60, 0, 0); return d.getTime(); }
/** Start of the Kaizen day containing ms. */
export function startOfDay(ms = now()) { return dayStart(localDate(ms)); }
/** When the Kaizen day containing ms ends (= the next day's start). Kept under its old name: callers mean "the day end". */
export function nextMidnight(ms = now()) { return dayStart(addDays(localDate(ms), 1)); }
export const dayEnd = nextMidnight;
/** Monday's day start of the Kaizen week containing ms. */
export function weekStart(ms = now()) {
  const day = localDate(ms), wd = new Date(day + "T12:00:00").getDay();
  return dayStart(addDays(day, -((wd + 6) % 7)));
}
/**
 * A clock time "HH:MM" on a Kaizen day, as a timestamp. Times before the day start belong to the NIGHT after the date
 * (a habit due "by 01:00" means 6 Dec 01:00), so a whole day's times stay in one block.
 */
export function dayTime(day, hm) {
  const t = parseHM(hm), d = new Date(day + "T12:00:00");
  if (t < START) d.setDate(d.getDate() + 1);
  d.setHours(Math.floor(t / 60), t % 60, 0, 0);
  return d.getTime();
}
/** A clock time "HH:MM" as minutes since the day start (0 … 1439), so times compare in DAY order: with a 03:30 start,
 * "01:00" comes AFTER "23:00" and a 06:00 deadline stays passed all night. Bad input → -1. */
export function dayMin(hm) { const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || "")); if (!m) return -1; return (Number(m[1]) * 60 + Number(m[2]) - START + 1440) % 1440; }
/** The current clock time as "HH:MM". */
export function nowHM(ms = now()) { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
/** Clock time "HH:MM" + minutes, in day order and CAPPED at the day's last minute: a check-in window can never run past
 * the day end into the next day (time 03:00 + lock 60 gave "04:00", read as early in the day). */
export function plusHM(hm, minutes) {
  const dm = dayMin(hm); if (dm < 0) return null;
  const end = Math.min(1439, dm + Math.max(0, Number(minutes) || 0)), abs = (end + START) % 1440;
  return `${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
/** Is clock time a later than b in the Kaizen day? (a, b "HH:MM") */
export const laterHM = (a, b) => dayMin(a) > dayMin(b);
/**
 * How many days back a message says something happened (0 = today / not said). No backfill: chat logs that point
 * at an earlier day are refused, never counted as today ("last night", "on Monday", "on 3 Dec" used to log today).
 * Understands: yesterday · day before yesterday · N days ago · last night (after the day start) · last week / earlier this week ·
 * a weekday name (other than today's) · a date with a month name ("3 Dec", "Dec 3rd") or YYYY-MM-DD (other than today).
 */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export function pastDayRef(text, ms = now(), ignore = []) {
  let t = String(text || "").toLowerCase(); for (const w of ignore) if (w) t = t.split(String(w).toLowerCase()).join(" ");   // a habit's own name ("Sunday reset") is not a day
  const today = localDate(ms), back = (d) => Math.max(0, Math.round((dayStart(today) - dayStart(d)) / 864e5));
  if (/\bday before yesterday\b/.test(t)) return 2;
  if (/\byesterday\b/.test(t)) return 1;
  const ago = t.match(/\b(\d+)\s*days?\s+ago\b/); if (ago) return Number(ago[1]);
  if (/\b(last|past) week\b|\bearlier this week\b/.test(t)) return 7;
  if (/\blast night\b/.test(t) && dayMin(nowHM(ms)) >= 0 && new Date(ms).getHours() * 60 + new Date(ms).getMinutes() >= START) return 1;   // before the day start, "last night" is still today
  // Full weekday names anywhere; short ones ("sun", "mon") only after "on" / "last" ("sun salutation" is not Sunday).
  const wd = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}\\b|\\b(on|last)\\s+${w.slice(0, 3)}\\b`).test(t));
  if (wd >= 0) { const cur = new Date(today + "T12:00:00").getDay(), n = (cur - wd + 7) % 7; if (n) return n; }
  const isoD = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/); if (isoD && isoD[0] !== today) return Math.max(1, back(isoD[0]));
  // Real month names / abbreviations only ("3 marathons" is not 3 March).
  const MON = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
  const dm = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\b`)) || t.match(new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`));
  if (dm) {
    const [d, mon] = /\d/.test(dm[1]) ? [Number(dm[1]), dm[2]] : [Number(dm[2]), dm[1]];
    let y = Number(today.slice(0, 4)); const m = MONTHS.indexOf(mon.slice(0, 3)) + 1;
    let iso = `${y}-${pad(m)}-${pad(d)}`; if (iso > today) iso = `${y - 1}-${pad(m)}-${pad(d)}`;
    if (iso !== today) return Math.max(1, back(iso));
  }
  return 0;
}
export const iso = (ms = now()) => new Date(ms).toISOString();
