#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HOME, PORT, ROOT } from "../src/config.js";

const [cmd = "help", ...args] = process.argv.slice(2);
const api = async (p, opts = {}) => {
  const res = await fetch(`http://127.0.0.1:${PORT}${p}`, { ...opts, headers: { "Content-Type": "application/json" } });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || res.status);
  return j;
};
const AGENT = path.join(os.homedir(), "Library/LaunchAgents/com.kaizen.agent.plist");
// The Node that services run with: a stable path when Node comes from Homebrew (its Cellar path changes with every
// `brew upgrade node`, which would break the login service and the DNS helper), else this very Node.
const node = (() => {
  const real = fs.realpathSync(process.execPath);
  for (const p of ["/opt/homebrew/bin/node", "/usr/local/bin/node"]) { try { if (fs.realpathSync(p) === real) return p; } catch {} }
  return process.execPath;
})();
// Root can't read ~/Documents (macOS privacy), so the scripts run from a shared copy,
// via the macOS password dialog (works from any prompt, no terminal needed).
const SHARED = "/Users/Shared/kaizen-install";
function runAsAdmin(script, ...args) {
  fs.rmSync(SHARED, { recursive: true, force: true });
  fs.mkdirSync(SHARED, { recursive: true });
  for (const d of ["scripts", "helper"]) fs.cpSync(path.join(ROOT, d), path.join(SHARED, d), { recursive: true });
  const cmd = [`${SHARED}/scripts/${script}`, ...args.filter(Boolean)].map((a) => `'${String(a).replace(/'/g, "")}'`).join(" ");
  console.log(execFileSync("osascript", ["-e", `do shell script "${cmd}" with administrator privileges`]).toString());
}

const commands = {
  async start() { await (await import("../src/server.js")).start(); },

  async status() {
    const h = await api("/api/health").catch(() => null);
    console.log(h ? `core: running on :${PORT} · local AI: ${h.ai ? "up" : "DOWN"}` : "core: NOT running (kaizen install-agent)");
    try { const dns = execFileSync("networksetup", ["-getdnsservers", "Wi-Fi"]).toString().trim(); console.log(`Wi-Fi DNS: ${dns.replace(/\n/g, ", ")}${dns.includes("127.0.0.1") ? "  (Kaizen filter ON)" : "  (filter OFF)"}`); } catch {}
    if (h) { const f = await api("/api/focus"); console.log(`blocks today: ${f.stats.blocksToday} · blocked domains in policy: ${f.stats.policyBlocked}`); }
  },

  async backup() {   // a manual copy before a risky step: kaizen backup "before migrating X"
    const r = await api("/api/backup", { method: "POST", body: JSON.stringify({ why: args.join(" ") || "manual" }) });
    console.log(r.file ? `backup: ${r.file}` : "backup: skipped (no backup folder for this install)");
  },
  async check() {
    if (!args[0]) return console.log("usage: kaizen check <site>");
    const r = await api(`/api/focus/check?site=${encodeURIComponent(args[0])}`);
    console.log(`${r.host} → ${r.categoryName || r.aiCategory || "unknown"} (${r.source || "—"}) → ${r.action.toUpperCase()}${r.reason ? " · " + r.reason : ""}`);
  },
  async allow() { console.log(await api("/api/focus/rules", { method: "POST", body: JSON.stringify({ domain: args[0], action: "allow", reason: args.slice(1).join(" ") }) })); },
  async block() { console.log(await api("/api/focus/rules", { method: "POST", body: JSON.stringify({ domain: args[0], action: "block" }) })); },

  "install-agent"() {
    const log = path.join(HOME, "service.log");
    fs.mkdirSync(path.dirname(AGENT), { recursive: true });
    fs.writeFileSync(AGENT, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.kaizen.agent</string>
  <key>ProgramArguments</key><array>
    <string>${node}</string><string>--disable-warning=ExperimentalWarning</string>
    <string>${path.join(ROOT, "bin/kaizen.js")}</string><string>start</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>KAIZEN_HOME</key><string>${HOME}</string>
  </dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${log}</string><key>StandardErrorPath</key><string>${log}</string>
</dict></plist>`);
    try { execFileSync("launchctl", ["bootout", `gui/${process.getuid()}`, AGENT], { stdio: "ignore" }); } catch {}
    execFileSync("launchctl", ["bootstrap", `gui/${process.getuid()}`, AGENT]);
    console.log(`core installed as a login service → http://127.0.0.1:${PORT}  (log: ${log})`);
  },
  "uninstall-agent"() {
    try { execFileSync("launchctl", ["bootout", `gui/${process.getuid()}`, AGENT], { stdio: "ignore" }); } catch {}
    fs.rmSync(AGENT, { force: true });
    console.log("core login service removed");
  },

  async "install-filter"() {
    runAsAdmin("install-filter.sh", HOME, node);   // the admin shell has a bare PATH: tell it which Node to use
    await api("/api/system/filter", { method: "POST", body: JSON.stringify({ installed: true }) }).catch(() => console.log("(core not running: start it with kaizen install-agent)"));
  },

  // Uninstall is a guarded request: a reason, then one week to cool off (cancel any time). Bypassing it is tamper.
  async uninstall() {
    if (args[0] === "--cancel") {
      const st = await api("/api/system/uninstall");
      if (!st.pending) return console.log("No pending uninstall request.");
      await api(`/api/loosens/${st.pending.id}`, { method: "DELETE" });
      return console.log("Uninstall request cancelled. Stayed focused.");
    }
    let st;
    try { st = await api("/api/system/uninstall"); }
    catch { return console.log("Kaizen core isn't running. Start it first: kaizen install-agent"); }
    if (st.ready) {
      console.log("Your week has passed. Removing Kaizen: DNS back to normal, filter and login service removed…");
      await api("/api/system/uninstall/used", { method: "POST" });
      await api("/api/system/filter", { method: "POST", body: JSON.stringify({ installed: false }) });
      runAsAdmin("uninstall.sh");
      commands["uninstall-agent"]();
      return console.log("Done. Your data stays in ~/.kaizen (delete it to erase everything). Remove the browser extension in each browser profile (its extensions page, e.g. chrome://extensions or brave://extensions).");
    }
    if (st.pending) {
      return console.log(`Uninstall requested on ${new Date(st.pending.requested_at).toLocaleString()}.\nIt unlocks on ${new Date(st.pending.effective_at).toLocaleString()}; then run: kaizen uninstall\nChanged your mind? kaizen uninstall --cancel`);
    }
    const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
    console.log(`Uninstalling Kaizen waits ${st.waitDays} days (cancel any time) and costs ${st.cost} RP when it unlocks.\nFor watching something today, use YouTube 30 min, the 30-min pass, or "Everything off until the day ends" in the dashboard.`);
    const reason = (await rl.question("Why do you want to remove Kaizen? (one line, empty = cancel): ")).trim();
    rl.close();
    if (!reason) return console.log("Nothing requested.");
    const r = await api("/api/system/uninstall", { method: "POST", body: JSON.stringify({ reason }) });
    console.log(`Requested. It unlocks on ${new Date(r.pending.effective_at).toLocaleString()}. Then run: kaizen uninstall`);
  },

  // /learned skill helpers. Minutes are always computed by Kaizen from the transcript, never passed in.
  async learned() {
    const sub = args[0], opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
    if (sub === "scan") return console.log(JSON.stringify(await api("/api/learning/session/scan", { method: "POST", body: JSON.stringify({ cwd: opt("--cwd") || process.cwd(), sessionId: opt("--session") }) }), null, 2));
    if (sub === "submit") {
      const raw = opt("--json") ?? fs.readFileSync(opt("--file") || 0, "utf8");
      return console.log(JSON.stringify(await api("/api/learning/session/submit", { method: "POST", body: raw }), null, 2));
    }
    console.log("usage: kaizen learned scan [--cwd DIR] | kaizen learned submit --json '{...}'");
  },

  async name() {
    const n = args.join(" ").trim(); if (!n) return console.log("usage: kaizen name \"<your name>\"");
    for (let i = 0; i < 20; i++) { if (await api("/api/health").catch(() => null)) break; await new Promise((r) => setTimeout(r, 500)); }   // right after install-agent the core may still be starting
    console.log(await api("/api/profile/name", { method: "POST", body: JSON.stringify({ name: n }) }));
  },
  async doctor() { await (await import("../src/doctor.js")).run({ json: args.includes("--json") }); },
  help() {
    console.log(`kaizen <command>
  doctor [--json]    check every part of the install and say what to do next
  name "<name>"      the name on your Profile
  start              run the core in this terminal
  status             is core running, is the DNS filter on, today's blocks
  check <site>       what Focus decides for a site
  allow <site> [why] allow a site (protected categories wait 1 hour)
  block <site>       block a site now
  install-agent      run core at login (no password needed)
  install-filter     turn on the DNS filter (macOS asks for your password)
  uninstall          request removal (1-week wait); after the week, run it again to remove everything
  uninstall --cancel cancel a pending removal
  learned scan|submit optional: for a Claude Code skill that reports study time (not included)`);
  },
};

Promise.resolve().then(() => (commands[cmd] || commands.help)()).catch((e) => { console.error("error:", e.message); process.exit(1); });
