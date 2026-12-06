import { execFile } from "node:child_process";
import dns from "node:dns";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as ledger from "../../src/ledger.js";
import { CANARY } from "./engine.js";

// Any way around the filter costs rank. One charge per incident; an incident ends when the check passes again.
// Checks run only while the filter is installed and no approved uninstall is in effect.
const BRAVE_LOCAL_STATE = path.join(os.homedir(), "Library/Application Support/BraveSoftware/Brave-Browser/Local State");
// Every browser with the Kaizen extension (Brave + Chrome): a custom secure-DNS provider would skip the filter.
const BROWSERS = [
  { kind: "brave_dns", name: "Brave", localState: BRAVE_LOCAL_STATE },
  { kind: "chrome_dns", name: "Chrome", localState: path.join(os.homedir(), "Library/Application Support/Google/Chrome/Local State") },
];
// null = the command failed or timed out (e.g. the Mac is busy): that is "unknown", never evidence of tampering.
const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 15000 }, (e, out) => ok(e ? null : String(out))));
/** DNS verdict from `networksetup -getdnsservers Wi-Fi`: true = points at Kaizen, false = really changed, null = no answer. */
export function dnsVerdict(output) {
  if (output == null || !String(output).trim()) return null;
  return String(output).includes("127.0.0.1");
}

export function createTamperWatch(ctx, engine) {
  const open = new Map();   // kind -> since (ms) for incidents already charged
  const strikes = new Map(); // kind -> consecutive failures

  const installed = () => !!ctx.setting("filter_installed", false);
  const uninstallApproved = () => ctx.guardrails.list({ module: "core", statuses: ["done"] }).some((l) => l.kind === "uninstall" && !l.meta.used);

  function incident(kind, detail, { immediate = false } = {}) {
    const n = (strikes.get(kind) || 0) + 1;
    strikes.set(kind, n);
    if (open.has(kind) || (!immediate && n < 2)) return null; // 2 checks in a row (1–2 min) so a Wi-Fi switch or wake isn't punished
    if (!installed() || uninstallApproved()) return null;
    open.set(kind, Date.now());
    const c = ledger.charge("focus", "tamper", { reason: `Tamper: ${detail}`, ref: `tamper:${kind}` });
    ctx.events.emit("focus.tamper", { kind, detail, amount: c?.amount ?? 0 }); // P1: the day counts as a full miss and the streak breaks
    ctx.notify("Kaizen · tamper", `${detail}. ${c?.amount ?? 0} RP.`);
    ctx.log("TAMPER", kind, detail);
    return c;
  }
  function healthy(kind) { strikes.delete(kind); open.delete(kind); }

  let last = null;
  async function check() {
    if (!installed()) return (last = { skipped: true });
    const out = { at: Date.now() };
    last = out;
    // 1. Mac DNS still points at the filter (the helper also repairs this and reports it)
    // Only a real answer without 127.0.0.1 counts (a busy Mac timed out twice and was charged −800 by mistake).
    out.dns = dnsVerdict(await run("/usr/sbin/networksetup", ["-getdnsservers", "Wi-Fi"]));
    if (out.dns === true) healthy("dns_changed"); else if (out.dns === false) incident("dns_changed", "Mac DNS was changed away from Kaizen");
    // 2. The filter answers and is blocking (canary name always comes back 0.0.0.0)
    const r = new dns.Resolver({ timeout: 2500, tries: 1 });
    r.setServers(["127.0.0.1"]);
    out.filter = await new Promise((ok) => r.resolve4(CANARY, (e, a) => ok(!e && a?.[0] === "0.0.0.0")));
    out.filter ? healthy("filter_down") : incident("filter_down", "The Kaizen DNS filter was stopped");
    // 3. A browser's own secure DNS (custom provider) would skip the filter: Brave and Chrome.
    for (const b of BROWSERS) {
      let mode = null;
      try { mode = JSON.parse(fs.readFileSync(b.localState, "utf8")).dns_over_https?.mode ?? null; } catch {}
      const ok = mode !== "secure";
      out[b.kind === "brave_dns" ? "braveDns" : b.kind] = ok;
      ok ? healthy(b.kind) : incident(b.kind, `${b.name} was set to a custom secure-DNS provider`, { immediate: true });
    }
    return out;
  }

  engine.setPolicyEditedHandler(() => incident("policy_edited", "The block list file was edited by hand", { immediate: true }));
  return { check, incident, healthy, last: () => last };
}
