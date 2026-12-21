// Tests for Relay results (/admin/relay-results/, relays-check.js).
const test = require('node:test');
const assert = require('node:assert');
const R = require('../../assets/js/relays-check.js');

const members = [
  { name: 'Liam Parker', born: 2015, seasons: ['2026/27'], page: 12, page_name: 'Liam Parker', gender: 'boys' },
  { name: 'Ethan Ward', born: 2014, seasons: ['2025/26', '2026/27'], page: 30, page_name: 'Ethan Ward' },
  { name: 'Ava Mason', born: 2015, seasons: ['2026/27'], page: null, page_name: null },
  { name: 'Old Member', born: 2000, seasons: ['2019/20'], page: 4, page_name: 'Old Member' },
];

test('event titles name the gender, event and grade', () => {
  assert.strictEqual(R.eventTitle({ gender: 'boys', event: '4x100m', grade: 11 }), 'Boys 4x100m, Grade 11');
  assert.strictEqual(R.eventTitle({ gender: 'mixed', event: '1600m Sprint Medley', grade: null, division: 'Open' }),
    'Mixed 1600m Sprint Medley, Open');
});

test('results give the place of the field and the mark', () => {
  assert.strictEqual(R.result({ place: 3, of: 8, mark: '1:00.22' }), '3rd of 8 · 1:00.22');
  assert.strictEqual(R.result({ place: 11, of: 12, mark: '5:25.58' }), '11th of 12 · 5:25.58');
  assert.strictEqual(R.result({ place: 22, mark: '59.1' }), '22nd · 59.1');
  assert.strictEqual(R.result({ place: null, mark: 'DNF' }), 'DNF');
});

test('a grade is the season start year less the birth year', () => {
  assert.strictEqual(R.gradeIn(2015, '2026/27'), 11);
  assert.strictEqual(R.gradeIn(null, '2026/27'), null);
});

test('the members to choose from are the season’s, by name', () => {
  const got = R.membersFor(members, '2026/27').map((m) => m.name);
  assert.deepStrictEqual(got, ['Ava Mason', 'Ethan Ward', 'Liam Parker']);
  assert.strictEqual(R.membersFor(members, '2030/31').length, 4);   // none that season: everyone
});

test('a typed runner is found by the label in the list, any case', () => {
  assert.strictEqual(R.findMember('liam parker, born 2015', members).page, 12);
  assert.strictEqual(R.findMember('Liam Parker', members), null);
  assert.strictEqual(R.findMember('', members), null);
});

test('a team starts with four legs on the track, or the legs of NxD off it', () => {
  assert.strictEqual(R.legCount({ kind: 'track', legs: [] }), 4);
  assert.strictEqual(R.legCount({ kind: 'road', legs_expected: 6, legs: [] }), 6);
  assert.strictEqual(R.legCount({ kind: 'xc', legs_expected: 3, legs: [{}, {}, {}, {}, {}] }), 5);
  assert.strictEqual(R.legCount({ kind: 'xc', legs_expected: 0, legs: [] }), 1);
});

test('the editor’s rows become the API’s legs, empty rows left out', () => {
  const rows = [
    { kind: 'member', member: members[0] },
    { kind: 'member', member: null },
    { kind: 'member', member: members[2], split: '1:02' },
    { kind: 'guest', club: 'Papanui Toc H', name: '' },
    { kind: 'guest', club: '', name: '' },
  ];
  assert.deepStrictEqual(R.legsBody(rows), [
    { leg: 1, page: 12 },
    { leg: 3, split: '1:02', member: ['Ava Mason', 2015] },
    { leg: 4, guest: 'Papanui Toc H', name: '' },
  ]);
});

test('a meeting’s line counts the teams and what needs a look', () => {
  const m = {
    unknown: 2,
    teams: [
      { ours: true, flags: [{ code: 'runners_unknown' }] },
      { ours: true, flags: [{ code: 'runners_unknown' }] },
      { ours: true, flags: [{ code: 'other_grade' }] },
      { ours: false, flags: [{ code: 'composite' }] },
    ],
  };
  assert.strictEqual(R.meetingLine(m), '3 club teams · 1 other team with a club runner · 2 with runners unknown · 1 to check');   // a composite team is only noted
  assert.strictEqual(R.meetingLine({ unknown: 0, teams: [{ ours: true, flags: [] }] }), '1 club team');
});

test('off the track a runner shows their winter grade, never flagged', () => {
  const road = { kind: 'Road', season: '2026/27', date: '2026-08-01', grade: null };
  assert.strictEqual(R.oosGrade(2015, '2026/27'), 'U12');     // 11 on 31 December
  assert.strictEqual(R.oosGrade(2018, '2026/27'), 'U10');
  assert.strictEqual(R.oosGrade(2008, '2026/27'), 'U20');     // 18
  assert.strictEqual(R.oosGrade(2000, '2026/27', '2026-08-01'), 'Senior');
  assert.strictEqual(R.oosGrade(1984, '2026/27', '2026-08-01'), 'M40');
  assert.deepStrictEqual(R.runnerGrade(2015, road), { pill: 'U12', words: 'U12', warn: false });
  const track = { kind: 'track', season: '2026/27', grade: 11 };
  assert.deepStrictEqual(R.runnerGrade(2015, track), { pill: 'Gr 11', words: 'Grade 11', warn: false });
  assert.strictEqual(R.runnerGrade(2016, track).warn, true);
});

test('the totals above the meetings say what is inside', () => {
  const m = [{ teams: [{ ours: true, flags: [{ code: 'other_grade' }] }, { ours: true, flags: [] }], unknown: 1 },
             { teams: [{ ours: true, flags: [{ code: 'runners_unknown' }] }], unknown: 0 }];
  assert.strictEqual(R.foldWords(m), '2 meetings · 3 club teams · 1 with runners unknown · 1 to check');
});

test('only flags that need a look count as to check', () => {
  assert.strictEqual(R.toCheck({ flags: [{ code: 'composite' }, { code: 'guest' }, { code: 'runners_unknown' }] }), false);
  assert.strictEqual(R.toCheck({ flags: [{ code: 'composite' }, { code: 'few_runners' }] }), true);
});
