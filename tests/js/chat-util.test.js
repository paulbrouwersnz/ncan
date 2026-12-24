// Tests for the team chat page's helpers (assets/js/chat-util.js).
const test = require('node:test');
const assert = require('node:assert');
const U = require('../../assets/js/chat-util.js');

test('every address reads back as itself', () => {
  for (const a of ['#/club', '#/club/comments/345', '#/team/12', '#/team/12/chat', '#/team/12/announcements',
    '#/team/12/comments/345', '#/team/12/family/3', '#/team/12/new-sub', '#/sub/7', '#/sub/7/people',
    '#/concern/3', '#/safeguarding', '#/issue', '#/settings', '#/']) {
    assert.strictEqual(U.address(U.parse(a)), a, a);
  }
});

test('anything else is the list of chats', () => {
  for (const a of ['', '#', '#/nope', '#/team/x/chat', '#/sub/', '#/concern/abc']) {
    assert.deepStrictEqual(U.parse(a), { kind: 'home' }, a);
  }
  assert.deepStrictEqual(U.parse('#/team/12/whatever'), { kind: 'team', team: 12 });
});

test('each conversation is where the app finds it in the API', () => {
  const c = (a) => U.conversation(U.parse(a));
  assert.deepStrictEqual(c('#/team/12/chat'), {
    messages: '/teams/12/chat/messages', read: '/teams/12/chat/read', mention: 'chat',
    upload: { team: 12, channel: 'chat' }, place: 'team:12:chat', title: 'Team chat', announcements: false });
  assert.strictEqual(c('#/team/12/announcements').announcements, true);
  assert.strictEqual(c('#/team/12/family/3').messages, '/teams/12/family/3/messages');
  assert.strictEqual(c('#/team/12/family/3').mention, 'family:3');
  assert.strictEqual(c('#/sub/7').messages, '/subchats/7/messages');
  assert.deepStrictEqual(c('#/sub/7').upload, { channel: 'sub:7' });
  assert.strictEqual(c('#/sub/7/people'), null);
  assert.strictEqual(c('#/club').messages, '/club/announcements');
  assert.strictEqual(c('#/club').mention, null);              // the club's announcements have no mentions
  assert.strictEqual(c('#/club/comments/9').mention, null);
  assert.strictEqual(c('#/team/12/comments/9').mention, 'comment:9');
  assert.strictEqual(c('#/team/12/comments/9').read, null);
  assert.strictEqual(c('#/concern/3').place, null);           // a concern is never muted
  assert.strictEqual(c('#/team/12'), null);
});

test('a notification opens its chat', () => {
  const r = (d) => U.address(U.routeOf(d));
  assert.strictEqual(r({ team: 4, channel: 'chat', message: 1 }), '#/team/4/chat');
  assert.strictEqual(r({ team: 4, channel: 'announcements' }), '#/team/4/announcements');
  assert.strictEqual(r({ team: 4, family: 2, message: 1 }), '#/team/4/family/2');
  assert.strictEqual(r({ team: 4, subchat: 9 }), '#/sub/9');
  assert.strictEqual(r({ club: true, message: 3 }), '#/club');
  assert.strictEqual(r({ team: null, club: true, announcement: 3, message: 5 }), '#/club/comments/3');
  assert.strictEqual(r({ team: 4, club: false, announcement: 3 }), '#/team/4/comments/3');
  assert.strictEqual(r({ concern: 6, message: 2 }), '#/concern/6');
  assert.strictEqual(r({ team: 4, channel: 'sub:9', loud: true }), '#/sub/9');
  assert.strictEqual(r({ team: 4, channel: 'family:2' }), '#/team/4/family/2');
  assert.strictEqual(r({ team: 4, channel: 'comment:8' }), '#/team/4/comments/8');
  assert.strictEqual(r({ team: 4, extend: true }), '#/team/4');
  assert.strictEqual(r({}), '#/');
});

test('times: today as a clock, other days with the date', () => {
  assert.strictEqual(U.sentLabel('2026-12-04 16:05', '2026-12-04'), '4:05 pm');
  assert.strictEqual(U.sentLabel('2026-12-04 00:30', '2026-12-04'), '12:30 am');
  assert.strictEqual(U.sentLabel('2026-12-04 12:00', '2026-12-04'), '12:00 pm');
  assert.match(U.sentLabel('2026-11-30 09:07', '2026-12-04'), /^30 Nov, 9:07 am$/);
});

test('sizes, days and a team’s new end date', () => {
  assert.strictEqual(U.sizeLabel(500), '1 KB');
  assert.strictEqual(U.sizeLabel(3 * 1048576), '3.0 MB');
  assert.strictEqual(U.daysUntil('2026-12-11', '2026-12-04'), 7);
  assert.strictEqual(U.addYears('2027-03-31', 1), '2028-03-31');
  assert.strictEqual(U.addYears('2028-02-29', 1), '2029-02-28');
  assert.match(U.longDate('2027-03-31'), /31 March 2027/);
  assert.strictEqual(U.FILE_MAX, 20 * 1024 * 1024);
});

test('a message’s links and mentions are marked, the rest is text', () => {
  const p = U.parts({ text: 'Hi @Amy Able and @everyone, see https://ncan.nz/calendar/ ok',
    links: ['https://ncan.nz/calendar/'], mentions: ['Amy Able'], everyone: true });
  assert.deepStrictEqual(p, [{ text: 'Hi ' }, { mention: '@Amy Able' }, { text: ' and ' }, { mention: '@everyone' },
    { text: ', see ' }, { link: 'https://ncan.nz/calendar/' }, { text: ' ok' }]);
  assert.deepStrictEqual(U.parts({ text: 'plain' }), [{ text: 'plain' }]);
  assert.deepStrictEqual(U.parts({ text: null }), []);
  // a name with regex characters is matched as it is
  assert.deepStrictEqual(U.parts({ text: 'to @A.B (C)', mentions: ['A.B (C)'] }), [{ text: 'to ' }, { mention: '@A.B (C)' }]);
});

test('@ being typed offers the people here, and @everyone for managers', () => {
  assert.deepStrictEqual(U.typingMention('Hi @am', 6), { start: 3, query: 'am' });
  assert.deepStrictEqual(U.typingMention('@', 1), { start: 0, query: '' });
  assert.strictEqual(U.typingMention('email me@home', 13), null);
  assert.strictEqual(U.typingMention('Hi @amy able', 12), null);
  const people = [{ id: 1, name: 'Amy Able', role: 'guardian' }, { id: 2, name: 'Ben Baker', role: 'manager' }];
  assert.deepStrictEqual(U.offers(people, false, 'a').map((x) => x.id), [1]);
  assert.deepStrictEqual(U.offers(people, false, 'bak').map((x) => x.id), [2]);
  assert.deepStrictEqual(U.offers(people, true, 'e').map((x) => x.id), [-1]);
  assert.deepStrictEqual(U.offers(people, false, '').map((x) => x.id), [1, 2]);
  assert.deepStrictEqual(U.mentionIds('Hi @Amy Able', [{ id: 1, name: 'Amy Able' }, { id: 2, name: 'Ben Baker' },
    { id: 1, name: 'Amy Able' }, { id: -1, name: 'everyone' }]), [1]);
});

test('unread counts leave out muted chats', () => {
  const list = [{ unread: 2, place: 'club' }, { unread: 3, place: 'sub:7' }, { unread: 1, place: null }, { place: 'x' }];
  assert.strictEqual(U.unread(list), 6);
  assert.strictEqual(U.unread(list, ['sub:7']), 3);
});

test('an issue reported from a message says which message and where', () => {
  const m = { id: 41, author: 'Cory Coach', text: 'See   you\nat 8', files: [] };
  assert.strictEqual(U.issueAbout(' The time is wrong ', m, ["Children's Interclub", 'Team chat']),
    "The time is wrong\n\nAbout a message from Cory Coach in Children's Interclub · Team chat (message 41): “See you at 8”");
  assert.ok(U.issueAbout('', { id: 2, mine: true, files: [{}] }, ['Club announcements', null])
    .startsWith('Reported from a message on the website.\n\nAbout a message from me in Club announcements (message 2) (files only)'));
  const long = U.issueAbout('x', { id: 3, author: 'A', text: 'y'.repeat(400) }, []);
  assert.ok(long.includes('in a chat') && long.endsWith('…”') && long.length < 400);
});

test('a chat opened at one message: /m/41 on the end of its address', () => {
  assert.deepStrictEqual(U.parse('#/team/12/chat/m/41'), { kind: 'chat', team: 12, msg: 41 });
  assert.deepStrictEqual(U.parse('#/club/m/3'), { kind: 'club', msg: 3 });
  assert.deepStrictEqual(U.parse('#/team/12/comments/345/m/9'), { kind: 'comments', team: 12, id: 345, msg: 9 });
  assert.deepStrictEqual(U.parse('#/sub/7/m/2'), { kind: 'sub', id: 7, view: null, msg: 2 });
  assert.deepStrictEqual(U.parse('#/team/12/m/41'), { kind: 'team', team: 12 });   // not a chat: no message
  assert.deepStrictEqual(U.parse('#/reports'), { kind: 'reports' });
  for (const a of ['#/team/12/chat/m/41', '#/club/m/3', '#/team/12/family/3/m/5', '#/club/comments/8/m/9', '#/sub/7/m/2']) {
    assert.strictEqual(U.address(U.parse(a)), a);
  }
  assert.strictEqual(U.address({ kind: 'chat', team: 12 }), '#/team/12/chat');
  assert.strictEqual(U.link({ kind: 'chat', team: 12, msg: 41 }, 'http://localhost:8123/'),
    'http://localhost:8123/chat/#/team/12/chat/m/41');
});

test('a reported message opens in its own chat', () => {
  assert.deepStrictEqual(U.routeOfMessage({ id: 41, channel: 'chat', team_id: 12, club: false }), { kind: 'chat', team: 12, msg: 41 });
  assert.deepStrictEqual(U.routeOfMessage({ id: 5, channel: 'announcements', team_id: 1, club: true }), { kind: 'club', msg: 5 });
  assert.deepStrictEqual(U.routeOfMessage({ id: 6, channel: 'comment:5', team_id: 1, club: true }), { kind: 'comments', team: null, id: 5, msg: 6 });
  assert.deepStrictEqual(U.routeOfMessage({ id: 7, channel: 'family:3', team_id: 12 }), { kind: 'family', team: 12, id: 3, msg: 7 });
  assert.deepStrictEqual(U.routeOfMessage({ id: 8, channel: 'sub:9', team_id: 12 }), { kind: 'sub', id: 9, msg: 8 });
  assert.ok(U.issueAbout('x', { id: 41, author: 'A', text: 'hi' }, ['T', 'Team chat'], 'https://ncan.nz/chat/#/team/12/chat/m/41')
    .endsWith('“hi”\nOpen it: https://ncan.nz/chat/#/team/12/chat/m/41'));
});

test('a team\'s events, an event, its roster, my jobs and training blocks have addresses', () => {
  for (const a of ['#/team/12/events', '#/team/12/event/5', '#/team/12/event/5/roster', '#/jobs', '#/training']) {
    assert.strictEqual(U.address(U.parse(a)), a, a);
  }
  assert.deepStrictEqual(U.parse('#/team/12/event/5'), { kind: 'event', team: 12, id: 5 });
  assert.deepStrictEqual(U.parse('#/team/12/event/5/roster'), { kind: 'roster', team: 12, id: 5 });
  assert.deepStrictEqual(U.parse('#/team/12/event/x'), { kind: 'team', team: 12 });
  assert.strictEqual(U.parse('#/team/12/event/5/m/9').msg, undefined);   // not a chat
  assert.strictEqual(U.conversation(U.parse('#/team/12/event/5')), null);
});

test('a notification about an event, a roster or a training block opens it', () => {
  assert.deepStrictEqual(U.routeOf({ team: 3, event: 8 }), { kind: 'event', team: 3, id: 8 });
  assert.deepStrictEqual(U.routeOf({ team: '3', event: '8', roster: true }), { kind: 'roster', team: 3, id: 8 });
  assert.deepStrictEqual(U.routeOf({ block: 2 }), { kind: 'training' });
});

test('pinned messages are asked for with the chat\'s team and channel', () => {
  assert.strictEqual(U.pinnedPath(U.parse('#/team/12/chat')), '/messages/pinned?team=12&channel=chat');
  assert.strictEqual(U.pinnedPath(U.parse('#/team/12/announcements')), '/messages/pinned?team=12&channel=announcements');
  assert.strictEqual(U.pinnedPath(U.parse('#/team/12/family/3')), '/messages/pinned?team=12&channel=family%3A3');
  assert.strictEqual(U.pinnedPath(U.parse('#/sub/7')), '/messages/pinned?channel=sub%3A7');
  assert.strictEqual(U.pinnedPath(U.parse('#/club')), '/messages/pinned?channel=announcements');
  assert.strictEqual(U.pinnedPath(U.parse('#/team/12/comments/9')), null);
  assert.strictEqual(U.pinnedPath(U.parse('#/concern/3')), null);
  assert.strictEqual(U.pinnedPath(U.parse('#/team/12')), null);
});

test('/commands are offered while one is typed, and recognised when sent', () => {
  const cmds = [{ name: 'calendar', text: 'Add an event from the club calendar' }];
  assert.strictEqual(U.commandOffers('/', cmds).length, 1);
  assert.strictEqual(U.commandOffers('/?', cmds).length, 1);
  assert.strictEqual(U.commandOffers('/cal', cmds).length, 1);
  assert.strictEqual(U.commandOffers('/x', cmds).length, 0);
  assert.strictEqual(U.commandOffers('/calendar now', cmds).length, 0);
  assert.strictEqual(U.commandOffers('hi /cal', cmds).length, 0);
  assert.strictEqual(U.commandOffers('/cal', []).length, 0);
  assert.ok(U.isCommand('/calendar', 'calendar'));
  assert.ok(U.isCommand('  /Calendar ', 'calendar'));
  assert.ok(!U.isCommand('/calendar tomorrow', 'calendar'));
  assert.ok(!U.isCommand('see /calendar', 'calendar'));
});

test('answers, prices, polls, job lists and calendar days', () => {
  assert.strictEqual(U.answerLabel('yes'), 'Going');
  assert.strictEqual(U.answerLabel('no'), 'Can’t make it');
  assert.strictEqual(U.answerLabel(null), 'Not answered');
  const w = U.whoAnswered({ going: 9, not_going: 9,
    athletes: [{ name: 'Ana', answer: 'yes' }, { name: 'Ben', answer: null }],
    people: [{ name: 'Cat', role: 'manager', answer: 'no' }, { name: 'Dan', role: 'coach' }] });
  assert.deepStrictEqual(w.yes, [{ name: 'Ana', sub: 'Athlete' }]);
  assert.deepStrictEqual(w.no, [{ name: 'Cat', sub: 'Manager' }]);
  assert.deepStrictEqual(w.none, [{ name: 'Ben', sub: 'Athlete' }, { name: 'Dan', sub: 'Coach' }]);
  assert.strictEqual(w.heading, '1 going, 1 can’t make it, 2 haven’t answered');
  assert.strictEqual(U.whoAnswered({ people: [{ name: 'Eve', answer: null }] }).heading, '0 going, 1 hasn’t answered');
  assert.strictEqual(U.whoAnswered({ athletes: [{ name: 'Fi', answer: 'yes' }] }).yes[0].sub, '');
  assert.strictEqual(U.whoAnswered({ going: 2, not_going: 0 }).heading, '2 going');
  assert.strictEqual(U.dollars(4500), '$45');
  assert.strictEqual(U.dollars(4550), '$45.50');
  assert.strictEqual(U.dollars(0), '$0');
  assert.deepStrictEqual(U.pollVotes({ options: [{ votes: 1 }, { votes: 3 }] }), { total: 4, shares: [25, 75] });
  assert.deepStrictEqual(U.pollVotes({ options: [{ votes: 0 }, { votes: 0 }] }), { total: 0, shares: [0, 0] });
  assert.deepStrictEqual(U.tidyJobs([{ name: ' Timekeeper ', at: '09:00', places: '2' }, { name: '  ' },
    { id: 4, name: 'Rake', places: 99 }, { name: 'Starter', places: 0 }]),
  [{ name: 'Timekeeper', at: '09:00', places: 2 }, { id: 4, name: 'Rake', places: 20 }, { name: 'Starter', places: 1 }]);
  const days = U.calendarDays([{ id: 2, start: '2026-12-13T09:00' }, { id: 1, start: '2026-12-12' },
    { id: 3, start: '2026-12-13T08:00' }]);
  assert.deepStrictEqual(days.map((d) => [d.day, d.items.map((x) => x.id)]),
    [['2026-12-12', [1]], ['2026-12-13', [3, 2]]]);
});

test('a team\'s coming events, soonest first, and how many wait for my answer', () => {
  const ev = [
    { id: 1, starts: '2026-12-01', mine: [{ answer: null }] },                  // past
    { id: 2, starts: '2026-12-20T09:00', mine: [{ answer: 'yes' }] },
    { id: 3, starts: '2026-12-06', mine: [{ answer: 'yes' }, { answer: null }] },
    { id: 4, starts: '2026-12-07', cancelled: true, mine: [{ answer: null }] },
    { id: 5, starts: '2026-12-05T18:00', mine: [] }];
  assert.deepStrictEqual(U.upcoming(ev, '2026-12-05').map((e) => e.id), [5, 3, 2]);
  assert.strictEqual(U.toAnswer(ev, '2026-12-05'), 1);
  assert.deepStrictEqual(U.upcoming(null, '2026-12-05'), []);
});

test('any emoji is a reaction: the first in what was typed or pasted, words left out', () => {
  assert.strictEqual(U.firstEmoji('🦘'), '🦘');
  assert.strictEqual(U.firstEmoji('  great 👏🏽 thanks'), '👏🏽');
  assert.strictEqual(U.firstEmoji('👨‍👩‍👧👍'), '👨‍👩‍👧');
  assert.strictEqual(U.firstEmoji('🇳🇿🇦🇺'), '🇳🇿');
  assert.strictEqual(U.firstEmoji('1️⃣'), '1️⃣');
  for (const none of ['', '   ', 'thanks', '1', null]) { assert.strictEqual(U.firstEmoji(none), null, String(none)); }
  for (const g of U.EMOJI_GROUPS) {
    for (const e of g.emoji) { assert.strictEqual(U.firstEmoji(e), e, g.name + ' ' + e); }
  }
});

test('a notification opens at its message, where that chat can', () => {
  assert.strictEqual(U.address(U.routeOfNote({ team: 4, channel: 'chat', message: 41 })), '#/team/4/chat/m/41');
  assert.strictEqual(U.address(U.routeOfNote({ team: 4, family: 3, message: 7 })), '#/team/4/family/3/m/7');
  assert.strictEqual(U.address(U.routeOfNote({ club: true, announcement: 5, message: 6 })), '#/club/comments/5/m/6');
  assert.strictEqual(U.address(U.routeOfNote({ team: 4, event: 8, message: 9 })), '#/team/4/event/8');
  assert.strictEqual(U.address(U.routeOfNote({ team: 4, channel: 'chat' })), '#/team/4/chat');
});

test('the same chat, whichever message it is open at', () => {
  assert.strictEqual(U.samePlace('#/sub/9', '#/sub/9/m/12'), true);
  assert.strictEqual(U.samePlace('#/sub/9/m/3', '#/sub/9/m/12'), true);
  assert.strictEqual(U.samePlace('#/sub/19', '#/sub/9'), false);
});

test('/recap, /share, /training and /remind write a line with its link', () => {
  const o = 'https://www.ncan.nz';
  assert.strictEqual(U.commandText('recap', { title: 'Interclub 1', share_url: 'https://api.ncan.nz/r/7' }, o), 'https://api.ncan.nz/r/7');
  assert.strictEqual(U.commandText('share', { title: '100m, personal best', url: '/s/abc' }, o), 'https://www.ncan.nz/s/abc');
  assert.strictEqual(U.commandText('training', { date: '2026-12-08' }, o), 'Training plan for Tuesday, 8 December 2026: https://www.ncan.nz/junior-athletics/#/plan/2026-12-08');
  assert.strictEqual(U.commandText('training', { date: '2026-12-08', share_url: 'https://api.ncan.nz/junior-athletics/plan/2026-12-08' }, o), 'https://api.ncan.nz/junior-athletics/plan/2026-12-08');
  assert.strictEqual(U.commandText('remind', { title: 'Colgate Games', when: 'Sat 10 Jan', team: 4, id: 8 }, o),
    'Reminder: please say whether you’re going to Colgate Games (Sat 10 Jan). https://www.ncan.nz/chat/#/team/4/event/8');
});

test('a share link\'s caption names the site and the page', () => {
  assert.deepStrictEqual(U.cardLabel('https://api.ncan.nz/r/AbCdEfGhIjKlMnOp'), { site: 'ncan.nz', title: 'Meet recap' });
  assert.deepStrictEqual(U.cardLabel('https://www.ncan.nz/s/AbCdEfGhIjKlMnOp'), { site: 'ncan.nz', title: 'Shared result' });
  assert.deepStrictEqual(U.cardLabel('https://www.ncan.nz/junior-athletics/plan/2026-12-05'), { site: 'ncan.nz', title: 'Training plan, 5 Dec' });
  assert.deepStrictEqual(U.cardLabel('nonsense'), { site: '', title: 'Open link' });
});

test('only the club’s own share links show as pictures', () => {
  const api = 'https://api.ncan.nz/v1';
  const id = 'AbCdEfGhIjKlMnOp';
  ['https://api.ncan.nz/r/' + id, 'https://api.ncan.nz/s/' + id,
    'https://api.ncan.nz/junior-athletics/plan/2026-12-01'].forEach((u) => assert.equal(U.isCard(u, api), true, u));
  ['https://tracker.example/r/' + id, 'http://api.ncan.nz/r/' + id, 'https://api.ncan.nz.example.com/r/' + id,
    'https://api.ncan.nz@example.com/r/' + id, 'https://example.com/https://api.ncan.nz/r/' + id,
    'https://api.ncan.nz:8443/r/' + id, 'https://api.ncan.nz/r/' + id + '?x=1', 'https://api.ncan.nz/r/short',
    'https://api.ncan.nz/v1/auth/me', '//api.ncan.nz/r/' + id, '', null].forEach((u) => assert.equal(U.isCard(u, api), false, String(u)));
  assert.equal(U.isCard('http://localhost:8765/r/' + id, 'http://localhost:8765/v1'), true);
  assert.equal(U.isCard('/r/' + id, ''), false);
});

test('the API says which of a message’s links show as pictures', () => {
  const api = 'https://api.ncan.nz/v1';
  const own = 'https://api.ncan.nz/r/AbCdEfGhIjKlMnOp';
  const other = 'https://tracker.example/r/AbCdEfGhIjKlMnOp';
  assert.deepEqual(U.cardsOf({ links: [own, other], cards: [own] }, api), [own]);
  assert.deepEqual(U.cardsOf({ links: [own], cards: [] }, api), []);       // the API's word, not ours
  assert.deepEqual(U.cardsOf({ links: [own, other] }, api), [own]);        // an API without `cards`
  assert.deepEqual(U.cardsOf({}, api), []);
});
