// Learning chat: local AI turns a message into actions (goals, offline logs, questions).
// Guard: the model may NOT invent what was learned. Its "learned" text must be grounded in the user's own words.
import { localDate, now, addDays, pastDayRef } from "../../src/time.js";
import { GOAL_PROMPT, cleanGoal, LOG_PROMPT, cleanLog } from "./goalparse.js";
import * as B from "../../src/balance/index.js";
import { moduleDefaults } from "../../src/module-files.js";
/** How many days back a message says it happened ("yesterday" 1, "day before yesterday" 2, "N days ago" N), else 0. */
const pastDay = (t) => pastDayRef(t);   // shared rule (src/time.js): yesterday, N days ago, last night, weekdays, dates…

export const CHAT_PROMPT = (msg, goals, today) => `You are the Learning assistant inside a habit game. Turn the user's message into JSON actions.
Actions:
 {"action":"add_goal","title":"<short>","target":<number or null>,"unit":"<designs|problems|chapters|hours|null>","due":"YYYY-MM-DD or null"}
 {"action":"update_goal","goal":"<exact goal title from the list>","status":"todo|learning|done"}
 {"action":"log","topic":"<short>","minutes":<int or null>,"learned":"<what was learned, using ONLY the user's words>","goal":"<goal title from the list or null>","is_learning":true|false}
 {"action":"query","question":"<what they ask>"}
Rules:
- Minutes as integers (1h = 60, 1h20m = 80). If no duration is given, minutes = null. Never guess a duration.
- "learned" must only restate what the user wrote. If they did not say what they learned, learned = "". Never add details.
- A message that only changes a goal's status ("started X", "finished X", "mark X done") is update_goal, NOT log.
- Building/fixing the user's own tools, entertainment, chatting, trips are NOT learning (is_learning false).
Today is ${today}. Current goals: ${JSON.stringify(goals)}
User message: ${msg}
Reply JSON: {"actions":[...]}`;

const STOP = new Set("the a an and or of to in on for with my i me it is was did then about from at by this that some".split(" "));
const words = (s) => String(s || "").toLowerCase().match(/[a-z0-9+#.-]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) || [];
/** Share of the model's "learned" words that actually appear in the user's message. */
export function grounded(learned, msg) {
  const lw = words(learned); if (!lw.length) return 1;
  const mw = new Set(words(msg));
  return lw.filter((w) => mw.has(w) || [...mw].some((m) => m.startsWith(w.slice(0, 5)) || w.startsWith(m.slice(0, 5)))).length / lw.length;
}

export async function handleChat(ctx, E, text) {
  const msg = String(text || "").trim().slice(0, 600);
  if (!msg) return { reply: "Type what you learned, a goal, or a question." };
  ctx.db.prepare("INSERT INTO learn_chat (ts, role, text) VALUES (?, 'you', ?)").run(now(), msg);
  const cmd = msg.match(/^@(add-goal|log|start|done)\b\s*(.*)$/i);
  if (cmd) return say(await command(ctx, E, cmd[1].toLowerCase(), cmd[2].trim()));
  // Claude (the CLI, a cloud service) only if switched on in modules/learning/defaults.json (useClaude); otherwise — and as the
  // fallback — the local model. Same guards either way.
  let actions = [], via = "Claude";
  const prompt = CHAT_PROMPT(msg, E.goals().filter((g) => g.status !== "done").map((g) => g.title), localDate());
  try { if (!moduleDefaults("learning").useClaude) throw new Error("Claude is off"); actions = (await ctx.ai.claudeJson(prompt))?.actions || []; }
  catch (e1) {
    via = "local AI";
    try { actions = (await ctx.ai.json("learning-chat", prompt, { noCache: true }))?.actions || []; }
    catch (e2) { return say("The local AI didn't answer (is Ollama running?). Nothing was saved."); }
  }
  const out = [];
  // Deterministic fixes for the model's known slips.
  const UNITS = ["designs", "problems", "chapters", "hours", "videos", "topics"];
  for (const a of actions) {
    if (a.action === "update_goal") {
      if (/\b(start(ed|ing)?|began|begin)\b/i.test(msg)) a.status = "learning";
      if (/\b(finish(ed)?|complet(ed|e)|done)\b/i.test(msg)) a.status = "done";
    }
    if (a.action === "add_goal" && !UNITS.includes(String(a.unit || "").toLowerCase())) { a.unit = null; if (!/\b\d+\s*(designs?|problems?|chapters?|hours?|videos?|topics?)\b/i.test(msg)) a.target = null; }
  }
  for (const a of actions) {
    try {
      if (a.action === "add_goal") { E.addGoal(a); out.push(`Goal added: “${a.title}”${a.due ? ` (by ${a.due})` : ""}.`); }
      else if (a.action === "update_goal") {
        const g = E.findGoal(a.goal); if (!g) { out.push(`I couldn't find a goal called “${a.goal}”.`); continue; }
        E.setGoalStatus(g.id, a.status); out.push(`“${g.title}” → ${{ todo: "to learn", learning: "learning", done: "done ✓" }[a.status]}.`);
      } else if (a.action === "log") {
        // No backfill: a log that says it happened on an earlier day is refused, never counted for today (NB8 e2e:
        // "30 min yesterday" used to be logged as today's time).
        if (pastDay(msg) > Math.max(0, Number(B.get("ladder.backfillDays", 0)) || 0)) { out.push("Only today can be logged: a day is final at the day end (no backfill)."); continue; }
        if (a.is_learning === false) { out.push(`Not counted: “${a.topic}” isn't learning.`); continue; }
        if (!(a.minutes > 0)) { out.push(`How long did you spend on ${a.topic || "that"}? Add the time and send again.`); continue; }
        const learned = grounded(a.learned, msg) >= 0.6 ? a.learned : "";
        if (!learned) { out.push(`Add a line about what you actually learned in “${a.topic}” and it will count.`); continue; }
        const r = E.logTyped({ minutes: a.minutes, topic: a.topic, learned, goal: a.goal });
        out.push(r.added === r.asked ? `Logged ${r.added} min: ${a.topic}.` : r.added > 0 ? `Logged ${r.added} of ${r.asked} min: typed time is capped at 60 min a day (${r.capLeft} left).` : `Not added: today's 60 min of typed time is used up. Measured time (/learned, timer) has no cap.`);
      } else if (a.action === "query") out.push(answer(E));
    } catch (e) { out.push(e.message); }
  }
  return say((out.join("\n") || "I didn't catch anything to do there. Try “add goal: …”, “read X for 30 min, learned …” or a question.") + (via === "local AI" ? "\n(Claude was unavailable, so the local AI handled this.)" : ""));

  function say(reply) { ctx.db.prepare("INSERT INTO learn_chat (ts, role, text) VALUES (?, 'kaizen', ?)").run(now(), reply); return { reply }; }
}

function answer(E) {
  const o = E.overview();
  const tracked = o.week.filter((d) => d.tracked), hits = tracked.filter((d) => d.hit).length;
  const parts = [`This week: on target ${hits}/${tracked.length} tracked days, ${tracked.reduce((s, d) => s + d.minutes, 0)} min total.`];
  if (o.lacking.length) parts.push(`Neglected (no time in 14+ days): ${o.lacking.map((g) => g.title).join(", ")}.`);
  if (o.byTopic.length) parts.push(`Most time (30 days): ${o.byTopic.slice(0, 3).map((t) => `${t.topic} ${t.minutes}m`).join(", ")}.`);
  return parts.join(" ");
}

/** @commands: the intent is known, so the local model only extracts fields and code checks them. */
export async function command(ctx, E, name, text) {
  const goals = E.goals().filter((g) => g.status !== "done");
  if (name === "start" || name === "done") {
    // A goal by name; generic words ("learn", "solve", "problems"…) never pick one on their own (e2e CH-L20/L21).
    const GENERIC = new Set("learn learning read reading solve solving study practice problems problem designs design basics book books course the and for with".split(" "));
    const named = (x) => x.title.toLowerCase().match(/[a-z0-9+#]{3,}/g)?.filter((w) => !GENERIC.has(w)).some((w) => new RegExp(`\\b${w}`, "i").test(text)) || false;
    const pool = E.goals().filter((x) => name === "start" ? x.status !== "learning" : x.status !== "done"), hits = pool.filter(named);
    if (hits.length > 1) return `Which one? “${text}” matches ${hits.map((x) => x.title).join(" and ")}.`;
    const g = hits[0];
    if (!g) return `No goal matches “${text}”. Your goals: ${goals.map((x) => x.title).join(", ") || "none"}.`;
    E.setGoalStatus(g.id, name === "start" ? "learning" : "done");
    return `“${g.title}” → ${name === "start" ? "learning" : "done ✓"}.`;
  }
  if (!text) return name === "add-goal" ? "Write the goal after @add-goal, e.g. “@add-goal 30 LLD designs by end of March”." : "Write what you studied after @log, e.g. “@log solved 3 DSA problems 45 min, sliding window”.";
  const askAI = async (task, prompt) => { try { return await ctx.ai.json(task, prompt, { noCache: true }); } catch { return null; } };
  if (name === "add-goal") {
    const raw = await askAI("add-goal", GOAL_PROMPT(text));
    if (!raw) return "Your local AI isn't answering right now, so nothing was saved. Try again in a moment.";
    const g = cleanGoal(raw, text, new Date(localDate() + "T12:00:00"));   // "in 2 weeks" counts from the Kaizen day, not the calendar one
    if (!g.title) return "I couldn't read a goal there. Try “@add-goal learn Kafka by 15 Feb”.";
    E.addGoal(g);
    return `Goal added: “${g.title}”${g.target ? ` · ${g.target} ${g.unit || ""}` : ""}${g.due ? ` · due ${g.due}` : ""}.`;
  }
  // @log
  const raw = await askAI("log", LOG_PROMPT(text, goals.map((g) => g.title)));
  if (!raw) return "Your local AI isn't answering right now, so nothing was saved. Try again in a moment.";
  const l = cleanLog(raw, text, goals.map((g) => g.title)), parts = [];
  // "yesterday" / "N days ago": refused beyond Balance ladder.backfillDays (0 since 5 Dec = today only).
  const back = pastDayRef(text);
  const day = back ? addDays(localDate(), -back) : null;   // Kaizen days (a day ends at the configured day start)
  { const max = Math.max(0, Number(B.get("ladder.backfillDays", 0)) || 0); if (back > max) return max ? `Only today and the previous ${max} days can be logged.` : "Only today can be logged: a day is final at the day end (no backfill)."; }
  if (l.minutes) {
    if (!l.learned) parts.push(`${l.minutes} min not counted: add what you learned (e.g. “sliding window, two pointers”).`);
    else { const r = E.logTyped({ minutes: l.minutes, topic: l.topic, learned: l.learned, goal: l.goal, day }); parts.push(r.added === r.asked ? `Logged ${r.added} min${l.goal ? ` → ${l.goal}` : ""}.` : r.added > 0 ? `Logged ${r.added} of ${r.asked} min (typed time is capped at 60/day).` : "Not added: today's 60 min of typed time is used up."); }
  }
  if (l.units > 50) parts.push(`${l.units} at once isn't counted (at most 50 per log).`);
  else if (l.units && l.goal) { const u = E.addUnits({ goal: l.goal, units: l.units, source: "typed", note: text, day }); if (u) parts.push(`${u.goal}: +${u.added}${u.target ? ` (${u.total}/${u.target})` : ` (${u.total} done)`}.`); }
  return parts.join(" ") || "Nothing to count there: add the time (“45 min”) and what you learned, or what you completed (“solved 2 problems”).";
}
