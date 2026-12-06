// F32 rewards economy (, EC1–EC28). Written before the code. Tests set their OWN config (never the
// shipped placeholder numbers), so tuning the economy never breaks them.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, getDb, setSetting } from "../src/db.js";
import { setClock } from "../src/time.js";
import { provide, _resetScorers } from "../src/scoring.js";
import * as E from "../src/events.js";
import * as clock from "../src/clock.js";
import * as H from "../src/habits.js";
import * as B from "../src/balance/index.js";
import { scoreDay, bossWeek } from "../src/match.js";
import { wireCore } from "../src/wire.js";
import * as Q from "../src/quests/engine.js";
import * as R from "../src/rewards.js";
import * as EC from "../src/economy/index.js";
import { grant } from "../src/economy/grant.js";
import { restChanged } from "../src/effects.js";

const { wallet, pass, drops, shop, xp } = EC;
let T;
const at = (iso) => { T = new Date(iso).getTime(); setClock(() => T); };
const D = (n) => `2027-03-${String(n).padStart(2, "0")}`;        // March 2027 = Season 3; the 1st is a Monday
const BYP = {};
const seeded = (seed = 7) => { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; };

const PACK = { quests: [
  { id: "q-wake-1", group: "season", title: "Wake once", effort: 3, goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["min", "full", "over"] }, mode: "count", target: 1 } },
  { id: "q-wake-run-2", group: "season", title: "Wake 2 in a row", effort: 5, goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["full", "over"] }, mode: "run", target: 2 } },
  { id: "q-noeffort", group: "season", title: "Wake 3 days", reward: {}, goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["full", "over"] }, mode: "count", target: 3 } },
], events: [] };

const ECON = {
  "economy.xp.sources": { "quest.completed": { amount: { field: "effort", table: { 1: 10, 2: 20, 3: 30, 4: 50, 5: 80 }, fallback: 25 }, ref: "questId" }, "boss.beaten": { amount: 40, ref: "key" } },
  "economy.xp.eventExtraCapPerDay": 40,
  "economy.pass": { levels: 5, curve: { first: 10, step: 10, flat: 30 }, rewards: { default: { drop: "r1" }, every: [{ n: 2, give: { coins: 5 } }], at: { 5: { drop: "r3" } } }, after: { every: 50, give: { coins: 1, drop: null } } },
  "economy.drops.rarities": [{ id: "r1", name: "One" }, { id: "r2", name: "Two" }, { id: "r3", name: "Three" }],
  "economy.drops.odds": { r1: 70, r2: 25, r3: 5 },
  "economy.drops.tables": { r1: [{ give: { coins: 3 }, w: 1 }], r2: [{ give: { gems: 1 }, w: 1 }], r3: [{ give: { item: "shield", n: 5 }, w: 1 }] },
  "economy.overflowValue": { r1: 2, r2: 4, r3: 8 },
  "economy.shop.offers": [
    { id: "b", give: { item: "booster", n: 1 }, price: { coins: 10 }, perSeason: 2 },
    { id: "g", give: { drop: "r2" }, price: { gems: 3 }, perWeek: 1 },
    { id: "s5", give: { item: "shield", n: 5 }, price: { coins: 1 }, perSeason: 9 },
  ],
  "economy.shop.freebie": [{ coins: 1 }, { coins: 2 }],
  "items.shield": { name: "Shield", unit: "%", target: "day", effect: { kind: "shield_pct" }, cap: 10, maxPerDay: 6, overflowEach: 0.5 },
  "items.rest-day": { name: "Rest day", target: "plan", effect: { kind: "rest_day" }, cap: 3, perSeason: 2, minDaysAhead: 1 },
  "items.booster": { name: "Booster", target: "habit", effect: { kind: "gain_mult", x: 1.5, mod: "boost" }, cap: 2, cooldownDays: 15, fits: null },
  "items.streak-shield": { name: "Streak shield", target: "habit", effect: { kind: "hold_streak" }, cap: 2, fits: null },
};

function world(start = D(1), { cfg = {}, bossNeed = 1, pack = PACK } = {}) {
  _resetDb(); _resetScorers(); E._resetBus(); H._resetMeasures(); Q._reset(); restChanged(); drops._setRandom(seeded());
  for (const k of Object.keys(BYP)) delete BYP[k];
  at(`${start}T08:00:00`); setSetting("core", "practice_start", start);
  const ins = getDb().prepare("INSERT INTO modules (id, version, manifest) VALUES (?, '1', ?)");
  for (const id of ["body", "focus"])
    ins.run(id, JSON.stringify({ id, name: id, ui: { color: "#fff", icon: "<path/>" }, progression: { power: { goodDay: "x" }, ...(id === "body" ? { boss: [{ title: "Body boss", need: bossNeed }] } : {}) } }));
  setSetting("core", "match_rules", { shares: { body: 80, focus: 20 }, levels: {}, gates: [] });
  const wake = H.add("body", { title: "Wake", gain: "big", miss: "big", spec: { min: ["late"] }, day: start });
  const walk = H.add("body", { title: "Walk", gain: "medium", miss: "medium", day: start });
  provide("body", (day, o) => H.quests("body", day, o));
  provide("focus", (day) => [{ key: "clean-day", label: "Clean day", type: "core", done: !BYP[day] }]);
  B.set("quests.deal.season", false, { force: true, reason: "test" });
  for (const [k, v] of Object.entries({ ...ECON, ...cfg })) B.set(k, v, { force: true, reason: "test" });
  wireCore({ backupDir: null }); H.wireAuto(); R.wire(); EC.wire(); Q.wire({ pack });
  E.dispatchSync();
  return { wake, walk };
}
const inst = (defId) => Q.list({ all: true }).find((q) => q.def_id === defId);
const tap = (h, day, outcome = "full") => { at(`${day}T07:00:00`); H.markDone(h.id, day, null, { outcome }); E.dispatchSync(); };
const nextMorning = async (day) => { at(`${day}T07:00:00`); await clock.catchUp(); E.dispatchSync(); };
const xpRows = () => getDb().prepare("SELECT * FROM wallet_ledger WHERE cur = 'xp' ORDER BY id").all();
const give = (cur, n) => wallet.book(cur, n, { source: "test", ref: `t:${Math.random()}` });

// ---------- E-B XP sources ----------
test("EC1 a completed quest pays XP by its effort, once; no RP row and no items", async () => {
  const { wake } = world();
  tap(wake, D(1));
  assert.equal(inst("q-wake-1").status, "done");
  assert.equal(wallet.balance("xp"), 30, "effort 3 → 30 XP");
  assert.equal(xpRows()[0].ref, `quest.completed:${inst("q-wake-1").id}`);
  const live = await scoreDay(D(1), { rpBefore: 0 });
  assert.ok(!live.items.some((i) => i.kind === "quest"), "no Quest RP row");
  assert.deepEqual(Object.values(R.inventory()).filter((n) => n > 0), [], "no items");
});

test("EC2 replaying quest.completed never pays twice", () => {
  const { wake } = world(); tap(wake, D(1));
  const ev = getDb().prepare("SELECT * FROM events WHERE type = 'quest.completed'").get();
  xp.earn({ ...ev, payload: JSON.parse(ev.payload) }); xp.earn({ ...ev, payload: JSON.parse(ev.payload) });
  Q.recomputeAll(); E.dispatchSync();
  assert.equal(xpRows().filter((r) => r.source === "quest.completed").length, 1); assert.equal(wallet.balance("xp"), 30);
});

test("EC3 a quest without effort pays the fallback", () => {
  const { wake } = world();
  for (const d of [1, 2, 3]) tap(wake, D(d));
  assert.equal(inst("q-noeffort").status, "done");
  assert.equal(xpRows().find((r) => r.ref === `quest.completed:${inst("q-noeffort").id}`).amount, 25);
});

test("EC4 Sunday: a beaten boss keeps its RP and adds XP (boss.beaten)", async () => {
  const { wake, walk } = world();
  tap(wake, D(7)); tap(walk, D(7));
  await nextMorning(D(8));
  const d7 = JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = ?").get(D(7)).items);
  assert.ok(d7.some((i) => i.kind === "boss" && i.amount > 0), "boss RP still paid");
  const row = xpRows().find((r) => r.source === "boss.beaten");
  assert.ok(row, "boss XP"); assert.equal(row.amount, 40); assert.equal(row.ref, `boss.beaten:${D(7)}:body`); assert.equal(row.season, 3);
});

test("EC5 a new XP source is config only (day.scored when result = win)", async () => {
  const { wake, walk } = world(D(1), { cfg: { "economy.xp.sources": { ...ECON["economy.xp.sources"], "day.scored": { amount: 7, when: { result: "win" }, ref: "day" } } } });
  tap(wake, D(1), "full"); tap(walk, D(1)); at(`${D(2)}T07:00:00`);        // D1 won · D2 nothing done (lost)
  await nextMorning(D(3));
  const won = getDb().prepare("SELECT date, result FROM rank_days").all();
  assert.equal(won.find((r) => r.date === D(1)).result, "win"); assert.equal(won.find((r) => r.date === D(2)).result, "loss");
  const rows = xpRows().filter((r) => r.source === "day.scored");
  assert.deepEqual(rows.map((r) => r.ref), [`day.scored:${D(1)}`], "only the won day pays");
});

test("EC6 Double XP: ×2 on its days, extra capped per day; ×1 outside", () => {
  const { wake } = world(D(1), { pack: { quests: [...PACK.quests, { id: "q-big", group: "season", title: "Big", effort: 4, goal: { metric: "habit.outcome", params: { module: "body", habit: "wake", outcomes: ["min", "full", "over"] }, mode: "count", target: 1 } }], events: [] } });
  getDb().prepare("INSERT INTO game_events (season, def_id, title, start, end, def) VALUES (3, 'dx', 'Double XP', ?, ?, ?)").run(D(1), D(1), JSON.stringify({ effects: [{ kind: "xp_mult", x: 2 }] }));
  tap(wake, D(1));                                            // completes q-wake-1 (30) and q-big (50) on D1
  const boost = xpRows().filter((r) => r.source === "event").reduce((a, r) => a + r.amount, 0);
  assert.equal(boost, 40, "extra capped at 40 for the day (30 + 50 would be 80)");
  assert.equal(wallet.balance("xp"), 30 + 50 + 40);
  tap(wake, D(2)); tap(wake, D(3));                           // q-noeffort completes on D3: no event → no extra
  assert.equal(xpRows().filter((r) => r.source === "event").length, xpRows().filter((r) => r.source === "event" && r.day === D(1)).length);
});

// ---------- E-D pass ----------
test("EC7 pass curve: rises then flat; level from season XP; past the last level one reward per `after.every`", () => {
  world();
  assert.deepEqual([1, 2, 3, 4, 5].map(pass.needFor), [10, 20, 30, 30, 30]);
  assert.deepEqual([1, 2, 3, 5].map(pass.totalFor), [10, 30, 60, 120]);
  assert.deepEqual(pass.levelOf(0), { level: 0, into: 0, need: 10, max: 5, after: 0 });
  assert.equal(pass.levelOf(29).level, 1); assert.equal(pass.levelOf(30).level, 2);
  assert.equal(pass.levelOf(120).level, 5); assert.equal(pass.levelOf(169).level, 5); assert.equal(pass.levelOf(170).level, 6, "after: +1 per 50 XP");
  assert.equal(pass.levelOf(269).level, 7); assert.equal(pass.levelOf(270).level, 8);
});

test("EC8/EC9 levels reached become claimable; claim pays once; rewards from rules (default · every · at · after)", () => {
  world();
  assert.deepEqual(pass.rewardOf(1), { drop: "r1" }); assert.deepEqual(pass.rewardOf(2), { coins: 5 }); assert.deepEqual(pass.rewardOf(4), { coins: 5 });
  assert.deepEqual(pass.rewardOf(5), { drop: "r3" }); assert.deepEqual(pass.rewardOf(6), { coins: 1 });
  give("xp", 30);
  assert.deepEqual(pass.state().ready, [1, 2]);
  assert.throws(() => pass.claim(3), /isn't reached/);
  const c = pass.claim(2); assert.deepEqual(c.give, { coins: 5 }); assert.equal(wallet.balance("coins"), 5);
  assert.throws(() => pass.claim(2), /already claimed/); assert.equal(wallet.balance("coins"), 5);
  pass.claim(1); assert.equal(drops.unopened().length, 1, "level 1 gives a drop to open");
  assert.equal(drops.unopened()[0].min, "r1");
});

test("EC10 app open collects NOTHING on a normal day; \"Collect all\" (by hand): every reached level + every unopened drop, one list; again → nothing", () => {
  world(); give("xp", 120);                                   // levels 1–5
  assert.deepEqual(pass.onOpen(), { notices: [], items: [] }, "no auto-collect on a normal day");
  assert.deepEqual(pass.state().ready, [1, 2, 3, 4, 5], "levels wait to be claimed by hand");
  const r = { items: pass.collectAll() };
  assert.deepEqual(r.items.filter((x) => x.type === "level").map((x) => x.level), [1, 2, 3, 4, 5]);
  assert.equal(r.items.filter((x) => x.type === "drop").length, 3, "levels 1, 3 (r1) and 5 (r3) gave drops, all opened");
  assert.equal(drops.unopened().length, 0);
  assert.equal(r.items.find((x) => x.type === "drop" && x.min === "r3").rarity, "r3", "level 5 is at least r3");
  assert.deepEqual(pass.collectAll(), []);
});

test("EC11 season end: the last day's scoring collects that season's pending, a notice waits; the new season starts at 0 XP, coins/gems/items kept", async () => {
  const { wake } = world(D(29));
  tap(wake, D(29));                                           // 30 XP → levels 1, 2
  give("gems", 4);
  await nextMorning("2027-04-01");
  assert.equal(getDb().prepare("SELECT COUNT(*) c FROM pass_claims WHERE season = 3").get().c, 2, "collected server-side");
  const o = pass.onOpen();
  assert.equal(o.notices.length, 1); assert.equal(o.notices[0].kind, "season-end"); assert.equal(o.notices[0].season, 3);
  assert.equal(o.notices[0].items.length, 3, "level 1 + its drop + level 2: ");
  assert.deepEqual(pass.onOpen().notices, [], "shown once");
  const { questsView } = await import("../src/quests/view.js");
  const ch = (await questsView("2027-04-01")).chest;
  assert.ok(ch.length >= 1 && ch.every((c) => c.season === 3 && c.xp > 0), "the quest finished on the last day still gets its pop-up the next morning");
  assert.equal(pass.state().season, 4); assert.equal(pass.state().xp, 0, "new season: XP 0");
  assert.equal(wallet.balance("coins"), 5 + 3, "coins carry over (level 2 coins + the r1 drop's coins)"); assert.equal(wallet.balance("gems"), 4);
});

// ---------- E-F drops ----------
test("EC12 drop: rarity then prize, stored; opening again returns the same; minimum respected", () => {
  world();
  const [d] = grant({ drop: "r1" }, { source: "test", ref: "t1" });
  const a = drops.open(d.id), b = drops.open(d.id);
  assert.ok(["r1", "r2", "r3"].includes(a.rarity)); assert.deepEqual(b.prize, a.prize); assert.equal(b.again, true);
  for (let i = 0; i < 30; i++) { const [x] = grant({ drop: "r2" }, { source: "test", ref: `m${i}` }); assert.notEqual(drops.open(x.id).rarity, "r1", "min r2"); }
});

test("EC13 odds over 10,000 rolls stay within 2 points of the config", () => {
  world(); drops._setRandom(seeded(99));
  const n = 10000, c = { r1: 0, r2: 0, r3: 0 };
  for (let i = 0; i < n; i++) c[drops.rollRarity("r1")]++;
  for (const [k, p] of Object.entries({ r1: 70, r2: 25, r3: 5 })) assert.ok(Math.abs((c[k] / n) * 100 - p) < 2, `${k}: ${c[k] / 100}% vs ${p}%`);
});

// ---------- E-H bag caps ----------
test("EC14 above the hold cap the overflow becomes coins by rarity × units × overflowEach", () => {
  world();
  grant({ item: "shield", n: 8 }, { source: "test", ref: "a", rarity: "r3" });
  const got = grant({ item: "shield", n: 8 }, { source: "test", ref: "b", rarity: "r3" });
  assert.equal(R.inventory().shield, 10, "capped at 10");
  assert.deepEqual(got[0].overflow, { n: 6, cur: "coins", amount: 24 }, "6 × 8 × 0.5"); assert.equal(wallet.balance("coins"), 24);
  grant({ item: "shield", n: 8 }, { source: "test", ref: "b", rarity: "r3" });
  assert.equal(wallet.balance("coins"), 24, "replayed ref: nothing again");
});

// ---------- E-I shop ----------
test("EC15 shop: price, funds, per-season limit, cap refuses (never converts a purchase)", () => {
  world();
  assert.throws(() => shop.buy("b"), /Not enough coins/);
  give("coins", 25);
  shop.buy("b"); assert.equal(wallet.balance("coins"), 15); assert.equal(R.inventory().booster, 1);
  shop.buy("b"); assert.equal(wallet.balance("coins"), 5);
  give("coins", 50); assert.throws(() => shop.buy("b"), /limit reached/);
  R._grant("shield", 8); assert.throws(() => shop.buy("s5"), /full/); assert.equal(R.inventory().shield, 8);
  assert.equal(wallet.balance("coins"), 55, "a refused buy costs nothing");
});

test("EC16 gems offer creates a drop; per-week limit resets on Monday", () => {
  world(); give("gems", 7);
  const r = shop.buy("g"); assert.equal(wallet.balance("gems"), 4); assert.equal(r.got[0].kind, "drop"); assert.equal(drops.unopened()[0].min, "r2");
  assert.throws(() => shop.buy("g"), /week's limit/);
  at(`${D(8)}T09:00:00`); shop.buy("g"); assert.equal(wallet.balance("gems"), 1);
});

test("EC17 daily freebie: once a day, rotates by day", () => {
  world();
  const a = shop.takeFreebie(); assert.throws(() => shop.takeFreebie(), /already taken/);
  at(`${D(2)}T09:00:00`); const b = shop.takeFreebie();
  assert.notDeepEqual(a.give, b.give, "rotates"); assert.equal(wallet.balance("coins"), 3);
  // a skipped day never stacks: the next day there is exactly ONE freebie, never 2–3.
  at(`${D(5)}T09:00:00`);                                     // 3rd and 4th skipped
  const before = wallet.balance("coins"); shop.takeFreebie();
  assert.throws(() => shop.takeFreebie(), /already taken/, "one a day, however many days were skipped");
  assert.ok(wallet.balance("coins") - before <= 2, "only today's freebie was paid");
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM shop_buys WHERE offer = 'freebie'").get().n, 3, "days 1, 2 and 5 only");
});

// ---------- E-G items ----------
test("EC18 shield: spend a chosen %, at most 6%/day in total; a lost day's cost cut by it; a won day unchanged but spent", async () => {
  const { wake, walk } = world(); R._grant("shield", 10);
  const before = await scoreDay(D(1), { rpBefore: 1000 }); assert.equal(before.result, "loss");
  assert.throws(() => R.use("shield"), /How much/);
  R.use("shield", { amount: 4 }); assert.throws(() => R.use("shield", { amount: 3 }), /At most 6%/);
  R.use("shield", { amount: 2 }); assert.equal(R.inventory().shield, 4);
  const after = await scoreDay(D(1), { rpBefore: 1000 });
  const row = after.items.find((i) => i.kind === "shield");
  assert.ok(row, "shield row"); assert.equal(row.amount, Math.round(-before.delta * 6 / 100)); assert.equal(after.result, "loss");
  at(`${D(2)}T07:00:00`); tap(wake, D(2)); tap(walk, D(2)); R.use("shield", { amount: 3 });
  const won = await scoreDay(D(2), { rpBefore: 1000 });
  assert.equal(won.result, "win"); assert.ok(!won.items.some((i) => i.kind === "shield")); assert.equal(R.inventory().shield, 1, "spent anyway");
});

test("EC19 rest day: planned ≥1 day ahead, one per day, season limit, cancel until it starts", () => {
  world(); R._grant("rest-day", 3);
  assert.throws(() => R.use("rest-day"), /Pick a day/);
  assert.throws(() => R.use("rest-day", { day: D(1) }), /ahead/);
  const a = R.use("rest-day", { day: D(2) });
  assert.throws(() => R.use("rest-day", { day: D(2) }), /already/);
  const b = R.use("rest-day", { day: D(4) });
  assert.throws(() => R.use("rest-day", { day: D(5) }), /Only 2/);
  R.returnUse(b.id); assert.equal(R.inventory()["rest-day"], 2);
  at(`${D(2)}T06:00:00`); assert.throws(() => R.returnUse(a.id), /started/);
});

test("EC20 rest day scoring: 'rest', 0 RP except bypasses, not a win or loss; the next day isn't 'missed again'", async () => {
  const { wake, walk } = world(); R._grant("rest-day", 1);
  R.use("rest-day", { day: D(2) });
  tap(wake, D(1)); tap(walk, D(1));
  getDb().prepare("INSERT INTO rp_ledger (ts, day, module, kind, amount, reason) VALUES (?, ?, 'focus', 'pass', -60, 'Pass')").run(T, D(2));
  at(`${D(3)}T20:00:00`);
  const d3 = await scoreDay(D(3), { rpBefore: 1000 });
  assert.ok(!d3.items.find((i) => i.habitId === wake.id).twice, "D2 never happened: D3's miss is not ×2");
  await nextMorning(D(4));
  const d2 = getDb().prepare("SELECT * FROM rank_days WHERE date = ?").get(D(2));
  assert.equal(d2.result, "rest"); assert.equal(d2.delta, -60, "the bypass still costs");
  assert.ok(!getDb().prepare("SELECT 1 FROM rank_days WHERE date = ? AND result IN ('win','loss')").get(D(2)));
});

test("EC21 rest day and streaks / quests / bosses: a streak and an 'in a row' quest run across it; the boss needs one day less", () => {
  const { wake, walk } = world(D(1), { bossNeed: 2 }); R._grant("rest-day", 1);
  tap(wake, D(1)); R.use("rest-day", { day: D(3) });
  tap(wake, D(2)); at(`${D(4)}T07:00:00`); tap(wake, D(4));
  assert.equal(H.streak(wake, D(4)), 3, "D3 never happened: 1, 2, 4 in a row");
  assert.equal(inst("q-wake-run-2").status, "done");
  const items = [{ kind: "done", module: "body" }];
  const withRest = bossWeek(D(7), items, 0).find((b) => b.module === "body");
  assert.equal(withRest.need, 1, "need 2 − 1 rest day"); assert.equal(withRest.rest, 1);
  void walk;
});

test("EC22 booster cooldown: the same habit can't be boosted again for 15 days; another habit can", () => {
  const { wake, walk } = world(); R._grant("booster", 2);
  R.use("booster", { habitId: wake.id });
  at(`${D(2)}T09:00:00`); assert.throws(() => R.use("booster", { habitId: wake.id }), /again from 2027-03-16/);
  R.use("booster", { habitId: walk.id });
  R._grant("booster", 1); at(`${D(16)}T09:00:00`); R.use("booster", { habitId: wake.id });
  assert.equal(R.inventory().booster, 0);
});

test("EC23/EC24 nothing is used automatically: scoring days with items held changes nothing", async () => {
  world(); for (const i of ["shield", "rest-day", "booster", "streak-shield"]) R._grant(i, 1);
  await nextMorning(D(5));
  assert.deepEqual(Object.fromEntries(Object.entries(R.inventory()).filter(([, n]) => n)), { shield: 1, "rest-day": 1, booster: 1, "streak-shield": 1 });
  assert.equal(getDb().prepare("SELECT COUNT(*) c FROM item_uses").get().c, 0);
});

test("EC25 the wallet never goes below 0; balances are ledger sums", () => {
  world(); give("coins", 10);
  assert.throws(() => wallet.book("coins", -11, { source: "t", ref: "x" }), /Not enough coins/);
  wallet.book("coins", -10, { source: "t", ref: "y" });
  assert.equal(wallet.balance("coins"), 0);
  assert.equal(getDb().prepare("SELECT SUM(amount) s FROM wallet_ledger WHERE cur = 'coins'").get().s, 0);
});

test("EC26 the economy view has what the UI reads", () => {
  world(); give("xp", 35); give("coins", 9);
  const v = EC.view();
  assert.equal(v.wallet.coins, 9); assert.equal(v.pass.level, 2); assert.equal(v.pass.into, 5); assert.equal(v.pass.need, 30);
  assert.equal(v.pass.levels.length, 5); assert.deepEqual(v.pass.ready, [1, 2]);
  assert.ok(v.bag.find((b) => b.id === "shield").unit === "%");
  assert.ok(v.shop.offers.length === 3 && v.shop.freebie.give);
  assert.ok(Array.isArray(v.rarities) && v.rarities.length === 3);
});

test("EC27 quest cards show the XP that will be paid (config rule), no RP, no items", async () => {
  world();
  const { questsView } = await import("../src/quests/view.js");
  const v = await questsView(D(1));
  const c = v.quests.find((q) => q.title === "Wake 2 in a row"); assert.deepEqual(c.reward, { xp: 80, rp: 0, items: [] });
  assert.equal(v.quests.find((q) => q.title === "Wake 3 days").reward.xp, 25, "fallback");
  for (const b of v.bosses) assert.equal(b.xp, 40);
});

test("EC28 no hard-coding: renamed rarities, a new item and a new offer work from config alone", () => {
  world(D(1), { cfg: {
    "economy.drops.rarities": [{ id: "common" }, { id: "gold" }], "economy.drops.odds": { common: 50, gold: 50 },
    "economy.drops.tables": { common: [{ give: { item: "nap", n: 1 } }], gold: [{ give: { gems: 9 } }] },
    "items.nap": { name: "Nap", target: "habit", effect: { kind: "gain_mult", x: 1.1 }, cap: 4 },
    "economy.shop.offers": [{ id: "nap", give: { item: "nap", n: 1 }, price: { coins: 2 }, perSeason: 5 }],
  } });
  const [d] = grant({ drop: "common" }, { source: "t", ref: "z" }); const o = drops.open(d.id);
  assert.ok(["common", "gold"].includes(o.rarity));
  give("coins", 2); shop.buy("nap");
  assert.ok(R.inventory().nap >= 1);
});

test("EC29 special quest (taster) pays XP from config, once per habit per day; other outcomes pay nothing", () => {
  world(D(1), { cfg: { "economy.xp.sources": { "habit.tasted": { amount: 7, ref: ["habitId", "day"] } } } });
  const ev = (type, day = D(1), habitId = 9) => ({ type, id: Math.random(), payload: { habitId, day, outcome: "full", title: "Plank" } });
  assert.deepEqual(xp.earn(ev("habit.tasted")), { amount: 7, extra: 0, doubled: 0 });
  assert.equal(xp.earn(ev("habit.tasted")), null, "same habit, same day: paid once (undo + redo too)");
  assert.equal(xp.earn(ev("habit.changed")), null, "a normal log pays no XP");
  assert.deepEqual(xp.earn(ev("habit.tasted", D(8))), { amount: 7, extra: 0, doubled: 0 }, "another week's taster pays again");
  assert.equal(wallet.balance("xp"), 14);
});

test("EC28b no hard-coded currencies: a NEW currency from config alone is paid, priced, overflowed into and listed", () => {
  world(D(1), { cfg: {
    "economy.currencies": [{ id: "coins", name: "Coins", icon: "coin" }, { id: "gems", name: "Gems", icon: "gem" }, { id: "stars", name: "Stars", icon: "star" }],
    "economy.overflowTo": "stars",
    "economy.pass": { levels: 3, curve: { first: 10, step: 0, flat: 10 }, rewards: { default: { stars: 4, drop: null }, every: [], at: {} } },
    "economy.shop.offers": [{ id: "bst", give: { item: "booster", n: 1 }, price: { stars: 5 }, perSeason: 9 }],
  } });
  give("xp", 20);                                             // levels 1, 2 → 4 stars each
  const got = pass.collectAll();
  assert.deepEqual(got.flatMap((x) => x.got || []).filter((g) => g.kind === "currency").map((g) => [g.id, g.n]), [["stars", 4], ["stars", 4]]);
  assert.equal(wallet.balance("stars"), 8);
  assert.equal(wallet.wallet().stars, 8, "the wallet lists every configured currency");
  shop.buy("bst"); assert.equal(wallet.balance("stars"), 3, "priced in the new currency");
  grant({ item: "shield", n: 20 }, { source: "t", ref: "ov", rarity: "r3" });   // cap 10 → 10 over × 8 × 0.5 = 40 stars
  assert.equal(wallet.balance("stars"), 43, "overflow is paid in economy.overflowTo");
  const v = EC.view();
  assert.deepEqual(v.currencies.map((c) => c.id), ["coins", "gems", "stars"]); assert.equal(v.wallet.stars, 43);
  assert.throws(() => wallet.book("tokens", 1, { source: "t", ref: "x" }), /Unknown currency/, "an unconfigured currency is refused");
});

// ---------- tiers, XP doubler, pass offsets, lucky day ----------
test("EC31 tiers: a habit item works only on habits of its weight (by gain or miss weight)", () => {
  const { wake, walk } = world(D(1), { cfg: { "items.boost-mid": { name: "Booster · mid", target: "habit", fits: { by: "gain", levels: ["medium"] }, effect: { kind: "gain_mult", x: 1.5, mod: "boost" }, cap: 3 },
    "items.shield-heavy": { name: "Streak shield · heavy", target: "habit", fits: { by: "miss", levels: ["big", "huge"] }, effect: { kind: "hold_streak" }, cap: 2 } } });
  R._grant("boost-mid", 2); R._grant("shield-heavy", 2);
  assert.throws(() => R.use("boost-mid", { habitId: wake.id }), /only works on habits with gain weight medium \(Wake is big\)/);
  assert.ok(R.use("boost-mid", { habitId: walk.id }), "Walk's gain weight is medium");
  assert.ok(R.use("shield-heavy", { habitId: wake.id }), "Wake's miss weight is big");
  assert.throws(() => R.use("shield-heavy", { habitId: walk.id }), /miss weight big\/huge \(Walk is medium\)/);
  const v = EC.view(); assert.deepEqual(v.bag.find((b) => b.id === "boost-mid").fitIds, [walk.id], "the Bag only offers habits that fit");
});

test("EC32 XP doubler: min(XP earned, held) is added on top and used up; a replay uses nothing; it can't be used by hand", () => {
  world(D(1), { cfg: { "items.dbl": { name: "XP doubler", unit: " XP", target: "auto", effect: { kind: "xp_doubler" }, cap: 100000 },
    "economy.xp.sources": { "quest.completed": { amount: { field: "effort", table: { 4: 400 }, fallback: 0 }, ref: "questId" } } } });
  const ev = (n, id) => ({ type: "quest.completed", id: Math.random(), payload: { effort: 4, questId: id, day: D(1) } });
  R._grant("dbl", 100); assert.deepEqual(xp.earn(ev(400, "a")), { amount: 400, extra: 0, doubled: 100 });
  assert.equal(wallet.balance("xp"), 500); assert.equal(R.inventory().dbl, 0);
  R._grant("dbl", 500); assert.deepEqual(xp.earn(ev(400, "b")), { amount: 400, extra: 0, doubled: 400 });
  assert.equal(wallet.balance("xp"), 1300, "500 + 800"); assert.equal(R.inventory().dbl, 100, "100 left");
  assert.equal(xp.earn(ev(400, "b")), null, "a replay pays nothing and uses nothing"); assert.equal(R.inventory().dbl, 100);
  assert.throws(() => R.use("dbl"), /works by itself/);
});

test("EC33 pass rules with an offset: { n, r } pays at level % n == r; at > every > default", () => {
  world(D(1), { cfg: { "economy.pass": { levels: 20, rewards: { default: { drop: "r1" }, every: [{ n: 10, r: 4, give: { coins: 4 } }, { n: 20, r: 9, give: { coins: 9 } }, { n: 10, r: 0, give: { gems: 1 } }], at: { 10: { coins: 99 } } } } } });
  assert.deepEqual(pass.rewardOf(4), { coins: 4 }); assert.deepEqual(pass.rewardOf(14), { coins: 4 });
  assert.deepEqual(pass.rewardOf(9), { coins: 9 }); assert.deepEqual(pass.rewardOf(19), { drop: "r1" }, "19 % 20 is 19, not 9");
  assert.deepEqual(pass.rewardOf(20), { gems: 1 }); assert.deepEqual(pass.rewardOf(10), { coins: 99 }, "at wins"); assert.deepEqual(pass.rewardOf(3), { drop: "r1" });
});

test("EC34 lucky day: about one day in every N pays the lucky give instead of the freebie; the rest rotate as usual", () => {
  world(D(1), { cfg: { "economy.shop.freebie": [{ coins: 1 }], "economy.shop.lucky": { every: 30, give: { coins: 777, drop: null } } } });
  const days = Array.from({ length: 90 }, (_, i) => { const d = new Date(2027, 2, 1 + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  const lucky = days.filter((d) => shop.freebie(d).lucky);
  assert.ok(lucky.length >= 2 && lucky.length <= 4, `about 3 lucky days in 90: ${lucky.length}`);
  assert.deepEqual(shop.freebie(lucky[0]).give, { coins: 777 }); assert.deepEqual(shop.freebie(days.find((d) => !lucky.includes(d))).give, { coins: 1 });
});

test("EC35 Home counters are DATA (, fly animation): an item has its own counter only when its config says hud", () => {
  world(D(1), { cfg: { "items.t-a": { name: "A", icon: "shield", target: "day", hud: true, effect: { kind: "shield_pct" } }, "items.t-b": { name: "B", icon: "moon", target: "day", effect: { kind: "gain_mult", x: 2 } } } });
  const bag = EC.view(D(1)).bag.filter((x) => x.id.startsWith("t-"));
  assert.deepEqual(bag.map((x) => [x.id, x.hud]), [["t-a", true], ["t-b", false]]);
});

test("EC36 the ⓘ words are DATA: an item's `plain` reaches the Bag and every Shop offer of it", () => {
  world(D(1), { cfg: { "items.t-a": { name: "A", icon: "shield", target: "day", plain: "Simple words.", effect: { kind: "shield_pct" } }, "economy.shop.offers": [{ id: "o-a", give: { item: "t-a", n: 1 }, price: { coins: 1 } }] } });
  assert.equal(EC.view(D(1)).bag.find((b) => b.id === "t-a").plain, "Simple words.");
  assert.equal(shop.offers(D(1)).find((o) => o.id === "o-a").plain, "Simple words.");
});

test("EC37 tier looks are DATA (\"everything looks the same\"): an item's `look` reaches the Bag; none → null", () => {
  world(D(1), { cfg: { "economy.drops.rarities": [{ id: "r1", name: "One" }, { id: "r2", name: "Two", color: "#123456" }], "items.t-a": { name: "A", icon: "flame", target: "habit", look: { rarity: "r2", tier: 2 }, effect: { kind: "hold_streak" } }, "items.t-b": { name: "B", icon: "flame", target: "habit", effect: { kind: "hold_streak" } } } });
  const bag = EC.view(D(1)).bag;
  assert.deepEqual(bag.find((b) => b.id === "t-a").look, { rarity: "r2", tier: 2, color: "#123456" }, "the tier colour is resolved once, on the server (every page draws the same)");
  assert.equal(bag.find((b) => b.id === "t-b").look, null);
});

test("EC38 Emergency day: not done → Min (no miss RP, streaks held), the day is a loss; one a day; never on a rest day; returnable", async () => {
  const cfg = { "items.emergency": { name: "Emergency day", target: "day", effect: { kind: "hold_day", loss: true }, cap: 6 } };
  // Control world: Mon done, Tue missed (no item) → Wed's miss is "missed again".
  { const { wake: w0 } = world(D(1), { cfg }); tap(w0, D(1)); await nextMorning(D(2)); await nextMorning(D(3));
    assert.equal(H.status(H.get(w0.id), D(3)).zero?.twice, true, "control: after a missed day, a miss is 'missed again'"); }
  const { wake } = world(D(1), { cfg }); R._grant("emergency", 2); R._grant("rest-day", 1);
  tap(wake, D(1)); await nextMorning(D(2));                        // Mon done and scored
  const u = R.use("emergency");
  assert.throws(() => R.use("emergency"), /already on today/, "one a day");
  assert.equal(R.inventory().emergency, 1);
  const d = await scoreDay(D(2), { rpBefore: 0 });
  assert.equal(d.result, "loss", "still a loss");
  assert.ok(!d.items.some((i) => i.kind === "missed"), "nothing counts as missed");
  assert.ok(d.items.some((i) => i.kind === "min" && /Emergency day/.test(i.label)), "not-done items show as Min (Emergency day)");
  assert.equal(d.items.reduce((a, i) => a + i.amount, 0), 0, "0 RP: misses cost nothing, gains of a lost day aren't paid");
  assert.ok(d.checks.some((c) => c.id.startsWith("hold:") && !c.ok && /Emergency day used/.test(c.text)), "the ⓘ list says why it's a loss");
  await nextMorning(D(3));                                         // D(2) scored with the Emergency day
  assert.equal(H.status(H.get(wake.id), D(3)).zero?.twice, false, "the held day counted as Min: a miss today is NOT 'missed again'");
  // Taking it back (before the day is scored) returns it; a rest day refuses it.
  const v = R.use("emergency"); R.returnUse(v.id); assert.equal(R.inventory().emergency, 1, "returned to the Bag");
  R.use("rest-day", { day: D(4) }); at(`${D(4)}T08:00:00`);
  assert.throws(() => R.use("emergency"), /rest day/, "never on a rest day");
  assert.ok(u.id);
});

test("EC39 icons are DATA ('it should be config only'): an item's own svg reaches the Bag and its Shop offer", () => {
  const svg = '<circle cx="12" cy="12" r="8"/>';
  world(D(1), { cfg: { "items.t-icon": { name: "Iconic", svg, target: "day", effect: { kind: "boss_mult", x: 2 } }, "economy.shop.offers": [{ id: "o-i", give: { item: "t-icon", n: 1 }, price: { coins: 1 } }] } });
  assert.equal(EC.view(D(1)).bag.find((b) => b.id === "t-icon").svg, svg);
  assert.equal(shop.offers(D(1)).find((o) => o.id === "o-i").svg, svg);
});

test("EC40 an item means the activity was done: Habits publishes it (Emergency day / Streak shield → Min; Rest day → nothing due) and levels just consume it", async () => {
  const cfg = { "items.emergency": { name: "Emergency day", target: "day", effect: { kind: "hold_day", loss: true }, cap: 6 } };
  // Week 1 (Mon 1 – Sun 7): Rest day on Wed 3, every other day done at Full.
  const { wake, walk } = world(D(1), { cfg }); R._grant("rest-day", 1); R._grant("emergency", 1); R._grant("streak-shield", 1);
  R.use("rest-day", { day: D(3) });
  for (let i = 1; i <= 7; i++) if (i !== 3) { tap(wake, D(i)); tap(walk, D(i)); }
  at(`${D(8)}T07:00:00`);
  let w = H.weekReport("life", D(1), D(8));
  assert.equal(w.days, 6, "nothing was due on the Rest day, so it drops out"); assert.equal(w.due, 12);
  assert.equal(w.steady, true, "a Rest day doesn't cost the week (it used to: 'all 7 days' → never steady)");
  // Week 2 (Mon 8 – Sun 14): Emergency day on Tue 9 with nothing done; a Streak shield on a missed Walk on Thu 11.
  for (let i = 8; i <= 14; i++) {
    if (i === 9) { at(`${D(9)}T07:00:00`); R.use("emergency"); continue; }
    tap(wake, D(i)); if (i === 11) { R.use("streak-shield", { habitId: walk.id }); continue; } tap(walk, D(i));
  }
  at(`${D(15)}T07:00:00`);
  assert.equal(H.outcomeOn(H.get(wake.id), D(9)), "min", "Emergency day: the missed habit counts as Min");
  assert.equal(H.outcomeOn(H.get(walk.id), D(11)), "min", "Streak shield: the missed habit counts as Min");
  assert.equal(H.heldBy(H.get(walk.id), D(11)), "Streak shield", "the publisher can say which item held it (for labels)");
  const pub = getDb().prepare("SELECT outcome FROM habit_published WHERE habit_id = ? AND day = ?").get(walk.id, D(11))?.outcome;
  assert.equal(pub, "min", "what Habits PUBLISHED (habit.changed) is Min: consumers need no item logic");
  w = H.weekReport("life", D(8), D(15));
  assert.equal(w.heldPct, 100, "held: nothing counted as missed"); assert.equal(w.fullPct, 79, "but they are Mins, not Full (11 of 14)");
  assert.equal(w.steady, false, "3 Mins in 14 still drops below 85% Full: items help, they don't make a week free");
});

test("EC41 Streak shield: not on the same habit 2 days in a row (; Balance items.*.cooldownDays = 2)", async () => {
  const cfg = { "items.streak-shield": { name: "Streak shield", target: "habit", effect: { kind: "hold_streak" }, cap: 5, cooldownDays: 2, fits: null } };
  const { wake, walk } = world(D(1), { cfg }); R._grant("streak-shield", 4);
  at(`${D(1)}T20:00:00`); R.use("streak-shield", { habitId: wake.id });
  at(`${D(2)}T20:00:00`);
  assert.throws(() => R.use("streak-shield", { habitId: wake.id }), /again from/, "the next day on the same habit: refused");
  assert.ok(R.use("streak-shield", { habitId: walk.id }), "another habit the same day: fine");
  at(`${D(3)}T20:00:00`); assert.ok(R.use("streak-shield", { habitId: wake.id }), "a day later: fine again");
  const shipped = B.get("items");
  for (const k of ["streak-shield", "streak-shield-mid", "streak-shield-heavy"]) assert.equal(shipped[k]?.cooldownDays ?? 2, 2, `${k}: shipped with the 2-day rule`);
});

// ---------- IFX · items → effects → modules (, cases in "IFX") ----------
import * as FX from "../src/effects.js";
import fs from "node:fs";
import { METRICS } from "../src/quests/metrics.js";
import { dayChat } from "../src/day.js";
const lastEvent = (type) => { const r = getDb().prepare("SELECT payload FROM events WHERE type = ? ORDER BY id DESC LIMIT 1").get(type); return r ? JSON.parse(r.payload) : null; };
const published = (hid, day) => { const r = getDb().prepare("SELECT outcome, source FROM habit_published WHERE habit_id = ? AND day = ?").get(hid, day); return r && { outcome: r.outcome, source: JSON.parse(r.source || "null") }; };
const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("IFX1 shipped items and game events use an `effects` list of algorithm names (no old name anywhere)", () => {
  const items = JSON.parse(fs.readFileSync(new URL("../src/balance/defaults.json", import.meta.url), "utf8")).items;
  const events = JSON.parse(fs.readFileSync(new URL("../data/quests/core.json", import.meta.url), "utf8")).events;
  const kinds = (rows) => Object.fromEntries(rows.map(([id, d]) => [id, (d.effects || []).map((e) => e.kind)]));
  const it = kinds(Object.entries(items).filter(([k]) => !k.startsWith("_")));
  for (const [id, d] of Object.entries(items).filter(([k]) => !k.startsWith("_"))) { assert.ok(Array.isArray(d.effects) && d.effects.length, `${id}: effects list`); assert.equal(d.effect, undefined, `${id}: no single effect`); }
  assert.deepEqual(it.emergency, ["hold_day", "lose_day"]); assert.deepEqual(it["rest-day"], ["pause_day"]); assert.deepEqual(it["streak-shield-mid"], ["hold_habit"]);
  assert.deepEqual(it.shield, ["cut_loss"]); assert.deepEqual(it.booster, ["boost_pay"]); assert.deepEqual(it["xp-doubler"], ["bank_xp"]);
  for (const e of events) for (const f of e.effects || []) assert.ok(FX.KINDS.includes(f.kind), `${e.id}: ${f.kind}`);
  for (const [id, ks] of Object.entries(it)) for (const k of ks) assert.ok(FX.KINDS.includes(k), `${id}: ${k}`);
});

test("IFX2 old names / old single `effect` rows are still read (saved settings, old data)", () => {
  assert.deepEqual(FX.effectsOf({ effect: { kind: "rest_day" } }), [{ kind: "pause_day" }]);
  assert.deepEqual(FX.effectsOf({ effect: { kind: "hold_day", loss: true } }).map((e) => e.kind), ["hold_day", "lose_day"]);
  assert.deepEqual(FX.effectsOf({ effects: [{ kind: "gain_mult", x: 1.5 }] }), [{ kind: "boost_pay", x: 1.5 }]);
  for (const [old, now] of Object.entries(FX.OLD)) { assert.ok(FX.KINDS.includes(now), `${old} → ${now}`); assert.equal(FX.effectsOf({ effects: [{ kind: old }] })[0].kind, now); }
});

test("IFX3 an unknown effect is refused clearly (items when used; events by validation)", async () => {
  const cfg = { "items.teleport": { name: "Teleport", target: "day", effects: [{ kind: "teleport_day" }], cap: 3 } };
  world(D(1), { cfg }); R._grant("teleport", 1);
  assert.throws(() => R.use("teleport"), /unknown effect \(teleport_day\)/);
  assert.equal(R.inventory().teleport, 1, "nothing spent");
  const { validateEvent } = await import("../src/quests/pack.js");
  assert.ok(validateEvent({ id: "x", title: "X", length: "week", effects: [{ kind: "teleport_day" }] }, new Set()).some((p) => /unknown effect "teleport_day"/.test(p)));
});

test("IFX4 every algorithm has an owner; Habits-owned ones re-judge (recheck), the others need no call", () => {
  assert.equal(FX.KINDS.length, 11);
  for (const [k, a] of Object.entries(FX.ALGORITHMS)) {
    const owners = [a.owner].flat();
    assert.ok(owners.length && owners.every((o) => ["habits", "match", "economy"].includes(o)), `${k}: owner`);
    assert.equal(!!a.recheck, owners.includes("habits"), `${k}: Habits-owned ⇔ recheck`);
    assert.ok(a.about, `${k}: says what it does`);
  }
});

test("IFX8/IFX9 hold_day and lose_day are reusable on their own (Emergency = both)", async () => {
  const cfg = { "items.sick-day": { name: "Sick day", target: "day", effects: [{ kind: "hold_day" }], cap: 3 }, "items.doom": { name: "Doom", target: "day", effects: [{ kind: "lose_day" }], cap: 3 } };
  const { wake, walk } = world(D(1), { cfg }); R._grant("sick-day", 1); R._grant("doom", 1);
  at(`${D(1)}T20:00:00`); R.use("sick-day");
  let d = await scoreDay(D(1), { rpBefore: 0 });
  assert.ok(d.items.filter((i) => i.habitId).every((i) => i.kind === "min"), "hold_day alone: everything not done is Min");
  assert.ok(!d.checks.some((c) => c.id.startsWith("hold:")), "hold_day alone: no loss check (the day can still be won)");
  await nextMorning(D(2)); tap(wake, D(2)); tap(walk, D(2)); at(`${D(2)}T20:00:00`); R.use("doom");
  d = await scoreDay(D(2), { rpBefore: 0 });
  assert.ok(d.items.filter((i) => i.habitId).every((i) => i.kind === "done"), "everything done at Full");
  assert.ok(d.checks.some((c) => c.id === "hold:doom" && !c.ok && /Doom used: today counts as a loss/.test(c.text)), "lose_day alone: still a loss");
  assert.equal(d.result, "loss");
});

test("IFX13/IFX14 effects match habits by id, key / chain, or Discipline on the facts Habits hands over (no habits-table read)", () => {
  const { wake, walk } = world(D(1));
  const hW = H.get(wake.id), hK = H.get(walk.id);
  assert.ok(FX.hits({ habit: hW.key }, hW) && !FX.hits({ habit: hW.key }, hK), "by key");
  assert.ok(FX.hits({ habit: hW.chain }, hW), "by chain"); assert.ok(FX.hits({ module: "body" }, hK), "by Discipline");
  // A game event holding a habit by key, and one holding a whole Discipline: the missed habit counts as Min (before: ignored).
  const ins = getDb().prepare("INSERT INTO game_events (season, def_id, title, start, end, def) VALUES (3, ?, ?, ?, ?, ?)");
  ins.run("hold-wake", "Wake held", D(1), D(1), JSON.stringify({ effects: [{ kind: "hold_habit", habit: hW.key }] }));
  ins.run("hold-body", "Body held", D(2), D(2), JSON.stringify({ effects: [{ kind: "hold_habit", module: "body" }] }));
  at(`${D(3)}T08:00:00`);
  assert.equal(H.outcomeOn(H.get(wake.id), D(1)), "min", "held by key"); assert.equal(H.outcomeOn(H.get(walk.id), D(1)), "zero", "other habit untouched");
  assert.equal(H.outcomeOn(H.get(walk.id), D(2)), "min", "held by Discipline");
  assert.ok(!/\b(FROM|JOIN)\s+habits\b/.test(src("effects.js")), "effects.js never queries the habits table");
  assert.ok(!/\b(FROM|JOIN)\s+habits\b/.test(src("rewards.js")), "rewards.js never queries the habits table");
});

test("IFX17 all or nothing: if Habits can't re-judge, the item is NOT spent and nothing is recorded", async () => {
  const { wake } = world(D(1)); R._grant("streak-shield", 1);
  const before = getDb().prepare("SELECT COUNT(*) n FROM events WHERE type = 'item.used'").get().n;
  H.plug({ held: () => { throw new Error("Habits down"); } });
  try { assert.throws(() => R.use("streak-shield", { habitId: wake.id }), /Habits down/); }
  finally { H.plug({ held: FX.held }); }
  assert.equal(R.inventory()["streak-shield"], 1, "still in stock");
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM item_uses").get().n, 0, "no use row");
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM events WHERE type = 'item.used'").get().n, before, "no item.used");
  // Review the read cache must not keep what the rollback undid (a phantom shield / a ↩ for a use that doesn't exist).
  assert.equal(H.outcomeOn(H.get(wake.id), D(1)), "zero", "Wake is not held after the refused use");
  const { liveToday } = await import("../src/match.js");
  assert.equal((await liveToday(D(1))).onToday.length, 0, "no chip for the refused use");
});

test("IFX5/IFX6/IFX18 a shield re-judges the habit at once (source item); ↩ undoes it; item.used / item.returned carry the full fact", () => {
  const { wake } = world(D(1)); R._grant("streak-shield", 2);
  at(`${D(1)}T20:00:00`);
  const u = R.use("streak-shield", { habitId: wake.id });
  assert.deepEqual(published(wake.id, D(1)), { outcome: "min", source: { type: "item", id: "streak-shield" } }, "Habits published Min, caused by the item");
  assert.deepEqual(lastEvent("habit.changed").source, { type: "item", id: "streak-shield" });
  const rec = lastEvent("item.used");
  assert.deepEqual({ ...rec, id: 0 }, { id: 0, item: "streak-shield", name: "Streak shield", day: D(1), habitId: wake.id, amount: 1, left: 1,
    effects: [{ kind: "hold_habit" }], target: { type: "habit", habitId: wake.id, day: D(1) }, source: { type: "user", id: "app" } });
  R.returnUse(u.id);
  assert.equal(published(wake.id, D(1)).outcome, "zero", "↩: back to missed"); assert.equal(R.inventory()["streak-shield"], 2, "back in stock");
  assert.equal(lastEvent("item.returned").item, "streak-shield"); assert.deepEqual(lastEvent("item.returned").effects, [{ kind: "hold_habit" }]);
});

test("IFX19/IFX20 `source` on every habit.changed (app tap, chat, undo, item) and your own log wins over an item", async () => {
  const { wake, walk } = world(D(1)); R._grant("streak-shield", 1);
  at(`${D(1)}T07:00:00`); H.markDone(wake.id, D(1)); E.dispatchSync();
  assert.deepEqual(published(wake.id, D(1)).source, { type: "user", id: "app" }, "tap in the app");
  H.undo(wake.id, D(1)); assert.deepEqual(lastEvent("habit.changed").source, { type: "user", id: "app" }, "undo");
  const r = await dayChat(null, "@done walk", null);
  assert.ok(r.ok, r.reply); assert.deepEqual(published(walk.id, D(1)).source, { type: "user", id: "chat" }, "chat @done");
  at(`${D(1)}T20:00:00`); R.use("streak-shield", { habitId: wake.id });
  assert.equal(published(wake.id, D(1)).outcome, "min");
  H.markDone(wake.id, D(1), null, { outcome: "full" });
  assert.deepEqual(published(wake.id, D(1)), { outcome: "full", source: { type: "user", id: "app" } }, "own log wins");
});

test("IFX21 Habits has no item / effect code; a Rest day works with quests off (plugged in at startup)", () => {
  const hs = src("habits.js");
  assert.ok(!/from\s+"\.\/(effects|rewards)\.js"|from\s+"\.\/economy\//.test(hs), "habits.js imports nothing from effects / rewards / economy");
  _resetDb(); _resetScorers(); E._resetBus(); at(`${D(1)}T08:00:00`);   // a bare world: no R.wire(), no quests
  B.set("items.rest-day", { name: "Rest day", target: "plan", effects: [{ kind: "pause_day" }], cap: 3, minDaysAhead: 1 }, { force: true, reason: "test" });
  const w = H.add("body", { title: "Wake", gain: "big", miss: "big", day: D(1) });
  R._grant("rest-day", 1); R.use("rest-day", { day: D(3) });
  assert.equal(H.isDue(H.get(w.id), D(3)), false, "nothing due on the Rest day"); assert.equal(H.isDue(H.get(w.id), D(4)), true);
});

test("IFX22 quest progress by value asks Habits: a held (Min) day counts as done", () => {
  const { wake } = world(D(1)); R._grant("streak-shield", 1);
  at(`${D(1)}T20:00:00`); R.use("streak-shield", { habitId: wake.id });
  at(`${D(2)}T08:00:00`);
  assert.equal(METRICS["habit.value"].fn(D(1), { module: "body", habit: H.get(wake.id).key }, D(2)), 1, "the shielded day counts 1 (item = done)");
  assert.ok(!/FROM\s+habit_logs/.test(fs.readFileSync(new URL("../src/quests/metrics.js", import.meta.url), "utf8")), "metrics never reads Habits' raw logs");
});

test("IFX23/IFX24 picked icons come from Habits; the uninstall 'used' mark goes through guardrails (no other module touches their tables)", async () => {
  const { wake } = world(D(1));
  H.update(wake.id, { spec: { ...H.get(wake.id).spec, icon: "alarm" } }, null);
  assert.deepEqual(H.pickedIcons(), { [wake.id]: "alarm" });
  assert.ok(!/\bFROM\s+habits\b/.test(src("match.js")), "match.js never queries the habits table");
  const G = await import("../src/guardrails.js");
  assert.equal(typeof G.markUsed, "function");
  assert.ok(!/\b(UPDATE|INTO)\s+loosens\b/.test(src("server.js")), "server.js never writes guardrails' table");
});

test("IFX7b today's match lists each item USE once, even when the item has several algorithms (Emergency day = hold_day + lose_day)", async () => {
  const cfg = { "items.emergency": { name: "Emergency day", target: "day", effects: [{ kind: "hold_day" }, { kind: "lose_day" }], cap: 6 } };
  world(D(1), { cfg }); R._grant("emergency", 1);
  at(`${D(1)}T20:00:00`); R.use("emergency");
  const { liveToday } = await import("../src/match.js");
  const t = await liveToday(D(1));
  assert.equal(t.onToday.length, 1, "one chip"); assert.equal(t.onToday[0].item, "emergency");
});

test("IFX13b an effect naming step 1's key follows the habit up its chain in the Match too (early-bird-week names 'wake')", async () => {
  const { wake } = world(D(1));
  const w1 = H.get(wake.id);
  const w2 = H.add("body", { title: "Wake early", gain: "big", miss: "big", level: 2, chain: w1.chain, day: D(1) });
  const { setLevel } = await import("../src/ladder.js"); setLevel("life", 2, D(2));
  at(`${D(2)}T08:00:00`);
  const row = H.quests("body", D(2), { live: true }).find((q) => q.habitId === w2.id);
  assert.ok(row && row.keys.includes(w1.key), "the Match row carries the chain's keys");
  assert.ok(FX.hits({ habit: w1.key }, row), "boost_pay / cancel_penalty naming 'wake' hit step 2 in the Match");
  assert.ok(FX.hits({ habit: w1.key }, H.factsOf(H.get(w2.id))), "and holds in Habits");
  const fx = FX.forQuest([{ kind: "boost_pay", habit: w1.key, x: 1.5, source: { name: "Early bird week" } }], row);
  assert.equal(fx.x, 1.5);
});

test("IFX11b/IFX22b cancelling a planned Rest day publishes nothing for the future day; quest value keeps its old numbers", () => {
  const { wake } = world(D(1)); R._grant("rest-day", 1);
  at(`${D(1)}T08:00:00`);
  const u = R.use("rest-day", { day: D(3) }), n0 = getDb().prepare("SELECT COUNT(*) n FROM habit_published WHERE day = ?").get(D(3)).n;
  R.returnUse(u.id);
  assert.equal(n0, 0, "planning: nothing published for a future day");
  assert.equal(getDb().prepare("SELECT COUNT(*) n FROM habit_published WHERE day = ?").get(D(3)).n, 0, "cancelling: nothing either");
  // A log on a day it isn't due still counts (as before the change); a taster log counts 0.
  const w = H.get(wake.id);
  assert.equal(H.valueOn(w, D(1)), 0, "not done → 0");
  tap(wake, D(1)); assert.equal(H.valueOn(H.get(wake.id), D(1)), 1, "done → 1");
});

test("IFX30 Shield (cut_loss), refused while today is winning; a day it was used on that ends WON gets it back", async () => {
  const { wake, walk } = world(D(1)); R._grant("shield", 10);
  // Losing (nothing done yet): allowed.
  at(`${D(1)}T09:00:00`); await R.useNow("shield", { amount: 5 });
  assert.equal(R.inventory().shield, 5);
  // Then the day turns into a win: it ends WON → the 5% comes back, recorded as a refund.
  tap(wake, D(1)); tap(walk, D(1));
  await nextMorning(D(2));
  const sc = getDb().prepare("SELECT result FROM rank_days WHERE date = ?").get(D(1)).result;
  assert.equal(sc, "win", "the day was won");
  assert.equal(R.inventory().shield, 10, "refunded");
  const r = lastEvent("item.returned"); assert.equal(r.reason, "won"); assert.deepEqual(r.source, { type: "system", id: "won-day" });
  // While winning: refused.
  tap(wake, D(2)); tap(walk, D(2));
  const { liveToday } = await import("../src/match.js");
  assert.equal((await liveToday(D(2))).result, "win");
  await assert.rejects(() => R.useNow("shield", { amount: 5 }), /Today is winning right now/);
  assert.equal(R.inventory().shield, 10, "nothing spent");
});

test("IFX31 items refuse a habit not due today, a hold on a habit already done, and a malformed planned date", () => {
  const { wake } = world(D(1)); R._grant("streak-shield", 2); R._grant("rest-day", 1);
  const lunch = H.add("body", { title: "Lunch walk", gain: "big", miss: "big", schedule: { type: "days", days: [3] }, day: D(1) });   // Wednesdays only
  at(`${D(1)}T20:00:00`);
  assert.throws(() => R.use("streak-shield", { habitId: lunch.id }), /isn't due today/);
  tap(wake, D(1));
  assert.throws(() => R.use("streak-shield", { habitId: wake.id }), /already done today/);
  assert.throws(() => R.use("rest-day", { day: "2026-12-5" }), /isn't a date/);
  assert.throws(() => R.use("rest-day", { day: "zzzz" }), /isn't a date/);
  assert.equal(R.inventory()["streak-shield"], 2); assert.equal(R.inventory()["rest-day"], 1);
});

// ---------- QX147 · Emergency day corner cases (were "not run yet") ----------
test("QX147 Emergency day corners: a Focus bypass the same day still costs; a boss beaten on that Sunday keeps its RP; overflow above the hold cap → coins; Mythic drops can give one", async () => {
  const cfg = { "items.emergency": { name: "Emergency day", target: "day", effects: [{ kind: "hold_day" }, { kind: "lose_day" }], cap: 3 } };
  const { wake, walk } = world(D(1), { cfg }); R._grant("emergency", 3);
  const { chargeAmount } = await import("../src/ledger.js");
  // (1) Mon: Emergency day + a Focus bypass → 0 RP for habits, but the bypass is still charged.
  at(`${D(1)}T20:00:00`); R.use("emergency"); chargeAmount("focus", "pass", 40, { reason: "Focus pass" });
  const d1 = await scoreDay(D(1), { rpBefore: 1000 });
  assert.equal(d1.result, "loss");
  assert.ok(d1.items.some((i) => i.kind === "bypass" && i.amount === -40), "bypass on the bill");
  assert.equal(d1.delta, -40, "the day costs exactly the bypass: habits are Min (no miss cost) and a lost day pays nothing");
  // (2) Sun: the week's boss is beaten (Tue–Sat done), Emergency day on Sunday → the boss RP is still paid.
  for (let i = 2; i <= 6; i++) { tap(wake, D(i)); tap(walk, D(i)); }
  at(`${D(7)}T20:00:00`); R.use("emergency");
  await nextMorning(D(8));
  const d7 = JSON.parse(getDb().prepare("SELECT items FROM rank_days WHERE date = ?").get(D(7)).items);
  assert.ok(d7.some((i) => i.kind === "boss" && i.amount > 0), "boss RP kept on an Emergency Sunday");
  // (3) Above the hold cap (3 here) → overflow coins, never a 4th.
  const coins0 = wallet.balance("coins");
  R._grant("emergency", 0); const held0 = R.inventory().emergency;
  grant({ item: "emergency", n: 3 }, { source: "test", ref: "ovf", rarity: "r3" });
  assert.equal(R.inventory().emergency, 3, "capped");
  assert.ok(wallet.balance("coins") > coins0, `overflow paid in coins (held before: ${held0})`);
  // (4) The shipped Mythic drop table can give an Emergency day.
  const shipped = JSON.parse(fs.readFileSync(new URL("../src/balance/defaults.json", import.meta.url), "utf8"));
  assert.ok(shipped.economy.drops.tables.mythic.some((x) => x.give?.item === "emergency"));
});
