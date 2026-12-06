// The Kaizen day in the browser (release 1): the same rule as src/time.js. The server sends its day start
// (health → window.KZ_DAY_START, e.g. "03:30"); times before it belong to the evening's day, and clock times compare in DAY
// order (01:00 is after 23:00). The browser follows the sandbox clock when there is one (KZ_OFFSET).
const pad = (n) => String(n).padStart(2, "0");
export const kzNow = () => new Date(Date.now() + (window.KZ_OFFSET || 0));
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Until health answers, use the last known day start (stored by app.js), so a failed load doesn't fall back to midnight.
if (!window.KZ_DAY_START) { try { window.KZ_DAY_START = localStorage.getItem("kz-day-start") || undefined; } catch {} }
const start = () => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(window.KZ_DAY_START || "00:00")); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
/** "HH:MM" now (sandbox clock aware). */
export const hmNow = () => { const d = kzNow(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** Minutes since the day start (0 … 1439); -1 for bad input. */
export function dayMin(hm) { const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || "")); if (!m) return -1; return (Number(m[1]) * 60 + Number(m[2]) - start() + 1440) % 1440; }
/** Is clock time a later than b in the Kaizen day? */
export const laterHM = (a, b) => dayMin(a) > dayMin(b);
/** Today's Kaizen day (YYYY-MM-DD), and n days from it. */
export function kzToday() { const d = kzNow(); if (d.getHours() * 60 + d.getMinutes() < start()) d.setDate(d.getDate() - 1); return ymd(d); }
export function kzAddDays(day, n) { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); }
/** Lanes: a time before the day start is the late night of the day ("01:00" → "25:00"), so Night 21:00–29:00 holds it. */
// The pivot is the day start; with a midnight day start it stays 05:00 (the lanes' old rule), so nothing moves for that setting.
const pivot = () => (start() ? pad(Math.floor(start() / 60)) + ":" + pad(start() % 60) : "05:00");
export const laneTime = (t) => (String(t) < pivot() ? pad(Number(String(t).slice(0, 2)) + 24) + String(t).slice(2) : String(t));
/** The day start as milliseconds after midnight (for "days left until the day end"). */
export const dayStartMs = () => start() * 60000;
/** The day end in words: "midnight", or e.g. "3:30 am" (texts follow the setting). */
export function dayEndText() { const s = start(); if (!s) return "midnight"; const h = Math.floor(s / 60); return `${h % 12 || 12}:${pad(s % 60)} ${h < 12 ? "am" : "pm"}`; }
