import "./_env.js";
import test from "node:test";
import assert from "node:assert/strict";
import { _resetDb, getDb } from "../src/db.js";
import { openSeason, recordDay, closeSeason, listSeasons } from "../src/history.js";
import { rankView, sampleSeason } from "../src/rank.js";

test("ranked history: every season stays viewable, scored days are permanent", () => {
  _resetDb();
  const sample = sampleSeason().filter((d) => !d.live);
  openSeason({ n: 1, name: "Season 1", start: "2027-01-01", end: "2027-01-31", startRp: 0, rules: { shares: { focus: 40, learning: 60 } } });
  for (const d of sample) recordDay(1, d);
  const c = closeSeason(1);
  assert.equal(c.end, sample.at(-1).rpAfter);
  openSeason({ n: 2, name: "Season 2", start: "2027-02-01", end: "2027-02-28", startRp: c.resetRp, rules: { shares: { focus: 40, learning: 60 } } });
  recordDay(2, { ...sample[0], date: "2027-02-01", day: 1, rpBefore: c.resetRp, rpAfter: c.resetRp + 50, delta: 50 });

  assert.deepEqual(listSeasons().map((s) => [s.n, s.closed, s.days]), [[1, true, sample.length], [2, false, 1]]);
  const past = rankView({ season: 1 });
  assert.equal(past.preview, false);
  assert.equal(past.days.length, sample.length);
  assert.equal(past.stats.wins + past.stats.losses, sample.length);
  assert.equal(past.season.daysLeft, 0);
  assert.equal(past.today, null, "a past season has no live day");
  const cur = rankView();
  assert.equal(cur.season.n, 2);
  assert.equal(cur.rank.peakEver, past.rank.peak, "all-time peak looks across seasons");
  assert.deepEqual(cur.disciplines.map((d) => [d.id, d.share]), [["focus", 40], ["learning", 60]], "uses the season's own rule snapshot");

  assert.throws(() => recordDay(2, { ...sample[0], date: "2027-02-01", day: 1, rpBefore: 0, rpAfter: 0, delta: 0 }), /UNIQUE|constraint/i);
  assert.throws(() => getDb().prepare("UPDATE rank_days SET delta = 999").run(), /permanent/);
  assert.throws(() => getDb().prepare("DELETE FROM rank_days").run(), /permanent/);
});
