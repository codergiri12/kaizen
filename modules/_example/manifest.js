// EXAMPLE MODULE (a template: folders starting with "_" are never loaded). Copy it to modules/<your-id>/, rename the id
// everywhere ("reading" → yours), and read EXTENDING.md → "Add a whole module". This one counts PAGES READ from a small JSON file
// that another app, a shortcut or a script writes ({ "2027-01-05": 12, … } in $KAIZEN_HOME/reading-log.json) and turns them
// into a daily habit with Min / Full / Over, a quest, a boss, achievements of every rarity and its own balance numbers.
export default {
  id: "reading",
  name: "Reading",
  version: "0.1.0",
  stat: "intellect",                                   // one of: focus, intellect, strength, vitality, career, order
  goodMetric: "read_days",                             // what its good day is called in its achievements
  profile: [{ icon: "goal", label: "Pages read", from: "pages_total" }],   // numbers on its Power card (from ctx.metrics); icon = a chip icon name (public/ranked.js CHIP)
  ui: { color: "#8fd6ff", icon: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 1 4 17.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>' },
  events: ["reading.pages_changed"],
  progression: {
    quests: [{ key: "read-pages", title: "Read pages", type: "core", freq: "daily", doneWhen: "pages read today ≥ the target" }],
    boss: [{ key: "reading-week", title: "Reading Week", desc: "hit the target on at least 6 of 7 days", need: 6 }],
    power: { goodDay: "pages read reached the target", offlineDay: "bad: nothing read" },
    achievements: [
      { key: "first-page", title: "First Page", desc: "Hit the reading target once.", rarity: "common", goal: { metric: "read_days_total", target: 1 } },
      { key: "reading-week", title: "Bookworm Week", desc: "Target on 6 of 7 days.", rarity: "rare", goal: { metric: "read_days_window", target: 6, window: 7 } },
      { key: "reading-month", title: "Page Turner", desc: "Target on 27 of 30 days.", rarity: "epic", goal: { metric: "read_days_window", target: 27, window: 30 } },
      { key: "pages-5000", title: "Library Card", desc: "5,000 pages read.", rarity: "legendary", goal: { metric: "pages_total", target: 5000 } },
      { key: "reading-year", title: "Well Read", desc: "Target on 345 of 365 days.", rarity: "ascended", goal: { metric: "read_days_window", target: 345, window: 365 } },
    ],
  },
};
