// "Why is today a loss / win right now?" ("the reasoning of losing as some info btn … on Today's match, and in
// Ranked too"). Shows the engine's own win checks (t.checks) in plain words. Home and Ranked set window.KZ_MATCH_NOW.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sign = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n || 0)).toLocaleString("en-IN")}`;

/** The checks come from the scoring engine itself (t.checks: { ok, text, help }), the same list that decides the day, so a
 * new rule shows up here by itself. Nothing in this file knows any rule. */
export const matchChecks = (t) => (!t || t.result === "rest" ? [] : t.checks || null);

export function openMatchWhy(t = window.KZ_MATCH_NOW) {
  if (!t) return;
  let d = document.getElementById("matchWhy");
  if (!d) {
    d = document.createElement("dialog"); d.id = "matchWhy"; d.className = "ec-modal mw-modal"; document.body.appendChild(d);
    d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-mwclose]")) d.close(); });
  }
  const rest = t.result === "rest", checks = matchChecks(t) || [], win = !rest && t.result === "win";
  const old = !rest && !t.checks;   // a server from before the checks list (only for a moment during an update)
  const proj = t.projected ?? t.delta ?? 0;
  d.innerHTML = `<div class="mw">
    <h2>${rest ? "Rest day" : win ? "Winning right now" : "Losing right now"}</h2>
    <p class="mw-sub">${rest ? "This day doesn't count: no win, no loss." : win ? "Every check passes. Each extra habit still adds RP." : `To win, <b>every</b> check must pass:`}</p>
    ${old ? `<p class="mw-sub">The reasons are loading: reopen this in a moment.</p>` : ""}
    ${checks.length ? `<ul class="mw-list">${checks.map((c) => `<li class="${c.ok ? "ok" : "bad"}"><i>${c.ok ? "✓" : "✗"}</i><span><b>${esc(c.text)}</b>${c.help ? `<small>${esc(c.help)}</small>` : ""}</span></li>`).join("")}</ul>` : ""}
    ${rest ? "" : `<p class="mw-rp">If the day ended now: <b style="color:${proj >= 0 ? "#2fe3c0" : "#ff7a59"}">${sign(proj)} RP</b>${win ? "" : " (a lost day pays nothing for what you did; misses still cost)"}</p>`}
    <button class="btn primary" type="button" data-mwclose="1">OK</button></div>`;
  if (!d.open) d.showModal();
}

/** One click handler for every ⓘ with data-matchwhy (bound once). */
export function bindMatchWhy() {
  if (window.__mwBound) return; window.__mwBound = true;
  document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-matchwhy]"); if (!b) return; e.preventDefault(); e.stopPropagation(); openMatchWhy(); }, true);
}
