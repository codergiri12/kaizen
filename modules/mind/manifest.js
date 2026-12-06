// Mind: a habit Discipline (habits are data: see src/habits.js). Weights are set per habit by the player, never here.
export default {
  id: "mind",
  name: "Mind",
  version: "0.1.0",
  ui: { color: "#c9a7ff", icon: '<circle cx="12" cy="7" r="3"/><path d="M5 20c0-4 3-7 7-7s7 3 7 7M3 16c2 0 3-1 4-2M21 16c-2 0-3-1-4-2"/>', group: "life" },
  stat: "vitality",
  events: [],
  progression: {
    quests: [{ key: "habits", title: "Mind habits", type: "core", freq: "daily", doneWhen: "every forcing habit due today done, and no soft habit missed X days in a row" }],
    boss: [{ key: "still-week", title: "Monk Week", desc: "a good Mind day on at least 6 of 7 days", need: 6 }],
    power: { goodDay: "every forcing Mind habit done, and no soft one missed X days in a row", offlineDay: "no backfill: a day you can't log is covered by a Rest or Emergency day" },
    achievements: [
      { key: "first", title: "First Breath", desc: "Your first good Mind day.", rarity: "common", goal: { metric: "good_days_total", target: 1 } },
      { key: "week", title: "Monk Week", desc: "Good Mind days on 6 of 7 days.", rarity: "rare", goal: { metric: "good_days_window", target: 6, window: 7 } },
      { key: "month", title: "Steady", desc: "Good Mind days on 28 of 30 days.", rarity: "epic", goal: { metric: "good_days_window", target: 28, window: 30 } },
      { key: "hundred", title: "Unshaken", desc: "Good Mind days on 95 of 100 days.", rarity: "legendary", goal: { metric: "good_days_window", target: 95, window: 100 } },
      { key: "year", title: "Stillness", desc: "Good Mind days on 347 of 365 days.", rarity: "ascended", goal: { metric: "good_days_window", target: 347, window: 365 } },
    ],
  },
};
