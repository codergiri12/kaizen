// Discipline Power badges: Kaizen's own design ("like a prestige system, with their own icons", for Power).
// One badge per Power level (Novice 1 … Grandmaster 6). Round medallion (never a shield or gem, so it can't be confused
// with a rank emblem); inside, a plant that grows with the level (seed → sprout → sapling → tree → blooming tree → ancient
// tree). The frame gets richer each level: studs, rosette, laurel, ribbon, crown + rays. Colours: src/defaults.json → power.badges.
const OUT = "#10162e";
let uid = 0;
const ring = (n, r, f) => Array.from({ length: n }, (_, i) => { const a = (Math.PI * 2 * i) / n - Math.PI / 2; return f(60 + r * Math.cos(a), 62 + r * Math.sin(a), a); }).join("");
const STAR = (cx, cy, R, r, n) => { let d = ""; for (let i = 0; i < n * 2; i++) { const a = (Math.PI * i) / n - Math.PI / 2, rr = i % 2 ? r : R; d += `${i ? "L" : "M"}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)} `; } return d + "Z"; };
const LEAF = (x, y, len, ang, fill) => `<path d="M0 0 C${len * 0.35} ${-len * 0.32} ${len * 0.8} ${-len * 0.28} ${len} 0 C${len * 0.8} ${len * 0.28} ${len * 0.35} ${len * 0.32} 0 0 Z" transform="translate(${x} ${y}) rotate(${ang})" fill="${fill}" stroke="${OUT}" stroke-width="2.2" stroke-linejoin="round"/>`;

/** The plant for a stage 1..6 (stage = min(level, 6)), drawn in the coin's centre. */
function plant(stage, leaf, glow) {
  const soil = `<path d="M38 88 C46 82 74 82 82 88 Z" fill="#6b3f1f" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>`;
  if (stage <= 1) return soil + `<ellipse cx="60" cy="78" rx="9" ry="7" fill="#d9a066" stroke="${OUT}" stroke-width="2.5"/><path d="M56 76 C59 73 62 73 64 76" fill="none" stroke="${OUT}" stroke-width="2" stroke-linecap="round"/>`;
  const stem = (top, w = 3.5) => `<path d="M60 86 C60 ${top + 18} 59 ${top + 8} 60 ${top}" fill="none" stroke="${OUT}" stroke-width="${w + 3}" stroke-linecap="round"/><path d="M60 86 C60 ${top + 18} 59 ${top + 8} 60 ${top}" fill="none" stroke="#5fd068" stroke-width="${w}" stroke-linecap="round"/>`;
  if (stage === 2) return soil + stem(62) + LEAF(60, 66, 16, -150, leaf) + LEAF(60, 64, 16, -30, leaf);
  if (stage === 3) return soil + stem(44) + LEAF(60, 72, 14, -155, leaf) + LEAF(60, 66, 15, -25, leaf) + LEAF(60, 56, 15, -150, leaf) + LEAF(60, 50, 14, -35, leaf) + LEAF(60, 46, 11, -90, leaf);
  const trunk = (w) => `<path d="M${60 - w} 87 C${60 - w / 2} 76 ${60 - w / 2} 66 ${60 - w / 3} 58 L${60 + w / 3} 58 C${60 + w / 2} 66 ${60 + w / 2} 76 ${60 + w} 87 Z" fill="#8a5428" stroke="${OUT}" stroke-width="2.5" stroke-linejoin="round"/>`;
  const crown = (r) => `<path d="M${60 - r} 54 C${60 - r - 4} 40 ${60 - r / 2} ${28 - r / 6} 60 ${30 - r / 4} C${60 + r / 2} ${28 - r / 6} ${60 + r + 4} 40 ${60 + r} 54 C${60 + r - 2} 64 ${60 - r + 2} 64 ${60 - r} 54 Z" fill="${leaf}" stroke="${OUT}" stroke-width="2.8" stroke-linejoin="round"/>
    <path d="M${60 - r + 6} 44 C${60 - r / 2} 34 ${60 - 4} 32 60 33" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3" stroke-linecap="round"/>`;
  if (stage === 4) return soil + trunk(6) + crown(20);
  const blossoms = (pts, c) => pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.6" fill="${c}" stroke="${OUT}" stroke-width="1.6"/>`).join("");
  if (stage === 5) return soil + trunk(7) + crown(23) + blossoms([[48, 44], [62, 37], [72, 48], [55, 52], [68, 41]], "#ff8fd0");
  return `<circle cx="60" cy="48" r="30" fill="${glow}" opacity=".55" style="filter:blur(6px)"/>` + soil + trunk(8) + crown(26)
    + blossoms([[45, 46], [58, 34], [74, 44], [52, 54], [67, 54], [62, 44]], "#ffe066");
}

/**
 * powerBadge(level, { name, colors: [hi, mid, lo], label }, size) → SVG string. `label` (e.g. the Power number) goes in the
 * tag at the bottom; default is the level. Stage = min(level, 6).
 */
export function powerBadge(level, p = {}, size = 96) {
  const [hi, mid, lo] = p.colors || ["#d8fff2", "#3ccfa6", "#11735a"], id = `pb${++uid}`, s = Math.max(1, Math.min(6, level));
  const defs = `<defs><linearGradient id="${id}g" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".5" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
    <radialGradient id="${id}i" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></radialGradient>
    <linearGradient id="${id}n" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="${hi}"/><stop offset="1" stop-color="${mid}"/></linearGradient>
    <linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6b0"/><stop offset=".5" stop-color="#ffc61a"/><stop offset="1" stop-color="#b36b00"/></linearGradient></defs>`;
  let back = "", front = "";
  if (s >= 6) back += `<path d="${STAR(60, 62, 62, 44, 16)}" fill="url(#${id}a)" stroke="${OUT}" stroke-width="3.5" stroke-linejoin="round"/>`;
  if (s >= 3) back += `<path d="${STAR(60, 62, 52, 45, 12)}" fill="url(#${id}g)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/>`;
  if (s >= 4) { // laurel: leaves along both lower sides, pointing up the rim
    const n = s >= 5 ? 5 : 4, R = 50, fill = s >= 6 ? `url(#${id}a)` : "#79e05a";
    const leaves = (dir) => Array.from({ length: n }, (_, i) => { const t = Math.PI * (0.92 - i * 0.14), x = 60 + dir * R * Math.sin(t), y = 62 - R * Math.cos(t);
      const ang = (Math.atan2(-Math.sin(t), -dir * Math.cos(t)) * 180) / Math.PI; return LEAF(x, y, 19, ang, fill); }).join("");
    back += leaves(1) + leaves(-1);
  }
  const coin = `<circle cx="60" cy="62" r="40" fill="url(#${id}g)" stroke="${OUT}" stroke-width="5"/><circle cx="60" cy="62" r="31" fill="url(#${id}i)" stroke="${OUT}" stroke-width="3"/>
    <path d="M30 46 C38 30 56 24 72 26 C58 32 44 40 36 54 Z" fill="rgba(255,255,255,.42)"/>`;
  const studs = s >= 2 ? ring(s >= 5 ? 12 : 8, 35.5, (x, y) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.3" fill="${hi}" stroke="${OUT}" stroke-width="1.4"/>`) : "";
  if (s >= 6) front += `<path d="M38 26 L42 4 L52 16 L60 0 L68 16 L78 4 L82 26 Z" fill="url(#${id}a)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/><circle cx="60" cy="10" r="3.5" fill="#ff4fd8" stroke="${OUT}" stroke-width="1.5"/>`;
  // The number (Power, or the level) sits big across the base, filled in the badge colour with a thick dark outline,
  // like the rank emblems' division numerals ("show it big like the ranked one").
  const label = String(p.label ?? level), fs = label.length > 2 ? 40 : 48;
  const num = `<text x="60" y="128" text-anchor="middle" style="font-family:var(--head)" font-weight="700" font-size="${fs}" fill="url(#${id}n)" stroke="${OUT}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${label}</text>`;
  const tag = "";
  return `<svg class="pb" viewBox="-4 -6 128 140" width="${size}" height="${size}" role="img" aria-label="${p.name ? `${p.name} · ` : ""}level ${level}${p.label != null ? ` · ${p.label}` : ""}">${defs}${back}${coin}${studs}${plant(s, s >= 6 ? "#7be86a" : "#64d86a", hi)}${front}${tag}${num}</svg>`;
}
