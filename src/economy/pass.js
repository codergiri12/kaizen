// F32 season pass ( E-D, E-E, E-L). Levels come from the season's XP and a config curve (rises, then
// flat); each level's reward comes from config rules; after the last level a reward every `after.every` XP. A reached level
// is claimed once (pass_claims). Rewards are claimed BY HAND on the Season page (one by one, or "Collect all"); only at a
// season's end is everything still pending collected automatically (nothing is ever lost), and the next app open shows that
// in ONE pop-up (notices). no auto-collect pop-up on normal days.
import { getDb, tx } from "../db.js";
import { localDate, now } from "../time.js";
import * as B from "../balance/index.js";
import * as E from "../events.js";
import { seasonFor } from "../match.js";
import { balance } from "./wallet.js";
import { grant, rarities } from "./grant.js";
import * as drops from "./drops.js";

const err = (msg, code = "bad") => Object.assign(new Error(msg), { code });
const cfg = () => B.get("economy.pass") || {};

/** XP to go from level n-1 to n. */
export function needFor(n) { const c = cfg().curve || {}; return Math.min(c.flat ?? Infinity, (c.first ?? 100) + (c.step ?? 0) * (n - 1)); }
/** Total XP to reach level n. */
export function totalFor(n) { let t = 0; for (let k = 1; k <= n; k++) t += needFor(k); return t; }
/** Where `xp` stands: level reached, XP into the next level and what it needs; past the last level, `after` levels. */
export function levelOf(xp) {
  const L = cfg().levels ?? 60;
  let level = 0, acc = 0;
  while (level < L && xp >= acc + needFor(level + 1)) { acc += needFor(level + 1); level++; }
  if (level < L) return { level, into: xp - acc, need: needFor(level + 1), max: L, after: 0 };
  const every = cfg().after?.every, extra = xp - acc;
  const after = every ? Math.floor(extra / every) : 0;
  return { level: L + after, into: every ? extra - after * every : 0, need: every || 0, max: L, after };
}
/** What level n pays: `at` > the last matching `every` rule (level % n == r, r default 0) > `default`; past the last level: `after.give`. */
export function rewardOf(n) {
  const c = cfg(), L = c.levels ?? 60, clean = (g) => g && Object.fromEntries(Object.entries(g).filter(([, v]) => v != null));
  if (n > L) return clean(c.after?.give) || null;
  const r = c.rewards || {};
  if (r.at?.[n]) return clean(r.at[n]);
  let g = r.default || null; for (const e of r.every || []) if (n % e.n === (e.r ?? 0)) g = e.give;   // { n, r }: level % n == r
  return clean(g);
}

const claimed = (season) => new Set(getDb().prepare("SELECT level FROM pass_claims WHERE season = ?").all(season).map((r) => r.level));
/** The pass for a season: XP, level, every level's reward and state (claimed · ready · locked). */
export function state(season = seasonFor(localDate()).n) {
  const xp = balance("xp", { season }), lv = levelOf(xp), L = cfg().levels ?? 60, got = claimed(season);
  const levels = []; for (let n = 1; n <= L; n++) levels.push({ n, total: totalFor(n), give: rewardOf(n), state: got.has(n) ? "claimed" : n <= lv.level ? "ready" : "locked" });
  const after = []; for (let n = L + 1; n <= lv.level; n++) after.push({ n, give: rewardOf(n), state: got.has(n) ? "claimed" : "ready" });
  return { season, xp, ...lv, levels, afterLevels: after, ready: [...levels, ...after].filter((x) => x.state === "ready").map((x) => x.n), afterEvery: cfg().after?.every || null };
}

/** Claim one reached level (once). */
export function claim(level, season = seasonFor(localDate()).n) {
  level = Number(level);
  return tx(() => {
    const st = state(season);
    if (!(level >= 1 && level <= st.level)) throw err(`Level ${level} isn't reached yet (you're on level ${st.level}).`, "locked");
    if (claimed(season).has(level)) throw err(`Level ${level} is already claimed.`, "done");
    const give = rewardOf(level) || {};
    const got = grant(give, { source: "pass", ref: `pass:${season}:${level}`, rarity: rarities()[0], season });
    getDb().prepare("INSERT INTO pass_claims (season, level, give, claimed_at) VALUES (?, ?, ?, ?)").run(season, level, JSON.stringify(give), now());
    E.emit("economy", "pass.claimed", { season, level, give });
    return { level, season, give, got };
  });
}

/** Collect everything pending (E-E): every reached unclaimed level of `seasons` (default: all up to today's), then every
 * unopened drop. Used by "Collect all" (by hand) and at a season's end. Returns one list; nothing pending → empty list. */
export function collectAll({ upTo = seasonFor(localDate()).n, why = "hand" } = {}) {
  return tx(() => {
    const out = [];
    const seasons = getDb().prepare("SELECT DISTINCT season FROM wallet_ledger WHERE cur = 'xp' AND season <= ? ORDER BY season").all(upTo).map((r) => r.season);
    for (const s of seasons) for (const n of state(s).ready) out.push({ type: "level", ...claim(n, s) });
    for (const d of drops.unopened().filter((x) => x.season <= upTo)) out.push({ type: "drop", season: d.season, ...drops.open(d.id) });
    if (out.length) E.emit("economy", "rewards.collected", { why, n: out.length });
    return out;
  });
}

// ---------- notices: what the next app open shows in ONE pop-up ----------
export function notice(kind, payload) { getDb().prepare("INSERT INTO economy_notices (kind, payload, created_at) VALUES (?, ?, ?)").run(kind, JSON.stringify(payload), now()); }
export function takeNotices() {
  const rows = getDb().prepare("SELECT * FROM economy_notices WHERE seen_at IS NULL ORDER BY id").all();
  if (rows.length) getDb().prepare(`UPDATE economy_notices SET seen_at = ? WHERE id IN (${rows.map(() => "?").join(",")})`).run(now(), ...rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, kind: r.kind, ...JSON.parse(r.payload) }));
}
/** App open: ONLY the season-end notices (what was collected when a season ended). Nothing is collected here: on a normal
 * day reached levels wait on the Season page for a claim by hand. */
export function onOpen() { return { notices: takeNotices(), items: [] }; }
/** A season's last day was scored: collect its pending rewards server-side and leave a notice for the next open. */
export function seasonEnded(season, name = null) {
  const items = collectAll({ upTo: season, why: "season-end" });
  notice("season-end", { season, name, items, xp: balance("xp", { season }), level: levelOf(balance("xp", { season })).level });
  return items;
}
