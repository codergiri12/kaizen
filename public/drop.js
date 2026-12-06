// The reward drop (new drop look + animations, Brawl-Stars-like FEEL, our own design): a faceted crystal pod
// with a glowing core and an opening seam, coloured by its rarity (Balance economy.drops.rarities: colour from config, so a
// new rarity is config only). A rarity with look "prism" gets the iridescent finish (kept for a future top rarity).
// Every screen draws drops through dropIcon(); the open sequence lives in economy.js (reveal), styles in home.css (.kd-*).

/** One drop. r = { id, name, color, look? }; size in px; idle: hops and wobbles; rays: light rays + twinkles behind it. */
export function dropIcon(r, size = 40, { idle = size >= 40, rays = false } = {}) {
  const c = r?.color || "#b69cff", prism = r?.look === "prism";
  const dark = `color-mix(in srgb, ${c} 55%, #10162e)`, light = `color-mix(in srgb, ${c} 55%, #ffffff)`;
  return `<span class="kd${idle ? " idle" : ""}${prism ? " prism" : ""}" style="--rc:${c};--kd:${size}px" title="${esc(r?.name || "Drop")} drop">
    ${rays ? `<span class="kd-rays" aria-hidden="true"></span><span class="kd-twinkle" aria-hidden="true"><i></i><i></i><i></i><i></i></span>` : ""}
    <svg class="kd-pod" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
      <ellipse cx="50" cy="95" rx="26" ry="4" fill="rgba(6,10,30,.35)"/>
      <path d="M50 6 88 28v44L50 94 12 72V28Z" style="fill:${dark}" stroke="#10162e" stroke-width="5" stroke-linejoin="round"/>
      <path d="M50 14 80 31v38L50 86 20 69V31Z" style="fill:${c}"/>
      <path d="M50 14 80 31 50 47 20 31Z" style="fill:${light}"/>
      <path d="M20 69 50 86V58Z" style="fill:${dark}" opacity=".55"/>
      <path d="M20 46h60v10H20Z" style="fill:${dark}" stroke="#10162e" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="50" cy="51" r="14" fill="#fff" stroke="#10162e" stroke-width="4"/>
      <circle class="kd-core" cx="50" cy="51" r="9" style="fill:${c}"/>
      <path d="M50 44.5l1.8 4.7 4.7 1.8-4.7 1.8-1.8 4.7-1.8-4.7-4.7-1.8 4.7-1.8Z" fill="#fff"/>
      <path d="M30 24c4-4 9-6 14-7" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none" opacity=".75"/>
    </svg></span>`;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
