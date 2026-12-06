// Core subscribers. Declared here in code; their places live in event_cursors.
//   backups  ← day.ended   a copy right before the first unscored day is scored (once per catch-up)
//   ladder   ← week.ended  level-ups open on that Monday (before Monday is scored)
//   scoring  ← day.ended   after backups + ladder: score and lock the day, publish day.scored
import { getDb, setting } from "./db.js";
import * as E from "./events.js";
import * as match from "./match.js";
import * as backup from "./backup.js";
import { checkLevelUps } from "./habits.js";

const pad = (n) => String(n).padStart(2, "0");
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const firstUnscored = () => { const l = getDb().prepare("SELECT MAX(date) AS d FROM rank_days").get().d; return l ? addDays(l, 1) : setting("core", "practice_start", null); };

export function wireCore({ backupDir } = {}) {
  const dir = () => (backupDir !== undefined ? backupDir : backup.backupDir());
  E.subscribe("backups", ["day.ended"], {
    // VACUUM INTO can't run inside a transaction, so the copy is made in prepare (it's idempotent: one file per day).
    prepare: (ev) => (ev.payload.day === firstUnscored() ? backup.beforeScoring(ev.payload.day, { dir: dir() }) : null),
    apply: () => {},
  });
  E.subscribe("ladder", ["week.ended"], { apply: (ev) => { checkLevelUps(ev.payload.monday); } });
  E.subscribe("scoring", ["day.ended"], {
    after: ["backups", "ladder"],
    prepare: async (ev) => match.prepareNext(ev.payload.day),
    apply: (ev, p) => {
      if (!p) return;
      const d = match.commitScored(p);
      // F32: each weekly boss beaten is its own event (XP is paid from it by src/economy/xp.js), published before day.scored.
      for (const b of d.items.filter((i) => i.kind === "boss")) E.emit("scoring", "boss.beaten", { key: `${d.date}:${b.module}`, day: d.date, module: b.module, title: b.label, rp: b.amount, season: d.season }, "auto", { key: `${d.date}:${b.module}` });
      E.emit("scoring", "day.scored", { day: d.date, result: d.result, delta: d.delta, rp: d.rpAfter, season: d.season }, "auto", { key: d.date });
      return d.date < ev.payload.day ? E.AGAIN : undefined;      // an older unscored day came first: run this event again
    },
  });
}
