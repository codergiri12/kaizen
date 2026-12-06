// Learning: time spent really learning (any topic). Design and the player's decisions: SPEC.md.
// Weights for the quest live in the dashboard (Big / Big, share 60%), never here.
export default {
  id: "learning",
  name: "Learning",
  version: "0.1.0",
  ui: { color: "#9fb4ff", icon: '<path d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5M21.5 9.5V15"/>' },
  stat: "intellect",
  goodMetric: "target_days",
  profile: [{ icon: "clock", label: "Hours learned", from: "minutes_learned", unit: "hours" }, { icon: "goal", label: "Goals finished", from: "goals_done" }],
  events: ["learning.logged", "learning.session", "learning.timer", "learning.goal", "learning.target"],
  progression: {
    quests: [{ key: "learn-today", title: "Learn today", type: "core", freq: "daily", doneWhen: "learning minutes ≥ today's target (Balance learning.target: weekday / weekend; a raised day higher)" }],
    boss: [{ key: "deep-week", title: "Deep Week", desc: "on target at least 6 of 7 days", need: 6 }],
    power: { goodDay: "today's learning target reached", offlineDay: "bad unless learning was logged" },
    achievements: [
      { key: "first-target", title: "First Target", desc: "Hit your learning target for the first time.", rarity: "common", goal: { metric: "target_days_total", target: 1 } },
      { key: "on-a-roll", title: "On a Roll", desc: "3 days in a row on target.", rarity: "common", goal: { metric: "target_streak", target: 3 } },
      { key: "deep-week", title: "Deep Week", desc: "On target 6 of 7 days.", rarity: "rare", goal: { metric: "target_days_window", target: 6, window: 7 } },
      { key: "fifteen", title: "Fifteen", desc: "15 days on target.", rarity: "rare", goal: { metric: "target_days_total", target: 15 } },
      { key: "goal-getter", title: "Goal Getter", desc: "Finish 5 learning goals.", rarity: "rare", goal: { metric: "goals_done", target: 5 } },
      { key: "scholar-month", title: "Scholar Month", desc: "On target 28 of 30 days.", rarity: "epic", goal: { metric: "target_days_window", target: 28, window: 30 } },
      { key: "finisher", title: "Finisher", desc: "Finish 25 learning goals.", rarity: "epic", goal: { metric: "goals_done", target: 25 } },
      { key: "sage", title: "Sage", desc: "On target 95 of 100 days.", rarity: "legendary", goal: { metric: "target_days_window", target: 95, window: 100 } },
      { key: "kaizen-mind", title: "Kaizen Mind", desc: "On target 347 of 365 days.", rarity: "ascended", goal: { metric: "target_days_window", target: 347, window: 365 } },
    ],
  },
};
