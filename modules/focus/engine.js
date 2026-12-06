import fs from "node:fs";
import { POLICY_FILE } from "../../src/config.js";
import * as ledger from "../../src/ledger.js";
import { now, nextMidnight, startOfDay, localDate, weekStart } from "../../src/time.js";
import { CATEGORIES, categoryById, categoryForAi } from "./categories.js";
import { config, rules, loadConfig, saveConfig } from "./config.js";
import { normalize, registrable, lineage, matchesSuffix, isInternal } from "./domain.js";
import { SEED, JOB_PATTERNS, ADULT_RE } from "./seed.js";
import { SITE_PROMPT, VIDEO_PROMPT, BLOCK_PROMPT, fetchMeta, fetchText, fetchIcon, validAiCategory } from "./classify.js";
import { judgeException } from "./exception-judge.js";

// Every number is a rule from config (defaults.json → your database); nothing is fixed in code.
const R = () => rules();
const PASS_SEC = () => R().passMinutes * 60;
export const MIGRATIONS = [
  `CREATE TABLE focus_domains (
     domain TEXT PRIMARY KEY, ai_category TEXT, source TEXT NOT NULL,   -- ai | user
     title TEXT, classified_at INTEGER NOT NULL, needs_review INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE focus_rules (domain TEXT PRIMARY KEY, action TEXT NOT NULL, created_at INTEGER NOT NULL);  -- allow | block
   CREATE TABLE focus_categories (id TEXT PRIMARY KEY, blocked INTEGER NOT NULL, protected INTEGER NOT NULL, paused_until INTEGER);
   CREATE TABLE focus_budgets (id TEXT PRIMARY KEY, minutes INTEGER NOT NULL);
   CREATE TABLE focus_windows (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,          -- budget | pass | learning
     ref TEXT NOT NULL, day TEXT NOT NULL, started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, ended_at INTEGER, meta TEXT NOT NULL DEFAULT '{}'
   );
   CREATE TABLE focus_blocks (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, domain TEXT NOT NULL, category TEXT, via TEXT NOT NULL);
   CREATE INDEX focus_blocks_ts ON focus_blocks(ts);`,
  `ALTER TABLE focus_windows ADD COLUMN charged INTEGER NOT NULL DEFAULT 0;`,
  // Foreground time (, StayFocusd-style): seconds the site was actually in front (or playing), per day.
  `CREATE TABLE focus_usage (day TEXT NOT NULL, key TEXT NOT NULL, seconds REAL NOT NULL DEFAULT 0, charged_min INTEGER NOT NULL DEFAULT 0, last_ping INTEGER, PRIMARY KEY (day, key));`,
  // Extra time bought for a timed site today (its 30-min pass, −60 RP).
  `ALTER TABLE focus_usage ADD COLUMN extra REAL NOT NULL DEFAULT 0;`,
  // Timed sites become data ("nothing Reddit-specific"): every rule lives in the row, editable on the Focus screen.
  `ALTER TABLE focus_budgets ADD COLUMN name TEXT;
   ALTER TABLE focus_budgets ADD COLUMN hosts TEXT;
   ALTER TABLE focus_budgets ADD COLUMN start_cost INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE focus_budgets ADD COLUMN once_per_day INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE focus_budgets ADD COLUMN breaks_clean INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE focus_budgets ADD COLUMN features TEXT NOT NULL DEFAULT '{}';
   ALTER TABLE focus_budgets ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE focus_budgets ADD COLUMN created_at INTEGER;`,
  // Focus v2: blocks you add can be for a while (until), AI-judged exceptions, real site icons.
  `ALTER TABLE focus_rules ADD COLUMN until INTEGER;
   CREATE TABLE focus_exceptions (id INTEGER PRIMARY KEY AUTOINCREMENT, domain TEXT NOT NULL, reason TEXT NOT NULL, approved INTEGER NOT NULL,
     why TEXT, confidence REAL, by TEXT, at INTEGER NOT NULL, removed_at INTEGER);
   CREATE TABLE focus_icons (domain TEXT PRIMARY KEY, mime TEXT, data BLOB, fetched_at INTEGER NOT NULL);`,
];
// Always blocked by the helper; Kaizen asks for it to prove the filter is alive.
export const CANARY = "kaizen-canary.invalid";

export class FocusError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

const REMOVED_KINDS = ["everything_off", "pause", "unprotect", "exception"];
const HOST_OK = (h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h);   // a real hostname, nothing else stored as a rule
const removed = (what) => new FocusError("removed", `${what} was removed in Focus v2. To open a blocked site: Pay & watch on its blocked page, or ask for an exception there.`);

export function createEngine(ctx) {
  loadConfig(ctx);                       // defaults.json → your database (first run), then always from the database
  const db = ctx.db;
  const emit = (t, p) => ctx.events.emit(t, p);

  // ---------- state ----------
  function seedState() {
    const ins = db.prepare("INSERT OR IGNORE INTO focus_categories (id, blocked, protected, paused_until) VALUES (?, ?, ?, NULL)");
    for (const c of CATEGORIES) ins.run(c.id, c.blocked ? 1 : 0, c.protected ? 1 : 0);
    // Starter timed sites, once. Existing rows keep their minutes; missing fields are filled from the starter data.
    for (const x of config().timedSites) {
      db.prepare("INSERT OR IGNORE INTO focus_budgets (id, minutes) VALUES (?, ?)").run(x.id, x.minutes);
      db.prepare(`UPDATE focus_budgets SET name = COALESCE(name, ?), hosts = COALESCE(hosts, ?), start_cost = CASE WHEN name IS NULL THEN ? ELSE start_cost END,
        once_per_day = CASE WHEN name IS NULL THEN ? ELSE once_per_day END, breaks_clean = CASE WHEN name IS NULL THEN ? ELSE breaks_clean END,
        features = CASE WHEN name IS NULL THEN ? ELSE features END, created_at = COALESCE(created_at, ?) WHERE id = ?`)
        .run(x.name, JSON.stringify(x.hosts), x.startCost, x.oncePerDay ? 1 : 0, x.breaksClean ? 1 : 0, JSON.stringify(x.features || {}), now(), x.id);
      // New abilities added to the defaults later are filled in; abilities you already have are never overwritten.
      const cur = JSON.parse(db.prepare("SELECT features FROM focus_budgets WHERE id = ?").get(x.id).features || "{}");
      const merged = { ...(x.features || {}), ...cur };
      if (JSON.stringify(merged) !== JSON.stringify(cur)) db.prepare("UPDATE focus_budgets SET features = ? WHERE id = ?").run(JSON.stringify(merged), x.id);
    }
    db.prepare("UPDATE focus_categories SET blocked = 1, protected = 1, paused_until = NULL WHERE id = 'adult'").run(); // never anything else
    // Focus v2 removed Everything off, Pause, Remove protection and the old exception wait: drop any still pending or running.
    for (const l of ctx.guardrails.list({ module: "focus" })) if (REMOVED_KINDS.includes(l.kind)) ctx.guardrails.cancel(l.id);
    db.prepare("UPDATE focus_categories SET paused_until = NULL, protected = 1 WHERE blocked = 1").run();
  }
  const catState = (id) => db.prepare("SELECT * FROM focus_categories WHERE id = ?").get(id);
  const isPaused = (st) => st.paused_until && st.paused_until > now();
  const ruleFor = (host) => { for (const h of lineage(host)) { const r = db.prepare("SELECT * FROM focus_rules WHERE domain = ? AND (until IS NULL OR until > ?)").get(h, now()); if (r) return r; } return null; };
  /** Timed sites (data): { id, name, minutes, hosts[], startCost, oncePerDay, breaksClean, features{} }. */
  const sites = () => db.prepare("SELECT * FROM focus_budgets WHERE active = 1 ORDER BY created_at, id").all().map((r) => ({
    id: r.id, name: r.name || r.id, minutes: r.minutes, hosts: JSON.parse(r.hosts || "[]"), startCost: r.start_cost, oncePerDay: !!r.once_per_day,
    breaksClean: !!r.breaks_clean, features: JSON.parse(r.features || "{}") }));
  const siteById = (id) => sites().find((x) => x.id === id);
  const budgetFor = (host) => sites().find((b) => b.hosts.some((d) => matchesSuffix(host, d)));

  /** Category of a host: { ai, category, source } or null when unknown. */
  function lookup(host) {
    const h = normalize(host);
    // Adult first, on the full host (porn-blog.tumblr.com used to come out as Social, so paying for tumblr opened it).
    // …but a known entry for this exact host wins (nflxvideo.net is Netflix's video server, not "xvideo").
    const own = db.prepare("SELECT ai_category FROM focus_domains WHERE domain = ? AND source = 'user'").get(h)?.ai_category ?? SEED.get(h);
    if (!own && ADULT_RE.test(h)) return { ai: "adult", category: "adult", source: "rule", needsReview: false };
    for (const d of lineage(h)) {
      const row = db.prepare("SELECT * FROM focus_domains WHERE domain = ?").get(d);
      if (row?.source === "user") return { ai: row.ai_category, category: categoryForAi(row.ai_category), source: "user", needsReview: false };
      if (SEED.has(d)) { const ai = SEED.get(d); return { ai, category: categoryForAi(ai), source: "seed", needsReview: false }; }
      // Unsure verdicts still follow the AI's best guess: harsh by default, so a likely game/stream/social site is blocked
      // until the player reviews it ("Wrong? Allow" in AI sorted recently).
      if (row) return { ai: row.ai_category, category: categoryForAi(row.ai_category), source: "ai", needsReview: !!row.needs_review, title: row.title };
    }
    if (ADULT_RE.test(registrable(h))) return { ai: "adult", category: "adult", source: "rule", needsReview: false };
    if (JOB_PATTERNS.some((re) => re.test(h))) return { ai: "jobs", category: "essentials", source: "rule", needsReview: false };
    return null;
  }

  const everythingOff = () => false;
  function requestEverythingOff() { throw removed("Everything off"); }

  // ---------- YouTube Music (songs) exception ----------
  // the player's call (2026-11-29): songs are not a bypass. Allowed by default, switch is instant both ways, no RP.
  const musicOn = () => !!ctx.setting("yt_music", true);
  function setMusic(on) {
    ctx.setSetting("yt_music", !!on);
    emit("focus.music", { on: !!on });
    writePolicy();
    return { done: true };
  }

  // ---------- windows (budgets, passes, learning) ----------
  const activeWindow = (kind, ref) => db.prepare(`SELECT * FROM focus_windows WHERE kind = ? AND ref = ? AND ended_at IS NULL AND ends_at > ? ORDER BY id DESC LIMIT 1`).get(kind, ref, now());
  function usedSeconds(kind, ref, day = localDate()) {
    const t = now();
    return db.prepare("SELECT * FROM focus_windows WHERE kind = ? AND ref = ? AND day = ?").all(kind, ref, day)
      .reduce((s, w) => s + Math.max(0, Math.min(w.ended_at ?? t, w.ends_at, t) - w.started_at) / 1000, 0);
  }
  function budgetStatus(b) {
    const minutes = b.minutes;
    const win = activeWindow("budget", b.id);
    const used = usage(b.id).seconds;
    const usedToday = db.prepare("SELECT COUNT(*) AS n FROM focus_windows WHERE kind = 'budget' AND ref = ? AND day = ?").get(b.id, localDate()).n > 0;
    // Time counts only while the site is in front (or playing): remaining = today's allowance − foreground seconds used.
    const allowance = minutes * 60 + (usage(b.id).extra || 0);   // daily minutes + extra bought today
    const remaining = Math.max(0, allowance - used);
    const learning = b.features.videoLearning ? db.prepare("SELECT * FROM focus_windows WHERE kind = 'learning' AND ended_at IS NULL AND ends_at > ? ORDER BY id DESC LIMIT 1").get(now()) : null;
    // Paused = started today, still has time, but the site is closed because you left it for 5+ min. It reopens by itself.
    const resumable = !win && usedToday && remaining > 0;
    return { id: b.id, name: b.name, minutes, allowance, active: !!win, windowId: win?.id ?? null, endsAt: win?.ends_at ?? null, resumable,
      canExtend: remaining <= 0, paid: (usage(b.id).extra || 0) > 0,
      remainingSeconds: Math.round(remaining), usedSeconds: Math.round(used), usedToday,
      canStart: !win && remaining > 0 && (!b.oncePerDay || !usedToday),
      startCost: b.startCost, oncePerDay: b.oncePerDay, breaksClean: b.breaksClean, hosts: b.hosts, features: b.features,
      learning: learning ? { id: learning.id, videoId: learning.ref, endsAt: learning.ends_at, ...JSON.parse(learning.meta) } : null };
  }

  // ---------- the decision ----------
  function decide(input) {
    const host = normalize(input);
    if (!host || isInternal(host)) return { action: "allow", host, reason: "internal" };
    const domain = registrable(host);
    const cat = lookup(host);
    const base = { host, domain, category: cat?.category ?? null, aiCategory: cat?.ai ?? null, source: cat?.source ?? null };
    if (cat?.category === "adult") return { ...base, action: "block", locked: true, reason: "Adult sites are always blocked." };
    // Pay & watch time on this exact site (or a parent you paid for) opens it, whatever blocks it (except adult, above).
    // Per host, never the whole registrable domain (paying for timesofindia.indiatimes.com opened economictimes too).
    const ph = passHostFor(host);
    if (ph?.active) return { ...base, action: "allow", pass: true, passHost: ph.host, timer: { label: "Pay & watch", remainingSeconds: Math.round(passLeft(ph.host)) } };
    if (ph?.left) return { ...base, action: "block", pass: true, passHost: ph.host, resumable: true, remainingSeconds: ph.left, reason: `Your paid time on ${ph.host} is paused. ${Math.ceil(ph.left / 60)} min left: it reopens when you come back.` };
    const rule = ruleFor(host);
    if (rule?.action === "block") return { ...base, action: "block", reason: rule.until ? `You blocked this site until ${new Date(rule.until).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}.` : "You blocked this site.", ruleBlock: true, until: rule.until || null, canPay: true, canAsk: true };
    // Music exception: hosts come from the timed sites' musicHosts ability (data), e.g. YouTube's songs app.
    const music = musicOn() && sites().find((x) => (x.features.musicHosts || []).some((m) => matchesSuffix(host, m)));
    if (music) return { ...base, action: "allow", music: true, reason: `${music.name}'s music app is always allowed (songs).` };
    const budget = budgetFor(host);
    if (budget) {
      const st = budgetStatus(budget);
      if (st.active) return { ...base, action: "allow", budget: budget.id, remainingSeconds: st.remainingSeconds, timer: { label: budget.name, remainingSeconds: st.remainingSeconds } };
      if (st.resumable) return { ...base, action: "block", budget: budget.id, resumable: true, remainingSeconds: st.remainingSeconds, reason: `${budget.name} is paused (you left it). ${Math.ceil(st.remainingSeconds / 60)} min left: it reopens when you come back.` };
      if (st.learning) return { ...base, action: "allow", budget: budget.id, restrictVideo: st.learning.videoId, reason: "Learning video only", timer: { label: "Learning video", endsAt: st.learning.endsAt } };
      // What this blocked timed site can still do (abilities come from its data, not from its name).
      const can = { videoLearning: !!budget.features.videoLearning, musicApp: musicOn() ? budget.features.musicApp || null : null };
      // Free minutes first; Pay & watch only once they're used (or the site has none).
      return { ...base, action: "block", budget: budget.id, ...can, freeMinutes: budget.minutes, remainingSeconds: st.remainingSeconds, canStart: st.canStart, canPay: st.canExtend, canAsk: false,
        reason: st.remainingSeconds > 0 ? `${budget.name}: ${Math.ceil(st.remainingSeconds / 60)} free min left today.` : budget.minutes > 0 ? `${budget.name}'s free minutes are used up for today.` : `${budget.name} is blocked.` };
    }
    if (rule?.action === "allow") return { ...base, action: "allow", reason: "On your allow list." };
    if (cat?.category) {
      const st = catState(cat.category);
      if (st?.blocked && !isPaused(st)) return { ...base, action: "block", protected: !!st.protected, needsReview: !!cat.needsReview, canPay: true, canAsk: true, reason: `${categoryById(cat.category).name} is blocked.` };
      return { ...base, action: "allow", needsReview: !!cat.needsReview };
    }
    return { ...base, action: "allow", unknown: !cat, needsReview: !!cat?.needsReview };
  }

  // ---------- classification ----------
  const inflight = new Map();
  async function classify(input, { title = "", description = "", force = false } = {}) {
    const host = normalize(input);
    const domain = registrable(host);
    if (!domain || isInternal(domain)) return decide(host);
    if (budgetFor(host)) return decide(host);
    if (!force && lookup(host)) return decide(host);
    if (inflight.has(domain)) { await inflight.get(domain); return decide(host); }
    const job = (async () => {
      // Judge the SITE by its own homepage. The current tab's title describes the page (a search
      // query, one article), not the site, so it's only a fallback when the homepage can't be read.
      const junk = (t) => !t || /attention required|just a moment|cloudflare|access denied|^error$|not secure|403|404/i.test(t);
      let meta = await fetchMeta(domain);
      if (junk(meta.title) && !meta.description) meta = { title: junk(title) ? "" : title, description };
      let ai = null;
      try { ai = validAiCategory((await ctx.ai.json("site-category", SITE_PROMPT(domain, meta.title, meta.description)))?.category); }
      catch (e) { ctx.log("classify failed", domain, e.message); }
      const noInfo = !meta.title && !meta.description;
      const blockedType = ai && catState(categoryForAi(ai))?.blocked;
      // Don't block a site on a guess made without seeing its page; adult is the exception.
      const needsReview = !ai || (noInfo && blockedType && ai !== "adult") ? 1 : 0;
      db.prepare(`INSERT INTO focus_domains (domain, ai_category, source, title, classified_at, needs_review) VALUES (?, ?, 'ai', ?, ?, ?)
                  ON CONFLICT(domain) DO UPDATE SET ai_category = excluded.ai_category, title = excluded.title, classified_at = excluded.classified_at, needs_review = excluded.needs_review
                  WHERE focus_domains.source != 'user'`).run(domain, ai, meta.title || null, now(), needsReview);
      emit("focus.classified", { domain, ai, needsReview: !!needsReview });
    })();
    inflight.set(domain, job);
    try { await job; } finally { inflight.delete(domain); }
    writePolicy();
    return decide(host);
  }

  // ---------- rules (allow / block a site) ----------
  /** Block (instant; for good, or until a time) or allow. Allowing a BLOCKED site happens only through an exception (requestException). */
  function setRule(input, action, reason = "", { until = null } = {}) {
    const domain = normalize(input);   // the exact site (www. dropped); rules match it and its subdomains
    if (!domain || !HOST_OK(domain) || !registrable(domain) || isInternal(domain)) throw new FocusError("invalid", "Type a website like example.com");
    if (action === "block") {
      const now_ = decide(domain);
      if (now_.action === "block" && !now_.budget && !now_.ruleBlock) {
        // Already blocked by a category or as adult: an extra rule would only confuse (removing it wouldn't unblock).
        db.prepare("DELETE FROM focus_rules WHERE domain = ? AND action = 'allow'").run(domain);
        return { done: true, domain, action, already: true, reason: now_.locked ? "Already always blocked." : `Already blocked by ${categoryById(now_.category)?.name || "a category"}.` };
      }
      const cur = db.prepare("SELECT * FROM focus_rules WHERE domain = ? AND action = 'block'").get(domain);
      // A block never gets shorter: for good stays for good; a later end wins.
      const end = cur && (cur.until == null || cur.until > now()) ? (cur.until == null || until == null ? null : Math.max(cur.until, until)) : until;
      db.prepare("INSERT INTO focus_rules (domain, action, created_at, until) VALUES (?, 'block', ?, ?) ON CONFLICT(domain) DO UPDATE SET action = 'block', created_at = excluded.created_at, until = excluded.until").run(domain, now(), end);
      emit("focus.rule", { domain, action });
      writePolicy();
      return { done: true, domain, action, until: end };
    }
    if (action !== "allow") throw new FocusError("invalid", "action must be allow or block");
    const cat = lookup(domain);
    if (cat?.category === "adult") throw new FocusError("locked", "Adult sites can't be allowed.");
    if (budgetFor(domain)) throw new FocusError("budget", "This site has a daily time budget. Use its Start button instead.");
    if (decide(domain).action === "block") throw new FocusError("ask_exception", `${domain} is blocked. Open it and ask for an exception on its blocked page (the AI decides, ${R().exceptionsPerWeek} new a week).`);
    db.prepare("INSERT INTO focus_rules (domain, action, created_at) VALUES (?, 'allow', ?) ON CONFLICT(domain) DO UPDATE SET action = 'allow', created_at = excluded.created_at").run(domain, now());
    emit("focus.rule", { domain, action });
    writePolicy();
    return { done: true, domain, action };
  }
  /** Removing an allow (an exception) tightens: instant. A block you added never comes off by hand: it ends on its own if it had an end. */
  function removeRule(input) {
    const domain = normalize(input);
    const r = db.prepare("SELECT * FROM focus_rules WHERE domain = ?").get(domain);
    if (r?.action === "block" && (r.until == null || r.until > now())) throw new FocusError("refused", r.until ? `${domain} stays blocked until its time is up.` : `${domain} is blocked for good. To open it: Pay & watch on its blocked page.`);
    db.prepare("DELETE FROM focus_rules WHERE domain = ?").run(domain);
    if (r?.action === "allow") db.prepare("UPDATE focus_exceptions SET removed_at = ? WHERE domain = ? AND approved = 1 AND removed_at IS NULL").run(now(), domain);
    emit("focus.rule.removed", { domain });
    writePolicy();
    return { done: true, domain };
  }

  // ---------- categories ----------
  function setCategory(id, { blocked, protect, reason = "" }) {
    const c = categoryById(id);
    if (!c) throw new FocusError("missing", "No such category.");
    if (c.locked) throw new FocusError("locked", "Adult is always blocked.");
    if (c.fixed) throw new FocusError("locked", "Essentials can't be blocked as a whole. Block single sites instead.");
    const st = catState(id);
    if (blocked) {
      db.prepare("UPDATE focus_categories SET blocked = 1, protected = ?, paused_until = NULL WHERE id = ?").run(protect ? 1 : (st.blocked ? st.protected : 0), id);
      for (const l of ctx.guardrails.list({ module: "focus" })) if (l.kind === "pause" && l.target === id) ctx.guardrails.cancel(l.id);
      emit("focus.category", { id, blocked: true });
      writePolicy();
      return { done: true };
    }
    if (!st.blocked) return { done: true };
    throw removed("Switching a category off");
  }
  function unprotect(id, reason) {
    const c = categoryById(id);
    if (!c || c.locked || c.fixed) throw new FocusError("locked", "This category can't change protection.");
    if (!catState(id).protected) return { done: true };
    throw removed("Remove protection");
  }
  function protect(id) {
    db.prepare("UPDATE focus_categories SET protected = 1 WHERE id = ? AND id NOT IN ('essentials')").run(id);
    writePolicy();
    return { done: true };
  }

  // ---------- budgets ----------
  function startBudget(id) {
    const b = siteById(id);
    if (!b) throw new FocusError("missing", "No such timed site.");
    const st = budgetStatus(b);
    if (decide(b.hosts[0]).ruleBlock) throw new FocusError("blocked", `You blocked ${b.name} yourself: its free minutes are off. Pay & watch on its blocked page.`);
    if (st.active) return st;
    if (!st.canStart) throw new FocusError("used", `${b.name} time is used up for today.`);
    const t = now();
    // The window only keeps the site reachable; the time itself is counted from foreground seconds (usage()).
    const ends = nextMidnight(t);
    const w = db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, charged) VALUES ('budget', ?, ?, ?, ?, 1)").run(id, localDate(t), t, ends);
    if (b.startCost > 0) ledger.chargeAmount("focus", `timed:${id}`, b.startCost, { reason: `${b.name}: started (${b.minutes} min)`, ref: `window:${w.lastInsertRowid}` });
    touch(id, t);
    emit("focus.window.started", { kind: "budget", ref: id, minutes: Math.round(st.remainingSeconds / 60) });
    writePolicy();
    return budgetStatus(b);
  }
  function stopWindow(windowId) {
    const w = db.prepare("SELECT * FROM focus_windows WHERE id = ?").get(windowId);
    if (!w) throw new FocusError("missing", "No such window.");
    if (!w.ended_at) db.prepare("UPDATE focus_windows SET ended_at = ? WHERE id = ?").run(Math.min(now(), w.ends_at), windowId);
    settleWindows();
    emit("focus.window.stopped", { kind: w.kind, ref: w.ref });
    writePolicy();
    return { done: true };
  }
  // ---------- Focus rules (numbers in config): stricter = instant, looser = a loosen ----------
  function rulesEasier(cur, n) {
    const why = [];
    if (n.passMinutes > cur.passMinutes) why.push(`pass ${cur.passMinutes} → ${n.passMinutes} min`);
    if (n.learningVideosPerDay > cur.learningVideosPerDay) why.push(`learning videos ${cur.learningVideosPerDay} → ${n.learningVideosPerDay}/day`);
    if (n.learningVideoMinutes > cur.learningVideoMinutes) why.push(`learning video ${cur.learningVideoMinutes} → ${n.learningVideoMinutes} min`);
    if (n.exceptionsPerWeek > cur.exceptionsPerWeek) why.push(`exceptions ${cur.exceptionsPerWeek} → ${n.exceptionsPerWeek} a week`);
    if (n.awayMinutes > cur.awayMinutes) why.push(`away ${cur.awayMinutes} → ${n.awayMinutes} min before closing`);
    if (n.blockPageWaitSeconds < cur.blockPageWaitSeconds) why.push(`block page wait ${cur.blockPageWaitSeconds} → ${n.blockPageWaitSeconds} s`);
    return why;
  }
  function cleanRules(p) {
    const cur = R(), int = (v, lo, hi, d) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
    return { passMinutes: int(p.passMinutes, 5, 240, cur.passMinutes), learningVideosPerDay: int(p.learningVideosPerDay, 0, 20, cur.learningVideosPerDay),
      learningVideoMinutes: int(p.learningVideoMinutes, 5, 240, cur.learningVideoMinutes), awayMinutes: int(p.awayMinutes, 1, 60, cur.awayMinutes),
      blockPageWaitSeconds: int(p.blockPageWaitSeconds, 0, 120, cur.blockPageWaitSeconds), exceptionsPerWeek: int(p.exceptionsPerWeek, 0, 7, cur.exceptionsPerWeek) };
  }
  function setRules(p, reason = "") {
    const n = cleanRules(p), why = rulesEasier(R(), n);
    if (!why.length) { saveConfig(ctx, { rules: n }); writePolicy(); return { done: true, rules: R() }; }
    if (!String(reason).trim()) throw new FocusError("reason", `This loosens Focus (${why.join(", ")}): it needs a reason.`);
    return { pending: true, why, loosen: ctx.guardrails.request({ module: "focus", kind: "focus_rules", target: "rules", reason, meta: n }) };
  }

  // ---------- timed sites: add / edit / remove (guarded: anything that opens more is a loosen) ----------
  function cleanSite(p, cur = {}) {
    const out = {};
    if (p.name != null && String(p.name).trim()) out.name = String(p.name).trim().slice(0, 40);
    if (p.hosts != null) {
      const hosts = [...new Set((Array.isArray(p.hosts) ? p.hosts : String(p.hosts).split(/[\s,]+/)).map((h) => registrable(normalize(h)) && normalize(h)).filter(Boolean))];
      for (const h of hosts) {
        if (lookup(h)?.category === "adult") throw new FocusError("locked", `${h} is an adult site: never unlockable.`);
        const other = sites().find((x) => x.id !== cur.id && x.hosts.some((d) => matchesSuffix(h, d) || matchesSuffix(d, h)));
        if (other) throw new FocusError("invalid", `${h} already belongs to ${other.name}.`);
      }
      if (!hosts.length) throw new FocusError("invalid", "Give at least one domain, e.g. reddit.com.");
      out.hosts = hosts;
    }
    if (p.minutes != null) out.minutes = Math.max(0, Math.min(600, Math.round(Number(p.minutes) || 0)));
    if (p.startCost != null) out.startCost = Math.max(0, Math.min(1000, Math.round(Number(p.startCost) || 0)));
    if (p.oncePerDay != null) out.oncePerDay = !!p.oncePerDay;
    if (p.breaksClean != null) out.breaksClean = !!p.breaksClean;
    return out;
  }
  /** What in a change opens MORE (→ loosen). Empty = neutral or stricter (instant). */
  function siteEasier(cur, c) {
    const why = [];
    if (c.minutes != null && c.minutes > cur.minutes) throw new FocusError("refused", `Daily limits can only go down (${cur.name}: ${cur.minutes} min). Over the limit: Pay & watch.`);
    if (c.startCost != null && c.startCost < cur.startCost) why.push(`start cost ${cur.startCost} → ${c.startCost}`);
    if (c.oncePerDay === false && cur.oncePerDay) why.push("no longer once a day");
    if (c.breaksClean === false && cur.breaksClean) why.push("no longer breaks Clean day");
    if (c.hosts) { const added = c.hosts.filter((h) => !cur.hosts.includes(h) && decide(h).action === "block"); if (added.length) why.push(`opens ${added.join(", ")}`); }
    return why;
  }
  function writeSite(id, c) {
    const map = { name: "name", minutes: "minutes", startCost: "start_cost", oncePerDay: "once_per_day", breaksClean: "breaks_clean", hosts: "hosts" };
    const cols = Object.keys(c).filter((k) => map[k]);
    if (!cols.length) return;
    db.prepare(`UPDATE focus_budgets SET ${cols.map((k) => `${map[k]} = ?`).join(", ")} WHERE id = ?`)
      .run(...cols.map((k) => k === "hosts" ? JSON.stringify(c[k]) : typeof c[k] === "boolean" ? (c[k] ? 1 : 0) : c[k]), id);
    writePolicy();
  }
  function addSite(p, reason = "") {
    const c = cleanSite(p);
    if (!c.name || !c.hosts || c.minutes == null) throw new FocusError("invalid", "A timed site needs a name, its domains and free minutes a day (0 is fine).");
    const id = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "site";
    if (db.prepare("SELECT 1 FROM focus_budgets WHERE id = ?").get(id)) throw new FocusError("invalid", `“${c.name}” already exists.`);
    const site = { id, startCost: 0, oncePerDay: false, breaksClean: false, ...c };
    const opens = c.hosts.filter((h) => decide(h).action === "block");
    if (opens.length && !String(reason).trim()) throw new FocusError("reason", `Adding ${c.name} opens ${opens.join(", ")} for ${c.minutes} min a day: that needs a reason.`);
    if (opens.length) return { pending: true, loosen: ctx.guardrails.request({ module: "focus", kind: "timed_add", target: id, reason, meta: site }) };
    insertSite(site); return { done: true, site: siteById(id) };
  }
  function insertSite(x) {
    db.prepare("INSERT INTO focus_budgets (id, minutes, name, hosts, start_cost, once_per_day, breaks_clean, features, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', 1, ?)")
      .run(x.id, x.minutes, x.name, JSON.stringify(x.hosts), x.startCost || 0, x.oncePerDay ? 1 : 0, x.breaksClean ? 1 : 0, now());
    writePolicy();
  }
  function updateSite(id, p, reason = "") {
    const cur = siteById(id); if (!cur) throw new FocusError("missing", "No such timed site.");
    const c = cleanSite(p, cur), why = siteEasier(cur, c);
    if (!why.length) { writeSite(id, c); return { done: true, site: siteById(id) }; }
    if (!String(reason).trim()) throw new FocusError("reason", `This opens more (${why.join(", ")}): it needs a reason.`);
    return { pending: true, why, loosen: ctx.guardrails.request({ module: "focus", kind: "timed_edit", target: id, reason, meta: c }) };
  }
  function removeSite(id, reason = "") {
    const cur = siteById(id); if (!cur) throw new FocusError("missing", "No such timed site.");
    if (!String(reason).trim()) throw new FocusError("reason", `Removing ${cur.name} sends its domains back to normal rules (they may open fully): it needs a reason.`);
    return { pending: true, loosen: ctx.guardrails.request({ module: "focus", kind: "timed_remove", target: id, reason, meta: {} }) };
  }
  function setBudget(id, minutes, reason = "") {
    const cur = db.prepare("SELECT minutes FROM focus_budgets WHERE id = ?").get(id);
    if (!cur) throw new FocusError("missing", "No such budget.");
    minutes = Math.max(0, Math.round(Number(minutes)));
    if (minutes <= cur.minutes) { db.prepare("UPDATE focus_budgets SET minutes = ? WHERE id = ?").run(minutes, id); writePolicy(); return { done: true }; }
    // "if anyone can raise the limit, I can just keep it 24 hours". A daily limit can only go down.
    throw new FocusError("refused", `Daily limits can only go down (now ${cur.minutes} min). Over the limit: Pay & watch on its blocked page.`);
  }

  // ---------- Pay & watch: −cost RP for passMinutes of foreground time, as often as you like ----------
  // Paid time is per site: usage key "pass:<domain>", extra = seconds bought today, seconds = used. The first payment of a day
  // fails Clean day (any Focus charge does), so that day can't be won.
  const passKey = (domain) => `pass:${domain}`;
  const passLeft = (domain) => { const u = usage(passKey(domain)); return Math.max(0, (u.extra || 0) - (u.seconds || 0)); };
  /** The paid host covering this host (itself or a parent), with whether its window is open now or it has paused time left. */
  function passHostFor(host) {
    for (const h of lineage(host)) {
      if (activeWindow("pass", h)) return { host: h, active: true, left: Math.round(passLeft(h)) };
      const left = passLeft(h); if (left > 0) return { host: h, active: false, left: Math.round(left) };
    }
    return null;
  }
  function passStatus() {
    const paid = db.prepare("SELECT COUNT(*) AS n FROM rp_ledger WHERE module = 'focus' AND kind = 'pass' AND day = ?").get(localDate()).n;
    return { paidToday: paid, usedToday: paid > 0, minutes: R().passMinutes, cost: ledger.costs().pass };
  }
  /** Free minutes of a timed site used up (or it has none)? Pay & watch: + passMinutes of its time today. */
  function extendBudget(id) {
    const b = siteById(id);
    if (!b) throw new FocusError("missing", "No such timed site.");
    const st = budgetStatus(b);
    if (st.remainingSeconds > 0) throw new FocusError("free_left", `Use your ${Math.ceil(st.remainingSeconds / 60)} free min of ${b.name} first.`);
    const t = now();
    db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, ended_at, charged) VALUES ('pass', ?, ?, ?, ?, ?, 1)").run(`budget:${id}`, localDate(t), t, t, t);
    db.prepare(`INSERT INTO focus_usage (day, key, extra) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET extra = extra + excluded.extra`).run(localDate(t), id, PASS_SEC());
    ledger.charge("focus", "pass", { reason: `Pay & watch: ${R().passMinutes} min of ${b.name}` });
    if (!activeWindow("budget", id)) db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, charged) VALUES ('budget', ?, ?, ?, ?, 1)").run(id, localDate(t), t, nextMidnight(t));
    touch(id, t);
    emit("focus.pass.used", { domain: `budget:${id}` });
    writePolicy();
    return budgetStatus(b);
  }
  function startPass(input) {
    const d = decide(input);
    if (d.locked) throw new FocusError("locked", "Adult sites can't be unlocked.");
    if (d.budget) return extendBudget(d.budget);
    if (d.pass) throw new FocusError("paid_left", `You still have ${Math.ceil(passLeft(d.passHost) / 60)} paid min on ${d.passHost}: just open it.`);
    if (d.action !== "block") throw new FocusError("invalid", "That site isn't blocked.");
    const host = d.host, t = now();   // the exact site (www. dropped), never its parent
    const w = db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, charged) VALUES ('pass', ?, ?, ?, ?, 1)").run(host, localDate(t), t, nextMidnight(t));
    db.prepare(`INSERT INTO focus_usage (day, key, extra) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET extra = extra + excluded.extra`).run(localDate(t), passKey(host), PASS_SEC());
    touch(passKey(host), t);
    ledger.charge("focus", "pass", { reason: `Pay & watch: ${R().passMinutes} min of ${host}`, ref: `window:${w.lastInsertRowid}` });
    emit("focus.pass.used", { domain: host });
    writePolicy();
    return { ...passStatus(), domain: host, remainingSeconds: Math.round(passLeft(host)) };
  }

  // ---------- learning video ----------
  const videoId = (url) => { try { const u = new URL(url); if (u.hostname.endsWith("youtu.be")) return u.pathname.slice(1, 12); return u.searchParams.get("v") || (u.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/) || [])[2] || null; } catch { return null; } };
  async function startLearning(url) {
    const id = videoId(url);
    if (!id) throw new FocusError("invalid", "Paste a YouTube video link.");
    const today = db.prepare("SELECT COUNT(*) AS n FROM focus_windows WHERE kind = 'learning' AND day = ?").get(localDate()).n;
    if (today >= R().learningVideosPerDay) throw new FocusError("cap", `That's ${R().learningVideosPerDay} learning videos today, the daily maximum.`);
    let info = { title: "", author_name: "" };
    try { info = JSON.parse(await fetchText(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent("https://www.youtube.com/watch?v=" + id)}`)); }
    catch { throw new FocusError("invalid", "Couldn't read that video's title."); }
    const verdict = await ctx.ai.json("learning-video", VIDEO_PROMPT(info.title, info.author_name));
    emit("focus.learning.checked", { videoId: id, title: info.title, learning: !!verdict?.learning });
    if (!verdict?.learning) throw new FocusError("not_learning", `“${info.title}” doesn't look like learning, so it stays blocked.`);
    const t = now();
    db.prepare("UPDATE focus_windows SET ended_at = ? WHERE kind = 'learning' AND ended_at IS NULL").run(t);
    db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, meta) VALUES ('learning', ?, ?, ?, ?, ?)")
      .run(id, localDate(t), t, t + R().learningVideoMinutes * 60000, JSON.stringify({ title: info.title, channel: info.author_name, topic: verdict.topic || "" }));
    emit("focus.learning.started", { videoId: id, title: info.title });
    writePolicy();
    return { videoId: id, title: info.title, channel: info.author_name, url: `https://www.youtube.com/watch?v=${id}` };
  }

  // Old wall-clock windows are only marked settled now (no per-minute charges: a timed site's minutes are free; it costs only to start, if set).
  function settleWindows() {
    db.prepare("UPDATE focus_windows SET charged = 1 WHERE kind = 'budget' AND charged = 0 AND (ended_at IS NOT NULL OR ends_at <= ?)").run(now());
    autoPause();
  }

  // ---------- foreground time (StayFocusd-style) ----------
  const AWAY_MS = () => R().awayMinutes * 60_000;   // leave a timed site this long → it closes at system level (time kept); reopens on return
  function usage(key, day = localDate()) {
    return db.prepare("SELECT * FROM focus_usage WHERE day = ? AND key = ?").get(day, key) || { seconds: 0, charged_min: 0, last_ping: null };
  }
  function touch(key, t = now()) {
    db.prepare("INSERT INTO focus_usage (day, key, last_ping) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET last_ping = excluded.last_ping").run(localDate(t), key, t);
  }
  function passResumable(domain) { const p = passHostFor(domain); return p && !p.active ? p.left : 0; }
  /** Which timed thing a URL belongs to: { key, budget? , domain? } or null. */
  function timedFor(url) {
    const host = normalize(url); if (!host) return null;
    const p = passHostFor(host); if (p) return { key: passKey(p.host), domain: p.host };   // before the timed site
    const b = budgetFor(host); if (b) return { key: b.id, budget: b };
    return null;
  }
  /** Reopen a paused session (no charge): the window just makes the site reachable again. */
  function resume(url) {
    const x = timedFor(url); if (!x) return { resumed: false };
    const t = now();
    if (x.budget) {
      const st = budgetStatus(x.budget);
      if (!st.resumable) return { resumed: false };
      db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, charged) VALUES ('budget', ?, ?, ?, ?, 1)").run(x.budget.id, localDate(t), t, nextMidnight(t));
    } else {
      if (!passResumable(x.domain)) return { resumed: false };
      db.prepare("INSERT INTO focus_windows (kind, ref, day, started_at, ends_at, charged) VALUES ('pass', ?, ?, ?, ?, 1)").run(x.domain, localDate(t), t, nextMidnight(t));
    }
    touch(x.key, t);
    emit("focus.window.resumed", { key: x.key });
    writePolicy();
    return { resumed: true };
  }
  /** The extension reports foreground seconds for a tab. Several tabs can never count more than the clock. */
  function report(url, seconds) {
    const x = timedFor(url); if (!x) return { timer: null };
    const t = now();
    let win = x.budget ? activeWindow("budget", x.budget.id) : activeWindow("pass", x.domain);
    if (!win) { if (!resume(url).resumed) return { timer: null }; win = x.budget ? activeWindow("budget", x.budget.id) : activeWindow("pass", x.domain); }
    const u = usage(x.key), allow = x.budget ? budgetStatus(x.budget).allowance : (u.extra || 0);
    const since = u.last_ping ? (t - u.last_ping) / 1000 : seconds;
    const add = Math.max(0, Math.min(Number(seconds) || 0, 10, since));
    const used = Math.min(allow, u.seconds + add);
    db.prepare(`INSERT INTO focus_usage (day, key, seconds, last_ping) VALUES (?, ?, ?, ?)
      ON CONFLICT(day, key) DO UPDATE SET seconds = excluded.seconds, last_ping = excluded.last_ping`).run(localDate(t), x.key, used, t);
    // A timed site's daily minutes are free once started. Going beyond costs only through the extras: the 30-min pass or raising the limit.
    const remaining = Math.round(allow - used);
    if (remaining <= 0) { db.prepare("UPDATE focus_windows SET ended_at = ? WHERE id = ?").run(t, win.id); writePolicy(); }
    return { timer: { label: x.budget ? x.budget.name : "Pay & watch", remainingSeconds: Math.max(0, remaining) } };
  }
  /** Close sessions you've walked away from (no foreground for 5 min): the site is blocked again, time is kept. */
  function autoPause() {
    const t = now(); let changed = false;
    for (const w of db.prepare("SELECT * FROM focus_windows WHERE kind IN ('budget','pass') AND ended_at IS NULL AND ends_at > ?").all(t)) {
      const u = usage(w.kind === "pass" ? passKey(w.ref) : w.ref, w.day);
      if (t - (u.last_ping || w.started_at) > AWAY_MS()) { db.prepare("UPDATE focus_windows SET ended_at = ? WHERE id = ?").run(t, w.id); changed = true; }
    }
    if (changed) writePolicy();
  }

  // ---------- exceptions: the local AI decides, approved opens at once, max N new a week ----------
  const exceptionsThisWeek = () => db.prepare("SELECT COUNT(*) AS n FROM focus_exceptions WHERE approved = 1 AND at >= ?").get(weekStart()).n;
  /** Ask to always allow one blocked site. Refusals don't use a slot; removing one doesn't give it back. Never throws for a refusal. */
  let excQueue = Promise.resolve();
  /** One request at a time (three at once were all approved past the weekly limit). */
  function requestException(input, reason) { const run = excQueue.then(() => judgeOne(input, reason)); excQueue = run.catch(() => {}); return run; }
  async function judgeOne(input, reason) {
    // The exact site asked for (www. dropped), never its parent: economictimes.indiatimes.com must not open all of indiatimes.com.
    const domain = normalize(resolveInput(input));
    if (!domain || !HOST_OK(domain) || isInternal(domain)) throw new FocusError("invalid", "Type a website like example.com");
    const d = decide(domain);
    const say = (approved, why, extra = {}) => ({ approved, domain, why, usedThisWeek: exceptionsThisWeek(), perWeek: R().exceptionsPerWeek, ...extra });
    if (d.locked) return say(false, "Adult sites can never be unblocked.");
    if (d.ruleBlock) return say(false, `You blocked ${domain} yourself, so no exception: Pay & watch to open it.`);   // an exception used to wipe your own block
    if (d.budget || budgetFor(domain)) return say(false, `${(siteById(d.budget) || budgetFor(domain))?.name || domain} has free minutes a day instead: use them, then Pay & watch.`);
    if (d.action !== "block") return say(false, `${domain} isn't blocked.`);
    if (exceptionsThisWeek() >= R().exceptionsPerWeek) return say(false, `That's ${R().exceptionsPerWeek} new exceptions this week already. Next week, or Pay & watch.`);
    const meta = await fetchMeta(domain);
    const v = await judgeException({ domain, category: d.category, title: meta.title, description: meta.description, reason, locked: d.locked },
      (prompt) => ctx.ai.json("focus-exception", prompt, { noCache: true }));
    if (v.approved && exceptionsThisWeek() >= R().exceptionsPerWeek) { v.approved = false; v.why = `That's ${R().exceptionsPerWeek} new exceptions this week already.`; }
    const t = now(), why = v.why;
    db.prepare("INSERT INTO focus_exceptions (domain, reason, approved, why, confidence, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(domain, String(reason || "").slice(0, 300), v.approved ? 1 : 0, why, v.confidence, v.by, t);
    if (v.approved) {
      db.prepare("INSERT INTO focus_rules (domain, action, created_at, until) VALUES (?, 'allow', ?, NULL) ON CONFLICT(domain) DO UPDATE SET action = 'allow', created_at = excluded.created_at, until = NULL").run(domain, t);
      writePolicy();
    }
    emit("focus.exception", { domain, approved: v.approved, by: v.by });
    return say(v.approved, why);
  }
  /** Active exceptions (allow rules), newest first, with the reason they were approved for. */
  function exceptionsList() {
    return db.prepare("SELECT domain, created_at FROM focus_rules WHERE action = 'allow' ORDER BY created_at DESC").all().map((r) => {
      const e = db.prepare("SELECT reason, at FROM focus_exceptions WHERE domain = ? AND approved = 1 ORDER BY id DESC LIMIT 1").get(r.domain);
      return { domain: r.domain, since: e?.at ?? r.created_at, reason: e?.reason ?? null };
    });
  }

  // ---------- blocking more websites (websites only, for good by default, "for 2 hours" = a while) ----------
  const looksLikeSite = (w) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(w);
  const FILLER = new Set(["block", "please", "and", "the", "also", "sites", "site", "website", "websites", "&", "+"]);
  /** Free text → websites + how long. Durations are read by fixed rules (never the AI: a misread "for 2 hours" must not
   * become for good). Typed domains are taken as they are; only plain names ("amazon") go to the local AI, and those
   * come back as `fromAI` so the page asks before blocking (an AI misread can't make a permanent block). */
  async function parseBlock(text) {
    let raw = String(text || "").trim();
    if (!raw) throw new FocusError("invalid", "Type a website, e.g. amazon.in");
    let minutes = null, dayEnd = false;
    const dur = raw.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?)\b/i);
    if (dur) { const n = Number(dur[1]), u = dur[2][0].toLowerCase(); minutes = Math.round(n * (u === "m" ? 1 : u === "h" ? 60 : 1440)); raw = raw.replace(dur[0], " "); }
    else if (/\b(for\s+)?today\b|\b(till|until)\s+tonight\b/i.test(raw)) { dayEnd = true; raw = raw.replace(/\b(for\s+)?today\b|\b(till|until)\s+tonight\b/gi, " "); }
    const words = raw.split(/[\s,;]+/).map((w) => w.trim()).filter((w) => w && !FILLER.has(w.toLowerCase()));
    const typed = words.filter((w) => looksLikeSite(w.replace(/^https?:\/\//i, "").split("/")[0])).map((w) => normalize(w));
    const names = words.filter((w) => !looksLikeSite(w.replace(/^https?:\/\//i, "").split("/")[0]));
    if (!names.length) { if (!typed.length) throw new FocusError("invalid", "Couldn't tell which website. Type it like amazon.in"); return { sites: typed, minutes, dayEnd, fromAI: [] }; }
    let r = null;
    try { r = await ctx.ai.json("focus-block", BLOCK_PROMPT(names.join(" "))); } catch { throw new FocusError("ai", "The local AI isn't answering. Type the website itself, e.g. amazon.in"); }
    const ai = (Array.isArray(r?.sites) ? r.sites : []).map((x) => normalize(String(x || ""))).filter((x) => x && looksLikeSite(x));
    if (!ai.length && !typed.length) throw new FocusError("invalid", "Couldn't tell which website. Type it like amazon.in");
    return { sites: [...typed, ...ai], minutes, dayEnd, fromAI: ai };
  }
  /** Block websites. When the local AI read a name, nothing is blocked until you confirm what it understood ({ confirm: true }). */
  async function blockSites(text, { confirm = false } = {}) {
    const p = await parseBlock(text);
    const until = p.minutes ? now() + p.minutes * 60000 : p.dayEnd ? nextMidnight(now()) : null;
    if (p.fromAI.length && !confirm) return { needsConfirm: true, sites: p.sites, until, minutes: p.minutes, dayEnd: p.dayEnd };
    const out = [];
    for (const name of p.sites) {
      // The exact site typed (www. dropped): blocking maps.google.com must not block all of google.com.
      const domain = normalize(resolveInput(name));
      if (!domain || !HOST_OK(domain) || isInternal(domain) || !registrable(domain)) { out.push({ site: name, done: false, why: "not a website" }); continue; }
      const d = decide(domain);
      if (d.locked) { out.push({ domain, done: false, already: true, why: "always blocked" }); continue; }
      if (d.action === "block" && !d.ruleBlock && !d.budget && !d.pass) { out.push({ domain, done: false, already: true, why: `already blocked (${categoryById(d.category)?.name || "blocked"})` }); continue; }
      const r = setRule(domain, "block", "", { until });
      out.push(r.already ? { domain, done: false, already: true, why: r.reason } : { domain, done: true, until: r.until ?? null });
      if (!db.prepare("SELECT 1 FROM focus_icons WHERE domain = ?").get(domain)) icon(domain).catch(() => {});
    }
    return { results: out, until };
  }
  /** Websites you blocked yourself (still in force), for the Blocked chips. */
  function myBlocks() {
    return db.prepare("SELECT domain, until, created_at FROM focus_rules WHERE action = 'block' AND (until IS NULL OR until > ?) ORDER BY created_at").all(now())
      .map((r) => ({ domain: r.domain, until: r.until, leftSeconds: r.until ? Math.round((r.until - now()) / 1000) : null }));   // left by the app's clock
  }

  // ---------- site icons (real favicons, fetched once from the site itself and kept locally) ----------
  const iconInflight = new Map();
  async function icon(input) {
    const domain = registrable(normalize(input));
    if (!domain) return null;
    const row = db.prepare("SELECT mime, data, fetched_at FROM focus_icons WHERE domain = ?").get(domain);
    if (row && (row.data || now() - row.fetched_at < 86400000)) return row.data ? { mime: row.mime, data: row.data } : null;   // a miss is retried after a day
    if (lookup(domain)?.category === "adult") return null;   // never fetch anything from adult sites
    if (!iconInflight.has(domain)) iconInflight.set(domain, (async () => {
      const got = await fetchIcon(domain, { fallback: R().iconFallback || null }).catch(() => null);
      db.prepare("INSERT INTO focus_icons (domain, mime, data, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(domain) DO UPDATE SET mime = excluded.mime, data = excluded.data, fetched_at = excluded.fetched_at")
        .run(domain, got?.mime || null, got?.data || null, now());
      return got;
    })().finally(() => iconInflight.delete(domain)));
    return iconInflight.get(domain);
  }

  // ---------- loosen handlers ----------
  ctx.guardrails.register("focus", {
    apply(l) {
      // (Focus v2: pause / unprotect / everything_off / the old waited exception no longer exist; seedState cancels leftovers)
      if (REMOVED_KINDS.includes(l.kind)) return;
      if (l.kind === "timed_add") insertSite(l.meta);
      if (l.kind === "focus_rules") saveConfig(ctx, { rules: l.meta });
      if (l.kind === "timed_edit") writeSite(l.target, l.meta);
      if (l.kind === "timed_remove") db.prepare("UPDATE focus_budgets SET active = 0 WHERE id = ?").run(l.target);
      if (l.kind === "yt_music") { ctx.setSetting("yt_music", true); ctx.notify("Kaizen · Focus", "YouTube Music is allowed again (songs only)."); }
      ctx.notify("Kaizen · Focus", "Loosen applied.");
      writePolicy();
    },
    revert() { writePolicy(); },
  });

  // ---------- blocks log ----------
  function recordBlock(input, via) {
    const d = decide(input);
    if (d.action !== "block") return;
    const last = db.prepare("SELECT ts FROM focus_blocks WHERE domain = ? AND via = ? ORDER BY id DESC LIMIT 1").get(d.domain, via);
    if (last && now() - last.ts < 15000) return; // one page load makes many lookups
    db.prepare("INSERT INTO focus_blocks (ts, domain, category, via) VALUES (?, ?, ?, ?)").run(now(), d.domain, d.locked ? "adult" : d.category || d.budget || null, via);
    emit("focus.blocked", { domain: d.locked ? "(adult)" : d.domain, category: d.locked ? "adult" : d.category, budget: d.budget || null, via });
  }
  const attemptsToday = (domain) => db.prepare("SELECT COUNT(*) AS n FROM focus_blocks WHERE domain = ? AND ts >= ?").get(registrable(domain), startOfDay()).n;

  // ---------- DNS policy ----------
  function computePolicy() {
    const candidates = new Set([...SEED.keys(), ...sites().flatMap((b) => b.hosts)]);
    for (const r of db.prepare("SELECT domain FROM focus_domains").all()) candidates.add(r.domain);
    for (const r of db.prepare("SELECT domain FROM focus_rules").all()) candidates.add(r.domain);
    const blocked = [];
    for (const d of candidates) if (decide(d).action === "block") blocked.push(d);
    // Subdomains of an allowed or windowed domain that sit under a blocked parent must stay reachable.
    const allow = [];
    // Allow entries beat blocks in the DNS filter for the whole subtree, so add them ONLY under a blocked parent (
    // paying for tumblr.com put tumblr.com on the allow list, which also opened known adult sub-hosts like porn-blog.tumblr.com).
    const underBlocked = (d) => blocked.some((b) => b !== d && matchesSuffix(d, b));
    const lockedBelow = (d) => blocked.some((b) => b !== d && matchesSuffix(b, d) && decide(b).locked);
    const okAllow = (d) => underBlocked(d) && !lockedBelow(d);
    for (const r of db.prepare("SELECT domain FROM focus_rules WHERE action = 'allow'").all()) if (okAllow(r.domain)) allow.push(r.domain);
    for (const w of db.prepare("SELECT ref FROM focus_windows WHERE kind = 'pass' AND ended_at IS NULL AND ends_at > ?").all(now())) if (okAllow(w.ref)) allow.push(w.ref);
    for (const d of candidates) if (SEED.has(d) && decide(d).action === "allow" && blocked.some((b) => matchesSuffix(d, b))) allow.push(d);
    blocked.push(CANARY);
    // answer = how the DNS filter answers blocked names (Focus rule dnsBlockAnswer): "nxdomain" = browsers keep no cached copy
    // of the block, so an unlock opens at once (54.8 s → 2 s); "zero" = 0.0.0.0 (the old answer).
    return { v: 1, generatedAt: now(), answer: config().rules?.dnsBlockAnswer === "zero" ? "zero" : "nxdomain", blocked: blocked.sort(), allow: [...new Set(allow)].sort() };
  }
  let lastPolicy = "";
  /** Writes the policy if it changed. Returns { policy, edited } — edited = someone changed the file by hand. */
  function writePolicy() {
    const p = computePolicy();
    const body = JSON.stringify({ ...p, generatedAt: 0 });
    let edited = false;
    if (process.env.KAIZEN_DB !== ":memory:" && lastPolicy) {
      try { const onDisk = JSON.parse(fs.readFileSync(POLICY_FILE, "utf8")); edited = JSON.stringify({ ...onDisk, generatedAt: 0 }) !== lastPolicy; }
      catch { edited = true; }
    }
    if (body === lastPolicy && !edited) return p;
    if (edited) onPolicyEdited?.();
    lastPolicy = body;
    if (process.env.KAIZEN_DB !== ":memory:") {
      const tmp = POLICY_FILE + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(p));
      fs.renameSync(tmp, POLICY_FILE);
    }
    return p;
  }

  let onPolicyEdited = null;
  const setPolicyEditedHandler = (fn) => { onPolicyEdited = fn; };

  // ---------- views ----------
  function overview() {
    ctx.guardrails.tick();
    const loosens = ctx.guardrails.list({ module: "focus" });
    const rules = db.prepare("SELECT * FROM focus_rules ORDER BY created_at DESC").all();
    const categories = CATEGORIES.map((c) => {
      const st = catState(c.id);
      const exceptions = rules.filter((r) => r.action === "allow" && lookup(r.domain)?.category === c.id).map((r) => r.domain);
      // Built-in list: subdomains allowed even though their main site is in this category (e.g. store.supercell.com under Games).
      const builtIn = !st.blocked ? [] : [...SEED.keys()].filter((d) => d !== registrable(d) && lookup(registrable(d))?.category === c.id && categoryForAi(SEED.get(d)) !== c.id && decide(d).action === "allow");
      const pending = loosens.find((l) => (l.kind === "pause" || l.kind === "unprotect") && l.target === c.id) || null;
      return { id: c.id, name: c.name, desc: c.desc, locked: !!c.locked, fixed: !!c.fixed, blocked: !!st.blocked, protected: !!st.protected,
        pausedUntil: isPaused(st) ? st.paused_until : null, exceptions, builtIn, pending };
    });
    const since = startOfDay();
    const review = db.prepare(`SELECT d.domain, d.ai_category, d.title, d.needs_review, d.classified_at FROM focus_domains d
                               WHERE d.source = 'ai' AND (d.needs_review = 1 OR d.classified_at >= ?) ORDER BY d.classified_at DESC LIMIT 30`).all(since - 6 * 86400000)
      .map((r) => { const decision = decide(r.domain); return { ...r, decision, categoryName: categoryById(decision.category)?.name || null,
        title: r.title && !/attention required|just a moment|cloudflare|access denied|^error$|not secure|403|404/i.test(r.title) ? r.title : null }; })
      .filter((r) => !r.decision.locked && r.ai_category !== "adult") // never list adult sites; nothing to decide there
      .filter((r) => r.needs_review || r.decision.action === "block").slice(0, 12);
    return {
      categories, loosens, rules: { allow: rules.filter((r) => r.action === "allow").map((r) => r.domain), block: rules.filter((r) => r.action === "block").map((r) => r.domain) },
      budgets: sites().map(budgetStatus), pass: passStatus(), settings: R(), review,
      stats: { blocksToday: db.prepare("SELECT COUNT(*) AS n FROM focus_blocks WHERE ts >= ?").get(since).n, policyBlocked: computePolicy().blocked.length },
      week: { loosensUsed: ctx.guardrails.usedThisWeek(), loosensLimit: ctx.guardrails.WEEKLY_LIMIT },
      // Focus v2 page: Time today cards, blocked categories, websites you blocked, exceptions, Clean day.
      time: timeToday(),
      blocked: categories.filter((c) => c.blocked).map((c) => ({ id: c.id, name: c.name, locked: c.locked, ui: categoryById(c.id)?.ui || null })),
      mine: myBlocks(),
      exceptions: { list: exceptionsList(), usedThisWeek: exceptionsThisWeek(), perWeek: R().exceptionsPerWeek },
      cleanToday: cleanToday(),
      music: { on: musicOn(), pending: loosens.find((l) => l.kind === "yt_music") || null },
      rp: { today: ledger.day(), costs: ledger.costs(), confirmed: ledger.costsConfirmed(), labels: ledger.COST_LABELS },
    };
  }
  /** Time today: timed sites with free minutes (or paid time), and paid time on any other site that still has minutes left. */
  function timeToday() {
    const cards = [];
    for (const b of sites()) {
      const st = budgetStatus(b);
      if (b.minutes <= 0 && !st.paid) continue;
      cards.push({ kind: "site", id: b.id, name: b.name, host: b.hosts[0], freeSeconds: b.minutes * 60, totalSeconds: st.allowance, leftSeconds: st.remainingSeconds, running: st.active, paid: st.paid, started: st.usedToday });
    }
    for (const u of db.prepare("SELECT key, seconds, extra FROM focus_usage WHERE day = ? AND key LIKE 'pass:%' AND extra > 0").all(localDate())) {
      const domain = u.key.slice(5), left = Math.max(0, u.extra - u.seconds);
      if (left <= 0) continue;
      cards.push({ kind: "pass", id: domain, name: domain, host: domain, freeSeconds: 0, totalSeconds: u.extra, leftSeconds: Math.round(left), running: !!activeWindow("pass", domain), paid: true, started: true });
    }
    return cards;
  }
  /** Clean day so far today (same rule as scoring in index.js: any Focus charge fails it, except starting a timed site that doesn't break it). */
  function cleanToday() {
    const allowed = sites().filter((x) => !x.breaksClean).map((x) => `timed:${x.id}`);
    return !db.prepare(`SELECT 1 FROM rp_ledger WHERE module = 'focus' AND day = ? AND kind NOT IN (${allowed.map(() => "?").join(",") || "''"}) LIMIT 1`).get(localDate(), ...allowed);
  }
  /** "netflix" → netflix.com (built-in list first), "example" → example.com. URLs and full names pass through. */
  function resolveInput(input) {
    const h = normalize(input);
    if (!h || h.includes(".") || h === "localhost") return h;
    const hit = [...SEED.keys()].find((d) => d.split(".")[0] === h && d.split(".").length === 2)
      || sites().flatMap((b) => b.hosts).find((d) => d.split(".")[0] === h);
    return hit || `${h}.com`;
  }
  function check(raw) {
    const input = resolveInput(raw);
    const d = decide(input);
    const cat = lookup(input);
    return { ...d, dayEndInSeconds: Math.round((nextMidnight(now()) - now()) / 1000), title: cat?.title || null, known: !!cat, categoryName: d.category ? categoryById(d.category)?.name : null, attemptsToday: d.domain ? attemptsToday(d.domain) : 0, passToday: passStatus() };
  }

  seedState();
  return { _ctx: ctx, requestException, exceptionsList, blockSites, parseBlock, myBlocks, icon, timeToday, setRules, addSite, updateSite, removeSite, extendBudget, report, resume, autoPause, usage, setMusic, musicOn, resolveInput, settleWindows, requestEverythingOff, everythingOff, setPolicyEditedHandler, decide, lookup, classify, check, setRule, removeRule, setCategory, unprotect, protect, startBudget, stopWindow, setBudget, startPass, passStatus, startLearning, recordBlock, attemptsToday, computePolicy, writePolicy, overview, budgetStatus: (id) => budgetStatus(siteById(id)), sites, siteById };
}
