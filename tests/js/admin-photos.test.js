// Tests for assets/js/admin-photos.js: an address being typed can be saved
// without leaving its field first.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../../assets/js/admin-photos.js'), 'utf8');

// just enough of an element for the editor to be drawn and typed in
function element(tag, cls, text) {
  const on = {};
  return {
    tag, className: cls || '', text: text || '', value: '', hidden: false, disabled: false, children: [], attrs: {},
    classList: { on: {}, add() {}, remove() {}, toggle(c, yes) { this.on[c] = yes; } },
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.children.push(c); return c; },
    set textContent(t) { this.text = t; this.children = []; },
    get textContent() { return this.text; },
    addEventListener(type, f) { (on[type] = on[type] || []).push(f); },
    fire(type) { (on[type] || []).forEach((f) => f.call(this, { target: this, preventDefault() {} })); }
  };
}
function find(root, match) {
  if (match(root)) { return root; }
  for (const c of root.children) { const f = find(c, match); if (f) { return f; } }
  return null;
}

const SRC = 'https://photos.ncan.nz/a/IMG_1.jpg';
const settings = { pools: { kids: { photos: [{ src: SRC, webp: 'https://photos.ncan.nz/a/IMG_1.web' }] } }, pages: {} };

async function open() {
  const ids = {};
  const sent = [];
  const box = {
    document: { getElementById: (id) => (ids[id] = ids[id] || element('div')) },
    NCANUI: { el: element },
    NCANDates: { stamp: String },
    FormLock: { lock() {} },
    PagePhotos: require('../../assets/js/page-photos.js'),
    NCAN: {
      get: (p) => Promise.resolve(p === '/admin/page-photos' ? { version: 1, settings } : {}),
      send: (p, data) => { sent.push(JSON.parse(JSON.stringify(data))); return Promise.resolve({ status: 200, body: { version: 2 } }); }
    },
    fetch: () => Promise.resolve({ json: () => ({ pools: {}, pages: {} }) }),
    addEventListener() {}, clearTimeout,
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref(); return t; }
  };
  box.window = box;
  vm.runInNewContext(code, box);
  box.AdminPhotos.start();
  await new Promise((r) => setTimeout(r, 20));
  return { ids, sent };
}

test('typing in an address turns Save on at once, and Save sends what was typed', async () => {
  const { ids, sent } = await open();
  assert.equal(ids['pp-save'].disabled, true);
  const webp = find(ids['pp-pools'], (e) => e.value === 'https://photos.ncan.nz/a/IMG_1.web');
  webp.value += 'p';
  webp.fire('input');           // still in the field: no "change" yet
  assert.equal(ids['pp-save'].disabled, false);
  assert.equal(ids['pp-dirty'].hidden, false);
  ids['pp-save'].fire('click');
  assert.deepEqual(sent[0].settings.pools.kids.photos, [{ src: SRC, webp: 'https://photos.ncan.nz/a/IMG_1.webp' }]);
  assert.equal(sent[0].since, 1);
});

test('Save stays on screen while something is unsaved, and goes back with Load the latest', async () => {
  const { ids } = await open();
  const stuck = () => !!ids['pp-foot'].classList.on['is-stuck'];
  assert.equal(stuck(), false);
  const src = find(ids['pp-pools'], (e) => e.value === SRC);
  src.fire('input');
  assert.equal(stuck(), true);
  ids['pp-save'].fire('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.match(ids['pp-status'].textContent, /^Saved as version 2/);
  assert.equal(stuck(), true);      // long enough to read it
  ids['pp-reload'].fire('click');   // nothing unsaved now: loads straight away
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(stuck(), false);
});

test('a pool that is open stays open after a save', async () => {
  const { ids } = await open();
  const before = ids['pp-pools'].children[0];
  before.open = true;
  find(before, (e) => e.value === SRC).fire('input');
  ids['pp-save'].fire('click');
  await new Promise((r) => setTimeout(r, 20));
  const after = ids['pp-pools'].children[0];
  assert.notEqual(after, before);
  assert.equal(after.open, true);
});
