// Tests for the wording helpers of /me/ (assets/js/me.js), My NCAN.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../../assets/js/me.js');

test('initials: first and second name, upper case', () => {
  assert.equal(M.initials('Sam Brown'), 'SB');
  assert.equal(M.initials('aroha te whare-smith'), 'AT');
  assert.equal(M.initials('Sam'), 'S');
  assert.equal(M.initials('  '), '?');
  assert.equal(M.initials(null), '?');
});

test('the signed-in person: the first letter of their email address', () => {
  assert.equal(M.emailInitial('paul@example.nz'), 'P');
  assert.equal(M.emailInitial(''), '?');
  assert.equal(M.emailInitial('_x@example.nz'), '?');
});

test('shared cards are counted per athlete, removed ones left out', () => {
  const counts = M.shareCounts([
    { address: 'sam-brown' }, { address: 'sam-brown' }, { address: 'sam-brown', removed: { at: '2026-11-20' } },
    { athlete: 'Kim Lee' }, null,
  ]);
  assert.deepEqual(counts, { 'sam-brown': 2, 'Kim Lee': 1 });
});

test('a card per athlete, linked to their page, with their share count', () => {
  const own = [{ id: 1, name: 'Sam Brown', slug: 'sam-brown' }, { id: 2, name: 'Kim Lee', slug: null }, { id: 3 }];
  const cards = M.cards(own, [{ address: 'sam-brown' }, { athlete: 'Kim Lee' }]);
  assert.deepEqual(cards, [
    { name: 'Sam Brown', slug: 'sam-brown', href: '/athlete/#/sam-brown', initials: 'SB', shares: 1 },
    { name: 'Kim Lee', slug: null, href: null, initials: 'KL', shares: 1 },
  ]);
  assert.deepEqual(M.cards(null, null), []);
});

test('share counts read naturally', () => {
  assert.equal(M.sharesText(1), '1 card or chart shared publicly');
  assert.equal(M.sharesText(3), '3 cards and charts shared publicly');
});

test('the staff tools reach a role at or above their lowest', () => {
  assert.ok(M.reaches('coach', 'coach'));
  assert.ok(M.reaches('admin', 'committee'));
  assert.ok(!M.reaches('coach', 'admin'));
  assert.ok(!M.reaches('committee', 'admin'));
  assert.ok(!M.reaches('family', 'coach'));
  assert.ok(!M.reaches(undefined, 'coach'));
  assert.deepEqual(['coach', 'committee', 'admin', 'family'].map(M.roleName), ['Coach', 'Committee', 'Administrator', '']);
});

// Club tools on the real /me/ page: every element marked data-lowest, with the
// title of the box (or group) it starts, so each role's view can be read off
function toolsPage() {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'me', 'index.html'), 'utf8');
  const block = html.split('<!-- @tools:me -->')[1].split('<!-- /@tools:me -->')[0];
  const marked = [];
  const re = /<(details|article) class="(admin-tools__group|card)[^"]*" data-lowest="([a-z]+)"[^>]*>\s*<(?:summary|div)[^>]*>\s*<h[34][^>]*>(?:<a[^>]*>)?([^<]+)/g;
  let m;
  while ((m = re.exec(block))) {
    const lowest = m[3];
    marked.push({ kind: m[2], title: m[4].trim(), hidden: true, getAttribute: () => lowest });
  }
  const els = {
    'me-tools': { hidden: true, querySelectorAll: (sel) => (sel === '[data-lowest]' ? marked : []), scrollIntoView() {} },
    'me-tools-role': { textContent: '' },
    'me-staff': { hidden: true, addEventListener() {} },
  };
  return { marked, els, doc: { getElementById: (id) => els[id] || null } };
}

test('Club tools: each role sees its own groups and boxes, families none', () => {
  const seen = (role) => {
    const p = toolsPage();
    const shown = M.showTools(p.doc, { role });
    return { shown, chip: p.els['me-tools-role'].textContent, link: !p.els['me-staff'].hidden,
      groups: p.marked.filter((e) => e.kind === 'admin-tools__group' && !e.hidden).map((e) => e.title),
      admin: p.marked.filter((e) => e.kind === 'card' && !e.hidden).map((e) => e.title) };
  };
  const fam = seen('family');
  assert.deepEqual([fam.shown, fam.link], [false, false]);
  const coach = seen('coach');
  assert.deepEqual([coach.shown, coach.chip, coach.link], [true, 'Coach', true]);
  assert.deepEqual(coach.groups, ['Athletes', 'Results and meetings', 'Coaching', 'Events']);
  assert.deepEqual(coach.admin, []);
  assert.deepEqual(seen('committee').groups, ['Athletes', 'Results and meetings', 'Coaching', 'Events', 'Committee']);
  const admin = seen('admin');
  assert.equal(admin.groups.length, 8);
  assert.ok(admin.admin.includes('Needs a look'));
});

test('groups start as each person left them, else open below admin', () => {
  assert.equal(M.startsOpen({}, 'members', 'coach'), true);
  assert.equal(M.startsOpen({}, 'members', 'admin'), false);
  assert.equal(M.startsOpen({ members: true }, 'members', 'admin'), true);
  assert.equal(M.startsOpen({ members: false }, 'members', 'coach'), false);
  assert.equal(M.startsOpen(null, 'members', 'committee'), true);
});

test('Find a tool: every word typed, in any order or case', () => {
  assert.ok(M.matches('Merges Join athletic.net numbers that are one athlete', 'merge'));
  assert.ok(M.matches('Meeting recaps Every meeting recap', 'RECAP meeting'));
  assert.ok(!M.matches('Members list', 'merges'));
  assert.ok(!M.matches('Club champs review Check and confirm', 'view'));
  assert.ok(M.matches('View as See and use the site', 'view'));
  assert.ok(M.matches('Athlete addresses Each athlete page’s addresses', 'athlete add'));
  assert.ok(M.matches('Anything', '   '));
});
