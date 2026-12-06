import { createEngine, MIGRATIONS } from "./engine.js";
import { handleChat } from "./chat.js";
import { LOG_PROMPT, cleanLog } from "./goalparse.js";
import { localDate, dayStart, now } from "../../src/time.js";
import * as H from "../../src/habits.js";
import { starterLadder } from "../../src/habitDiscipline.js";
import { setting } from "../../src/db.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const hasLearnedSkill = () => fs.existsSync(path.join(os.homedir(), ".claude/skills/learned"));   // optional Claude Code integration

export let engine;

export async function init(ctx) {
  ctx.migrate(MIGRATIONS);
  engine = createEngine(ctx);
  const E = engine, r = ctx.route;
  // Achievement counts (since the epoch): goals finished, minutes learned.
  ctx.metrics(({ from, today }) => {
    let minutes = 0;
    for (let d = new Date(from + "T12:00:00"); ; d.setDate(d.getDate() + 1)) {
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (day > today) break; minutes += E.dayStatus(day).minutes;
    }
    return { goals_done: ctx.db.prepare("SELECT COUNT(*) AS n FROM learn_goals WHERE status = 'done' AND done_at >= ?").get(dayStart(from)).n, minutes_learned: minutes };
  });
  // Daily match (F26): "Learn" is an auto-measured habit: minutes from the timer/sessions → Zero / Min / Full / Over,
  // with streaks, never-miss-twice and tags like any habit. Learning keeps owning its target (Full).
  H.provideMeasure("learning", "minutes", (day) => { const st = E.dayStatus(day), lv = E.levelsFor(day); return { value: st.minutes, unit: "min", ...lv }; });
  H.seed("learning", starterLadder().habits.filter((h) => h.module === "learning"), setting("core", "practice_start", null) || localDate());
  ctx.scoring((day, o) => H.quests("learning", day, o));

  r("GET", "/api/learning", () => ({ ...E.overview(), learnedSkill: hasLearnedSkill() }));   // the page mentions /learned only when that skill is installed
  r("GET", "/api/learning/day", ({ query }) => E.dayLog(query?.get?.("day") || localDate()));   // a day's log: blocks, sources, notes
  r("POST", "/api/learning/target", ({ body }) => E.setTarget(body.day || localDate(), body.minutes));
  r("POST", "/api/learning/timer/start", () => E.startTimer());
  r("POST", "/api/learning/timer/stop", () => E.stopTimer());
  r("POST", "/api/learning/timer/discard", () => E.discardTimer());   // don't count the waiting timer time at all
  r("POST", "/api/learning/timer/note", async ({ body }) => {
    const goals = E.goals().filter((g) => g.status !== "done").map((g) => g.title);
    let l = { goal: null, units: null };
    try { l = cleanLog(await ctx.ai.json("log", LOG_PROMPT(body.learned || "", goals), { noCache: true }), body.learned || "", goals); } catch {}
    const r = E.noteTimer({ learned: body.learned, goal: l.goal });
    const u = r.counted && l.units && l.goal ? E.addUnits({ goal: l.goal, units: l.units, source: "timer", note: body.learned }) : null;
    return { ...r, goal: l.goal, units: u };
  });
  r("POST", "/api/learning/chat", ({ body }) => handleChat(ctx, E, body.text));
  r("POST", "/api/learning/goals", ({ body }) => ({ id: E.addGoal({ title: body.title, target: body.target ? Number(body.target) : null, unit: body.unit || null, due: body.due || null }) }));
  r("DELETE", "/api/learning/goals/:id", ({ params }) => (E.removeGoal(Number(params.id)), { ok: true }));
  r("POST", "/api/learning/goals/order", ({ body }) => (E.reorderGoals(body.ids || []), { ok: true }));
  r("POST", "/api/learning/goals/:id", ({ params, body }) => {
    if ("color" in body) E.setGoalColor(Number(params.id), body.color);
    if (body.status) E.setGoalStatus(Number(params.id), body.status);
    return { ok: true };
  });
  // /learned skill: scan (read-only, minutes computed here) then submit (verdicts + optional reading time)
  r("POST", "/api/learning/session/scan", ({ body }) => E.scan(body));
  r("POST", "/api/learning/session/submit", ({ body }) => E.submit(body));

  // timer ticks every 30 s (active Mac time only); evening reminders if today isn't on target
  ctx.every(30_000, () => E.tickTimer());
  ctx.every(60_000, () => {
    const d = new Date(now()), hm = d.getHours() * 60 + d.getMinutes();   // the app clock (sandbox time machine aware)
    for (const [at, key] of [[22 * 60, "r1"], [23 * 60 + 30, "r2"]]) {
      if (hm < at || hm > at + 20) continue;
      const tag = `${localDate()}:${key}`;
      if (ctx.setting("last_reminder_" + key) === tag) continue;
      ctx.setSetting("last_reminder_" + key, tag);
      const s = E.dayStatus(localDate());
      // the /learned hint only when that optional Claude Code skill is installed (~/.claude/skills/learned)
      if (!s.hit) ctx.notify("Kaizen · Learning", `${s.minutes}/${s.target} min today. ${hasLearnedSkill() ? "Run /learned in your study session, or log offline study." : "Start the timer, or log what you studied."}`);
    }
  });
}
