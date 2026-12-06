// Categories and the AI's vocabulary come from config (defaults.json → your database). Live bindings: they update when config loads.
import { onConfig } from "./config.js";

export let AI_CATEGORIES = [];
export let CATEGORIES = [];
let BY_AI = new Map();
onConfig((c) => {
  AI_CATEGORIES = c.aiCategories;
  // Safety invariant (code, not config): the adult category is always blocked, protected and locked.
  CATEGORIES = c.categories.map((x) => (x.id === "adult" ? { ...x, blocked: true, protected: true, locked: true } : x));
  BY_AI = new Map(CATEGORIES.flatMap((x) => x.ai.map((a) => [a, x.id])));
});
export const categoryForAi = (ai) => BY_AI.get(ai) || null;
export const categoryById = (id) => CATEGORIES.find((c) => c.id === id);
