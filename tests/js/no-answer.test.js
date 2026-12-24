// Every change a page sends (NCAN.send, NCAN.sendFile) says something when no answer comes
// back: those promises reject when the club's API can't be reached, and a caller with only
// a success handler leaves the person not knowing. Run with: node --test "tests/js/*.test.js"
//
// A send passes when it is one of:
//   NCANUI.sending(button, say, NCAN.send(...), got)     the usual way (assets/js/ui.js)
//   NCAN.send(...).then(got, lost)  or  ....catch(lost)
//   marked  // no answer: <why>  on its line or the line above, when it's deliberate
//                                (such as a promise returned to a caller that handles it)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', 'assets', 'js');

// the script with its comments, strings and regular expressions blanked out (same length,
// same lines), so brackets and commas can be counted
function blank(src) {
  const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`|\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/g;
  let out = '', at = 0, m;
  while ((m = token.exec(src))) {
    const before = (out.slice(-200) + src.slice(at, m.index)).trimEnd();
    const comment = /^\/[/*]/.test(m[0]);
    // a / after a value divides; after anything else it starts a regular expression
    if (m[0][0] === '/' && !comment && /[\w$)\]]$/.test(before) && !/\b(return|typeof|case)$/.test(before)) {
      token.lastIndex = m.index + 1;
      continue;
    }
    out += src.slice(at, m.index) + m[0].replace(/[^\n]/g, comment ? ' ' : '_');
    at = m.index + m[0].length;
  }
  return out + src.slice(at);
}

// from an opening bracket: where it closes, and how many arguments are inside
function call(code, open) {
  let depth = 0, commas = 0;
  for (let i = open; i < code.length; i++) {
    if ('([{'.includes(code[i])) { depth++; }
    else if (')]}'.includes(code[i])) { depth--; if (!depth) { return { end: i + 1, args: code.slice(open + 1, i).trim() ? commas + 1 : 0 }; } }
    else if (code[i] === ',' && depth === 1) { commas++; }
  }
  throw new Error('a bracket never closes');
}

// the calls whose brackets are still open at `at`: is one of them sending( ?
function insideSending(code, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (')]}'.includes(code[i])) { depth++; }
    else if ('([{'.includes(code[i])) {
      if (depth) { depth--; continue; }
      return code[i] === '(' && /\bsending$/.test(code.slice(0, i));
    }
  }
  return false;
}

// the line numbers of sends that could go unanswered without a word
function silent(src) {
  const code = blank(src), lines = src.split('\n'), found = [];
  const sends = /\bNCAN\s*\.\s*(?:send|sendFile)\s*\(/g;
  let m;
  while ((m = sends.exec(code))) {
    let at = call(code, m.index + m[0].length - 1).end, ok = insideSending(code, m.index), next;
    while (!ok && (next = /^\s*\.\s*(then|catch|finally)\s*\(/.exec(code.slice(at)))) {
      const c = call(code, at + next[0].length - 1);
      ok = next[1] === 'catch' ? c.args > 0 : next[1] === 'then' && c.args > 1;
      at = c.end;
    }
    const line = src.slice(0, m.index).split('\n').length;
    if (!ok && !/\/\/ no answer: \S/.test(lines[line - 1] + '\n' + (lines[line - 2] || ''))) { found.push(line); }
  }
  return found;
}

test('the check itself tells handled sends from silent ones', () => {
  const ok = [
    "NCAN.send('/a', {}).then(function (r) { f(r, 1); }, function () {});",
    "NCAN.send('/a', {}).then(f).catch(g);",
    "NCANUI.sending(b, null, NCAN.send('/a', { x: 1 }), f);",
    "// no answer: the caller says so\nreturn NCAN.send('/a');",
    "// NCAN.send('/a')",
    "var s = 'NCAN.send(';"
  ];
  const bad = [
    "NCAN.send('/a', {});",
    "NCAN.send('/a', {}).then(function (r) { f(r, 1); });",
    "NCAN.sendFile('/a', x)\n  .then(f);",
    "sending(b, null, x, function () { NCAN.send('/a').then(f); });",
    "var r = /[/(]'/; NCAN.send(')').then(f);"
  ];
  ok.forEach((s) => assert.deepEqual(silent(s), [], s));
  bad.forEach((s) => assert.equal(silent(s).length, 1, s));
});

test('every change sent says something when no answer comes back', () => {
  const found = [];
  fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).forEach((f) => {
    silent(fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r\n/g, '\n')).forEach((line) => found.push('assets/js/' + f + ':' + line));
  });
  assert.deepEqual(found, [], 'use NCANUI.sending (assets/js/ui.js), or add a failure handler');
});
