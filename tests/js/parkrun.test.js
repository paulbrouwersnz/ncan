// The parkrun tab's data helpers (assets/js/parkrun.js), with made-up results.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../../assets/js/parkrun.js');

const run = (event, date, seconds, more) => Object.assign({ event, date, seconds, junior: false, pb: false, age_grade: 60 }, more);
const RS = [
  run('Lakeside', '2026-11-28', 1461),
  run('Lakeside', '2026-11-21', 1449, { pb: true }),
  run('Riverbank', '2026-08-15', 1350, { pb: true, age_grade: 72.5 }),
  run('Hilltop', '2026-01-10', 1500),
  run('Beachfront', '2025-12-01', 1520),
  run('Forest', '2025-11-01', 1600),
  run('Lakeside juniors', '2026-08-16', 598, { junior: true, age_grade: 71.1 }),
];

test('times read as parkrun writes them', () => {
  assert.strictEqual(P.clock(1461), '24:21');
  assert.strictEqual(P.clock(598), '9:58');
  assert.strictEqual(P.clock(3910), '1:05:10');
  assert.strictEqual(P.day('2026-11-28'), '28 Nov 2026');
});

test('the summary counts courses and keeps 5 km and 2 km apart', () => {
  const s = P.summary(RS);
  assert.deepStrictEqual([s.runs, s.fives, s.juniors, s.courses.length], [7, 6, 1, 6]);
  assert.strictEqual(s.courses[0].event, 'Lakeside');          // the most run first
  assert.strictEqual(s.courses[0].best.seconds, 1449);
  assert.strictEqual(s.fastest.event, 'Riverbank');
  assert.strictEqual(s.juniorFastest.seconds, 598);
  assert.strictEqual(s.bestAge.age_grade, 72.5);
  assert.strictEqual(s.latest.date, '2026-11-28');
});

test('a line for each of the courses run most, the rest together, oldest first', () => {
  const lines = P.series(RS.filter((r) => !r.junior));
  assert.strictEqual(lines.length, P.COURSES_SHOWN + 1);
  assert.strictEqual(lines[0].name, 'Lakeside');
  assert.deepStrictEqual(lines[0].runs.map((r) => r.date), ['2026-11-21', '2026-11-28']);
  assert.strictEqual(lines[lines.length - 1].name, 'Riverbank');   // one left over keeps its name (ties by name)
  const two = P.series(RS.filter((r) => !r.junior).concat([run('Valley', '2025-10-01', 1700)]));
  assert.strictEqual(two[two.length - 1].name, 'Other courses');
  assert.strictEqual(two[two.length - 1].runs.length, 2);
});

test('the axis takes round steps either side', () => {
  const ax = P.axis(1350, 1600, 5);
  assert.ok(ax.lo <= 1350 && ax.hi >= 1600);
  assert.ok(ax.ticks.length >= 3 && ax.ticks.length <= 8);
  assert.strictEqual((ax.ticks[1] - ax.ticks[0]) % 30, 0);
});
