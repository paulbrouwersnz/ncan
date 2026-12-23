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
    tag, className: cls || '', textContent: text || '', value: '', hidden: false, disabled: false, children: [], attrs: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.children.push(c); return c; },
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
    addEventListener() {}, setTimeout, clearTimeout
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
