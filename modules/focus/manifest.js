// Focus: website blocker. Module #1 of Kaizen.
// Weights for these quests are NOT here on purpose: the player sets gain/miss and the module's share in the dashboard (P1).
export default {
  id: "focus",
  name: "Focus",
  version: "0.1.0",
  ui: { color: "#7ef0d0", icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="#10162e"/>' },
  stat: "focus",
  goodMetric: "clean_days",
  profile: [{ icon: "clean", label: "Clean days", from: "good" }, { icon: "cancel", label: "Loosens cancelled", from: "loosens_cancelled" }, { icon: "bypass", label: "RP lost to bypasses", from: "bypass_rp", tone: "loss" }],
  events: [
    "focus.blocked", "focus.classified", "focus.rule", "focus.category", "focus.window.started", "focus.window.stopped",
    "focus.pass.used", "focus.learning.started", "loosen.requested", "loosen.applied", "loosen.cancelled", "loosen.expired",
  ],
  loosenGuarded: ["category.off (protected)", "exception in a protected category", "unprotect"],
  // Full design and the player's decisions: SPEC.md (weights live in the dashboard, not here).
  progression: {
    quests: [
      { key: "clean-day", title: "Clean day", type: "core", freq: "daily",
        doneWhen: "no loosen applied, no pass, no everything-off, and no start of a timed site that breaks the Clean day (learning videos and music apps are fine)" },
    ],
    boss: [{ key: "clean-week", title: "Clean Week", desc: "7 days in a row with 'Clean day' done", need: 7 }],
    power: { goodDay: "'Clean day' done and no bypass charged at all", offlineDay: "good" },
    achievements: [
      { key: "clean-3", title: "Clean ×3", desc: "3 clean days in a row.", rarity: "common", goal: { metric: "clean_streak", target: 3 } },
      { key: "stayed-focused", title: "Stayed Focused", desc: "Cancel a pending loosen before it opens.", rarity: "common", goal: { metric: "loosens_cancelled", target: 1 } },
      { key: "learner", title: "Learner", desc: "Open 5 learning videos instead of free YouTube.", rarity: "common", goal: { metric: "learning_videos", target: 5 } },
      { key: "clean-week", title: "Clean Week", desc: "7 clean days in a row.", rarity: "rare", goal: { metric: "clean_streak", target: 7 } },
      { key: "silent-screen", title: "Silent Screen", desc: "14 days in a row without a YouTube session.", rarity: "rare", goal: { metric: "no_youtube_streak", target: 14 } },
      { key: "iron-will", title: "Iron Will", desc: "Cancel 10 loosens. The urge came; you said no.", rarity: "rare", goal: { metric: "loosens_cancelled", target: 10 } },
      { key: "monk-month", title: "Monk Month", desc: "28 clean days out of 30.", rarity: "epic", goal: { metric: "clean_days_window", target: 28, window: 30 } },
      { key: "no-shortcuts", title: "No Shortcuts", desc: "A whole season with no 'everything off', no pass and no tamper.", rarity: "epic", goal: { metric: "seasons_without_shortcut", target: 1 } },
      { key: "untouchable", title: "Untouchable", desc: "95 clean days out of 100.", rarity: "legendary", goal: { metric: "clean_days_window", target: 95, window: 100 } },
      { key: "year-of-the-monk", title: "Year of the Monk", desc: "All of 2027 with zero tamper and fewer than 10 loosens.", rarity: "legendary", goal: { metric: "year_2027_clean", target: 1 } },
      { key: "enlightened", title: "Enlightened", desc: "347 clean days out of 365 (95% of a year) and zero tamper.", rarity: "ascended", goal: { metric: "clean_days_window", target: 347, window: 365 } },
    ],
  },
};
