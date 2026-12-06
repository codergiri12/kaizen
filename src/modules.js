import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getDb, migrate, setting, setSetting, tx } from "./db.js";
import * as events from "./events.js";
import * as guardrails from "./guardrails.js";
import * as ai from "./ai.js";
import { notify } from "./notify.js";
import { provide as provideScoring, provideMetrics } from "./scoring.js";

export const STATS = ["focus", "intellect", "strength", "vitality", "career", "order"];
const QUEST_TYPES = ["core", "chore", "bonus"];
// Achievement rarities = difficulty: common (days) · rare (weeks) · epic (months) · legendary (a season or a year, very hard)
// · ascended (above legendary: a whole year near-perfect). Long goals use "x of y days" (e.g. 95 of 100), never "100 in a row".
export const RARITIES = ["common", "rare", "epic", "legendary", "ascended"];
// Weights are the player's call, set in the dashboard. A manifest that carries them is refused.
const FORBIDDEN = ["gain", "miss", "weight", "share", "gainWeight", "missWeight"];

/** Returns a list of problems; empty means the module may load. */
export function validateManifest(m) {
  const errs = [];
  if (!m || typeof m !== "object") return ["manifest must export an object"];
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(m.id || "")) errs.push("id must be a short lowercase slug");
  if (!m.name) errs.push("name is required");
  if (!STATS.includes(m.stat)) errs.push(`stat must be one of ${STATS.join(", ")}`);
  // Every Discipline shows up on Ranked (Disciplines), Profile (Power, achievements) and the Lobby from the registry,
  // never from a hand-written list, so it needs its own icon and color.
  if (!m.ui || !/^#[0-9a-f]{6}$/i.test(m.ui.color || "") || !/^<(path|circle|rect|g|ellipse|polyline)/.test(m.ui.icon || ""))
    errs.push("ui { color: '#rrggbb', icon: '<svg inner markup, 24×24>' } is required: every screen draws the Discipline from it");
  const p = m.progression;
  if (!p || typeof p !== "object") {
    errs.push("progression section is required: every discipline ships its quests, boss, power rule and achievements");
  } else {
    if (!Array.isArray(p.quests) || !p.quests.length) errs.push("progression.quests needs at least one quest");
    for (const q of p.quests || []) {
      if (!q.key || !q.title) errs.push(`quest needs key and title: ${JSON.stringify(q)}`);
      if (!QUEST_TYPES.includes(q.type)) errs.push(`quest ${q.key}: type must be core, chore or bonus`);
      for (const f of FORBIDDEN) if (f in q) errs.push(`quest ${q.key}: '${f}' is not allowed here. Gain/miss weights and shares are set by the player in the dashboard.`);
    }
    if (!p.power || !p.power.goodDay) errs.push("progression.power.goodDay is required: what makes a GOOD day in this discipline (drives Discipline Power 0–100)");
    if (!Array.isArray(p.achievements)) errs.push("progression.achievements is required");
    else {
      for (const a of p.achievements) {
        if (!a.key || !a.title || !a.desc) errs.push(`achievement needs key, title and desc: ${JSON.stringify(a).slice(0, 80)}`);
        if (!RARITIES.includes(a.rarity)) errs.push(`achievement ${a.key}: rarity must be one of ${RARITIES.join(", ")}`);
        if (!a.goal || typeof a.goal.target !== "number") errs.push(`achievement ${a.key}: needs goal { metric, target } so progress can be shown`);
      }
      const missing = RARITIES.filter((r) => !p.achievements.some((a) => a.rarity === r));
      if (missing.length) errs.push(`achievements must include at least one of every rarity (easy to very hard); missing: ${missing.join(", ")}`);
    }
    for (const f of FORBIDDEN) if (f in p) errs.push(`progression.${f} is not allowed. Weights and shares are set by the player in the dashboard.`);
  }
  return errs;
}

export function makeContext(manifest, { route = () => {}, every = () => {}, log = console.log } = {}) {
  return {
    manifest, db: getDb(), migrate: (list) => migrate(manifest.id, list),
    events: { emit: (type, payload, source, opts) => events.emit(manifest.id, type, payload, source, opts), on: events.on, recent: events.recent, count: events.count, setSourceHealth: events.setSourceHealth },
    tx,     // one transaction (all or nothing): write data + emit its event together
    guardrails, ai, notify, route, every, log: (...a) => log(`[${manifest.id}]`, ...a),
    // The daily match asks each Discipline for its quests of a day: fn(day) → [{ key, label, type, done, rp?, amount? }].
    scoring: (fn) => provideScoring(manifest.id, fn),
    // Extra achievement metrics: fn({ from, today }) → { metric: value } (counts from this Discipline's own data).
    metrics: (fn) => provideMetrics(manifest.id, fn),
    setting: (k, f) => setting(manifest.id, k, f), setSetting: (k, v) => setSetting(manifest.id, k, v),
  };
}

export async function loadModules({ dir, route, every, log = console.log }) {
  const loaded = [];
  if (!fs.existsSync(dir)) return loaded;
  for (const name of fs.readdirSync(dir).sort()) {
    if (/^[_.]/.test(name)) continue;   // a template (modules/_example) is never loaded
    const mdir = path.join(dir, name);
    const mf = path.join(mdir, "manifest.js");
    if (!fs.existsSync(mf)) continue;
    const manifest = (await import(pathToFileURL(mf).href)).default;
    const errs = validateManifest(manifest);
    if (manifest && manifest.id !== name) errs.push(`the folder name must equal the manifest id: rename modules/${name} to modules/${manifest.id} (or change the id)`);
    if (errs.length) { log(`[modules] REFUSED ${name}:\n  - ${errs.join("\n  - ")}`); continue; }
    getDb().prepare(`INSERT INTO modules (id, version, manifest) VALUES (?, ?, ?)
                     ON CONFLICT(id) DO UPDATE SET version = excluded.version, manifest = excluded.manifest`)
      .run(manifest.id, manifest.version || "0", JSON.stringify(manifest));
    const mod = await import(pathToFileURL(path.join(mdir, "index.js")).href);
    await mod.init(makeContext(manifest, { route, every, log }));
    loaded.push({ manifest, mod });
    log(`[modules] loaded ${manifest.id} ${manifest.version || ""}`);
  }
  return loaded;
}
