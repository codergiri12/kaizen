// Built-in domain lists and address patterns come from config (defaults.json → your database). Live bindings.
import { onConfig } from "./config.js";

export let SEED = new Map();          // domain → AI category (it and all its subdomains)
export let JOB_PATTERNS = [];         // company career sites (job applications are essential)
export let ADULT_RE = /$^/;           // cheap adult check before (and regardless of) the AI
onConfig((c) => {
  SEED = new Map(Object.entries(c.domains).flatMap(([cat, list]) => list.map((d) => [d, cat])));
  JOB_PATTERNS = c.jobPatterns.map((p) => new RegExp(p));
  // Safety invariant: the adult check can never be emptied. If config has no patterns, a built-in minimum applies.
  const pats = (c.adultPatterns || []).filter(Boolean);
  ADULT_RE = new RegExp(pats.length ? pats.join("|") : "(porn|xxx|hentai|nsfw|\\bsex)", "i");
});
