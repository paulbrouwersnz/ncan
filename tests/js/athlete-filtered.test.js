'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../assets/js/athlete-filtered.js');

test('nothing filtered: no line', () => {
  ['track', 'xc', 'parkrun', 'overview', 'seasons', 'meetings'].forEach((tab) => assert.equal(F.line({ tab }), null, tab));
});

test('Track and field says what is on', () => {
  assert.deepEqual(F.line({ tab: 'track', season: '2025/26', shownSeason: '2025/26', team: 'club', wind: true }),
    { text: 'Showing 2025/26 · North Canterbury · wind-legal marks', clear: true });
  assert.equal(F.line({ tab: 'track', only: '100m' }).text, 'Showing 100m only');
  assert.equal(F.line({ tab: 'track', eventsOff: 3 }).text, 'Showing 3 events hidden');
  assert.equal(F.line({ tab: 'track', shownSeason: '2025/26', dayWords: 'Interclub 2, 7 Nov 2025' }).text,
    'Showing Interclub 2, 7 Nov 2025');
});

test('a season this sport has no results in: all seasons, and why', () => {
  assert.equal(F.line({ tab: 'xc', season: '2025/26', missed: '2025/26', first: 'Ella' }).text,
    'Ella has no cross country or road races in 2025/26, so all seasons are shown.');
  assert.equal(F.line({ tab: 'track', season: '2019/20', missed: '2019/20', first: 'Mia', wind: true }).text,
    'Mia has no track and field results in 2019/20, so all seasons are shown. Showing wind-legal marks.');
});

test('cross country shows its season', () => {
  assert.equal(F.line({ tab: 'xc', season: '2025/26', shownSeason: '2025/26' }).text, 'Showing 2025/26');
});

test('parkrun goes by calendar year', () => {
  assert.match(F.line({ tab: 'parkrun', season: '2025/26' }).text, /doesn’t apply to parkrun, which goes by calendar year/);
  assert.match(F.line({ tab: 'junior-parkrun', season: '2025/26' }).text, /junior parkrun/);
  assert.equal(F.line({ tab: 'parkrun', wind: true }), null);
});

test('Latest, Seasons and Meetings say the filters are still on', () => {
  assert.equal(F.line({ tab: 'overview', season: '2025/26', wind: true }).text,
    'Filters are on for results (2025/26 · wind-legal marks), but don’t apply here.');
  assert.ok(F.line({ tab: 'seasons', team: 'rep' }).clear);
});
