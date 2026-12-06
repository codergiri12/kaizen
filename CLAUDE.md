# Working on Kaizen (for Claude and other AI assistants)

Kaizen is a local-first habit game, built and tested on macOS (Windows/Linux untested: see README → *Not on a Mac?*): Node 22+, no dependencies, no build step. Data lives in `~/.kaizen` (SQLite).

- **Setting it up for someone:** follow `README.md` → *Install*, in order. Never type a password and never click a macOS approval
  dialog for the person: those steps are theirs. Finish with `node bin/kaizen.js doctor` and tell them what's left.
- **Changing or extending it:** read `EXTENDING.md` first. It explains how the day, scoring and the economy work and has a recipe for
  each kind of change (habit, item, event, quest, module, balance number), with the files to edit and the tests that guard them.
- **Rules the tests enforce:** every balancing number lives in `src/balance/` (or a module's `balance.json`) — never in code; every
  event type is in a catalog with one publisher; every item, effect, tag and rule has Guide words and a reach (`modifiers`);
  screens list modules from the registry, never a hand-written list; a scored day is final.
- **Before telling the person it works:** `npm test` must pass, and try the change in the sandbox (`zsh scripts/sandbox.sh`, port
  4319, its own data and a time machine) — never on their real data (port 4318).
