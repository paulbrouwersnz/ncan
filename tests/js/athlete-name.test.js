// An athlete's preferred name on Page settings (assets/js/athlete-name.js): the name as
// typed, and the words around it.
const test = require('node:test');
const assert = require('node:assert');
const N = require('../../assets/js/athlete-name.js');

test('a name as typed', () => {
  assert.deepStrictEqual(N.check('  Sam   Brown '), { name: 'Sam Brown' });
  assert.deepStrictEqual(N.check("Zoë O'Neill-Smith"), { name: "Zoë O'Neill-Smith" });
  assert.deepStrictEqual(N.check('Mere Te Rangi'), { name: 'Mere Te Rangi' });
  assert.deepStrictEqual(N.check(''), { name: '' });              // back to the results name
  for (const bad of ['Sam2', '<b>Sam</b>', 'Sam_Brown', "'", '-Sam', 'x'.repeat(61)]) {
    assert.ok(N.check(bad).error, bad);
  }
});

test('who changed it and when, in words', () => {
  assert.strictEqual(N.day('2026-12-03 14:05'), '3 Dec 2026');
  assert.strictEqual(N.lastLine({ as: 'family', at: '2026-12-03 14:05' }), 'Changed by a family member on 3 Dec 2026.');
  assert.strictEqual(N.lastLine({ as: 'athlete', at: '2026-12-01 09:00' }), 'Changed by the athlete on 1 Dec 2026.');
  // an admin is told who, by email
  assert.strictEqual(N.lastLine({ as: 'family', at: '2026-12-03 14:05', by: 'jo@home.example' }),
    'Changed by jo@home.example (a family member) on 3 Dec 2026.');
  assert.strictEqual(N.lastLine(null), '');
});

test('what the site shows now, and what it will', () => {
  assert.strictEqual(N.state({ name: null, shown: 'Samuel Brown', results_name: 'Samuel Brown', waiting: false }),
    'The site shows the name from the results.');
  assert.match(N.state({ name: 'Sam Brown', shown: 'Samuel Brown', results_name: 'Samuel Brown', waiting: true }),
    /^Saved\. The site will show Sam Brown in place of Samuel Brown in a few minutes/);
  // cleared, not yet put together again: back to the results name
  assert.match(N.state({ name: null, shown: 'Sam Brown', results_name: 'Samuel Brown', waiting: true }),
    /will show Samuel Brown in place of Sam Brown/);
  assert.strictEqual(N.state({ name: 'Sam Brown', shown: 'Sam Brown', waiting: false }), 'The site shows Sam Brown.');
});

test('the admins’ list of changes', () => {
  assert.strictEqual(N.changeLine({ at: '2026-12-03 14:05', by: 'jo@home.example', as: 'family', from: 'Sammy Brown', to: 'Sam Brown' }),
    '3 Dec 2026 · jo@home.example (a family member): Sammy Brown → Sam Brown');
  assert.strictEqual(N.changeLine({ at: '2026-12-04 10:00', by: 'admin@club.example', as: 'admin', from: 'Sam Brown', to: null, undo: true }),
    '4 Dec 2026 · admin@club.example (a club administrator), undone: Sam Brown → the results name');
});
