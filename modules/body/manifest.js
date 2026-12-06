// Body: a habit Discipline (habits are data: see src/habits.js). Weights are set per habit by the player, never here.
export default {
  id: "body",
  name: "Body",
  version: "0.1.0",
  ui: { color: "#ff9f6b", icon: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>', group: "life" },
  stat: "strength",
  events: [],
  progression: {
    quests: [{ key: "habits", title: "Body habits", type: "core", freq: "daily", doneWhen: "every forcing habit due today done, and no soft habit missed X days in a row" }],
    boss: [{ key: "iron-week", title: "Iron Week", desc: "a good Body day on at least 6 of 7 days", need: 6 }],
    power: { goodDay: "every forcing Body habit done, and no soft one missed X days in a row", offlineDay: "no backfill: a day you can't log is covered by a Rest or Emergency day" },
    achievements: [
      { key: "first", title: "First Rep", desc: "Your first good Body day.", rarity: "common", goal: { metric: "good_days_total", target: 1 } },
      { key: "week", title: "Iron Week", desc: "Good Body days on 6 of 7 days.", rarity: "rare", goal: { metric: "good_days_window", target: 6, window: 7 } },
      { key: "month", title: "Forged", desc: "Good Body days on 28 of 30 days.", rarity: "epic", goal: { metric: "good_days_window", target: 28, window: 30 } },
      { key: "hundred", title: "Unbreakable", desc: "Good Body days on 95 of 100 days.", rarity: "legendary", goal: { metric: "good_days_window", target: 95, window: 100 } },
      { key: "year", title: "Temple", desc: "Good Body days on 347 of 365 days.", rarity: "ascended", goal: { metric: "good_days_window", target: 347, window: 365 } },
    ],
  },
};
