// What the Day screen shows for quests (UI pages 1, 2, 3, 7, 8, 9, 11, 13, 15) and reward items. Read-only.
import { getDb } from "../db.js";
import { localDate, now, dayStart } from "../time.js";
import * as H from "../habits.js";
import { seasonFor, bossesNow, rescueToday } from "../match.js";
import { itemDefs, lookOf, effectsOf } from "../effects.js";
import * as R from "../rewards.js";
import * as Q from "./engine.js";
import { METRICS } from "./metrics.js";
import { rewardOf } from "./pack.js";
import * as B from "../balance/index.js";
import { sources, amountFor } from "../economy/xp.js";
import { getDb as db } from "../db.js";
// What a card pays: the XP rule for quest.completed (F32 economy.xp.sources), so the card shows exactly what will be paid.
const xpOf = (def) => ({ xp: sources()["quest.completed"] ? amountFor(sources()["quest.completed"], { effort: def.effort ?? null, group: def.group }) ?? 0 : 0, rp: 0, items: [] });
const bossXp = () => (sources()["boss.beaten"] ? amountFor(sources()["boss.beaten"], {}) ?? 0 : 0);
import * as P from "./proposer.js";
import { registry } from "../disciplines.js";

const pad = (n) => String(n).padStart(2, "0");
const addDays = (day, n) => { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ORDER = { rescue: 0, event: 1, mega: 2, season: 3 };

function rewardText(rw = {}) {
  const defs = itemDefs();
  return { rp: rw.rp || 0, items: Object.entries(rw.items || {}).map(([id, n]) => ({ id, n, name: defs[id]?.name || id, icon: defs[id]?.icon || "star", svg: defs[id]?.svg || null, look: lookOf(defs[id]), x: effectsOf(defs[id]).find((e) => e.x != null)?.x ?? null })) };
}
/** Habit ids whose cards get the ◆ marker: habits a quest's metric reads (by key / chain key). */
function marks(def) {
  const p = def.goal?.params || {}; if (!p.module || !p.habit) return [];
  const all = H.list(p.module), base = all.find((h) => h.key === p.habit || h.chain === p.habit);
  return base ? all.filter((h) => (h.chain || h.key) === (base.chain || base.key)).map((h) => h.id) : [];
}
/** What the card's big icon shows: the quest's own `icon`, else its Discipline (registry icon + colour), else its metric's look. */
function look(def) {
  const m = METRICS[def.goal?.metric]?.look || {}, mod = def.goal?.params?.module && registry().find((d) => d.id === def.goal.params.module);
  if (def.icon) return { icon: def.icon, color: def.color || mod?.ui.color || m.color || "#b69cff", label: mod?.name || "" };
  if (mod) return { svg: mod.ui.icon, color: mod.ui.color, label: mod.name };
  return { icon: m.icon || "star", color: m.color || "#b69cff", label: "" };
}
/** A short line under a habit quest's title: the habit's current Full (chains level up, so titles never carry it) and, for block /
 * window goals, which days the bar counts. */
function note(def, today) {
  const g = def.goal || {}, p = g.params || {}, bits = [];
  if (p.module && p.habit && /^habit\./.test(g.metric)) {
    const all = H.list(p.module), base = all.find((h) => h.key === p.habit || h.chain === p.habit);
    const live = base && all.filter((h) => (h.chain || h.key) === (base.chain || base.key)).filter((h) => H.unlocked(h, today)).sort((a, b) => b.level - a.level)[0];
    if (live?.spec?.full) bits.push(`Full: ${live.spec.full}`);
  }
  if (g.per === "weekend") bits.push(["Sat", "Sun"].includes(new Date(today + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short" })) ? "this weekend" : "next weekend");
  if (g.per === "week") bits.push("this week");
  if (g.span) bits.push(`last ${g.span} days`);
  return bits.join(" · ");
}
// `show` (display only) follows the current list; goals and rewards stay as dealt.
function card(q, today, taken = new Set()) {
  const end = dayStart(addDays(q.end, 1)), msLeft = Math.max(0, end - now());
  const options = q.grp === "mega" && q.status === "active" ? (q.params.options || []).map((id) => { const d = Q.defs().find((x) => x.id === id); return d && { id, title: d.title, show: d.show || null, look: look(d), note: note(d, today), effort: d.effort ?? null, reward: xpOf(d), target: d.goal.target, current: id === q.def_id, taken: id !== q.def_id && taken.has(id) }; }).filter(Boolean) : [];
  return { id: q.id, group: q.grp, title: q.title, status: q.status, start: q.start, end: q.end, progress: q.progress, target: q.def.goal.target,
    unit: q.def.goal.unit || "", show: Q.defs().find((d) => d.id === q.def_id)?.show ?? q.def.show ?? null, look: look(q.def), note: note(q.def, today), effort: q.def.effort ?? null, reward: xpOf(q.def), ...(q.grp === "rescue" && q.start <= today ? { boost: rescueToday(today) } : {}), hoursLeft: Math.round(msLeft / 36e5), daysLeft: Math.max(0, Math.round((new Date(q.end + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5)),
    urgent: q.status === "active" && msLeft <= 24 * 36e5, options, marks: q.status === "active" ? marks(q.def) : [], seen: !!q.seen, resolvedAt: q.resolved_at, season: q.season };
}

export async function questsView(today = localDate()) {
  const s = seasonFor(today), qs = Q.list({ today }).sort((a, b) => (ORDER[a.grp] ?? 9) - (ORDER[b.grp] ?? 9) || a.id - b.id);
  const megaDefs = (q) => new Set(qs.filter((x) => x.grp === "mega" && x.id !== q.id).map((x) => x.def_id));
  const cards = qs.map((q) => card(q, today, q.grp === "mega" ? megaDefs(q) : undefined));
  const paid = Object.fromEntries(R.ledger().map((l) => [l.quest_id, l]));
  // Chest (page 8): finished quests not shown yet, with what was actually paid.
  const xpPaid = (id) => db().prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_ledger WHERE cur = 'xp' AND (ref = ? OR ref = ?)").get(`quest.completed:${id}`, `quest.completed:${id}:boost`).s;
  // From the database, not today's list: a quest finished on a season's last day must still get its pop-up the next morning
  // (before the season-end pop-up). This season's and the one just ended.
  const unseen = db().prepare("SELECT id, title, season, def FROM quest_instances WHERE status = 'done' AND seen = 0 AND season >= ? ORDER BY id").all(s.n - 1);
  const chest = unseen.map((c) => { const def = JSON.parse(c.def || "{}"); return { id: c.id, season: c.season, title: c.title, target: def.goal?.target ?? 1, unit: def.goal?.unit || "", look: look(def), rp: paid[c.id]?.rp ?? 0, xp: xpPaid(c.id), items: rewardText({ items: paid[c.id]?.items || {} }).items }; });
  // Season calendar (page 11): every day of the season with its result, events and quest deadlines.
  const results = Object.fromEntries(getDb().prepare("SELECT date, result FROM rank_days WHERE date BETWEEN ? AND ?").all(s.start, s.end).map((r) => [r.date, r.result]));
  const evs = Q.gameEvents(today), days = [];
  for (let d = s.start; d <= s.end; d = addDays(d, 1)) days.push({ day: d, result: results[d] || null, today: d === today,
    event: evs.find((e) => e.start <= d && e.end >= d)?.title || null, deadlines: cards.filter((c) => c.end === d && c.status === "active" && c.group !== "season").map((c) => c.title) });
  const defs = itemDefs(), inv = R.inventory();
  // Weekly bosses: one card per Discipline, live; same rule Sunday's scoring pays from (match.bossWeek).
  const reg = Object.fromEntries(registry().map((d) => [d.id, d])), sundayEnd = (e) => Math.max(0, Math.round((dayStart(addDays(e, 1)) - now()) / 36e5));
  const bosses = (await bossesNow(today)).map((b) => ({ ...b, look: { svg: reg[b.module]?.ui.icon, color: reg[b.module]?.ui.color || "#b69cff", label: reg[b.module]?.name || b.module },
    xp: bossXp(), hoursLeft: sundayEnd(b.end), urgent: !b.beaten && !b.lost && sundayEnd(b.end) <= 24 }));
  // Locked cards (a padlock = not open yet). Today: an event's quest during the event's notice days (the
  // same window as the banner). Later, any quest with an unlock condition (TODO in QUESTS-LLD §7).
  const ban = Q.banner(today), soon = ban && ban.when !== "now" && ban.quest && Q.defs().find((d) => d.id === ban.quest);
  const locked = soon ? [{ id: `soon:${soon.id}`, group: soon.group, title: soon.title, target: soon.goal.target, look: look(soon), reward: xpOf(soon), opens: ban.start, why: `Opens with ${ban.title}` }] : [];
  return { today, season: { n: s.n, name: s.name, start: s.start, end: s.end }, nextDeal: Q.nextDeal("season", today), proposals: P.pending().map((p) => ({ id: p.id, habit: p.habit, title: p.def.title, group: p.def.group, effort: p.def.effort, look: look(p.def), reward: xpOf(p.def) })), quests: cards, bosses, locked, chest, banner: Q.banner(today), events: evs.map((e) => ({ title: e.title, what: e.what, start: e.start, end: e.end })),
    calendar: days, items: Object.entries(defs).map(([id, d]) => ({ id, name: d.name, icon: d.icon, svg: d.svg || null, look: lookOf(d), what: d.what, target: d.target, unit: d.unit || null, effect: effectsOf(d)[0] || null, effects: effectsOf(d), qty: inv[id] || 0 })),
    usesToday: R.usesOn(today).map((u) => ({ id: u.id, item: u.item, name: defs[u.item]?.name || u.item, habit: u.habit })) };
}
