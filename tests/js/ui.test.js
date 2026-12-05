// Tests for the shared page pieces (assets/js/ui.js) that don't need a browser.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const UI = require('../../assets/js/ui.js');

test('plural', () => {
  assert.equal(UI.plural(1, 'result'), '1 result');
  assert.equal(UI.plural(3, 'result'), '3 results');
  assert.equal(UI.plural(0, 'person', 'people'), '0 people');
});

test('ordinal', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(UI.ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th']);
});
