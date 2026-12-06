// Multiplier tags: generic. Items carry mods: [{ kind, x }]; the kinds (word, tone, icon, explanation) are DATA
// from the Balance module (src/balance → mods), loaded once into window.KZ_MODS. A new kind = a new data row, no code here.
// Coral = a miss costs more · mint = pays more · grey = pays less. Plain text, never a box; the hover shows the maths.
const TONE = { cost: "#ff7a59", pay: "#2fe3c0", cut: "#b9c3e6" };
// The app's small icon set (names used by the mods data). Unknown names fall back to a plain "×".
const ICONS = {
  hourglass: '<path d="M6 3h12M6 21h12"/><path d="M8 4h8l-4 7.5zM12 12.5l4 7.5H8z" fill="currentColor"/>',
  warning: '<path d="M12 4 3 20h18Z"/><path d="M12 10v4M12 17v.01"/>',
  "double-down": '<path d="M7 4l5 5 5-5M7 11l5 5 5-5M7 18h10"/>',
  skull: '<path d="M12 3a8 8 0 0 0-8 8c0 3 1.5 5 3.5 6v3h9v-3c2-1 3.5-3 3.5-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11" r="1.6" fill="currentColor"/><circle cx="15" cy="11" r="1.6" fill="currentColor"/><path d="M10 20v-2M14 20v-2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  star: '<path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.6 6.7 19.4l1.2-6L3.4 9.3l6-.7Z"/>',
  "arrow-down": '<path d="M12 4v13M6 12l6 6 6-6"/>',
  "arrow-up": '<path d="M12 20V7M6 12l6-6 6 6"/>',
  times: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const kinds = () => window.KZ_MODS || {};
// A letter badge's letter must read on its box: white on a dark box, navy on a light one (luminance of the #rrggbb colour).
const dark = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "")); if (!m) return false; const n = parseInt(m[1], 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 128; };
const info = (kind) => kinds()[kind] || { word: kind, tone: "cost", icon: "times", show: "x", what: kind };
export const modIcon = (kind, size = 14, col) => { const k = info(kind); col = col || TONE[k.tone] || TONE.cost;
  // A letter badge instead of a drawing (data: mods.<kind>.letter, e.g. "E" for events —).
  if (k.letter) return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="6" fill="${col}"/><text x="12" y="17.6" text-anchor="middle" font-size="16" font-weight="900" font-family="system-ui,sans-serif" fill="${dark(col) ? "#ffffff" : "#0d1f5c"}">${String(k.letter).slice(0, 2)}</text></svg>`;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${col}" color="${col}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k.icon] || ICONS.times}</svg>`; };
const value = (k, x) => (k.show === "pct" ? `${Math.round(x * 100)}%` : `×${Number(Number(x).toFixed(2))}`);
/** One tag: icon + number (the player chose "E"). The key line at the top of the section names the icons; hover shows the maths. */
export function modTag(m, { short = false, maths = "" } = {}) {
  const k = info(m.kind), col = TONE[k.tone] || TONE.cost, tip = `${m.why || k.what}${maths ? ` ${maths}` : ""}`;
  return `<em class="mod" style="color:${col}" title="${tip.replace(/"/g, "&quot;")}">${modIcon(m.kind, short ? 13 : 14, col)}<b>${value(k, m.x)}</b></em>`;
}
/** All tags on an item; for a miss the hover adds "→ −20 instead of −13".
 *  combine: mods of the same tone become one tag, icons side by side + the total (⧗⚠×3), for very tight places. */
export function modTags(item, { short = false, combine = false } = {}) {
  const mods = item?.mods || [], maths = item?.base != null && item?.amount != null && item.base !== item.amount ? `→ −${Math.abs(item.amount)} instead of −${Math.abs(item.base)}` : "";
  if (!combine || mods.length < 2) return mods.map((m) => modTag(m, { short, maths })).join("");
  const by = {};
  for (const m of mods) (by[info(m.kind).tone] ||= []).push(m);
  return Object.entries(by).map(([tone, ms]) => {
    if (ms.length === 1) return modTag(ms[0], { short, maths });
    const col = TONE[tone] || TONE.cost, total = ms.reduce((a, m) => a * m.x, 1);
    const tip = `${ms.map((m) => `${info(m.kind).key || info(m.kind).word} ×${m.x}`).join(" · ")} = ×${Number(total.toFixed(2))}${maths ? ` ${maths}` : ""}`;
    return `<em class="mod" style="color:${col}" title="${tip.replace(/"/g, "&quot;")}">${ms.map((m) => modIcon(m.kind, 13, col)).join("")}<b>×${Number(total.toFixed(2))}</b></em>`;
  }).join("");
}
/** The key line for the top of a section: only the kinds present, icon + a few words (data: Balance → mods.*.key). */
export function modLegend(list) {
  const ks = [...new Set((list || []).map((m) => m.kind || m))]; if (!ks.length) return "";
  return `<p class="small muted mod-legend" style="margin:0">${ks.map((kd) => `<span title="${info(kd).what.replace(/"/g, "&quot;")}">${modIcon(kd, 13)} ${info(kd).key || info(kd).word}</span>`).join(" · ")}</p>`;
}
