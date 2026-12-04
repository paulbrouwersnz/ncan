// Tests for assets/js/photo-on-teams.js: the "show my photo in the club's app"
// switch appears only for people the club's chat (and app) is switched on for.
//
//     node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'js', 'photo-on-teams.js'), 'utf8');

function el(id) {
  return {
    id, hidden: id === 'photo-app-note', children: [], textContent: '', checked: false, innerHTML: '',
    appendChild(c) { this.children.push(c); }, contains() { return false; }, addEventListener() {}
  };
}

async function run(answers) {
  const els = { 'me-photo': el('me-photo'), 'photo-app-note': el('photo-app-note') };
  const listeners = {};
  const asked = [];
  const ctx = {
    document: {
      getElementById: (id) => els[id] || null,
      createElement: () => {
        const box = el('box');
        // the box's own controls, once written
        ['photo-teams-show', 'photo-teams-label', 'photo-teams-help', 'photo-teams-status'].forEach((i) => { els[i] = el(i); });
        return box;
      },
      addEventListener: (name, fn) => { listeners[name] = fn; }
    },
    NCAN: {
      get: (p) => {
        asked.push(p);
        return p in answers ? Promise.resolve(answers[p]) : Promise.reject(new Error('404'));
      },
      send: () => Promise.resolve({ status: 200, body: {} })
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  listeners['ncan:me']();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  return { els, asked, shown: els['me-photo'].children.length > 0 && !els['me-photo'].children[0].hidden };
}

test('hidden when the chat is off for this person', async () => {
  const r = await run({ '/web-chat': { on: false }, '/me/photo/teams': { show: false, can_show: true } });
  assert.equal(r.shown, false);
  assert.deepEqual(r.asked, ['/web-chat']);
  assert.equal(r.els['photo-app-note'].hidden, true);
});

test('hidden when the API has no chat setting (404)', async () => {
  const r = await run({ '/me/photo/teams': { show: false, can_show: true } });
  assert.equal(r.shown, false);
  assert.deepEqual(r.asked, ['/web-chat']);
});

test('shown when the chat is on', async () => {
  const r = await run({ '/web-chat': { on: true }, '/me/photo/teams': { show: true, can_show: true, has_photo: true } });
  assert.equal(r.shown, true);
  assert.equal(r.els['photo-teams-show'].checked, true);
  assert.equal(r.els['photo-app-note'].hidden, false);
});

test('not offered to someone who can’t show a photo, even with the chat on', async () => {
  const r = await run({ '/web-chat': { on: true }, '/me/photo/teams': { show: false, can_show: false } });
  assert.equal(r.shown, false);
});
