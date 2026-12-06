// Home: a habit Discipline (habits are data: see src/habits.js). Weights are set per habit by the player, never here.
export default {
  id: "home",
  name: "Home",
  version: "0.1.0",
  ui: { color: "#7fd6ff", icon: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>', group: "life" },
  stat: "order",
  events: [],
  progression: {
    quests: [{ key: "habits", title: "Home habits", type: "core", freq: "daily", doneWhen: "every forcing habit due today done, and no soft habit missed X days in a row" }],
    boss: [{ key: "tidy-week", title: "Tidy Week", desc: "a good Home day on at least 6 of 7 days", need: 6 }],
    power: { goodDay: "every forcing Home habit done, and no soft one missed X days in a row", offlineDay: "no backfill: a day you can't log is covered by a Rest or Emergency day" },
    achievements: [
      { key: "first", title: "First Sweep", desc: "Your first good Home day.", rarity: "common", goal: { metric: "good_days_total", target: 1 } },
      { key: "week", title: "Tidy Week", desc: "Good Home days on 6 of 7 days.", rarity: "rare", goal: { metric: "good_days_window", target: 6, window: 7 } },
      { key: "month", title: "In Order", desc: "Good Home days on 28 of 30 days.", rarity: "epic", goal: { metric: "good_days_window", target: 28, window: 30 } },
      { key: "hundred", title: "Spotless", desc: "Good Home days on 95 of 100 days.", rarity: "legendary", goal: { metric: "good_days_window", target: 95, window: 100 } },
      { key: "year", title: "Sanctuary", desc: "Good Home days on 347 of 365 days.", rarity: "ascended", goal: { metric: "good_days_window", target: 347, window: 365 } },
    ],
  },
};
