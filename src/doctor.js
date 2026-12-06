// `kaizen doctor`: checks every part of an install and says exactly what to do next — written for a person AND for
// their Claude (`kaizen doctor --json`). Read-only: it never changes anything. Parts:
//   Node · the core service · the login service · the DNS filter · the local AI (Ollama + model) · the blocker extension in EVERY
//   profile of every Chrome-family browser (loaded from this install's extension folder? allowed in private windows?) · browsers
//   the extension can't run in (Safari, Firefox: DNS blocking only).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT, PORT, OLLAMA, MODEL } from "./config.js";

const SUPPORT = path.join(os.homedir(), "Library/Application Support");
// Chrome-family browsers (the extension runs in all of them): folder under Application Support → name, extensions page
export const CHROMIUM = [
  ["Google/Chrome", "Google Chrome", "chrome://extensions"], ["BraveSoftware/Brave-Browser", "Brave", "brave://extensions"],
  ["Microsoft Edge", "Microsoft Edge", "edge://extensions"], ["Arc/User Data", "Arc", "arc://extensions"],
  ["Chromium", "Chromium", "chrome://extensions"], ["Vivaldi", "Vivaldi", "vivaldi://extensions"], ["com.operasoftware.Opera", "Opera", "opera://extensions"],
];
const OTHER = [["/Applications/Safari.app", "Safari"], ["/Applications/Firefox.app", "Firefox"]];
const sh = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

/** Every profile of every installed Chrome-family browser, with the Kaizen extension's state in it. */
export function extensionProfiles(extDir = path.join(ROOT, "extension")) {
  const want = fs.existsSync(extDir) ? fs.realpathSync(extDir) : extDir, out = [];
  for (const [rel, browser, page] of CHROMIUM) {
    const base = path.join(SUPPORT, rel), local = readJson(path.join(base, "Local State"));
    if (!local) continue;
    for (const [dir, info] of Object.entries(local.profile?.info_cache || {})) {
      let ext = null;
      for (const f of ["Secure Preferences", "Preferences"]) {
        const s = readJson(path.join(base, dir, f))?.extensions?.settings || {};
        for (const [id, e] of Object.entries(s)) {
          const p = e.path && (fs.existsSync(e.path) ? fs.realpathSync(e.path) : e.path);
          if (p === want || (e.path && path.basename(e.path) === "extension" && fs.existsSync(path.join(e.path, "manifest.json")) && readJson(path.join(e.path, "manifest.json"))?.name?.toLowerCase().includes("kaizen")))
            ext = { id, path: e.path, thisInstall: p === want, private: e.incognito === true, disabled: !!(e.disable_reasons && (Array.isArray(e.disable_reasons) ? e.disable_reasons.length : e.disable_reasons)) };
        }
      }
      out.push({ browser, page, profile: info.name || dir, dir, ext });
    }
  }
  return out;
}

export async function checks() {
  const r = [], add = (part, ok, detail, fix = null, optional = false) => r.push({ part, ok, detail, fix, optional });
  const [maj, min] = process.versions.node.split(".").map(Number);
  add("Node.js", maj > 22 || (maj === 22 && min >= 13), `v${process.versions.node}`, "install Node 22.13 or newer (https://nodejs.org)");
  let health = null; try { health = await (await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(2000) })).json(); } catch {}
  add("Kaizen core", !!health, health ? `running on http://127.0.0.1:${PORT}` : "not running", "run: node bin/kaizen.js install-agent");
  const agent = path.join(os.homedir(), "Library/LaunchAgents/com.kaizen.agent.plist");
  add("Login service", fs.existsSync(agent), fs.existsSync(agent) ? "starts at login" : "not installed", "run: node bin/kaizen.js install-agent");
  const services = (sh("networksetup", ["-listallnetworkservices"]) || "").split("\n").slice(1).filter((s) => s && !s.startsWith("*"));
  const dnsOn = services.filter((s) => (sh("networksetup", ["-getdnsservers", s]) || "").includes("127.0.0.1"));
  // listed is not enough: the local filter must actually answer (else the Mac has no internet)
  const answers = dnsOn.length ? !!sh("dig", ["+time=2", "+tries=1", "+short", "@127.0.0.1", "example.com"]) : false;
  add("DNS filter (blocks in every browser and profile; see README for Firefox / iCloud Private Relay)", dnsOn.length > 0 && answers,
    !dnsOn.length ? "off" : answers ? `on for ${dnsOn.join(", ")}` : `set on ${dnsOn.join(", ")} but NOT answering — the Mac may have no internet`,
    !dnsOn.length ? "run: node bin/kaizen.js install-filter — macOS asks for YOUR password (only the person can type it)" : "reinstall: node bin/kaizen.js install-filter · emergency: sudo networksetup -setdnsservers Wi-Fi empty");
  if (health) { let q = null; try { q = await (await fetch(`http://127.0.0.1:${PORT}/api/quests`, { signal: AbortSignal.timeout(3000) })).json(); } catch {}
    add("Game layer (XP, quests, items, events, season pass)", !!q && !q.off, q?.off ? "switched off (setting core/quests_on = false)" : "on", "it's on unless core/quests_on was set to false"); }
  let tags = null; try { tags = await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2000) })).json(); } catch {}
  const hasModel = !!tags?.models?.some((m) => m.name === MODEL || m.model === MODEL);
  add("Local AI (optional: sorts new websites, reads chat logs)", !!tags && hasModel, !tags ? "Ollama not running" : hasModel ? `${MODEL} ready` : `model ${MODEL} missing`,
    !tags ? "install Ollama (https://ollama.com/download) and open it once — the person does this" : `run: ollama pull ${MODEL}`, true);
  const profiles = extensionProfiles();
  if (!profiles.length) add("Blocker extension", false, "no Chrome-family browser found (Chrome, Brave, Edge, Arc…)", "the DNS filter still blocks; the extension adds free minutes, pay-to-watch and AI sorting", true);
  for (const p of profiles) {
    const name = `Extension · ${p.browser} · ${p.profile}`;
    if (!p.ext) add(name, false, "not loaded", `in this profile open ${p.page} → Developer mode ON → Load unpacked → choose ${path.join(ROOT, "extension")}`);
    else if (!p.ext.thisInstall) add(name, false, `loaded from another folder (${p.ext.path})`, `remove it, then Load unpacked → ${path.join(ROOT, "extension")}`);
    else if (p.ext.disabled) add(name, false, "loaded but switched off", `turn it on in ${p.page}`);
    else if (!p.ext.private) add(name, false, "loaded, but not allowed in private windows", `${p.page} → Kaizen → Details → turn ON "Allow in Incognito" (Brave: "Allow in Private")`);
    else add(name, true, "loaded · allowed in private windows");
  }
  for (const [app, n] of OTHER) if (fs.existsSync(app)) add(`${n}`, true, "DNS filter only (the extension can't run here: no free minutes / pay-to-watch / AI sorting)", null, true);
  return r;
}

export async function run({ json = false } = {}) {
  const r = await checks();
  if (json) { console.log(JSON.stringify({ ok: r.every((c) => c.ok || c.optional), checks: r }, null, 1)); return; }
  for (const c of r) console.log(`${c.ok ? "✓" : c.optional ? "○" : "✗"} ${c.part}: ${c.detail}${!c.ok && c.fix ? `\n    → ${c.fix}` : ""}`);
  const bad = r.filter((c) => !c.ok && !c.optional);
  console.log(bad.length ? `\n${bad.length} thing(s) to fix (✗). Optional extras: ○.` : "\nAll set. ○ = optional extras.");
}
