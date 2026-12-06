// Host helpers. No public-suffix library (zero deps): a short list covers the sites that matter here.
const TWO_LEVEL = new Set([
  "co.in", "net.in", "org.in", "gov.in", "ac.in", "edu.in", "res.in", "nic.in", "firm.in", "gen.in", "ind.in",
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.jp", "com.br", "com.sg", "com.my",
  "co.nz", "co.za", "com.mx", "com.tr", "com.cn", "com.hk", "com.tw", "co.kr", "co.id", "com.pk", "com.bd",
]);

export function normalize(input) {
  let h = String(input || "").trim().toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(h)) { try { h = new URL(h).hostname; } catch { return ""; } }
  h = h.split("/")[0].split("?")[0].split("#")[0].replace(/:\d+$/, "").replace(/\.$/, "");
  return h.replace(/^www\./, "");
}

export function registrable(host) {
  const h = normalize(host);
  if (!h || isInternal(h)) return h;
  const parts = h.split(".");
  if (parts.length <= 2) return h;
  const last2 = parts.slice(-2).join(".");
  return TWO_LEVEL.has(last2) ? parts.slice(-3).join(".") : last2;
}

/** host itself, then each parent down to the registrable domain: a.b.example.com → [a.b.example.com, b.example.com, example.com] */
export function lineage(host) {
  const h = normalize(host);
  const reg = registrable(h);
  const out = [];
  let cur = h;
  while (cur && cur.length >= reg.length) {
    out.push(cur);
    if (cur === reg) break;
    cur = cur.slice(cur.indexOf(".") + 1);
  }
  return out;
}

export const matchesSuffix = (host, domain) => host === domain || host.endsWith("." + domain);

export function isInternal(h) {
  return !h || h === "localhost" || h.endsWith(".local") || h.endsWith(".localhost") || h.endsWith(".internal")
    || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":") || !h.includes(".");
}
