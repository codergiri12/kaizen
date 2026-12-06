# Extending Kaizen

The reference for changing Kaizen: how the system works, then a recipe for each kind of change. Written so an AI assistant can
read it and do the work. Run `npm test` and try every change in the sandbox before calling it done (see *Test it*).

**Contents:**
- [How Kaizen works](#how-kaizen-works)
- [Where things live](#where-things-live)
- [Rules the tests enforce](#rules-the-tests-enforce)
- **Recipes:**
  - [Habits and the starter ladder](#habits-and-the-starter-ladder)
  - [Add an item](#add-an-item) (e.g. *Cheat meal*)
  - [Add an event](#add-an-event) (e.g. *Exam week*)
  - [Add a quest or a boss](#add-a-quest-or-a-boss)
  - [Add a whole module](#add-a-whole-module) (count something another app records)
  - [Change balance numbers](#change-balance-numbers)
  - [A brand-new effect](#a-brand-new-effect-code)
- [Test it](#test-it)
- [Checklist](#checklist)

---

## How Kaizen works

**The day.** A Kaizen day runs from 03:30 to 03:30 (`src/defaults.json` → `day.startsAt`). At the end it is **scored once and
locked forever**: late data, undo or edits never change a scored day.

**Disciplines (modules).** Each area of life is a module in `modules/<id>/`:
- **Focus:** the website blocker.
- **Learning:** minutes learned.
- **Body, Mind and Home:** habit Disciplines that share one level ladder.

Each has a **share** of the day (relative weights, scaled so the installed modules always total 100%). The core never names a
module: screens, scoring and the Guide list whatever is installed (the *registry*).

**Habits → outcome → RP.** Every due habit ends the day as **Over**, **Full**, **Min** or **Zero**:
- **Min** is the small version for a hard day: it keeps the streak and pays a little.
- **Weights:** a habit's gain and miss weights (tiny, small, medium, big, huge) decide how much of its Discipline's share it
  pays when done and costs when missed.
- **RP:** rank points move like a ranked game. Your tier sets what a win pays and a loss costs (`rank.tiers` K/E), so higher
  ranks are harsher.

**Winning the day.** A day is won when its checks pass (enough marks, gates, no blocker bypass…). A lost day cancels the
gains and keeps the costs, and several things make it costlier:
- **Losses in a row** (by rank).
- **Missing a habit you also missed last time:** ×2.
- **Old habits:** they cost more to miss.

A win after losing streaks gets a **rescue** boost.

**Modifiers.** Anything that changes RP is a **tag** (booster ×1.5, event, weekend, Over, missed again…), and each has a
**reach**:
- **habit:** a line in that habit's breakdown.
- **group:** a "What's at stake today" card plus a line on each habit it touches.
- **day:** a card, plus one line in history.

The registry is Balance `modifiers`. The app shows everything from it, so a new tag appears in the right places without UI code.

**Ranks and seasons.** Bronze → Silver → Gold → Diamond → Mythic → Legendary → Masters → Pro, three divisions each. A season
is a calendar month. At the end you drop back by band (higher ranks drop further), so a rank must be held, not just reached.

**The economy:**
- **XP:** fills the 60-level season pass.
- **Coins and gems:** spent in the shop.
- **Drops:** loot by rarity.
- **Items:** shields, boosters, rest days and so on.
- **Quests:** pay XP only, never RP or items. Weekly bosses pay RP and XP.
- **Events:** weekly specials (double XP, boss rush, theme weekends).

**Events bus.** Every change is an event in an append-only log:
- **Catalog:** every type is listed in a catalog, with exactly one publisher.
- **Subscribers:** each processes events in order with retries, so nothing is lost and nothing runs twice.
- **Other apps:** a module that reads another app publishes that app's numbers as events, and reports its health in the
  top bar when the source can't be read.

**Balance.** Every number lives in **Balance** (`src/balance/defaults.json`, plus each module's `balance.json`).
- **Code never holds a balancing number.**
- **Direction:** each number has a harsher direction (`src/balance/meta.json`).
- **Making it easier:** goes through the guardrail path, deliberately slow, so the player can't cheat themselves on a bad day.

**The Guide.** The in-app Guide explains every rule, item, event, tag and number, with words from `src/handbook/topics.json`
(plus each module's `topics.json`). A test fails if anything you add has no words.

---

## Where things live

| Path | What |
|---|---|
| `src/` | the core: match (scoring), habits, ladder, ranks, quests, economy, effects, events bus, Guide, server |
| `src/balance/defaults.json` | **every balancing number**: ranks, match, ladder, quests, items, economy, modifiers, mods (tags) |
| `src/balance/meta.json` | which direction is harsher for each number |
| `src/handbook/topics.json` | the Guide's words |
| `src/event-catalog.json` | the core's event types |
| `data/ladder.json` | the starter habits (first run only) |
| `data/quests/*.json` | quest and event packs (every `.json` here is loaded, except `templates.json` and `_*.json`) |
| `modules/<id>/` | a Discipline: `manifest.js`, `index.js`, and optional data files (see *Add a whole module*) |
| `modules/_example/` | a complete, working example module to copy (folders starting with `_` are never loaded) |
| `public/` | the dashboard (vanilla JS, no build step) |
| `extension/` | the browser extension (Chrome-family) |
| `helper/dns.js`, `scripts/install-filter.sh` | the DNS filter |
| `test/`, `modules/*/test/` | tests (`npm test` runs both) |
| `~/.kaizen/` | the player's data (SQLite); never edit it by hand |

---

## Rules the tests enforce

| Rule | Test |
|---|---|
| No balancing numbers in code: they go in Balance (`src/balance/defaults.json` or a module's `balance.json`) | `test/balance-guard.test.js` |
| Every event type is in a catalog (core or a module's `events.json`) with one publisher, and is published somewhere | `test/event-catalog-guard.test.js` |
| Every tag listed in `mods`, every row kind, Today rule and effect kind has a reach in Balance `modifiers` (an effect's `"mod"` that isn't listed in `mods` is NOT caught, so add it to `mods` yourself) | `test/modifiers.test.js` |
| Everything has Guide words: items (`name`, `plain`, `svg`, `catch`), events (`what`), tags (`what`), effect kinds, and every top-level Balance section is *covered* by a Guide section | `test/handbook.test.js` (HB1, HB2) |
| Every module in `modules/` loads, shows on Profile and Ranked, and has achievements | `test/registry.test.js` |
| Every quest and event in every pack is valid (core, your own `data/quests/*.json`, every module's `quests/`), ids unique, events have `what` | `test/packs.test.js` (PK1) |
| A scored day is final | many tests in `test/habits.test.js`, `test/kaizen2.test.js` |

---

## Habits and the starter ladder

**In the app** (the normal way): the player adds and edits habits on their Discipline's page or by chat (`@add-habit …`). Making
a habit *easier* (smaller target, lower weight) waits through a guardrail delay on purpose.

**Before the first run:** edit `data/ladder.json`. It's copied into the game once, on first start (per module: a module that
already has habits is never re-seeded).

```json
{ "module": "body", "level": 1, "title": "Wake", "chain": "early-wake", "area": "Morning", "time": "07:00", "lockMinutes": 30,
  "schedule": { "type": "daily" }, "spec": { "full": "up by 7:00", "min": ["up by 7:30"] }, "gain": "big", "miss": "big" }
```

**Fields** (cleaned by `addRow` / `cleanSpec` / `cleanSchedule` in `src/habits.js`):

| Field | Meaning |
|---|---|
| `module` | `body`, `mind`, `home`, `learning`, or your module's id |
| `title` | the habit; its key (used by quests) is the title in lowercase with dashes: "Easy walk" → `easy-walk` |
| `level` | 1 = open from day one; higher levels open one by one after `ladder.steadyWeeks` steady weeks (Body, Mind and Home share one ladder: `ladder.pools.life`) |
| `gain`, `miss` | `tiny` · `small` · `medium` · `big` · `huge` (values in `match.weightLevels`). Without both it's "waiting" and scores nothing |
| `kind` | `forcing` (default), `soft`, `bonus` |
| `schedule` | `{type:"daily"}`, `{type:"days", days:[1,3,5]}` (0 = Sunday), `{type:"weekly", times:2, days?:[0,6]}`, `{type:"monthly", dates:[1]}`, `{type:"every", weeks:2, anchor:"YYYY-MM-DD"}` |
| `time`, `lockMinutes` | when it's due, and an optional check-in deadline (minutes after `time`) |
| `chain` | steps of one chain across levels (the highest unlocked step is the live one) |
| `area` | a group label on the page |
| `spec.full` / `spec.min` / `spec.over` | text for Full, the Min options (array), Over |
| `spec.measure` | `{unit, min, full, over, source}`: an **auto-counted** habit; `source` = the module's `provideMeasure` key |
| `spec.noMin`, `spec.overPays`, `spec.weekendPays`, `spec.taster`, `spec.slot`, `spec.retires` | done-or-not; Over pay multiplier; Sat/Sun pay multiplier; a taster of a locked habit; a choice group (best member scores); retire another chain at this level |
| `kind: "soft"` + `softX` | a soft habit: it only counts as missed after `softX` misses in a row (≥ 2) |
| `spec.remind`, `spec.icon`, `spec.color`, `spec.fade: false`, `spec.slotOver` | a Mac notification; its own icon / colour; never fade; Over inside a choice group |
| `schedule.weekly.daily: true` | weekly count, but loggable any day |

Monthly `dates` accept 1–28 (29–31 are dropped, so every month has them).

Reminders (not habits) live next to the habits: `"reminders": [{ "title", "note"?, "schedule"?, "time"? }]`.

---

## Add an item

Items are **data**: one entry in Balance `items` (`src/balance/defaults.json`, or a module's `balance.json`). An item that uses an
existing effect needs **no code** (test `QX14` proves it).

**Example: "Cheat meal"** — once a week, one diet habit's miss counts as Min (the streak is kept, no miss cost):

```json
"cheat-meal": {
  "name": "Cheat meal",
  "plain": "Pick one food habit today. Miss it → it counts as Min: streak safe, no miss RP.",
  "catch": ["Counts as Min, not Full: small pay, little help to today's win",
            "Same habit again only after {{items.cheat-meal.cooldownDays}} days"],
  "svg": "<circle cx=\"12\" cy=\"12\" r=\"8\" fill=\"#ffb347\"/><path d=\"M8 12h8M12 8v8\"/>",
  "look": { "rarity": "rare", "tier": 1 },
  "target": "habit",
  "effects": [ { "kind": "hold_habit" } ],
  "cooldownDays": 7,
  "cap": 2,
  "what": "One habit today: a miss counts as Min everywhere (streak, missed-again, the day's RP)."
}
```

**Fields:**

| Field | Required | Meaning |
|---|---|---|
| `name`, `plain`, `svg`, `catch` | **yes** (Guide) | name; one-line plain explanation; inner SVG (24×24 viewBox); drawbacks (array, `{{balance.path}}` placeholders allowed) |
| `target` | yes | `habit` (pick a habit today) · `day` (today) · `plan` (a future day) · `auto` (works by itself, never used by hand) |
| `effects` | yes | list of `{ kind, …params }`, from the kinds below |
| `fits` | no | habit items only: `{ "by": "gain" \| "miss", "levels": ["tiny","small"] }`, which habits it may be used on, by weight |
| `cooldownDays` | no | habit items: same item on the same habit again only after N days |
| `cap` | no | most you can hold; extras turn into coins |
| `unit: "%"`, `maxPerDay` | no | a charge spent by amount (like Shield) |
| `perSeason`, `minDaysAhead` | no | `plan` items only (like Rest day) |
| `look`, `what`, `hud` | no | rarity / tier look; long text; its own counter on Home |

**Limits that exist** (there is no generic per-week limit): `cooldownDays` per habit, `cap` held, and the shop offer's
`perWeek` / `perSeason`. `fits` filters by weight only, not by area or module. "Only diet habits" needs a code change in
`src/rewards.js`. An item never "skips" a habit. The closest effect is `hold_habit` (the miss counts as Min).

**Effect kinds** (`src/effects.js`; targeting: the habit picked, else `habit` (key or chain), else `module`):

| kind | Does | Params |
|---|---|---|
| `hold_habit` | the targeted habit's miss counts as Min | target |
| `hold_day` | every undone habit today counts as Min | — |
| `pause_day` | the day never happened (no score, streaks continue) | — |
| `lose_day` | the day counts as a loss (an emergency save) | — |
| `boost_pay` | the target pays ×x | `x`, `mod` (tag, default `boost`), target |
| `cut_loss` | cuts a lost day's RP cost by a % | `amount` (from the use) |
| `waive_loss` | a lost day costs nothing | — |
| `cancel_penalty` | removes a penalty tag | `mod`: `twice` or `old`, target |
| `boost_boss` | the weekly boss pays ×x | `x`, `mod` |
| `boost_xp` | XP ×x (capped per day) | `x` |
| `bank_xp` | adds banked XP when you earn XP | — |

**Make it obtainable** (everything is given through `src/economy/grant.js`):
- **Shop:** add to `economy.shop.offers`:
  `{ "id": "cheat-meal", "give": { "item": "cheat-meal", "n": 1 }, "price": { "coins": 400 }, "perWeek": 1 }`.
- **Drops:** add a row to `economy.drops.tables.<rarity>`: `{ "give": { "item": "cheat-meal", "n": 1 }, "w": 5 }`.
- **Season pass:** `economy.pass.rewards`.
- Quests never pay items.

**If it uses a new tag** (`"mod": "cheat"` in an effect), also add:
- `mods.cheat` (`word`, `tone`, `icon`, `show`, `what`, `key`);
- `modifiers.tags.cheat.reach` in Balance.

**Try it:** in the sandbox, give yourself one, `POST /api/sandbox/grant {"item":"cheat-meal","n":1}`, then use it from the Bag or
`POST /api/items/use {"item":"cheat-meal","habitId":<id>}`.

---

## Add an event

Events are weekly specials planned automatically through the season (fairly, by Discipline share). They're data in a quest
pack's `events` list: `data/quests/<yourpack>.json` (create your own file, e.g. `data/quests/mine.json`, so updates never
conflict), or a module's `quests/*.json`.

**Example: "Exam week"** — Learning pays ×2 for a week:

```json
{ "id": "exam-week", "title": "Exam week", "discipline": "learning", "length": "week",
  "what": "Learning pays ×2 all week.",
  "effects": [ { "kind": "boost_pay", "module": "learning", "x": 2, "mod": "event" } ] }
```

**Fields:**

| Field | Required | Meaning |
|---|---|---|
| `id`, `title` | yes | |
| `length` | yes | `"weekend"` (starts Saturday), `"week"` (starts Monday) or a number of days |
| `effects` | — | effect kinds as for items; target by `module` or `habit` |
| `what` | **yes** (Guide) | one line, shown on the card and in the Guide |
| `discipline` | no | which Discipline it belongs to (default `general`) |
| `quest` | no | id of a quest (`group: "event"`) that starts with the event |

**Scheduling** (Balance `quests.events`): `perSeason`, `minGapDays` per length, `noticeDays`, and `weights` (a Discipline's
weight defaults to its share; a `general` event needs a weight). Events never multiply quest rewards. Validation:
`validateEvent` in `src/quests/pack.js` (an invalid event is refused with an error in the log, not loaded).

---

## Add a quest or a boss

**Quests** live in a pack's `quests` list (same files as events). They pay **XP only** (by `effort`).

```json
{ "id": "read-full-3", "group": "season", "title": "Read Full on 3 days", "effort": 2,
  "goal": { "metric": "habit.outcome", "params": { "module": "mind", "habit": "read", "outcomes": ["full", "over"] },
            "mode": "count", "target": 3 } }
```

**Required fields:**
- `id`, `title`;
- `group`: `season` (dealt over the season), `mega` (one a week, chosen from options), `rescue` (after losses), or `event`
  (only via an event);
- `effort`: 1–5;
- `goal.metric`, `goal.mode` (`count`, `run`, `sum` or `max`) and `goal.target` (> 0).

**Optional:**
- `goal.per`: `week` or `weekend`;
- `goal.span`: N rolling days, not combined with `per`;
- `goal.days`: `["sat","sun"]`;
- `minDays`: never dealt if it can't be finished;
- `lasts`: `season` or N days;
- `show`: `{ divide, unit }`, e.g. minutes shown as hours.

**Metrics** (`src/quests/metrics.js`):

| metric | params | per day |
|---|---|---|
| `habit.outcome` | `module`, `habit` (key or chain), `outcomes` | 1 if the outcome is one of them |
| `habit.value` | `module`, `habit` | the measured number (minutes, pages…) or 1/0 |
| `all` | `of: [ {metric, params}, … ]` | 1 if every condition holds that day |
| `match.win` · `match.perfect` · `match.bosses` · `match.clean` (`module`) | | won / perfect day / bosses beaten / a clean day |
| `rank.climb` | | divisions above the season start |
| `ladder.steady_week` | `pool` | on Sundays: a steady week |

**Bosses** belong to a module: `progression.boss[0]` in its manifest,
`{ key, title, desc, need }` (e.g. `need: 6` = a good day on 6 of 7 days). Beaten on Sunday; rest days lower `need`; pays RP
by tier × share, and XP.

---

## Add a whole module

When someone wants Kaizen to count something new (pages read, steps, practice sessions, anything another app records), build
a module. **Start from the example:**

```sh
cp -R modules/_example modules/reading     # pick your id; rename "reading" everywhere inside
```

**The folder name must equal the manifest `id`** (the loader refuses a module otherwise). Rename the display names too
("Reading", "Reading Week"…). `modules/_example` is a complete Discipline. It counts pages from a JSON file another app writes and turns them into a daily
habit with Min / Full / Over, plus a quest, a boss, achievements of every rarity, Guide words, its own balance numbers and a
test. Its `index.js` is commented step by step.

**Files** (all optional except `manifest.js` and `index.js`):

| File | What |
|---|---|
| `manifest.js` | who it is (below) |
| `index.js` | `export async function init(ctx)`: wiring |
| `events.json` | its event types (`publisher` must be its id) |
| `balance.json` | its numbers: its `match.shares` entry, its own section; `"_append": { "match.gates": ["<id>"] }` makes it a gate (a day can't be won at zero) |
| `balance-meta.json` | `{ "rules": [["<path>", "up"\|"down"\|"more"\|"on"\|"ask"]] }`: which way is harsher |
| `topics.json` | its Guide words: `sections` (each must `cover` every top-level Balance key the module adds), `topics` |
| `ladder.json` | `{ habits, reminders }`: its starter habits |
| `quests/*.json` | its quests and events |
| `defaults.json` | its own settings (not balance), read with `moduleDefaults(id)` |
| `public/page.js` (+ `page.css`) | its own page, served at `/m/<id>/`; set `ui.page: true` (and `ui.pageCss: true`) and export `screen(api)` (+ optional `bind(api, rerender, ask, toast)`) |
| `test/*.test.js` | its tests (`npm test` runs them) |
| `sandbox.env` | sandbox-only environment (e.g. point it at a fake copy of the app it reads) |

**The manifest** (checked by `validateManifest` in `src/modules.js`):

```js
export default {
  id: "reading", name: "Reading", version: "0.1.0",
  stat: "intellect",            // focus | intellect | strength | vitality | career | order
  ui: { color: "#8fd6ff", icon: "<path d='…'/>" },   // icon = inner SVG of a 24×24 viewBox
  goodMetric: "read_days",      // its good day's name in achievements
  profile: [{ icon: "goal", label: "Pages read", from: "pages_total" }],   // Power-card numbers (icon names: public/ranked.js CHIP)
  progression: {
    quests: [{ key: "read-pages", title: "Read pages", type: "core" }],   // descriptive; scoring is ctx.scoring
    boss: [{ key: "reading-week", title: "Reading Week", desc: "…", need: 6 }],
    power: { goodDay: "pages read reached the target" },
    achievements: [ /* key, title, desc, rarity, goal: { metric, target, window? } — at least one of EACH rarity:
                       common, rare, epic, legendary, ascended */ ],
  },
};
```

**Never in a manifest:** `gain`, `miss`, `weight` or `share`. Numbers belong in `balance.json`.

**Achievement metrics:**
- `<goodMetric>_total`;
- `<goodMetric>_window` (with `goal.window`);
- any key the module returns from `ctx.metrics`.

**`ctx`** (from `makeContext` in `src/modules.js`):

| Member | Use |
|---|---|
| `ctx.events.emit(type, payload, source?, { key })` | publish (deduped by `key`; publisher is forced to the module) |
| `ctx.events.setSourceHealth(name, error \| null)` | another app unreadable → shown in the top bar; `null` clears it |
| `ctx.tx(fn)` | one transaction: write data + emit together |
| `ctx.scoring(fn)` | the daily match asks `fn(day, opts)` for its rows; habit modules return `H.quests(id, day, opts)` |
| `ctx.metrics(fn)` | `({ from, today }) → { metric: value }` for achievements |
| `ctx.route(method, path, handler)` | an API route; the handler gets `{ params, query, body }` and returns JSON |
| `ctx.every(ms, fn)` | a repeating job (checked on a 10-second tick) |
| `ctx.migrate([sql…])` | its own tables (each statement runs once) |
| `ctx.setting(k, fallback)` / `ctx.setSetting(k, v)` | its own settings |
| `ctx.ai.json(task, prompt)` · `ctx.notify(title, msg)` · `ctx.guardrails` · `ctx.db` · `ctx.log` | local AI, notifications, the guardrail (delayed easier changes), the database |

**Measured habits** (import from `src/habits.js`):
- `H.provideMeasure(id, key, (day) => ({ value, unit, min, full, over }))`. Return `{ unavailable: "why" }` when the source can't
  be read: Kaizen then waits rather than guessing 0.
- Seed the habit from `ladder.json` with `H.seed(id, starterLadder().habits.filter(h => h.module === id))`.
- Declare its event type with `"measures": true` so habits and quests update the moment the number changes.

**Reading another app:**
- **Read safely:** read-only, on a timer (`ctx.every`).
- **Publish only changes:** emit only what changed, keyed `day:value`, inside `ctx.tx`.
- **Report health:** report with `setSourceHealth`.
- **Late data is fine:** you don't need to protect scored days, the core does (a scored day keeps its frozen value).

**Share:** a module with no `match.shares` entry loads but scores nothing. Shares are relative: add yours and the rest
rescale.

---

## Change balance numbers

Every number is under a path in Balance, e.g. `rank.resets`, `match.lossStreak.from`, `items.booster.cooldownDays`,
`economy.shop.offers`.
- **Shipped defaults:** `src/balance/defaults.json`, plus modules' `balance.json`. Edit these to change the game for everyone
  using your copy.
- **In code, read with `get`:** `import * as B from "../src/balance/index.js"` (the path relative to your file, e.g.
  `../../src/balance/index.js` from a module), then `B.get("rank.resets")`. Never write a number in code. A module's numbers
  live in its own `balance.json` (Learning's daily targets are in `modules/learning/balance.json`).
- **Change it at runtime with `set`:** `B.set(path, value, { reason })`. A harsher change applies at once. An easier one, or
  one marked `ask`, throws unless the guardrail path applies it with `force: true`. Every change is logged.
- **A new top-level section** needs a Guide section that `covers` it (otherwise HB1 fails).
- **A new number** needs a `meta.json` rule (or a module's `balance-meta.json`) saying which way is harsher. The `**`
  fallback is `ask`.

---

## A brand-new effect (code)

When no existing kind fits:
1. Add it to `ALGORITHMS` in `src/effects.js` (owner, description).
2. Make the owner read it: habits (`held` / `outcomeOn`), match (`scoreDay`), or the economy (XP).
3. Give it a reach: Balance `modifiers.effects.<kind>.reach` (`habit`, `group`, `day`, `none` or `target`).
4. Add Guide words: topic `effect:<kind>` in `topics.json`, listed in a section.
5. Write a test for the behaviour, and run the whole suite.

---

## Test it

```sh
npm test                          # everything (core + every module's tests)
zsh scripts/sandbox.sh            # a separate copy on http://127.0.0.1:4319 with its own data (~/.kaizen-sandbox)
zsh scripts/sandbox.sh keep       # restart it with new code, keep its data and clock
zsh scripts/sandbox.sh stop
```

Sandbox-only endpoints (never on the real app):

| Endpoint | Body | Does |
|---|---|---|
| `POST /api/sandbox/time` | `{ "nextDay": true, "at": "07:00" }` · `{ "hours": 5 }` · `{ "to": "ISO" }` · `{ "nextMonday": true }` | time machine (scores the days it passes) |
| `POST /api/sandbox/grant` | `{ "item": "<id>", "n": 1 }` | give an item |
| `POST /api/sandbox/wallet` | `{ "cur": "coins", "n": 500 }` | coins / gems |
| `POST /api/sandbox/quest/complete` | `{ "id": <quest> }` | finish a quest |

Balance, the event catalog and quest packs load at start, so restart the sandbox (`keep`) after editing them. Guide words are
read live. **Never test on the player's real app (port 4318).**

## Checklist

- [ ] Numbers in Balance (or the module's `balance.json`), each with a harsher direction.
- [ ] Guide words for everything new (items: `name`/`plain`/`svg`/`catch`; events and tags: `what`; new Balance sections
  covered).
- [ ] New event types in a catalog; new tags and effects have a reach.
- [ ] `npm test` passes.
- [ ] Tried in the sandbox: the screen shows it right, the numbers add up.
