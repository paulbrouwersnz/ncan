// Tests for assets/js/filter-address.js: readable addresses for the Athletes and
// Records filters and for one calendar event. Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../assets/js/filter-address.js');

test('names become address words', () => {
  assert.equal(A.slug('Grade 12'), 'grade-12');
  assert.equal(A.slug('100m Hurdles'), '100m-hurdles');
  assert.equal(A.slug('  Colgate Games!  '), 'colgate-games');
  assert.equal(A.slug('Māori Games'), 'maori-games');
  assert.equal(A.slug(''), '');
});

test('filters and a search read from an address', () => {
  assert.deepEqual(A.parse('#/grade-12/girls/long-jump'), { parts: ['grade-12', 'girls', 'long-jump'], search: '' });
  assert.deepEqual(A.parse('#/youth/by-results/search/sam-brown'), { parts: ['youth', 'by-results'], search: 'sam brown' });
  assert.deepEqual(A.parse('#/search/sam%20brown'), { parts: [], search: 'sam brown' });
  assert.deepEqual(A.parse('#/Grade-12/'), { parts: ['grade-12'], search: '' });
});

test('no filters: the plain page, and links within it are left alone', () => {
  assert.deepEqual(A.parse(''), { parts: [], search: '' });
  assert.deepEqual(A.parse('#records'), { parts: [], search: '' });
  assert.deepEqual(A.parse('#main'), { parts: [], search: '' });
  assert.deepEqual(A.parse('#/'), { parts: [], search: '' });
});

test('written: parts in order, the search last, nothing when empty', () => {
  assert.equal(A.build(['grade-12', 'girls'], ''), '#/grade-12/girls');
  assert.equal(A.build(['youth'], 'Sam Brown'), '#/youth/search/sam-brown');
  assert.equal(A.build([], '  '), '');
  assert.equal(A.build(['', 'girls', 'Not A Word'], ''), '#/girls');
  const back = A.parse(A.build(['grade-9', 'boys'], 'javelin 400g'));
  assert.deepEqual(back, { parts: ['grade-9', 'boys'], search: 'javelin 400g' });
});

test('the address bar is changed only when it differs, without a new step', () => {
  const calls = [];
  const win = { location: { hash: '#/girls', pathname: '/records/', search: '' },
    history: { replaceState: (a, b, url) => calls.push(url) } };
  A.write('#/girls', win);
  assert.deepEqual(calls, []);
  A.write('#/boys', win);
  A.write('', win);
  assert.deepEqual(calls, ['/records/#/boys', '/records/']);
  win.location.hash = '';
  A.write('', win);
  assert.equal(calls.length, 2);
});

test('one calendar event, by its day and name', () => {
  assert.equal(A.eventAddress('2026-12-13', 'Colgate Games'), '#/2026-12-13/colgate-games');
  assert.equal(A.eventAddress('2026-12-13', ''), '#/2026-12-13');
  assert.deepEqual(A.parseEvent('#/2026-12-13/colgate-games'), { day: '2026-12-13', name: 'colgate-games' });
  assert.deepEqual(A.parseEvent('#/2026-12-13'), { day: '2026-12-13', name: '' });
  assert.equal(A.parseEvent('#subscribe'), null);
  assert.equal(A.parseEvent('#/colgate-games'), null);
});

test('girls or boys, by any of the usual words', () => {
  ['girls', 'girl', 'g', 'women', 'woman', 'w', 'female', 'females', 'f', 'ladies', 'wahine'].forEach((w) => assert.equal(A.gender(w), 'girls', w));
  ['boys', 'boy', 'b', 'men', 'man', 'm', 'male', 'males', 'gents', 'tane'].forEach((w) => assert.equal(A.gender(w), 'boys', w));
  ['', 'grade-12', 'mixed', 'constructor', 'toString'].forEach((w) => assert.equal(A.gender(w), '', w));
});
