// Tests for dates and times written the same way on every page (assets/js/dates.js).
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../../assets/js/dates.js');

test('dates in words', () => {
  assert.equal(D.longDate('2026-11-22'), '22 November 2026');
  assert.equal(D.shortDate('2026-11-02'), '2 Nov 2026');
  assert.equal(D.dayDate('2026-11-22'), 'Sunday 22 November 2026');
  assert.equal(D.longDate('2026-11-22 09:38'), '22 November 2026');
});

test('times: 12-hour, am and pm', () => {
  assert.equal(D.time('09:38'), '9:38 am');
  assert.equal(D.time('17:05'), '5:05 pm');
  assert.equal(D.time('00:30'), '12:30 am');
  assert.equal(D.time('12:00'), '12:00 pm');
});

test('stamp: when something was saved, the same on every admin page', () => {
  assert.equal(D.stamp('2026-11-22 09:38'), '22 Nov 2026 at 9:38 am');
  assert.equal(D.stamp('2026-11-22T21:04:59'), '22 Nov 2026 at 9:04 pm');
  assert.equal(D.stamp('2026-11-22'), '22 Nov 2026');
});

test('anything that is not a date comes back as it was', () => {
  assert.equal(D.stamp('yesterday'), 'yesterday');
  assert.equal(D.stamp('2026-02-30 10:00'), '2026-02-30 10:00');
  assert.equal(D.longDate(null), '');
  assert.equal(D.stamp(undefined), '');
});
