// Kaizen in-tab timer (StayFocusd-style): time counts ONLY while this tab is in front (visible) or playing audio/video.
// Every 5 s of counted time is reported; Kaizen keeps the real total, so several tabs never count double.
// Leave it for 5+ min and Kaizen closes the site at system level (time kept); come back and it reopens by itself.
(() => {
  if (window.top !== window || window.__kaizenTimer) return;
  window.__kaizenTimer = true;
  let el = null, label = "", remaining = null, pending = 0, small = localStorage.getItem("kaizen-timer-small") === "1";
  const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const playing = () => [...document.querySelectorAll("video, audio")].some((m) => !m.paused && !m.ended && !m.muted && m.readyState > 2);
  const counting = () => document.visibilityState === "visible" || playing();
  const send = (msg) => new Promise((ok) => { try { chrome.runtime.sendMessage(msg, (r) => ok(chrome.runtime.lastError ? null : r)); } catch { ok(null); } });
  function mount() {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      .p{display:flex;align-items:center;gap:10px;padding:8px 14px 8px 8px;border-radius:16px;background:#2456dd;color:#fff;border:3px solid #10162e;
        box-shadow:0 5px 0 rgba(0,0,0,.35);font:700 15px system-ui,-apple-system,sans-serif;cursor:pointer;user-select:none}
      .i{width:30px;height:30px;border-radius:10px;background:#ffd23f;border:3px solid #10162e;display:grid;place-items:center;font-size:15px}
      .t{font:800 24px ui-rounded,system-ui,sans-serif;letter-spacing:.5px;text-shadow:0 2px 0 #10162e}
      .l{font-size:12px;opacity:.85;line-height:1.1}
      .p.warn{background:#c77a00}.p.crit{background:#c4352a;animation:b 1s infinite}.p.paused{background:#55618f}.p.paused .i{background:#c9d4ff}
      @keyframes b{50%{transform:scale(1.04)}}
      .p.small .l,.p.small br{display:none}.p.small .t{font-size:18px}
    </style><div class="p" title="Kaizen: time counts only while this tab is in front. Click to shrink."><span class="i">⏱</span><span><span class="l"></span><br><span class="t"></span></span></div>`;
    el = root.querySelector(".p");
    el.classList.toggle("small", small);
    el.onclick = () => { small = !small; el.classList.toggle("small", small); localStorage.setItem("kaizen-timer-small", small ? "1" : "0"); };
    document.documentElement.appendChild(host);
    el.host = host;
  }
  function render() {
    if (remaining == null) { if (el) { el.host.remove(); el = null; } return; }
    if (!el) mount();
    const on = counting();
    el.querySelector(".l").textContent = `${label} · ${on ? "Kaizen" : "paused"}`;
    el.querySelector(".t").textContent = mmss(remaining);
    el.classList.toggle("paused", !on);
    el.classList.toggle("warn", on && remaining < 120 && remaining >= 60);
    el.classList.toggle("crit", on && remaining < 60);
  }
  async function report(seconds) {
    const r = await send({ type: "kaizen-usage", url: location.href, seconds });
    if (r && r.timer) { label = r.timer.label; remaining = r.timer.remainingSeconds; if (remaining <= 0) send({ type: "kaizen-expired" }); }
    else if (r && r.timer === null) remaining = null;
    render();
  }
  // first look: is this page on a timer at all?
  send({ type: "kaizen-timer", url: location.href }).then((t) => { if (t) { label = t.label; remaining = t.remainingSeconds; render(); } });
  setInterval(() => {
    if (remaining == null) return;
    if (counting()) { remaining -= 1; pending += 1; if (remaining <= 0) { report(pending); pending = 0; } }
    if (pending >= 5) { report(pending); pending = 0; }
    render();
  }, 1000);
  setInterval(() => { if (remaining == null) send({ type: "kaizen-timer", url: location.href }).then((t) => { if (t) { label = t.label; remaining = t.remainingSeconds; render(); } }); }, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && remaining != null) report(0); render(); });
})();
