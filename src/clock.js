// The clock: the only publisher of time. It announces every finished day, week and month, in order,
// including the ones missed while the Mac was asleep or off. Each has a dedupe key, so running it twice changes nothing.
import { getDb, setting, setSetting, tx } from "./db.js";
import { localDate } from "./time.js";
import * as E from "./events.js";

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };
const weekday = (day) => new Date(day + "T12:00:00").getDay();

/** Where to start: after the last announced day; first run → after the last scored day, else the practice start. */
function firstDue(today) {
  const last = getDb().prepare("SELECT key FROM events WHERE type = 'day.ended' AND key IS NOT NULL ORDER BY id DESC LIMIT 1").get()?.key;
  if (last) return addDays(last, 1);
  const scored = getDb().prepare("SELECT MAX(date) AS d FROM rank_days").get().d;
  if (scored) return addDays(scored, 1);
  if (!setting("core", "practice_start", null)) setSetting("core", "practice_start", today);
  return setting("core", "practice_start");
}

/** Publish every day.ended / week.ended / month.ended that is due before `today`. Returns how many were new. */
export function publishDue(today = localDate()) {
  let n = 0;
  tx(() => {
    for (let d = firstDue(today); d < today; d = addDays(d, 1)) {
      const next = addDays(d, 1);
      if (!E.emit("clock", "day.ended", { day: d }, "auto", { key: d }).duplicate) n++;
      if (weekday(next) === 1) E.emit("clock", "week.ended", { monday: next, from: addDays(next, -7) }, "auto", { key: next });
      if (next.slice(8) === "01") E.emit("clock", "month.ended", { month: d.slice(0, 7) }, "auto", { key: d.slice(0, 7) });
    }
  });
  return n;
}

/** On start, on wake and every minute: publish what's due, then deliver it. */
export async function catchUp(today = localDate()) {
  publishDue(today);
  await E.dispatch();
}
