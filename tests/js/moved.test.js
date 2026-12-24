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
