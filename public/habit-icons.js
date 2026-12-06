// Habit icons: picked from the habit's name (so new habits added by chat get one too). Unknown → the Discipline's icon.
const I = {
  alarm: '<circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 2M4.5 4.5 2.5 6.5M19.5 4.5l2 2"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  snow: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.5 4l2.5 2 2.5-2M9.5 20l2.5-2 2.5 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  run: '<circle cx="15" cy="4.5" r="2"/><path d="M7 21l3-5.5 3 2.5v4M6 12l3.5-3.5 4 1.5 2 3 3 .5M10 15.5 13 10"/>',
  meditate: '<circle cx="12" cy="4.4" r="2.2"/><path d="M3.6 13.4c2.7-.5 4.7-2 6.1-3.8.6-.7 1.4-1.1 2.3-1.1s1.7.4 2.3 1.1c1.4 1.8 3.4 3.3 6.1 3.8"/><path d="M12 9.3c-.8 2.3-.7 4.5.3 6.6"/><path d="M4.2 18.3c2.5-1.8 5-2.6 7.8-2.6s5.3.8 7.8 2.6c-2.4 1.3-5 2-7.8 2s-5.4-.7-7.8-2z"/>',
  // Om (a devotional habit keeps the OM symbol): the one filled glyph, drawn with the Mac's Devanagari font in the
  // icon navy (every page draws habit icons in navy on a coloured tile).
  om: '<text x="12" y="19.5" text-anchor="middle" font-size="21" font-family="Kohinoor Devanagari, Devanagari Sangam MN, ITF Devanagari, sans-serif" font-weight="700" fill="#1c2a6e" stroke="none">ॐ</text>',
  lotus: '<path d="M12 19c-4.5 0-8-2.5-8.5-6.5 3 0 6 1.8 8.5 4.5 2.5-2.7 5.5-4.5 8.5-4.5-.5 4-4 6.5-8.5 6.5z"/><path d="M12 17c-2-3-2-7.5 0-11.5 2 4 2 8.5 0 11.5z"/>',
  diya: '<path d="M12 3c2 2.6 3.5 4.6 3.5 7a3.5 3.5 0 0 1-7 0c0-2.4 1.5-4.4 3.5-7z"/><path d="M4 15h16c0 3-3.5 5-8 5s-8-2-8-5z"/>',
  book: '<path d="M4 19V5.5A1.5 1.5 0 0 1 5.5 4H19v15H5.5A1.5 1.5 0 0 0 4 20.5M19 19v2H6"/>',
  bowl: '<path d="M3.5 12h17a8.5 8.5 0 0 1-17 0z"/><path d="M8.5 9c0-2 1.2-3.5 3-4M13 9.5c.3-2 1.6-3.3 3.5-3.6"/>',
  shirt: '<path d="M8 3 3 6l2 4.5 3-1V21h8V9.5l3 1L21 6l-5-3c0 1.8-1.8 3.2-4 3.2S8 4.8 8 3z"/>',
  bed: '<path d="M3 19V7M3 15h18v4M21 15v-2.5A2.5 2.5 0 0 0 18.5 10H11v5"/><circle cx="7" cy="12" r="1.8"/>',
  broom: '<path d="M20 3 12.5 11.5"/><path d="M9 10.5l4.5 4.5c-.5 3-3 6-7.5 6.5L3 18c.5-4.5 3.5-7 6-7.5z"/><path d="M6 17l2-2"/>',
  bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  drop: '<path d="M12 3c3 4 6 7.3 6 10.5a6 6 0 0 1-12 0C6 10.3 9 7 12 3z"/>',
  plate: '<circle cx="13" cy="12" r="6.5"/><circle cx="13" cy="12" r="3"/><path d="M4 4v6M2.5 4v3.5a1.5 1.5 0 0 0 3 0V4M4 10v10"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  pen: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>',
  bottle: '<path d="M10 2.5h4M10.5 2.5v3L8.5 8v11.5A2 2 0 0 0 10.5 21.5h3a2 2 0 0 0 2-2V8l-2-2.5v-3"/><path d="M8.5 12.5h7"/>',
  tooth: '<path d="M7.5 3.5c-2.5 0-4 2-3.5 4.6.4 2 1.4 3 1.8 5.1.6 3 .9 7.3 2.5 7.3 1.4 0 1.5-4.3 3.7-4.3s2.3 4.3 3.7 4.3c1.6 0 1.9-4.3 2.5-7.3.4-2.1 1.4-3.1 1.8-5.1.5-2.6-1-4.6-3.5-4.6-1.8 0-2.7 1-4.5 1s-2.7-1-4.5-1z"/>',
  shower: '<path d="M4 20V8a4 4 0 0 1 4-4h1a4 4 0 0 1 4 4v1"/><path d="M9.5 9h7"/><path d="M11 12.5l-1 3.5M14 12.5v4M17 12.5l1 3.5M10.5 19l-.5 1.5M14 19.5v1.5M17.5 19l.5 1.5"/>',
  pill: '<path d="M10.5 3.9a4.5 4.5 0 0 1 6.4 6.4l-6.6 6.6a4.5 4.5 0 0 1-6.4-6.4z"/><path d="M7.2 7.2l6.6 6.6"/><path d="M17 15.5h4M19 13.5v4"/>',
  oil: '<path d="M9 3h6M10 3v3.5l-3 3V19a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9.5l-3-3V3"/><path d="M12 11.5c1.2 1.5 2 2.5 2 3.5a2 2 0 0 1-4 0c0-1 .8-2 2-3.5z"/>',
  apple: '<path d="M12 7.5c-1.5-1-5-1.5-6.5 1.5S5.5 17 8 19.5c1.5 1.5 2.7 1 4 .5 1.3.5 2.5 1 4-.5 2.5-2.5 4-7.5 2.5-10.5S13.5 6.5 12 7.5z"/><path d="M12 7.5c0-2 1-3.5 3-4.5"/>',
  jar: '<path d="M7 4h10M8 4v2.5c-1.5.8-2 2-2 3.5V18a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8c0-1.5-.5-2.7-2-3.5V4"/><path d="M6 12h12"/>',
  walker: '<circle cx="13" cy="4.5" r="2"/><path d="M10 21l2-6 2.5 2.5V21M12 15l-1-5 3 1.5 2.5 2.5M11 10l-3 2v3"/>',
  face: '<circle cx="12" cy="12" r="8.5"/><path d="M9 10v.5M15 10v.5M8.5 14.5c1 1.5 2.2 2 3.5 2s2.5-.5 3.5-2"/>',
  lunchbox: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M4 13h16M8 9V6.5A1.5 1.5 0 0 1 9.5 5h5A1.5 1.5 0 0 1 16 6.5V9"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  breath: '<path d="M3 9h10a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  cup: '<path d="M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5v2M11 3v2.5M14 3.5v2"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-7M14 6h3"/>',
  plant: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-6 7-6 0 4-3 6-7 6zM12 14c0-3-2.5-5-6-5 0 3 2.5 5 6 5z"/><path d="M8 21h8"/>',
  dishes: '<circle cx="10.5" cy="14" r="6.5"/><circle cx="10.5" cy="14" r="3"/><circle cx="18.5" cy="5.5" r="2.2"/><circle cx="14.5" cy="3.5" r="1.2"/><circle cx="20.5" cy="10" r="1.2"/>',
};
// A habit's own choice (spec.icon, from the editor's picker) always wins; otherwise the first rule its name matches.
const RULES = [
  [/wake|alarm|rise|up early/, "alarm"], [/teeth|tooth|brush|floss/, "tooth"], [/oil/, "oil"], [/supplement|vitamin|pill|tablet|capsule|medicine/, "pill"],
  [/\b(cold|cool|ice)\b/, "snow"], [/head bath|shower|shampoo|hair wash|\bbath\b/, "shower"], [/curd|yog(h)?urt|dahi/, "jar"], [/fruit|apple|banana/, "apple"],
  [/\bface\b|skin/, "face"], [/dabba|tiffin|lunch ?box/, "lunchbox"], [/\bcare\b|self.?care/, "heart"], [/pranayam|breath/, "breath"],
  [/gym|lift|workout|weights|strength|push.?up|\btrain/, "dumbbell"], [/surya|namaskar|\bsun\b|sunlight|sunrise/, "sun"], [/cycl|bike/, "bike"], [/phone|screen|scroll/, "phone"], [/tea|coffee/, "cup"], [/plant|garden/, "plant"], [/walk|steps/, "walker"], [/\brun|\bkm\b|jog|cardio/, "run"], [/medit|yoga/, "meditate"],
  [/\bom\b|\baum\b/, "om"], [/pray|puja|pooja|chant|mantra|gita|temple/, "diya"], [/journal|write|diary/, "pen"], [/read|book|study/, "book"],
  [/soak|dry ?fruit|almond|nut|seed|sprout/, "bowl"], [/dish|utensil|vessel|plates\b|\bsink/, "dishes"], [/^(?!.*(dish|bed)).*(cloth|laundry|wash|iron)/, "shirt"], [/bed|sheet|pillow/, "bed"],
  [/clean|sweep|mop|tidy|dust|room|dish/, "broom"], [/grocer|shop|buy|market/, "bag"], [/bottle|\blit(re|er)s?\b|\bwater (plan|goal|target)/, "bottle"], [/water|hydrat|drink/, "drop"],
  [/food|eat|meal|diet|protein|breakfast|lunch|dinner|cook/, "plate"], [/sleep|nap|bedtime/, "moon"],
];
/** Every icon a habit can pick (the editor's picker): [name, drawing]. */
export const ICON_LIST = () => Object.entries(I);
/** Each icon's colour ("water can get blue color … currently everything is showing same color"): a habit wears its
 * icon's colour unless it picked one (spec.color); an icon not listed here falls back to the Discipline colour. */
export const ICON_COLORS = { alarm: "#ffb347", dumbbell: "#ff7a59", snow: "#8fe0ff", sun: "#ffd23f", run: "#ff8a65", meditate: "#b69cff", lotus: "#ff9ad5", diya: "#ffb347", om: "#ff8a3d",
  book: "#7fb2ff", bowl: "#e3b077", shirt: "#8fd0ff", bed: "#a99cff", broom: "#d6b27a", bag: "#ff9ad5", drop: "#4fc3ff", plate: "#ff9f6b", moon: "#8c9cff", pen: "#a0b4ff",
  bottle: "#3fb6ff", tooth: "#eef6ff", shower: "#5fd3e6", pill: "#ff8fb1", oil: "#f5c94a", apple: "#ff6f7d", jar: "#f3e3c3", walker: "#8dea7a", face: "#ffc9a0",
  lunchbox: "#ff9f6b", heart: "#ff6f91", breath: "#7fe3d0", phone: "#9fb0e6", cup: "#d39a6a", bike: "#8dea7a", plant: "#5fdc8a", dishes: "#9ed6ff" };
/** The colours the editor offers (one of each family). */
export const COLOR_LIST = ["#ff6f7d", "#ff8fb1", "#ff9ad5", "#ff7a59", "#ff9f6b", "#ffb347", "#ffd23f", "#f5c94a", "#8dea7a", "#5fdc8a", "#7fe3d0", "#5fd3e6",
  "#4fc3ff", "#7fb2ff", "#8c9cff", "#b69cff", "#d6b27a", "#eef6ff"];
/** A habit's tile colour: its picked colour, else its icon's, else the Discipline's (fallback). */
export function habitColor(title, chosenIcon, chosenColor, fallback) {
  if (typeof chosenColor === "string" && /^#[0-9a-f]{6}$/i.test(chosenColor)) return chosenColor;
  return ICON_COLORS[habitIconName(title, chosenIcon)] || fallback;
}
/** The icon NAME a habit gets (its chosen icon, else the first rule its title matches), or null. */
export function habitIconName(title, chosen = null) {
  if (chosen && I[chosen]) return chosen;
  const t = String(title).toLowerCase();
  return RULES.find(([re]) => re.test(t))?.[1] || null;
}
export function habitIcon(title, fallback, chosen = null) {
  const k = habitIconName(title, chosen);
  return k ? I[k] : fallback;
}
