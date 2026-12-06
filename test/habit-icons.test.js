// Habit icons are picked from the habit's name (public/habit-icons.js). "why is wash dishes a clothes icon?"
// ("dish" came BEFORE "wash", and the laundry rule only looked after it).
import test from "node:test";
import assert from "node:assert/strict";
import { habitIcon, ICON_LIST } from "../public/habit-icons.js";

const same = (a, b) => habitIcon(a, "F") === habitIcon(b, "F");
test("HI1 dish words get the dishes icon wherever they sit in the name; laundry words without them get the shirt", () => {
  for (const t of ["Dish Washing", "Wash dishes", "Washing utensils", "Clean kitchen sink"]) assert.ok(same(t, "Dishes"), t);
  for (const t of ["Wash clothes", "Laundry", "Iron shirts"]) assert.ok(same(t, "Clothes"), t);
  assert.ok(!same("Dish Washing", "Wash clothes"), "dishes ≠ clothes");
  assert.ok(same("Wash bedsheets", "Bed"), "bedsheets → bed, not shirt");
  assert.equal(habitIcon("Something new", "F"), "F", "unknown name → the Discipline's icon");
});

test("HI2 a day's water goal is a bottle; a glass of water is a drop ('water plan should have bottle icon, not drop')", () => {
  assert.ok(same("Water goal", "Drink 3 litres"), "water plan / litres → bottle");
  assert.ok(!same("Water goal", "Water on waking"), "a glass on waking stays a drop");
  assert.ok(same("Water on waking", "Drink water"), "drop");
});

// "why is the teeth having a dumbbell as an icon? … it should also ask which type of icon I want".
const nameOf = (t) => (ICON_LIST().find(([, d]) => d === habitIcon(t, "F")) || ["discipline"])[0];
test("HI3 every habit in the player's ladder gets an icon that fits (no Discipline fallback, no false matches)", () => {
  const want = { Teeth: "tooth", Shower: "shower", "Cool bath": "snow", "Oil change": "oil", "Massage oil": "oil", Vitamins: "pill", "Make yogurt": "jar",
    "Evening fruit": "apple", Face: "face", Train: "dumbbell", "Lunch box": "lunchbox", Breathwork: "breath", "Morning sun": "sun", "Weekend care": "heart",
    "Easy walk": "walker", Walk: "walker", Pushups: "dumbbell", Wake: "alarm", Meditation: "meditate", "Dish Washing": "dishes", "Water goal": "bottle" };
  for (const [t, n] of Object.entries(want)) assert.equal(nameOf(t), n, t);
  assert.notEqual(nameOf("Weekend care"), "sun", "'Sunday' is not the sun");
});
test("HI4 a picked icon (spec.icon) beats the name; an unknown pick falls back to the name", () => {
  assert.equal(habitIcon("Teeth", "F", "shower"), ICON_LIST().find(([n]) => n === "shower")[1]);
  assert.equal(habitIcon("Teeth", "F", "nope"), habitIcon("Teeth", "F"));
  assert.equal(habitIcon("Teeth", "F", null), habitIcon("Teeth", "F"));
  assert.ok(ICON_LIST().length >= 30 && ICON_LIST().every(([n, d]) => /^[a-z][a-z-]{0,20}$/.test(n) && d.startsWith("<")), "every icon has a slug name the server accepts");
});

// "cards will get their colors based on their habit, like water can get blue color … currently everything is showing same color".
import { habitColor, ICON_COLORS, COLOR_LIST } from "../public/habit-icons.js";
test("HI5 HL12 a habit wears its icon's colour; a picked colour (spec.color) wins; no icon → the Discipline colour", () => {
  for (const [n] of ICON_LIST()) assert.match(ICON_COLORS[n] || "", /^#[0-9a-f]{6}$/, `icon ${n} has a colour`);
  assert.equal(habitColor("Water on waking", null, null, "D"), ICON_COLORS.drop);
  assert.equal(habitColor("Water goal", null, null, "D"), ICON_COLORS.bottle);
  assert.equal(habitColor("Teeth", null, null, "D"), ICON_COLORS.tooth);
  assert.notEqual(habitColor("Teeth", null, null, "D"), habitColor("Wake", null, null, "D"), "habits in one Discipline differ");
  assert.equal(habitColor("Teeth", "shower", null, "D"), ICON_COLORS.shower, "a picked icon brings its colour");
  assert.equal(habitColor("Teeth", null, "#ff8fb1", "D"), "#ff8fb1", "a picked colour wins");
  for (const bad of ["red", "#fff", "#12345g", "javascript:x", 7, ""]) assert.equal(habitColor("Teeth", null, bad, "D"), ICON_COLORS.tooth, String(bad));
  assert.equal(habitColor("Something new", null, null, "D"), "D", "unknown name → the Discipline colour");
  assert.ok(COLOR_LIST.length >= 12 && COLOR_LIST.every((c) => /^#[0-9a-f]{6}$/.test(c)), "the editor's swatches are valid");
});
