// F32 economy (): wallet · XP · season pass · drops · shop, wired to the event log, and the one view the
// UI reads (/api/economy). Bag rules live in src/rewards.js.
import { localDate } from "../time.js";
import * as E from "../events.js";
import * as B from "../balance/index.js";
import { seasonFor } from "../match.js";
import { itemDefs, lookOf, effectsOf } from "../effects.js";
import * as wallet from "./wallet.js";
import * as xp from "./xp.js";
import * as pass from "./pass.js";
import * as drops from "./drops.js";
import * as shop from "./shop.js";
import * as R from "../rewards.js";
import * as H from "../habits.js";
import { catchFiller } from "../handbook.js";

export { wallet, xp, pass, drops, shop };

export function wire() {
  xp.wire();
  // E-L: when a season's last day is scored, collect its pending rewards server-side; the next app open shows them.
  E.subscribe("season-end", ["day.scored"], { after: ["xp"], apply: (ev) => { const s = seasonFor(ev.payload.day); if (ev.payload.day === s.end) pass.seasonEnded(s.n, s.name); } });
}

/** Everything the Home chips and the Season / Shop / Bag pages read. */
export function view(today = localDate()) {
  const defs = itemDefs(), inv = R.inventory(), uses = R.usesOn(today), w = wallet.wallet(), st = pass.state();
  const habits = H.list(), cat = catchFiller();
  const bag = Object.entries(defs).map(([id, d]) => {
    const extra = d.target === "plan" ? R.restPlan(id, today) : {};
    const usedToday = uses.filter((u) => u.item === id);
    return { id, name: d.name, icon: d.icon, x: effectsOf(d).find((e) => e.x != null)?.x ?? null, what: d.what, plain: d.plain || null, catch: cat(d), look: lookOf(d), svg: d.svg || null, target: d.target, unit: d.unit || null, kind: effectsOf(d)[0]?.kind ?? null, effects: effectsOf(d).map((e) => e.kind), hud: !!d.hud, qty: inv[id] || 0, cap: d.cap ?? null,
      maxPerDay: d.maxPerDay ?? null, usedToday: usedToday.reduce((a, u) => a + (u.amount || 1), 0), usesToday: usedToday.map((u) => ({ id: u.id, habit: u.habit, habitId: u.habit_id, amount: u.amount })),
      cooldownDays: d.cooldownDays ?? null, fits: d.fits || null, fitIds: d.fits ? habits.filter((h) => R.fits(d, h)).map((h) => h.id) : null,
      fitNames: d.fits ? habits.filter((h) => R.fits(d, h) && H.unlocked(h, today)).map((h) => h.title) : null, ...extra };   // shown in the item ⓘ
  });
  return {
    season: seasonFor(today), currencies: wallet.currencyDefs(), wallet: Object.fromEntries(wallet.currencyDefs().map((c) => [c.id, w[c.id] ?? 0])),
    pass: { ...st, levels: st.levels.map((l) => ({ ...l })) },
    rarities: B.get("economy.drops.rarities") || [], odds: B.get("economy.drops.odds") || {},
    drops: drops.unopened().map((d) => ({ id: d.id, min: d.min, source: d.source, season: d.season })),
    bag, shop: { offers: shop.offers(today), freebie: shop.freebie(today) },
    restDays: bag.filter((b) => b.effects.includes("pause_day")).reduce((a, b) => a + b.qty, 0),
    shieldPct: bag.filter((b) => b.effects.includes("cut_loss")).reduce((a, b) => a + b.qty, 0),
  };
}
