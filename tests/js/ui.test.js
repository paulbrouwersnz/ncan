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

test('sending: the button is off until an answer, then on, and the answer is passed on', async () => {
  const b = { disabled: false };
  const said = [];
  const sent = UI.sending(b, (w) => said.push(w), Promise.resolve({ status: 400 }), (r) => { assert.equal(b.disabled, false); return r.status; });
  assert.equal(b.disabled, true);
  assert.equal(await sent, 400);          // a refusal is an answer: the page shows the API's words
  assert.deepEqual(said, []);
});

test('sending: no answer turns the button on again and says so', async () => {
  const b = { disabled: false };
  const lost = () => Promise.reject(new Error('unreachable'));
  const got = () => assert.fail('there was no answer');
  assert.equal(await UI.sending(b, (w) => w, lost(), got), UI.NOT_SAVED);
  assert.equal(b.disabled, false);
  assert.equal(await UI.sending(null, (w) => w, lost(), got, UI.UNSURE), UI.UNSURE);
});

test('sending: a fault in the page’s own code isn’t called a lost connection', async () => {
  await assert.rejects(UI.sending(null, () => assert.fail('it was answered'), Promise.resolve({}), () => { throw new TypeError('a bug'); }), TypeError);
});
