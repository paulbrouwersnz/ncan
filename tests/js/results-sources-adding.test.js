// The Add a meeting form on Results sources: its Check button and form are wired up
// inside setUpAdding(), so nothing in that function may come after a return
// (a "return NCAN.get(...)" at its top once left Check doing nothing at all).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../../results-sources/index.html'), 'utf8');

function body(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start !== -1, name + ' is on the page');
  let i = html.indexOf('{', start), depth = 0;
  for (; i < html.length; i++) {
    if (html[i] === '{') { depth++; }
    if (html[i] === '}' && --depth === 0) { break; }
  }
  return html.slice(html.indexOf('{', start) + 1, i);
}

test('setUpAdding wires up Check and the form before it returns', () => {
  const b = body('setUpAdding');
  // the function's own return (indented 8 spaces) is its last statement
  const own = b.split('\n').map((l, n) => [l, n]).filter(([l]) => /^ {8}return\b/.test(l));
  assert.strictEqual(own.length, 1, 'one return at the top level of setUpAdding');
  const before = b.split('\n').slice(0, own[0][1]).join('\n');
  assert.ok(before.includes("$('add-check').addEventListener('click'"), 'Check is wired up before the return');
  assert.ok(before.includes("$('src-add').addEventListener('submit'"), 'the form is wired up before the return');
  assert.strictEqual(b.split('\n').slice(own[0][1] + 1).join('').trim(), '', 'nothing after the return');
});
