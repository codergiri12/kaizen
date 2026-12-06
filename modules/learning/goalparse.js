// @add-goal: the local model extracts title/target/unit; CODE resolves dates and cleans units (models misread dates).
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const UNIT_SYN = { qns: "problems", qn: "problems", questions: "problems", qs: "problems", leetcode: "problems", problem: "problems", mediums: "problems",
  design: "designs", chapter: "chapters", book: "books", course: "courses", video: "videos", topic: "topics", project: "projects", "case studies": "designs", "case study": "designs" };

export const GOAL_PROMPT = (text) => `Extract ONE learning goal from the text.
Return JSON: {"title": str, "target": int or null, "unit": str or null}
Rules:
- title: short, Title Case, what is being learned/done (e.g. "LLD Designs", "Learn Kafka", "Finish DDIA").
- target + unit ONLY when the text has a count of things: "30 LLD designs" -> 30 "designs"; "100 leetcode" -> 100 "problems". A date or day number is NEVER a target.
- unit is a plural noun: designs, problems, chapters, books, courses, videos, topics, projects.
- Never invent a target that isn't in the text.
Text: ${text}`;

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const endOfMonth = (y, m) => new Date(y, m + 1, 0);
/** Month index from a word, choosing the next occurrence (this year or next). */
function monthYear(word, today) {
  const m = MONTHS.indexOf(word.slice(0, 3).toLowerCase());
  if (m < 0) return null;
  return { m, y: m < today.getMonth() ? today.getFullYear() + 1 : today.getFullYear() };
}

/** Deterministic due-date parsing. Returns YYYY-MM-DD or null. */
export function parseDue(text, today = new Date()) {
  const t = text.toLowerCase();
  let r;
  if ((r = t.match(/\b(?:in|within|over)\s+(?:the\s+)?(?:next\s+)?(\d+) (day|days|week|weeks|month|months)\b/)) || (r = t.match(/\bnext (\d+) (day|days|week|weeks|month|months)\b/))) {
    const d = new Date(today); const n = Number(r[1]);
    if (r[2].startsWith("day")) d.setDate(d.getDate() + n); else if (r[2].startsWith("week")) d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n);
    return iso(d);
  }
  if (/\bthis month\b/.test(t)) return iso(endOfMonth(today.getFullYear(), today.getMonth()));
  if (/\bnext month\b/.test(t)) return iso(endOfMonth(today.getFullYear(), today.getMonth() + 1));
  if (/\bthis week\b/.test(t)) { const d = new Date(today); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); return iso(d); }
  if ((r = t.match(/\bq([1-4])\b/))) { const q = Number(r[1]); let y = today.getFullYear(); if (q * 3 - 1 < today.getMonth()) y++; return iso(endOfMonth(y, q * 3 - 1)); }
  // "15 feb", "15th feb", "20th dec"
  if ((r = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/))) {
    const my = monthYear(r[2], today); if (my) return iso(new Date(my.y, my.m, Number(r[1])));
  }
  // "feb 15", "march 1st"
  if ((r = t.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/))) {
    const my = monthYear(r[1], today); if (my) return iso(new Date(my.y, my.m, Number(r[2])));
  }
  // "end of march", "feb end", "by jan", "for jan", "before march"
  // A month on its own needs a lead word ("by march", "end of may", "march end"): "learn market design" or "I may" is no date (e2e CH-L17).
  if ((r = t.match(/\b(?:end of |by |for |before |until |till |in )(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/) || t.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) end\b/))) {
    const my = monthYear(r[1], today); if (my) return iso(endOfMonth(my.y, my.m));
  }
  return null;
}

/** Clean the model's output with deterministic rules. */
export function cleanGoal(raw, text, today = new Date()) {
  const g = { title: String(raw?.title || "").trim().slice(0, 80), target: Number.isInteger(raw?.target) && raw.target > 0 ? raw.target : null, unit: raw?.unit ? String(raw.unit).toLowerCase().trim() : null, due: parseDue(text, today) };
  if (g.unit) g.unit = UNIT_SYN[g.unit] || g.unit;
  if (g.unit && /^(day|days|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/.test(g.unit)) g.unit = null;
  const pace = text.match(/\b(\d+)\s*(?:\w+\s){0,3}?(?:per|a|each)\s+(day|week|month)\b/i);
  if (pace) { g.title = `${g.title} (${pace[1]}/${pace[2].toLowerCase()})`; g.target = null; g.unit = null; } // a pace, not a total
  if (!g.target) g.unit = null;
  // A target must appear in the text OUTSIDE any date/time phrase ("in 10 days", "15th feb" are never targets).
  const noDates = text.replace(/\b(?:in|within|over|next)\s+(?:the\s+)?(?:next\s+)?\d+ (days?|weeks?|months?)\b/gi, " ").replace(/\b\d{1,2}(st|nd|rd|th)?\s+(of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*/gi, " ").replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+\d{1,2}(st|nd|rd|th)?\b/gi, " ").replace(/\bq[1-4]\b/gi, " ");
  if (g.target && !new RegExp(`\\b${g.target}\\b`).test(noDates)) { g.target = null; g.unit = null; }
  // Keep acronyms/names the user typed (CLRS, DDIA, LLD) if the model dropped them from the title.
  const acr = [...new Set(text.match(/\b[A-Z][A-Z0-9]{1,}\b/g) || [])].filter((w) => !g.title.toUpperCase().includes(w) && !["Q1", "Q2", "Q3", "Q4"].includes(w));
  if (acr.length) g.title = `${g.title} ${acr.join(" ")}`.trim();
  return g;
}

// @log / timer notes: minutes, what was learned (user's words only), goal match, units done.
export const LOG_PROMPT = (text, goals) => `Read a study log. Return JSON: {"topic": str, "minutes": int or null, "learned": str, "goal": str or null, "units": int or null}
Rules:
- minutes: only if a duration is written (1h = 60, 1h20m = 80, 45 min = 45). Otherwise null. Never guess.
- learned: copy the user's own words about what they learned; "" if they did not say what they learned. Never add details.
- goal: the best match from this list, or null: ${JSON.stringify(goals)}
- units: how many items for that goal were COMPLETED (e.g. "solved 3 problems" -> 3, "finished parking lot LLD" -> 1, "half of elevator design" -> null). null if nothing was completed.
Text: ${text}`;

const FILLER = new Set(["nothing", "test", "testing", "stuff", "things", "studied", "study", "learned", "learning", "did", "done", "the", "and", "for", "min", "mins", "minutes", "hour", "hours", "with", "about", "some"]);
export function cleanLog(raw, text, goals = []) {
  // What was learned = the user's own text minus durations (never the model's words).
  const learnedText = text.replace(/\b\d+\s*(h|hr|hrs|hours?)\s*(\d+\s*(m|min|mins|minutes?))?\b/gi, "").replace(/\b\d+\s*(m|min|mins|minutes?)\b/gi, "").replace(/\s{2,}/g, " ").replace(/^[\s,.-]+|[\s,.-]+$/g, "");
  const meaningful = (learnedText.toLowerCase().match(/[a-z0-9+#]{3,}/g) || []).filter((w) => !FILLER.has(w));
  const learned = meaningful.length >= 3 ? learnedText : "";
  let minutes = Number.isInteger(raw?.minutes) && raw.minutes > 0 ? raw.minutes : null;
  if (minutes && !/\d/.test(text)) minutes = null; // no number written → no duration
  let units = Number.isInteger(raw?.units) && raw.units > 0 ? raw.units : null;
  if (units && units > 1 && !new RegExp(`\\b${units}\\b`).test(text)) units = null; // counts above 1 must be written
  if (units === 1 && !/\b(done|completed?|finished|solved|designed|built|1|one|a|an)\b/i.test(text)) units = null;
  const goal = matchGoal(text, goals, raw?.goal);
  return { topic: String(raw?.topic || learnedText.split(/[,.;]/)[0]).slice(0, 60), minutes, learned, goal, units: goal ? units : null };
}

// Goal matching by shared words (stems), so "HLD basics: CAP theorem" → "Learn HLD Basics", not "HLD designs".
const GENERIC = new Set(["learn", "learning", "finish", "complete", "read", "study", "the", "and", "for", "with", "basics_"]);
const stem = (w) => w.toLowerCase().replace(/(ings|ing|ed|es|s)$/, "").slice(0, 6);
const toks = (s) => [...new Set((String(s).toLowerCase().match(/[a-z0-9+#]{2,}/g) || []).filter((w) => !GENERIC.has(w)).map(stem))];
/** Best goal by word overlap with the text; the model's guess only breaks ties among equals or fills in when nothing overlaps. */
export function matchGoal(text, goals, guess = null) {
  const tw = new Set(toks(text));
  const scored = goals.map((g) => ({ g, score: toks(g).filter((w) => tw.has(w)).length })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return goals.includes(guess) ? guess : null;
  const top = scored.filter((x) => x.score === scored[0].score);
  if (top.length === 1) return top[0].g;
  return top.some((x) => x.g === guess) ? guess : null; // ambiguous and the model's pick isn't among the best → don't guess
}
