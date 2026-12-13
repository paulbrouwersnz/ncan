// Tests for admin date boxes in dd/mm/yyyy (assets/js/date-field.js).
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../assets/js/date-field.js');

test('shows yyyy-mm-dd as dd/mm/yyyy', () => {
  assert.equal(F.show('2026-12-18'), '18/12/2026');
  assert.equal(F.show(''), '');
  assert.equal(F.show(null), '');
  assert.equal(F.show('18/12/2026'), '');
});

test('takes dd/mm/yyyy however it is typed', () => {
  assert.equal(F.parse('18/12/2026'), '2026-12-18');
  assert.equal(F.parse('8/1/2026'), '2026-01-08');
  assert.equal(F.parse('18-12-26'), '2026-12-18');
  assert.equal(F.parse('18.12.2026'), '2026-12-18');
  assert.equal(F.parse('18122026'), '2026-12-18');
  assert.equal(F.parse(' 29/2/2028 '), '2028-02-29');
  assert.equal(F.parse(''), '');
});

test('anything that is not a day is refused', () => {
  assert.equal(F.parse('31/02/2026'), null);
  assert.equal(F.parse('12/31/2026'), null);
  assert.equal(F.parse('29/2/2027'), null);
  assert.equal(F.parse('18/12'), null);
  assert.equal(F.parse('tomorrow'), null);
});
