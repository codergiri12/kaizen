// The in-game Guide. Words come from src/handbook/topics.json (numbers as {{placeholders}} filled from the
// live Balance config); the rank table, Disciplines, items, odds, currencies, XP sources, events and tags are built from config
// here, so they can't go stale. coverage() lists everything the game has that the Guide doesn't explain: test/handbook.test.js
// fails on any gap (a new item, effect kind, win check, quest type, habit kind, outcome, XP source, Focus cost, item target,
// tag, event or config section must get its Guide entry in the same change).
import fs from "node:fs";
import { dayEndText } from "./time.js";
import * as B from "./balance/index.js";
import { registry } from "./disciplines.js";
import { KINDS as EFFECT_KINDS, itemDefs, lookOf, effectsOf } from "./effects.js";
import { CHECK_KINDS, STAKE_RULES } from "./match.js";
import { HABIT_KINDS, OUTCOMES } from "./habits.js";
import { GROUPS as QUEST_GROUPS, load as loadPack } from "./quests/pack.js";
import { getDb } from "./db.js";
import { moduleJson } from "./module-files.js";

const TOPICS_FILE = new URL("./handbook/topics.json", import.meta.url);
// The core Guide + each installed module's own words (modules/<id>/topics.json: sections, topics, stakes, icons — added, never replacing).
const content = () => moduleJson("topics.json").reduce((c, { id, data }) => {
  for (const k of Object.keys(data.topics || {})) if (c.topics[k]) throw new Error(`Guide topic "${k}" (modules/${id}/topics.json) already exists`);
  return { ...c, sections: [...c.sections, ...(data.sections || [])], topics: { ...c.topics, ...(data.topics || {}) }, stakes: { ...c.stakes, ...(data.stakes || {}) }, icons: { ...c.icons, ...(data.icons || {}) } };
}, JSON.parse(fs.readFileSync(TOPICS_FILE, "utf8")));
const META = new Set(["_about", "version"]);

/** Fill {{path|fmt}} from the Balance config. Unknown paths are kept visibly (⟨?path⟩) and reported in `bad`. */
function filler(root, bad) {
  const at = (path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), root);
  const fmt = (v, f) => f === "pct" ? Math.round(Number(v) * 100) : f === "x" ? `×${v}` : f === "plus1x" ? `×${1 + Number(v)}` : f === "list" ? (Array.isArray(v) ? v.join(", ") : v)
    : f === "from" ? (v && typeof v === "object" ? Object.entries(v).map(([k, l]) => `${k} and up: ×${[].concat(l).join(", ×")}`).join("; ") : v) : v;   // from: { tier: [..] } → "Tier and up: ×a, ×b"
  return (s) => String(s ?? "").replace(/\{\{\s*([^}|]+?)\s*(?:\|\s*(\w+)\s*)?\}\}/g, (_, p, f) => { const v = at(p); if (v === undefined || v === null) { bad.push(p); return `⟨?${p}⟩`; } return String(fmt(v, f)); });
}

function disciplines(cfg) {
  const shares = cfg.match?.shares || {}, gates = new Set(cfg.match?.gates || []);
  return registry().map((d) => {
    const m = getDb().prepare("SELECT manifest FROM modules WHERE id = ?").get(d.id), boss = m ? JSON.parse(m.manifest).progression?.boss?.[0] : null;
    return { id: d.id, name: d.name, color: d.ui.color, icon: d.ui.icon, share: shares[d.id] ?? 0, mustDo: gates.has(d.id), boss: boss ? { title: boss.title, need: boss.need } : null };
  }).filter((d) => d.share > 0);
}

function tiers(cfg) {
  const gain = cfg.match?.tierGain || {}, decay = cfg.match?.gainDecay ?? 1, lossScale = cfg.match?.lossScale ?? 1;
  return (cfg.rank?.tiers || []).map((t, i) => ({ name: t.name, color: t.color, line: Math.round(t.E * 100), step: t.step,
    winDay: Math.round(t.K * (1 - t.E) * (decay ** i) * (gain[t.name] ?? 1)), lossDay: Math.round(t.K * t.E * lossScale), boss: t.boss }));
}

/** An item's drawbacks ("the catch", "every time I forget it"), numbers filled from the live Balance config. */
export function itemCatch(d, bad = []) { const fill = filler(B.all(), bad); return (d?.catch || []).map(fill); }
/** One filler for many items (the Bag view reads every item: one config read, not one per item). */
export function catchFiller(bad = []) { const fill = filler(B.all(), bad); return (d) => (d?.catch || []).map(fill); }

function items(bad) {
  const cat = catchFiller(bad);
  return Object.entries(itemDefs()).map(([id, d]) => ({ id, name: d.name, svg: d.svg || null, look: lookOf(d), plain: d.plain || null, catch: cat(d), x: effectsOf(d).find((e) => e.x != null)?.x ?? null,
    target: d.target, kind: effectsOf(d)[0]?.kind ?? null, effects: effectsOf(d).map((e) => e.kind), unit: d.unit || null, rules: [d.cap != null ? `hold up to ${Number(d.cap).toLocaleString("en-IN")}${d.unit || ""}` : ""].filter(Boolean) }));   // the limits are in `catch`
}

function xpSources(cfg) {
  // An amount is a number, a config path ({ config }) or a table by a payload field ({ field, table: path or object }).
  const nums = (o) => Object.entries(o || {}).filter(([k]) => !k.startsWith("_")).map(([, v]) => Number(v)).filter((v) => Number.isFinite(v));
  return Object.entries(cfg.economy?.xp?.sources || {}).filter(([k]) => !k.startsWith("_")).map(([id, r]) => {
    const a = r.amount, amount = typeof a === "number" ? a : a?.config ? Number(B.get(a.config)) || null
      : a?.field ? nums(typeof a.table === "string" ? B.get(a.table) : a.table) : null;
    return { id, amount: Array.isArray(amount) && !amount.length ? null : amount };
  });
}

/** Everything the Guide shows, numbers filled. */
export function handbook() {
  const cfg = B.all(), c = content(), bad = [], fill = filler({ ...cfg, day: { end: dayEndText() } }, bad);   // {{day.end}}: when a Kaizen day ends (src/time.js)
  const topic = (id) => { const t = c.topics[id]; return t ? { id, icon: t.icon, title: fill(t.title), lines: (t.lines || []).map(fill) } : { id, missing: true }; };
  const sections = c.sections.map((s) => ({ id: s.id, title: s.title, icon: s.icon, intro: fill(s.intro || ""), auto: s.auto || [], auto2: s.auto2 || [],
    cards: (s.cards || []).map(topic), small: (s.small || []).map(topic), tips: (s.tips || []).map(topic), table: s.table || null }));
  const pack = loadPack();
  return {
    sections, icons: c.icons, flow: (c.flow || []).map((f) => ({ icon: f.icon, label: fill(f.label) })), results: (c.results || []).map((r) => ({ icon: r.icon, when: fill(r.when), rp: fill(r.rp) })),
    data: {
      disciplines: disciplines(cfg), tiers: tiers(cfg), items: items(bad), xpSources: xpSources(cfg),
      rarities: (cfg.economy?.drops?.rarities || []).map((r) => ({ ...r, odds: cfg.economy?.drops?.odds?.[r.id] ?? 0 })),
      currencies: (cfg.economy?.currencies || []).map((x) => ({ id: x.id, name: x.name, about: x.about || "", svg: x.svg || null, color: x.color || null })),
      mods: Object.entries(cfg.mods || {}).filter(([k]) => !k.startsWith("_")).map(([id, m]) => ({ id, word: m.word, what: m.what, tone: m.tone })),
      events: [...pack.events.values()].map((e) => ({ id: e.id, title: e.title, what: e.what || "", length: e.days ?? e.length ?? null })),
    },
    unresolved: [...new Set(bad)],
  };
}

/** Words for today's stakes (match.js STAKE_RULES → topics.json stakes): {{Balance}} numbers, {var} live values, {s:var} /
 * {them:var} plurals, lineWon when today is won, lineIf[var] when that var is set. Unknown → shown as ⟨?…⟩ (never hidden). */
export function stakeTexts(list, won = false) {
  const T = content().stakes || {}, fill = filler(B.all(), []);
  return (list || []).map((x) => {
    const t = T[x.words || x.id]; if (!t) return { ...x, title: x.id, big: "", line: "", how: "", short: x.id, icon: "warning" };
    const v = x.vars || {}, put = (str) => fill(str || "").replace(/\{(s|them):(\w+)\}/g, (_, w, k) => (Number(v[k]) === 1 ? (w === "s" ? "" : "it") : (w === "s" ? "s" : "them")))
      .replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? `⟨?${k}⟩`));
    const ifKey = Object.keys(t.lineIf || {}).find((k) => v[k]);
    return { id: x.id, tone: x.tone, icon: put(t.icon), vars: v, habits: x.habits || null, title: put(t.title), big: put(t.big), short: put(t.short || t.title),
      line: put(ifKey ? t.lineIf[ifKey] : won && t.lineWon ? t.lineWon : t.line), how: put(t.how) };
  });
}

/** The habit-breakdown words (topics.json → breakdown) with Balance numbers filled in; {var}s stay for the engine (match.explain). */
export function breakdownWords() {
  const T = content().breakdown || {}, fill = filler(B.all(), []);
  const walk = (x) => typeof x === "string" ? fill(x) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, walk(v)])) : x;
  return walk(T);
}

/** What the game has that the Guide doesn't cover. Empty = complete. (test/handbook.test.js) */
export function coverage() {
  const c = content(), cfg = B.all(), have = new Set(Object.keys(c.topics)), missing = [];
  const need = (key, why) => { if (!have.has(key)) missing.push(`${key}: ${why}`); };
  for (const k of EFFECT_KINDS) need(`effect:${k}`, "an effect kind (src/effects.js)");
  for (const k of CHECK_KINDS) need(`check:${k}`, "a win check (src/match.js CHECK_KINDS)");
  for (const k of HABIT_KINDS) need(`habit:${k}`, "a habit kind");
  for (const k of [...OUTCOMES, "zero", "taster"]) need(`outcome:${k}`, "a check-in outcome");
  for (const k of [...QUEST_GROUPS, "boss"]) need(`quest:${k}`, "a quest type");
  for (const k of Object.keys(cfg.economy?.xp?.sources || {}).filter((x) => !x.startsWith("_"))) need(`xp:${k}`, "an XP source (Balance economy.xp.sources)");
  for (const k of Object.keys(cfg.costs || {}).filter((x) => !x.startsWith("_"))) need(`cost:${k}`, "a Focus cost (Balance costs)");
  const bw = c.breakdown || {};
  for (const k of ["full", "min", "miss", "now", "made"]) if (!bw.blocks?.[k]) missing.push(`breakdown.blocks.${k}: a box title`);
  for (const k of ["done", "over", "min", "missed", "doneFull", "doneMin"]) if (!bw.rows?.[k]?.label) missing.push(`breakdown.rows.${k}: a line label`);
  for (const k of ["min", "minDayMult", "over"]) if (!bw.notes?.[k]) missing.push(`breakdown.notes.${k}: a note`);
  if (!bw.penalty?.label) missing.push("breakdown.penalty: the shared-penalty line");
  // Whole-day rows that get a Today card need its words (Balance modifiers.rows … show.card → stakes "row:<kind>").
  for (const [k, m] of Object.entries(cfg.modifiers?.rows || {})) if (m?.show?.card && !c.stakes?.[`row:${k}`]) missing.push(`stakes.row:${k}: the Today card for a whole-day row`);
  const defs = itemDefs();
  for (const t of new Set(Object.values(defs).map((d) => d.target))) need(`target:${t}`, "an item target");
  for (const [id, d] of Object.entries(defs)) { if (!d.plain) missing.push(`item ${id}: needs \`plain\` (simple words)`); if (!d.svg) missing.push(`item ${id}: needs \`svg\` (its icon)`); if (!d.name) missing.push(`item ${id}: needs \`name\``); if (!d.catch?.length) missing.push(`item ${id}: needs \`catch\` (its drawbacks, short)`); }
  for (const x of cfg.economy?.currencies || []) if (!x.about || !x.svg) missing.push(`currency ${x.id}: needs \`about\` and \`svg\``);
  for (const [id, m] of Object.entries(cfg.mods || {}).filter(([k]) => !k.startsWith("_"))) if (!m.what) missing.push(`tag ${id}: needs \`what\` (Balance mods)`);
  for (const e of loadPack().events.values()) if (!e.what) missing.push(`event ${e.id}: needs \`what\``);
  // Every rule with a stake (match.js STAKE_RULES) has its words (title, line, how) in topics.json → stakes.
  for (const r of STAKE_RULES) { const t = c.stakes?.[r.id]; if (!t?.title || !t?.line || !t?.how) missing.push(`stake ${r.id}: needs words in topics.json → stakes (title, line, how)`); }
  // Every config section is explained somewhere (a new system = a new section in Balance = must be in the Guide).
  const covered = new Set(c.sections.flatMap((s) => s.covers || []));
  for (const k of Object.keys(cfg).filter((k) => !META.has(k))) if (!covered.has(k)) missing.push(`config section "${k}": add it to a Guide section's covers (and explain it)`);
  // Every topic is shown somewhere, and every shown topic exists.
  const shown = new Set(c.sections.flatMap((s) => [...(s.cards || []), ...(s.small || []), ...(s.tips || [])]));
  for (const k of have) if (!shown.has(k)) missing.push(`topic ${k}: written but not shown in any section`);
  for (const k of shown) if (!have.has(k)) missing.push(`topic ${k}: shown but not written`);
  for (const k of shown) { const ic = c.topics[k]?.icon; if (ic && !c.icons[ic]) missing.push(`icon ${ic} (topic ${k}): not in icons`); }
  for (const r of c.results || []) if (!c.icons[r.icon]) missing.push(`icon ${r.icon} (results table): not in icons`);
  for (const f of c.flow || []) if (!c.icons[f.icon]) missing.push(`icon ${f.icon} (flow): not in icons`);
  for (const sct of c.sections) if (!c.icons[sct.icon]) missing.push(`icon ${sct.icon} (section ${sct.id}): not in icons`);
  const h = handbook(); for (const p of h.unresolved) missing.push(`placeholder {{${p}}}: not in the Balance config`);
  return missing;
}
