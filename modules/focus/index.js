import { dayStart } from "../../src/time.js";
import { createEngine, MIGRATIONS } from "./engine.js";
import { Resolver } from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import { POLICY_FILE } from "../../src/config.js";
import { createTamperWatch } from "./tamper.js";

export let engine;

export async function init(ctx) {
  ctx.migrate(MIGRATIONS);
  engine = createEngine(ctx);
  const E = engine;
  const r = ctx.route;
  // Achievement counts (since the epoch): loosens cancelled, learning videos, days without a YouTube session, shortcut-free seasons…
  ctx.metrics(({ from, today }) => {
    const db = ctx.db, fromMs = dayStart(from);
    const ledger = db.prepare("SELECT day, kind, amount FROM rp_ledger WHERE module = 'focus' AND day >= ?").all(from);
    const paidClean = new Set(E.sites().filter((x) => x.breaksClean).map((x) => `timed:${x.id}`));
    let best = 0, run = 0;
    for (let d = new Date(from + "T12:00:00"); ; d.setDate(d.getDate() + 1)) {
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (day >= today) break;
      // days in a row without starting a timed site that breaks the Clean day (e.g. YouTube); free ones don't count
      run = ledger.some((l) => l.day === day && paidClean.has(l.kind)) ? 0 : run + 1; best = Math.max(best, run);
    }
    const seasons = db.prepare("SELECT start, end FROM rank_seasons WHERE closed_at IS NOT NULL AND n >= 1 AND start >= ?").all(from);
    const shortcutFree = seasons.filter((x) => !db.prepare("SELECT 1 FROM rp_ledger WHERE module = 'focus' AND kind IN ('everything_off','pass','tamper') AND day BETWEEN ? AND ?").get(x.start, x.end)).length;
    const y = db.prepare("SELECT (SELECT COUNT(*) FROM rp_ledger WHERE kind = 'tamper' AND day BETWEEN '2027-01-01' AND '2027-12-31') AS t, (SELECT COUNT(*) FROM loosens WHERE module = 'focus' AND requested_at >= ? AND requested_at < ?) AS l")
      .get(dayStart("2027-01-01"), dayStart("2028-01-01"));
    return {
      loosens_cancelled: db.prepare("SELECT COUNT(*) AS n FROM loosens WHERE module = 'focus' AND status = 'cancelled' AND requested_at >= ?").get(fromMs).n,
      learning_videos: db.prepare("SELECT COUNT(*) AS n FROM focus_windows WHERE kind = 'learning' AND day >= ?").get(from).n,
      no_youtube_streak: best, seasons_without_shortcut: shortcutFree,
      year_2027_clean: today > "2027-12-31" && y.t === 0 && y.l < 10 ? 1 : 0,
      bypass_rp: ledger.reduce((a, l) => a + l.amount, 0),
    };
  });
  // Daily match, per SPEC: the "Clean day" QUEST fails on any Focus charge (Pay & watch, a tamper…),
  // except starting a timed site whose "breaks Clean day" is off. An offline day is a good day.
  ctx.scoring((day) => {
    const allowed = E.sites().filter((x) => !x.breaksClean).map((x) => `timed:${x.id}`);
    const n = ctx.db.prepare(`SELECT COUNT(*) AS n FROM rp_ledger WHERE module = 'focus' AND day = ? AND kind NOT IN (${allowed.map(() => "?").join(",") || "''"})`).get(day, ...allowed).n;
    return [{ key: "clean-day", label: "Clean day", type: "core", done: n === 0 }];
  });

  // dashboard
  r("GET", "/api/focus", () => E.overview());
  // Is a site reachable at the system level yet? Asks Kaizen's own DNS filter (127.0.0.1), not a cache.
  r("GET", "/api/focus/ready", async ({ query }) => {
    const host = String(query.get("host") || "").toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(host)) return { ready: false };
    const res = new Resolver({ timeout: 1500, tries: 1 }); res.setServers(["127.0.0.1"]);
    // The filter also reports that it applied the NEWEST policy and flushed the caches after it (dns-state.json, written by
    // helper/dns.js). Without that file (an older filter) the DNS answer alone decides, as before.
    let applied = true;
    try { const st = JSON.parse(fs.readFileSync(path.join(path.dirname(POLICY_FILE), "dns-state.json"), "utf8")); applied = st.policyMtime === fs.statSync(POLICY_FILE).mtimeMs; } catch {}
    try { const a = await res.resolve4(host); return { ready: applied && a.length > 0 && a.every((x) => x !== "0.0.0.0"), applied, addresses: a }; }
    catch { return { ready: false, applied }; }
  });
  r("GET", "/api/focus/check", async ({ query }) => {
    const site = E.resolveInput(query.get("site") || "");
    if (!E.lookup(site)) await E.classify(site);
    return E.check(site);
  });
  r("POST", "/api/focus/rules", ({ body }) => E.setRule(body.domain, body.action, body.reason));
  r("DELETE", "/api/focus/rules/:domain", ({ params }) => E.removeRule(params.domain));
  r("POST", "/api/focus/categories/:id", ({ params, body }) => E.setCategory(params.id, { blocked: !!body.blocked, protect: !!body.protect, reason: body.reason }));
  r("POST", "/api/focus/categories/:id/unprotect", ({ params, body }) => E.unprotect(params.id, body.reason));
  r("POST", "/api/focus/categories/:id/protect", ({ params }) => E.protect(params.id));
  // Timed sites (data): add / edit / remove. Opening more is a loosen (reason + 1-hour wait + weekly slot).
  r("POST", "/api/focus/settings", ({ body }) => E.setRules(body.rules || {}, body.reason));
  r("POST", "/api/focus/timed", ({ body }) => E.addSite(body.site || {}, body.reason));
  r("POST", "/api/focus/timed/:id", ({ params, body }) => E.updateSite(params.id, body.patch || {}, body.reason));
  r("DELETE", "/api/focus/timed/:id", ({ params, query }) => E.removeSite(params.id, query.get("reason") || ""));
  r("POST", "/api/focus/budgets/:id/start", ({ params }) => E.startBudget(params.id));
  r("POST", "/api/focus/budgets/:id/extend", ({ params }) => E.extendBudget(params.id));
  r("POST", "/api/focus/budgets/:id", ({ params, body }) => E.setBudget(params.id, body.minutes, body.reason));
  r("POST", "/api/focus/windows/:id/stop", ({ params }) => E.stopWindow(Number(params.id)));
  r("POST", "/api/focus/pass", ({ body }) => E.startPass(body.domain));
  // Focus v2: block more websites (free text), AI-judged exceptions, real site icons
  r("POST", "/api/focus/block", ({ body }) => E.blockSites(body.text, { confirm: !!body.confirm }));
  r("POST", "/api/focus/exception", ({ body }) => E.requestException(body.domain, body.reason));
  r("DELETE", "/api/focus/exceptions/:domain", ({ params }) => E.removeRule(params.domain));
  r("GET", "/api/focus/icon/:domain", async ({ params, query }) => {
    const i = query.get("letter") ? null : await E.icon(params.domain).catch(() => null);
    if (i?.data) return { __raw: { type: i.mime || "image/png", body: i.data, maxAge: 86400 } };
    // No icon: the site's first letter on a neutral tile (generated, never fetched).
    const ch = (String(params.domain).replace(/^www\./, "")[0] || "?").toUpperCase().replace(/[^A-Z0-9]/, "?");
    return { __raw: { type: "image/svg+xml", maxAge: query.get("letter") ? 60 : 300, body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#3a4a8c"/><text x="12" y="17" font-family="Arial" font-weight="700" font-size="13" fill="#fff" text-anchor="middle">${ch}</text></svg>` } };
  });
  r("POST", "/api/focus/learning", ({ body }) => E.startLearning(body.url));
  r("POST", "/api/focus/classify", ({ body }) => E.classify(body.domain, { force: true }));

  // Brave extension
  r("GET", "/ext/decide", ({ query }) => E.check(query.get("url") || ""));
  r("POST", "/ext/classify", ({ body }) => E.classify(body.url, { title: body.title || "", description: body.description || "" }).then(() => E.check(body.url)));
  // Foreground time from the extension (timer.js): only seconds the site was in front or playing count.
  r("POST", "/ext/usage", ({ body }) => E.report(body.url || "", Number(body.seconds) || 0));
  r("POST", "/ext/resume", ({ body }) => E.resume(body.url || ""));
  r("POST", "/ext/blocked", ({ body }) => { E.recordBlock(body.url, "ext"); return { attemptsToday: E.attemptsToday(body.url) }; });

  // DNS helper reports what it refused
  r("POST", "/hooks/dns-block", ({ body }) => { for (const h of [].concat(body.hosts || body.host || [])) E.recordBlock(h, "dns"); return { ok: true }; });

  r("POST", "/api/focus/music", ({ body }) => E.setMusic(!!body.on));
  r("POST", "/api/focus/everything-off", ({ body }) => E.requestEverythingOff(body.reason));

  // tamper: helper reports DNS it had to repair; the core checks the rest every minute
  const tamper = createTamperWatch(ctx, E);
  r("POST", "/hooks/tamper", ({ body }) => { tamper.incident(String(body.kind || "dns_changed"), String(body.detail || "Mac DNS was changed away from Kaizen"), { immediate: true }); return { ok: true }; });
  r("GET", "/api/system/filter", () => ({ installed: !!ctx.setting("filter_installed", false), checks: tamper.last() }));
  r("POST", "/api/system/filter", ({ body }) => { ctx.setSetting("filter_installed", !!body.installed); return { installed: !!body.installed }; });

  // keep the policy file current (windows and pauses expire on their own); settle per-minute budgets
  ctx.every(15_000, () => { E.settleWindows(); E.writePolicy(); });
  ctx.every(60_000, () => tamper.check());
  E.writePolicy();
}
