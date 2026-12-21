'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../../assets/js/app-nav.js');

const family = { role: 'family', own: [{ name: 'Sam Brown', slug: 'sam-brown' }, { name: 'Ella Brown', slug: 'ella-brown' }] };
const coach = { role: 'coach', own: [] };
const coachParent = { role: 'coach', own: [{ name: 'Tama Rua', slug: 'tama-rua' }] };

test('My NCAN header only on My NCAN pages', () => {
  ['/me/', '/athlete/', '/athlete/settings/', '/my/profile/', '/my/membership/', '/my/shares/', '/chat/', '/calendar/', '/athletes/', '/me']
    .forEach((p) => assert.equal(N.isAppPage(p), true, p));
  ['/', '/athletesx/', '/calendars/', '/records/', '/merch/', '/mentors/', '/sign-in/', '']
    .forEach((p) => assert.equal(N.isAppPage(p), false, p));
});

test('the current place', () => {
  assert.equal(N.current('/me/'), 'home');
  assert.equal(N.current('/athlete/'), 'results');
  assert.equal(N.current('/athlete/settings/'), 'me');
  assert.equal(N.current('/my/'), 'me');
  assert.equal(N.current('/chat/'), 'chat');
  assert.equal(N.current('/my/membership/'), 'me');
  assert.equal(N.current('/gallery/'), '');
});

test('Results goes to the family athlete last looked at, else the first', () => {
  assert.equal(N.resultsHref(family, ''), '/athlete/#/sam-brown');
  assert.equal(N.resultsHref(family, 'ella-brown'), '/athlete/#/ella-brown');
  assert.equal(N.resultsHref(family, 'someone-else'), '/athlete/#/sam-brown');
});

test('Results: a family with no athlete linked yet stays on My NCAN', () => {
  assert.equal(N.resultsHref({ role: 'family', own: [] }, ''), '/me/');
  assert.equal(N.resultsHref({ role: 'family' }, ''), '/me/');
  assert.equal(N.resultsHref({ role: 'family', own: [{ name: 'No Page' }] }, ''), '/me/');
});

test('Results: staff get the Athletes list, their own children too', () => {
  assert.equal(N.resultsHref(coach, ''), '/athletes/#athletes');
  assert.equal(N.resultsHref(coachParent, 'tama-rua'), '/athletes/#athletes');
});

test('the athletes a family switches between', () => {
  const s = N.siblings(family, 'ella-brown');
  assert.deepEqual(s.map((a) => [a.first, a.current]), [['Sam', false], ['Ella', true]]);
  assert.deepEqual(N.siblings(family, 'someone-else'), []);
  assert.deepEqual(N.siblings({ role: 'family', own: [{ name: 'Sam Brown', slug: 'sam-brown' }] }, 'sam-brown'), []);
  assert.deepEqual(N.siblings(coach, 'sam-brown'), []);
});

test('the breadcrumb: My NCAN for the family, Athletes for staff', () => {
  assert.deepEqual(N.crumbParent(family, 'sam-brown'), { text: 'My NCAN', href: '/me/' });
  assert.deepEqual(N.crumbParent(coach, 'sam-brown'), { text: 'Athletes', href: '/athletes/' });
  assert.deepEqual(N.crumbParent(coachParent, 'tama-rua'), { text: 'My NCAN', href: '/me/' });
});

test('page settings sit under Me for the family, Athletes for staff', () => {
  assert.deepEqual(N.settingsParent(family, 'sam-brown'), { text: 'Me', href: '/my/' });
  assert.deepEqual(N.settingsParent(coach, 'sam-brown'), { text: 'Athletes', href: '/athletes/' });
  assert.deepEqual(N.settingsParent(coachParent, 'tama-rua'), { text: 'Me', href: '/my/' });
});

test('the bar steps aside only for boxes that bring up a keyboard', () => {
  const el = (tagName, type) => ({ tagName, type });
  [el('INPUT', 'text'), el('INPUT', 'search'), el('INPUT', ''), el('TEXTAREA'), el('SELECT'), { tagName: 'DIV', isContentEditable: true }]
    .forEach((e) => assert.equal(N.typing(e), true, e.tagName + ' ' + e.type));
  [el('INPUT', 'checkbox'), el('INPUT', 'radio'), el('INPUT', 'button'), el('BUTTON'), el('A'), null]
    .forEach((e) => assert.equal(N.typing(e), false, e && (e.tagName + ' ' + e.type)));
});
