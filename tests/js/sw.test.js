// Tests for the service worker's notifications (sw.js): a push shows where, and a click opens that chat.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function worker(windows) {
  const handlers = {}, shown = [], opened = [], posted = [], notes = {};
  const self = {
    location: { hostname: 'ncan.nz' },
    addEventListener: (t, f) => { handlers[t] = f; },
    skipWaiting() {},
    navigator: {},
    caches: { open: () => Promise.resolve({ put: (k, r) => r.text().then((t) => { notes[k] = JSON.parse(t); }) }) },
    clients: {
      claim: () => Promise.resolve(),
      matchAll: () => Promise.resolve(windows),
      openWindow: (u) => { opened.push(u); return Promise.resolve(); }
    },
    registration: {
      showNotification: (title, o) => { shown.push({ title, ...o, open: true }); return Promise.resolve(); },
      getNotifications: (f) => Promise.resolve(shown.filter((n) => n.open && n.tag === f.tag)
        .map((n) => ({ close() { n.open = false; } })))
    }
  };
  windows.forEach((w) => { w.postMessage = (m) => posted.push({ ...m, to: w.url }); w.focus = () => Promise.resolve(); });
  const ctx = { self, clients: self.clients, URL, JSON, Promise, Response, Date, fetch: () => Promise.resolve() };
  ctx.importScripts = (p) => vm.runInContext(fs.readFileSync(path.join(__dirname, '../..', p), 'utf8'), ctx);
  vm.createContext(ctx);
  ctx.this = ctx;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8'), ctx);
  return { handlers, shown, opened, posted, notes };
}

function fire(w, type, ev) {
  let wait = Promise.resolve();
  w.handlers[type]({ waitUntil: (p) => { wait = p; }, ...ev });
  return wait;
}

test('a push shows which chat, and tells an open chat page', async () => {
  const page = { url: 'https://ncan.nz/chat/#/club', focused: false, visibilityState: 'hidden' };
  const w = worker([page]);
  await fire(w, 'push', { data: { json: () => ({ title: 'New message in Relay squad', body: 'Open the chat on ncan.nz to read it.',
    tag: 'sub:9', data: { team: 4, subchat: 9, message: 12 } }) } });
  assert.strictEqual(w.shown.length, 1);
  assert.strictEqual(w.shown[0].title, 'New message in Relay squad');
  assert.strictEqual(w.shown[0].tag, 'sub:9');
  assert.strictEqual(w.shown[0].data.where, '#/sub/9/m/12');   // opens at the message
  assert.strictEqual(w.posted[0].type, 'ncan-chat-push');
});

test('no notification stays for the chat already in front (a silent one, closed at once)', async () => {
  const w = worker([{ url: 'https://ncan.nz/chat/#/sub/9', focused: true, visibilityState: 'visible' }]);
  await fire(w, 'push', { data: { json: () => ({ title: 'x', data: { team: 4, subchat: 9, message: 30 } }) } });
  assert.strictEqual(w.shown.filter((n) => n.open).length, 0);
  assert.strictEqual(w.shown.length, 1);
  assert.strictEqual(w.shown[0].silent, true);
});

test('another page of the site in front: the notification shows', async () => {
  const w = worker([{ url: 'https://ncan.nz/calendar/', focused: true, visibilityState: 'visible' }]);
  await fire(w, 'push', { data: { json: () => ({ title: 'New message in Relay squad', data: { team: 4, subchat: 9 } }) } });
  assert.strictEqual(w.shown.length, 1);
  assert.strictEqual(w.shown[0].title, 'New message in Relay squad');
});

test('a click opens the chat, or brings an open chat page forward', async () => {
  const none = worker([]);
  const note = { close() {}, data: { where: '#/team/4/chat' } };
  await fire(none, 'notificationclick', { notification: note });
  assert.deepStrictEqual([...none.opened], ['/chat/#/team/4/chat']);
  const one = worker([{ url: 'https://ncan.nz/chat/', focused: false }]);
  await fire(one, 'notificationclick', { notification: note });
  assert.strictEqual(one.opened.length, 0);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(one.posted)), [{ type: 'ncan-chat-open', where: '#/team/4/chat', to: 'https://ncan.nz/chat/' }]);
});

test('a click with no chat open leaves a note of where it was going (an iPhone app opens at its start page)', async () => {
  const w = worker([{ url: 'https://ncan.nz/', focused: false }]);
  await fire(w, 'notificationclick', { notification: { close() {}, data: { where: '#/sub/9/m/12' } } });
  assert.deepStrictEqual([...w.opened], ['/chat/#/sub/9/m/12']);
  const note = w.notes['/__ncan/note-open'];
  assert.strictEqual(note.where, '#/sub/9/m/12');
  assert.ok(Math.abs(Date.now() - note.at) < 5000);
});

test('with several chat pages open, the one in front is told', async () => {
  const w = worker([{ url: 'https://ncan.nz/chat/#/club', focused: false, visibilityState: 'hidden' },
    { url: 'https://ncan.nz/chat/#/team/4/chat', focused: true, visibilityState: 'visible' }]);
  await fire(w, 'notificationclick', { notification: { close() {}, data: { where: '#/sub/9/m/12' } } });
  assert.strictEqual(w.posted.length, 1);
  assert.strictEqual(w.posted[0].to, 'https://ncan.nz/chat/#/team/4/chat');
  assert.strictEqual(w.opened.length, 0);
});
