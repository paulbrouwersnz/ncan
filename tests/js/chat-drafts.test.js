// Tests for assets/js/chat-drafts.js: what's typed in the team chat and not sent.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../../assets/js/chat-drafts.js');
const { forgetDrafts } = require('../../assets/js/account-link.js');

const DAY = 864e5;
const ana = { email: 'ana@home.example' }, ben = { email: 'ben@home.example' };
const A = '#/team/12/chat', B = '#/team/12/family/3';

// a Storage's keys are its own properties, its methods aren't
class Store {
  getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }
  setItem(k, v) { this[k] = String(v); }
  removeItem(k) { delete this[k]; }
}
function browser() {
  const w = { sessionStorage: new Store(), localStorage: new Store() };
  w.localStorage.setItem('ncan-signed-in', '1');
  return w;
}
const newTab = (w) => ({ sessionStorage: new Store(), localStorage: w.localStorage });
const kept = (s) => Object.keys(s).filter((k) => k.startsWith(D.PREFIX));
const typed = (text) => D.of({ text });

test('each chat has its own draft, gone once sent', () => {
  const d = D(browser(), ana);
  d.set(A, typed('for A'));
  assert.equal(d.get(A).text, 'for A');
  assert.equal(d.get(B), null);
  d.set(A, null);
  assert.equal(d.get(A), null);
});

test('back after a reload, and in a new tab', () => {
  const w = browser();
  D(w, ana).set(A, typed('hello'));
  assert.equal(D(w, ana).get(A).text, 'hello');
  assert.equal(D(newTab(w), ana).get(A).text, 'hello');
  D(w, ana).set(A, null);
  assert.equal(D(w, ana).get(A), null);
  assert.equal(D(newTab(w), ana).get(A), null);
});

test('a concern is kept in the tab only', () => {
  const w = browser();
  D(w, ana).set('#/concern/3', typed('worried'), true);
  assert.equal(D(w, ana).get('#/concern/3').text, 'worried');
  assert.deepEqual(kept(w.localStorage), []);
});

test('acting as someone else: apart from their own drafts, and in the tab only', () => {
  const w = browser();
  D(w, ana).set(A, typed('mine'));
  const acting = D(w, { ...ana, acting: { role: 'family', email: 'ben@home.example' } });
  assert.equal(acting.get(A), null);
  acting.set(A, typed('acting'));
  assert.equal(kept(w.localStorage).length, 1);
  assert.equal(D(w, ana).get(A).text, 'mine');
});

test('never read back for someone else, and removed when they sign in', () => {
  const w = browser();
  D(w, ana).set(A, typed('private'));
  assert.equal(D(w, ben).get(A), null);
  assert.deepEqual([...kept(w.localStorage), ...kept(w.sessionStorage)], []);
});

test('a week old: gone', () => {
  const w = browser();
  D(w, ana, () => 0).set(A, typed('old'));
  assert.equal(D(w, ana, () => 6 * DAY).get(A).text, 'old');
  assert.equal(D(w, ana, () => 7 * DAY).get(A), null);
  assert.deepEqual(kept(w.localStorage), []);
});

test('signing out removes them all, and nothing more is stored', () => {
  const w = browser();
  const d = D(w, ana);
  d.set(A, typed('one'));
  d.set(B, typed('two'));
  w.localStorage.setItem('ncan-chart-shape', 'wide');
  forgetDrafts(w);
  w.localStorage.removeItem('ncan-signed-in');
  d.set(A, typed('one more'));
  assert.deepEqual([...kept(w.localStorage), ...kept(w.sessionStorage)], []);
  assert.equal(w.localStorage.getItem('ncan-chart-shape'), 'wide');
});

test('sent in another tab: gone here too, unless something else was typed here', () => {
  const w = browser();
  const d = D(w, ana);
  d.set(A, typed('same'));
  const event = { key: D.PREFIX + A, oldValue: w.localStorage.getItem(D.PREFIX + A), newValue: null };
  w.localStorage.removeItem(event.key);
  d.set(B, typed('other'));
  d.sentElsewhere({ ...event, key: D.PREFIX + B });
  assert.equal(d.get(B).text, 'other');
  d.sentElsewhere(event);
  assert.equal(d.get(A), null);
});

test('with storage refused, drafts last while the page is open', () => {
  const w = {};
  ['sessionStorage', 'localStorage'].forEach((n) => Object.defineProperty(w, n, { get() { throw new Error('denied'); } }));
  const d = D(w, ana);
  d.set(A, typed('hello'));
  assert.equal(d.get(A).text, 'hello');
});

test('what is kept of a message box', () => {
  assert.equal(D.of({ text: '  \n', files: [], urgent: true }), null);
  assert.deepEqual(D.of({
    text: 'Hi @Sam', picked: [{ id: 4, name: 'Sam', role: 'coach', photo: 'x' }], comments: false,
    files: [{ id: 9, name: 'map.pdf', size: 10, busy: false }, { name: 'relay.mp4', size: 20, busy: true }],
    poll: { choices: ['Yes', 'No'], several: true },
  }), {
    text: 'Hi @Sam', files: [{ id: 9, name: 'map.pdf', size: 10 }], lost: ['relay.mp4'],
    picked: [{ id: 4, name: 'Sam' }], everyone: false, urgent: false, comments: false,
    poll: { choices: ['Yes', 'No'], several: true },
  });
});
