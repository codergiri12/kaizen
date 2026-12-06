// Reads a Claude Code session transcript and measures ACTIVE time from its own timestamps.
// Rules (SPEC.md): gaps > 10 min count 0 · split by Kaizen day · only after the session's bookmark · today only (no backfill: Balance ladder.backfillDays = 0).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const GAP_MS = 10 * 60 * 1000;
// How many days back session minutes still count: the habits' backfill rule (Balance ladder.backfillDays; 0 since 5 Dec =
// today only — "if it's gone, it's gone"). A session that ran before the day end still belongs to its day.
import * as B from "../../src/balance/index.js";
export const backfillDays = () => Math.max(0, Number(B.get("ladder.backfillDays", 0)) || 0);
const PROJECTS = path.join(os.homedir(), ".claude", "projects");

// Days are Kaizen days (src/time.js: a day ends at the configured day start, e.g. 03:30), so a session 23:00 → 02:00
// counts for the evening's day and one that runs past the day start is split there.
import { localDate, nextMidnight, startOfDay, dayStart, addDays } from "../../src/time.js";
export const dayOf = (ms) => localDate(ms);

/** Transcript file for a session id, or the most recently active session of a working directory. */
export function locate({ sessionId, cwd } = {}) {
  if (sessionId) {
    for (const dir of fs.readdirSync(PROJECTS)) {
      const f = path.join(PROJECTS, dir, `${sessionId}.jsonl`);
      if (fs.existsSync(f)) return f;
    }
    return null;
  }
  if (cwd) {
    const dir = path.join(PROJECTS, cwd.replace(/[^A-Za-z0-9]/g, "-"));
    if (!fs.existsSync(dir)) return null;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(dir, f));
    files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    return files[0] || null;
  }
  return null;
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((c) => c?.type === "text").map((c) => c.text).join("\n");
  return "";
}

/** Messages with timestamps, oldest first. Tool calls/results are kept as timing points but carry no text. */
export function readMessages(file) {
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if ((o.type !== "user" && o.type !== "assistant") || !o.timestamp) continue;
    const ts = Date.parse(o.timestamp);
    if (!Number.isFinite(ts)) continue;
    out.push({ ts, role: o.type, text: textOf(o.message?.content).trim(), sessionId: o.sessionId || null });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

/** Active intervals after `sinceTs` (exclusive) up to `untilTs`, split at midnight, dropping days older than the backfill window. */
export function activeIntervals(messages, { sinceTs = 0, untilTs = Infinity, now = Date.now() } = {}) {
  const intervals = [];
  for (let i = 1; i < messages.length; i++) {
    const a = messages[i - 1].ts, b = messages[i].ts;
    if (b <= sinceTs || b > untilTs) continue;
    if (b - a > GAP_MS || b <= a) continue;
    let s = Math.max(a, sinceTs), e = b;
    while (s < e) {
      const cut = Math.min(e, nextMidnight(s));
      intervals.push({ day: dayOf(s), start: s, end: cut });
      s = cut;
    }
  }
  return intervals.filter((iv) => iv.start >= dayStart(addDays(localDate(now), -backfillDays())));
}

export function minutesByDay(intervals) {
  const m = {};
  for (const iv of intervals) m[iv.day] = (m[iv.day] || 0) + (iv.end - iv.start) / 60000;
  return Object.entries(m).map(([day, min]) => ({ day, minutes: Math.round(min) })).sort((a, b) => a.day.localeCompare(b.day));
}

/** Readable excerpt of the new part of the session (for Claude to summarise), capped in size. */
export function excerpt(messages, sinceTs, untilTs = Infinity, maxChars = 14000) {
  const parts = [];
  let used = 0;
  for (const m of messages) {
    if (m.ts <= sinceTs || m.ts > untilTs || !m.text) continue;
    const t = m.text.length > 700 ? m.text.slice(0, 700) + " …" : m.text;
    const line = `[${new Date(m.ts).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}] ${m.role === "user" ? "YOU" : "CLAUDE"}: ${t}`;
    if (used + line.length > maxChars) { parts.push("… (trimmed)"); break; }
    parts.push(line); used += line.length;
  }
  return parts.join("\n");
}

/** Long gaps after a long assistant reply: where extra reading time is plausible. */
export function readingGaps(messages, sinceTs) {
  const gaps = [];
  for (let i = 1; i < messages.length; i++) {
    const a = messages[i - 1], b = messages[i];
    if (b.ts <= sinceTs || b.ts - a.ts <= GAP_MS || a.role !== "assistant") continue;
    const words = a.text.split(/\s+/).filter(Boolean).length;
    gaps.push({ after: new Date(a.ts).toISOString(), gapMinutes: Math.round((b.ts - a.ts) / 60000), replyWords: words, plausibleReadMinutes: Math.min(Math.round(words / 120), Math.round((b.ts - a.ts) / 60000)) });
  }
  return gaps;
}
