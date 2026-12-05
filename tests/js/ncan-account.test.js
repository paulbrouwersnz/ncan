// Tests for the sign-in box in assets/js/ncan-account.js, with a small stand-in
// for the page (no browser needed). Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '../../assets/js/ncan-account.js'), 'utf8');

// Just enough of an element for signIn(): children, text, attributes, events.
function makeEl(tag) {
  const handlers = {};
  const e = {
    tag, children: [], className: '', hidden: false, disabled: false, value: '',
    attrs: {}, classList: { add() {} },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fire(type, ev) {
      const event = Object.assign({ prevented: false, preventDefault() { this.prevented = true; } }, ev || {});
      (handlers[type] || []).forEach((fn) => fn(event));
      return event;
    },
    focus() { focused.push(this); },
    select() {},
  };
  let text = '';
  Object.defineProperty(e, 'textContent', {
    get() { return text; },
    set(v) { text = v; if (v === '') { e.children = []; } },
  });
  return e;
}

let focused = [];

function findAll(root, test, out = []) {
  if (test(root)) { out.push(root); }
  for (const c of root.children) { findAll(c, test, out); }
  return out;
}

function find(root, test) {
  if (test(root)) { return root; }
  for (const c of root.children) { const f = find(c, test); if (f) { return f; } }
  return null;
}

function setUp(replies) {
  const requests = [];
  const urls = [];
  const reloads = [];
  const sandbox = {
    location: { hostname: 'ncan.nz', href: 'https://ncan.nz/admin/', reload() { reloads.push(this.href); } },
    document: { createElement: makeEl, createTextNode: (t) => ({ text: t, children: [] }) },
    localStorage: { setItem() {}, removeItem() {}, getItem() { return null; } },
    fetch(url, opts) {
      urls.push(url);
      requests.push(JSON.parse(opts.body));
      const r = replies.shift();
      return Promise.resolve({ status: r.status, json: () => Promise.resolve(r.body || {}) });
    },
  };
  sandbox.window = sandbox;
  sandbox.NCANApiBase = require('../../assets/js/api-base.js');
  vm.runInNewContext(SRC, sandbox);
  const box = makeEl('div');
  sandbox.NCAN.signIn(box, 'Admins only.');
  const codeForm = find(box, (e) => /signin__code/.test(e.className));
  focused = [];
  const cells = findAll(codeForm, (e) => e.tag === 'input');
  return {
    requests, urls, reloads, sandbox, codeForm, cells,
    type(digits) { digits.split('').forEach((d, i) => { cells[i].value = d; cells[i].fire('input'); }); },
    input: find(box, (e) => e.tag === 'input'),
    button: find(box, (e) => e.tag === 'button'),
    form: find(box, (e) => e.tag === 'form'),
    status: find(box, (e) => e.className === 'signin__status'),
  };
}

const settle = () => new Promise((r) => setImmediate(r));
const SENT = { status: 202, body: { message: 'If that address is one the club has, a sign-in link is on its way.' } };

test('a mistyped address can be corrected and sent again', async () => {
  const p = setUp([SENT, SENT]);
  p.input.value = 'paul@brouwers.nz';
  p.form.fire('submit');
  await settle();
  assert.equal(p.button.disabled, true, 'button stays off after a send');
  assert.match(p.status.textContent, /on its way/);
  assert.match(p.status.textContent, /Change it above and send again/);

  p.input.value = 'paul@ncan.nz';
  p.input.fire('input');
  assert.equal(p.button.disabled, false, 'a new address can be sent');
  assert.equal(p.status.textContent, '');

  p.form.fire('submit');
  await settle();
  assert.deepEqual(p.requests.map((r) => r.email), ['paul@brouwers.nz', 'paul@ncan.nz']);
});

test('the same address does not turn the button back on', async () => {
  const p = setUp([SENT]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.input.value = ' paul@ncan.nz ';   // only spaces added
  p.input.fire('input');
  assert.equal(p.button.disabled, true);
});

test('a refused address can be fixed straight away', async () => {
  const p = setUp([{ status: 400, body: {} }, SENT]);
  p.input.value = 'paul@';
  p.form.fire('submit');
  await settle();
  assert.equal(p.button.disabled, false);
  assert.match(p.status.textContent, /doesn’t look like an email address/);
});

test('the code box shows once the email is sent, and signs in', async () => {
  const p = setUp([SENT, { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }]);
  assert.equal(p.codeForm.hidden, true, 'no code box before an email is sent');
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  assert.equal(p.codeForm.hidden, false);
  assert.match(p.status.textContent, /Type the code in below, or use the link/);
  p.type('123456');
  p.codeForm.fire('submit');
  await settle();
  assert.match(p.urls[1], /\/auth\/verify-code$/);
  assert.deepEqual(p.requests[1], { email: 'paul@ncan.nz', code: '123456' });
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/athletes/');
  assert.deepEqual(p.reloads, [], 'another page loads by itself');
  assert.match(p.status.textContent, /signed in/);
});

test('a code for the page it is on reloads that page', async () => {
  const p = setUp([SENT, { status: 200, body: { ok: true, next: 'https://ncan.nz/admin/#/x' } }]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.type('123456');
  p.codeForm.fire('submit');
  await settle();
  assert.deepEqual(p.reloads, ['https://ncan.nz/admin/#/x']);
});

test('a wrong code says so and can be typed again', async () => {
  const p = setUp([SENT, { status: 400, body: { error: 'That code didn’t work.' } }]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.type('111111');
  p.codeForm.fire('submit');
  await settle();
  assert.equal(p.status.textContent, 'That code didn’t work.');
  assert.deepEqual(p.cells.map((c) => c.value), ['', '', '', '', '', ''], 'all six boxes cleared');
  assert.equal(focused[focused.length - 1], p.cells[0], 'back to the first box');
  assert.equal(p.codeForm.hidden, false);
  assert.equal(find(p.codeForm, (e) => e.tag === 'button').disabled, false);
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/admin/');
});

test('the code is six boxes, and each digit moves on to the next', async () => {
  const p = setUp([SENT]);
  assert.equal(p.cells.length, 6);
  assert.equal(p.cells[0].id, 'signin-code', 'the label points at the first box');
  assert.equal(p.cells[0].attrs.autocomplete, 'one-time-code');
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  focused = [];
  p.cells[0].value = '7';
  p.cells[0].fire('input');
  assert.equal(focused[focused.length - 1], p.cells[1]);
  p.cells[1].value = 'x';
  p.cells[1].fire('input');
  assert.equal(p.cells[1].value, '', 'only digits');
  assert.equal(focused[focused.length - 1], p.cells[1], 'stays put on a non-digit');
});

test('a pasted or autofilled code spreads across the boxes', async () => {
  const WRONG = { status: 400, body: { error: 'That code didn’t work.' } };
  const p = setUp([SENT, WRONG, WRONG]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.cells[0].value = '123 456';            // the phone fills the first box with the whole code
  p.cells[0].fire('input');
  assert.deepEqual(p.cells.map((c) => c.value), ['1', '2', '3', '4', '5', '6']);
  await settle();
  assert.deepEqual(p.requests[1], { email: 'paul@ncan.nz', code: '123456' }, 'a full code goes at once');
  const ev = p.cells[3].fire('paste', { clipboardData: { getData: () => '654-321' } });
  assert.equal(ev.prevented, true);
  assert.deepEqual(p.cells.map((c) => c.value), ['6', '5', '4', '3', '2', '1'], 'a whole code fills from the first box');
  await settle();
  assert.deepEqual(p.requests[2], { email: 'paul@ncan.nz', code: '654321' });
});

test('Backspace in an empty box goes back and clears the one before', async () => {
  const p = setUp([SENT]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.type('12');
  focused = [];
  const ev = p.cells[2].fire('keydown', { key: 'Backspace' });
  assert.equal(ev.prevented, true);
  assert.equal(p.cells[1].value, '');
  assert.equal(focused[0], p.cells[1]);
});

test('Enter sends the code only once all six digits are in', async () => {
  const p = setUp([SENT, { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.type('12345');
  focused = [];
  p.codeForm.fire('submit');
  await settle();
  assert.equal(p.requests.length, 1, 'nothing sent');
  assert.match(p.status.textContent, /all six digits/);
  assert.equal(focused[0], p.cells[5], 'to the empty box');
  p.cells[5].value = '6';
  p.cells[5].fire('input');
  p.codeForm.fire('submit');
  await settle();
  assert.deepEqual(p.requests[1], { email: 'paul@ncan.nz', code: '123456' });
});

test('the last digit goes to Sign in and sends the code', async () => {
  const p = setUp([SENT, { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.type('12345');
  assert.equal(p.requests.length, 1, 'not yet');
  focused = [];
  p.type('123456');
  assert.equal(focused[focused.length - 1], find(p.codeForm, (e) => e.tag === 'button'), 'on to Sign in');
  await settle();
  assert.equal(p.requests.length, 2, 'sent once');
  assert.deepEqual(p.requests[1], { email: 'paul@ncan.nz', code: '123456' });
  assert.match(p.status.textContent, /signed in/);
});

test('changing the address puts the code box away', async () => {
  const p = setUp([SENT]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.input.value = 'paul@brouwers.nz';
  p.input.fire('input');
  assert.equal(p.codeForm.hidden, true);
});

// --- where people go after signing in -------------------------------------

function account(replies, store) {
  const sandbox = {
    location: { hostname: 'ncan.nz', protocol: 'https:', host: 'ncan.nz', href: 'https://ncan.nz/sign-in/' },
    document: { createElement: makeEl, createTextNode: (t) => ({ text: t, children: [] }) },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    fetch() {
      const r = replies.shift();
      return Promise.resolve({ ok: r.status < 300, status: r.status, json: () => Promise.resolve(r.body || {}) });
    },
  };
  sandbox.window = sandbox;
  sandbox.NCANApiBase = require('../../assets/js/api-base.js');
  vm.runInNewContext(SRC, sandbox);
  return sandbox.NCAN;
}

test('everyone lands on My NCAN, which has the club tools for staff', () => {
  const N = account([], {});
  assert.equal(N.home({ role: 'admin' }), '/me/');
  assert.equal(N.home({ role: 'committee' }), '/me/');
  assert.equal(N.home({ role: 'coach' }), '/me/');
  assert.equal(N.home({ role: 'family' }), '/me/');
  assert.equal(N.home(null), '/me/');
});

test('each role can do everything the roles below it can', () => {
  const N = account([], {});
  assert.deepEqual(Array.from(N.RANK), ['family', 'coach', 'committee', 'admin']);
  const rows = [['family', false, false, false], ['coach', true, false, false],
    ['committee', true, true, false], ['admin', true, true, true], [undefined, false, false, false]];
  for (const [role, coach, committee, admin] of rows) {
    const who = role ? { role } : null;
    assert.deepEqual([N.atLeast(who, 'coach'), N.atLeast(who, 'committee'), N.atLeast(who, 'admin')],
      [coach, committee, admin], String(role));
  }
  assert.equal(N.atLeast('committee', 'coach'), true);       // a role name works too
  assert.equal(N.atLeast({ role: 'nobody' }, 'family'), false);
});

test('the coaches note shows for the committee only', () => {
  const N = account([], {});
  for (const role of ['family', 'coach', 'committee', 'admin']) {
    const parent = makeEl('div');
    const list = parent.appendChild(makeEl('div'));
    parent.insertBefore = (n, ref) => { parent.children.splice(parent.children.indexOf(ref), 0, n); return n; };
    list.parentNode = parent;
    const note = N.coachesNote(list, { role });
    assert.equal(!!note, role === 'committee', role);
    if (note) {
      assert.equal(parent.children[0], note);
      assert.match(note.textContent, /Coaches usually make changes here/);
    }
  }
});

test('staff see My NCAN, with their club tools, in the account line', () => {
  const N = account([], {});
  const box = makeEl('p');
  N.account(box, { email: 'pat@club.example', role: 'coach', athletes: 'all',
    own: [{ id: 1, name: 'Sam Brown', slug: 'sam-brown' }, { id: 2, name: 'Amy Brown', slug: 'amy-brown' }] });
  const links = box.children.filter((c) => c.className === 'account-line__own');
  // one link to My NCAN (/me/), which has a card for each and the club tools
  assert.deepEqual(links.map((a) => [a.textContent, a.href]), [['My NCAN', '/me/']]);
  // staff with no athletes of their own get it too, for their tools; nothing says Club admin
  const admin = makeEl('p');
  N.account(admin, { email: 'a@club.example', role: 'admin', athletes: 'all', own: [] });
  assert.deepEqual(admin.children.filter((c) => c.className === 'account-line__own').map((a) => a.href), ['/me/']);
  assert.equal(admin.children.filter((c) => c.className === 'account-line__admin').length, 0);
  // a family's own pages are their whole athletes list: nothing extra
  const fam = makeEl('p');
  N.account(fam, { email: 'p@home.example', role: 'family', athletes: [], own: [{ id: 1, name: 'Sam Brown', slug: 'sam-brown' }] });
  assert.equal(fam.children.filter((c) => c.className === 'account-line__own').length, 0);
});

test('#/next/ addresses read and write the page to go on to', () => {
  const N = account([], {});
  assert.equal(N.nextFromHash('#/next/athlete/%23/sam-brown'), '/athlete/#/sam-brown');
  assert.equal(N.nextFromHash('#/next/athlete/#/sam-brown'), '/athlete/#/sam-brown');
  assert.equal(N.nextFromHash('#/next/junior-athletics/%23/plan/2026-11-24'), '/junior-athletics/#/plan/2026-11-24');
  assert.equal(N.nextFromHash('#/next/admin/'), '/admin/');
  for (const bad of ['', '#', '#/next', '#/next/', '#/next//evil.example/x', '#/next/%2F%2Fevil.example',
    '#/next/sign-in/', '#/next/%E0%A4%A', '#/other/admin/', null, undefined]) {
    const got = N.nextFromHash(bad);
    assert.ok(got === null || got === '/', String(bad) + ' -> ' + got);
  }
  assert.equal(N.signInLink('/athlete/#/sam-brown'), '/sign-in/#/next/athlete/%23/sam-brown');
  assert.equal(N.signInLink('/admin/'), '/sign-in/#/next/admin/');
  assert.equal(N.signInLink('https://evil.example/'), '/sign-in/');
  for (const path of ['/athlete/#/sam-brown', '/junior-athletics/#/plan/2026-11-24', '/admin/#page-photos', '/a%20b/']) {
    assert.equal(N.nextFromHash(N.signInLink(path).slice('/sign-in/'.length)), path, path);
  }
});

test('next only ever points to a page of this website', () => {
  const N = account([], {});
  assert.equal(N.safeNext('/athletes/'), '/athletes/');
  assert.equal(N.safeNext('/athlete/#/sam-brown'), '/athlete/#/sam-brown');
  assert.equal(N.safeNext('/junior-athletics/#/plan/2026-11-24'), '/junior-athletics/#/plan/2026-11-24');
  assert.equal(N.safeNext('https://ncan.nz/admin/#page-photos'), '/admin/#page-photos');
  for (const bad of ['https://evil.example/', '//evil.example/x', '/\\evil.example', 'javascript:alert(1)',
    'athletes/', '/a b/', '', null, 42, 'https://ncan.nz.evil.example/', '/sign-in/', '/sign-in/?next=/x',
    '/sign-in', '/sign-in/index.html']) {
    assert.equal(N.safeNext(bad), null, String(bad));
  }
});

test('me() remembers whether someone is signed in, for the header link', async () => {
  const store = {};
  const N = account([{ status: 200, body: { email: 'c@club.example', role: 'coach' } }, { status: 401 }], store);
  await N.me();
  assert.equal(store['ncan-signed-in'], '1');
  assert.equal(await N.me(), null);
  assert.equal('ncan-signed-in' in store, false);
});

// ------------------------------------------------------------ waiting to be approved from the link

// setUp, with a hand-run clock for the checks every 3 seconds
function setUpWaiting(replies) {
  const timers = [];
  const p = setUp(replies);
  p.sandbox.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  p.sandbox.clearTimeout = (id) => { if (timers[id - 1]) { timers[id - 1].fn = null; } };
  p.tick = async () => {
    const due = timers.splice(0).filter((t) => t.fn);
    due.forEach((t) => t.fn());
    await settle();
    await settle();
    return due.length;
  };
  p.timers = timers;
  return p;
}
const WAITING = { status: 202, body: { message: 'If that address is one the club has, a sign-in code and link are on their way.', wait: 'w-secret', minutes: 30 } };

test('the box waits to be approved from the link, and signs in when it is', async () => {
  const p = setUpWaiting([WAITING, { status: 202, body: { waiting: true } },
    { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  assert.match(p.status.textContent, /link can sign in this one instead/);
  assert.equal(p.timers[0].ms, 3000);
  await p.tick();
  assert.match(p.urls[1], /\/auth\/wait$/);
  assert.deepEqual(p.requests[1], { wait: 'w-secret' });
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/admin/', 'still waiting');
  await p.tick();
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/athletes/');
  assert.match(p.status.textContent, /Approved from your email/);
  assert.equal(await p.tick(), 0, 'no more checks once signed in');
});

test('the code signing in stops the waiting', async () => {
  const p = setUpWaiting([WAITING, { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.type('123456');
  await settle();
  assert.match(p.urls[1], /\/auth\/verify-code$/);
  assert.equal(await p.tick(), 0);
  assert.equal(p.urls.length, 2);
});

test('changing the address stops the waiting', async () => {
  const p = setUpWaiting([WAITING]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  p.input.value = 'paul@brouwers.nz';
  p.input.fire('input');
  assert.equal(await p.tick(), 0);
  assert.equal(p.urls.length, 1);
});

test('the waiting stops when the link would have run out', async () => {
  const p = setUpWaiting([Object.assign({}, WAITING, { body: Object.assign({}, WAITING.body, { minutes: 1e-6 }) })]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  await new Promise((r) => setTimeout(r, 5));
  await p.tick();
  assert.equal(p.urls.length, 1, 'no check after the time is up');
  assert.equal(await p.tick(), 0);
});

test('without a waiting secret there is no waiting, and no mention of it', async () => {
  const p = setUpWaiting([SENT]);
  p.input.value = 'paul@ncan.nz';
  p.form.fire('submit');
  await settle();
  assert.doesNotMatch(p.status.textContent, /another device/);
  assert.equal(p.timers.length, 0);
});

// staffOnly(): the admin pages' sign-in check
function staffPage(reply) {
  const els = { 'admin-status': makeEl('p'), 'admin-signin': makeEl('div'), account: makeEl('p') };
  els['admin-signin'].hidden = true;
  const sandbox = {
    location: { hostname: 'ncan.nz', href: 'https://ncan.nz/admin/', protocol: 'https:', host: 'ncan.nz', hash: '' },
    document: { createElement: makeEl, createTextNode: (t) => ({ text: t, children: [] }), getElementById: (id) => els[id] },
    localStorage: { setItem() {}, removeItem() {}, getItem() { return null; } },
    fetch() {
      if (reply === 'down') { return Promise.reject(new Error('offline')); }
      return Promise.resolve({ ok: reply.status === 200, status: reply.status, json: () => Promise.resolve(reply.body || {}) });
    },
  };
  sandbox.window = sandbox;
  sandbox.NCANApiBase = require('../../assets/js/api-base.js');
  vm.runInNewContext(SRC, sandbox);
  return { els, NCAN: sandbox.NCAN };
}

test('staffOnly: someone with the role gets the page', async () => {
  const p = staffPage({ status: 200, body: { email: 'a@ncan.nz', role: 'admin' } });
  const who = await p.NCAN.staffOnly('committee');
  assert.equal(who.role, 'admin');
  assert.equal(p.els['admin-signin'].hidden, true);
});

test('staffOnly: signed out gets the sign-in box, saying who the page is for', async () => {
  const p = staffPage({ status: 401 });
  assert.equal(await p.NCAN.staffOnly('admin'), null);
  assert.equal(p.els['admin-signin'].hidden, false);
  assert.ok(find(p.els['admin-signin'], (e) => e.textContent === 'This page is for club administrators. Sign in with your email address.'));
});

test('staffOnly: a role that does not reach the page gets a link to their own page', async () => {
  const p = staffPage({ status: 200, body: { email: 'c@ncan.nz', role: 'coach' } });
  assert.equal(await p.NCAN.staffOnly('admin'), null);
  assert.equal(p.els['admin-status'].textContent, 'This page is for club administrators. ');
  const link = find(p.els['admin-status'], (e) => e.tag === 'a');
  assert.equal(link.href, '/me/');
});

test('staffOnly: the API out of reach says so', async () => {
  const p = staffPage('down');
  assert.equal(await p.NCAN.staffOnly('coach'), null);
  assert.match(p.els['admin-status'].textContent, /could not be reached/);
});
