// Collected rewards fly to their own counter ("coins are going into the coins thing, gems into gems, shield into
// that"). Generic: a reward is a key ("cur:<id>" or "item:<id>") + an amount; its target is whatever element on screen carries
// data-fly="<key>" (Home's top chips, the page-header chips, a Bag card). An item with no counter of its own flies to
// data-fly="bag". No target on screen → no flight. Counters: every element under data-fly="<key>" with [data-n] (its TRUE
// value, from the server) shows true − what is still in the air for that key, so it counts up as pieces land; one shared tally
// per key, so overlapping runs never fight, and a page redraw mid-flight is repainted at once.
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (n) => Number(n || 0).toLocaleString("en-IN");
const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth; };
const sel = (k) => `[data-fly="${CSS.escape(k)}"]`;

export function flyTarget(key) {
  const pick = (k) => [...document.querySelectorAll(sel(k))].find(seen);
  return pick(key) || (key.startsWith("item:") ? pick("bag") : null);
}

// ---------- counters: true value − still in the air ----------
const AIR = new Map();   // key → amount still flying
let watch = null;        // repaints counters if the page redraws while something is in the air
function paint(key) {
  const air = AIR.get(key) || 0;
  for (const t of document.querySelectorAll(sel(key))) {
    for (const el of [t, ...t.querySelectorAll("[data-n]")].filter((e) => e.dataset.n != null)) {
      const txt = `${fmt(Math.max(0, (Number(el.dataset.n) || 0) - air))}${el.dataset.u || ""}`;
      if (el.textContent !== txt) el.textContent = txt;   // only on change: the watcher must not loop on its own writes
    }
  }
}
function hold(key, n) {
  AIR.set(key, (AIR.get(key) || 0) + n);
  if (!watch) { watch = new MutationObserver(() => { for (const k of AIR.keys()) paint(k); }); watch.observe(document.body, { childList: true, subtree: true }); }
  paint(key);
}
function land(key, n) {
  const left = (AIR.get(key) || 0) - n; if (left > 0) AIR.set(key, left); else AIR.delete(key);
  paint(key);
  if (!AIR.size && watch) { watch.disconnect(); watch = null; }
}

/** Server "got" rows → flights ({ key, n, html }). Drops are skipped: a drop opens in its own reveal, and its prize flies then.
 * `norm` reads old record shapes; `pic(row)` is the icon to fly. */
export function flightsOf(got = [], norm = (g) => g, pic = () => "") {
  const out = [];
  for (const g0 of got) {
    const g = norm(g0); if (!g) continue;
    if (g.kind === "currency" || g.kind === "item") out.push({ key: `${g.kind === "currency" ? "cur" : "item"}:${g.id}`, n: Number(g.n) || 0, html: pic(g) });
    if (g.overflow?.amount) out.push({ key: `cur:${g.overflow.cur}`, n: Number(g.overflow.amount) || 0, html: pic({ kind: "currency", id: g.overflow.cur }) });
  }
  return out.filter((f) => f.n > 0);
}

/** Flights read off a pop-up before it closes: every [data-k] element (one reward each, data-n = amount) flies from where it is. */
export function flightsIn(root) {
  return [...(root?.querySelectorAll("[data-k]") || [])].map((el) => ({ key: el.dataset.k, n: Number(el.dataset.n) || 0, html: (el.querySelector(".ec-pic") || el).outerHTML, from: el.getBoundingClientRect() })).filter((f) => f.n > 0);
}

/** Play the flights, one reward after another (currencies as a small burst of copies, items as one). `from` = a DOMRect for
 * flights without their own. The counters' [data-n] must already hold the new totals (the page was redrawn after the save). */
export async function fly(flights, from) {
  if (calm()) return;   // reduced motion: the counters already show the new totals
  const byKey = new Map();   // same target twice (coins from two levels) → one flight with the sum
  for (const f of flights || []) { const o = byKey.get(f.key); if (o) o.n += f.n; else byKey.set(f.key, { ...f }); }
  const list = [...byKey.values()].map((f) => ({ ...f, from: f.from || from })).filter((f) => f.from && flyTarget(f.key));
  for (const f of list) hold(f.key, f.n);   // every counter drops back to its old value first
  const runs = [];
  for (const f of list) { runs.push(one(f)); await sleep(260); }
  await Promise.all(runs);
}

async function one(f) {
  const to = flyTarget(f.key);   // found NOW: the page may have been redrawn since the run started
  if (!to) { land(f.key, f.n); return; }
  const copies = f.key.startsWith("cur:") ? Math.min(6, Math.max(3, Math.round(Math.log10(f.n + 1) * 2))) : 1;
  const a = f.from, b = to.getBoundingClientRect();
  const sx = a.left + a.width / 2, sy = a.top + a.height / 2, tx = b.left + Math.min(b.width, b.height) / 2 + 4, ty = b.top + b.height / 2;
  let given = 0;
  const pieces = [];
  for (let i = 0; i < copies; i++) {
    const share = Math.round((f.n * (i + 1)) / copies) - Math.round((f.n * i) / copies);
    const el = document.createElement("div"); el.className = "fly-bit"; el.innerHTML = f.html;
    Object.assign(el.style, { left: `${sx}px`, top: `${sy}px` }); document.body.appendChild(el);
    const ang = (i / copies) * Math.PI * 2 + Math.random() * 0.6, r = copies > 1 ? 26 + Math.random() * 18 : 0;
    const bx = Math.cos(ang) * r, by = Math.sin(ang) * r - (copies > 1 ? 0 : 18);
    const anim = el.animate([
      { transform: "translate(-50%,-50%) scale(.3)", opacity: 0 },
      { transform: `translate(calc(-50% + ${bx}px), calc(-50% + ${by}px)) scale(1)`, opacity: 1, offset: 0.22, easing: "cubic-bezier(.5,0,.45,1)" },
      { transform: `translate(calc(-50% + ${tx - sx}px), calc(-50% + ${ty - sy}px)) scale(.55)`, opacity: 0.95 },
    ], { duration: 820, delay: i * 70, fill: "forwards" });
    // Cancelled or finished, the piece always goes and its share always lands (no stuck pieces, no stuck counters).
    pieces.push(anim.finished.catch(() => {}).finally(() => { el.remove(); given += share; land(f.key, share); flyTarget(f.key)?.animate([{ transform: "scale(1)" }, { transform: "scale(1.14)" }, { transform: "scale(1)" }], { duration: 220, easing: "ease-out" }); }));
  }
  await Promise.all(pieces);
  if (given < f.n) land(f.key, f.n - given);
}
