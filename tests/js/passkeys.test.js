// Tests for passkeys: the sign-in box's "Sign in with a passkey" (assets/js/ncan-account.js)
// and the wording on Your profile (assets/js/my-passkeys.js). A small stand-in for the page
// and the browser's passkey support; no browser needed. Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../../assets/js/my-passkeys.js');

const SRC = fs.readFileSync(path.join(__dirname, '../../assets/js/ncan-account.js'), 'utf8');

function makeEl(tag) {
  const handlers = {};
  const e = {
    tag, children: [], className: '', hidden: false, disabled: false, value: '', autocomplete: '',
    attrs: {}, classList: { add() {} },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fire(type) { (handlers[type] || []).forEach((fn) => fn({ preventDefault() {} })); },
  };
  let text = '';
  Object.defineProperty(e, 'textContent', {
    get() { return text; },
    set(v) { text = v; if (v === '') { e.children = []; } },
  });
  return e;
}

function find(root, ok) {
  if (ok(root)) { return root; }
  for (const c of root.children || []) { const f = find(c, ok); if (f) { return f; } }
  return null;
}

const bytes = (s) => new TextEncoder().encode(s).buffer;
const b64 = (s) => Buffer.from(s).toString('base64url');
const OPTIONS = { status: 200, body: { ticket: 'T1', options: { challenge: b64('challenge!'), rpId: 'ncan.nz',
  userVerification: 'required', allowCredentials: [] } } };

// A passkey as the browser hands it over (no toJSON, as in older browsers)
function credential() {
  return {
    id: b64('key-1'), rawId: bytes('key-1'), type: 'public-key', authenticatorAttachment: 'platform',
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: bytes('{"x":1}'), authenticatorData: bytes('auth'), signature: bytes('sig'),
      userHandle: bytes('me') },
  };
}

// The page with a browser that can use passkeys. `gets` decides what each
// navigator.credentials.get call does (a function of its options).
function setUp(replies, gets, more) {
  const requests = [], urls = [], asked = [];
  const sandbox = Object.assign({
    location: { hostname: 'ncan.nz', href: 'https://ncan.nz/admin/', reload() {} },
    document: { createElement: makeEl, createTextNode: (t) => ({ text: t, children: [] }) },
    localStorage: { setItem() {}, removeItem() {}, getItem() { return null; } },
    atob, btoa, setTimeout, clearTimeout, AbortController,
    PublicKeyCredential: {},
    navigator: { credentials: {
      create() { return Promise.reject(new Error('not here')); },
      get(o) { asked.push(o); return (gets.shift() || (() => new Promise(() => {})))(o); },
    } },
    fetch(url, opts) {
      urls.push(url);
      requests.push(JSON.parse(opts.body));
      const r = replies.shift();
      return Promise.resolve({ status: r.status, json: () => Promise.resolve(r.body || {}) });
    },
  }, more || {});
  sandbox.window = sandbox;
  sandbox.NCANApiBase = require('../../assets/js/api-base.js');
  vm.runInNewContext(SRC, sandbox);
  const box = makeEl('div');
  sandbox.NCAN.signIn(box, 'Admins only.');
  return {
    sandbox, requests, urls, asked, box,
    passkey: find(box, (e) => e.tag === 'button' && e.textContent === 'Sign in with a passkey'),
    input: find(box, (e) => e.tag === 'input'),
    status: find(box, (e) => e.className === 'signin__status'),
  };
}

const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise((r) => setImmediate(r)); } };

test('no passkey button where the browser has no passkeys', () => {
  const sandbox = {
    location: { hostname: 'ncan.nz', href: 'https://ncan.nz/' },
    document: { createElement: makeEl, createTextNode: (t) => ({ text: t, children: [] }) },
    localStorage: { setItem() {}, removeItem() {}, getItem() { return null; } },
    navigator: {},
  };
  sandbox.window = sandbox;
  sandbox.NCANApiBase = require('../../assets/js/api-base.js');
  vm.runInNewContext(SRC, sandbox);
  const box = makeEl('div');
  sandbox.NCAN.signIn(box);
  assert.equal(find(box, (e) => e.textContent === 'Sign in with a passkey'), null);
  assert.equal(sandbox.NCAN.passkey.supported(), false);
});

test('the passkey button signs in and goes on', async () => {
  const p = setUp([OPTIONS, { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }],
    [() => Promise.resolve(credential())]);
  assert.ok(p.passkey, 'the button is there');
  p.passkey.fire('click');
  assert.equal(p.passkey.disabled, true);
  await settle();
  assert.match(p.urls[0], /\/auth\/passkey\/options$/);
  const pk = p.asked[0].publicKey;
  assert.equal(Buffer.from(pk.challenge).toString(), 'challenge!');
  assert.equal(p.asked[0].mediation, undefined, 'asked at once');
  assert.match(p.urls[1], /\/auth\/passkey\/sign-in$/);
  assert.deepEqual(JSON.parse(JSON.stringify(p.requests[1])), {
    ticket: 'T1', next: 'https://ncan.nz/admin/', credential: {
      id: b64('key-1'), rawId: b64('key-1'), type: 'public-key', authenticatorAttachment: 'platform',
      clientExtensionResults: {}, response: { clientDataJSON: b64('{"x":1}'), authenticatorData: b64('auth'),
        signature: b64('sig'), userHandle: b64('me') } } });
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/athletes/');
  assert.match(p.status.textContent, /signed in/);
});

test('choosing no passkey says so, and nothing is sent', async () => {
  const p = setUp([OPTIONS], [() => Promise.reject({ name: 'NotAllowedError' })]);
  p.passkey.fire('click');
  await settle();
  assert.equal(p.urls.length, 1);
  assert.equal(p.passkey.disabled, false);
  assert.match(p.status.textContent, /No passkey was used/);
});

test('a passkey the API refuses gives its words', async () => {
  const p = setUp([OPTIONS, { status: 400, body: { error: 'That passkey didn’t sign you in.' } }],
    [() => Promise.resolve(credential())]);
  p.passkey.fire('click');
  await settle();
  assert.equal(p.status.textContent, 'That passkey didn’t sign you in.');
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/admin/');
});

test('the email box offers saved passkeys where the browser can', async () => {
  let pick;
  const p = setUp([OPTIONS, { status: 200, body: { ok: true, next: 'https://ncan.nz/me/' } }],
    [() => new Promise((resolve) => { pick = resolve; })],
    { PublicKeyCredential: { isConditionalMediationAvailable: () => Promise.resolve(true) } });
  await settle();
  assert.equal(p.input.autocomplete, 'email webauthn');
  assert.equal(p.asked.length, 1);
  assert.equal(p.asked[0].mediation, 'conditional');
  assert.ok(p.asked[0].signal, 'can be stopped when the button is pressed');
  pick(credential());
  await settle();
  assert.equal(p.sandbox.location.href, 'https://ncan.nz/me/');
});

test('pressing the button stops the waiting request first', async () => {
  const p = setUp([OPTIONS, OPTIONS], [
    (o) => new Promise((resolve, reject) => o.signal.addEventListener('abort', () => reject({ name: 'AbortError' }))),
    () => Promise.reject({ name: 'NotAllowedError' })],
  { PublicKeyCredential: { isConditionalMediationAvailable: () => Promise.resolve(true) } });
  await settle();
  p.passkey.fire('click');
  await settle();
  assert.equal(p.asked[0].signal.aborted, true);
  assert.equal(p.asked[1].mediation, undefined);
  assert.match(p.status.textContent, /No passkey was used/, 'the stopped request says nothing of its own');
});

test('options and answers in the browser’s own way when it has one', () => {
  const p = setUp([], [], { PublicKeyCredential: {
    parseCreationOptionsFromJSON: (o) => ({ parsed: o.challenge }) } });
  const N = p.sandbox.NCAN.passkey;
  assert.deepEqual(N.creationOptions({ challenge: 'abc' }), { parsed: 'abc' });
  assert.deepEqual(N.toJSON({ toJSON: () => ({ id: 'x' }) }), { id: 'x' });
  const made = setUp([], []).sandbox.NCAN.passkey.creationOptions({
    challenge: b64('c'), user: { id: b64('handle'), name: 'a@b.nz', displayName: 'A' },
    excludeCredentials: [{ type: 'public-key', id: b64('old') }] });
  assert.equal(Buffer.from(made.user.id).toString(), 'handle');
  assert.equal(Buffer.from(made.excludeCredentials[0].id).toString(), 'old');
  assert.equal(made.user.name, 'a@b.nz');
});

test('what went wrong, in words', () => {
  const N = setUp([], []).sandbox.NCAN.passkey;
  assert.match(N.trouble({ name: 'NotAllowedError' }), /No passkey was used/);
  assert.equal(N.trouble({ name: 'InvalidStateError' }), 'This device already has a passkey for you.');
  assert.equal(N.trouble(new Error('Boom')), 'Boom');
});

test('Your profile: a passkey described', () => {
  assert.equal(P.dateText('2026-12-03T15:47:21'), '3 December 2026');
  assert.equal(P.dateText(null), '');
  assert.equal(P.describe({ added: '2026-12-03T10:00:00', last_used: null, synced: false }),
    'Added 3 December 2026, not used yet.');
  assert.equal(P.describe({ added: '2026-12-03T10:00:00', last_used: '2026-12-04T09:00:00', synced: true }),
    'Added 3 December 2026, last used 4 December 2026. Kept by a password manager, so it works on your other devices too.');
  assert.match(P.removeText({ name: 'My phone' }, 1), /^Remove the passkey “My phone”\?/);
  assert.match(P.removeText({ name: 'My phone' }, 1), /still sign in with the emailed code/);
  assert.match(P.removeText({ name: 'My phone' }, 2), /Your other passkeys and the emailed code still work/);
  assert.match(P.addedText({ name: 'Passkey on Mac' }), /^Added “Passkey on Mac”/);
});

test('before this browser has a passkey, it is a quiet line under the email box', () => {
  const p = setUp([], []);
  const top = p.box.children.findIndex((c) => /signin__passkey/.test(c.className));
  const form = p.box.children.findIndex((c) => c.tag === 'form');
  const line = p.box.children[top];
  assert.ok(top > form, 'after the email form');
  assert.match(line.className, /signin__passkey--later/);
  assert.match(line.children[0].text, /Added a passkey on Your profile\?/);
  assert.equal(p.passkey.className, 'signin__link');
});

test('once this browser has used a passkey, its button comes first', async () => {
  const store = {};
  const localStorage = { setItem(k, v) { store[k] = v; }, removeItem(k) { delete store[k]; }, getItem(k) { return k in store ? store[k] : null; } };
  const p = setUp([OPTIONS, { status: 200, body: { ok: true, next: 'https://ncan.nz/athletes/' } }],
    [() => Promise.resolve(credential())], { localStorage });
  p.passkey.fire('click');
  await settle();
  assert.equal(store['ncan-passkey'], '1', 'remembered after a passkey sign-in');
  const again = setUp([], [], { localStorage });
  assert.equal(again.box.children.findIndex((c) => /signin__passkey/.test(c.className)), 2, 'right under the intro');
  assert.match(again.passkey.className, /btn--ghost/);
});

// Your profile's "Add a passkey", with the API and the browser stood in for
function profile(createImpl) {
  const ids = {};
  for (const id of ['passkeys', 'passkey-list', 'passkey-status', 'passkey-add', 'passkey-none',
    'passkey-unsupported', 'passkey-acting']) { ids[id] = makeEl(id === 'passkey-add' ? 'button' : 'div'); }
  ids.passkeys.hidden = true;
  const sent = [];
  let ticket = 0;
  const created = [];
  const N = {
    me: () => Promise.resolve({ email: 'paul@ncan.nz' }),
    get: () => Promise.resolve({ available: true, passkeys: [] }),
    send(path, body) {
      sent.push(path);
      if (path === '/me/passkeys/options') {
        ticket += 1;
        return Promise.resolve({ status: 200, body: { ticket: 'T' + ticket, options: { challenge: 'c' + ticket } } });
      }
      return Promise.resolve({ status: 200, body: { passkeys: [], passkey: { name: 'Phone' }, got: body } });
    },
    passkey: {
      supported: () => true,
      creationOptions: (o) => o,
      toJSON: (c) => c,
      trouble: (err) => (err && err.name === 'NotAllowedError' ? 'No passkey was used. Try again, or get a code by email.' : 'Sorry.'),
    },
  };
  const win = {
    NCAN: N,
    document: { getElementById: (id) => ids[id], createElement: makeEl },
    navigator: { credentials: { create(o) { created.push(o.publicKey); return createImpl(o.publicKey); } } },
  };
  P.start(win);
  return { ids, sent, created };
}

test('Add a passkey asks the browser straight from the click, with options fetched ahead', async () => {
  const p = profile(() => Promise.resolve({ id: 'cred' }));
  await settle();
  assert.deepEqual(p.sent, ['/me/passkeys/options'], 'fetched when the page loads');
  p.ids['passkey-add'].fire('click');
  assert.equal(p.created.length, 1, 'the browser is asked at once, not after a wait on the network');
  assert.equal(p.created[0].challenge, 'c1');
  await settle();
  assert.deepEqual(p.sent, ['/me/passkeys/options', '/me/passkeys/add', '/me/passkeys/options'],
    'added with its ticket, then a fresh one ready for the next');
  assert.match(p.ids['passkey-status'].textContent, /Phone/);
});

test('a refused passkey says what the browser said, and the next try uses a fresh ticket', async () => {
  const err = Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' });
  const p = profile(() => Promise.reject(err));
  await settle();
  p.ids['passkey-add'].fire('click');
  await settle();
  assert.equal(p.ids['passkey-status'].textContent,
    'No passkey was used. Try again, or get a code by email. (Your browser said: The operation either timed out or was not allowed.)');
  assert.equal(p.ids['passkey-add'].disabled, false);
  p.ids['passkey-add'].fire('click');
  assert.equal(p.created[1].challenge, 'c2', 'a new ticket each try');
});
