// Turns a module into a habit Discipline: seeds its starter ladder once (data/ladder.json) and plugs it into the daily match.
import fs from "node:fs";
import * as H from "./habits.js";
import { moduleJson } from "./module-files.js";
const LADDER = new URL("../data/ladder.json", import.meta.url);
// the core starter ladder (data/ladder.json) + each installed module's own (modules/<id>/ladder.json)
export const starterLadder = () => [(fs.existsSync(LADDER) ? JSON.parse(fs.readFileSync(LADDER, "utf8")) : {}), ...moduleJson("ladder.json").map((m) => m.data)]
  .reduce((a, l) => ({ habits: [...a.habits, ...(l.habits || [])], reminders: [...a.reminders, ...(l.reminders || [])] }), { habits: [], reminders: [] });
export function habitDiscipline(ctx) {
  H.seed(ctx.manifest.id, starterLadder().habits.filter((h) => h.module === ctx.manifest.id));
  ctx.scoring((day, opts) => H.quests(ctx.manifest.id, day, opts));
  ctx.guardrails.register(ctx.manifest.id, {
    apply(l) {
      if (l.kind === "habit_weights") { H.applyWeights(l.target, l.meta.gain, l.meta.miss); ctx.notify(`Kaizen · ${ctx.manifest.name}`, "Habit weights changed."); }
      if (l.kind === "habit_edit") { H.applyPatch(l.target, l.meta); ctx.notify(`Kaizen · ${ctx.manifest.name}`, "Habit change applied."); }
      if (l.kind === "habit_delete") { H.archive(l.target); ctx.notify(`Kaizen · ${ctx.manifest.name}`, "Habit deleted."); }
    },
    revert() {},
  });
}
