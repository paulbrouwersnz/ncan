// Tests for assets/js/moved.js: old addresses sent on to the new ones.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// moved.js runs in a page: give it a location at a new address, so it sends nowhere
const code = fs.readFileSync(path.join(__dirname, '../../assets/js/moved.js'), 'utf8');
const box = { location: { pathname: '/', search: '', hash: '', replace() { throw new Error('sent on'); } },
              URLSearchParams };
box.window = box;
box.document = { documentElement: { hasAttribute: () => false } };   // not 404.html
vm.runInNewContext(code, box);
const to = box.NCANMoved.newAddress;

test('the shared cards and charts page moved to /admin/shared/', () => {
  assert.equal(to('/admin/shared-charts/', '', ''), '/admin/shared/');
  assert.equal(to('/admin/shared-charts', '', ''), '/admin/shared/');
  assert.equal(to('/admin/shared-charts/index.html', '', ''), '/admin/shared/');
  assert.equal(to('/admin/shared-charts/', '?x=1', '#shares-admin'), '/admin/shared/?x=1#shares-admin');
});

test('renamed folders and old pages still go where they did', () => {
  assert.equal(to('/tuesday-training/', '', '#/plan/2026-12-01'), '/junior-athletics/#/plan/2026-12-01');
  assert.equal(to('/calendar.html', '', '#june'), '/calendar/#june');
  assert.equal(to('/athlete.html', '?a=sam-brown', '#out-of-stadia'), '/athlete/#/sam-brown/out-of-stadia');
});

test('/admin/ goes to My NCAN, and its old sections to their own pages', () => {
  assert.equal(to('/admin/', '', ''), '/me/');
  assert.equal(to('/admin', '', ''), '/me/');
  assert.equal(to('/admin/index.html', '?x=1', '#anything'), '/me/');
  assert.equal(to('/admin.html', '', ''), '/me/');
  assert.equal(to('/admin/', '', '#corrections'), '/admin/corrections/');
  assert.equal(to('/admin.html', '', '#blocks'), '/admin/blocked/');
  assert.equal(to('/admin/review/', '', ''), null);
});

test('pages at their own address are left alone', () => {
  assert.equal(to('/admin/shared/', '', ''), null);
  assert.equal(to('/gallery/2024-colgate-games/', '', ''), null);
  assert.equal(to('/', '', ''), null);
});

test('an address without its # goes to the page that reads it', () => {
  const w = box.NCANMoved.withoutHash;
  assert.equal(w('/athlete/sam-brown/track/pbs', '', ''), '/athlete/#/sam-brown/track/pbs');
  assert.equal(w('/athlete/sam-brown/', '', ''), '/athlete/#/sam-brown');
  assert.equal(w('/records/grade-12/girls', '', ''), '/records/#/grade-12/girls');
  assert.equal(w('/calendar/2026-12-13/colgate-games', '', ''), '/calendar/#/2026-12-13/colgate-games');
  assert.equal(w('/admin/hand-results/2025-26/girls', '', ''), '/admin/hand-results/#/2025-26/girls');
  assert.equal(w('/gallery/2019-canterbury-champs/photo/dsc-0080', '', ''), '/gallery/2019-canterbury-champs/#/photo/dsc-0080');
  assert.equal(w('/safeguarding/raising-a-concern', '', ''), '/safeguarding/#raising-a-concern');
  assert.equal(w('/Athlete/Sam-Brown', '', ''), null);            // pages are lowercase
  assert.equal(w('/athlete/', '', ''), null);
  assert.equal(w('/nowhere/at-all', '', ''), null);
  assert.equal(w('/athlete/sam-brown', '', '#/sam-brown'), null);  // a # already
  assert.equal(w('/safeguarding/a/b', '', ''), null);
});

test('a short athlete address needs a name of two words or more', () => {
  const s = (p) => JSON.parse(JSON.stringify(box.NCANMoved.shortAthlete(p)));   // made in the page's own realm
  assert.deepEqual(s('/sam-brown'), { who: 'sam-brown', rest: '' });
  assert.deepEqual(s('/sam-brown/track/pbs'), { who: 'sam-brown', rest: '/track/pbs' });
  assert.deepEqual(s('/mary-jane-smith-2/'), { who: 'mary-jane-smith-2', rest: '' });
  assert.equal(s('/calender'), null);
  assert.equal(s('/open-day'), null);
  assert.equal(s('/junior-athletics'), null);
  assert.equal(s('/'), null);
});

// 404.html at an address, with the API giving this answer (a status, or null for no
// answer): where it sends the visitor, and where its sign-in line links (null: hidden)
async function notFound(pathname, status, readyState = 'complete') {
  const link = { href: '/athlete/' };
  const line = { hidden: true, querySelector: () => link };
  const seen = { sentTo: null, asked: [] };
  let ready = null;
  const page = {
    location: { pathname, search: '', hash: '', replace(address) { seen.sentTo = address; } },
    URLSearchParams,
    NCANApiBase: { API: 'https://api.example/v1' },
    fetch(address) {
      seen.asked.push(address);
      return status === null ? Promise.reject(new Error('offline')) : Promise.resolve({ status });
    },
    document: {
      documentElement: { hasAttribute: (name) => name === 'data-not-found' },
      readyState,
      addEventListener(name, fn) { if (name === 'DOMContentLoaded') { ready = fn; } },
      getElementById: (id) => (id === 'athlete-sign-in' && page.document.readyState !== 'loading' ? line : null),
    },
  };
  page.window = page;
  vm.runInNewContext(code, page);
  await new Promise(setImmediate);
  if (ready) { page.document.readyState = 'interactive'; ready(); }
  return { ...seen, signIn: line.hidden ? null : link.href };
}

test('a short athlete address goes straight there when the API gives the page', async () => {
  const r = await notFound('/sam-brown/pbs', 200);
  assert.deepEqual(r.asked, ['https://api.example/v1/athletes/sam-brown']);
  assert.equal(r.sentTo, '/athlete/#/sam-brown/pbs');
  assert.equal(r.signIn, null);
});

test('signed out, it stays Page not found with a way to sign in', async () => {
  for (const address of ['/sam-brown', '/training-times', '/open-days', '/club-records']) {
    const r = await notFound(address, 401);
    assert.equal(r.sentTo, null, address);
    assert.equal(r.signIn, '/athlete/#' + address);
  }
  const early = await notFound('/sam-brown/pbs', 401, 'loading');   // answered before the page is read
  assert.equal(early.sentTo, null);
  assert.equal(early.signIn, '/athlete/#/sam-brown/pbs');
});

test('any other answer, or none, leaves the plain Page not found', async () => {
  for (const status of [403, 404, 500, null]) {
    const r = await notFound('/sam-brown', status);
    assert.equal(r.sentTo, null, String(status));
    assert.equal(r.signIn, null, String(status));
  }
});

test('an address that could not be an athlete is never asked about', async () => {
  const r = await notFound('/calender', 401);
  assert.deepEqual(r.asked, []);
  assert.equal(r.signIn, null);
});
