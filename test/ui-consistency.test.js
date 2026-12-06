// One way to draw an item ("why are you not keeping the icon colors consistent across the pages?"): the tier look
// (frame, pips, tier colour) is drawn ONLY by public/item-icon.js; every page calls it. A page that draws items its own way fails.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const dir = new URL("../public/", import.meta.url);
test("UI1 the item tier look (pips / tier frame / tier colour) is drawn only in public/item-icon.js", () => {
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "item-icon.js")) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    if (/ec-pips|tiered t\$\{|replace\(\/fill="#\[0-9a-fA-F\]/.test(src)) bad.push(f);   // pips, tier frame, tier recolour
  }
  assert.deepEqual(bad, [], `These pages draw item tiers themselves; use itemIcon / itemSvg from public/item-icon.js: ${bad.join(", ")}`);
});
