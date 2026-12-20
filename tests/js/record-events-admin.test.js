// Tests for New record events on the records admin page (record-events-admin.js).
const test = require('node:test');
const assert = require('node:assert');
const R = require('../../assets/js/record-events-admin.js');

const s = { grade: 9, gender: 'girls', event: '300m Hurdles', new: true, results: 2,
  best: { mark: '51.50', who: 'Amy Able', date: '2024-11-10', meeting: 'Interclub' } };

test('a suggestion reads as its grade, gender and event, with its best result', () => {
  assert.strictEqual(R.slotTitle(s), 'Grade 9 girls: 300m Hurdles');
  assert.strictEqual(R.slotLine(s), 'Best 51.50, Amy Able, 10 Nov 2024 (Interclub) · run 2 times · new to the book');
  assert.strictEqual(R.slotLine({ results: 0, best: null }), 'No result on file now');
  assert.strictEqual(R.slotLine(Object.assign({}, s, { results: 1, new: false })),
    'Best 51.50, Amy Able, 10 Nov 2024 (Interclub) · run 1 time');
});

test('a declined one says who declined it, when and why', () => {
  assert.strictEqual(R.declinedLine({ by: 'sam@club.example', at: '2026-12-20 18:00', why: 'Not now' }),
    'Declined by sam, 20 Dec 2026: Not now');
  assert.strictEqual(R.declinedLine(null), '');
});
