// System dashboard — the health collector ("a single place where I can see everything: are the background
// jobs on time, is git on production synced, are iCloud backups happening, is the database healthy … Grafana-type").
// Every check returns { status: ok | warn | fail | na, summary, detail, value?, unit? }. The collector runs them all every
// intervalMinutes (slow ones every slowEveryMinutes), stores each result (ops_history) for the graphs, and sends ONE macOS
// notification when a check turns red. Read-only towards everything it checks; thresholds in src/ops/config.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import { execFileSync, execFile, spawn } from "node:child_process";
import { getDb } from "../db.js";
import { HOME, DB_FILE, OLLAMA } from "../config.js";
import { localDate, addDays, dayStart, now } from "../time.js";
import * as events from "../events.js";
import { backupDir } from "../backup.js";
import { notify } from "../notify.js";
// A check for an optional extra (iCloud copy, monthly drill, backup audit) says "not set up" when its script isn't installed.
const hasScript = (name) => fs.existsSync(new URL(`../../scripts/${name}`, import.meta.url));

const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const CFG = () => JSON.parse(fs.readFileSync(new URL("./config.json", import.meta.url), "utf8"));
const REL = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "release/config.json"), "utf8")); } catch { return {}; } };
const U = os.homedir(), SANDBOX = !!process.env.KAIZEN_SANDBOX, REAL = !SANDBOX && path.resolve(HOME) === path.join(U, ".kaizen");
const tilde = (p) => String(p).replace(U, "~"), sh = (cmd, a, cwd) => { try { return execFileSync(cmd, a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15000 }).trim(); } catch { return null; } };
const git = (dir, ...a) => sh("git", ["-C", dir, ...a]);
const DEV = (() => { const o = git(ROOT, "remote", "get-url", "origin"); return o && fs.existsSync(path.join(o, ".git")) ? o : ROOT; })();
const LIVE = path.join(U, "kaizen-live");
const ageH = (ms) => (now() - ms) / 36e5, fmtAge = (ms) => { const h = ageH(ms); return h < 1 ? `${Math.round(h * 60)} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 16);
const newest = (dir, re = /./) => { try { return fs.readdirSync(dir).filter((n) => re.test(n)).map((n) => ({ n, f: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)[0] || null; } catch { return null; } };
const NA = (why) => ({ status: "na", summary: why });
const tail = (f, n = 40) => { try { return fs.readFileSync(f, "utf8").trimEnd().split("\n").slice(-n).join("\n"); } catch { return ""; } };

/** The checks: [id, group, title, run, slow?]. Order = order on the page. */
export const CHECKS = [
  // ---------- background jobs: on time? ----------
  ["jobs.scoring", "Background jobs", "Day scored", () => {
    const T = CFG().thresholds, today = localDate(), y = addDays(today, -1), last = getDb().prepare("SELECT MAX(date) d FROM rank_days").get().d;
    if (!last) return NA("no scored days yet");
    const late = now() > dayStart(today) + T.scoredGraceMinutes * 60e3;
    return last >= y ? { status: "ok", summary: `yesterday (${y}) scored`, detail: `last scored day ${last}` }
      : { status: late ? "fail" : "warn", summary: late ? `${y} NOT scored (${Math.round((now() - dayStart(today)) / 60e3)} min past the day end)` : `${y} being scored`, detail: `last scored day ${last}` };
  }],
  ["jobs.backup", "Background jobs", "Daily backup", () => {
    const dir = backupDir(); if (!dir) return NA("no backup folder for this install");
    const b = newest(path.join(dir, "daily"), /\.db$/); if (!b) return NA("none yet: the first one is taken at the next day end");   // a new install isn't red
    const h = ageH(b.t), T = CFG().thresholds;
    return { status: h <= T.dailyBackupHours ? "ok" : "fail", summary: `${b.n.replace("kaizen-", "").replace("-before-scoring.db", "")} · ${fmtAge(b.t)}`, value: Math.round(h * 10) / 10, unit: "h old", detail: `${tilde(b.f)} · ${Math.round(fs.statSync(b.f).size / 1024)} KB` };
  }],
  ["jobs.offsite", "Background jobs", "Nightly iCloud copy", () => {
    if (!hasScript("offsite.mjs")) return NA("not set up (optional)");
    if (!REAL) return NA("real app only");
    const f = path.join((REL().offsite?.dir || "").replace(/^~/, U), "offsite.json"); if (!fs.existsSync(f)) return { status: "fail", summary: "never ran (no offsite.json in iCloud Drive/Kaizen)" };
    const at = Date.parse(JSON.parse(fs.readFileSync(f, "utf8")).at), h = ageH(at), T = CFG().thresholds, log = tail(path.join(HOME, "offsite.log"), 6);
    const failed = /Error|throw|ENOENT|STOPPED/.test(log.split("\n").slice(-3).join("\n"));
    return { status: failed ? "fail" : h <= T.offsiteHours ? "ok" : "fail", summary: `last copy ${fmtAge(at)}${failed ? " · last nightly run FAILED" : ""}`, value: Math.round(h * 10) / 10, unit: "h old", detail: log || "(no nightly run logged yet — release / drill copies don't log here)" };
  }],
  ["jobs.monthly", "Background jobs", "Monthly drill + watcher", () => {
    if (!hasScript("monthly.mjs")) return NA("not set up (optional)");
    if (!REAL) return NA("real app only");
    const month = localDate().slice(0, 7), f = path.join(HOME, "monthly", `${month}.json`), day = Number(localDate().slice(8, 10));
    if (!fs.existsSync(f)) {   // due at the first nightly backup of the month — red only if a nightly backup has passed since the feature was live
      let shipped = 0; try { shipped = fs.statSync(path.join(ROOT, "scripts/monthly.mjs")).mtimeMs; } catch {}
      const nightly = newest(path.join(backupDir() || "", "daily"), /\.db$/), missed = nightly && nightly.t > shipped && nightly.n.slice(7, 14) === month;
      return { status: missed ? "fail" : "warn", summary: missed ? `${month} has NOT run (a nightly backup passed without it)` : `${month}: first run at the next nightly backup (~03:30)`, detail: tail(path.join(HOME, "monthly.log"), 10) };
    }
    const m = JSON.parse(fs.readFileSync(f, "utf8"));
    return { status: m.drill?.passed && m.watch?.ok ? "ok" : "fail", summary: `${month}: ${m.drill?.passed ? "drill passed" : "DRILL FAILED"} · watcher ${m.watch?.ok ? "ok" : "failed"}`, detail: `report: ~/.kaizen/monthly/${month}.md\n${m.drill?.verdict || ""}` };
  }],
  ["jobs.events", "Background jobs", "Event queue", () => {
    const h = events.health(), behind = Math.max(0, ...h.behind.map((b) => b.behind));
    return { status: h.stuck.length ? "fail" : behind > 50 ? "warn" : "ok", summary: h.stuck.length ? `${h.stuck.length} subscriber(s) stuck: ${h.stuck.map((s) => s.subscriber).join(", ")}` : `all subscribers up to date${behind ? ` (${behind} waiting)` : ""}`, value: behind, unit: "waiting", detail: h.stuck.map((s) => `${s.subscriber}: ${s.last_error}`).join("\n") || h.behind.map((b) => `${b.subscriber}: ${b.behind} behind`).join("\n") };
  }],
  // ---------- code & releases ----------
  ["code.live", "Code & releases", "Live = latest release", () => {
    if (!fs.existsSync(path.join(LIVE, ".git"))) return NA("no live folder");
    const live = git(LIVE, "describe", "--tags", "--exact-match"), latest = (git(DEV, "tag", "--list", "v*", "--sort=-v:refname") || "").split("\n")[0];
    return { status: live && live === latest ? "ok" : "warn", summary: live ? `live ${live}${live === latest ? " (latest)" : ` · latest tag is ${latest}`}` : "live folder is not on a release tag", detail: `live folder ${tilde(LIVE)} → ${git(LIVE, "log", "-1", "--format=%h %s") || "?"}` };
  }],
  ["code.clean", "Code & releases", "Live folder untouched", () => {
    if (!fs.existsSync(path.join(LIVE, ".git"))) return NA("no live folder");
    const st = git(LIVE, "status", "--porcelain") || "";
    return { status: st ? "fail" : "ok", summary: st ? `${st.split("\n").length} local edit(s) in the live folder (never edit it by hand)` : "no local edits", detail: st };
  }],
  ["code.unreleased", "Code & releases", "Unreleased work", () => {
    const live = git(LIVE, "describe", "--tags", "--exact-match") || (git(DEV, "tag", "--list", "v*", "--sort=-v:refname") || "").split("\n")[0]; if (!live) return NA("no release yet");
    const branches = (git(DEV, "branch", "--format=%(refname:short)") || "").split("\n").filter(Boolean);
    const rows = branches.map((b) => ({ b, n: Number(git(DEV, "rev-list", "--count", `${live}..${b}`) || 0), t: Number(git(DEV, "log", "-1", "--format=%ct", b) || 0) * 1000 })).filter((x) => x.n > 0);
    const dirty = (git(DEV, "status", "--porcelain") || "").split("\n").filter(Boolean).length, oldest = Math.min(...rows.map((r) => r.t), Infinity), T = CFG().thresholds;
    const total = rows.reduce((a, r) => a + r.n, 0);
    return { status: rows.length && ageH(oldest) > T.unreleasedDays * 24 ? "warn" : "ok", summary: total ? `${total} commit(s) on ${rows.length} branch(es) not live yet${dirty ? ` · ${dirty} uncommitted file(s)` : ""}` : `nothing waiting${dirty ? ` · ${dirty} uncommitted file(s)` : ""}`, value: total, unit: "commits",
      detail: rows.map((r) => `${r.b}: ${r.n} commit(s), last ${fmtAge(r.t)}`).join("\n") };
  }],
  ["code.release", "Code & releases", "Last release", () => {
    const idx = path.join(DEV, "releases/INDEX.md"); if (!fs.existsSync(idx)) return NA("no releases yet");
    const rows = fs.readFileSync(idx, "utf8").split("\n").filter((l) => /^\| v/.test(l)), last = rows.at(-1)?.split("|").map((x) => x.trim());
    return { status: "ok", summary: last ? `${last[1]} · ${last[2]} · ${last[3]}` : "—", detail: rows.slice(-8).reverse().map((l) => l.split("|").slice(1, 5).map((x) => x.trim()).join(" · ")).join("\n") };
  }],
  ["code.gate", "Code & releases", "Last balance gate", () => {
    const g = newest(path.join(DEV, "docs/e2e-proofs/balance/gate"), /^[0-9a-f]{7,}-\d{8}-\d{4}$/); if (!g) return NA("no gate run yet");   // runs only, never _cache
    try { const v = JSON.parse(fs.readFileSync(path.join(g.f, "verdict.json"), "utf8"));
      return { status: v.passed ? "ok" : "warn", summary: `${v.passed ? "passed" : "FAILED"} · ${v.base} vs ${v.candidate} · intent ${v.intent} · ${fmtAge(g.t)}`, detail: v.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.id}: ${c.detail}`).join("\n") }; }
    catch { return { status: "warn", summary: `unreadable verdict in ${g.n}` }; }
  }],
  // ---------- backups ----------
  ["backups.local", "Backups", "Local backups", () => {
    const dir = backupDir(); if (!dir) return NA("no backup folder");
    const all = ["daily", "manual"].flatMap((d) => { try { return fs.readdirSync(path.join(dir, d)).filter((n) => n.endsWith(".db")).map((n) => path.join(dir, d, n)); } catch { return []; } });
    const n = all.map((f) => ({ f, t: fs.statSync(f).mtimeMs, s: fs.statSync(f).size })).sort((a, b) => b.t - a.t);
    if (!n.length) return NA("none yet: the first one is taken at the next day end");
    return n.length ? { status: "ok", summary: `${n.length} copies · newest ${fmtAge(n[0].t)}`, value: Math.round(n.reduce((a, x) => a + x.s, 0) / 1024), unit: "KB total", detail: n.slice(0, 10).map((x) => `${tilde(x.f)} · ${fmtAge(x.t)}`).join("\n") } : { status: "fail", summary: "no backups" };
  }],
  ["backups.icloud", "Backups", "iCloud copy intact", () => {
    if (!hasScript("offsite.mjs")) return NA("not set up (optional)");
    if (!REAL) return NA("real app only");
    const dir = (REL().offsite?.dir || "").replace(/^~/, U), f = path.join(dir, "offsite.json"); if (!fs.existsSync(f)) return { status: "fail", summary: "no iCloud copy" };
    const info = JSON.parse(fs.readFileSync(f, "utf8")), bad = [];
    for (const [name, x] of Object.entries(info.files || {})) { const p = path.join(dir, name); if (!fs.existsSync(p)) { if (!/^data\//.test(name) || (info.dataKept || []).includes(name.slice(5))) bad.push(`${name} missing`); continue; } if (sha(p) !== x.sha256) bad.push(`${name} changed`); }
    const tags = info.files?.["kaizen-code.bundle"]?.tags || [], live = git(LIVE, "describe", "--tags", "--exact-match");
    if (live && !tags.includes(live)) bad.push(`live release ${live} not in the code bundle yet`);
    return { status: bad.length ? "fail" : "ok", summary: bad.length ? bad.slice(0, 2).join(" · ") : `${Object.keys(info.files || {}).length} files checked · ${(info.dataKept || []).length} database copies · tags up to ${tags.at(-1) || "?"}`,
      detail: `copied ${fmtAge(Date.parse(info.at))} from ${info.files?.["kaizen-code.bundle"]?.head || "?"} (${info.files?.["kaizen-code.bundle"]?.branch || "?"})\n${Object.entries(info.files || {}).map(([n, x]) => `${n} · ${Math.round(x.bytes / 1024)} KB`).join("\n")}\nUpload to Apple: Finder shows it (a cloud icon = still uploading).` };
  }, true],
  ["backups.audit", "Backups", "Backup audit", () => !hasScript("backup-audit.mjs") ? NA("not set up (optional)") : new Promise((res) => {   // runs on its own (never blocks the app)
    execFile(process.execPath, [path.join(ROOT, "scripts/backup-audit.mjs")], { encoding: "utf8", timeout: 60000 }, (e, stdout) => {
      const out = String(stdout || "").trim(), ok = !e;
      res({ status: ok ? "ok" : "fail", summary: ok ? out.split("\n").pop().replace(/^✓ /, "") : out.split("\n").filter((l) => /UNKNOWN|FAILED/.test(l)).slice(0, 2).join(" · ") || `audit failed (${e.message})`, detail: out });
    });
  }), true],
  // ---------- database ----------
  ["db.integrity", "Database", "Integrity", () => {
    const r = getDb().prepare("PRAGMA quick_check").all().map((x) => Object.values(x)[0]);
    return { status: r.length === 1 && r[0] === "ok" ? "ok" : "fail", summary: r.length === 1 && r[0] === "ok" ? "quick check: ok" : `${r.length} problem(s)`, detail: r.join("\n") };
  }, true],
  ["db.size", "Database", "Size", () => {
    if (DB_FILE === ":memory:") return NA("in-memory database");
    const s = (f) => { try { return fs.statSync(f).size; } catch { return 0; } }, db = s(DB_FILE), wal = s(`${DB_FILE}-wal`), T = CFG().thresholds;
    return { status: wal / 1048576 > T.dbWalMB ? "warn" : "ok", summary: `${(db / 1048576).toFixed(2)} MB + write-ahead log ${(wal / 1048576).toFixed(1)} MB`, value: Math.round((db + wal) / 1024), unit: "KB", detail: tilde(DB_FILE) };
  }],
  ["db.tables", "Database", "Data", () => {
    const n = (t) => { try { return getDb().prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; } catch { return null; } };
    const rows = { "habit logs": n("habit_logs"), "scored days": n("rank_days"), "wallet entries": n("wallet_ledger"), "events": n("events"), "item uses": n("item_uses") };
    return { status: "ok", summary: Object.entries(rows).filter(([, v]) => v != null).map(([k, v]) => `${v} ${k}`).slice(0, 3).join(" · "), value: rows.events ?? 0, unit: "events", detail: Object.entries(rows).map(([k, v]) => `${k}: ${v ?? "—"}`).join("\n") };
  }],
  // ---------- Mac & services ----------
  ["svc.app", "Mac & services", "Kaizen app", () => ({ status: "ok", summary: `up ${Math.round(process.uptime() / 3600 * 10) / 10} h · ${Math.round(process.memoryUsage().rss / 1048576)} MB${SANDBOX ? " · SANDBOX" : ""}`, value: Math.round(process.memoryUsage().rss / 1048576), unit: "MB", detail: `pid ${process.pid} · node ${process.version} · code ${tilde(ROOT)} (${git(ROOT, "describe", "--tags", "--always") || "?"}) · data ${tilde(HOME)}` })],
  ["svc.dns", "Mac & services", "Focus DNS filter", async () => {
    if (!REAL) return NA("real app only");
    if (!fs.existsSync("/Library/LaunchDaemons/com.kaizen.dns.plist")) return { status: "warn", summary: "not installed (run: kaizen install-filter)" };
    const r = new dns.Resolver({ timeout: 2000, tries: 1 }); r.setServers(["127.0.0.1"]);
    const t0 = Date.now(); let ok = false, err = ""; try { ok = (await r.resolve4("apple.com")).length > 0; } catch (e) { err = e.code || e.message; }
    let st = {}; try { st = JSON.parse(fs.readFileSync(path.join(HOME, "dns-state.json"), "utf8")); } catch {}
    return { status: ok ? "ok" : "fail", summary: ok ? `answering (${Date.now() - t0} ms) · block list loaded ${st.at ? fmtAge(st.at) : "?"}` : `NOT answering (${err})`, value: ok ? Date.now() - t0 : null, unit: "ms", detail: JSON.stringify(st) };
  }],
  ["svc.ai", "Mac & services", "Local AI", async () => {
    try { const j = await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(3000) })).json(), names = (j.models || []).map((m) => m.name), want = (fs.readFileSync(path.join(ROOT, "src/config.js"), "utf8").match(/KAIZEN_MODEL \|\| "([^"]+)"/) || [])[1];
      return { status: names.includes(want) ? "ok" : "warn", summary: names.includes(want) ? `Ollama up · ${want}` : `Ollama up, model ${want} missing`, detail: names.join("\n") }; }
    catch { return { status: "warn", summary: "Ollama not answering (AI features fall back)" }; }
  }],
  ["svc.mac", "Mac & services", "Mac load", () => {
    const T = CFG().thresholds, load = os.loadavg()[0], mem = Math.round((os.freemem() / os.totalmem()) * 100), df = sh("df", ["-k", U])?.split("\n")[1]?.split(/\s+/) || [], free = df.length ? Math.round((Number(df[3]) / Number(df[1])) * 100) : null;
    const sims = (sh("pgrep", ["-f", "simulate.mjs --task"]) || "").split("\n").filter(Boolean).length;
    return { status: free != null && free < T.diskFreePct ? "fail" : "ok", summary: `load ${load.toFixed(1)} / ${os.cpus().length} cores · disk ${free ?? "?"}% free${sims ? ` · ${sims} simulation(s) running` : ""}`, value: Math.round(load * 10) / 10, unit: "load", detail: `memory free ${mem}% (macOS uses spare memory for caches) · ${os.cpus()[0]?.model}` };
  }],
  // ---------- logs ----------
  ["logs.errors", "Logs", "Errors today", () => {
    const T = CFG().thresholds, day = new Date().toISOString().slice(0, 10), log = path.join(HOME, "service.log");
    let lines = []; try { lines = fs.readFileSync(log, "utf8").split("\n"); } catch { return NA("no log"); }
    const errs = lines.filter((l) => /error|exception|failed/i.test(l) && !/0 fail/.test(l)), recent = errs.slice(-20);
    return { status: errs.length > T.errorsToday ? "warn" : "ok", summary: `${errs.length} error line(s) in the app log`, value: errs.length, unit: "errors", detail: recent.join("\n") || "(none)" };
  }],
  // ---------- balance ----------
  ["bal.sim", "Balance", "Latest simulation", () => {
    const w = newest(path.join(DEV, "docs/e2e-proofs/balance/whatif")); if (!w) return NA("no simulations yet");
    let head = ""; try { head = fs.readFileSync(path.join(w.f, "report.txt"), "utf8").split("\n").slice(0, 3).join(" · "); } catch {}
    const sim = REL().sim || {};
    return { status: "ok", summary: `${w.n} · ${fmtAge(w.t)}`, detail: `${head}\nload setting: ${sim.jobs ?? "?"} at a time, ${sim.jobsAway ?? "?"} when away` };
  }],
];

// ---------- collector ----------
const table = () => getDb().exec("CREATE TABLE IF NOT EXISTS ops_history (ts INTEGER NOT NULL, id TEXT NOT NULL, status TEXT NOT NULL, value REAL, summary TEXT); CREATE INDEX IF NOT EXISTS ops_history_id ON ops_history(id, ts)");
const LAST = new Map(); let lastSlow = 0, running = null;
async function runOne([id, group, title, fn]) {
  const t0 = Date.now(); let r;
  try { r = await fn(); } catch (e) { r = { status: "fail", summary: `check crashed: ${e.message}` }; }
  return { id, group, title, ...r, ms: Date.now() - t0, at: now() };
}
/** Run every check (slow ones only every slowEveryMinutes unless `all`); store; alert on a new red. */
export async function collect({ all = false, only = null } = {}) {
  if (running) return running;
  running = (async () => {
    table(); const C = CFG(), slowDue = all || now() - lastSlow >= C.slowEveryMinutes * 60e3;
    const list = CHECKS.filter((c) => (only ? c[0] === only : (!c[4] || slowDue)));
    const results = await Promise.all(list.map(runOne));
    if (slowDue && !only) lastSlow = now();
    const ins = getDb().prepare("INSERT INTO ops_history (ts, id, status, value, summary) VALUES (?, ?, ?, ?, ?)");
    for (const r of results) {
      const prev = LAST.get(r.id); LAST.set(r.id, r);
      ins.run(r.at, r.id, r.status, typeof r.value === "number" ? r.value : null, String(r.summary || "").slice(0, 300));
      if (C.notify && REAL && r.status === "fail" && prev && prev.status !== "fail") notify("Kaizen system", `${r.title}: ${r.summary}`);
    }
    getDb().prepare("DELETE FROM ops_history WHERE ts < ?").run(now() - C.keepDays * 864e5);
    return results;
  })().finally(() => { running = null; });
  return running;
}
export async function overview() {
  if (LAST.size < CHECKS.length) await collect({ all: true });
  const checks = CHECKS.map(([id]) => LAST.get(id)).filter(Boolean), order = { fail: 0, warn: 1, ok: 2, na: 3 };
  const worst = checks.reduce((w, c) => (order[c.status] < order[w] ? c.status : w), "ok");
  return { at: Math.max(...checks.map((c) => c.at)), status: worst, real: REAL, sandbox: SANDBOX, groups: [...new Set(CHECKS.map((c) => c[1]))], checks, config: CFG(), actions: Object.keys(ACTIONS).filter((a) => hasScript(ACTIONS[a][0])) };
}
export function history(id, hours = 24) {
  table(); return getDb().prepare("SELECT ts, status, value, summary FROM ops_history WHERE id = ? AND ts >= ? ORDER BY ts").all(id, now() - hours * 36e5);
}
export function logs(which = "service", lines = 200) {
  const f = { service: path.join(HOME, "service.log"), offsite: path.join(HOME, "offsite.log"), monthly: path.join(HOME, "monthly.log"), watch: path.join(HOME, "watch.log") }[which];
  return { file: f ? tilde(f) : null, text: f ? tail(f, lines) : "" };
}
/** "Run now" actions (real app only; each started on its own, its output → the matching log). Only the ones whose script is installed are offered. */
const ACTIONS = { offsite: ["offsite.mjs", "offsite.log", []], drill: ["restore.mjs", "monthly.log", ["--drill"]], audit: ["backup-audit.mjs", "offsite.log", []] };
export function action(name) {
  if (!REAL) throw Object.assign(new Error("real app only (never from the sandbox)"), { status: 400 });
  const m = ACTIONS[name];
  if (!m || !hasScript(m[0])) throw Object.assign(new Error(`unknown action ${name}`), { status: 400 });
  const out = fs.openSync(path.join(HOME, m[1]), "a"); fs.writeSync(out, `\n[${new Date(now()).toISOString()}] run now from the System page: ${name}\n`);
  spawn(process.execPath, [path.join(ROOT, "scripts", m[0]), ...m[2]], { detached: true, stdio: ["ignore", out, out] }).unref();
  return { started: name, log: m[1] };
}
/** Start collecting every intervalMinutes (the server calls this once). */
export function start() { collect({ all: true }).catch((e) => console.error("[ops]", e.message)); setInterval(() => collect().catch((e) => console.error("[ops]", e.message)), CFG().intervalMinutes * 60e3).unref(); }

/** Data for the dashboard's graphs ("graphs with detailed info … a few graphs of previous runs"). Uses real
 * history that already exists (scored days, backup files, logs, releases, simulation runs) plus the collector's own history. */
export function graphs(days = 30) {
  table(); const since = now() - days * 864e5, DAY = 864e5;
  // jobs, per day: when each day was scored vs its day end; daily backups; iCloud copies; monthly runs
  const graceMs = CFG().thresholds.scoredGraceMinutes * 60e3;
  const scoring = getDb().prepare("SELECT date, scored_at, result FROM rank_days WHERE scored_at >= ? ORDER BY date").all(since)
    .map((r) => { const end = dayStart(addDays(r.date, 1)), late = r.scored_at - end; return { day: r.date, at: r.scored_at, lateMin: Math.round(late / 6e4), state: late <= graceMs ? "ok" : late <= 6 * 36e5 ? "warn" : "fail", result: r.result }; });
  const dir = backupDir(), files = (d) => { try { return fs.readdirSync(path.join(dir, d)).filter((n) => n.endsWith(".db")).map((n) => { const st = fs.statSync(path.join(dir, d, n)); return { n, t: st.mtimeMs, kb: Math.round(st.size / 1024) }; }); } catch { return []; } };
  const backups = dir ? files("daily").filter((f) => f.t >= since).map((f) => ({ day: f.n.slice(7, 17), at: f.t, kb: f.kb })).sort((a, b) => a.at - b.at) : [];
  const manual = dir ? files("manual").filter((f) => f.t >= since).map((f) => ({ at: f.t, kb: f.kb, why: f.n.replace(/^kaizen-\d{4}-\d\d-\d\d_\d{4}-?/, "").replace(/\.db$/, "").replace(/-/g, " ") })).sort((a, b) => a.at - b.at) : [];
  const offsite = [];
  try { let cur = null; for (const l of fs.readFileSync(path.join(HOME, "offsite.log"), "utf8").split("\n")) { const m = l.match(/^\[(\S+)\] (.*)$/); if (m) { cur = { at: Date.parse(m[1]), why: m[2], ok: null }; offsite.push(cur); } else if (cur && /off-Mac copy/.test(l)) cur.ok = true; else if (cur && /Error|STOPPED|throw/.test(l)) cur.ok = false; } } catch {}
  const monthly = (() => { try { return fs.readdirSync(path.join(HOME, "monthly")).filter((n) => n.endsWith(".json")).map((n) => { const m = JSON.parse(fs.readFileSync(path.join(HOME, "monthly", n), "utf8")); return { month: n.slice(0, 7), at: Date.parse(m.at), drill: !!m.drill?.passed, watch: !!m.watch?.ok }; }); } catch { return []; } })();
  // releases (version, when, lane)
  const releases = (() => { try { return fs.readFileSync(path.join(DEV, "releases/INDEX.md"), "utf8").split("\n").filter((l) => /^\| v/.test(l)).map((l) => { const c = l.split("|").map((x) => x.trim()); return { version: c[1], at: Date.parse(c[2].replace(" ", "T")), lane: (c[3].match(/^(\w+):/) || [])[1] || (/ROLLBACK/.test(c[3]) ? "rollback" : "?"), what: c[3].replace(/^\w+: /, "").slice(0, 120) }; }); } catch { return []; } })();
  // simulation runs (what-if reports + gate verdicts)
  const sims = [];
  for (const [kind, base] of [["what-if", "docs/e2e-proofs/balance/whatif"], ["gate", "docs/e2e-proofs/balance/gate"]]) {
    let names = []; try { names = fs.readdirSync(path.join(DEV, base)); } catch {}
    for (const n of names) { const d = path.join(DEV, base, n); let runs = null, min = null, passed = null, at = fs.statSync(d).mtimeMs;
      try { const t = fs.readFileSync(path.join(d, "report.txt"), "utf8"); const m = t.match(/(\d+)\/(\d+) runs ok/); if (m) runs = Number(m[1]); const mm = t.match(/ · (\d+) min/); if (mm) min = Number(mm[1]); if (kind === "gate") passed = /GATE PASSED/.test(t); } catch {}
      sims.push({ kind, name: n, at, runs, min, passed }); }
  }
  sims.sort((a, b) => a.at - b.at);
  // the collector's own history: values for the line graphs + every check's state over time
  const rows = getDb().prepare("SELECT ts, id, status, value FROM ops_history WHERE ts >= ? ORDER BY ts").all(since);
  const series = {}; for (const r of rows) if (r.value != null) (series[r.id] ||= []).push([r.ts, r.value]);
  const states = {}; for (const r of rows) (states[r.id] ||= []).push([r.ts, r.status]);
  return { at: now(), days, scoring, backups, manual, offsite, monthly, releases, sims, series, states, titles: Object.fromEntries(CHECKS.map((c) => [c[0], c[2]])), dayMs: DAY };
}
