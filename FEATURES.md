# What Kaizen does

Every feature, in plain words. Inside the app, the **Guide** explains each rule with your real numbers.

**Contents:**
- [The idea](#the-idea)
- [Your day](#your-day)
- [Habits and levels](#habits-and-levels)
- [Ranks and seasons](#ranks-and-seasons)
- [What's at stake today](#whats-at-stake-today)
- [Disciplines](#disciplines)
- [The blocker](#the-blocker)
- [Learning](#learning)
- [Rewards: XP, the season pass, coins, gems](#rewards-xp-the-season-pass-coins-gems)
- [Items](#items)
- [Quests, bosses and events](#quests-bosses-and-events)
- [Drops and the shop](#drops-and-the-shop)
- [Achievements and your profile](#achievements-and-your-profile)
- [Logging: tap, type, or let it count itself](#logging-tap-type-or-let-it-count-itself)
- [Your own game](#your-own-game)
- [Safety and housekeeping](#safety-and-housekeeping)
- [Honest limits](#honest-limits)

---

## The idea

Habit apps give you checkmarks. Checkmarks aren't a reward, so most people quit. Games keep us coming back for hours because
every move pays something back.

Kaizen turns your real life into a ranked game:
- **habits** are your moves;
- **each day** is a match you win or lose;
- **your rank** climbs or falls with how you actually live.

It's deliberately harsh: ranks are hard to reach, slipping is costly, and every number is set so that holding a high rank means
something.

## Your day

- **A day runs from 03:30 to 03:30**, so a late night still counts for "today". At the end it's scored once and locked: nothing
  changes a finished day.
- **Every habit has three levels:**
  - **Full:** your goal on a good day.
  - **Min:** the small version for a hard day. It still counts, keeps your streak and pays a little.
  - **Over:** going beyond. It pays extra.

  Doing none of them is a **Zero**.
- **Win the day** by meeting the day's checks: enough marks from your habits, the must-do Disciplines not at zero, and no
  paid bypass of the blocker.
  - **A won day** pays rank points (RP).
  - **A lost day** cancels the gains and charges the costs.
- **Missing costs more when:**
  - you missed the same habit last time ("missed again ×2");
  - the habit is an old, established one;
  - you've lost several days in a row (the multiplier grows with your rank).
- **A win after a losing streak** is a **rescue**, and pays extra. No single day can cost more than a set number of divisions.
- **Every habit shows its numbers:** what it pays and what a miss would cost.
  - **On Ranked, click a habit; on Home, right-click it.** The breakdown shows every line: base pay, Booster, event,
    weekend, Over, missed again.
  - **Live, it shows three boxes:** *If you do it at Full*, *at Min*, and *If the day ends without it*.
  - **For a past day,** it shows exactly what happened.

## Habits and levels

- **Start small.** Habits sit on levels; level 1 is open from day one.
- **Stay steady and the next level opens.** A steady week means nearly every habit held and most at Full; two steady weeks in a
  row open the next level on Monday. Body, Mind and Home share one ladder.
- **Every habit is yours:**
  - its name, Full, Min and Over;
  - which days it's due, and when;
  - an optional check-in deadline;
  - how much it pays and costs (tiny → huge).
- **Making a habit harder applies at once; making it easier waits** a while on purpose, so a bad day can't talk you out of your
  goals.
- **Other kinds:** weekly habits ("twice a week"), monthly ones, choice groups (the best of several counts), tasters (try a
  locked habit for a day), and reminders that aren't habits ("pay bills on the 1st").

## Ranks and seasons

- **The ranks:** Bronze → Silver → Gold → Diamond → Mythic → Legendary → Masters → **Pro**, three divisions each.
- **Higher ranks are harsher:** wins pay less and losses cost more.
- **A season is a calendar month.** When it ends you drop back by band: the higher you finished, the further you drop. So Pro
  has to be re-earned, and a rank has to be held, not just reached.
- **Ranked** shows your live match for today, the season's days, and your climb across every season.

## What's at stake today

A strip of cards at the top of Ranked (and a small pill on Home) shows everything that changes today's RP:
- a rescue boost after losses;
- a theme weekend or an event that makes something pay more;
- a Shield on today;
- losses in a row getting expensive;
- "Can't win today", and why.

Each card has a short line and an **ⓘ** that explains how it works.

## Disciplines

Your life is split into **Disciplines**, each with a share of the day:
- **Focus:** the blocker; a clean day is a win here.
- **Learning:** minutes learned.
- **Body**, **Mind**, **Home:** your habits.

Each has its own **Power** (0–100, from how steadily you've played it), its own achievements and a weekly **boss**: a good day
on 6 of 7 days beats it (Focus: a full clean week).

You can add your own Disciplines (see EXTENDING.md).

## The blocker

- **Blocks distracting categories on the whole computer** (adult, streaming, social, news & sports, games, dating) through a local
  DNS filter. It works in every browser, every profile and private windows (Firefox's DNS-over-HTTPS and iCloud Private
  Relay go around any DNS filter: switch them off, see the README).
- **Adult sites can never be unblocked.**
- **Some sites get free minutes a day** (e.g. 10 minutes of Reddit).
- **Everything else can be "bought"** for 30 minutes with rank points: watching costs you.
- **Real tools you need:** ask, and the local AI decides from the site and your reason. Or block more sites by typing them in
  your own words.
- **The browser extension** (Chrome, Brave, Edge, Arc…) adds the block page, timers, free minutes and pay-to-watch. Safari and
  Firefox are covered by the DNS filter only.
- **Switching it off is deliberately slow:** removal waits a week, and tampering (changing DNS, stopping the filter) is
  noticed and costs RP.

## Learning

- **Minutes learned** count toward a daily target: Min, Full and Over, with a higher target on weekends.
- **Ways to log:** a built-in timer, chat-style logs ("@log read the SQLite docs for 60 min…"), or a module reading another
  app.
- **It starts gentle** (30 minutes on weekdays, 60 on weekends); raise it as you go.
- **Goals with units** (chapters, lessons) track progress over time.

## Rewards: XP, the season pass, coins, gems

- **XP** comes from habits, quests and bosses, and fills the **season pass**: 60 levels a season, with rewards along the way.
- **Coins and gems** buy things in the shop. Gems are rare.
- **Rank points (RP)** are separate: only winning days, bosses and rescues move them.

## Items

Items are safety nets, not free passes. Every one has a catch, and each is limited by a cooldown, a cap or a season limit.

| Item | What it does | The catch |
|---|---|---|
| **Shield** | Spend part of your charge on today: if today is lost, its RP cost is cut by that % | Only helps a lost day; limited daily |
| **Booster** (light / mid / heavy) | One habit pays ×1.5 today | That habit can't be boosted again for 15 days |
| **Streak shield** (light / mid / heavy) | One habit's miss today counts as Min (streak kept, no miss cost) | Min pays little; cooldown per habit |
| **Rest day** | Plan a day off ahead: that day never happened (streaks continue) | Book a day ahead; a few a season; that day earns nothing |
| **Emergency day** | Same-day save: every undone habit counts as Min | The day is still a loss; the next slip costs more; rare |
| **XP doubler** | Works by itself: each time you earn XP it adds the same again | Season-pass XP only, never rank points; runs out as you earn |

The Booster and Streak shield come in light, mid and heavy versions, each for habits of that weight. Items come from drops, the
season pass and the shop, never from quests. You can design your own (e.g. a *Cheat meal*, see EXTENDING.md).

## Quests, bosses and events

- **Quests** arrive slowly through the season ("Read Full on 3 days", "4 perfect days in 7"). A **mega quest** comes each
  week, where you pick one of a few. **Rescue quests** appear after losses. Quests pay XP.
- **Weekly bosses:** one per Discipline. A good day on 6 of 7 days beats it (Focus: all 7), paying RP and XP.
- **Events:** something new every week, announced a day ahead:
  - **Double XP:** the season pass races.
  - **Boss rush:** more bosses, more loot.
  - **Theme weekends:** one part of life pays double.
  - **Tasters:** a preview of a locked habit.

## Drops and the shop

- **Drops** come from quests, bosses and the season pass in five rarities (rare, super rare, epic, mythic, legendary). Open them whenever you like;
  items go straight into your **Bag**.
- **The shop** sells some items for coins or gems, with weekly and season limits, plus a daily freebie. Power can't be bought:
  the strongest items only come from drops.

## Achievements and your profile

- **Achievements** come in five rarities for every Discipline and for ranked play. Long goals are "x of y days" (95 of 100),
  never "100 in a row", so one bad day doesn't erase months.
- **Your profile:** your rank across all seasons, Discipline Power, a year heat-map, and every win on record.

## Logging: tap, type, or let it count itself

- **Tap** a habit (Min, Full or Over).
- **Type it:** "@done meditation 20 min", or add a habit by describing it ("@add-habit …").
- **Your AI tells Kaizen** what you did.
- **Your apps count themselves:** a module can read another app's data (steps, sleep, anything that can share it) and
  count it automatically.

Only **today** can be logged; yesterday is final.

## Your own game

- **Your habits, weights, levels, minimums:** all yours.
- **Every number is editable:** wins, costs, rank steps, rewards, item rules. Each one is in one place (Balance) and
  explained in the Guide.
- **Add your own items, events, quests or a whole new Discipline**, or ask your AI to. EXTENDING.md has the recipes.

## Safety and housekeeping

- **Everything stays on your computer.** Data lives in `~/.kaizen`.
- **Backups:** a daily backup goes to `~/Backups/kaizen` before each day is scored.
- **The System page** shows the health of every background part.
- **`kaizen doctor`** checks the whole install and says what to fix.
- **A sandbox copy** (its own data and a time machine) lets you try changes without touching your real game.

## Honest limits

- **Kaizen can't be honest for you:** some habits are logged by hand.
- **You set the rules:** set them too easy and you only fool yourself.
- **The blocker has checks, not chains:** someone determined can get around it.

It works best when you want it to.
