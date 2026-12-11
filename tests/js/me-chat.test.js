// Tests for Team chat on My NCAN (assets/js/me-chat.js).
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../assets/js/me-chat.js');

const teams = [
  { id: 12, name: 'Under 12s', muted: false,
    channels: [{ channel: 'announcements', unread: 1, last: 880 }, { channel: 'chat', unread: 3, last: 905 }],
    family: [{ id: 3, name: 'Sam Brown', unread: 0, last: 899 }],
    subs: [{ id: 7, name: 'Relay squad', in: true, unread: 0, last: 860 }, { id: 8, name: 'Not mine', in: false, unread: 0, last: 999 }] },
  { id: 14, name: 'Cross country', muted: true,
    channels: [{ channel: 'chat', unread: 2, last: 910 }], family: [], subs: [] },
];

test('every chat, with its team, which chat it is and where it lives', () => {
  const all = C.conversations(teams, [{ id: 9, name: 'Guests', team: { id: 20, name: 'Seniors' }, unread: 1, last: 700 }],
    { unread: 0, last: 650 }, ['sub:9']);
  assert.deepEqual(all.map(c => [c.team, c.what, c.place, c.muted]), [
    ['Club announcements', 'From the club', 'club', false],
    ['Under 12s', 'Announcements', 'team:12:announcements', false],
    ['Under 12s', 'Team chat', 'team:12:chat', false],
    ['Under 12s', 'Family chat · Sam Brown', 'family:3', false],
    ['Under 12s', 'Relay squad', 'sub:7', false],
    ['Cross country', 'Team chat', 'team:14:chat', true],
    ['Seniors', 'Guests', 'sub:9', true],
  ]);
  assert.deepEqual(C.conversations(null, null, null, null), []);
});

test('new ones first (not muted), then the latest; never-written chats left out', () => {
  const all = C.conversations(teams, [], { unread: 0, last: 0 }, []);
  assert.deepEqual(C.pick(all).map(c => c.place),
    ['team:12:chat', 'team:12:announcements', 'team:14:chat', 'family:3']);
  assert.equal(C.pick(all, 10).length, 5);
});

test('the total leaves out muted chats', () => {
  assert.equal(C.total(C.conversations(teams, [], null, [])), 4);
  assert.equal(C.total(C.conversations(teams, [], null, ['team:12:chat'])), 1);
});

test('the latest message in a line', () => {
  assert.equal(C.preview({ author: 'Kim Lee', text: '  Hi\n there ' }), 'Kim Lee: Hi there');
  assert.equal(C.preview({ author: 'Kim Lee', text: 'x', mine: true }), 'You: x');
  assert.equal(C.preview({ author: 'Kim', removed: true, text: null }), 'Kim: Message removed');
  assert.equal(C.preview({ author: 'Kim', text: '', files: [{}, {}] }), 'Kim: Sent 2 files');
  assert.equal(C.preview({ author: 'Kim', text: '', poll: { question: 'Bus?' } }), 'Kim: Poll: Bus?');
  const long = C.preview({ author: 'A', text: 'w'.repeat(300) });
  assert.ok(long.endsWith('…') && long.length < 150);
  assert.equal(C.preview(null), '');
});

test('the club announcements as one chat', () => {
  const s = C.clubSummary({ messages: [{ id: 5 }, { id: 9, mine: true }, { id: 11 }], read_upto: 5 });
  assert.equal(s.unread, 1);
  assert.equal(s.last, 11);
  assert.equal(s.latest.id, 11);
  assert.equal(C.clubSummary(null), null);
});
