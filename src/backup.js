// Backups: a consistent snapshot of the database right BEFORE each midnight scoring (scored days are permanent,
// so this is the only way to restore and re-score a day that was scored wrongly), plus manual snapshots before risky steps.
// Old copies are deleted automatically: keep the newest `keepDaily` daily and `keepManual` manual ones (src/defaults.json).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { getDb } from "./db.js";
import { DB_FILE, HOME } from "./config.js";
import { localDate, now } from "./time.js";

const D = JSON.parse(fs.readFileSync(new URL("./defaults.json", import.meta.url), "utf8")).backups;
const pad = (n) => String(n).padStart(2, "0");
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
/** Where copies go: the real app → ~/Backups/kaizen; the sandbox (or any other home) → <home>/backups; tests → nowhere. */
export function backupDir() {
  if (process.env.KAIZEN_BACKUP_DIR) return process.env.KAIZEN_BACKUP_DIR;
  if (DB_FILE === ":memory:") return null;
  const real = !process.env.KAIZEN_SANDBOX && path.resolve(HOME) === path.join(os.homedir(), ".kaizen");
  return real ? path.join(os.homedir(), "Backups", "kaizen") : path.join(HOME, "backups");
}
/** Copy the open database to `file` (consistent, even while the app is running). */
function copyTo(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.rmSync(file);
  getDb().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}
/** Delete all but the newest `keep` copies in a folder, newest by the file's own time (names can tie within a minute). */
export function prune(folder, keep) {
  if (!fs.existsSync(folder)) return [];
  const t = (n) => fs.statSync(path.join(folder, n)).mtimeMs;
  const items = fs.readdirSync(folder).filter((n) => /^kaizen-\d{4}-\d{2}-\d{2}/.test(n)).sort((a, b) => t(b) - t(a) || b.localeCompare(a));
  const gone = items.slice(keep);
  for (const n of gone) fs.rmSync(path.join(folder, n), { recursive: true, force: true });
  return gone;
}
/** A manual copy before a risky step: kaizen-YYYY-MM-DD_HHMM-<why>.db */
export function manual(why = "", { dir = backupDir() } = {}) {
  if (!dir) return null;
  const t = new Date(now()), name = `kaizen-${localDate()}_${pad(t.getHours())}${pad(t.getMinutes())}${why ? `-${slug(why)}` : ""}.db`;
  const f = copyTo(path.join(dir, "manual", name));
  prune(path.join(dir, "manual"), D.keepManual);
  return f;
}
/** The daily copy, taken right before `day` is scored (once per day): kaizen-<day>-before-scoring.db */
export function beforeScoring(day, { dir = backupDir() } = {}) {
  if (!dir) return null;
  const f = path.join(dir, "daily", `kaizen-${day}-before-scoring.db`);
  if (fs.existsSync(f)) return f;
  copyTo(f);
  prune(path.join(dir, "daily"), D.keepDaily);
  // first nightly backup of a new month (also after a multi-day catch-up): restore drill (includes the off-Mac copy) + watcher;
  // every other night: the off-Mac copy
  if (watchDue()) runAfter(dir, "monthly.mjs", "monthly drill + watcher"); else offsiteAfter(dir);
  return f;
}
/** Nightly off-Mac copy ("if this is completely lost, I should be able to resume exactly where I left"): right
 * after the real app's daily backup, scripts/offsite.mjs copies code + data + setup to iCloud Drive/Kaizen. Real app only
 * (never the sandbox, tests or a restore drill); runs on its own so scoring never waits; its output → ~/.kaizen/offsite.log. */
function offsiteAfter(dir) { runAfter(dir, "offsite.mjs", "nightly"); }
/** The monthly checks are due when they haven't run this month yet (~/.kaizen/monthly/YYYY-MM.json). */
function watchDue() {
  const month = localDate().slice(0, 7), d = path.join(HOME, "monthly");
  return !(fs.existsSync(d) && fs.existsSync(path.join(d, `${month}.json`)));
}
/** Run a pipeline script on its own after the real app's daily backup (never sandbox / tests / drills); output → ~/.kaizen/<name>.log.
 * Watcher: at each season end it compares real play with the simulated you (scripts/watch.mjs → ~/.kaizen/watch/). */
function runAfter(dir, name, why) {
  if (process.env.KAIZEN_NO_OFFSITE || dir !== path.join(os.homedir(), "Backups", "kaizen")) return;
  const script = new URL(`../scripts/${name}`, import.meta.url).pathname; if (!fs.existsSync(script)) return;
  try { const out = fs.openSync(path.join(HOME, `${name.replace(/\.mjs$/, "")}.log`), "a"); fs.writeSync(out, `\n[${new Date(now()).toISOString()}] ${why}\n`);
    spawn(process.execPath, [script], { detached: true, stdio: ["ignore", out, out] }).unref(); } catch {}
}
export const keep = () => ({ daily: D.keepDaily, manual: D.keepManual });
