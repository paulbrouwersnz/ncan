// Tests for assets/js/chat-push.js: the team chat's browser notifications from every page.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../assets/js/chat-push.js');

const now = Date.parse('2026-12-07T08:00:00Z');
const base = { path: '/calendar/', signedIn: true, supported: true, permission: 'granted', on: true, key: 'K', later: 0, now };

test('allowed here: every signed-in page keeps this browser saved with the API', () => {
  assert.equal(P.plan(base), 'sync');
  assert.equal(P.plan({ ...base, path: '/' }), 'sync');
  assert.equal(P.plan({ ...base, path: '/me/' }), 'sync');
});

test('not asked yet: the bar offers them, until "Not now" (30 days)', () => {
  assert.equal(P.plan({ ...base, permission: 'default' }), 'offer');
  assert.equal(P.plan({ ...base, permission: 'default', later: now - 2 * 864e5 }), null);
  assert.equal(P.plan({ ...base, permission: 'default', later: now - 31 * 864e5 }), 'offer');
});

test('nothing when blocked, signed out, unsupported, or the chat is off for them', () => {
  assert.equal(P.plan({ ...base, permission: 'denied' }), null);
  assert.equal(P.plan({ ...base, signedIn: false }), null);
  assert.equal(P.plan({ ...base, supported: false }), null);
  assert.equal(P.plan({ ...base, on: false }), null);
  assert.equal(P.plan({ ...base, key: null }), null);
});

test('the chat and the sign-in page look after themselves', () => {
  assert.equal(P.plan({ ...base, path: '/chat/' }), null);
  assert.equal(P.plan({ ...base, path: '/chat' }), null);
  assert.equal(P.plan({ ...base, path: '/sign-in/', permission: 'default' }), null);
  assert.equal(P.plan({ ...base, path: '/chatter/' }), 'sync');
});

test('the API key becomes the bytes the browser wants', () => {
  assert.deepEqual([...P.keyBytes('AQID')], [1, 2, 3]);
  assert.deepEqual([...P.keyBytes('-_8')], [251, 255]);
});

test('the bar says what it does', () => {
  assert.match(P.offerText(), /notification on this device/);
});

test('a clicked notification\'s note: an app opened at another page goes to the chat, within a minute', () => {
  const note = { where: '#/sub/9/m/12', at: now - 5000 };
  const at = { note, now, path: '/', standalone: true };
  assert.equal(P.noteAction(at), 'go');
  assert.equal(P.noteAction({ ...at, path: '/me/' }), 'go');
  assert.equal(P.noteAction({ ...at, path: '/chat/' }), 'drop');            // the chat was opened, or told
  assert.equal(P.noteAction({ ...at, standalone: false }), null);           // a browser tab: its new window goes there
  assert.equal(P.noteAction({ ...at, note: { ...note, at: now - 61000 } }), 'drop');
  assert.equal(P.noteAction({ ...at, note: { ...note, at: now + 5000 } }), 'drop');
  assert.equal(P.noteAction({ ...at, note: { ...note, where: 'https://evil.example/' } }), 'drop');
  assert.equal(P.noteAction({ ...at, note: { ...note, where: '#/x" onload="' } }), 'drop');
  assert.equal(P.noteAction({ ...at, note: null }), null);
});
