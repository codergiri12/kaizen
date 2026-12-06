// Release 1 (DE): the Kaizen day ends at the configured day start (03:30 — "anything before 3:30 is the old
// day"). These run with an explicit day start, whatever the shipped config says.
import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as T from "../src/time.js";

const at = (s) => new Date(s).getTime();
const with330 = (fn) => { const was = T.dayStartsAt(); T._setDayStart("03:30"); try { fn(); } finally { T._setDayStart(was); } };
const show = (ms) => { const d = new Date(ms); return `${T.addDays(T.localDate(ms), 0)} ${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

test("DE1 which Kaizen day a moment belongs to (day starts 03:30)", () => with330(() => {
  const cases = { "2026-12-05T03:29": "2026-12-04", "2026-12-05T03:30": "2026-12-05", "2026-12-05T23:59": "2026-12-05", "2026-12-06T00:00": "2026-12-05",
    "2026-12-06T02:00": "2026-12-05", "2026-12-06T03:29": "2026-12-05", "2026-12-06T03:30": "2026-12-06" };
  for (const [s, day] of Object.entries(cases)) assert.equal(T.localDate(at(s)), day, s);
}));

test("DE2 day start / day end / week / month boundaries", () => with330(() => {
  assert.equal(T.startOfDay(at("2026-12-06T02:00")), at("2026-12-05T03:30"), "01:00–03:29 belongs to the previous day");
  assert.equal(T.nextMidnight(at("2026-12-06T02:00")), at("2026-12-06T03:30"), "that day ends at 03:30");
  assert.equal(T.nextMidnight(at("2026-12-05T10:00")), at("2026-12-06T03:30"));
  assert.equal(T.weekStart(at("2026-12-07T02:00")), at("2026-11-30T03:30"), "Monday 02:00 is still last week");
  assert.equal(T.weekStart(at("2026-12-07T03:31")), at("2026-12-07T03:30"), "a new week from Monday 03:30");
  assert.equal(T.localDate(at("2027-01-01T01:00")), "2026-12-31", "the 1st before 03:30 is still the previous month (season)");
  assert.equal(T.localDate(at("2027-01-01T03:30")), "2027-01-01");
}));

test("DE9 a clock time on a Kaizen day: times before the day start are the night AFTER the date", () => with330(() => {
  assert.equal(T.dayTime("2026-12-05", "07:00"), at("2026-12-05T07:00"));
  assert.equal(T.dayTime("2026-12-05", "23:30"), at("2026-12-05T23:30"));
  assert.equal(T.dayTime("2026-12-05", "01:00"), at("2026-12-06T01:00"), "a habit due by 01:00 on the 5th = the night after");
  assert.ok(T.laterHM("01:00", "23:00"), "01:00 comes after 23:00 in the day");
  assert.ok(T.laterHM("01:00", "06:00"), "at 01:00 a 06:00 deadline has PASSED (it used to read as 'not yet')");
  assert.ok(!T.laterHM("05:00", "06:00"));
  assert.equal(T.dayMin("03:30"), 0); assert.equal(T.dayMin("03:29"), 1439); assert.equal(T.dayMin("junk"), -1);
}));

test("DE1b with the day start at 00:00 everything is plain calendar days (the old behaviour)", () => {
  const was = T.dayStartsAt(); T._setDayStart("00:00");
  try {
    assert.equal(T.localDate(at("2026-12-06T00:00")), "2026-12-06");
    assert.equal(T.nextMidnight(at("2026-12-05T10:00")), at("2026-12-06T00:00"));
    assert.ok(!T.laterHM("01:00", "06:00"));
  } finally { T._setDayStart(was); }
});

test("DE16 daylight-saving days never lose or double a Kaizen day (US time zone, 03:30 start)", () => {
  // Spring forward (8 Mar 2026: 02:00 → 03:00) and fall back (02:00 → 01:00), New York time, run in a child process.
  const code = `import("${new URL("../src/time.js", import.meta.url).href}").then((T) => { const out = [];
    for (const [from, to] of [["2026-03-07T12:00", "2026-03-10T12:00"], ["2026-10-31T12:00", "2026-11-03T12:00"]]) {
      const days = new Set(); for (let t = new Date(from).getTime(); t < new Date(to).getTime(); t += 15 * 60000) days.add(T.localDate(t));
      const ends = [...days].map((d) => T.dayStart(T.addDays(d, 1)) - T.dayStart(d));
      out.push({ days: [...days], hours: ends.map((ms) => ms / 3600000) }); }
    console.log(JSON.stringify(out)); });`;
  const r = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ: "America/New_York", KAIZEN_DAY_START: "03:30" } }).toString());
  assert.deepEqual(r[0].days, ["2026-03-07", "2026-03-08", "2026-03-09", "2026-03-10"], "spring: consecutive days, none skipped");
  assert.deepEqual(r[1].days, ["2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03"], "fall: consecutive days, none doubled");
  assert.deepEqual(r[0].hours.slice(0, 3), [23, 24, 24], "the Kaizen day holding the 02:00 jump (7 Mar, 03:30 → 03:30) is 23 h long, not lost");
  assert.deepEqual(r[1].hours.slice(0, 3), [25, 24, 24], "the Kaizen day holding the 02:00 repeat is 25 h long, not doubled");
});

test("DE18 a check-in window never crosses the day end; time + lock is capped at the day's last minute", () => with330(() => {
  assert.equal(T.plusHM("03:00", 60), "03:29", "03:00 + 60 min used to wrap to 04:00 (read as early in the day: closed all day, open 23 h early)");
  assert.equal(T.plusHM("01:00", 240), "03:29");
  assert.equal(T.plusHM("23:00", 30), "23:30");
  assert.equal(T.plusHM("06:30", 30), "07:00");
}));

test("NB15 chat phrases that point at an earlier day are recognised (and habit names / look-alikes are not)", () => with330(() => {
  const now = at("2026-12-05T10:00");   // Saturday
  const back = (s, ig = []) => T.pastDayRef(s, now, ig);
  assert.equal(back("gym last night"), 1); assert.equal(back("gym yesterday"), 1); assert.equal(back("gym 2 days ago"), 2);
  assert.equal(back("gym on monday"), 5); assert.equal(back("gym on mon"), 5); assert.equal(back("gym last week"), 7);
  assert.equal(back("gym on 3 dec"), 2); assert.equal(back("gym dec 4th"), 1); assert.equal(back("gym 2026-12-04"), 1);
  for (const s of ["gym today", "gym on sat", "gym on 5 dec", "gym 2026-12-05", "sun lamp 10 min", "3 marathons", "30 min learned arrays"]) assert.equal(back(s), 0, s);
  assert.equal(back("done sunday reset", ["Sunday reset"]), 0, "a habit's own name is not a day");
  assert.equal(T.pastDayRef("gym last night", at("2026-12-06T01:00")), 0, "before the day start, last night is still today");
}));
