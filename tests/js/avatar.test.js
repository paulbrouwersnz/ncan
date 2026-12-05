// Tests for someone's round picture (assets/js/avatar.js), the same on /me/ and in the team chat.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../assets/js/avatar.js');

test('initials: the first letters of the first two words', () => {
  assert.equal(A.initials('Sam Brown'), 'SB');
  assert.equal(A.initials('Aroha Te Whare-Smith'), 'AT');
  assert.equal(A.initials('aroha te whare-smith'), 'AT');
  assert.equal(A.initials('Cory van der Coach'), 'CV');
  assert.equal(A.initials('Polly Parent'), 'PP');
  assert.equal(A.initials('amy'), 'A');
});

test('initials: a nickname in brackets is skipped, and letters keep their accents', () => {
  assert.equal(A.initials('Zoë (Zed) Ōtautahi'), 'ZŌ');
  assert.equal(A.initials('ōrewa smith'), 'ŌS');
});

test('initials: an email address gives one letter; nothing gives ?', () => {
  assert.equal(A.initials('sam.brown@example.nz'), 'S');
  assert.equal(A.initials('Name not set yet'), '?');
  assert.equal(A.initials(''), '?');
  assert.equal(A.initials('  '), '?');
  assert.equal(A.initials(null), '?');
  assert.equal(A.initials('---'), '?');
});

test('focusOf: a photo focus as an object-position, else centre', () => {
  assert.equal(A.focusOf({ url: 'x', focus: '30% 20%' }), '30% 20%');
  assert.equal(A.focusOf({ url: 'x', focus: 'top' }), 'center');
  assert.equal(A.focusOf(null), 'center');
});
