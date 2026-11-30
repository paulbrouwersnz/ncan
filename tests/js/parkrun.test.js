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

test('a line for each course run more than once; the one-off courses as points only', () => {
  const lines = P.series(RS.filter((r) => !r.junior));
  assert.deepStrictEqual(lines.map((l) => [l.name, l.line, l.runs.length]),
    [['Lakeside', true, 2], ['Other courses', false, 4]]);
  assert.deepStrictEqual(lines[0].runs.map((r) => r.date), ['2026-11-21', '2026-11-28']);   // oldest first
  assert.strictEqual(lines[1].colour, 'other');
  // one one-off course keeps its own name, still points only
  const one = P.series([run('Lakeside', '2026-01-01', 1500), run('Lakeside', '2026-02-01', 1490), run('Hilltop', '2026-03-01', 1520)]);
  assert.deepStrictEqual(one.map((l) => [l.name, l.line]), [['Lakeside', true], ['Hilltop', false]]);
  // every course its own colour, stepping round the wheel in the key's order
  const many = [];
  for (let i = 0; i < 12; i++) { many.push(run('Course ' + i, '2026-01-01', 1500), run('Course ' + i, '2026-02-01', 1500)); }
  const ls = P.series(many);
  assert.strictEqual(new Set(ls.map((l) => l.colour)).size, 12);
  assert.strictEqual(ls[0].colour, P.shade(0, 12));
  assert.strictEqual(ls[11].colour, 'hsl(30, 58%, 38%)');
});

test('pace is per kilometre: 5 km for parkrun, 2 km for junior parkrun', () => {
  assert.strictEqual(P.pace(run('Lakeside', '2026-01-01', 1500)), 300);
  assert.strictEqual(P.pace(run('Lakeside juniors', '2026-01-01', 598, { junior: true })), 299);
  assert.strictEqual(P.paceText(291.6), '4:52 /km');
});

test('the axis takes round steps either side', () => {
  const ax = P.axis(1350, 1600, 5);
  assert.ok(ax.lo < 1350 && ax.hi > 1600);
  // the ends hug the values: 19:42 to 47:32 doesn't start at 10:00
  const wide = P.axis(1182, 2852, 5);
  assert.ok(wide.lo >= 1050 && wide.lo < 1182, String(wide.lo));
  assert.ok(wide.ticks.every((v) => v >= wide.lo && v <= wide.hi));
  assert.ok(ax.ticks.length >= 3 && ax.ticks.length <= 8);
  assert.strictEqual((ax.ticks[1] - ax.ticks[0]) % 30, 0);
});

test('every course gets its own colour, however many', () => {
  [1, 2, 12, 13, 30, 60, 72, 100].forEach((n) => {
    const cs = Array.from({ length: n }, (_, i) => P.shade(i, n));
    assert.strictEqual(new Set(cs).size, n, n + ' courses');
    assert.strictEqual(cs[0], 'var(--accent)');
  });
});
