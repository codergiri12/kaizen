// The weekly boss ("the weekly boss icon in the video is way better than our real app"): a little horned
// monster in the game's line style. Beaten = knocked out (× eyes, flat mouth, greyed). Used by the Quests page and the promo.
const OUT = "#10162e";
export function bossMonster(size = 48, { beaten = false, color = "#ff5a6e", horn = "#ff9a6b" } = {}) {
  const body = beaten ? "#9aa3c7" : color, h2 = beaten ? "#c3c9e0" : horn;
  const eyes = beaten
    ? `<path d="M40 56l12 12M52 56 40 68M68 56l12 12M80 56 68 68" stroke="${OUT}" stroke-width="5" stroke-linecap="round"/>`
    : `<circle cx="46" cy="62" r="9" fill="#fff" stroke="${OUT}" stroke-width="4"/><circle cx="74" cy="62" r="9" fill="#fff" stroke="${OUT}" stroke-width="4"/><circle cx="48" cy="64" r="4" fill="${OUT}"/><circle cx="72" cy="64" r="4" fill="${OUT}"/>`;
  const mouth = beaten ? `<path d="M46 88h28" stroke="${OUT}" stroke-width="5" stroke-linecap="round"/>` : `<path d="M44 86c10 8 22 8 32 0" fill="none" stroke="${OUT}" stroke-width="5" stroke-linecap="round"/>`;
  return `<svg viewBox="8 6 104 108" width="${size}" height="${size}" aria-hidden="true"><path d="M20 70c0-30 18-52 40-52s40 22 40 52c0 22-18 36-40 36S20 92 20 70z" fill="${body}" stroke="${OUT}" stroke-width="5"/>`
    + `<path d="M30 34 18 14l22 12M90 34l12-20-22 12" fill="${h2}" stroke="${OUT}" stroke-width="4" stroke-linejoin="round"/>${eyes}${mouth}</svg>`;
}
