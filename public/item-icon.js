// ONE way to draw an item, on every page ("why are you not keeping the icon colors consistent across the pages?").
// The item's own drawing (config `svg`) and its tier look (config `look`, colour resolved by the server as look.color) give the
// same picture in the Shop, Bag, Season pass, Guide, Quests, pop-ups and flying rewards. No page draws an item any other way.
import { S, ICO, ICON_OF } from "/home.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** The item's tier look: { tier 0–3, color } or null. `rarityColor(id)` is a fallback for an older server without look.color. */
export const lookOf = (it, rarityColor = () => null) => it?.look ? { tier: Math.max(0, Math.min(3, Number(it.look.tier) || 0)), color: it.look.color || rarityColor(it.look.rarity) || "#b69cff" } : null;
/** Just the drawing (tinted for its tier), for small inline spots. */
export function itemSvg(it, s = 20, rarityColor) {
  const lk = lookOf(it, rarityColor);
  let svg = S((typeof it === "string" ? ICON_OF[it] : it?.svg || ICON_OF[it?.icon]) || ICO.drop, s);
  if (lk) svg = svg.replace(/fill="#[0-9a-fA-F]{3,8}"/, `fill="${lk.color}"`);
  return svg;
}
/** The full picture: drawing + tier frame, pips and glow (CSS) + the ×n tag of a multiplying item. */
export function itemIcon(it, s = 34, rarityColor) {
  const lk = lookOf(it, rarityColor), svg = itemSvg(it, s, rarityColor);
  const tag = it?.x ? `<b class="ec-xb" style="font-size:${Math.max(9, Math.round(s * 0.26))}px">×${it.x}</b>` : "";
  const pips = lk?.tier ? `<i class="ec-pips" title="Tier ${lk.tier}">${"<b></b>".repeat(lk.tier)}</i>` : "";
  return `<span class="ec-pic${lk ? ` tiered t${lk.tier}` : ""}"${lk ? ` style="--tc:${esc(lk.color)}"` : ""}>${svg}${pips}${tag}</span>`;
}
