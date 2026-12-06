const CORE = "http://127.0.0.1:4318";
const $ = (id) => document.getElementById(id);
const api = async (path, opts = {}) => {
  const r = await fetch(CORE + path, { ...opts, headers: { "Content-Type": "application/json" } });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Something went wrong");
  return j;
};
const say = (t, err) => { $("msg").textContent = t; $("msg").className = "msg" + (err ? " err" : ""); };

chrome.tabs.query({ active: true, currentWindow: true }, async ([tab]) => {
  let url = tab?.url || "";
  if (url.startsWith(chrome.runtime.getURL("block.html"))) url = new URL(url).searchParams.get("u") || url;
  if (!/^https?:/.test(url)) { $("site").textContent = "—"; $("state").textContent = "Not a website."; $("allow").disabled = $("block").disabled = true; }
  try {
    const f = await api("/api/focus");
    $("budgets").textContent = f.budgets.map((b) => `${b.name}: ${b.active ? Math.round(b.remainingSeconds / 60) + " min left (open)" : b.canStart ? Math.round(b.remainingSeconds / 60) + " min available" : "used up"}`).join(" · ");
    if (!/^https?:/.test(url)) return;
    const d = await api("/ext/decide?url=" + encodeURIComponent(url));
    $("site").textContent = d.domain || d.host;
    const b = d.budget && f.budgets.find((x) => x.id === d.budget);
    const left = (t) => { const sec = Math.max(0, Math.round((t - Date.now()) / 1000)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} left`; };
    // Timed = a timed site, or a site open on a running timer (e.g. the 30-min pass). d.pass is only today's pass SUMMARY.
    if (b || (d.action === "allow" && d.timer) || d.resumable) {
      // A timed site (Reddit/YouTube or a 30-min pass): show the session, no Allow/Block (that would be a loophole).
      const mm = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
      $("state").textContent = d.action === "allow" && d.timer ? `${d.timer.label} · ${mm(d.timer.remainingSeconds)} left (counts only while in front)`
        : d.resumable ? `${b ? b.name : "Pass"} · paused · ${mm(d.remainingSeconds)} left`
        : b ? `${b.name} · ${b.canStart ? `${Math.round(b.remainingSeconds / 60)} min available today` : "used up for today"}` : "On a timer";
      document.querySelector(".row").hidden = true;
    } else {
      $("state").textContent = `${d.categoryName || "Unsorted"} · ${d.action === "block" ? "blocked" : "allowed"}`;
      // Only the action that makes sense here (contextual buttons): Block on an allowed site, Allow on a blocked one.
      $(d.action === "block" ? "block" : "allow").hidden = true;
    }
    if (d.locked) $("allow").disabled = true;
    $("block").onclick = async () => { try { await api("/api/focus/rules", { method: "POST", body: JSON.stringify({ domain: d.domain, action: "block" }) }); say("Blocked."); chrome.tabs.reload(tab.id); } catch (e) { say(e.message, true); } };
    $("allow").onclick = async () => {
      const reason = prompt("Why allow it? (one line)") || "";
      try { const r = await api("/api/focus/rules", { method: "POST", body: JSON.stringify({ domain: d.domain, action: "allow", reason }) }); say(r.pending ? "Requested: opens in 1 hour unless you cancel." : "Allowed."); } catch (e) { say(e.message, true); }
    };
  } catch { $("state").textContent = "Kaizen isn't running."; }
});
