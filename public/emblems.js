// Kaizen rank emblems — original designs (chunky, glossy, gem-like). One shape family per tier.
const OUT = "#10162e";
const PAL = {
  Bronze: ["#ffd2a8", "#d0874b", "#7a4220"], Silver: ["#ffffff", "#c3ccd9", "#6d7a90"], Gold: ["#fff3a6", "#ffc61a", "#b36b00"],
  Diamond: ["#e6fbff", "#4fd2ff", "#1268b3"], Mythic: ["#f3dcff", "#b45cff", "#5a1fa8"], Legendary: ["#ffd1c4", "#ff4d3d", "#8f1414"],
  Masters: ["#efffc4", "#79e02a", "#1d6a10"], Pro: ["#ffffff", "#ffe066", "#ff4fd8"],
};
const SHIELD = "M60 14 L102 27 V62 C102 91 84 110 60 121 C36 110 18 91 18 62 V27 Z";
const SPIKED = "M60 12 L98 24 L110 40 L100 52 V64 C100 92 83 110 60 121 C37 110 20 92 20 64 V52 L10 40 L22 24 Z";
const CROWN = "M28 32 L32 -4 L46 14 L60 -10 L74 14 L88 -4 L92 32 Z";
const GEM = "M60 6 L108 46 L60 122 L12 46 Z";
const HEX = "M60 10 L102 34 V84 L60 108 L18 84 V34 Z";
const WING_L = "M28 38 C8 24 -14 34 -12 56 C-4 50 4 50 10 54 C-8 62 -8 80 2 90 C8 80 16 76 22 80 C12 88 14 102 22 106 C26 96 30 90 30 84 Z";
const WING_R = "M92 38 C112 24 134 34 132 56 C124 50 116 50 110 54 C128 62 128 80 118 90 C112 80 104 76 98 80 C108 88 106 102 98 106 C94 96 90 90 90 84 Z";
const STAR = (cx, cy, R, r, n = 8) => { let d = ""; for (let i = 0; i < n * 2; i++) { const a = (Math.PI * i) / n - Math.PI / 2, rr = i % 2 ? r : R; d += `${i ? "L" : "M"}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)} `; } return d + "Z"; };
let uid = 0;
// Tier art you supply yourself (~/.kaizen/emblems/<tier>.png); loaded once at startup by app.js.
export const CUSTOM = {};
export function setCustomEmblems(map) { Object.assign(CUSTOM, map || {}); }

export function emblem(tier, div = "", size = 120, { dim = false } = {}) {
  const [hi, mid, lo] = PAL[tier] || PAL.Bronze;
  const id = `em${++uid}`;
  const grad = `<linearGradient id="${id}g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".45" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
    <linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${mid}"/></linearGradient>
    <linearGradient id="${id}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".5" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>`;
  const body = (d) => `<path d="${d}" fill="url(#${id}g)" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`;
  const inner = (d) => `<path d="${d}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3" stroke-linejoin="round" transform="translate(60 64) scale(.78) translate(-60 -64)"/>`;
  const chevrons = (n, y = 64, c = OUT) => Array.from({ length: n }, (_, i) => `<path d="M42 ${y + 8 - i * 13} L60 ${y - 6 - i * 13} L78 ${y + 8 - i * 13}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  const shine = `<path d="M34 30 C46 22 62 20 76 24 C64 30 50 40 40 54 Z" fill="rgba(255,255,255,.45)"/>`;
  let art = "";
  const own = CUSTOM[String(tier).toLowerCase()];
  if (own) art = `<image href="${own}" x="-6" y="-8" width="132" height="124" preserveAspectRatio="xMidYMid meet"/>`;
  else switch (tier) {
    case "Bronze": art = body(SHIELD) + inner(SHIELD) + shine + chevrons(1, 70); break;
    case "Silver": art = body(SPIKED) + inner(SHIELD) + shine + chevrons(2, 74); break;
    case "Gold": art = `<path d="${CROWN}" fill="url(#${id}w)" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>` + body(SHIELD) + inner(SHIELD) + shine + chevrons(3, 82); break;
    case "Diamond": art = body(GEM) + `<path d="M12 46 H108 M36 46 L60 6 L84 46 M36 46 L60 122 L84 46" fill="none" stroke="rgba(16,22,46,.55)" stroke-width="3" stroke-linejoin="round"/>` + `<path d="M36 46 L60 6 L48 46 Z" fill="rgba(255,255,255,.55)"/><path d="M60 6 L84 46 H72 Z" fill="rgba(255,255,255,.25)"/>`; break;
    case "Mythic": art = `<path d="${STAR(60, 62, 60, 36)}" fill="url(#${id}w)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round" opacity=".95"/>` + body(HEX) + inner(HEX) + shine + `<path d="${STAR(60, 60, 20, 9, 4)}" fill="#fff" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/>`; break;
    case "Legendary": art = `<path d="${WING_L}" fill="url(#${id}w)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/><path d="${WING_R}" fill="url(#${id}w)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/>` + body(SHIELD) + inner(SHIELD) + shine + chevrons(3, 82, "#fff"); break;
    case "Masters": {
      // Original horned war-mask: one fused spiky silhouette, dark face, glowing slanted eyes, fangs, neon aura.
      const MASK = "M60 -6 L66 12 L74 2 L78 18 C92 14 104 2 112 -8 C112 14 104 28 94 36 L102 50 L92 58 C92 80 78 98 60 108 C42 98 28 80 28 58 L18 50 L26 36 C16 28 8 14 8 -8 C16 2 28 14 42 18 L46 2 L54 12 Z";
      const FACE = "M60 30 C72 30 84 36 86 48 L82 62 C80 78 70 90 60 96 C50 90 40 78 38 62 L34 48 C36 36 48 30 60 30 Z";
      art = `<path d="${MASK}" fill="#9dff3a" opacity=".45" transform="translate(60 52) scale(1.12) translate(-60 -52)" style="filter:blur(5px)"/>
        <path d="${MASK}" fill="url(#${id}g)" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>
        <path d="M14 -2 C20 8 30 16 42 20 L40 26 C30 22 20 12 14 -2 Z M60 -2 L64 12 L58 14 Z" fill="rgba(255,255,255,.5)"/>
        <path d="${FACE}" fill="#0b2410" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>
        <g class="em-glow" style="filter:drop-shadow(0 0 4px #b6ff4a)">
          <path d="M39 50 L56 59 L53 66 L42 61 Z" fill="#c6ff2e"/><path d="M81 50 L64 59 L67 66 L78 61 Z" fill="#c6ff2e"/>
          <path d="M60 35 L64 41 L60 47 L56 41 Z" fill="#eaffb0"/>
        </g>
        <path d="M50 78 L54 86 L58 79 L62 79 L66 86 L70 78" fill="none" stroke="#9dff3a" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
      break;
    }
    default: art = `<path d="${STAR(60, 62, 62, 40, 12)}" fill="url(#${id}g)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/><circle cx="60" cy="62" r="30" fill="url(#${id}w)" stroke="${OUT}" stroke-width="5"/><path d="${STAR(60, 62, 20, 9, 5)}" fill="#ff4fd8" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/>`;
  }
  // Division as big I-beam numerals overlapping the base (Brawl Stars style): outlines first, fills on top, so serifs merge.
  const n = { I: 1, II: 2, III: 3 }[div] || 0;
  const beam = (cx, y, h = 38) => `M${cx - 9} ${y} H${cx + 9} V${y + 7} H${cx + 4.5} V${y + h - 7} H${cx + 9} V${y + h} H${cx - 9} V${y + h - 7} H${cx - 4.5} V${y + 7} H${cx - 9} Z`;
  const xs = Array.from({ length: n }, (_, i) => 60 + (i - (n - 1) / 2) * 21);
  const ribbon = n ? `<g>${xs.map((x) => `<path d="${beam(x, 96)}" fill="${OUT}" stroke="${OUT}" stroke-width="9" stroke-linejoin="round"/>`).join("")}
    ${xs.map((x) => `<path d="${beam(x, 96)}" fill="url(#${id}d)"/><path d="M${x - 7} 98 H${x + 7} V101 H${x - 7} Z" fill="rgba(255,255,255,.7)"/>`).join("")}</g>` : "";
  return `<svg width="${size}" height="${Math.round(size * 1.12)}" viewBox="-18 -14 156 160" role="img" aria-label="${tier}${div ? " " + div : ""}" style="${dim ? "filter:grayscale(.8) brightness(.7)" : ""};overflow:visible"><defs>${grad}</defs>${art}${ribbon}</svg>`;
}

// Tier reward chest. state: "claimed" (open, glowing, check) | "next" (closed, gold lock) | "locked" (grey, padlock)
export function chest(tier, state = "locked", size = 76) {
  const [hi, mid, lo] = PAL[tier] || PAL.Bronze;
  const id = `ch${++uid}`;
  const open = state === "claimed";
  const lid = open
    ? `<g transform="translate(0 -14) rotate(-14 8 30)"><path d="M6 32 V22 C6 6 74 6 74 22 V32 Z" fill="url(#${id}l)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/><rect x="18" y="12" width="8" height="20" fill="#ffd75e" stroke="${OUT}" stroke-width="2.5"/><rect x="54" y="12" width="8" height="20" fill="#ffd75e" stroke="${OUT}" stroke-width="2.5"/></g>`
    : `<path d="M6 34 V22 C6 6 74 6 74 22 V34 Z" fill="url(#${id}l)" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/><rect x="18" y="10" width="8" height="24" fill="#ffd75e" stroke="${OUT}" stroke-width="2.5"/><rect x="54" y="10" width="8" height="24" fill="#ffd75e" stroke="${OUT}" stroke-width="2.5"/>
       <path d="M14 16 C24 9 40 8 52 10" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="3" stroke-linecap="round"/>`;
  const glow = open ? `<ellipse cx="40" cy="32" rx="34" ry="14" fill="#fff6b0" opacity=".85"/><path d="M40 0 L44 18 L40 14 L36 18 Z M18 6 L28 22 L22 20 Z M62 6 L58 20 L52 22 Z" fill="#fff6b0"/>` : "";
  const lock = state === "locked"
    ? `<g transform="translate(29 30)"><path d="M5 9 V6 a6 6 0 0 1 12 0 V9" fill="none" stroke="${OUT}" stroke-width="3.5"/><rect x="1" y="9" width="20" height="16" rx="4" fill="#cfd6e2" stroke="${OUT}" stroke-width="3"/></g>`
    : open ? "" : `<rect x="32" y="28" width="16" height="18" rx="4" fill="#ffe680" stroke="${OUT}" stroke-width="3"/><circle cx="40" cy="36" r="2.6" fill="${OUT}"/><path d="M40 37 V42" stroke="${OUT}" stroke-width="2.6" stroke-linecap="round"/>`;
  const check = open ? `<g transform="translate(56 40)"><circle r="11" fill="#2fe3c0" stroke="${OUT}" stroke-width="3"/><path d="M-5 0 L-1 4 L6 -4" fill="none" stroke="${OUT}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>` : "";
  return `<svg width="${size}" height="${Math.round(size * 0.9)}" viewBox="-4 -16 88 92" role="img" aria-label="${tier} reward ${state}" style="overflow:visible;${state === "locked" ? "filter:grayscale(.85) brightness(.75)" : ""}">
    <defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient>
    <linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs>
    ${glow}
    <rect x="6" y="32" width="68" height="34" rx="6" fill="url(#${id}b)" stroke="${OUT}" stroke-width="4"/>
    <rect x="18" y="32" width="8" height="34" fill="#ffd75e" stroke="${OUT}" stroke-width="2.5"/><rect x="54" y="32" width="8" height="34" fill="#ffd75e" stroke="${OUT}" stroke-width="2.5"/>
    ${lid}${lock}${check}</svg>`;
}

// Achievement medals. One FAMILY per Discipline, same 5-step escalation everywhere:
// common plain · rare + ornaments · epic + crown/cut/jewel · legendary + wings/rays, gold glow · ascended prismatic + spinning halo.
// Never dimmed; unearned medals get a small lock badge. A new Discipline gets its own family built the same way.
export const RARITY = {
  common: { name: "Common", c: ["#ffffff", "#c9d3e3", "#6f7d94"] }, rare: { name: "Rare", c: ["#d6ecff", "#4fa8ff", "#1c5fb8"] },
  epic: { name: "Epic", c: ["#f3dcff", "#b45cff", "#5a1fa8"] }, legendary: { name: "Legendary", c: ["#fff3c2", "#ffb020", "#b35a00"] },
  ascended: { name: "Ascended", c: ["#ffffff", "#7ff7ff", "#d14cff"] },
};
export const RARITY_TEXT = { common: "#ffffff", rare: "#a9d6ff", epic: "#e2bdff", legendary: "#ffd36b", ascended: "#a8fbff" };
export const FAMILY = { ranked: "crest", focus: "gem", learning: "trophy" };   // a module may set its own: manifest ui.medal.family
const RORDER = ["common", "rare", "epic", "legendary", "ascended"];
const mgrad = (id, k) => { const [a, b, c] = RARITY[k].c; return `<linearGradient id="${id}" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`; };
const mprism = (id) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ff7ff"/><stop offset=".35" stop-color="#ffffff"/><stop offset=".65" stop-color="#ff9df0"/><stop offset="1" stop-color="#b45cff"/></linearGradient>`;
const mstar = (cx, cy, R1, r1, k = 5, rot = -90) => { let d = ""; for (let i = 0; i < k * 2; i++) { const a = ((rot + (180 / k) * i) * Math.PI) / 180, rr = i % 2 ? r1 : R1; d += `${i ? "L" : "M"}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)} `; } return d + "Z"; };
const MGLYPH = {
  ranked: (y) => `<path d="M46 ${y + 4} L60 ${y - 8} L74 ${y + 4} M46 ${y + 16} L60 ${y + 4} L74 ${y + 16}" fill="none" stroke="${OUT}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  focus: (y) => `<circle cx="60" cy="${y}" r="13" fill="none" stroke="${OUT}" stroke-width="5"/><circle cx="60" cy="${y}" r="4.5" fill="${OUT}"/>`,
  learning: (y) => `<path d="M42 ${y - 6} L60 ${y - 14} L78 ${y - 6} L60 ${y + 2} Z M48 ${y - 2} V${y + 8} C54 ${y + 13} 66 ${y + 13} 72 ${y + 8} V${y - 2}" fill="none" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`,
};
const mshine = `<path d="M38 36 C48 26 62 23 74 26 C62 32 52 40 45 52 Z" fill="rgba(255,255,255,.5)"/>`;
const halo = (p, cy = 60) => `<g class="md-spin" style="transform-origin:60px ${cy}px"><circle cx="60" cy="${cy}" r="62" fill="none" stroke="url(#${p})" stroke-width="5" stroke-dasharray="14 10"/></g>`;
const sparkles = `<path d="${mstar(8, 10, 8, 3, 4)}" fill="#fff"/><path d="${mstar(112, 18, 7, 2.5, 4)}" fill="#fff"/><path d="${mstar(108, 104, 6, 2, 4)}" fill="#fff"/>`;

function crest(k, g, p, glyph) {
  const fill = k === "ascended" ? `url(#${p})` : `url(#${g})`, mid = RARITY[k].c[1];
  const shield = `<path d="M60 18 L94 30 V60 C94 84 80 100 60 110 C40 100 26 84 26 60 V30 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`;
  const wings = `<path d="M30 46 C10 34 -6 46 -4 66 C4 60 12 60 18 64 C2 72 4 88 14 96 C20 86 26 84 32 88 Z" fill="${fill}" stroke="${OUT}" stroke-width="4"/><path d="M90 46 C110 34 126 46 124 66 C116 60 108 60 102 64 C118 72 116 88 106 96 C100 86 94 84 88 88 Z" fill="${fill}" stroke="${OUT}" stroke-width="4"/>`;
  const crown = `<path d="M38 22 L42 0 L52 14 L60 -4 L68 14 L78 0 L82 22 Z" fill="#ffe680" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/>`;
  const gems = `<path d="M10 44 L20 32 L30 44 L20 56 Z" fill="${mid}" stroke="${OUT}" stroke-width="3.5" stroke-linejoin="round"/><path d="M90 44 L100 32 L110 44 L100 56 Z" fill="${mid}" stroke="${OUT}" stroke-width="3.5" stroke-linejoin="round"/>`;
  const parts = { common: shield, rare: gems + shield, epic: gems + crown + shield, legendary: wings + crown + shield, ascended: halo(p) + sparkles + wings + crown + shield };
  return parts[k] + mshine + glyph(62);
}
function gem(k, g, p, glyph) {
  const fill = k === "ascended" ? `url(#${p})` : `url(#${g})`;
  const shapes = {
    common: `<path d="M38 22 H82 L100 46 L60 104 L20 46 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><path d="M20 46 H100 M38 22 L48 46 L60 104 L72 46 L82 22 M48 46 L60 22 L72 46" fill="none" stroke="rgba(16,22,46,.35)" stroke-width="3" stroke-linejoin="round"/>`,
    rare: `<path d="M60 14 L100 40 L100 80 L60 106 L20 80 L20 40 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><path d="M20 40 L60 58 L100 40 M60 58 V106" fill="none" stroke="rgba(16,22,46,.35)" stroke-width="3"/>`,
    epic: `<path d="M60 8 L104 44 L60 112 L16 44 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><path d="M16 44 H104 M38 44 L60 8 L82 44 M38 44 L60 112 L82 44" fill="none" stroke="rgba(16,22,46,.4)" stroke-width="3"/>`,
    legendary: `<path d="${mstar(60, 60, 58, 40, 12)}" fill="#ffe680" stroke="${OUT}" stroke-width="3"/><path d="M60 14 L100 44 L84 100 H36 L20 44 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><path d="M20 44 H100 M40 44 L60 14 L80 44 L60 100 L40 44" fill="none" stroke="rgba(16,22,46,.35)" stroke-width="3"/>`,
    ascended: `<g class="md-spin" style="transform-origin:60px 60px"><path d="${mstar(60, 60, 64, 44, 16)}" fill="url(#${p})" opacity=".85"/></g>${sparkles}<path d="M60 4 L92 30 L84 96 L60 116 L36 96 L28 30 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><path d="M28 30 L60 48 L92 30 M60 48 V116 M36 96 L60 48 L84 96" fill="none" stroke="rgba(16,22,46,.3)" stroke-width="3"/>`,
  };
  return shapes[k] + mshine;
}
function trophy(k, g, p, glyph) {
  const fill = k === "ascended" ? `url(#${p})` : `url(#${g})`, mid = RARITY[k].c[1];
  const cup = `<path d="M32 22 H88 V44 C88 64 76 76 60 78 C44 76 32 64 32 44 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><rect x="52" y="78" width="16" height="12" fill="${fill}" stroke="${OUT}" stroke-width="4"/><path d="M36 90 H84 L90 106 H30 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`;
  const handles = `<path d="M32 30 C14 30 14 56 34 58" fill="none" stroke="${OUT}" stroke-width="9"/><path d="M32 30 C14 30 14 56 34 58" fill="none" stroke="${mid}" stroke-width="4"/><path d="M88 30 C106 30 106 56 86 58" fill="none" stroke="${OUT}" stroke-width="9"/><path d="M88 30 C106 30 106 56 86 58" fill="none" stroke="${mid}" stroke-width="4"/>`;
  const jewel = `<path d="${mstar(60, 46, 11, 5, 4)}" fill="#fff" stroke="${OUT}" stroke-width="3"/>`;
  const wings = `<path d="M24 40 C4 28 -8 44 -4 60 C6 54 14 56 18 60 C6 68 8 82 16 88 C22 78 28 76 32 78 Z" fill="${fill}" stroke="${OUT}" stroke-width="4"/><path d="M96 40 C116 28 128 44 124 60 C114 54 106 56 102 60 C114 68 112 82 104 88 C98 78 92 76 88 78 Z" fill="${fill}" stroke="${OUT}" stroke-width="4"/>`;
  const parts = { common: cup, rare: handles + cup, epic: handles + cup + jewel, legendary: wings + handles + cup + jewel, ascended: halo(p, 56) + sparkles + wings + handles + cup + jewel };
  return parts[k] + `<path d="M40 28 C48 24 58 23 66 25 C58 30 50 38 46 48 Z" fill="rgba(255,255,255,.5)"/>`;
}
function stars(k, g, p, glyph) {
  const fill = k === "ascended" ? `url(#${p})` : `url(#${g})`, count = RORDER.indexOf(k) + 1;
  const frames = {
    common: `<circle cx="60" cy="56" r="42" fill="${fill}" stroke="${OUT}" stroke-width="5"/>`,
    rare: `<path d="M60 12 L98 34 V78 L60 100 L22 78 V34 Z" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`,
    epic: `<path d="${mstar(60, 56, 52, 42, 8)}" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`,
    legendary: `<path d="${mstar(60, 56, 60, 40, 14)}" fill="#ffe680" stroke="${OUT}" stroke-width="3"/><path d="${mstar(60, 56, 50, 42, 8)}" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/>`,
    ascended: `<g class="md-spin" style="transform-origin:60px 56px"><path d="${mstar(60, 56, 66, 44, 18)}" fill="url(#${p})" opacity=".9"/></g><path d="${mstar(60, 56, 50, 42, 8)}" fill="${fill}" stroke="${OUT}" stroke-width="5" stroke-linejoin="round"/><path d="M42 10 L48 -2 L56 8 L60 -8 L64 8 L72 -2 L78 10 Z" fill="#fff" stroke="${OUT}" stroke-width="3.5" stroke-linejoin="round"/>`,
  };
  const w = 22, start = 60 - ((count - 1) * w) / 2;
  const row = Array.from({ length: count }, (_, i) => `<path d="${mstar(start + i * w, 114, 11, 5)}" fill="#ffe680" stroke="${OUT}" stroke-width="3" stroke-linejoin="round"/>`).join("");
  return frames[k] + mshine + glyph(54) + row;
}
const FAMILIES = { crest, gem, trophy, stars };

export function medal(rarity, discipline = "ranked", size = 64, { earned = true, num = "" } = {}) {
  const k = RARITY[rarity] ? rarity : "common";
  const g = `mg${++uid}`, p = `mp${uid}`, ng = `mn${uid}`;
  // a module's own medal look comes from its manifest (ui.medal: { family, glyph drawn around y = 0, "{out}" = outline colour })
  const um = (globalThis.KZ_DISCIPLINES || []).find((d) => d.id === discipline)?.ui?.medal;
  const fam = FAMILIES[FAMILY[discipline] || um?.family] || crest;
  const glyph = MGLYPH[discipline] || (um?.glyph ? (y) => `<g transform="translate(0 ${y})">${um.glyph.replaceAll("{out}", OUT)}</g>` : MGLYPH.ranked);
  const lock = earned ? "" : `<g transform="translate(104 8)"><circle r="15" fill="#10162e"/><path d="M-5 -2 V-5 a5 5 0 0 1 10 0 V-2" fill="none" stroke="#fff" stroke-width="2.6"/><rect x="-7" y="-2" width="14" height="10" rx="2.5" fill="#fff"/></g>`;
  // The goal number, big and outlined in the rarity's colors (like rank divisions), so medals in one bucket differ.
  const n = String(num);
  const fs = n.length >= 4 ? 36 : n.length === 3 ? 46 : 60;
  const numSvg = n ? `<linearGradient id="${ng}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="${RARITY[k].c[1]}"/><stop offset="1" stop-color="${RARITY[k].c[2]}"/></linearGradient>` : "";
  const numText = n ? `<text x="60" y="132" text-anchor="middle" style="font-family:var(--head)" font-weight="400" font-size="${fs}" fill="url(#${k === "ascended" ? p : ng})" stroke="#10162e" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${n}</text>` : "";
  const glow = k === "legendary" ? "md-leg" : k === "ascended" ? "md-asc" : "";
  return `<svg class="${glow}" width="${size}" height="${size}" viewBox="-6 -10 132 140" role="img" aria-label="${RARITY[k].name} medal${n ? " " + n : ""}${earned ? "" : ", not earned yet"}" style="overflow:visible"><defs>${mgrad(g, k)}${mprism(p)}${numSvg}</defs>${fam(k, g, p, glyph)}${numText}${lock}</svg>`;
}
