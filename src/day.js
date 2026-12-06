// The Day screen (home): today's timetable across every Discipline. A VIEW only: it never scores.
// Habits come from src/habits.js; other Disciplines show their quests from the daily-match hook (questsFor).
import { ICON_LIST, habitIconName } from "../public/habit-icons.js";
import * as H from "./habits.js";
import { registry } from "./disciplines.js";
import { questsFor } from "./scoring.js";
import { localDate, pastDayRef, now } from "./time.js";
import * as R from "./reminders.js";
import { poolOf, ladderRules } from "./ladder.js";
import fs from "node:fs";
import { setting } from "./db.js";
import { sources, amountFor } from "./economy/xp.js";

/** What a special quest (taster) pays: the XP source whose rule matches a taster outcome (0 if none is configured). */
const tasterXp = () => { const r = sources()["habit.tasted"]; return r ? amountFor(r, {}) || 0 : 0; };
const HOME = JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8")).home;

const pad = (n) => String(n).padStart(2, "0");
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export async function dayView(day = localDate()) {
  const disciplines = registry();
  const habitModules = new Set(H.list(null, { all: true }).map((h) => h.module));
  const items = [];
  for (const h of H.list()) {
    const st = H.status(h, day);
    if (st.locked) continue;                     // future rungs and retired steps live on the Discipline pages, not on Day
    items.push({ type: "habit", id: h.id, key: h.key, module: h.module, title: h.title, area: h.area, kind: h.kind, softX: h.soft_x, miss: h.miss || null, time: h.time, deadline: h.deadline,
      schedule: H.scheduleText(h.schedule), scheduleType: h.schedule.type, waiting: h.waiting, spec: h.spec, ...st });
  }
  for (const d of disciplines) {
    if (habitModules.has(d.id)) continue;
    for (const q of (await questsFor(d.id, day, { live: true })) || []) if (q.type !== "bonus") items.push({ type: "quest", module: d.id, key: q.key, title: q.label.replace(/\s*\([^)]*\)\s*$/, ""), label: q.label,
      done: !!q.done, due: true, auto: true, progress: q.progress || null });
  }
  const pools = Object.keys(ladderRules().pools || {});
  const tasters = pools.flatMap((p) => H.tastersOn(p, day)).map((t) => ({ id: t.habit.id, module: t.habit.module, title: t.habit.title, min: t.habit.spec.min?.[0] || t.habit.title, level: t.habit.level, done: t.done }));
  return { day, disciplines, items, reminders: R.forDay(day), tasters, ladders: pools.map((p) => H.ladderStatus(p, day)), backfillDays: ladderRules().backfillDays, xp: { taster: tasterXp() },
    lanes: setting("core", "home_lanes", null) || { lanes: HOME.lanes, rest: HOME.rest } };
}

const HABIT_PROMPT = (text) => `Extract ONE daily-life habit from the text.
Return JSON: {"title": str, "discipline": "body" | "mind" | "home", "area": str or null}
Rules: body = things done with your body (exercise, food, sleep, wake, bath, sunlight); mind = attention (meditation, prayer, chanting, journaling, reading);
home = your space and things (cleaning, laundry, kitchen prep, groceries, bills). title: short, Title Case, no times or days in it.
Text: ${text}`;
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// F11: the interview's first draft. The local AI reads free text; code parses times/days/numbers. the player confirms every field.
const DRAFT_PROMPT = (text) => `A person describes ONE habit for a levelled habit game. Extract it.
Return JSON: {"title": str, "discipline": "body" | "mind" | "home", "area": str or null,
 "full": str (the normal target, short), "min": [str] (1-3 tiny versions that still count, e.g. "1 pushup", "2 min"), "over": str or null (going beyond Full),
 "measure": {"unit": str, "min": number, "full": number, "over": number or null} or null (only if it is naturally a number like litres, km, minutes),
 "icon": one of ${ICON_NAMES().join(", ")} (the picture that best shows the habit)}
Rules: body = exercise, food, water, sleep, wake, bath, grooming; mind = meditation, prayer, breathing, reading, journaling; home = cleaning, laundry, kitchen prep.
title: short Title Case, no times. Min must be MUCH smaller than Full. Text: ${text}`;
/** The icon names a habit can wear (public/habit-icons.js, shared with the editor's picker). */
const ICON_NAMES = () => ICON_LIST().map(([n]) => n);
export async function draftHabit(ai, text) {
  let g = {};
  try { g = await ai.json("habit-draft", DRAFT_PROMPT(text), { noCache: true }); } catch {}
  const p = parseHabitText(text), t = text.toLowerCase();
  let schedule = p.schedule, m;
  if ((m = t.match(/\b(\d)\s*(?:x|times|days?)\s*(?:a|per|\/)\s*week\b/))) schedule = { type: "weekly", times: Number(m[1]) };
  if (/\bmonthly\b|\bevery month\b/.test(t)) schedule = { type: "monthly", dates: [1] };
  let mins = Array.isArray(g.min) ? g.min.filter((x) => typeof x === "string" && x.trim()).slice(0, 3) : [];
  // Code beats the model on what the user literally said: "at least 2 minutes" is the Min.
  const least = text.match(/\bat\s*least\s+([0-9.]+\s*[a-z]+(?:\s+[a-z]+)?)/i);
  if (least) mins = [least[1].trim().replace(/\s+(a|per|every)$/i, ""), ...mins.filter((x) => x.toLowerCase() !== least[1].trim().toLowerCase())].slice(0, 3);
  const draft = { title: String(g.title || text.replace(/[,.].*$/, "")).trim().slice(0, 60), module: ["body", "mind", "home"].includes(g.discipline) ? g.discipline : "body",
    area: g.area || null, kind: p.kind, softX: p.softX, schedule, time: p.time, lockMinutes: p.lockMinutes, gain: p.gain, miss: p.miss, level: p.level,
    spec: { full: g.full || "", min: mins, over: g.over || "", ...(g.measure && Number.isFinite(Number(g.measure.full)) ? { measure: g.measure } : {}) } };
  // Code beats the model on numbers the person said: "at least 1.5" is a measured habit's Min (e2e CH-A11).
  // Icon ("I want to see the icon it is selecting"): the name rules win when they match (hand-tuned for his habits);
  // otherwise the model's pick from the icon list, so a new kind of habit doesn't fall back to the plain Discipline icon.
  const aiIcon = typeof g.icon === "string" && ICON_NAMES().includes(g.icon) ? g.icon : null;
  if (!habitIconName(draft.title) && aiIcon) draft.spec.icon = aiIcon;
  const leastN = text.match(/\bat\s*least\s+([0-9]+(?:\.[0-9]+)?)/i);
  if (draft.spec.measure && leastN) draft.spec.measure = { ...draft.spec.measure, min: Number(leastN[1]) };
  return { text, draft, aiIcon, aiIconSaid: g.icon ?? null, aiFields: Object.keys(g).length ? ["title", "module", "area", "full", "min", "over", ...(draft.spec.measure ? ["measure"] : [])] : [] };
}

/** Code-side parsing of the parts models get wrong: kind, X, days, time. */
export function parseHabitText(text) {
  const t = text.toLowerCase();
  // "never skip" must not make it Soft (e2e CH-A16): only "soft", "skips allowed/ok" or "N days in a row / window".
  const kind = /\b(bonus|optional|nice to have)\b/.test(t) ? "bonus" : /\bsoft\b|\bskips?\s+(?:allowed|ok|okay)\b|\b\d+\s*days? (in a row|window)/.test(t) ? "soft" : "forcing";
  const x = (t.match(/\b(?:x\s*=?\s*|soft\s*)(\d+)\b|\b(\d+)\s*days? (?:in a row|window)/) || []).slice(1).find(Boolean);
  // Day names: full names always; a short one ("sun", "sat", "wed") only in a list of days or after on/every/each, so
  // "morning sun" or "sat down" is not a schedule (e2e CH-A17).
  const dm = [...t.matchAll(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)s?\b/g)];
  const found = dm.filter((m) => m[1].length > 5 || dm.length > 1 || /\b(on|every|each)\s+$/.test(t.slice(0, m.index))).map((m) => DAYS[m[1].slice(0, 3)]);
  const schedule = found.length ? { type: "days", days: [...new Set(found)].sort() } : /\bweekly\b/.test(t) ? { type: "days", days: [0] } : { type: "daily" };
  let time = null, m;
  // A clock time: "7:30" (colon), or "7.30 am/pm"; a plain decimal like "2.25 litres" is never a time (e2e CH-A14).
  if ((m = t.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/) || t.match(/\b(\d{1,2})\.(\d{2})\s*(am|pm)\b/))) time = `${(Number(m[1]) % 12) + (m[3] === "pm" ? 12 : m[3] === "am" ? 0 : Number(m[1]) === 12 ? 12 : 0)}:${m[2]}`;
  else if ((m = t.match(/\b(\d{1,2})\s*(am|pm)\b/))) time = `${(Number(m[1]) % 12) + (m[2] === "pm" ? 12 : 0)}:00`;
  if (time && !/(am|pm)/.test(t) && (m = t.match(/\b(\d{1,2}):(\d{2})\b/))) time = `${m[1]}:${m[2]}`;
  const lock = (t.match(/\block(?:ed)?\s*(\d+)|\bwithin\s*(\d+)\s*min/) || []).slice(1).find(Boolean);
  // Weights and level when the person says them ("medium weight" in the chat was lost). Code, not the model:
  // "gain big", "miss medium", "big gain", "medium weight" (both), "level 2" / "L2".
  const W = "(tiny|small|medium|big|huge)";
  const gain = (t.match(new RegExp(`\\bgain\\s*(?:weight\\s*)?:?\\s*${W}\\b`)) || t.match(new RegExp(`\\b${W}\\s+gain\\b`)) || [])[1]
    || (t.match(new RegExp(`\\b${W}\\s+weights?\\b`)) || t.match(new RegExp(`\\bweights?\\s*:?\\s*${W}\\b`)) || [])[1] || null;
  const miss = (t.match(new RegExp(`\\bmiss\\s*(?:weight\\s*)?:?\\s*${W}\\b`)) || t.match(new RegExp(`\\b${W}\\s+miss\\b`)) || [])[1]
    || (t.match(new RegExp(`\\b${W}\\s+weights?\\b`)) || t.match(new RegExp(`\\bweights?\\s*:?\\s*${W}\\b`)) || [])[1] || null;
  const level = Number((t.match(/\b(?:level|lvl|l)\s*(\d{1,2})\b/) || [])[1]) || null;
  return { kind, softX: x ? Number(x) : 3, schedule, time: time ? time.padStart(5, "0") : null, lockMinutes: lock ? Number(lock) : null, gain, miss, level };
}

// ---------- @edit: several changes in one message ----------
const EDIT_PROMPT = (text, habits) => `Split a request into one operation per habit. The user's habits: ${JSON.stringify(habits)}.
Return JSON: {"ops": [{"habit": "<habit name>", "action": "edit" | "delete", "text": "<the words of the request about this habit>", "new_name": "<new name if renamed, else null>", "reason": "<the 'because ...' words that belong to THIS habit, else null>"}]}
Rules: one op per habit mentioned; "delete", "remove", "drop" = delete; everything else = edit. Copy the user's words into "text" (don't summarise).
If the request names something that is NOT in the list, put the name exactly as the user wrote it (never swap in a different habit).
Request: ${text}`;
const DAY_RE = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)s?\b/g;
/** Only the fields a fragment actually mentions (so "move gym to 7am" changes the time and nothing else). */
export function parseEditText(t0) {
  const t = t0.toLowerCase(), out = {};
  let m;
  if ((m = t.match(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/))) out.time = `${String((Number(m[1]) % 12) + (m[3] === "pm" ? 12 : m[3] === "am" ? 0 : Number(m[1]) === 12 ? 12 : 0)).padStart(2, "0")}:${m[2]}`;
  else if ((m = t.match(/\b(\d{1,2})\s*(am|pm)\b/))) out.time = `${String((Number(m[1]) % 12) + (m[2] === "pm" ? 12 : 0)).padStart(2, "0")}:00`;
  if (/\bno time\b|\banytime\b|\bremove (the )?time\b/.test(t)) out.time = null;
  if (/\bforcing\b|\bmust\b|\bcompulsory\b/.test(t)) out.kind = "forcing";
  else if (/\bsoft\b/.test(t)) out.kind = "soft";
  else if (/\bbonus\b|\boptional\b/.test(t)) out.kind = "bonus";
  if ((m = t.match(/\b(?:x\s*=?\s*|soft\s*)(\d+)\b|\b(\d+)\s*(?:days?|skips?)\s*(?:in a row|window|skip)?\b/)) && (out.kind === "soft" || /skip|soft|in a row|window|\bx\b/.test(t))) out.softX = Number(m[1] || m[2]);
  const days = [...t.matchAll(DAY_RE)].map((x) => ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(x[1].slice(0, 3)));
  if (/\b(daily|every ?day)\b/.test(t)) out.days = [0, 1, 2, 3, 4, 5, 6];
  else if (/\bweekdays\b/.test(t)) out.days = [1, 2, 3, 4, 5];
  else if (/\bweekends?\b/.test(t)) out.days = [0, 6];
  else if (days.length) out.days = [...new Set(days)];
  if (/\b(no lock|unlock|remove (the )?lock)\b/.test(t)) out.lockMinutes = null;
  else if ((m = t.match(/\block(?:ed)?\s*(?:to|of)?\s*(\d+)|\bwithin\s*(\d+)\s*min/))) out.lockMinutes = Number(m[1] || m[2]);
  if ((m = t.match(/\b(?:to|into|under)\s+(body|mind|home)\b/))) out.module = m[1];
  if ((m = t.match(/\barea\s+(?:to\s+)?([a-z][a-z ]{1,20}?)(?:[,.;]|$|\s+and\b)/))) out.area = m[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
  return out;
}

/** Split the user's text into clauses; a clause naming no habit belongs to the habit named just before it. → Map(habitId → text) */
function ownClauses(body, habits) {
  const names = (h) => (h.title.toLowerCase().match(/[a-z0-9]{3,}/g) || []).map((w) => w.slice(0, 4));
  const out = new Map(); let owner = null;
  for (const c of body.split(/[,;]|\band\b|\bthen\b|\balso\b/i)) {
    const lc = c.toLowerCase(), hit = habits.find((h) => names(h).some((w) => lc.includes(w)));
    if (hit) owner = hit.id;
    if (owner != null) out.set(owner, `${out.get(owner) || ""} ${c}`);
  }
  return out;
}

export async function dayChat(ai, text, guardrails) {
  const m = String(text || "").trim().match(/^@(done|undo|add-habit|weights|remove|edit)\b\s*(.*)$/i);
  if (!m) return { reply: "Commands: @done <habit> (add “min”, “over” or a number; today only) · @undo <habit> · @add-habit <habit, kind, days, time> · @weights <habit> <gain> <miss> · @edit <changes> · @remove <habit> because …" };
  const cmd = m[1].toLowerCase(), rest = m[2].trim();
  if (cmd === "edit") {
    if (!rest) return { ok: false, reply: "e.g. “@edit move gym to 7am, rename cold bath to ice bath, delete sunlight”" };
    const body = rest;
    let ops = [];
    try { ops = (await ai.json("edit-habits", EDIT_PROMPT(body, H.list().map((h) => h.title)), { noCache: true })).ops || []; } catch {}
    // Code checks the AI: a habit counts only if the user's own words match its name (no "closest" guesses).
    const named = (h) => { const tw = (body.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
      return (h.title.toLowerCase().match(/[a-z0-9]{3,}/g) || []).some((w) => tw.some((t) => t === w || (Math.min(t.length, w.length) >= 3 && (t.startsWith(w.slice(0, 4)) || w.startsWith(t.slice(0, 4)))))); };
    if (!ops.length) return { ok: false, reply: "I couldn't read that. Try one change per habit, e.g. “@edit gym at 7am, meditation soft 3 days”." };
    const lines = [];
    for (const op of ops) {
      const h = [H.find(op.habit || ""), H.find(op.text || "")].find((x) => x && named(x));
      if (!h) { const said = (op.text && body.toLowerCase().includes(String(op.text).toLowerCase().slice(0, 12)) ? op.text : null) || body; lines.push(`✗ No habit of yours matches “${String(said).trim()}”. Your habits: ${H.list().map((x) => x.title).join(", ")}.`); continue; }
      const reason = String(op.reason || (ops.length === 1 ? (body.match(/\bbecause\b(.*)$/i) || [])[1] || "" : "")).replace(/^\s*because\s*/i, "").trim();
      try {
        if (op.action === "delete") { const r = H.remove(h.id, guardrails, reason); lines.push(r.pending ? `⏳ delete ${h.title}: applies in 1 hour` : `✓ deleted ${h.title}`); continue; }
        // Read changes from the AI's fragment AND from the user's own clause that names this habit (whichever says more).
        const clause = ownClauses(body, H.list()).get(h.id) || "";
        const strip = (x) => String(x || "").replace(/\bbecause\b.*$/i, "");
        const patch = { ...parseEditText(strip(clause)), ...parseEditText(strip(op.text)) };
        const nn = op.new_name && /\b(rename|call it|name it|renamed?)\b/i.test((op.text || "") + " " + body) ? String(op.new_name).trim() : null;
        if (nn && nn.toLowerCase() !== h.title.toLowerCase()) patch.title = nn.replace(/\b\w/g, (c) => c.toUpperCase());
        if (!Object.keys(patch).length) { lines.push(`✗ ${h.title}: no change I could read in “${op.text}”`); continue; }
        const r = H.update(h.id, patch, guardrails, reason);
        const what = Object.entries(patch).map(([k, v]) => `${{ title: "name", softX: "X", lockMinutes: "lock", module: "Discipline" }[k] || k} → ${Array.isArray(v) ? v.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(" ") : v ?? "none"}`).join(", ");
        lines.push(r.pending ? `⏳ ${h.title}: ${what} (easier: applies in 1 hour)` : `✓ ${h.title}: ${what}`);
      } catch (e) { lines.push(`✗ ${h.title}: ${e.message}${e.code === "reason" ? " Add “because …”." : ""}`); }
    }
    return { ok: !lines.every((l) => l.startsWith("✗")), reply: lines.join("\n") };
  }
  if (cmd === "remove") {
    const reason = (rest.match(/\bbecause\b(.*)$/i) || [])[1] || "";
    const h = H.find(rest.replace(/\bbecause\b.*$/i, ""));
    if (!h) return { ok: false, reply: `Which habit? Your habits: ${H.list().map((x) => x.title).join(", ")}.` };
    try { const r = H.remove(h.id, guardrails, reason); return r.pending ? { ok: true, reply: `Deleting ${h.title}: applies in 1 hour (a weekly loosen).` } : { ok: true, reply: `Deleted ${h.title}. (Its history is kept.)` }; }
    catch (e) { return { ok: false, reply: `${e.message}${e.code === "waiting" ? "" : " Add “because …”."}` }; }
  }
  if (cmd === "weights") {
    const lv = [...rest.toLowerCase().matchAll(/\b(tiny|small|medium|big|huge)\b/g)].map((x) => x[1]);
    const reason = (rest.match(/\bbecause\b(.*)$/i) || [])[1] || "";
    const h = H.find(rest.replace(/\b(tiny|small|medium|big|huge)\b|\bbecause\b.*$/gi, ""));
    if (!h) return { ok: false, reply: `Which habit? e.g. “@weights gym big medium”. Your habits: ${H.list().map((x) => x.title).join(", ")}.` };
    if (!lv.length || (h.kind !== "bonus" && lv.length < 2)) return { ok: false, reply: h.kind === "bonus" ? `“@weights ${h.title.toLowerCase()} small”: a bonus only has a gain.` : `Give gain then miss, e.g. “@weights ${h.title.toLowerCase()} big medium” (tiny · small · medium · big · huge).` };
    let r; try { r = H.setWeights(h.id, lv[0], lv[1] || null, guardrails, reason); }
    catch (e) { return { ok: false, reply: `${e.message}${/reason/i.test(e.message) && !reason ? " Add “because …”." : ""}` }; }
    return r.pending ? { ok: true, reply: `Making ${h.title} easier: applies in 1 hour (a weekly loosen).` } : { ok: true, reply: `${h.title}: gain ${r.gain}${h.kind !== "bonus" ? `, miss ${r.miss}` : ""}. It scores from now on.` };
  }
  if (cmd === "add-habit") {
    if (!rest) return { reply: "e.g. “@add-habit cold bath at 8am, 2 days a week”" };
    const d = await draftHabit(ai, rest);
    return { ok: true, reply: "Drafted it: check each answer, then save.", interview: d };
  }
  // Which day ( e2e): "yesterday", "day before yesterday", "N days ago" — refused beyond Balance ladder.backfillDays (0 since today only).
  const back = pastDayRef(rest, now(), H.list().map((h) => h.title));   // any phrasing of an earlier day, a habit's own name excluded
  const backMax = ladderRules().backfillDays;
  if (back > backMax) return { ok: false, reply: backMax ? `Only today and the previous ${backMax} days can be ${cmd === "undo" ? "changed" : "logged"} (offline days).` : `Only today can be ${cmd === "undo" ? "changed" : "logged"}: a day is final at the day end (no backfill).` };
  const name = rest.replace(/\bday before yesterday\b|\byesterday\b|\b\d+\s*days? ago\b/gi, "");
  const found = H.matches(name.replace(/\b(min|minimum|over|full)\b|\b\d+(?:\.\d+)?\b/gi, ""));
  if (found.length > 1) return { ok: false, reply: `Which one? “${rest}” matches ${found.map((x) => x.title).join(" and ")}. Use more of the name.` };
  const h = found[0];
  if (!h) return { ok: false, reply: `No habit matches “${rest}”. Your habits: ${H.list().map((x) => x.title).join(", ")}.` };
  const day = addDays(localDate(), -back), when = back ? ` (${day})` : "";
  if (cmd === "undo") {
    if (H.isAuto(h)) return { ok: false, reply: `${h.title} is counted automatically: nothing to undo.` };
    if (!H.logOn(h.id, day)) return { ok: false, reply: `Nothing is logged for ${h.title}${back ? ` on ${day}` : " today"}.` };
    H.undo(h.id, day, { client: "chat" }); return { ok: true, reply: `Undone: ${h.title}${when}.` };
  }
  if (day < h.created_day) return { ok: false, reply: `${h.title} didn't exist yet on ${day}.` };
  if (!H.isAuto(h) && H.unlocked(h, day) && !H.isDue(h, day)) return { ok: false, reply: `${h.title} isn't due ${back ? `on ${day}` : "today"} (${H.scheduleText(h.schedule)}).` };
  // How it went: "min" (or one of its Min options), "over", or a number for a measured habit; otherwise Full.
  const num = (name.match(/\b(\d+(?:\.\d+)?)\b/) || [])[1], opt = (h.spec.min || []).find((o) => new RegExp(`\\b${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(rest));
  const opts = h.spec.measure && num != null ? { value: Number(num) } : /\bover\b/i.test(name) ? { outcome: "over" } : /\b(min|minimum)\b/i.test(name) || opt ? { outcome: "min", option: opt || h.spec.min?.[0] } : {};
  let r; try { r = H.markDone(h.id, day, rest, { ...opts, client: "chat" }); } catch (e) { return { ok: false, reply: e.message }; }
  const how = r.capped ? ` · Min (Full closed at ${r.capped.by})` : { over: " · Over ★", min: " · Min" }[r.outcome] || "";
  return { ok: true, reply: `✓ ${h.title}${how}${opts.value != null ? ` · ${opts.value} ${h.spec.measure.unit}` : ""}${when}` };
}
