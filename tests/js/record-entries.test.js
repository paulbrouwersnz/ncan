// Tests for assets/js/record-entries.js: an athlete's club records, as their page shows them.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../../assets/js/record-entries.js');

test('how long a record stood, in words that fit', () => {
  assert.equal(R.span('2019-02-11', '2024-11-30'), '2019–2024');
  assert.equal(R.span('2025-03-08', '2025-05-17'), 'Mar–May 2025');
  assert.equal(R.span('2025-03-01', '2025-03-29'), 'Mar 2025');
  assert.equal(R.span('2025-03-01', '2025-03-22'), '3 weeks in 2025');
  assert.equal(R.span('2025-03-01', '2025-03-08'), '1 week in 2025');
  assert.equal(R.span('2025-03-01', '2025-03-05'), '4 days in 2025');
  assert.equal(R.span('2025-03-01', '2025-03-02'), '1 day in 2025');
  assert.equal(R.span('2025-03-01', '2025-03-01'), '1 Mar 2025');
  assert.equal(R.span('2024-12-20', '2025-01-04'), '2 weeks in 2024–2025');
  assert.equal(R.span('2024-11-02', null), 'since Nov 2024');
  assert.equal(R.span('', null), '');
});

test('each entry says what it is', () => {
  assert.equal(R.label({ state: 'current', set: 1, from: '2024-11-02' }), 'Club record since Nov 2024');
  assert.equal(R.label({ state: 'current', set: 3, from: '2024-11-02' }), 'Club record, set 3 times, since Nov 2024');
  assert.equal(R.label({ state: 'former', set: 1, from: '2019-01-30', until: '2024-11-02' }), 'Club record 2019–2024');
  assert.equal(R.label({ state: 'former', set: 2, from: '2025-03-01', until: '2025-03-22' }),
    'Club record, set 2 times, 3 weeks in 2025');
  assert.equal(R.label({ state: 'proposed', set: 1 }), 'Record proposed');
  assert.equal(R.label({ state: 'proposed', equals: true }), 'Record proposed: equals the club record');
  assert.equal(R.label({ state: 'proposed', first: true }), 'Record proposed: the first in this event');
  assert.equal(R.title({ grade: 9, gender: 'girls', event: '60m' }), 'Grade 9 girls 60m');
});

test('the results that set a record get a chip; one from before the results begin has none', () => {
  const src = 'https://example.anet.live/meets/7000/events/individual/';
  const entries = [
    { state: 'current', grade: 9, gender: 'girls', event: '60m', set: 2, joint: true, marks: [
      { date: '2025-01-10', until: null, result: { date: '2025-01-10', event: '60m', source: src + 2 } },
      { date: '2024-11-02', until: '2025-01-10', result: { date: '2024-11-02', event: '60m', source: src + 1 } }] },
    { state: 'former', grade: 8, gender: 'girls', event: '100m', marks: [
      { date: '2019-01-30', until: '2024-11-02', result: null }] },
    { state: 'proposed', grade: 9, gender: 'girls', event: 'Long Jump', marks: [
      { date: '2025-02-01', until: null, result: { date: '2025-02-01', event: 'Long Jump', source: src + 3 } }] },
  ];
  assert.deepEqual(R.chips(entries), {
    [R.key('2025-01-10', '60m', src + 2)]: { state: 'current', joint: true, event: '60m', text: 'Club record', title: 'Grade 9 girls 60m, a joint record' },
    [R.key('2024-11-02', '60m', src + 1)]: { state: 'former', joint: true, event: '60m', text: 'Club record 2024–2025', title: 'Grade 9 girls 60m, a joint record' },
    [R.key('2025-02-01', 'Long Jump', src + 3)]: { state: 'proposed', joint: false, event: 'Long Jump', text: 'Record proposed', title: 'Grade 9 girls Long Jump' },
  });
  assert.deepEqual(R.chips(undefined), {});
});
