import test from "node:test";
import assert from "node:assert/strict";
import { isBlocked, parseQuestion, blockedAnswer } from "../helper/dns.js";

function query(name, type = 1) {
  const head = Buffer.from([0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
  const labels = Buffer.concat(name.split(".").map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])));
  const tail = Buffer.alloc(5); tail[0] = 0; tail.writeUInt16BE(type, 1); tail.writeUInt16BE(1, 3);
  return Buffer.concat([head, labels, tail]);
}

test("suffix matching with allow overrides", () => {
  const b = new Set(["amazon.com", "youtube.com"]), a = new Set(["aws.amazon.com"]);
  assert.equal(isBlocked("www.youtube.com", b, a), true);
  assert.equal(isBlocked("amazon.com", b, a), true);
  assert.equal(isBlocked("console.aws.amazon.com", b, a), false);
  assert.equal(isBlocked("notyoutube.com", b, a), false);
  assert.equal(isBlocked("com", b, a), false);
});

test("parses a question and builds a 0.0.0.0 answer with the same id", () => {
  const q = query("www.netflix.com");
  const p = parseQuestion(q);
  assert.equal(p.name, "www.netflix.com"); assert.equal(p.type, 1);
  const r = blockedAnswer(q, p);
  assert.equal(r.readUInt16BE(0), 0x1234);
  assert.equal(r[2] & 0x80, 0x80, "is a response");
  assert.equal(r.readUInt16BE(6), 1, "one answer");
  assert.deepEqual([...r.subarray(r.length - 4)], [0, 0, 0, 0]);
  const r6 = blockedAnswer(query("netflix.com", 28), parseQuestion(query("netflix.com", 28)));
  assert.equal(r6.subarray(r6.length - 16).every((x) => x === 0), true);
  const h = blockedAnswer(query("netflix.com", 65), parseQuestion(query("netflix.com", 65)));
  assert.equal(h.readUInt16BE(6), 0, "HTTPS record query gets an empty answer");
});

// ("Why can't it be instant?"): the filter notices an unblock within ~1 s and records that it applied the newest
// policy (dns-state.json, read by /api/focus/ready). Run as a real separate process on a spare port (not root: no flush).
test("DNS1 the filter applies a new policy within ~1 s, honours the test overlay, and reports unblocked names in dns-state.json", async () => {
  const { spawn } = await import("node:child_process"), fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path"), dgram = await import("node:dgram");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kaizen-dns-")), POLICY = path.join(dir, "policy.json"), TEST = path.join(dir, "dns-test.json"), STATE = path.join(dir, "dns-state.json");
  fs.writeFileSync(POLICY, JSON.stringify({ blocked: ["reddit.com"], allow: [] }));
  fs.writeFileSync(TEST, JSON.stringify({ blocked: ["example.net"] }));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(process.execPath, ["helper/dns.js"], { env: { ...process.env, KAIZEN_DNS_PORT: String(port), KAIZEN_POLICY: POLICY, KAIZEN_CORE: "http://127.0.0.1:9" }, stdio: "ignore" });
  const ask = (name) => new Promise((ok) => { const s = dgram.createSocket("udp4"); s.on("message", (m) => { s.close(); ok(m.subarray(-4).join(".")); }); s.send(query(name), port, "127.0.0.1"); setTimeout(() => { try { s.close(); } catch {} ok(null); }, 3000); });
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    await wait(800);
    assert.equal(await ask("example.net"), "0.0.0.0", "the test overlay blocks");
    assert.equal(await ask("www.reddit.com"), "0.0.0.0", "the policy blocks");
    const t0 = Date.now();
    fs.writeFileSync(POLICY, JSON.stringify({ blocked: [], allow: [] }));          // Reddit unlocked
    let st = null; while (Date.now() - t0 < 3000) { await wait(100); try { st = JSON.parse(fs.readFileSync(STATE, "utf8")); if (st.freed?.includes("reddit.com")) break; } catch {} }
    assert.ok(st?.freed?.includes("reddit.com"), "the unblock is reported");
    assert.ok(Date.now() - t0 < 2500, `noticed in ${Date.now() - t0} ms`);
    assert.equal(st.policyMtime, fs.statSync(POLICY).mtimeMs, "it says WHICH policy it applied (ready waits for this)");
    assert.equal(st.flushed, false, "not root here: no flush (the real filter runs as root)");
    assert.notEqual(await ask("www.reddit.com"), "0.0.0.0", "forwarded now (not the block answer)");
  } finally { p.kill(); }
});

test("DNS2 an NXDOMAIN block answer carries an SOA with minimum 0 (no negative caching) and keeps the id", async () => {
  const { nxAnswer } = await import("../helper/dns.js");
  const qy = query("reddit.com"), q = parseQuestion(qy), r = nxAnswer(qy, q);
  assert.equal(r.readUInt16BE(0), 0x1234); assert.equal(r[3] & 0x0f, 3, "RCODE 3");
  assert.equal(r.readUInt16BE(6), 0, "no answers"); assert.equal(r.readUInt16BE(8), 1, "one authority record");
  const soa = r.subarray(q.end); assert.equal(soa.readUInt16BE(2), 6, "SOA"); assert.equal(soa.readUInt32BE(6), 0, "TTL 0");
  assert.equal(soa.readUInt32BE(soa.length - 4), 0, "minimum (negative TTL) 0");
});
