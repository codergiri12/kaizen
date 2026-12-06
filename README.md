# Kaizen

**A ranked game for your real life.** Your habits, your learning and your focus become one daily match: do them and you win
the day, climb from Bronze to Pro, earn XP, coins, drops and items, unlock achievements and beat weekly bosses. Skip them and it
costs you. It's harsh on purpose: an easy streak changes nobody, an earned rank does.

It runs entirely on your own computer (Node 22+). No account, no cloud, no subscription. Your data stays in `~/.kaizen` (no need to worry about single point of failure of Laptop stolen, or data missing. It daily automatically syncs the app data into iCloud, so you can easily open your account in other laptop from where you left)

**Built and tested on macOS.** Windows and Linux should mostly work too (the game, the dashboard and the browser extension are
plain Node and browser code), but we haven't tested them. A few system parts are Mac-specific today: starting at login, the
website blocker's DNS filter and notifications. An AI assistant can adapt those for your system: see
[Not on a Mac?](#not-on-a-mac) below.

![Kaizen in 40 seconds: the idea, then the real app](media/kaizen.gif)

▶ **[Watch the full video (6 min, with voice-over)](https://drive.google.com/file/d/1NpzKusMOk2--8NQo9jNkEB_TcuBsd26K/view?usp=sharing)**

- **What it does, in depth:** [FEATURES.md](FEATURES.md)
- **Make it yours** (your own habits, items, events, quests, modules, balance): [EXTENDING.md](EXTENDING.md)

---

## Install

**The easy way:** open Claude Code (or any AI assistant that can run commands on your Mac) and say:

> Read the README at https://github.com/codergiri12/kaizen and set up Kaizen for me.

It does everything it can by itself, and walks you through the few steps only you can do (typing your password, a couple of
clicks in your browser). Expect about 15 minutes.

### For the assistant: do these steps in order

Talk to the person in plain words. **Never type a password or click a macOS approval dialog for them**; tell them what will
appear and what to do. After each step, check it worked before moving on.

**1. Check the computer.** macOS is the tested system (on Windows or Linux, read [Not on a Mac?](#not-on-a-mac) first and
adapt as you go). Node.js 22.13 or newer (`node -v`). If Node is missing or old, ask the person to install the
current LTS from https://nodejs.org (or with Homebrew if they use it), then continue. Git is needed to download Kaizen.

**2. Download Kaizen.**
```sh
git clone https://github.com/codergiri12/kaizen ~/kaizen && cd ~/kaizen && npm test
```
There are no packages to install. `npm test` must pass; if it doesn't, stop and show the person the failure.

**3. Their habits, before the first start.** The first start copies the starter habits in `data/ladder.json` into their game
(an everyday example: wake up, water, a walk, reading, meditation, tidying…). Ask what they want to build, a few goals and
their weak spots, and adjust the ladder with them now: titles, Full (a good day) and Min (a hard day's version), which days,
how big each habit is (gain / miss: tiny, small, medium, big, huge), and levels (level 1 is open from day one; higher levels
unlock one by one after steady weeks). Keep level 1 small: 3–6 habits. Everything can still be changed later in the app.
Format: EXTENDING.md → *Habits and the starter ladder*. Also tell them how a day is won: a few Disciplines are **must-dos**
(Learning and Focus by default: a day with zero learning, or a paid blocker bypass, can't be won) and Learning starts gentle
(30 min on weekdays, 60 on weekends). Both are Balance numbers they can change (`match.gates`, `modules/learning/balance.json`).

**4. Start Kaizen** (it then runs at every login, no password needed):
```sh
node bin/kaizen.js install-agent
node bin/kaizen.js name "Their name"
```
Then open **http://127.0.0.1:4318** for them. That's their game.

**5. The website blocker (DNS filter): only they can do the password step.** Explain first:
- It blocks distracting categories (adult, streaming, social, news & sports, games, dating) on the whole Mac: every browser,
  every profile, private windows. Adult sites can never be unblocked. Other sites can get free daily minutes or be "bought"
  for 30 minutes with rank points, or approved by the local AI if they're genuinely useful.
- It's meant to be hard to switch off: removing it later has a **one-week waiting period** (`node bin/kaizen.js uninstall`).
  Make sure they're OK with that before installing.

- It sets the Mac's DNS to the local filter on every network connection (VPNs included); uninstalling resets them to
  automatic, so a custom DNS setting would need to be set again.
- Two things go around a DNS filter: **Firefox's "DNS over HTTPS"** (turn it off in Firefox → Settings → Privacy & Security)
  and **iCloud Private Relay** (System Settings → Apple ID → iCloud → Private Relay; it covers Safari). Tell them; it's their
  choice.

Then run:
```sh
node bin/kaizen.js install-filter
```
macOS shows a password dialog: **they** type their Mac password. Check with `node bin/kaizen.js doctor` (DNS filter ✓: it checks
the filter actually answers).

**If the internet ever stops working** after this (e.g. a café or hotel Wi-Fi login page that needs its own DNS), stop the
filter first (otherwise it puts itself back within 30 seconds), then reset DNS:
```sh
sudo launchctl bootout system/com.kaizen.dns
sudo networksetup -setdnsservers Wi-Fi empty        # repeat for each connection, e.g. "Thunderbolt Bridge"
```
Kaizen notices the filter stopped and counts it as tampering (it costs rank points): that's the deliberate price of a way out.
Turn it back on with `node bin/kaizen.js install-filter`.

**6. The browser extension: guide them through EVERY profile of EVERY browser.** The extension adds what DNS alone can't: free
minutes, pay-to-watch, the block page, AI sorting of new sites. It runs in Chrome-family browsers (Chrome, Brave, Edge, Arc,
Vivaldi, Opera). **Safari and Firefox can't run it**: there, only the DNS filter blocks; tell them so.

Run `node bin/kaizen.js doctor` first: it lists every installed Chrome-family browser and **every profile** in it, and whether the
extension is loaded there. Then, for each profile it marks ✗, walk them through it, one profile at a time:
1. Open that browser **in that profile** (profile picker, top right).
2. Go to `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`, Arc: `arc://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the folder **`~/kaizen/extension`** (press ⌘⇧G in the file picker and paste the path).
5. On the Kaizen card click **Details** → turn on **Allow in Incognito** (Brave: **Allow in Private**, Edge: **Allow in
   InPrivate**). Without this, private windows skip the extension (DNS still blocks there). Arc shares extensions across its
   spaces; follow `doctor`.
6. Run `doctor` again: that profile should show ✓. Next profile.

New profiles made later need the same steps; `doctor` always shows which ones are missing.

**7. The local AI (optional, recommended).** It sorts sites it hasn't seen, reads chat-style logs ("@done meditation 20 min")
and drafts habits. Without it Kaizen still works; those parts just stay manual. Ask the person to install **Ollama** from
https://ollama.com/download and open it once; then you run:
```sh
ollama pull qwen3.5:4b
```
(a few GB). `doctor` shows Local AI ✓ when it's ready. (Optional, for people who use Claude Code: Learning's free-text
chat can ask the Claude CLI first, which is more reliable but a cloud service. It's off by default; turn it on with
`"useClaude": true` in `modules/learning/defaults.json`.)

**8. Finish.** Run `node bin/kaizen.js doctor` and give them a short summary: what's working (✓), what's optional and not set up
(○), and anything still to fix (✗) with the exact next step. Point them to the **Guide** inside the app (every rule, explained)
and to FEATURES.md.

### Not on a Mac?

Untested, but it should mostly work: do the same steps, and adapt the Mac-specific parts below. Test each one and run
`npm test` after; tell the person what you changed. Keep the same behaviour (start at login, block on every browser, notice
tampering), just with the system's own tools.

| Part | Mac file(s) | What it does on a Mac | Windows idea | Linux idea |
|---|---|---|---|---|
| Start at login | `bin/kaizen.js` (`install-agent`) | a LaunchAgent runs `node src/server.js` | a Task Scheduler task at logon | a systemd user service |
| Website blocker (DNS filter) | `helper/dns.js`, `scripts/install-filter.sh`, `scripts/uninstall.sh` | runs as root at boot, sets every connection's DNS to 127.0.0.1 | a startup task as SYSTEM + `Set-DnsClientServerAddress` | a systemd service + `resolvectl` / NetworkManager |
| Tamper check | `modules/focus/tamper.js` | reads the DNS settings, checks the helper is installed | `Get-DnsClientServerAddress` | the resolver config |
| Admin password step | `bin/kaizen.js` (`runAsAdmin`) | the macOS password dialog | the UAC prompt (the person approves) | `sudo` (the person types it) |
| Notifications | `src/notify.js` | `osascript` notification | a PowerShell toast | `notify-send` |
| Checks | `src/doctor.js` | Mac paths for browsers, the login service and DNS | `%LOCALAPPDATA%` browser folders | `~/.config` browser folders |

The browser extension steps (step 6) are the same in Chrome-family browsers on any system.

### Updating
```sh
cd ~/kaizen && git pull && npm test && launchctl kickstart -k gui/$(id -u)/com.kaizen.agent
```
If an update changed `helper/dns.js`, run `node bin/kaizen.js install-filter` again (the filter runs from its own installed
copy). Tip: `alias kaizen="node ~/kaizen/bin/kaizen.js"` lets them type `kaizen doctor`, as the app's own messages do.
Their data is never touched by an update. Daily backups are kept in `~/Backups/kaizen`.

### Uninstalling
`node bin/kaizen.js uninstall` asks for a reason and starts the one-week wait (cancel any time with `uninstall --cancel`). After
the week, run it again: it removes the DNS filter and the login service (macOS asks for the password). Remove the extension in
each browser by hand. Their data stays in `~/.kaizen` until they delete it.

---

## Privacy

The game, your data (`~/.kaizen`), backups (`~/Backups/kaizen`) and the AI (Ollama on your Mac) are local. No account, no
analytics. What does touch the internet:
- **DNS:** the filter forwards allowed lookups to Cloudflare's family resolver (1.1.1.3).
- **The blocker, for a site it hasn't seen:** it reads the site's home page (title, description) to sort it, fetches its icon
  once (from the site, else DuckDuckGo's icon service), and for YouTube links asks YouTube's public oEmbed for the video
  title.
- **Fonts:** the dashboard and the block page load their fonts (Russo One, Exo 2) from Google Fonts.
- **Only if you turn it on:** Learning's chat via the Claude CLI (see step 7).

## Honest limits

Kaizen can't be honest for you. Some habits you log by hand; you set your own weights, minimums and levels (set them too easy
and you only fool yourself); and the blocker has checks, not chains: someone determined can get around it. It works best when you
want it to.

## Licence

MIT, see [LICENSE](LICENSE).
