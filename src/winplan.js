// F27 Win plan: the cheapest ways to still win today, or (already winning) the 2 actions that add the most RP.
// Worked out by the real scoring engine on "what if" outcomes (scoreDay's override): nothing is ever saved.
import { scoreDay, liveArgs } from "./match.js";
import * as H from "./habits.js";
import { localDate } from "./time.js";

const COST = { min: 1, full: 2, up: 1, over: 2 };
/** Every action still possible today on an item: open → Min / Full, Min → Full, Full → Over. Closed check-ins are left out. */
function candidates(items, today) {
  const out = [];
  for (const i of items) {
    if (!i.module || !i.key || !i.habitId) continue;          // only habit-model items can still change (Focus's bypass can't)
    const h = H.get(i.habitId); if (!h) continue;
    const st = H.status(h, today); if (st.closed) continue;
    const auto = H.isAuto(h), p = st.progress, k = `${i.module}:${i.key}`;
    const amt = (to) => (auto && p ? (to === "min" ? p.min : to === "over" ? p.over : p.target) : null);
    const name = (to) => (auto && p ? `${h.title}: ${amt(to)} ${p.unit}` : to === "min" ? `${h.title} (Min)` : to === "over" ? `${h.title} (Over)` : h.title);
    const hasMin = !h.spec.noMin && (auto ? p?.min != null : !!h.spec.min?.length);
    const hasOver = auto ? p?.over != null : !!h.spec.over;
    // Past a habit's Full window (fullClosed) only Min is still possible: never suggest Full or "→ Full".
    if (i.kind === "missed") { if (hasMin) out.push({ k, to: "min", cost: COST.min, label: name("min"), module: i.module }); if (!st.fullClosed) out.push({ k, to: "full", cost: COST.full, label: name("full"), module: i.module }); }
    else if (i.kind === "min" && !st.fullClosed) out.push({ k, to: "full", cost: COST.up, label: auto ? name("full") : `${h.title} → Full`, module: i.module });
    else if (i.kind === "done" && i.outcome === "full" && hasOver) out.push({ k, to: "over", cost: COST.over, label: name("over"), module: i.module });
  }
  return out;
}
const sum = (plan) => plan.reduce((a, c) => a + c.cost, 0);

// The plan is slow (~1 s: it scores the day many times) and the server answers one request at a time, so every screen waited
// behind it ("loading issue"). It only changes when today's match changes: remember the last one, keyed by today's
// live result (score, RP and every item's state). A tap, a new measure or a new day changes the key.
let MEMO = { key: null, value: null };
export async function winPlan(today = localDate()) {
  const args = liveArgs(today);
  const run = async (plan) => scoreDay(today, { ...args, override: new Map(plan.map((c) => [c.k, c.to])) });
  const base = await run([]);
  // The clock matters too: a check-in or Full window closing changes what is still possible (Full until 7:00, Min until 7:30).
  const windows = H.list().filter((h) => h.deadline).map((h) => { const st = H.status(h, today); return [h.id, !!st.closed, !!st.fullClosed]; });
  const key = JSON.stringify([today, base.score, base.expected, base.delta, base.result, base.minHeavy ?? null, base.blocked ?? null, (base.items || []).map((i) => [i.key ?? i.label, i.kind, i.amount, i.outcome ?? null]), windows]);
  if (MEMO.key === key) return MEMO.value;
  const value = await planFrom(today, base, run);
  MEMO = { key, value };
  return value;
}
export const _forgetPlan = () => { MEMO = { key: null, value: null }; };   // tests
async function planFrom(today, base, run) {
  const cands = candidates(base.items, today);
  const out = (plan, r) => ({ actions: plan.map((c) => c.label), score: r.score, expected: r.expected, win: r.result === "win", rp: r.delta, gain: r.delta - base.delta });
  // Points each open item adds to the win score if done at Full ("use real numbers"): shown on every card.
  // pointsMin ("will points be same for Min and Full?"): what Min alone would add, for the right-click card.
  const single = new Map(), points = {}, pointsMin = {};
  for (const c of cands) { const r = await run([c]); single.set(c, r.score - base.score); if (c.to === "full") points[c.k] = Math.max(0, r.score - base.score); if (c.to === "min") pointsMin[c.k] = Math.max(0, r.score - base.score); }
  const withPts = (o) => ({ ...o, points, pointsMin, need: Math.max(0, base.expected - base.score) });
  // Already winning: the 2 single actions that add the most RP.
  if (base.result === "win") {
    const singles = [];
    for (const c of cands) { const r = await run([c]); if (r.delta > base.delta) singles.push({ c, r }); }   // (RP, not points)
    singles.sort((a, b) => b.r.delta - a.r.delta);
    return withPts({ state: "winning", base: { score: base.score, rp: base.delta }, options: singles.slice(0, 2).map(({ c, r }) => out([c], r)) });
  }
  // Losing: open the gates with their cheapest action, then add the best score-per-effort actions until the day wins.
  async function build(banned = new Set(), preferFull = false) {
    const plan = [];
    const put = (c) => { const i = plan.findIndex((x) => x.k === c.k); if (i >= 0) plan.splice(i, 1); plan.push(c); };
    for (const m of base.blocked || []) {
      const opts = cands.filter((c) => c.module === m && !banned.has(c) && (c.to === "min" || c.to === "full"));
      opts.sort((a, b) => (preferFull ? b.cost - a.cost : a.cost - b.cost) || single.get(b) - single.get(a));
      if (opts[0]) put(opts[0]);
    }
    let r = await run(plan);
    const pool = cands.filter((c) => !banned.has(c)).sort((a, b) => single.get(b) / b.cost - single.get(a) / a.cost);
    for (const c of pool) {
      if (r.result === "win") break;
      const cur = plan.find((x) => x.k === c.k);
      if (cur && (cur.to === c.to || (cur.to === "full" && c.to === "min"))) continue;
      if (single.get(c) <= 0) continue;
      put(c); r = await run(plan);
    }
    return { plan, r };
  }
  const a = await build();
  if (a.r.result !== "win") {
    // No way to win: the best damage limit is doing everything still possible at Full.
    const all = []; for (const c of cands.filter((c) => c.to !== "min")) { const i = all.findIndex((x) => x.k === c.k); if (i >= 0) all.splice(i, 1); all.push(c); }
    const r = await run(all);
    // why: the engine's own checks that still fail even with everything done (e.g. "Emergency day used"), for the UI to show.
    return withPts({ state: r.result === "win" ? "losing" : "lost", base: { score: base.score, rp: base.delta }, options: all.length ? [out(all, r)] : [],
      why: (r.checks || []).filter((c) => !c.ok).map((c) => c.text) });
  }
  // Second plan: a different route (skip plan A's biggest non-gate step, or open the gates at Full).
  const biggest = [...a.plan].filter((c) => c.to !== "min").sort((x, y) => single.get(y) - single.get(x))[0];
  // Plan B keeps that item at Min at most (a different route: less of the big one, more of the rest).
  let b = biggest ? await build(new Set(cands.filter((c) => c.k === biggest.k && c.to !== "min"))) : null;
  if (!b || b.r.result !== "win" || b.plan.map((c) => c.label).join() === a.plan.map((c) => c.label).join()) b = await build(new Set(), true);
  const plans = [a, ...(b && b.r.result === "win" && b.plan.map((c) => c.label).join() !== a.plan.map((c) => c.label).join() ? [b] : [])]
    .sort((x, y) => x.plan.length - y.plan.length || sum(x.plan) - sum(y.plan));
  return withPts({ state: "losing", base: { score: base.score, rp: base.delta }, options: plans.map(({ plan, r }) => out(plan, r)) });
}
