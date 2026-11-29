// Tests for assets/js/shared-charts.js: the wording of the shared charts lists.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../assets/js/shared-charts.js');

const share = (over) => Object.assign({
  id: 'abcdefgh12345678', event: '100m', from: '2024-10-05', to: '2026-11-21', view: 'by-season',
  title: 'Sam B. · 100m', at: '2026-11-23 19:05', by: 'jo@example.invalid', mine: false,
  removed: null
}, over);

test('share usage: today and live against the limits', () => {
  assert.equal(S.usage(null), null);
  const u = S.usage({ today: 1, per_day: 20, live: 15, live_max: 100 });
  assert.deepEqual(u.badges.map((b) => [b.label, b.used, b.max, b.full]), [['Today', 1, 20, false], ['Live', 15, 100, false]]);
  assert.equal(u.full, false);
  assert.match(u.said, /1 of 20 today.*15 of 100 live/);
  const day = S.usage({ today: 20, per_day: 20, live: 15, live_max: 100 });
  assert.equal(day.full, true);
  assert.match(day.said, /tomorrow/);
  const live = S.usage({ today: 3, per_day: 200, live: 1000, live_max: 1000 });   // an administrator, at the most
  assert.equal(live.full, true);
  assert.match(live.said, /Remove one/);
});

test('dates read as day month year, and months as month year', () => {
  assert.equal(S.day('2026-11-23 19:05'), '23 Nov 2026');
  assert.equal(S.day('2026-01-02'), '2 Jan 2026');
  assert.equal(S.month('2024-10-05'), 'Oct 2024');
  assert.equal(S.day(''), '');
});

test('what was shared: the event, the dates and the view', () => {
  assert.equal(S.what(share()), '100m · Oct 2024 to Nov 2026 · By season');
  assert.equal(S.what(share({ view: 'timeline' })), '100m · Oct 2024 to Nov 2026 · Timeline');
  assert.equal(S.what(share({ view: 'timeline', wind: 'adjusted' })), '100m · Oct 2024 to Nov 2026 · Timeline, wind adjusted');
  assert.equal(S.what(share({ wind: 'adjusted' })), '100m · Oct 2024 to Nov 2026 · By season, wind adjusted');
  assert.equal(S.what(share({ from: '2026-11-01', to: '2026-11-21' })), '100m · Nov 2026 · By season');
  assert.equal(S.what(share({ from: '2026-11-21', to: '2026-11-21' })), '100m · 21 Nov 2026 · By season');
  assert.equal(S.what(share({ from: '2026-11-21', to: '2026-11-21', view: 'pb-card' })), '100m · 21 Nov 2026 · PB card');
  // only a personal best is a PB card
  assert.equal(S.what(share({ from: '2026-11-21', to: '2026-11-21', view: 'pb-card', kind: 'newpb' })), '100m · 21 Nov 2026 · PB card');
  assert.equal(S.what(share({ from: '2026-11-21', to: '2026-11-21', view: 'pb-card', kind: 'result' })), '100m · 21 Nov 2026 · Result card');
  assert.equal(S.what(share({ from: '2026-11-21', to: '2026-11-21', view: 'pb-card', kind: 'sb' })), '100m · 21 Nov 2026 · Season’s best card');
});

test('a season card is named by its season', () => {
  assert.equal(S.what(share({ view: 'season-card', from: '2025-10-04', to: '2026-03-14' })), 'Season card · 2025/26 season');
  assert.equal(S.what(share({ view: 'season-card', from: '2026-01-10', to: '2026-01-10' })), 'Season card · 2025/26 season');
  assert.equal(S.what(share({ view: 'season-card', from: '2026-04-01', to: '2026-04-01' })), 'Season card · 2026/27 season');
});

test('no view counts are shown', () => {
  assert.equal(S.views, undefined);
});

test('families see who shared it only as "you" or someone else; admins see the email', () => {
  assert.equal(S.made(share({ mine: true })), 'Shared 23 Nov 2026 by you');
  assert.equal(S.made(share()), 'Shared 23 Nov 2026 by someone else who manages this page');
  assert.equal(S.made(share(), true), 'Shared 23 Nov 2026 by jo@example.invalid');
});

test('a share the club removed says only that to families, and why to admins', () => {
  const club = { at: '2026-11-24 08:00', by_club: true, by: 'admin@example.invalid', why: 'Wrong athlete' };
  assert.equal(S.removed(share({ removed: { at: club.at, by_club: true, by: null } })),
               'Removed by the club on 24 Nov 2026');
  assert.equal(S.removed(share({ removed: club }), true),
               'Removed by the club on 24 Nov 2026 (admin@example.invalid): Wrong athlete');
  assert.equal(S.removed(share({ mine: true, removed: { at: club.at, by_club: false, by: 'jo@example.invalid' } })),
               'Removed on 24 Nov 2026 by you');
  assert.equal(S.removed(share()), '');
});

test('the admin list shows live, removed or all, and finds by athlete, event or who shared it', () => {
  const list = [share({ id: 'a', athlete: 'Sam Brown' }),
                share({ id: 'b', athlete: 'Ava Lee', event: 'Long jump', removed: { at: '2026-11-24', by_club: true } }),
                share({ id: 'c', athlete: 'Ava Lee', by: 'kim@example.invalid' })];
  const ids = (x) => x.map((s) => s.id).join('');
  assert.equal(ids(S.pick(list, 'live', '')), 'ac');
  assert.equal(ids(S.pick(list, 'removed', '')), 'b');
  assert.equal(ids(S.pick(list, 'all', 'ava')), 'bc');
  assert.equal(ids(S.pick(list, 'all', 'LONG')), 'b');
  assert.equal(ids(S.pick(list, 'live', 'kim@')), 'c');
});

// a season card's clip, and all clips together for the admins
test('clips: the words for a card with one, and the space they use', () => {
  assert.strictEqual(S.clipWords({ seconds: 12.03, sound: false }), 'with a 12 s clip');
  assert.strictEqual(S.clipWords({ seconds: 8, sound: true }), 'with an 8 s clip and sound');
  assert.strictEqual(S.clipWords({ seconds: 18.4 }), 'with an 18 s clip');
  assert.strictEqual(S.what({ view: 'season-card', from: '2025-11-01', clip: { seconds: 12 } }), 'Season card · 2025/26 season · with a 12 s clip');
  assert.strictEqual(S.what({ view: 'season-card', from: '2025-11-01', clip: null }), 'Season card · 2025/26 season');
  const G = 1073741824;
  assert.deepStrictEqual(S.clipSpace({ bytes: 1.2 * G, max: 10 * G, count: 140, warn: false }),
    { words: 'Clips: 1.2 GB of 10 GB (140 clips).', warn: false });
  assert.strictEqual(S.clipSpace({ bytes: 5 * 1048576, max: 10 * G, count: 1 }).words, 'Clips: 5.0 MB of 10 GB (1 clip).');
  assert.ok(S.clipSpace({ bytes: 8.5 * G, max: 10 * G, count: 900, warn: true }).words.includes('over 80%'));
  assert.strictEqual(S.clipSpace(null), null);
});
