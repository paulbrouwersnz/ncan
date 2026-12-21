'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../../assets/js/my-hub.js');

test('this season\'s membership line', () => {
  assert.equal(H.membershipText({ member: true, current: true }, '2026/27'), 'Registered for 2026–27.');
  assert.equal(H.membershipText({ member: true, current: false }, '2026/27'), 'Not registered for 2026–27 yet.');
  assert.equal(H.membershipText({ member: false }, '2026/27'), 'Not on the club’s members list yet.');
  assert.equal(H.membershipText(null), 'Their National ID, seasons and registrations.');
});

test('shared links: how many are live', () => {
  const n = H.shareCounts([{ address: 'sam-brown' }, { address: 'sam-brown', removed: true }, { athlete: 'ella-brown' }, null]);
  assert.deepEqual(n, { 'sam-brown': 1, 'ella-brown': 1 });
  assert.equal(H.sharesText(0), 'No public links to their charts or cards.');
  assert.equal(H.sharesText(1), '1 card or chart shared publicly.');
  assert.equal(H.sharesText(3), '3 cards and charts shared publicly.');
});

test('page settings only for the people who may change one', () => {
  assert.equal(H.maySet({ can_change_photo: true }), true);
  assert.equal(H.maySet({ can_change_name: true }), true);
  assert.equal(H.maySet({ can_remove_photo: false }), false);
  assert.equal(H.maySet(null), false);
});
