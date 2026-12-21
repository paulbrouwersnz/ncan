// Tests for assets/js/athlete-address.js: the athlete page's address.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../assets/js/athlete-address.js');

const blank = { section: '', view: '', season: '', day: '', team: '', wind: false, event: '', chart: '',
  card: false, range: '', from: '', to: '', pchart: '', year: '', events: [] };
const said = (id, more) => Object.assign({ id }, blank, more || {});

test('every address the page made before reads as it did', () => {
  assert.deepEqual(A.parse('#/sam-brown'), said('sam-brown'));
  assert.deepEqual(A.parse('#/123'), said('123'));
  assert.deepEqual(A.parse('#/sam-brown/track'), said('sam-brown', { section: 'track' }));
  assert.deepEqual(A.parse('#/sam-brown/track/charts'), said('sam-brown', { section: 'track', view: 'charts' }));
  assert.deepEqual(A.parse('#/sam-brown/track/pbs'), said('sam-brown', { section: 'track', view: 'pbs' }));
  assert.deepEqual(A.parse('#/sam-brown/track/results'), said('sam-brown', { section: 'track', view: 'results' }));
  assert.deepEqual(A.parse('#/sam-brown/track/long-jump'), said('sam-brown', { section: 'track', event: 'long-jump' }));
  assert.deepEqual(A.parse('#/sam-brown/track/pbs/long-jump'),
    said('sam-brown', { section: 'track', view: 'pbs', event: 'long-jump' }));
  assert.deepEqual(A.parse('#/sam-brown/track/charts/100m-hurdles'),
    said('sam-brown', { section: 'track', view: 'charts', event: '100m-hurdles' }));
  assert.deepEqual(A.parse('#/sam-brown/chart/long-jump'), said('sam-brown', { chart: 'long-jump' }));
  ['overview', 'xc', 'parkrun', 'junior-parkrun', 'seasons', 'meetings'].forEach((tab) => {
    assert.deepEqual(A.parse('#/sam-brown/' + tab), said('sam-brown', { section: tab }));
  });
  // sections of the page before the tabs, and the renamed one (athlete.js maps them on)
  ['out-of-stadia', 'off-track', 'glance', 'summary', 'progress', 'all-results', 'ath-sources', 'main'].forEach((s) => {
    assert.deepEqual(A.parse('#/sam-brown/' + s), said('sam-brown', { section: s }));
  });
});

test('not an athlete: null, so the page can look further', () => {
  assert.equal(A.parse(''), null);
  assert.equal(A.parse('#'), null);
  assert.equal(A.parse('#out-of-stadia'), null);
  assert.equal(A.parse('#/Sam-Brown'), null);
  assert.equal(A.parse('#/sam brown'), null);
});

test('a season, a day, a team, wind-legal: each known by its shape, in any order', () => {
  assert.deepEqual(A.parse('#/sam-brown/track/2025-26'), said('sam-brown', { section: 'track', season: '2025/26' }));
  assert.deepEqual(A.parse('#/sam-brown/track/2025-11-07'), said('sam-brown', { section: 'track', day: '2025-11-07' }));
  assert.deepEqual(A.parse('#/sam-brown/track/club'), said('sam-brown', { section: 'track', team: 'club' }));
  assert.deepEqual(A.parse('#/sam-brown/track/other-teams'), said('sam-brown', { section: 'track', team: 'rep' }));
  assert.deepEqual(A.parse('#/sam-brown/track/wind-legal'), said('sam-brown', { section: 'track', wind: true }));
  const all = said('sam-brown', { section: 'track', view: 'charts', season: '2025/26', team: 'club', wind: true, event: '100m' });
  assert.deepEqual(A.parse('#/sam-brown/track/charts/2025-26/club/wind-legal/100m'), all);
  assert.deepEqual(A.parse('#/sam-brown/track/100m/wind-legal/club/2025-26/charts'), all);
  assert.deepEqual(A.parse('#/sam-brown/xc/2024-25'), said('sam-brown', { section: 'xc', season: '2024/25' }));
  assert.deepEqual(A.parse('#/sam-brown/track/2025-26/'), said('sam-brown', { section: 'track', season: '2025/26' }));
});

test('events whose names look like numbers stay events', () => {
  assert.equal(A.parse('#/sam-brown/track/4x100m-relay').event, '4x100m-relay');
  assert.equal(A.parse('#/sam-brown/track/1500m').event, '1500m');
  assert.equal(A.parse('#/sam-brown/track/3000m-walk').event, '3000m-walk');
  assert.equal(A.parse('#/sam-brown/track/shot-put-3kg').event, 'shot-put-3kg');
});

test('the first of each kind counts; the rest are ignored', () => {
  const p = A.parse('#/sam-brown/track/long-jump/high-jump/2024-25/2025-26/pbs/charts');
  assert.equal(p.event, 'long-jump');
  assert.equal(p.season, '2024/25');
  assert.equal(p.view, 'pbs');
});

test('written in one order, Results and empty filters left out', () => {
  assert.equal(A.build({ id: 'sam-brown' }), '#/sam-brown');
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'results' }), '#/sam-brown/track');
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'pbs' }), '#/sam-brown/track/pbs');
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'results', season: '2025/26' }), '#/sam-brown/track/2025-26');
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'charts', season: '2025/26', team: 'rep', wind: true, event: 'long-jump' }),
    '#/sam-brown/track/charts/2025-26/other-teams/wind-legal/long-jump');
  // a day says its season already
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', season: '2025/26', day: '2025-11-07' }), '#/sam-brown/track/2025-11-07');
  assert.equal(A.build({ id: 'sam-brown', tab: 'xc', season: '2024/25' }), '#/sam-brown/xc/2024-25');
  assert.equal(A.build({ id: 'sam-brown', tab: 'overview' }), '#/sam-brown/overview');
});

test('what is written reads back the same', () => {
  const s = { id: 'sam-brown', tab: 'track', view: 'pbs', season: '2023/24', team: 'club', wind: true, event: 'high-jump' };
  const p = A.parse(A.build(s));
  assert.deepEqual([p.section, p.view, p.season, p.team, p.wind, p.event],
    [s.tab, s.view, s.season, s.team, s.wind, s.event]);
});

test('seasons both ways, and what follows the athlete', () => {
  assert.equal(A.seasonPart('2025/26'), '2025-26');
  assert.equal(A.seasonPart('2025'), '');
  assert.equal(A.seasonOfPart('1999-00'), '1999/00');
  assert.equal(A.seasonOfPart('2025-11-07'), '');
  assert.equal(A.rest('#/123/track/2025-26'), '/track/2025-26');
  assert.equal(A.rest('#/123'), '');
  assert.equal(A.rest(''), '');
});

test('an enlarged chart and its dates', () => {
  assert.deepEqual(A.parse('#/sam-brown/chart/long-jump/2025-26'), said('sam-brown', { chart: 'long-jump', season: '2025/26' }));
  assert.deepEqual(A.parse('#/sam-brown/chart/long-jump/last-12-months'), said('sam-brown', { chart: 'long-jump', range: 'year' }));
  assert.deepEqual(A.parse('#/sam-brown/chart/long-jump/from-2025-10-01/to-2026-02-28'),
    said('sam-brown', { chart: 'long-jump', from: '2025-10-01', to: '2026-02-28' }));
  assert.deepEqual(A.parse('#/sam-brown/chart/long-jump/to-2026-02-28'), said('sam-brown', { chart: 'long-jump', to: '2026-02-28' }));
  assert.deepEqual(A.parse('#/sam-brown/chart/long-jump/nonsense'), said('sam-brown', { chart: 'long-jump' }));
  assert.equal(A.buildChart({ id: 'sam-brown', chart: 'long-jump' }), '#/sam-brown/chart/long-jump');
  assert.equal(A.buildChart({ id: 'sam-brown', chart: 'long-jump', season: '2025/26' }), '#/sam-brown/chart/long-jump/2025-26');
  assert.equal(A.buildChart({ id: 'sam-brown', chart: 'long-jump', range: 'year' }), '#/sam-brown/chart/long-jump/last-12-months');
  assert.equal(A.buildChart({ id: 'sam-brown', chart: 'long-jump', from: '2025-10-01', to: '' }), '#/sam-brown/chart/long-jump/from-2025-10-01');
  assert.equal(A.buildChart({ id: 'sam-brown', chart: 'long-jump', from: '2025-10-01', to: '2026-02-28' }),
    '#/sam-brown/chart/long-jump/from-2025-10-01/to-2026-02-28');
});

test('a season card, open', () => {
  assert.deepEqual(A.parse('#/sam-brown/seasons/2025-26/card'), said('sam-brown', { section: 'seasons', season: '2025/26', card: true }));
  assert.equal(A.build({ id: 'sam-brown', tab: 'seasons', season: '2025/26', card: true }), '#/sam-brown/seasons/2025-26/card');
  // a card needs its season, and only the Seasons tab writes one
  assert.equal(A.build({ id: 'sam-brown', tab: 'seasons', card: true }), '#/sam-brown/seasons');
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', season: '2025/26', card: true }), '#/sam-brown/track/2025-26');
});

test('an enlarged parkrun chart and its dates', () => {
  assert.deepEqual(A.parse('#/sam-brown/parkrun/chart/parkrun-5-km'), said('sam-brown', { section: 'parkrun', pchart: 'parkrun-5-km' }));
  assert.deepEqual(A.parse('#/sam-brown/parkrun/chart/age-grade/2025'), said('sam-brown', { section: 'parkrun', pchart: 'age-grade', year: '2025' }));
  assert.deepEqual(A.parse('#/sam-brown/junior-parkrun/chart/junior-parkrun-2-km/last-12-months'),
    said('sam-brown', { section: 'junior-parkrun', pchart: 'junior-parkrun-2-km', range: 'year' }));
  assert.deepEqual(A.parse('#/sam-brown/parkrun/chart/parkrun-5-km/from-2025-01-01/to-2025-06-30'),
    said('sam-brown', { section: 'parkrun', pchart: 'parkrun-5-km', from: '2025-01-01', to: '2025-06-30' }));
  // the plain tab still reads as before
  assert.deepEqual(A.parse('#/sam-brown/parkrun'), said('sam-brown', { section: 'parkrun' }));
  assert.equal(A.buildParkrunChart({ id: 'sam-brown', tab: 'parkrun', chart: 'parkrun-5-km' }), '#/sam-brown/parkrun/chart/parkrun-5-km');
  assert.equal(A.buildParkrunChart({ id: 'sam-brown', tab: 'parkrun', chart: 'age-grade', year: '2024' }), '#/sam-brown/parkrun/chart/age-grade/2024');
  assert.equal(A.buildParkrunChart({ id: 'sam-brown', tab: 'parkrun', chart: 'parkrun-5-km', range: 'year' }), '#/sam-brown/parkrun/chart/parkrun-5-km/last-12-months');
  assert.equal(A.buildParkrunChart({ id: 'sam-brown', tab: 'parkrun', chart: 'parkrun-5-km', from: '2025-01-01' }), '#/sam-brown/parkrun/chart/parkrun-5-km/from-2025-01-01');
});

test("an event's PB card", () => {
  assert.deepEqual(A.parse('#/sam-brown/track/pbs/long-jump/card'), said('sam-brown', { section: 'track', view: 'pbs', event: 'long-jump', card: true }));
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'pbs', event: 'long-jump', card: true }), '#/sam-brown/track/pbs/long-jump/card');
  // only on Personal bests, with one event
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'charts', event: 'long-jump', card: true }), '#/sam-brown/track/charts/long-jump');
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', view: 'pbs', card: true }), '#/sam-brown/track/pbs');
});

test('the events shown, when some are switched off', () => {
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', season: '2025/26', events: ['100m', '200m', 'long-jump'] }),
    '#/sam-brown/track/2025-26/events-100m+200m+long-jump');
  assert.deepEqual(A.parse('#/sam-brown/track/2025-26/events-100m+200m+long-jump'),
    said('sam-brown', { section: 'track', season: '2025/26', events: ['100m', '200m', 'long-jump'] }));
  // one event is written as itself, not as a list
  assert.equal(A.build({ id: 'sam-brown', tab: 'track', event: 'long-jump', events: ['long-jump'] }), '#/sam-brown/track/long-jump');
  // an enlarged chart's address knows nothing of them
  assert.equal(A.parse('#/sam-brown/chart/100m/2025-26').chart, '100m');
});
