import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb } from "../src/db.js";
import { setClock, now, nextMidnight } from "../src/time.js";
import { setBackend } from "../src/ai.js";
import { makeContext, validateManifest } from "../src/modules.js";
import * as G from "../src/guardrails.js";
import manifest from "../modules/focus/manifest.js";
import { createEngine, MIGRATIONS } from "../modules/focus/engine.js";
import { normalize, registrable } from "../modules/focus/domain.js";

let T = new Date(2027, 0, 13, 10, 0, 0).getTime(); // Wed 13 Jan 2027, 10:00 local
const advance = (ms) => { T += ms; };
const MIN = 60_000, HOUR = 60 * MIN;

function fresh(aiAnswer = { category: "learning" }) {
  _resetDb();
  T = new Date(2027, 0, 13, 10, 0, 0).getTime();
  setClock(() => T);
  setBackend(async () => (typeof aiAnswer === "function" ? aiAnswer() : aiAnswer));
  const ctx = makeContext(manifest, { log: () => {} });
  ctx.migrate(MIGRATIONS);
  return createEngine(ctx);
}

test("manifest passes the game-first contract; weights in a manifest are refused", () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.ok(validateManifest({ id: "gym", name: "Gym", stat: "strength" }).some((e) => e.includes("progression section is required")));
  const bad = { ...manifest, progression: { ...manifest.progression, quests: [{ key: "x", title: "X", type: "core", gain: "big" }] } };
  assert.ok(validateManifest(bad).some((e) => e.includes("set by the player")));
});

test("domains normalise to the registrable domain", () => {
  assert.equal(normalize("https://www.YouTube.com/watch?v=1"), "youtube.com");
  assert.equal(registrable("kite.zerodha.com"), "zerodha.com");
  assert.equal(registrable("timesofindia.indiatimes.com"), "indiatimes.com");
  assert.equal(registrable("www.irctc.co.in"), "irctc.co.in");
});

test("defaults: entertainment blocked, needed sites allowed, adult locked", () => {
  const E = fresh();
  for (const s of ["netflix.com", "instagram.com", "x.com", "cricbuzz.com", "dream11.com", "tinder.com", "moneycontrol.com"]) assert.equal(E.decide(s).action, "block", s);
  for (const s of ["claude.ai", "github.com", "linkedin.com", "web.whatsapp.com", "discord.com", "zerodha.com", "tradingview.com", "amazon.in", "boards.greenhouse.io", "careers.acme.com", "mail.google.com"]) assert.equal(E.decide(s).action, "allow", s);
  const a = E.decide("pornhub.com");
  assert.equal(a.action, "block"); assert.equal(a.locked, true);
  assert.equal(E.decide("free-xxx-tube.biz").locked, true, "adult name rule catches unknown sites");
  assert.throws(() => E.setRule("pornhub.com", "allow", "test"), /can't be allowed/);
  assert.throws(() => E.setCategory("adult", { blocked: false }), /always blocked/);
});

// The extension reports foreground seconds every 5 s while a timed tab is in front (or playing).
function use(E, url, seconds) { for (let n = 0; n < seconds; n += 5) { advance(5000); E.report(url, 5); } }

test("YouTube (Focus v2): no free minutes → blocked; Pay & watch opens 30 min of FOREGROUND time, again and again", () => {
  const E = fresh();
  E.setMusic(false); // video servers are only blocked when the songs exception is off
  const d = E.decide("www.youtube.com");
  assert.equal(d.action, "block"); assert.equal(d.canPay, true, "no free minutes → Pay & watch straight away"); assert.equal(d.canAsk, false, "timed sites get no exceptions");
  assert.equal(E.decide("rr3---sn-abc.googlevideo.com").action, "block");
  assert.throws(() => E.startBudget("youtube"), /used up/, "nothing free to start");
  E.startPass("youtube.com");
  assert.equal(E.decide("youtube.com").action, "allow");
  use(E, "https://www.youtube.com/watch?v=x", 29 * 60);
  assert.equal(E.decide("youtube.com").action, "allow", "29 min watched: still open");
  use(E, "https://www.youtube.com/watch?v=x", 70);
  assert.equal(E.decide("youtube.com").action, "block", "30 min watched: closed");
  E.startPass("youtube.com");
  assert.equal(E.decide("youtube.com").action, "allow", "pay again: open again");
  assert.equal(E.overview().pass.paidToday, 2);
});

test("Reddit: only time in front counts; away 5 min → closes (time kept) and reopens by itself on return", () => {
  const E = fresh();
  E.startBudget("reddit");
  use(E, "https://www.reddit.com/r/x", 4 * 60);
  advance(20 * MIN); E.settleWindows();                      // tab in the background for 20 min
  const d = E.decide("reddit.com");
  assert.equal(d.action, "block", "closed at the system level while you're away");
  assert.equal(d.resumable, true);
  assert.ok(Math.abs(E.budgetStatus("reddit").remainingSeconds - 360) < 2, "background time didn't count: 6 min left");
  E.report("https://www.reddit.com/r/x", 5);                   // back on the tab
  assert.equal(E.decide("reddit.com").action, "allow", "reopened by itself, nothing to click");
  use(E, "https://www.reddit.com/r/x", 6 * 60);
  assert.equal(E.decide("old.reddit.com").action, "block");
  assert.throws(() => E.startBudget("reddit"), /used up/);
});

test("two Reddit tabs in front at once never count more than the clock", () => {
  const E = fresh();
  E.startBudget("reddit");
  for (let n = 0; n < 60; n += 5) { advance(5000); E.report("https://www.reddit.com/a", 5); E.report("https://www.reddit.com/b", 5); }
  const used = E.usage("reddit").seconds;
  assert.ok(used <= 61 && used >= 59, `60 s of clock = ~60 s used, got ${used}`);
});

test("Focus v2 removed switches: a category can't be switched off, protection can't be removed, no Everything off; blocking stays instant", () => {
  const E = fresh();
  assert.throws(() => E.setCategory("streaming", { blocked: false, reason: "one episode" }), /removed/);
  assert.throws(() => E.unprotect("news", "markets"), /removed/);
  assert.throws(() => E.requestEverythingOff("movie night"), /removed/);
  assert.equal(E.decide("netflix.com").action, "block");
  assert.equal(G.usedThisWeek(), 0, "nothing was requested");
  E.setCategory("trading", { blocked: true, protect: false });
  assert.equal(E.decide("zerodha.com").action, "block", "blocking a category is a tightening: instant");
  assert.throws(() => E.setCategory("trading", { blocked: false }), /removed/, "and it can't be switched back off");
});

test("allowing a BLOCKED site only through an exception; an unblocked one is instant; timed sites refuse", () => {
  const E = fresh();
  assert.throws(() => E.setRule("imdb.com", "allow", "movie research"), /ask for an exception/);
  assert.equal(E.decide("imdb.com").action, "block");
  assert.equal(E.setRule("example-blog.dev", "allow").done, true);
  assert.throws(() => E.setRule("youtube.com", "allow", "x"), /time budget/);
});

test("exceptions (Focus v2): the AI approves → open at once; refusals free; 2 approved a week; adult and timed sites never", async () => {
  let verdict = { approve: true, confidence: 0.95, why: "job tool" };
  const E = fresh(() => verdict);
  let r = await E.requestException("imdb.com", "I check film credits daily for my job as a casting assistant");
  assert.equal(r.approved, true); assert.equal(E.decide("imdb.com").action, "allow", "approved → open at once, no wait");
  assert.equal(r.usedThisWeek, 1);
  verdict = { approve: false, confidence: 0.95, why: "entertainment" };
  r = await E.requestException("netflix.com", "for learning English every day");
  assert.equal(r.approved, false); assert.equal(E.decide("netflix.com").action, "block");
  assert.equal(r.usedThisWeek, 1, "a refusal doesn't use a slot");
  verdict = { approve: true, confidence: 0.6, why: "maybe" };
  assert.equal((await E.requestException("9gag.com", "I need it for work daily, really")).approved, false, "low confidence = refused (fails closed)");
  verdict = { approve: true, confidence: 0.9, why: "ok" };
  assert.equal((await E.requestException("cricbuzz.com", "I write cricket reports daily for my employer")).approved, true);
  r = await E.requestException("espncricinfo.com", "I write cricket stats reports daily for work");
  assert.equal(r.approved, false); assert.match(r.why, /2 new exceptions this week/, "max 2 a week, checked before asking the AI");
  E.removeRule("cricbuzz.com");
  assert.equal(E.decide("cricbuzz.com").action, "block", "removing is instant");
  assert.equal((await E.requestException("espncricinfo.com", "I write cricket stats reports daily for work")).approved, false, "removing doesn't give the slot back");
  advance(7 * 24 * HOUR);
  assert.equal((await E.requestException("espncricinfo.com", "I write cricket stats reports daily for work")).approved, true, "next week: new slots");
  assert.equal((await E.requestException("pornhub.com", "research for my daily job")).approved, false, "adult never, whatever the AI says");
  assert.equal(E.decide("pornhub.com").action, "block");
  assert.match((await E.requestException("reddit.com", "career subreddits daily for interviews")).why, /free minutes/, "timed sites: no exception");
  assert.match((await E.requestException("github.com", "code every day")).why, /isn't blocked/);
  assert.deepEqual(E.exceptionsList().map((x) => x.domain).sort(), ["espncricinfo.com", "imdb.com"]);
  const errE = fresh(() => { throw new Error("ollama down"); });
  assert.equal((await errE.requestException("imdb.com", "I check film credits daily for my job")).approved, false, "AI down → refused");
  assert.equal(errE.decide("imdb.com").action, "block");
});

test("Block box (Focus v2): websites only, instant, for good unless a time is given; never removable by hand", async () => {
  const E = fresh(() => ({ sites: ["hotstar.com", "kaggle.com"], minutes: 120, until: null }));
  let r = await E.blockSites("kaggle.com");
  assert.deepEqual(r.results.map((x) => [x.domain, x.done, x.until]), [["kaggle.com", true, null]], "a plain domain needs no AI; for good");
  assert.equal(E.decide("kaggle.com").action, "block");
  assert.throws(() => E.removeRule("kaggle.com"), /blocked for good/);
  assert.deepEqual(E.overview().mine.map((x) => x.domain), ["kaggle.com"]);
  r = await E.blockSites("block hotstar and kaggle for 2 hours", { confirm: true });
  assert.equal(r.results.find((x) => x.domain === "hotstar.com").already, true, "already blocked by Streaming: no rule");
  assert.equal(r.results.find((x) => x.domain === "kaggle.com").until, null, "a for-good block never gets shorter");
  const E2 = fresh(() => ({ sites: ["stackoverflow.com"], minutes: 120, until: null }));
  assert.equal(E2.decide("stackoverflow.com").action, "allow");
  r = await E2.blockSites("stackoverflow for 2 hours", { confirm: true });
  assert.equal(E2.decide("stackoverflow.com").action, "block");
  assert.throws(() => E2.removeRule("stackoverflow.com"), /until its time is up/);
  advance(2 * HOUR + MIN);
  assert.equal(E2.decide("stackoverflow.com").action, "allow", "a timed block ends on its own");
  assert.deepEqual(E2.overview().mine, []);
  const E3 = fresh(() => ({ sites: ["github.com"], minutes: null, until: "day_end" }));
  r = await E3.blockSites("github for today", { confirm: true });
  assert.equal(r.until, nextMidnight(now()), "today = until the day end");
  advance(nextMidnight(now()) - now() + MIN);
  assert.equal(E3.decide("github.com").action, "allow");
  const E4 = fresh(() => ({ sites: [] }));
  await assert.rejects(E4.blockSites("something boring"), /which website/);
  await assert.rejects(E4.blockSites("   "), /Type a website/);
  assert.equal((await E4.blockSites("pornhub.com")).results[0].why, "always blocked");
  const E5 = fresh(() => ({ sites: ["reddit.com"] }));
  await E5.blockSites("block reddit", { confirm: true });
  assert.equal(E5.decide("reddit.com").action, "block"); assert.throws(() => E5.startBudget("reddit"), /./, "a blocked timed site can't start its free minutes");
});

test("exceptions and blocks are for the exact site: economictimes.indiatimes.com never opens all of indiatimes.com; blocking maps.google.com never blocks google.com", async () => {
  const E = fresh(() => ({ approve: true, confidence: 0.95, why: "finance news for interviews" }));
  assert.equal(E.decide("economictimes.indiatimes.com").action, "block");
  const r = await E.requestException("https://economictimes.indiatimes.com/markets", "I read company and market news daily for finance interviews");
  assert.equal(r.domain, "economictimes.indiatimes.com");
  assert.equal(E.decide("economictimes.indiatimes.com").action, "allow");
  assert.equal(E.decide("timesofindia.indiatimes.com").action, "block", "the parent's other sites stay blocked");
  E.removeRule("economictimes.indiatimes.com");
  assert.equal(E.decide("economictimes.indiatimes.com").action, "block");
  const E2 = fresh(() => ({ sites: ["maps.google.com"] }));
  await E2.blockSites("maps.google.com");
  assert.equal(E2.decide("maps.google.com").action, "block");
  assert.equal(E2.decide("mail.google.com").action, "allow", "the rest of google.com stays open");
});

test("Block box asks before an AI-read name; durations by rule; typed domains need no AI", async () => {
  let asked = 0;
  const E = fresh(() => { asked++; return { sites: ["google.com"] }; });
  let r = await E.blockSites("block google news");
  assert.equal(r.needsConfirm, true); assert.deepEqual(r.sites, ["google.com"]); assert.equal(r.until, null);
  assert.equal(E.decide("mail.google.com").action, "allow", "nothing blocked until confirmed");
  r = await E.blockSites("github.com for 2 hours");
  assert.equal(asked, 1, "a typed domain + a duration never asks the AI");
  assert.equal(r.results[0].until, now() + 120 * MIN, "for 2 hours read by rule");
  r = await E.blockSites("kaggle.com for 3 days");
  assert.equal(r.results[0].until, now() + 3 * 24 * HOUR);
});

test("re-blocking merges: 2 h then for good = for good; for good then 2 h stays for good", async () => {
  const E = fresh();
  await E.blockSites("github.com for 2 hours");
  const r = await E.blockSites("github.com");
  assert.equal(r.results[0].done, true); assert.equal(r.results[0].until, null);
  advance(3 * HOUR); assert.equal(E.decide("github.com").action, "block", "now for good");
  const r2 = await E.blockSites("github.com for 2 hours");
  assert.equal(E.myBlocks()[0].until, null, "a for-good block never gets shorter");
  assert.ok(r2.results[0].done || r2.results[0].already);
});

test("no exception for a site you blocked yourself (it used to wipe your block)", async () => {
  const E = fresh(() => ({ approve: true, confidence: 0.99, why: "ok" }));
  await E.blockSites("kaggle.com");
  const r = await E.requestException("kaggle.com", "I practise data science competitions daily for my job");
  assert.equal(r.approved, false); assert.match(r.why, /blocked kaggle.com yourself/);
  assert.equal(E.decide("kaggle.com").action, "block");
  assert.throws(() => E.removeRule("kaggle.com"), /for good/);
  await E.blockSites("reddit.com");
  assert.equal((await E.requestException("reddit.com", "career subreddits daily for interview prep")).approved, false);
});

test("paid time is per exact host: timesofindia never opens economictimes; maps.google.com never opens mail.google.com", async () => {
  const E = fresh();
  E.startPass("timesofindia.indiatimes.com");
  assert.equal(E.decide("timesofindia.indiatimes.com").action, "allow");
  assert.equal(E.decide("economictimes.indiatimes.com").action, "block", "a sibling stays blocked");
  await E.blockSites("maps.google.com mail.google.com");
  E.startPass("maps.google.com");
  assert.equal(E.decide("maps.google.com").action, "allow");
  assert.equal(E.decide("mail.google.com").action, "block");
  assert.ok(!E.computePolicy().allow.includes("google.com"), "never the parent on the DNS allow list");
});

test("paying on a timed site you blocked yourself counts as paid time (no stuck 60 RP)", async () => {
  const E = fresh();
  await E.blockSites("reddit.com");
  E.startPass("reddit.com");
  assert.equal(E.decide("reddit.com").action, "allow");
  use(E, "https://www.reddit.com/r/x", 5 * 60);
  assert.ok(Math.abs(E.decide("reddit.com").timer.remainingSeconds - 25 * 60) < 15, "the paid timer runs");
  advance(20 * MIN); E.settleWindows();
  assert.equal(E.decide("reddit.com").resumable, true);
  assert.equal(E.resume("https://www.reddit.com/").resumed, true, "and reopens on return");
  assert.equal(E.decide("reddit.com").action, "allow");
});

test("concurrent exception requests can't pass the weekly limit", async () => {
  const E = fresh(() => ({ approve: true, confidence: 0.95, why: "work tool" }));
  const rs = await Promise.all(["imdb.com", "cricbuzz.com", "espncricinfo.com"].map((d) => E.requestException(d, "I use it daily for my job, reporting on it every day")));
  assert.equal(rs.filter((r) => r.approved).length, 2);
});

test("adult-named sub-hosts on shared hosts are locked; paying for the parent never opens them", () => {
  const E = fresh();
  assert.equal(E.decide("porn-blog.tumblr.com").locked, true);
  assert.equal(E.decide("xxx.blogspot.com").locked, true);
  assert.throws(() => E.startPass("porn-blog.tumblr.com"), /can't be unlocked/);
  if (E.decide("tumblr.com").action === "block") E.startPass("tumblr.com");
  assert.equal(E.decide("porn-blog.tumblr.com").action, "block");
  assert.ok(!E.computePolicy().allow.includes("tumblr.com"));
});

test("the block page learns how long is left before the day end", () => {
  const E = fresh();
  T = nextMidnight(T) - 5 * MIN;
  assert.ok(Math.abs(E.check("netflix.com").dayEndInSeconds - 300) < 2);
});

test("paid time opens a site you blocked yourself (Pay & watch works on any blocked site but adult)", async () => {
  const E = fresh();
  await E.blockSites("kaggle.com");
  E.startPass("kaggle.com");
  assert.equal(E.decide("kaggle.com").action, "allow");
});

test("Pay & watch: as often as you like, 30 min of foreground time per payment, per site; not for adult; timed sites only after their free minutes", () => {
  const E = fresh();
  E.startPass("hotstar.com");
  assert.equal(E.decide("hotstar.com").action, "allow");
  assert.throws(() => E.startPass("hotstar.com"), /still have 30 paid min/, "no paying twice while time is left");
  E.startPass("netflix.com");
  assert.equal(E.decide("netflix.com").action, "allow", "a second site the same day: fine");
  use(E, "https://www.hotstar.com/", 30 * 60 + 10); E.settleWindows();
  assert.equal(E.decide("hotstar.com").action, "block", "30 min in front: used up");
  assert.equal(E.decide("netflix.com").action, "block", "netflix closed while you were away (time kept)");
  assert.ok(E.decide("netflix.com").resumable, "and reopens when you come back");
  E.startPass("hotstar.com");
  assert.equal(E.decide("hotstar.com").action, "allow");
  assert.equal(E.overview().pass.paidToday, 3);
  assert.throws(() => E.startPass("pornhub.com"), /can't be unlocked/);
  assert.throws(() => E.startPass("reddit.com"), /free min of Reddit first/);
  assert.throws(() => E.startPass("github.com"), /isn't blocked/);
  const t = E.overview().time;
  assert.deepEqual(t.filter((c) => c.kind === "pass").map((c) => c.host).sort(), ["hotstar.com", "netflix.com"], "Time today lists paid sites with time left");
  assert.ok(t.find((c) => c.id === "reddit" && !c.started), "and free-minute sites even before they start");
  assert.ok(!t.find((c) => c.id === "youtube"), "a site with no free minutes and nothing paid isn't shown");
});

test("AI classifies unknown sites once; an unsure guess of a blocked type is blocked AND flagged for review (harsh)", async () => {
  let calls = 0;
  const E = fresh(() => { calls++; return { category: "video_streaming" }; });
  let d = await E.classify("mystery-anime.example", { title: "Watch anime free HD", description: "stream episodes" });
  assert.equal(d.action, "block");
  await E.classify("mystery-anime.example", { title: "again" });
  assert.equal(calls, 1, "cached per domain");
  // search engines are never classified from a results-page title
  const Es = fresh(() => ({ category: "video_streaming" }));
  assert.equal((await Es.classify("search.brave.com", { title: "netflix - Brave Search" })).action, "allow");
  const E2 = fresh({ category: "social_media" });
  d = await E2.classify("insta-hire.invalid"); // fetch fails → no page info
  assert.equal(d.action, "block", "unsure, but its best guess is a blocked category → blocked until reviewed");
  assert.equal(d.needsReview, true);
  const E3 = fresh({ category: "transportation" }); // invented category
  d = await E3.classify("ridez.invalid", { title: "Book rides" });
  assert.equal(d.action, "allow"); assert.equal(d.needsReview, true);
});

test("DNS policy: blocked list honours allow rules and allowed subdomains of blocked parents", () => {
  const E = fresh();
  E.setMusic(false);
  E.setCategory("shopping", { blocked: true, protect: false });
  const p = E.computePolicy();
  assert.ok(p.blocked.includes("amazon.com"));
  assert.ok(p.allow.includes("aws.amazon.com"), "AWS console stays reachable when shopping is blocked");
  assert.ok(p.blocked.includes("youtube.com") && p.blocked.includes("googlevideo.com"));
  assert.ok(!p.blocked.includes("github.com"));
  E.startPass("youtube.com");
  assert.ok(!E.computePolicy().blocked.includes("youtube.com"));
});

// ---------- bypass costs, everything-off, uninstall, tamper ----------
import * as ledger from "../src/ledger.js";
import { createTamperWatch } from "../modules/focus/tamper.js";
import * as cfgmod from "../modules/focus/config.js";
const await_cfg = () => cfgmod;
ledger.wire();
const total = () => ledger.day().total;

test("costs (Focus v2): free minutes are free; every Pay & watch costs the pass cost; Clean day fails on the first", () => {
  const E = fresh();
  const C = ledger.costs();
  E.startBudget("reddit");
  use(E, "https://www.reddit.com/", 10 * 60);
  advance(30 * MIN); E.settleWindows();
  assert.equal(total(), 0, "Reddit's 10 daily minutes are free");
  assert.equal(E.overview().cleanToday, true);
  E.startPass("hotstar.com");
  assert.equal(total(), -C.pass); assert.equal(E.overview().cleanToday, false, "the first payment loses Clean day");
  E.startPass("reddit.com");
  assert.equal(total(), -2 * C.pass, "each payment costs again");
});

test("no night guard (Focus v2): free minutes and paid time work at 23:30 and 02:00 too", () => {
  const E = fresh();
  T = new Date(2027, 0, 13, 23, 30).getTime();
  E.startBudget("reddit");
  assert.equal(E.decide("reddit.com").action, "allow");
  T = new Date(2027, 0, 14, 2, 0).getTime();
  E.startPass("netflix.com");
  assert.equal(E.decide("netflix.com").action, "allow");
});

test("uninstall waits 7 days and doesn't use a weekly loosen slot", () => {
  fresh();
  const l = G.request({ module: "core", kind: "uninstall", target: "kaizen", reason: "moving to a new laptop" });
  advance(6 * 24 * HOUR); G.tick();
  assert.equal(G.get(l.id).status, "pending");
  advance(24 * HOUR + MIN); G.tick();
  assert.equal(G.get(l.id).status, "done");
  assert.equal(G.usedThisWeek(), 0);
});

test("tamper: charged once per incident, needs 2 failed checks, skipped after an approved uninstall", () => {
  const E = fresh();
  const ctx = makeContext(manifest, { log: () => {} });
  const T = createTamperWatch(ctx, E);
  ctx.setSetting("filter_installed", true);
  assert.equal(T.incident("filter_down", "stopped"), null, "first failed check only warns");
  assert.ok(T.incident("filter_down", "stopped").amount < 0);
  assert.equal(T.incident("filter_down", "stopped"), null, "same incident isn't charged twice");
  T.healthy("filter_down");
  assert.ok(T.incident("brave_dns", "custom DoH", { immediate: true }).amount < 0);
  assert.equal(total(), -2 * ledger.costs().tamper);
  const u = G.request({ module: "core", kind: "uninstall", target: "kaizen", reason: "approved route" });
  advance(8 * 24 * HOUR); G.tick();
  assert.equal(G.get(u.id).status, "done");
  assert.equal(T.incident("dns_changed", "x", { immediate: true }), null, "approved uninstall is not tamper");
});

test("blocking a site that's already blocked adds no rule (removing it later can't look like an unblock)", () => {
  const E = fresh();
  const r = E.setRule("netflix.com", "block");
  assert.equal(r.already, true);
  assert.equal(E.setRule("pornhub.com", "block").already, true);
  assert.deepEqual(E.overview().rules.block, []);
  assert.equal(E.setRule("kaggle.com", "block").already, undefined);
  assert.deepEqual(E.overview().rules.block, ["kaggle.com"]);
});

test("YouTube Music is allowed by default; youtube.com stays blocked", () => {
  const E = fresh();
  assert.equal(E.decide("music.youtube.com").action, "allow");
  assert.equal(E.decide("rr1---sn-x.googlevideo.com").action, "allow");
  assert.equal(E.decide("www.youtube.com").action, "block");
  E.setMusic(false);
  assert.equal(E.decide("music.youtube.com").action, "block");
});

test("timed site: free minutes first, then Pay & watch (−pass cost) for 30 more, again and again", () => {
  const E = fresh();
  const C = ledger.costs();
  assert.equal(E.decide("reddit.com").canPay, false, "free minutes left → no paying yet");
  assert.throws(() => E.extendBudget("reddit"), /free min of Reddit first/);
  E.startBudget("reddit");
  use(E, "https://www.reddit.com/", 10 * 60 + 5);
  assert.equal(E.decide("reddit.com").action, "block");
  assert.equal(E.decide("reddit.com").canPay, true);
  const before = ledger.day().total;
  E.extendBudget("reddit");
  assert.equal(ledger.day().total, before - C.pass);
  assert.equal(E.decide("reddit.com").action, "allow");
  assert.ok(Math.abs(E.budgetStatus("reddit").remainingSeconds - 1800) < 6, "30 more minutes");
  assert.throws(() => E.extendBudget("reddit"), /free min|first/, "no paying while paid time is left");
  use(E, "https://www.reddit.com/", 30 * 60 + 5);
  assert.equal(E.decide("reddit.com").action, "block");
  E.extendBudget("reddit");
  assert.equal(ledger.day().total, before - 2 * C.pass, "and again");
  assert.equal(E.decide("reddit.com").action, "allow");
});

test("timed sites are data: add / edit / remove, guarded when they open more; nothing site-specific in code", () => {
  const E = fresh();
  // a new timed site on a blocked domain (netflix is Streaming, blocked) → loosen
  assert.throws(() => E.addSite({ name: "Netflix", hosts: "netflix.com", minutes: 20, startCost: 40, breaksClean: true }), /needs a reason/);
  const r = E.addSite({ name: "Netflix", hosts: "netflix.com, nflxvideo.net", minutes: 20, startCost: 40, breaksClean: true }, "one episode on Sundays");
  assert.equal(r.pending, true);
  assert.equal(E.decide("netflix.com").action, "block", "not until the wait is over");
  advance(61 * MIN); G.tick();
  const n = E.siteById("netflix");
  assert.deepEqual([n.minutes, n.startCost, n.breaksClean, n.hosts], [20, 40, true, ["netflix.com", "nflxvideo.net"]]);
  const before = ledger.day().total;
  E.startBudget("netflix");
  assert.equal(ledger.day().total, before - 40, "its own start cost");
  assert.equal(E.decide("www.netflix.com").action, "allow");
  // stricter edits are instant; looser ones are loosens
  assert.equal(E.updateSite("reddit", { minutes: 5 }).done, true);
  assert.equal(E.siteById("reddit").minutes, 5);
  assert.throws(() => E.updateSite("reddit", { minutes: 15 }), /can only go down/, "raising a limit is refused, even with a reason");
  assert.throws(() => E.updateSite("reddit", { minutes: 15 }, "please"), /can only go down/);
  assert.throws(() => E.setBudget("reddit", 30, "research"), /can only go down/, "the old 'raise the daily limit' path too");
  assert.equal(E.updateSite("reddit", { oncePerDay: true }).done, true, "once a day is stricter: instant");
  const yt = E.updateSite("reddit", { oncePerDay: false }, "twice please");
  assert.equal(yt.pending, true);
  assert.equal(E.siteById("reddit").oncePerDay, true, "unchanged until the wait");
  G.cancel(yt.loosen.id);                                   // cancelling frees the weekly slot (2 per week)
  // adult domains can never be timed sites
  assert.throws(() => E.addSite({ name: "X", hosts: "pornhub.com", minutes: 5 }, "x"), /never unlockable/);
  assert.throws(() => E.addSite({ name: "Dup", hosts: "old.reddit.com", minutes: 5 }, "x"), /already belongs to Reddit/);
  // removing is always a loosen
  assert.throws(() => E.removeSite("reddit"), /needs a reason/);
  assert.equal(E.removeSite("reddit", "quitting reddit").pending, true);
});

test("config: defaults.json is copied into the database; rules edit with guardrails; no night guard left", () => {
  const E = fresh();
  const { config, DEFAULTS } = await_cfg();
  assert.equal(config().rules.passMinutes, DEFAULTS.rules.passMinutes, "first run copies defaults");
  assert.equal(config().rules.nightGuard, undefined, "night guard removed");
  assert.equal(config().rules.exceptionsPerWeek, 2);
  assert.ok(E.sites().length >= 2 && config().categories.length >= 9);
  assert.equal(E.setRules({ ...config().rules, passMinutes: 20 }).done, true, "stricter = instant");
  assert.equal(config().rules.passMinutes, 20);
  assert.throws(() => E.setRules({ ...config().rules, passMinutes: 60 }), /needs a reason/);
  assert.equal(E.setRules({ ...config().rules, passMinutes: 60 }, "long movie").pending, true);
  assert.equal(config().rules.passMinutes, 20, "unchanged until the wait");
  assert.throws(() => E.setRules({ ...config().rules, exceptionsPerWeek: 5 }), /exceptions 2 → 5/);
});

test("safety invariant: adult stays locked and checked even if config says otherwise", async () => {
  const { saveConfig, config } = await_cfg();
  const E = fresh();
  saveConfig(E._ctx, { categories: config().categories.map((c) => (c.id === "adult" ? { ...c, blocked: false, locked: false } : c)), adultPatterns: [] });
  const { categoryById } = await import("../modules/focus/categories.js");
  assert.equal(categoryById("adult").locked, true);
  assert.equal(E.decide("some-porn-site.example").action, "block", "built-in minimum adult check still applies");
});

test("tamper: a failed or timed-out DNS check is 'unknown', never tampering (1 Dec false −800)", async () => {
  const { dnsVerdict } = await import("../modules/focus/tamper.js");
  assert.equal(dnsVerdict(null), null, "command failed / timed out");
  assert.equal(dnsVerdict(""), null, "empty answer");
  assert.equal(dnsVerdict("127.0.0.1\n"), true);
  assert.equal(dnsVerdict("8.8.8.8\n1.1.1.1\n"), false, "a real change still counts");
});
