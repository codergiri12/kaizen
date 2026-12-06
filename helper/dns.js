#!/usr/bin/env node
// Kaizen DNS helper — the only part that runs as root.
// Answers every DNS lookup on this Mac: blocked names get 0.0.0.0 / ::, everything else is
// forwarded to Cloudflare's family resolvers (which also block adult sites).
// It only reads the policy file Kaizen core writes, so it keeps working when core is down.
import { execFile } from "node:child_process";
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

const PORT = Number(process.env.KAIZEN_DNS_PORT || 53);
const HOST = process.env.KAIZEN_DNS_HOST || "127.0.0.1";
const POLICY = process.env.KAIZEN_POLICY || "/Users/Shared/kaizen-policy.json";
const UPSTREAM = (process.env.KAIZEN_UPSTREAM || "1.1.1.3,1.0.0.3").split(",");
const CORE = process.env.KAIZEN_CORE || "http://127.0.0.1:4318";
const log = (...a) => console.log(new Date().toISOString(), ...a);
const CANARY = "kaizen-canary.invalid";               // always blocked: Kaizen core asks for it to prove the filter is alive
const DISABLED_FLAG = process.env.KAIZEN_DISABLED_FLAG || "/Library/Application Support/Kaizen/disabled"; // written by uninstall.sh only
// Test overlay (e2e only): extra names to block, and `flush: false` to time the old behaviour. Never written by Kaizen itself.
const TEST = process.env.KAIZEN_DNS_TEST || path.join(path.dirname(POLICY), "dns-test.json");
// What this filter has applied (read by core's /api/focus/ready): the policy it loaded and whether caches were flushed after it.
const STATE = process.env.KAIZEN_DNS_STATE || path.join(path.dirname(POLICY), "dns-state.json");

// ---------- policy ----------
let blocked = new Set(), allow = new Set(), mtime = 0, tmtime = 0, busy = false;
// How a blocked name is answered: "zero" (0.0.0.0 / ::, Chromium browsers cache it ~1 min) or "nxdomain" (no such name, with a
// 0-second negative lifetime: nothing caches the block, so an unblock is instant). Policy field `answer` (core writes it), the
// test overlay can set its own for its names. And how caches are nudged after an unblock: policy / overlay field `nudge`.
let answerStyle = "zero", overlay = new Set(), overlayStyle = "zero", nudge = "pair";
function loadPolicy() {
  if (busy) return;                                    // a flush is running; the next tick picks up anything newer
  try {
    const st = fs.statSync(POLICY);
    let tm = 0; try { tm = fs.statSync(TEST).mtimeMs; } catch {}
    if (st.mtimeMs === mtime && tm === tmtime) return;
    const p = JSON.parse(fs.readFileSync(POLICY, "utf8"));
    let t = {}; if (tm) { try { t = JSON.parse(fs.readFileSync(TEST, "utf8")); } catch {} }
    const nb = new Set([...(p.blocked || []), ...(t.blocked || [])]), na = new Set(p.allow || []);
    // Names that just became reachable (unblocked, or newly allowed).
    const freed = [...blocked].filter((d) => !nb.has(d)).concat([...na].filter((d) => !allow.has(d)));
    const first = mtime === 0 || mtime === -1;
    blocked = nb; allow = na; mtime = st.mtimeMs; tmtime = tm;
    answerStyle = p.answer === "nxdomain" ? "nxdomain" : "zero";
    overlay = new Set(t.blocked || []); overlayStyle = t.answer ? (t.answer === "nxdomain" ? "nxdomain" : "zero") : answerStyle;
    nudge = ["none", "pair", "toggle"].includes(t.nudge) ? t.nudge : ["none", "pair", "toggle"].includes(p.nudge) ? p.nudge : "pair";
    log(`policy loaded: ${blocked.size} blocked, ${allow.size} allowed${tm ? ` (test overlay: ${(t.blocked || []).length})` : ""}`);
    const flush = !first && freed.length && t.flush !== false && process.getuid?.() === 0;
    if (!flush) return writeState(false, freed);
    busy = true;
    flushCaches(freed).then(() => writeState(true, freed)).finally(() => { busy = false; });
  } catch (e) { if (mtime !== -1) log("policy not readable, forwarding only:", e.message); mtime = -1; }
}
function writeState(flushed, freed) {
  try { fs.writeFileSync(STATE, JSON.stringify({ policyMtime: mtime, testMtime: tmtime, flushed, freed: freed.slice(0, 20), answer: answerStyle, nudge, at: Date.now() })); fs.chmodSync(STATE, 0o644); } catch {}
}

// ---------- unblock = instant ("Why can't it be instant?") ----------
// While a name was blocked, macOS (10 s) and the browsers cached "0.0.0.0". Chromium browsers (Brave, Chrome) keep their own
// DNS cache for about a minute and only drop it when the system's DNS settings change. So right after something is
// unblocked: flush macOS's cache and nudge the DNS settings (add a search domain, put the old ones back) so they flush too.
const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 8000 }, (e, out) => ok(e ? "" : String(out))));
export async function flushCaches(freed = []) {
  const t0 = Date.now();
  await run("/usr/bin/dscacheutil", ["-flushcache"]);
  await run("/usr/bin/killall", ["-HUP", "mDNSResponder"]);
  const services = nudge === "none" ? [] : (await sh(["-listallnetworkservices"])).split("\n").slice(1).map((x) => x.trim()).filter((x) => x && !x.startsWith("*"));
  const MARK = "kaizen-flush.invalid";
  for (const svc of services) {
    const cur = (await sh(["-getsearchdomains", svc])).trim();
    const list = !cur || /aren't any/i.test(cur) ? [] : cur.split(/\s+/), others = list.filter((d) => d !== MARK);
    if (nudge === "pair") { await sh(["-setsearchdomains", svc, MARK]); await sh(["-setsearchdomains", svc, ...(list.length ? list : ["Empty"])]); }
    else await sh(["-setsearchdomains", svc, ...(list.includes(MARK) ? (others.length ? others : ["Empty"]) : [...others, MARK])]);   // toggle: a lasting change
  }
  log(`[${nudge}] unblocked ${freed.slice(0, 4).join(", ")}${freed.length > 4 ? ` +${freed.length - 4}` : ""}: caches flushed in ${Date.now() - t0} ms`);
}
export function isBlocked(name, b = blocked, a = allow) {
  if (name.toLowerCase() === CANARY) return true;
  const labels = name.toLowerCase().replace(/\.$/, "").split(".");
  for (let i = 0; i < labels.length - 1; i++) { if (a.has(labels.slice(i).join("."))) return false; }
  for (let i = 0; i < labels.length - 1; i++) { if (b.has(labels.slice(i).join("."))) return true; }
  return false;
}

// ---------- wire format ----------
export function parseQuestion(buf) {
  if (buf.length < 17) return null;
  let off = 12; const labels = [];
  while (off < buf.length) {
    const len = buf[off];
    if (len === 0) { off++; break; }
    if (len & 0xc0) return null;
    labels.push(buf.toString("ascii", off + 1, off + 1 + len)); off += 1 + len;
  }
  if (off + 4 > buf.length) return null;
  return { name: labels.join("."), type: buf.readUInt16BE(off), cls: buf.readUInt16BE(off + 2), end: off + 4 };
}
export function blockedAnswer(query, q) {
  const question = query.subarray(12, q.end);
  const rdata = q.type === 1 ? Buffer.alloc(4) : q.type === 28 ? Buffer.alloc(16) : null; // A → 0.0.0.0, AAAA → ::
  const head = Buffer.alloc(12);
  query.copy(head, 0, 0, 2);                                   // id
  head[2] = 0x80 | (query[2] & 0x79);                          // QR=1, keep opcode + RD
  head[3] = 0x80;                                              // RA=1, RCODE=0
  head.writeUInt16BE(1, 4); head.writeUInt16BE(rdata ? 1 : 0, 6);
  if (!rdata) return Buffer.concat([head, question]);           // NODATA for HTTPS/other types
  const ans = Buffer.alloc(12);
  ans.writeUInt16BE(0xc00c, 0); ans.writeUInt16BE(q.type, 2); ans.writeUInt16BE(1, 4);
  ans.writeUInt32BE(10, 6); ans.writeUInt16BE(rdata.length, 10);
  return Buffer.concat([head, question, ans, rdata]);
}
/** "No such name" with an SOA whose minimum is 0: resolvers and browsers keep no negative cache of the block. */
export function nxAnswer(query, q) {
  const head = Buffer.alloc(12);
  query.copy(head, 0, 0, 2);
  head[2] = 0x80 | (query[2] & 0x79); head[3] = 0x83;          // QR=1 · RA=1, RCODE=3 (NXDOMAIN)
  head.writeUInt16BE(1, 4); head.writeUInt16BE(1, 8);          // 1 question · 1 authority (the SOA)
  const rdata = Buffer.concat([Buffer.from([0, 0]), Buffer.alloc(20)]);   // mname ".", rname ".", serial … minimum = 0
  const rr = Buffer.alloc(12);
  rr.writeUInt16BE(0xc00c, 0); rr.writeUInt16BE(6, 2); rr.writeUInt16BE(1, 4); rr.writeUInt32BE(0, 6); rr.writeUInt16BE(rdata.length, 10);
  return Buffer.concat([head, query.subarray(12, q.end), rr, rdata]);
}
function servfail(query) {
  const r = Buffer.from(query); r[2] = 0x80 | (query[2] & 0x79); r[3] = 0x82; return r;
}

// ---------- forwarding ----------
function forwardUdp(query, i = 0) {
  return new Promise((resolve) => {
    if (i >= UPSTREAM.length) return resolve(servfail(query));
    const s = dgram.createSocket("udp4");
    const timer = setTimeout(() => { s.close(); resolve(forwardUdp(query, i + 1)); }, 2500);
    s.on("message", (msg) => { clearTimeout(timer); s.close(); resolve(msg); });
    s.on("error", () => { clearTimeout(timer); s.close(); resolve(forwardUdp(query, i + 1)); });
    s.send(query, 53, UPSTREAM[i]);
  });
}
function forwardTcp(query, i = 0) {
  return new Promise((resolve) => {
    if (i >= UPSTREAM.length) return resolve(servfail(query));
    const sock = net.connect(53, UPSTREAM[i]);
    let buf = Buffer.alloc(0), done = false;
    const finish = (v) => { if (done) return; done = true; sock.destroy(); resolve(v); };
    sock.setTimeout(4000, () => finish(null));
    sock.on("connect", () => { const len = Buffer.alloc(2); len.writeUInt16BE(query.length); sock.write(Buffer.concat([len, query])); });
    sock.on("data", (d) => { buf = Buffer.concat([buf, d]); if (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) finish(buf.subarray(2, 2 + buf.readUInt16BE(0))); });
    sock.on("error", () => finish(null));
    sock.on("close", () => finish(null));
  }).then((r) => r || (i + 1 < UPSTREAM.length ? forwardTcp(query, i + 1) : servfail(query)));
}

// ---------- reporting ----------
let pending = new Set();
function report(name) { pending.add(name); }
setInterval(() => {
  if (!pending.size) return;
  const hosts = [...pending].slice(0, 50); pending = new Set();
  const req = http.request(`${CORE}/hooks/dns-block`, { method: "POST", headers: { "Content-Type": "application/json" }, timeout: 2000 });
  req.on("error", () => {}); req.on("timeout", () => req.destroy());
  req.end(JSON.stringify({ hosts }));
}, 3000).unref();

export async function answer(query, transport = "udp") {
  const q = parseQuestion(query);
  if (q && q.cls === 1 && !q.name.endsWith(".arpa") && !q.name.endsWith(".local") && isBlocked(q.name)) {
    if (q.type === 1 || q.type === 28) report(q.name);
    // The canary always answers 0.0.0.0 (core's health check reads it); test-overlay names use the overlay's style.
    const style = q.name.toLowerCase() === CANARY ? "zero" : isBlocked(q.name, overlay, new Set()) ? overlayStyle : answerStyle;
    return style === "nxdomain" ? nxAnswer(query, q) : blockedAnswer(query, q);
  }
  return transport === "tcp" ? forwardTcp(query) : forwardUdp(query);
}

// ---------- self-repair: keep every active network pointed at this filter ----------
const sh = (args) => new Promise((ok) => execFile("/usr/sbin/networksetup", args, { timeout: 8000 }, (e, out) => ok(e ? "" : String(out))));
function postTamper(detail) {
  const req = http.request(`${CORE}/hooks/tamper`, { method: "POST", headers: { "Content-Type": "application/json" }, timeout: 2000 });
  req.on("error", () => {}); req.on("timeout", () => req.destroy());
  req.end(JSON.stringify({ kind: "dns_changed", detail }));
}
let firstPass = true; // the install itself switches DNS over: don't report that as tamper
export async function repairDns() {
  if (fs.existsSync(DISABLED_FLAG)) return;
  const quiet = firstPass; firstPass = false;
  const services = (await sh(["-listallnetworkservices"])).split("\n").slice(1).map((x) => x.trim()).filter((x) => x && !x.startsWith("*"));
  for (const svc of services) {
    const cur = (await sh(["-getdnsservers", svc])).trim();
    if (cur.split(/\s+/).includes("127.0.0.1")) continue;
    await sh(["-setdnsservers", svc, "127.0.0.1"]);
    log(`repaired DNS on ${svc} (was: ${cur.replace(/\n/g, " ")})`);
    if (!quiet) postTamper(`Mac DNS on ${svc} was changed away from Kaizen (repaired)`);
  }
}

// ---------- servers ----------
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  loadPolicy();
  setInterval(loadPolicy, 1000).unref();   // an unblock reaches the filter within a second
  if (process.getuid?.() === 0) { setTimeout(repairDns, 5000); setInterval(repairDns, 30000).unref(); }
  const udp = dgram.createSocket("udp4");
  udp.on("message", async (msg, rinfo) => { try { udp.send(await answer(msg), rinfo.port, rinfo.address); } catch (e) { log("udp error", e.message); } });
  udp.on("error", (e) => { log("udp server error", e.message); process.exit(1); });
  udp.bind(PORT, HOST, () => log(`kaizen dns on ${HOST}:${PORT} udp, upstream ${UPSTREAM.join(", ")}, policy ${POLICY}`));
  const tcp = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on("data", async (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
        const msg = buf.subarray(2, 2 + buf.readUInt16BE(0)); buf = buf.subarray(2 + msg.length);
        const out = await answer(Buffer.from(msg), "tcp");
        const len = Buffer.alloc(2); len.writeUInt16BE(out.length); sock.write(Buffer.concat([len, out]));
      }
    });
    sock.on("error", () => {});
    sock.setTimeout(10000, () => sock.destroy());
  });
  tcp.on("error", (e) => log("tcp server error", e.message));
  tcp.listen(PORT, HOST, () => log(`kaizen dns on ${HOST}:${PORT} tcp`));
}
