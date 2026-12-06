// Tests for assets/js/account-link.js: the banner an admin sees while acting as
// another role. Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../assets/js/account-link.js');

test('the end time is shown in New Zealand time, whatever the computer’s zone', () => {
  assert.equal(A.untilText('2026-11-22T00:24:00Z').replace(/\s/g, ' '), '1:24 pm');
  assert.equal(A.untilText(''), '');
  assert.equal(A.untilText('not a time'), '');
});

test('the banner says who they act as, and that changes are still theirs', () => {
  const coach = A.bannerText({ role: 'coach', email: null, until: '2026-11-22T00:24:00Z' }, 'admin@club.example');
  assert.match(coach, /^You’re acting as a coach: /);
  assert.match(coach, /recorded as you \(admin@club\.example\)\./);
  assert.match(coach, /Ends at 1:24\spm\.$/);
  assert.match(A.bannerText({ role: 'committee' }, ''), /^You’re acting as the committee: .*recorded as you\.$/);
  assert.match(A.bannerText({ role: 'family', email: 'parent@home.example' }, 'a@b.nz'),
    /^You’re acting as the family of parent@home\.example: /);
});

test('no banner for anything else', () => {
  assert.equal(A.bannerText(null, 'a@b.nz'), '');
  assert.equal(A.bannerText({ role: 'admin' }, 'a@b.nz'), '');
});

test('a name is asked for only from someone signed in without one', () => {
  const now = Date.parse('2026-12-05T00:00:00Z');
  assert.equal(A.askName({ name: null }, '/chat/', 0, now), true);
  assert.equal(A.askName({ name: 'Dale Wilhelm' }, '/chat/', 0, now), false);
  assert.equal(A.askName(null, '/chat/', 0, now), false);
  // not while acting, and not on the pages that ask themselves
  assert.equal(A.askName({ name: null, acting: { role: 'coach' } }, '/chat/', 0, now), false);
  assert.equal(A.askName({ name: null }, '/my/profile/', 0, now), false);
  assert.equal(A.askName({ name: null }, '/sign-in/', 0, now), false);
  // "Not now" waits a week
  assert.equal(A.askName({ name: null }, '/me/', now - 2 * 864e5, now), false);
  assert.equal(A.askName({ name: null }, '/me/', now - 8 * 864e5, now), true);
});

test('a suggested name is offered as a question, warning about a child’s name', () => {
  assert.match(A.suggestText('Alex Jones'), /have “Alex Jones” for this email/);
  assert.match(A.suggestText('Alex Jones'), /your child’s name, type your own/);
});

test('the name dialog welcomes on the first ask only', () => {
  assert.equal(A.nameWords(true).title, 'Welcome to NCAN!');
  assert.match(A.nameWords(true).text, /What’s your name\?/);
  assert.equal(A.nameWords(false).title, 'What’s your name?');
  assert.doesNotMatch(A.nameWords(false).text, /Welcome/);
});
