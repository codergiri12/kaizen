// EXAMPLE MODULE — the pattern for "count something another app records" (see manifest.js and EXTENDING.md).
//  1. a WATCHER reads the other app's data on a timer and publishes `reading.pages_changed` when a day's number changes
//     (deduped, in one transaction), and reports the source's health (shown in the top bar if the file is unreadable);
//  2. a MEASURED habit ("Read pages", seeded from ladder.json) turns the day's number into Zero / Min / Full / Over;
//  3. the daily match asks this module for its quests (ctx.scoring), achievements get its own metrics (ctx.metrics).
// A finished, scored day is never re-judged by late data (the core enforces that), so the watcher only has to be correct.
import fs from "node:fs";
import path from "node:path";
import { HOME } from "../../src/config.js";
import { localDate } from "../../src/time.js";
import * as H from "../../src/habits.js";
import { starterLadder } from "../../src/habitDiscipline.js";
import { setting } from "../../src/db.js";
import { moduleDefaults } from "../../src/module-files.js";
import { B } from "./lib.js";

const ID = "reading", CFG = { file: "reading-log.json", watchMs: 60000, watchDays: 7, ...moduleDefaults(ID) };
const shift = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** The other app's numbers: { "YYYY-MM-DD": pages }. Throws if the file exists but can't be read (→ source health). */
export function readLog(file = path.join(HOME, CFG.file)) {
  if (!fs.existsSync(file)) return {};                        // not set up yet: no data, no warning
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error(`${file} must be an object { "YYYY-MM-DD": pages }`);
  return j;
}

export async function init(ctx) {
  let last = {};
  const pagesOn = (day) => Number(last[day] || 0);
  // 1 · the watcher: publish only what changed, one event per (day, value)
  const watch = () => {
    let log; try { log = readLog(); ctx.events.setSourceHealth(ID, null); } catch (e) { ctx.events.setSourceHealth(ID, e.message); return; }
    const today = localDate();
    for (let i = 0; i < CFG.watchDays; i++) {
      const day = shift(today, -i), pages = Number(log[day] || 0);
      if (pages !== pagesOn(day)) ctx.tx(() => ctx.events.emit("reading.pages_changed", { day, pages }, "auto", { key: `${day}:${pages}` }));
    }
    last = log;
  };
  watch(); ctx.every(CFG.watchMs, watch);
  // 2 · the measured habit: value + this module's own levels (balance numbers: reading.levels in balance.json)
  H.provideMeasure(ID, "pages", (day) => ({ value: pagesOn(day), unit: "pages", ...B().levels }));
  H.seed(ID, starterLadder().habits.filter((h) => h.module === ID), setting("core", "practice_start", null) || localDate());
  // 3 · the daily match + achievement metrics + a small API
  ctx.scoring((day, o) => H.quests(ID, day, o));
  ctx.metrics(() => ({ pages_total: Object.values(last).reduce((a, n) => a + Number(n || 0), 0) }));
  ctx.route("GET", "/api/reading", () => ({ today: pagesOn(localDate()), levels: B().levels, file: path.join(HOME, CFG.file) }));
}
