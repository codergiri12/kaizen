import { kzNow, kzToday, kzAddDays, dayStartMs, dayEndText } from "/kzday.js";
import { dropIcon } from "/drop.js";
// F32 economy screens ( E-K): Season pass · Shop · Bag, the drop reveal, using items by hand, "Claim all",
// and the one pop-up on app open after a season's end (what was collected for you). Everything comes from /api/economy; nothing
// here names an item, rarity or offer (icons follow the item's `icon` / the give's kind).
import { S, ICO, ICON_OF, hasFx } from "/home.js";
/** An item / currency / offer icon: its own drawing from config (svg), else an older settings' icon name. */
const iconSvg = (x) => (typeof x === "string" ? ICON_OF[x] : x?.svg || ICON_OF[x?.icon]) || ICO.drop;
import { fly, flightsOf, flightsIn } from "/fly.js";
import { itemIcon } from "/item-icon.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => Number(n || 0).toLocaleString("en-IN");
let EV = null;          // the last /api/economy (pages + dialogs read it)
const rarity = (id) => (EV?.rarities || []).find((r) => r.id === id) || { id, name: id, color: "#b69cff" };
const itemOf = (id) => (EV?.bag || []).find((b) => b.id === id);
/** An item's picture: its icon; an item that multiplies (its effect has x, e.g. a Booster) also carries that number under the
 * icon as a small tag, ×1.5. */
export const itemPic = (it, s = 34) => itemIcon(it, s, (id) => rarity(id).color);   // the ONE item picture (public/item-icon.js)
const pic = (x, s = 34, fill) => `<span class="ec-pic"${fill ? ` style="background:${fill}"` : ""}>${S(iconSvg(x), s)}</span>`;   // x = the thing (or an icon name)
/** A drop of rarity `min` (public/drop.js: our crystal pod, colour from config). o = { idle, rays }. */
const dropPic = (min, s = 34, o) => dropIcon(rarity(min), s, o);

// Currencies are DATA (Balance economy.currencies): nothing below names one. An older server without the list →
// the wallet's own keys, with a default icon.
const curs = (v = EV) => v?.currencies || Object.keys(v?.wallet || {}).map((id) => ({ id, name: id }));
const curOf = (id) => curs().find((c) => c.id === id) || { id, name: id };
const curLabel = (c, n) => `${fmt(n)} ${String(c.name || c.id).toLowerCase()}`;
/** Records saved before currencies were data used the currency id as the kind ({ kind: <id>, n }) and overflow
 * { n, <id>: amount }: read both shapes, still without naming a currency. */
const norm = (g) => {
  if (!g) return g;
  const isCur = (id) => curs().some((c) => c.id === id);
  let o = isCur(g.kind) ? { kind: "currency", id: g.kind, n: g.n } : { ...g };
  if (o.overflow && o.overflow.cur == null) { const k = Object.keys(o.overflow).find(isCur); if (k) o.overflow = { n: o.overflow.n, cur: k, amount: o.overflow[k] }; }
  return o;
};

/** One give ({<currency>: n …, item, n, drop}) as icon + text. */
export function giveHtml(g, s = 34) {
  if (!g) return "";
  const parts = [];
  if (g.drop) parts.push(`${dropPic(g.drop, s)}<b>${esc(rarity(g.drop).name)} drop</b>`);
  if (g.item) { const it = itemOf(g.item); parts.push(`${itemPic(it, s)}<b>${esc(it?.name || g.item)}${it?.unit ? ` +${g.n}${it.unit}` : (g.n || 1) > 1 ? ` ×${g.n}` : ""}</b>`); }
  for (const c of curs()) if (g[c.id]) parts.push(`${pic(c, s)}<b>${esc(curLabel(c, g[c.id]))}</b>`);
  return parts.map((p) => `<span class="ec-give">${p}</span>`).join("");
}
const gotHtml = (got = []) => got.map(norm).map((x) => x.kind === "currency" ? `+${esc(curLabel(curOf(x.id), x.n))}` : x.kind === "drop" ? `a ${esc(rarity(x.min).name)} drop`
  : `${esc(itemOf(x.id)?.name || x.id)} +${x.n}${itemOf(x.id)?.unit || ""}${x.overflow ? ` (full: ${x.overflow.n}${itemOf(x.id)?.unit || ""} → ${esc(curLabel(curOf(x.overflow.cur), x.overflow.amount))})` : ""}`).join(" · ");
/** The page-header strip: the same counters as Home's top right (items with `hud`, then currencies) and a Bag chip. Each is a
 * fly target (public/fly.js) with its number in [data-n]. */
const nb = (v, u = "") => `<b data-n="${Number(v || 0)}"${u ? ` data-u="${esc(u)}"` : ""}>${fmt(v)}${esc(u)}</b>`;
const wallet = (v, { bag = true } = {}) => (v.bag || []).filter((b) => b.hud).map((b) => `<a class="ec-wal" href="#/bag" data-fly="item:${esc(b.id)}" title="${esc(b.name)}">${S(iconSvg(b), 26)}${nb(b.qty, b.unit || "")}</a>`).join("")
  + curs(v).map((c) => `<span class="ec-wal" data-fly="cur:${esc(c.id)}" title="${esc(c.name)}${c.about ? `: ${esc(c.about)}` : ""}">${S(iconSvg(c), 26)}${nb(v.wallet[c.id])}</span>`).join("")
  + (bag ? `<a class="ec-wal ec-bagc" href="#/bag" data-fly="bag" title="Bag: your items">${S(ICO.bag, 26)}</a>` : "");
const flyPic = (g) => g.kind === "currency" ? pic(curOf(g.id), 30) : itemPic(itemOf(g.id), 30);
const gotFlights = (got) => flightsOf(got, norm, flyPic);

export const economy = async (api) => (EV = await api("/api/economy"));

// ---------- Season pass ----------
export async function seasonPage(api) {
  const v = await economy(api), p = v.pass, days = Math.max(0, Math.ceil((new Date(kzAddDays(v.season.end, 1) + "T00:00:00").getTime() + dayStartMs() - kzNow().getTime()) / 864e5));
  const pct = p.need ? Math.min(100, Math.round((p.into / p.need) * 100)) : 100;
  // Path with big cards (the player approved 4 Dec, mock option 1): level · big reward with its name · CLAIM / ✓ Claimed / XP away.
  // Level 0 = where every season starts ("by default we start with 0"); the yellow dot = where you are now, and
  // the line after it fills with your progress to the next level.
  const here = (n) => (n === p.level ? ` cur" style="--pp:${p.level >= p.max ? 100 : pct}%` : "");
  const start = `<div class="sp-node zero got${here(0)}" data-lv="0" title="Season start (level 0)"><span class="sp-spacer"></span><span class="sp-dot">0</span></div>`;   // just the dot
  const node = (l) => { const cls = l.state === "ready" ? "ready" : l.state === "claimed" ? "claimed" : l.n > p.level ? "locked" : "";
    const dr = l.give?.drop ? ` drop" style="--rc:${rarity(l.give.drop).color}` : "";
    return `<div class="sp-node${l.n <= p.level ? " got" : ""}${here(l.n)}" data-lv="${l.n}"><div class="sp-card ${cls}${dr}" title="Level ${l.n} · ${fmt(l.total)} XP">
      <span class="sp-lvt">LEVEL ${l.n}</span><span class="sp-rw">${giveHtml(l.give, 76)}</span>
      <span class="sp-foot">${l.state === "ready" ? `<button class="sp-claim" type="button" data-claim="${l.n}">CLAIM</button>` : l.state === "claimed" ? `<small>✓ Claimed</small>` : `<small>${fmt(Math.max(0, l.total - p.xp))} XP away</small>`}</span></div>
      <span class="sp-dot">${l.n}</span></div>`; };
  return `<div class="ec-head"><div><h2>${esc(v.season.name)}</h2><span class="muted">ends in ${days} day${days === 1 ? "" : "s"} · XP and levels start again next season; ${esc(curs(v).map((c) => String(c.name).toLowerCase()).join(", "))}${curs(v).length ? " and " : ""}items stay</span></div><span class="grow"></span>${wallet(v)}</div>
    <div class="ec-xp"><span class="ec-lv">${p.level}</span><div class="ec-bar"><i style="width:${pct}%"></i><span>${p.level >= p.max ? (p.afterEvery ? `${fmt(p.into)} / ${fmt(p.need)} XP to the next bonus` : "MAX") : `${fmt(p.into)} / ${fmt(p.need)} XP`}</span></div><span class="muted">${fmt(p.xp)} XP this season${p.ready.length ? ` · <b class="ec-hl">${p.ready.length} to claim</b>` : ""}</span>
      ${p.ready.length > 1 ? `<button class="btn small primary" type="button" data-collect="1">Claim all</button>` : ""}</div>
    ${v.drops.length ? `<div class="ec-drops"><b>Drops to open</b>${v.drops.map((d) => `<button class="ec-dropbtn" type="button" data-open="${d.id}" title="Open (${esc(rarity(d.min).name)} or better)">${dropPic(d.min, 56, { rays: true })}<small>${esc(rarity(d.min).name)}+</small></button>`).join("")}</div>` : ""}
    <div class="sp"><button class="sp-arw l" type="button" data-spscroll="-1" aria-label="Earlier levels">‹</button><div class="sp-track" data-first="${p.ready[0] || p.level}">${start}${p.levels.map(node).join("")}</div><button class="sp-arw r" type="button" data-spscroll="1" aria-label="Later levels">›</button></div>
    ${p.afterEvery ? `<p class="muted small">After level ${p.max}: ${giveHtml(p.afterLevels[0]?.give || null, 22) || "a bonus"} every ${fmt(p.afterEvery)} XP${p.afterLevels.length ? ` · ${p.afterLevels.length} earned` : ""}.</p>` : ""}
`;   // drop odds live in the Guide (Rewards tab)
}

// ---------- Shop ----------
/** Shop: short cards (icon, name, limit, price) in sections side by side across the full width; the explanation
 * lives behind the ⓘ on each card (a pop-up with a big icon and the item's `plain` words from config). */
export async function shopPage(api) {
  const v = await economy(api), f = v.shop.freebie;
  const offer = (o) => `<div class="ec-card${o.canBuy ? "" : " off"}"><button class="ec-i" type="button" data-info="offer:${esc(o.id)}" title="What is this? (or right-click the card)" aria-label="What is ${esc(o.name)}?">i</button>
      ${o.give.drop ? dropPic(o.give.drop, 64) : o.give.item ? itemPic(itemOf(o.give.item) || o, 64) : pic(o, 64)}
      <b class="ec-name">${esc(o.give.drop ? `${rarity(o.give.drop).name} drop` : o.name)}</b>
      <span class="ec-lim">${o.limit != null ? `${o.left} / ${o.limit} left this ${o.per}` : ""}</span>
      <button class="ec-price" type="button"${curOf(o.cur).color ? ` style="background:${esc(curOf(o.cur).color)}"` : ""} data-buy="${esc(o.id)}" ${o.canBuy ? "" : `disabled title="${esc(o.why)}"`}>${S(iconSvg(curOf(o.cur)), 20)}${fmt(o.price)}</button>${o.canBuy ? "" : `<small class="ec-why">${esc(o.why)}</small>`}</div>`;
  // Same grid as the Bag ("keep the cards the same width as the bag … at least two rows"): the Bag's column count,
  // so a Shop card is exactly a Bag card wide. Order: the freebie, then offers by currency (config order).
  const offers = curs(v).flatMap((c) => v.shop.offers.filter((o) => o.cur === c.id));
  const free = `<div class="ec-card free${f.lucky ? " lucky" : ""}"><small class="ec-tag">${f.lucky ? "🍀 LUCKY DAY" : "DAILY FREEBIE"}</small>${giveHtml(f.give, 64)}<span class="ec-lim">Once a day · new one at ${dayEndText()}</span>
        <button class="ec-price free" type="button" data-freebie="1" ${f.taken ? "disabled" : ""}>${f.taken ? "Taken ✓" : "FREE"}</button></div>`;
  return `<div class="ec-head"><span class="muted">Fixed prices; limits reset each season (drops: each week).</span><span class="grow"></span>${wallet(v)}</div>
    <div class="ec-bag ec-shopg" style="--cols:${bagCols((v.bag || []).length)}">${free}${offers.map(offer).join("")}</div>`;
}
/** The ⓘ pop-up: big icon, name, the plain explanation (config `plain`, else `what`), and the limits as plain facts. Works for a
 * Shop offer ("offer:<id>") or a Bag item ("item:<id>"). */
function info(ref) {
  const [kind, id] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
  const o = kind === "offer" ? (EV?.shop?.offers || []).find((x) => x.id === id) : null;
  const it = itemOf(o ? o.give.item : id), drop = o?.give?.drop;
  const picHtml = drop ? dropPic(drop, 96) : itemPic(it || o, 96);
  const title = drop ? `${rarity(drop).name} drop` : o?.name || it?.name || id;
  const text = drop ? `A box. Open it → a random prize. At least ${rarity(drop).name}, maybe better.` : it?.plain || it?.what || o?.what || "";
  // Limits themselves are in "The catch" (config); here only where YOU stand.
  const facts = [it?.cap != null ? `You can hold up to ${it.cap}${it.unit || ""}.` : "",
    it?.perSeason != null ? `Used this season: ${it.usedThisSeason ?? 0} of ${it.perSeason}.` : "",
    it?.fitNames ? (it.fitNames.length ? `Works on (today): ${it.fitNames.join(", ")}.` : "No habit of that weight right now.") : "",
    o?.limit != null ? `Shop: ${o.left} of ${o.limit} left this ${o.per}.` : "",
    it?.qty != null ? `You have ${fmt(it.qty)}${it.unit || ""} now.` : ""].filter(Boolean);
  // The catch (show the drawbacks clearly, short): from config `catch`, numbers filled by the server.
  const cons = drop ? [] : it?.catch || [];
  modal(`<div class="ec-info"><div class="ec-info-pic">${picHtml}</div><h2>${esc(title)}</h2><p>${esc(text)}</p>
    ${cons.length ? `<div class="ec-catch"><b>⚠️ The catch</b>${cons.map((x) => `<span><i>−</i>${esc(x)}</span>`).join("")}</div>` : ""}
    ${facts.length ? `<ul>${facts.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    <button class="btn primary" type="button" data-close="1">OK</button></div>`);
}

// ---------- Bag ----------
/** Columns that balance the rows (9 items on a wide screen → 5 + 4, not 6 + 3): as few rows as fit, then spread evenly. */
const bagCols = (n) => { const most = Math.max(1, Math.floor((window.innerWidth - 48 + 12) / (210 + 12))), rows = Math.max(1, Math.ceil(n / most)); return Math.max(1, Math.ceil(n / rows)); };
export async function bagPage(api) {
  const [v, day] = await Promise.all([economy(api), api("/api/day")]);
  const habits = (day.items || []).filter((i) => i.type === "habit" && i.due && !i.done);
  const tomorrow = kzAddDays(kzToday(), 1);   // the next KAIZEN day (before the day start, "tomorrow" is the calendar date)   // local date, not UTC
  const card = (b) => {
    let use = "", now = "";
    if (hasFx(b, "cut_loss")) {
      const left = Math.max(0, Math.min(b.qty, (b.maxPerDay ?? b.qty) - b.usedToday));
      use = left > 0 ? `<form class="ec-use" data-use="${b.id}"><input name="amount" type="number" min="1" max="${left}" value="${Math.min(left, 10)}" aria-label="Percent to use"><span>%</span><button class="btn small primary" type="submit">Use on today</button></form>` : `<small class="muted">${b.qty ? "Today's limit is used." : "None held."}</small>`;
      now = b.usesToday.length ? `<small title="If today is lost, its RP loss is cut by ${b.usedToday}%">Today: ${b.usedToday}% on</small>` : "";
    } else if (b.target === "day") {
      // A whole-day item (e.g. Emergency day): once a day, on today; take it back until the day end.
      const on = b.usesToday[0];
      use = on ? "" : b.qty > 0 ? `<form class="ec-use" data-use="${b.id}"><button class="btn small primary" type="submit">Use on today</button></form>` : `<small class="muted">None held.</small>`;
      now = on ? `<small>On today <button class="ec-x" type="button" data-return="${on.id}" title="Take it back (until ${dayEndText()})">↩</button></small>` : "";
    } else if (b.target === "auto") {
      use = `<small class="muted">Works by itself on every XP you earn.</small>`;
    } else if (b.target === "habit") {
      const hs = b.fitIds ? habits.filter((h) => b.fitIds.includes(h.id)) : habits;   // tiers: only habits of this item's weight
      use = b.qty <= 0 ? `<small class="muted">None held.</small>` : hs.length ? `<form class="ec-use" data-use="${b.id}"><select name="habitId" aria-label="Habit">${hs.map((h) => `<option value="${h.id}">${esc(h.title)}</option>`).join("")}</select><button class="btn small primary" type="submit">Use today</button></form>` : `<small class="muted">No habit of this weight is due today.</small>`;
      now = b.usesToday.length ? `<small>Today: ${b.usesToday.map((u) => `${esc(u.habit)} <button class="ec-x" type="button" data-return="${u.id}" title="Take it back (until ${dayEndText()})">↩</button>`).join(" · ")}</small>` : "";
    } else if (b.target === "plan") {
      use = b.qty > 0 ? `<form class="ec-use" data-use="${b.id}"><input name="day" type="date" min="${tomorrow}" value="${tomorrow}" aria-label="Day"><button class="btn small primary" type="submit">Plan</button></form>` : `<small class="muted">None held.</small>`;
      now = b.planned?.length ? `<small>Planned: ${b.planned.map((p) => `${p.day} <button class="ec-x" type="button" data-return="${p.id}" title="Cancel (gives it back)">✕</button>`).join(" · ")}</small>` : "";
    }
    return `<div class="ec-item" data-fly="item:${esc(b.id)}"><button class="ec-i" type="button" data-info="item:${esc(b.id)}" title="What is this? (or right-click the card)" aria-label="What is ${esc(b.name)}?">i</button>
      ${itemPic(b, 64)}<b class="ec-name">${esc(b.name)}</b><span class="ec-qty">${nb(b.qty, b.unit || "")}${b.cap != null ? `<small> / ${fmt(b.cap)}${b.unit || ""}</small>` : ""}</span>
      ${now}<div class="ec-act">${use}</div></div>`;
  };
  return `<div class="ec-head"><span class="muted">Every item is used by hand${v.bag.some((b) => b.target === "auto") ? ", except the ones that say they work by themselves" : ""}.</span><span class="grow"></span>${wallet(v, { bag: false })}</div>
    ${v.drops.length ? `<div class="ec-drops"><b>Drops to open</b>${v.drops.map((d) => `<button class="ec-dropbtn" type="button" data-open="${d.id}">${dropPic(d.min, 40)}<small>${esc(rarity(d.min).name)}+</small></button>`).join("")}</div>` : ""}
    <div class="ec-bag" style="--cols:${bagCols(v.bag.length)}">${v.bag.map(card).join("")}</div>`;
}

// ---------- drop reveal (two steps: rarity, then prize) and the collect pop-up ----------
function modal(html) {
  let d = document.getElementById("ecModal");
  if (!d) {
    d = document.createElement("dialog"); d.id = "ecModal"; d.className = "ec-modal"; document.body.appendChild(d);
    d.addEventListener("click", (e) => { if (e.target === d) closeModal(d); });
    d.addEventListener("cancel", (e) => { e.preventDefault(); closeModal(d); });   // Escape = the same rule as a click outside
    d.addEventListener("close", () => { const f = d._onclose; d._onclose = null; d.onclick = null; f?.(); });
  }
  // A new pop-up never inherits the last one's handlers (a reveal closed half-way must not take over the next pop-up).
  d.onclick = null; d._fly = null; d._onclose = null;
  d.innerHTML = html; if (!d.open) d.showModal(); return d;
}
/** Close a reward pop-up: what it showed flies to its counters (read before closing; nothing flies twice). */
function closeModal(d) {
  if (!d?.open) return;
  const prize = d.querySelector(".ec-prize")?.getBoundingClientRect(), fl = [...flightsIn(d), ...(d._fly || []).map((f) => ({ ...f, from: prize }))];
  d._fly = null; d.close();
  if (fl.length) fly(fl);
}
async function reveal(api, id, done) {
  const r = await api(`/api/drops/${id}/open`, { method: "POST" }); await economy(api);
  await done?.();   // the page behind shows the new totals now, so the prize's counter counts up from the true old value
  const r0 = rarity(r.min), rc = rarity(r.rarity), up = r.rarity !== r.min;
  // the drop hops, the light rays turn behind it, a tap charges it (shake builds), it bursts with a flash (and
  // changes colour if it upgraded), the rarity pops in; a second tap shows the prize.
  const stage = (x, inner) => `<div class="ec-reveal kd-stage" style="--rc:${x.color}"><span class="kd-rays" aria-hidden="true"></span><span class="kd-twinkle" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${inner}</div>`;
  const d = modal(stage(r0, `<div class="kd-hold">${dropPic(r.min, 128)}</div><p class="ec-tap">Tap to open</p>`));
  let step = 0, busy = false;
  d._onclose = done;   // however it closes (Nice, a click, outside, Escape), the page is redrawn
  d.onclick = (e) => {
    if (e.target === d || busy) return;
    step++;
    if (step === 1) {
      busy = true; d.querySelector(".kd-hold")?.classList.add("charge");
      setTimeout(() => { busy = false; d.innerHTML = stage(rc, `<div class="kd-flash"></div><div class="kd-hold open">${dropPic(r.rarity, 136, { idle: false })}</div><h2 class="kd-name" style="color:${rc.color}">${up ? "<small>UPGRADED!</small>" : ""}${esc(rc.name)}!</h2><p class="ec-tap">Tap for the prize</p>`); }, 650);
    } else if (step === 2) d.innerHTML = stage(rc, `<h3 style="color:${rc.color}">${esc(rc.name)}</h3><div class="ec-prize kd-pop">${giveHtml(r.prize?.give, 64)}</div><p class="muted">${gotHtml(r.prize?.got)}</p><button class="btn primary" type="button" data-close="1">Nice</button>`);
    else closeModal(d);
  };
}
/** What was collected, as FINAL totals only ("final rewards are the things I want to know"): every currency
 * summed, every item summed, drops counted by rarity (×N). Opened drops' prizes are inside the totals. No level list.
 * Generic: whatever kinds the server sends (currencies, items, rarities) group by their id; nothing here names one. */
function collectedHtml(items) {
  const tot = new Map();   // key → { kind, id, n }
  const bump = (kind, id, n) => { const k = `${kind}:${id}`, t = tot.get(k) || { kind, id, n: 0 }; t.n += n; tot.set(k, t); };
  const add = (g0) => { const g = norm(g0); bump(g.kind, g.id ?? g.min, g.kind === "drop" ? 0 : g.n); if (g.overflow?.amount) bump("currency", g.overflow.cur, g.overflow.amount); };
  for (const x of items) {
    if (x.type === "level") for (const g of x.got || []) if (g.kind !== "drop") add(g);   // a level's drop is counted when opened
    if (x.type === "drop") { bump("drop", x.rarity, 1); for (const g of x.prize?.got || []) add(g); }
  }
  const tile = (picHtml, big, label, k = "", n = 0) => `<div class="ec-tot"${k ? ` data-k="${esc(k)}" data-n="${n}"` : ""}>${picHtml}<b>${big}</b><small>${esc(label)}</small></div>`;
  const order = { currency: 0, item: 1, drop: 2 };
  const ids = { currency: curs().map((c) => c.id), item: (EV?.bag || []).map((b) => b.id), drop: (EV?.rarities || []).map((r) => r.id) };
  const rank = (t) => { const i = (ids[t.kind] || []).indexOf(t.id); return i < 0 ? 99 : i; };   // config order within a kind
  const tiles = [...tot.values()].filter((t) => t.n > 0).sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || rank(a) - rank(b)).map((t) => {
    if (t.kind === "currency") { const c = curOf(t.id); return tile(pic(c, 30), fmt(t.n), String(c.name || t.id).toLowerCase(), `cur:${t.id}`, t.n); }
    if (t.kind === "item") { const it = itemOf(t.id); return tile(itemPic(it, 30), it?.unit ? `+${t.n}${it.unit}` : `×${t.n}`, it?.name || t.id, `item:${t.id}`, t.n); }
    if (t.kind === "drop") return tile(dropPic(t.id, 30), `×${t.n}`, `${rarity(t.id).name} drop${t.n > 1 ? "s" : ""}`);
    return tile(pic(null, 30), `×${t.n}`, t.id);
  }).join("");
  const opened = [...tot.values()].some((t) => t.kind === "drop" && t.n > 0);
  return tiles ? `<div class="ec-tots">${tiles}</div>${opened ? `<p class="muted ec-note">Drops were opened for you: what was inside is already in the totals.</p>` : ""}` : `<p class="muted">Nothing was waiting.</p>`;
}
/** App open (E-E): collect everything pending and show it in ONE pop-up (season-end notices first). */
/** App open: ONLY the season-end pop-up (what was collected when a season ended). Normal days collect nothing:
 * levels wait on the Season page. Shown AFTER the quest-complete animations. An old server (no
 * /api/pass/open) → nothing. */
export async function collectOnOpen(api) {
  await new Promise((r) => setTimeout(r, 400));
  await (window.KZ_QUESTS_ANIM || Promise.resolve());   // quest-complete animations play first
  const r = await api("/api/pass/open", { method: "POST" }).catch(() => null);
  const se = (r?.notices || []).filter((n) => n.kind === "season-end"); if (!se.length) return;
  await economy(api);
  modal(`<div class="ec-collect"><h2>${se.map((n) => esc(n.name || `Season ${n.season}`)).join(", ")} ${se.length > 1 ? "are" : "is"} over</h2>
    <p class="muted">Everything still waiting was collected for you:</p>${collectedHtml(se.flatMap((n) => n.items || []))}
    <button class="btn primary" type="button" data-close="1">Got it</button></div>`);
}
/** "Claim all" on the Season page, by hand: one pop-up with everything claimed. */
async function claimAll(api) {
  const r = await api("/api/pass/collect", { method: "POST" }); if (!r.items.length) return r;
  await economy(api);
  modal(`<div class="ec-collect"><h2>Rewards claimed</h2>${collectedHtml(r.items)}<button class="btn primary" type="button" data-close="1">Got it</button></div>`);
  return r;
}

/** Clicks and forms on the Season / Shop / Bag pages (bound once). */
export function bindEconomy(api, rerender, toast) {
  const run = async (fn, ok, from) => { try { const r = await fn(); if (ok) toast(typeof ok === "function" ? ok(r) : ok); await rerender(); if (from && r?.got) fly(gotFlights(r.got), from); } catch (e) { toast(e.message, true); } };
  // Right-click a Bag or Shop card = its ⓘ.
  document.addEventListener("contextmenu", (e) => {
    if (e.target.closest?.("input, textarea, select")) return;   // keep the browser's own menu (paste) in the amount / date boxes
    const i = e.target.closest?.(".ec-card, .ec-item")?.querySelector("[data-info]"); if (!i) return;
    e.preventDefault(); info(i.dataset.info);
  });
  document.addEventListener("click", (e) => {
    const sc = e.target.closest?.("[data-spscroll]");
    if (sc) { const tr = sc.parentElement.querySelector(".sp-track"); if (tr) tr.scrollLeft += Number(sc.dataset.spscroll) * tr.clientWidth * 0.8; return; }
    const t = e.target.closest?.("[data-claim],[data-collect],[data-open],[data-buy],[data-freebie],[data-return],[data-close],[data-info]"); if (!t) return;
    if (t.dataset.info) return info(t.dataset.info);
    if (t.dataset.close) { const d = t.closest("dialog"); if (d?.classList.contains("ec-modal")) closeModal(d); else d?.close(); return; }
    const from = t.getBoundingClientRect();
    if (t.dataset.claim) return run(async () => { const r = await api("/api/pass/claim", { method: "POST", body: { level: Number(t.dataset.claim) } }); await economy(api); const dr = r.got.find((x) => x.kind === "drop"); if (dr) setTimeout(() => reveal(api, dr.id, rerender), 50); return r; }, (r) => `Level ${r.level}: ${gotHtml(r.got).replace(/<[^>]+>/g, "")}`, from);
    if (t.dataset.collect) return run(async () => claimAll(api));
    if (t.dataset.open) return reveal(api, Number(t.dataset.open), rerender).catch((err) => toast(err.message, true));
    if (t.dataset.buy) return run(async () => { const r = await api("/api/shop/buy", { method: "POST", body: { offer: t.dataset.buy } }); await economy(api); const dr = r.got.find((x) => x.kind === "drop"); if (dr) setTimeout(() => reveal(api, dr.id, rerender), 50); return r; }, (r) => `Bought: ${gotHtml(r.got).replace(/<[^>]+>/g, "")}`, from);
    if (t.dataset.freebie) return run(async () => { const r = await api("/api/shop/freebie", { method: "POST" }); await economy(api); const dr = r.got.find((x) => x.kind === "drop"); if (dr) setTimeout(() => reveal(api, dr.id, rerender), 50); return r; }, (r) => `Freebie: ${gotHtml(r.got).replace(/<[^>]+>/g, "")}`, from);
    if (t.dataset.return) return run(() => api("/api/items/return", { method: "POST", body: { id: Number(t.dataset.return) } }), "Given back to your Bag");
  });
  document.addEventListener("keydown", (e) => { const t = e.target.closest?.("[data-claim]"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); t.click(); } });
  document.addEventListener("submit", (e) => {
    const f = e.target.closest?.("form[data-use]"); if (!f) return; e.preventDefault();
    const fd = Object.fromEntries(new FormData(f)), item = f.dataset.use, it = itemOf(item);
    const body = { item, ...(fd.habitId ? { habitId: Number(fd.habitId) } : {}), ...(fd.amount ? { amount: Number(fd.amount) } : {}), ...(fd.day ? { day: fd.day } : {}) };
    run(() => api("/api/items/use", { method: "POST", body }), () => `${it?.name || item} ${fd.day ? `planned for ${fd.day}` : "used"}`);
  });
}

/** After the Season page is drawn: open the path at the first level to claim (else the next level), and let the mouse wheel
 * scroll it sideways (no visible scrollbar). Runs once per drawn track. */
let SP_LEFT = null;   // where you scrolled the path to: kept when the page redraws itself (cleared on leaving the page)
addEventListener("hashchange", () => { if (!location.hash.startsWith("#/season")) SP_LEFT = null; });
export function afterSeason() {
  const tr = document.querySelector(".sp-track"); if (!tr || tr.dataset.ready) return;
  tr.dataset.ready = "1";
  const at = tr.querySelector(`.sp-node[data-lv="${tr.dataset.first}"]`);
  tr.style.scrollBehavior = "auto";
  if (SP_LEFT != null) tr.scrollLeft = SP_LEFT;
  else if (at) tr.scrollLeft = at.offsetLeft - tr.clientWidth / 2 + at.clientWidth / 2;
  tr.style.scrollBehavior = "";
  tr.addEventListener("scroll", () => { SP_LEFT = tr.scrollLeft; }, { passive: true });
  tr.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); tr.scrollLeft += e.deltaY; } }, { passive: false });
}
