// Tests for what's waiting on the staff tools (assets/js/staff-counts.js).
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../assets/js/staff-counts.js');

function storage(value) {
  return { getItem: () => (value === undefined ? null : JSON.stringify(value)) };
}

test('entries acted on on this device are left out until a collect has finished since', () => {
  const kept = { since: '2026-11-30 10:00:00', keys: ['a', 'b'] };
  assert.deepEqual(C.appliedKeys(storage(kept), { state: 'running' }), ['a', 'b']);
  assert.deepEqual(C.appliedKeys(storage(kept), { state: 'done', finished: '2026-11-30 09:00:00' }), ['a', 'b']);
  assert.deepEqual(C.appliedKeys(storage(kept), { state: 'done', finished: '2026-11-30 10:05:00' }), []);
  assert.deepEqual(C.appliedKeys(storage(undefined), null), []);
  assert.deepEqual(C.appliedKeys({ getItem: () => 'not json' }, null), []);
  assert.deepEqual(C.appliedKeys(null, null), []);
});

test('the strip lists only what needs doing, in order', () => {
  assert.deepEqual(C.waiting({}), []);
  assert.deepEqual(C.waiting({ review: 0, recaps: 0, shares: 12, clips: 0 }), []);   // live shares aren't waiting
  const items = C.waiting({ review: 4, recaps: 1, shares: 12, clips: 1 });
  assert.deepEqual(items.map((i) => [i.words, i.count, i.href]), [
    ['Needs a look', 4, '/admin/review/'],
    ['Recaps to review', 1, '/admin/recaps/'],
    ['Clip space over', '80%', '/admin/shared/'],
  ]);
  assert.equal(items[0].said, '4 things to look at');
  assert.equal(items[1].said, '1 meeting recap needs a look: published three seasons ago');
  assert.equal(C.waiting({ recaps: 2 })[0].said, '2 meeting recaps need a look: published three seasons ago');
});

test('the boxes get a badge for each count above nought', () => {
  assert.deepEqual(C.badges({ review: 1, recaps: 0, shares: 3, clips: 1 }), {
    'admin-count-review': ['1', '1 thing to look at'],
    'admin-count-shares': ['3', '3 live shares'],
  });
  assert.deepEqual(C.badges({ shares: 1 }), { 'admin-count-shares': ['1', '1 live share'] });
  assert.deepEqual(C.badges(null), {});
});

// a small stand-in for the page: the badges, and a section with one group of boxes
function page() {
  const made = [];
  const make = (tag) => {
    const e = { tag, children: [], attrs: {}, hidden: false, textContent: '', parentNode: null,
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      insertBefore(c, ref) { c.parentNode = this; this.children.splice(this.children.indexOf(ref), 0, c); return c; },
      removeChild(c) { this.children.splice(this.children.indexOf(c), 1); c.parentNode = null; return c; } };
    made.push(e);
    return e;
  };
  const badgeEls = { 'admin-count-review': make('span'), 'admin-count-recaps': make('span'), 'admin-count-shares': make('span') };
  Object.values(badgeEls).forEach((b) => { b.hidden = true; });
  const section = make('section');
  const group = section.appendChild(make('div'));
  section.querySelector = () => group;
  const doc = {
    createElement: make,
    createTextNode: (t) => ({ tag: '#text', textContent: t }),
    getElementById: (id) => badgeEls[id] || made.find((e) => e.id === id && e.parentNode) || null,
  };
  return { doc, section, group, badgeEls };
}

test('the strip goes above the boxes, and is replaced, not added again', () => {
  const p = page();
  const strip = C.show(p.doc, p.section, { review: 2, recaps: 0, shares: 5, clips: 1 });
  assert.equal(p.section.children[0], strip);
  assert.equal(p.section.children[1], p.group);
  assert.equal(strip.attrs.role, 'status');
  assert.deepEqual(strip.children.filter((c) => c.tag === 'a').map((a) => a.href), ['/admin/review/', '/admin/shared/']);
  assert.deepEqual([p.badgeEls['admin-count-review'].hidden, p.badgeEls['admin-count-review'].textContent], [false, '2']);
  assert.equal(p.badgeEls['admin-count-recaps'].hidden, true);
  assert.equal(p.badgeEls['admin-count-shares'].attrs['aria-label'], '5 live shares');
  C.show(p.doc, p.section, { review: 1 });
  assert.equal(p.section.children.filter((c) => c.className === 'tools-waiting').length, 1);
  // nothing waiting: no strip at all
  C.show(p.doc, p.section, {});
  assert.equal(p.section.children.filter((c) => c.className === 'tools-waiting').length, 0);
});

test('families are asked nothing; coaches only about club champs', async () => {
  const asked = [];
  const win = { NCAN: { get: (p) => { asked.push(p); return Promise.resolve({}); } }, document: page().doc };
  assert.equal(await C.start(win, { role: 'family' }, null), null);
  assert.equal(await C.start(win, null, null), null);
  assert.deepEqual(asked, []);
  await C.start(win, { role: 'coach' }, null);
  assert.deepEqual(asked, ['/club-champs/waiting']);
  // the committee: club records to ratify too
  asked.length = 0;
  win.NCAN.get = (p) => { asked.push(p); return Promise.resolve(p === '/records/waiting' ? { waiting: 3 } : {}); };
  assert.deepEqual(await C.load(win, { role: 'committee' }), { records: 3 });
  assert.deepEqual(asked, ['/club-champs/waiting', '/records/waiting']);
  const [item] = C.waiting({ records: 3 });
  assert.deepEqual([item.words, item.count, item.href, item.said],
    ['Records to ratify', 3, '/admin/records/', '3 club records wait for you to ratify']);
  assert.deepEqual(C.badges({ records: 1 }), { 'admin-count-records': ['1', '1 club record waits for you to ratify'] });
});

test('parkrun: problems on the club’s side, for admins', async () => {
  const win = { NCAN: { get: (p) => Promise.resolve(p === '/admin/parkrun' ? { waiting: 2 } : {}) } };
  assert.equal((await C.load(win, { role: 'admin' })).parkrun, 2);
  const [item] = C.waiting({ parkrun: 1 });
  assert.deepEqual([item.words, item.count, item.href, item.said],
    ['parkrun problems', 1, '/admin/parkrun/', '1 parkrun problem to look at']);
  assert.deepEqual(C.badges({ parkrun: 2 }), { 'admin-count-parkrun': ['2', '2 parkrun problems to look at'] });
});

test('club champs: the Saturdays to confirm, linked to that season’s review', () => {
  const [item] = C.waiting({ champs: 1, champsSeason: '2026-27' });
  assert.deepEqual([item.words, item.count, item.href, item.said],
    ['Club champs to confirm', 1, '/club-champs/#/season/2026-27/champs-review', '1 club champs Saturday to confirm']);
  assert.equal(C.waiting({ champs: 2 })[0].href, '/club-champs/#champs-review');
  assert.deepEqual(C.badges({ champs: 2 }), { 'admin-count-champs': ['2', '2 club champs Saturdays to confirm'] });
});

test('the counts come from the three admin lists, leaving out what failed', async () => {
  const answers = {
    '/admin/review': { items: [{ key: 'a' }, { key: 'b' }, { key: 'c' }], collect: { state: 'running' } },
    '/admin/recaps': { review: 1 },
  };
  const win = {
    sessionStorage: storage({ since: '2026-11-30 10:00:00', keys: ['b'] }),
    NCAN: { get: (path) => (answers[path] ? Promise.resolve(answers[path]) : Promise.reject(new Error('offline'))) },
  };
  assert.deepEqual(await C.load(win, { role: 'admin' }), { review: 2, recaps: 1 });
  // the API's own count, in one small request
  const asked = [];
  answers['/club-champs/waiting'] = { season: '2026-27', waiting: 2 };
  const get = win.NCAN.get;
  win.NCAN.get = (path) => { asked.push(path); return get(path); };
  assert.deepEqual(await C.load(win, { role: 'coach' }), { champs: 2, champsSeason: '2026-27' });
  assert.deepEqual(asked, ['/club-champs/waiting']);
  // no season with a programme: nothing to count
  answers['/club-champs/waiting'] = { season: null, waiting: 0 };
  assert.deepEqual(await C.load(win, { role: 'coach' }), {});
  // signed out, refused or not found: no count, and no long way round
  for (const status of [403, 404]) {
    asked.length = 0;
    win.NCAN.get = (path) => { asked.push(path); return Promise.reject(Object.assign(new Error('no'), { status })); };
    assert.deepEqual(await C.load(win, { role: 'coach' }), {});
    assert.deepEqual(asked, ['/club-champs/waiting']);
  }
});

test('hand-entered results get a badge on their box but stay out of the strip', () => {
  assert.deepEqual(C.waiting({ hand: 2700 }), []);
  assert.deepEqual(C.badges({ hand: 3 })['admin-count-hand'], ['3', '3 hand-entered results have an open problem']);
  assert.deepEqual(C.badges({ hand: 1 })['admin-count-hand'], ['1', '1 hand-entered result has an open problem']);
});
