import crypto from "node:crypto";
import "./effects.js";   // items / events plug their answers into Habits at startup, whatever else is on ()
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { PORT, ROOT, HOME } from "./config.js";
import { getDb, setting, setSetting } from "./db.js";
import * as balance from "./balance/index.js";
import * as backup from "./backup.js";
import * as winplan from "./winplan.js";
import * as guardrails from "./guardrails.js";
import * as events from "./events.js";
import * as ops from "./ops/index.js";
import * as clock from "./clock.js";
import { wireCore } from "./wire.js";
import * as quests from "./quests/engine.js";
import * as proposer from "./quests/proposer.js";
import { questsView } from "./quests/view.js";
import * as rewards from "./rewards.js";
import * as economy from "./economy/index.js";
import { loadModules } from "./modules.js";
import { available as aiAvailable } from "./ai.js";
import * as ai from "./ai.js";
import * as ledger from "./ledger.js";
import { listSeasons, journey } from "./history.js";
import { registry } from "./disciplines.js";
import * as match from "./match.js";
import * as habits from "./habits.js";
import * as reminders from "./reminders.js";
import { notify } from "./notify.js";
import { poolOf } from "./ladder.js";
import { localDate, now, setClock, dayStartsAt, addDays, dayTime } from "./time.js";
import { dayView, dayChat, draftHabit } from "./day.js";
import * as guideMod from "./guide.js";
import { monthView, yearHeat } from "./analytics.js";
import { rankView } from "./rank.js";
import { profileView } from "./profile.js";

const PUBLIC = path.join(ROOT, "public");
const EMBLEM_DIR = path.join(HOME, "emblems");
const MIME = { ".webp": "image/webp", ".jpg": "image/jpeg", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };

const SANDBOX = process.env.KAIZEN_SANDBOX === "1";
const questsOn = () => SANDBOX || setting("core", "quests_on", true) !== false;   // the game layer is ON for a new install; core/quests_on = false turns it off
// The sandbox clock survives a restart (scripts/sandbox.sh keep): its offset is saved in the sandbox's own folder.
const OFFSET_FILE = path.join(HOME, "sandbox-offset");
let sandboxOffset = SANDBOX && fs.existsSync(OFFSET_FILE) ? Number(fs.readFileSync(OFFSET_FILE, "utf8")) || 0 : 0;
if (SANDBOX) setClock(() => Date.now() + sandboxOffset);
export function createApp() {
  const routes = [];
  const jobs = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
    routes.push({ method, re, keys, handler });
  };
  const every = (ms, fn) => jobs.push({ ms, fn, last: 0 });

  // extension auto-update: a fingerprint of the extension folder
  route("GET", "/ext/version", () => {
    const dir = path.join(ROOT, "extension");
    const v = fs.readdirSync(dir, { recursive: true }).map((f) => `${f}:${fs.statSync(path.join(dir, f)).mtimeMs}`).sort().join("|");
    return { version: crypto.createHash("sha1").update(v).digest("hex").slice(0, 16) };
  });
  route("GET", "/api/health", async () => { const s = match.seasonFor(localDate());
    return { ok: true, ai: await aiAvailable(), time: now(), dayStartsAt: dayStartsAt(), today: localDate(), sandbox: SANDBOX, season: { n: s.n, name: s.name, start: s.start, end: s.end }, events: events.health() }; });
  // Quests + reward items (F29 / F28): Day's quest section, mega switch, chest, items.
  route("GET", "/api/quests", async () => (questsOn() ? await questsView() : { off: true }));
  route("POST", "/api/quests/:id/switch", async ({ params, body }) => { const q = quests.switchMega(Number(params.id), body.def); await events.dispatch(); return q; });
  route("POST", "/api/quests/:id/seen", ({ params }) => quests.markSeen(params.id));
  // Quest proposer (v2): pending proposals for new habits / opened levels; the player approves or dismisses each.
  route("GET", "/api/quests/proposals", () => (questsOn() ? { items: proposer.pending() } : { items: [] }));
  route("POST", "/api/quests/proposals/:id/approve", async ({ params }) => { const r = proposer.approve(params.id); await events.dispatch(); return r; });
  route("POST", "/api/quests/proposals/:id/reject", async ({ params }) => { const r = proposer.reject(params.id); await events.dispatch(); return r; });
  route("POST", "/api/items/use", async ({ body }) => { const u = await rewards.useNow(body.item, { habitId: body.habitId || null, amount: body.amount ?? null, day: body.day || null }); await events.dispatch(); return u; });
  // F32 economy (): wallet · season pass · drops · shop. Every write is one transaction + an event.
  route("GET", "/api/economy", () => economy.view());
  route("GET", "/api/wallet", ({ query }) => ({ ...economy.wallet.wallet(), history: economy.wallet.history(Number(query.get("limit") || 100)) }));
  route("POST", "/api/pass/claim", async ({ body }) => { const r = economy.pass.claim(body.level); await events.dispatch(); return r; });
  route("POST", "/api/pass/open", () => economy.pass.onOpen());   // app open: season-end notices only
  route("POST", "/api/pass/collect", async () => { const r = { items: economy.pass.collectAll({ why: "hand" }), notices: [] }; await events.dispatch(); return r; });   // "Collect all", by hand
  route("POST", "/api/drops/:id/open", async ({ params }) => { const r = economy.drops.open(params.id); await events.dispatch(); return r; });
  route("POST", "/api/shop/buy", async ({ body }) => { const r = economy.shop.buy(body.offer); await events.dispatch(); return r; });
  route("GET", "/api/handbook", async () => (await import("./handbook.js")).handbook());   // the in-game Guide
  route("POST", "/api/shop/freebie", async () => { const r = economy.shop.takeFreebie(); await events.dispatch(); return r; });
  route("POST", "/api/items/return", async ({ body }) => { const r = rewards.returnUse(body.id); await events.dispatch(); return r; });
  // Pub/sub: subscribers' places, errors and sources (another app a module reads) — what the header warning is built from.
  route("GET", "/api/events/health", () => ({ ...events.health(), cursors: events.cursors() }));
  // System dashboard: health of jobs, code, backups, database, services, logs (src/ops)
  route("GET", "/api/ops", () => ops.overview());
  route("POST", "/api/ops/check", async ({ body }) => ({ results: await ops.collect({ all: true, only: body?.id || null }) }));
  route("GET", "/api/ops/history", ({ query }) => ops.history(query.get("id"), Number(query.get("hours") || 24)));
  route("GET", "/api/ops/logs", ({ query }) => ops.logs(query.get("file") || "service", Number(query.get("lines") || 200)));
  route("POST", "/api/ops/action", ({ body }) => ops.action(body?.action));
  route("GET", "/api/ops/graphs", ({ query }) => ops.graphs(Number(query.get("days") || 30)));
  // SANDBOX (KAIZEN_SANDBOX=1, separate KAIZEN_HOME + port): a time machine for end-to-end tests and for trying features.
  // It never exists in the real app: these routes are only registered in a sandbox process.
  if (SANDBOX) {
    route("GET", "/api/sandbox", () => ({ on: true, now: now(), today: localDate() }));
    route("POST", "/api/sandbox/time", async ({ body }) => {
      const t = new Date(now());
      if (body.to) sandboxOffset = new Date(body.to).getTime() - Date.now();
      else if (body.hours) sandboxOffset += Number(body.hours) * 3600e3;
      else if (body.nextDay || body.nextMonday) {
        // In KAIZEN days: the next day (or Monday) after today's Kaizen day, at `at` on that day (before the day
        // start = the night after it, like a habit's time).
        let d = addDays(localDate(), 1); if (body.nextMonday) while (new Date(d + "T12:00:00").getDay() !== 1) d = addDays(d, 1);
        sandboxOffset = dayTime(d, String(body.at || "07:00")) - Date.now();
      }
      fs.writeFileSync(OFFSET_FILE, String(sandboxOffset));
      const before = getDb().prepare("SELECT MAX(id) AS m FROM events").get().m || 0;
      await clock.catchUp();
      const scored = getDb().prepare("SELECT payload FROM events WHERE type = 'day.scored' AND id > ? ORDER BY id").all(before).map((r) => JSON.parse(r.payload));
      return { now: now(), today: localDate(), scored: scored.map((d) => ({ date: d.day, result: d.result, delta: d.delta })) };
    });
    // E2E: finish a quest now through the real completion path (XP, pass, Home animation follow).
    route("POST", "/api/sandbox/quest/complete", async ({ body }) => { const q = quests._completeNow(body.id); await events.dispatch(); return q; });
    // E2E: give items (to test using them before any quest is finished).
    route("POST", "/api/sandbox/grant", ({ body }) => { rewards._grant(body.item, Number(body.n) || 1); return rewards.inventory(); });
    // E2E: give XP / coins / gems (sandbox only; a ref so it's booked once per call).
    route("POST", "/api/sandbox/wallet", async ({ body }) => { const r = economy.wallet.book(body.cur, Number(body.n), { source: "sandbox", ref: `sandbox:${Date.now()}:${Math.random()}` }); await events.dispatch(); return { ...r, wallet: economy.wallet.wallet() }; });
    // E2E: make one subscriber fail on purpose (its events wait, others carry on); switch it off and it catches up.
    route("POST", "/api/sandbox/fault", async ({ body }) => { events.setFault(body.subscriber, !!body.on); if (!body.on) { getDb().prepare("UPDATE event_cursors SET next_try_at = 0 WHERE subscriber = ?").run(body.subscriber); await events.dispatch(); } return events.health(); });
  }
  route("GET", "/api/loosens", () => { guardrails.tick(); return { items: guardrails.list({ statuses: ["pending", "active"] }), usedThisWeek: guardrails.usedThisWeek(), limit: guardrails.WEEKLY_LIMIT, waitMs: guardrails.WAIT_MS }; });
  route("DELETE", "/api/loosens/:id", ({ params }) => guardrails.cancel(Number(params.id)));
  // ranked view (sample data until Season 1 starts; P1 fills the same contract from real matches)
  route("GET", "/api/rank", async ({ query }) => { const live = await match.liveToday().catch(() => null);
    const hb = await import("./handbook.js");
    if (live?.stakes) live.stakes = hb.stakeTexts(live.stakes, live.result === "win");   // words for Today's stakes
    // Each habit's number, explained (words: topics.json → breakdown). The day's multipliers-if-won = any live stakes rule with a
    // breakdown.dayMult entry and a multiplier x (today: rescue) — a new such rule needs only its words, no code here.
    const W = hb.breakdownWords();
    const dayMults = (live?.stakes || []).filter((x) => W.dayMult?.[x.id] && Number(x.vars?.x) > 1).map((x) => ({ x: Number(x.vars.x), icon: W.dayMult[x.id].icon, label: match.fillVars(W.dayMult[x.id].label, x.vars) }));
    const v = rankView({ season: query.get("season"), live }); if (v.today) v.today.nudge = guideMod.matchTodo(live);
    const closed = (v.today?.nudge?.todo || []).filter((x) => x.closed).map((x) => x.habitId);   // check-ins already closed today
    v.days = (v.days || []).map((d) => match.explain(d, { W, dayMults: d.live ? dayMults : [], live: !!d.live, closed: d.live ? closed : [] })); if (v.today) v.today = { ...match.explain(v.today, { W, dayMults, live: true, closed }), nudge: v.today.nudge };
    return v; });
  route("GET", "/api/disciplines", () => ({ items: registry() }));
  // Day screen (home): the timetable across Disciplines. View only; habits are logged from here or by chat.
  // ?day=YYYY-MM-DD reads another day (it was ignored: ); anything else = today.
  route("GET", "/api/day", ({ query }) => { const d = query.get("day"); return dayView(/^\d{4}-\d\d-\d\d$/.test(d || "") ? d : undefined); });
  route("GET", "/api/winplan", () => winplan.winPlan());   // F27: cheapest ways to win today / best extra gains
  route("POST", "/api/backup", ({ body }) => ({ file: backup.manual(String(body.why || "manual")) }));   // kaizen backup "why"
  route("GET", "/api/mods", () => { const { _about, ...m } = balance.get("mods"); return m; });   // multiplier kinds (UI tags)
  // The Guide (F14): rule findings now; the local AI's one-liner once it's ready (cached per day).
  // Guide panel on Day is off by default: a UI preference, not a game rule, so no guardrails.
  const guideShown = () => setting("core", "guide_show", null) ?? guideMod.guideRules().show ?? false;
  route("POST", "/api/guide/show", ({ body }) => (setSetting("core", "guide_show", !!body.on), { show: !!body.on }));
  route("GET", "/api/guide", async () => { if (!guideShown()) return { show: false, findings: [] }; const live = await match.liveToday().catch(() => null); const findings = guideMod.guide({ live });
    return { show: true, findings, line: guideMod.aiLine(ai, findings), stake: (live?.items || []).filter((i) => i.kind === "missed" && i.key).map((i) => ({ key: `${i.module}:${i.key}`, cost: -i.amount })), atStake: live ? -live.items.filter((i) => i.kind === "missed").reduce((a, i) => a + i.amount, 0) : 0 }; });
  route("GET", "/api/guide/export", () => guideMod.exportWeek());
  // Analytics: a Discipline's month (its page) and its last 12 months (Profile).
  route("GET", "/api/analytics/:module", ({ params, query }) => {
    const m = query.get("month"); if (m && !/^\d{4}-\d{2}$/.test(m)) throw Object.assign(new Error("month is YYYY-MM"), { code: "bad" });
    if (!registry().some((d) => d.id === params.module)) throw Object.assign(new Error("No such Discipline."), { code: "missing" });
    return monthView(params.module, m || undefined);
  });
  route("GET", "/api/heat/:module", ({ params }) => yearHeat(params.module));
  route("POST", "/api/day/chat", ({ body }) => dayChat(ai, body.text, guardrails));
  route("GET", "/api/habits", ({ query }) => {
    const mod = query.get("module"), today = localDate(), days = [];
    for (let i = 13; i >= 0; i--) { const d = new Date(today + "T12:00:00"); d.setDate(d.getDate() - i); days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); }
    const pool = mod ? poolOf(mod) : null;
    return { days, ladder: pool ? habits.ladderStatus(pool, today) : null, items: habits.list(mod).map((h) => ({ ...h, scheduleText: habits.scheduleText(h.schedule), today: habits.status(h, today),
      history: days.map((d) => { const x = habits.status(h, d); return { day: d, due: x.due, done: x.done, outcome: x.outcome, value: x.value, breach: x.breach, pending: x.pending, locked: x.locked }; }) })) };
  });
  route("POST", "/api/habits/:id/edit", async ({ params, body }) => {   // a new Min wording is judged by the local AI first (habits.judgeNewMin)
    const h = habits.get(Number(params.id)); if (h) habits.blockIfWaiting(h, guardrails);   // say "waiting" before spending an AI call
    const minJudge = await habits.judgeNewMin(ai, h, body.patch || {});
    return { ...habits.update(Number(params.id), body.patch || {}, guardrails, body.reason, { minJudge }), ...(minJudge ? { minJudge } : {}) };
  });
  route("DELETE", "/api/habits/:id", ({ params, query }) => habits.remove(Number(params.id), guardrails, query.get("reason") || ""));
  route("POST", "/api/habits/:id/done", async ({ params, body }) => { const r = habits.markDone(Number(params.id), body.day || localDate(), null, { outcome: body.outcome, value: body.value, option: body.option }); await events.dispatch(); return r; });   // waits for subscribers: quests and XP are settled when it answers
  // F11 interview: a new habit needs every answer: what, Full, Min (or "no Min"), frequency, level. Weights may wait.
  route("POST", "/api/habits/draft", ({ body }) => draftHabit(ai, String(body.text || "")));
  route("POST", "/api/habits", ({ body }) => {
    const h = body.habit || {}, sp = h.spec || {}, bad = (m) => { throw Object.assign(new Error(m), { code: "bad" }); };
    if (!poolOf(body.module)) bad("Habits belong to a habit Discipline (a ladder pool).");
    if (!String(h.title || "").trim()) bad("What is the habit? (name)");
    if (!String(sp.full || "").trim()) bad("What counts as Full?");
    if (!(sp.min?.length || sp.noMin || sp.measure?.min != null)) bad("What is the Min? (or tick “no Min: done or not”)");
    if (!h.schedule?.type) bad("How often?");
    if (!(Number(h.level) >= 1)) bad("Which level does it unlock at?");
    return habits.add(body.module, { ...h, day: localDate() });
  });
  // Reminders and to-dos (F12): not habits, never scored.
  route("GET", "/api/reminders", () => ({ today: reminders.forDay(), upcoming: reminders.upcoming(), all: reminders.all().map((r) => ({ ...r, when: r.schedule ? habits.scheduleText(r.schedule) : r.on_day })) }));
  route("POST", "/api/reminders", ({ body }) => reminders.add(body));
  route("POST", "/api/reminders/:id/edit", ({ params, body }) => reminders.update(Number(params.id), body));
  route("POST", "/api/reminders/:id/done", ({ params, body }) => reminders.done(Number(params.id), body.day || localDate()));
  route("POST", "/api/reminders/:id/undo", ({ params, body }) => reminders.undone(Number(params.id), body.day || localDate()));
  route("DELETE", "/api/reminders/:id", ({ params }) => reminders.remove(Number(params.id)));
  route("POST", "/api/habits/:id/undo", ({ params, body }) => habits.undo(Number(params.id), body.day));
  route("GET", "/api/emblems", () => {
    const files = fs.existsSync(EMBLEM_DIR) ? fs.readdirSync(EMBLEM_DIR).filter((f) => /\.(png|svg|webp|jpg)$/i.test(f)) : [];
    return { dir: EMBLEM_DIR, custom: Object.fromEntries(files.map((f) => [f.replace(/\.\w+$/, "").toLowerCase(), `/custom-emblems/${encodeURIComponent(f)}`])) };
  });
  route("GET", "/api/rank/seasons", () => ({ seasons: listSeasons() }));
  route("GET", "/api/rank/journey", () => journey());
  route("GET", "/api/profile", async () => profileView({ live: await match.liveToday().catch(() => null) }));
  // The name on the Profile (kaizen name "<name>"); 1–40 characters.
  route("POST", "/api/profile/name", ({ body }) => { const n = String(body?.name || "").trim().slice(0, 40); if (!n) throw new Error("name required"); setSetting("core", "player_name", n); return { name: n }; });

  // rank costs (bypass = RP loss)
  route("GET", "/api/rp", () => ({ today: ledger.day(), recent: ledger.recent(30), costs: ledger.costs(), labels: ledger.COST_LABELS, confirmed: ledger.costsConfirmed() }));
  route("POST", "/api/rp/costs", ({ body }) => ({ costs: ledger.setCosts(body.costs || {}), confirmed: true }));

  // uninstall: a reason + one week to cool off; then `kaizen uninstall` runs it
  guardrails.register("core", { apply(l) { if (l.kind === "uninstall") import("./notify.js").then((n) => n.notify("Kaizen", "Your uninstall request has finished its week. Run: kaizen uninstall")); } });
  const uninstallState = () => {
    guardrails.tick();
    const rows = guardrails.list({ module: "core", statuses: ["pending", "done"] }).filter((l) => l.kind === "uninstall" && !l.meta.used);
    const pending = rows.find((l) => l.status === "pending") || null;
    const ready = rows.find((l) => l.status === "done") || null;
    return { pending, ready, waitDays: Math.round(guardrails.waitFor("uninstall") / 864e5), cost: ledger.costs().uninstall };
  };
  route("GET", "/api/system/uninstall", () => uninstallState());
  route("POST", "/api/system/uninstall", ({ body }) => { guardrails.request({ module: "core", kind: "uninstall", target: "kaizen", reason: body.reason }); return uninstallState(); });
  route("POST", "/api/system/uninstall/used", () => {
    const st = uninstallState();
    if (!st.ready) throw Object.assign(new Error("No approved uninstall."), { code: "not_ready" });
    guardrails.markUsed(st.ready.id);                   // through its owner (never another module's table)
    return { ok: true };
  });

  route("GET", "/api/events", ({ query }) => ({ items: events.recent({ type: query.get("type") || undefined, limit: Number(query.get("limit") || 50) }) }));

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = url.pathname.match(r.re);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      let body = {};
      if (req.method !== "GET") {
        const raw = await new Promise((ok) => { let s = ""; req.on("data", (c) => { s += c; if (s.length > 1e6) req.destroy(); }); req.on("end", () => ok(s)); });
        try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
      }
      try {
        const out = await r.handler({ params, query: url.searchParams, body, req });
        // A handler may answer with bytes (e.g. a site icon): { __raw: { type, body, maxAge } }.
        if (out?.__raw) { res.writeHead(200, { "Content-Type": out.__raw.type, "Cache-Control": `max-age=${out.__raw.maxAge || 0}`, ...cors }); return res.end(out.__raw.body); }
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors });
        return res.end(JSON.stringify(out ?? { ok: true }));
      } catch (e) {
        const code = e.code === "missing" ? 404 : e.code ? 409 : 500;
        if (code === 500) console.error("[server]", req.method, url.pathname, e);
        res.writeHead(code, { "Content-Type": "application/json", ...cors });
        return res.end(JSON.stringify({ error: e.message, code: e.code || "error" }));
      }
    }
    // your own emblem art: ~/.kaizen/emblems/<tier>.png|.svg|.webp (e.g. masters.png) replaces that tier's drawn emblem
    if (url.pathname.startsWith("/custom-emblems/")) {
      const f = path.join(EMBLEM_DIR, path.basename(url.pathname));
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
      return fs.createReadStream(f).pipe(res);
    }
    // SANDBOX only: the extension's block page served as a normal page for e2e tests (/ext-test/block.html?u=…&core=…).
    if (SANDBOX && url.pathname.startsWith("/ext-test/")) {
      const EXT = path.join(path.dirname(PUBLIC), "extension"), f = path.join(EXT, path.basename(url.pathname));
      if (!f.startsWith(EXT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
      return fs.createReadStream(f).pipe(res);
    }
    // a module's own page files: modules/<id>/public/* at /m/<id>/* (the app loads module pages from the module list)
    const mm = /^\/m\/([a-z][a-z0-9-]*)\/(.+)$/.exec(url.pathname);
    if (mm) {
      const base = path.join(ROOT, "modules", mm[1], "public"), f = path.join(base, path.normalize(mm[2]));
      if (!f.startsWith(base + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
      return fs.createReadStream(f).pipe(res);
    }
    // static dashboard
    let file = path.join(PUBLIC, url.pathname === "/" ? "index.html" : path.normalize(url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, "index.html");
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  }

  async function tick() {
    try { guardrails.tick(); } catch (e) { console.error("[tick] guardrails", e.message); }
    const t = Date.now();
    for (const j of jobs) if (t - j.last >= j.ms) { j.last = t; try { await j.fn(); } catch (e) { console.error("[job]", e.message); } }
  }

  return { route, every, handle, tick, routes };
}

export async function start({ port = PORT } = {}) {
  balance.migrateOld();       // F25: fold the old scattered balance settings into core/balance (once)
  getDb();
  ledger.wire();
  const app = createApp();
  await loadModules({ dir: path.join(ROOT, "modules"), route: app.route, every: app.every });
  const server = http.createServer((q, s) => app.handle(q, s).catch((e) => { console.error(e); s.writeHead(500); s.end(); }));
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  setInterval(() => app.tick(), 10_000).unref();
  // Pub/sub: core subscribers + Habits' auto-measured outcomes, then deliver anything waiting (also after a crash).
  // The clock announces every finished day/week/month (midnight, or on wake if the Mac slept through it); Backups → Ladder →
  // Scoring react to it. Logged by the subscribers: events.on("day.scored") below only prints.
  // Quests, items, XP, drops and the season pass (the game layer) run unless setting core/quests_on is false.
  wireCore(); habits.wireAuto();   // items / events plug into Habits from src/effects.js (direct calls)
  if (questsOn()) { rewards.wire(); economy.wire(); quests.wire(); proposer.wire(); }
  events.on("day.scored", (ev) => console.log(`[match] scored ${ev.payload.day} ${ev.payload.result} ${ev.payload.delta >= 0 ? "+" : ""}${ev.payload.delta}`));
  await events.start();
  ops.start();   // System dashboard: health checks every few minutes, history for the graphs
  const scoreDays = () => clock.catchUp().catch((e) => console.error("[clock]", e));
  reminders.seedOnce((await import("./habitDiscipline.js")).starterLadder().reminders);
  scoreDays(); setInterval(scoreDays, 60_000).unref();
  // Reminders + habit reminders (spec.remind): a Mac notification at their time, once a day.
  const pings = () => {
    try {
      const today = localDate();
      const due = habits.list().filter((h) => h.spec.remind && h.time && habits.isDue(h, today) && !habits.doneOn(h.id, today))
        .map((h) => ({ id: h.id, title: h.title, time: h.time, full: h.spec.full, min: h.spec.min?.[0] }));
      for (const n of reminders.dueNotifications(due)) notify(`Kaizen · ${n.title}`, n.message);
    } catch (e) { console.error("[reminders]", e.message); }
  };
  pings(); setInterval(pings, 60_000).unref();
  app.tick();
  console.log(`[kaizen] dashboard on http://127.0.0.1:${port}`);
  return { server, app };
}
