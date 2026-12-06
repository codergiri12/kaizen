// The live app. The sandbox serves this same page at /ext-test/ with ?core=http://127.0.0.1:4319 for e2e tests (local hosts only).
const CORE = (() => { const c = new URLSearchParams(location.search).get("core") || ""; return /^http:\/\/127\.0\.0\.1:\d+$/.test(c) ? c : "http://127.0.0.1:4318"; })();
const url = new URLSearchParams(location.search).get("u") || "";
const $ = (id) => document.getElementById(id);
const api = async (path, opts = {}) => {
  const r = await fetch(CORE + path, { ...opts, headers: { "Content-Type": "application/json" } });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Something went wrong");
  return j;
};
const say = (t, err) => { $("msg").textContent = t; $("msg").className = "msg" + (err ? " err" : ""); };
// The block page itself is the moment the OS cached a "blocked" DNS answer (10 s TTL). After unblocking, wait until
// Kaizen's DNS filter really resolves the site (it re-reads the policy every 2 s) and that cached answer has expired,
// then open it, so the page never lands on ERR_CONNECTION_REFUSED.
const shownAt = Date.now();
const go = async () => {
  // Loop guard: if we bounced back here for the same site within 40 s, stop auto-opening and show the options instead.
  const key = "kz-go:" + url, last = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - last < 40_000) { sessionStorage.removeItem(key); say("It didn't open. Pick an option below.", true); $("wait").hidden = true; $("options").hidden = false; return; }
  sessionStorage.setItem(key, String(Date.now()));
  const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
  say("Opening… unblocking at system level");
  for (let i = 0; host && i < 40; i++) {
    try { const r = await api(`/api/focus/ready?host=${encodeURIComponent(host)}`); if (r.ready) break; } catch {}
    await new Promise((ok) => setTimeout(ok, 500));
  }
  // Ready = the filter applied the newest policy AND flushed the caches (macOS + the browser's own), so open at once
  // ("Why can't it be instant?"); a short grace lets the browser see the DNS change first.
  say("Opening…");
  await new Promise((ok) => setTimeout(ok, 400));
  location.href = url;
};
const mins = (s) => Math.max(1, Math.round(s / 60));

$("close").onclick = () => chrome.tabs.getCurrent((t) => chrome.tabs.remove(t.id));

function ask(label, placeholder, value, run) {
  $("ask").hidden = false; $("askLabel").textContent = label; $("askInput").placeholder = placeholder; $("askInput").value = value || "";
  $("askInput").focus();
  $("ask").onsubmit = async (e) => { e.preventDefault(); try { await run($("askInput").value.trim()); } catch (err) { say(err.message, true); } };
}

function option(label, run) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "btn"; b.textContent = label;
  b.onclick = async () => { b.disabled = true; try { await run(); } catch (e) { say(e.message, true); b.disabled = false; } };
  $("options").appendChild(b);
}

(async () => {
  let d;
  try { d = await api("/ext/decide?url=" + encodeURIComponent(url)); }
  catch { $("site").textContent = new URL(url).hostname; $("reason").textContent = "Blocked by Kaizen (dashboard not running)."; $("wait").hidden = true; return; }
  if (d.action !== "block" && !d.restrictVideo) return go(); // already allowed again (window started elsewhere): still wait for DNS
  // Paused session (left 5+ min, time kept): reopen it automatically, no button.
  if (d.resumable) { say(`Reopening… ${Math.ceil(d.remainingSeconds / 60)} min left today`); try { await api("/ext/resume", { method: "POST", body: JSON.stringify({ url }) }); } catch {} return go(); }
  $("site").textContent = d.host || d.domain;
  if ((d.host || d.domain || "").length > 22) $("site").style.fontSize = "28px";   // long names (economictimes.indiatimes.com) on one line
  $("reason").textContent = d.restrictVideo ? "Only your learning video is open on this site right now." : d.reason;
  if (d.attemptsToday > 1) $("attempts").textContent = `Attempt ${d.attemptsToday} today`;
  if (d.locked) { $("wait").textContent = "This one can't be unlocked."; return; }

  let n = 10;  // replaced below once rules load
  const timer = setInterval(() => {
    n -= 1; $("count").textContent = n;
    if (n > 0) return;
    clearInterval(timer); $("wait").hidden = true; $("options").hidden = false;
  }, 1000);

  const f = await api("/api/focus");
  n = Math.min(n, f.settings?.blockPageWaitSeconds ?? 10); $("count").textContent = n;   // the wait is a rule (config), not code
  // Focus v2: Pay & watch (as often as you like) · free minutes first on timed sites · ask for an exception.
  // Near the day end (03:30) paid time stops there: say so before taking RP (60 RP for 5 minutes, silently).
  const short = d.dayEndInSeconds != null && d.dayEndInSeconds < f.settings.passMinutes * 60 ? ` · day ends in ${mins(d.dayEndInSeconds)} min` : "";
  const price = `${short ? mins(d.dayEndInSeconds) : f.settings.passMinutes} min · −${f.rp.costs.pass} RP${f.cleanToday ? " · today can't be won" : ""}${short}`;
  const pay = (enabled, why) => {
    option(`Pay & watch · ${price}`, async () => { await api("/api/focus/pass", { method: "POST", body: JSON.stringify({ domain: d.host || d.domain }) }); go(); });
    if (!enabled) { const b = $("options").lastChild; b.disabled = true; b.title = why; b.textContent = `Pay & watch · ${why}`; }
  };
  if (d.budget) {
    const b = f.budgets.find((x) => x.id === d.budget);
    // A site with a start cost (the live app before Focus v2: YouTube −60) says so: never call paid time "free".
    if (b?.canStart) option(b.startCost ? `Start ${b.name} · ${mins(b.remainingSeconds)} min · −${b.startCost} RP` : `Use free minutes · ${mins(b.remainingSeconds)} left today`, async () => { await api(`/api/focus/budgets/${b.id}/start`, { method: "POST" }); go(); });
    pay(!!d.canPay, "after your free minutes");
    if (d.videoLearning) {
      option("It's for learning (one video)", async () => ask("Paste the video link. The local AI checks the title.", "https://www.youtube.com/watch?v=…", /[?&]v=|youtu\.be\/|\/shorts\//.test(url) ? url : "", async (v) => {
        say("Checking…"); const r = await api("/api/focus/learning", { method: "POST", body: JSON.stringify({ url: v }) }); say(`Opening “${r.title}”`); location.href = r.url;
      }));
    }
    return;
  }
  pay(true);
  if (d.canAsk) option("Ask for an exception", async () => ask(`Why is ${d.host || d.domain} useful to you every day? (one sentence; the AI decides, ${f.exceptions.perWeek} new a week)`, "e.g. I use it for my work every day", "", async (reason) => {
    say("The local AI is checking…");
    const r = await api("/api/focus/exception", { method: "POST", body: JSON.stringify({ domain: d.host || d.domain, reason }) });
    if (r.approved) { say(`✓ Approved: ${r.why} (${r.usedThisWeek} of ${r.perWeek} this week). Opening…`); setTimeout(go, 3000); }
    else say(`Refused: ${r.why}`, true);
  }));
})();

// While this page is open: if the site gets allowed again from anywhere (dashboard, popup, another tab), reopen it.
let reopening = false;
setInterval(async () => {
  if (reopening) return;
  try { const d = await api("/ext/decide?url=" + encodeURIComponent(url)); if (d.action === "allow" && !d.restrictVideo) { reopening = true; sessionStorage.removeItem("kz-go:" + url); go(); } } catch {}
}, 5000);
