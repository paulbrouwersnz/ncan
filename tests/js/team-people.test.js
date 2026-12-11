// Tests for who's on a team, athletes apart from their families (assets/js/team-people.js).
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../assets/js/team-people.js');

// Sam and Amy share Polly and Pat; Ben has Bea; Cal has nobody on the team;
// Pat also has an athlete on another team (99), which isn't listed here
const team = {
  kind: 'children',
  athletes: [
    { athlete: 1, name: 'Amy B.' }, { athlete: 2, name: 'Ben C.' },
    { athlete: 3, name: 'Cal D.' }, { athlete: 4, name: 'Sam B.' }
  ],
  guardians: [
    { name: 'Bea C.', of: [2] }, { name: 'Pat B.', of: [1, 4, 99] }, { name: 'Polly B.', of: [4, 1] }
  ]
};

test('links: an athlete has their parents and guardians, and siblings through them', () => {
  const l = P.links(team);
  assert.deepEqual(l.athletes[0], { guardians: [1, 2], siblings: [3] });
  assert.deepEqual(l.athletes[3], { guardians: [1, 2], siblings: [0] });
  assert.deepEqual(l.athletes[1], { guardians: [0], siblings: [] });
  assert.deepEqual(l.athletes[2], { guardians: [], siblings: [] });
});

test('links: a guardian has their athletes on the team, and the other parents and guardians', () => {
  const l = P.links(team);
  assert.deepEqual(l.guardians[1], { athletes: [0, 3], partners: [2] });
  assert.deepEqual(l.guardians[2], { athletes: [0, 3], partners: [1] });
  assert.deepEqual(l.guardians[0], { athletes: [1], partners: [] });
});

test('links: step-families join through whoever they share', () => {
  // Kim is Ann's and Bob's; Lee is only Bob's: Ann and Bob are siblings, Kim and Lee partners
  const d = { athletes: [{ athlete: 1, name: 'Ann' }, { athlete: 2, name: 'Bob' }],
    guardians: [{ name: 'Kim', of: [1, 2] }, { name: 'Lee', of: [2] }] };
  const l = P.links(d);
  assert.deepEqual(l.athletes[0], { guardians: [0], siblings: [1] });
  assert.deepEqual(l.guardians[1], { athletes: [1], partners: [0] });
});

test('related: who to mark for an athlete, and for a guardian', () => {
  const l = P.links(team);
  assert.deepEqual(P.related(l, 'athlete', 3), { athletes: { 3: 'self', 0: 'sibling' }, guardians: { 1: 'guardian', 2: 'guardian' } });
  assert.deepEqual(P.related(l, 'guardian', 1), { athletes: { 0: 'theirs', 3: 'theirs' }, guardians: { 1: 'self', 2: 'partner' } });
  assert.deepEqual(P.related(l, 'athlete', 9), { athletes: {}, guardians: {} });
});

test('summary: the line under the row, in words', () => {
  const l = P.links(team);
  assert.equal(P.summary(team, l, 'athlete', 3), 'Parents and guardians: Pat B. and Polly B. Sibling: Amy B.');
  assert.equal(P.summary(team, l, 'athlete', 1), 'Parent or guardian: Bea C.');
  assert.equal(P.summary(team, l, 'athlete', 2), 'No parent or guardian on the team for them yet.');
  assert.equal(P.summary(team, l, 'guardian', 1), 'Their athletes: Amy B. and Sam B. Other parent or guardian: Polly B.');
  assert.equal(P.summary(team, l, 'guardian', 0), 'Their athlete: Ben C.');
});

test('ofNames: a guardian\'s athletes by name, not the ids the API sends', () => {
  assert.equal(P.ofNames(team, team.guardians[1]), 'Amy B. and Sam B.');
  assert.equal(P.ofNames(team, { of: [] }), '');
  assert.equal(P.ofNames({ athletes: [] }, { of: [7] }), '');
});
