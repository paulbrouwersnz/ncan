// Tests for assets/js/abbr-tips.js: what a short pill stands for.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../assets/js/abbr-tips.js');

test('PB and SB say what they stand for', () => {
  assert.equal(A.words('PB'), 'Personal best');
  assert.equal(A.words('SB'), 'Season best');
  assert.equal(A.words(' sb '), 'Season best');
});

test('one it does not know has no words', () => {
  assert.equal(A.words('XYZ'), '');
  assert.equal(A.words(''), '');
  assert.equal(A.words(null), '');
});
