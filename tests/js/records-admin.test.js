// Tests for assets/js/records-admin.js: the wording on Club records (/admin/records/)
// and the claim form's checks. Made-up data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../assets/js/records-admin.js');

const EVENTS = {
  events: [{ name: '60m', kind: 'time' }, { name: '4 x 100m Relay', kind: 'time', relay: true }],
  grades: { 9: { girls: ['60m', '4 x 100m Relay'], boys: ['60m'] } }
};

test('how a proposal stands against the record', () => {
  const rec = [{ mark: '9.80', date: '2019-01-30' }];
  assert.equal(A.comparedText({ compared: 'better', record: rec }), 'Beats the record (9.80, 30 January 2019)');
  assert.equal(A.comparedText({ compared: 'equal', record: rec }), 'Equals the record (9.80, 30 January 2019)');
  assert.equal(A.comparedText({ compared: 'first', record: [] }), 'The first record in this event');
});

test('flags: those needing a look first, each explained', () => {
  const f = A.flagLabels(['own_record', 'wind_aided', 'implausible']);
  assert.deepEqual(f.map((x) => [x[0], x[1], x[3]]), [
    ['Check the result', 'look', 'implausible'], ['Wind-aided', 'warn', 'wind_aided'], ['Their own record', 'info', 'own_record']]);
  assert.match(f[1][2], /2\.0 metres a second/);
  assert.deepEqual(A.flagLabels(null), []);
});

test('a proposal that looks like the record itself', () => {
  const rec = { mark: '16.31', date: '2025-03-02', holders: [{ first_name: null, surname: 'Rata', recorded: 'T Rata' }] };
  const p = { mark: '16.31', date: '2025-03-01', holders: [{ first_name: 'Tia', surname: 'Rata' }], record: [rec] };
  assert.equal(A.sameAsRecord(p), 1);                                   // a day out
  assert.equal(A.sameAsRecord(Object.assign({}, p, { date: '2025-03-02' })), 0);
  assert.equal(A.sameAsRecord(Object.assign({}, p, { date: '2025-03-20' })), null);   // weeks apart: a real equal
  assert.equal(A.sameAsRecord(Object.assign({}, p, { holders: [{ first_name: 'Sam', surname: 'Rata' }] })), null);
  assert.equal(A.sameAsRecord(Object.assign({}, p, { mark: '16.30' })), null);
  assert.equal(A.sameAsRecord(Object.assign({}, p, { mark: '1:06.65', record: [Object.assign({}, rec, { mark: '1.06.65' })] })), 1);
});

test('the wind-adjusted estimate, as the athlete pages give it', () => {
  const W = require('../../assets/js/wind-adjust.js');
  const events = { events: [{ name: '100m', kind: 'time', results: ['100m'] },
    { name: '80m Hurdle', kind: 'time', results: ['80m Hurdles'] },
    { name: 'Long Jump', kind: 'distance', results: ['Long Jump'] },
    { name: 'High Jump', kind: 'distance', results: ['High Jump'] }] };
  assert.match(A.windWords(W, events, '100m', '15.36', 2.3), /^wind adjusted ≈ 15\.\d\d$/);
  assert.equal(A.windWords(W, events, '100m', '15.36', 2.3).slice(-5), String(W.estimate('100m', 15.36, 2.3).value.toFixed(2)));
  assert.match(A.windWords(W, events, '80m Hurdle', '14.55', 1.9), /^wind adjusted ≈ 14\.\d\d$/);   // looked up as "80m Hurdles"
  assert.match(A.windWords(W, events, 'Long Jump', '4.81m', 3.0), /m \(rough\)$/);
  assert.equal(A.windWords(W, events, 'High Jump', '1.40m', 2.0), '');        // no wind rule
  assert.equal(A.windWords(W, events, '100m', '15.36', null), '');             // no reading
  assert.equal(A.windWords(null, events, '100m', '15.36', 2.3), '');           // the script not loaded
});

test('sorting the proposals', () => {
  const P = (id, grade, gender, event, date, more) => Object.assign({ id, grade, gender, event, date, state: 'proposed' }, more || {});
  const list = [
    P('a', 9, 'boys', 'Long Jump', '2025-03-01'),
    P('b', 9, 'girls', '200m', '2024-11-01'),
    P('c', 9, 'girls', '60m', '2025-02-01', { needs_a_look: ['implausible'] }),
    P('d', 7, 'girls', '100m', '2026-10-17', { state: 'awaiting', first: { by: 'me@x' } }),
    P('e', 9, 'girls', '60m', '2023-01-01'),
    P('f', 8, 'girls', '100m', '2024-01-01', { state: 'declined' })];
  const ids = (how) => A.sortProposals(list, how, 'me@x').map((p) => p.id).join('');
  assert.equal(ids('page'), 'decbaf');      // grade, girls then boys, 60m before 200m, oldest first; decided last
  assert.equal(ids('event'), 'ecdbaf');     // 60m, 100m, 200m, Long Jump
  assert.equal(ids('newest'), 'dacbef');
  assert.equal(ids('oldest'), 'ebcadf');
  assert.equal(ids('mine'), 'ecbadf');      // the one they ratified waits for someone else
  assert.equal(ids('look'), 'cdebaf');
  // best first: furthest beyond the record; an event's first record (no margin) after those that beat one
  const best = [P('a', 9, 'boys', '60m', '2025-03-01', { margin: 0.01 }), P('b', 9, 'girls', '60m', '2024-11-01'),
    P('c', 9, 'girls', '200m', '2025-02-01', { margin: 0.05 }), P('d', 9, 'girls', '100m', '2025-02-01', { margin: 0 })];
  assert.equal(A.sortProposals(best, 'best', 'me@x').map((p) => p.id).join(''), 'cadb');
  assert.ok(A.compareEvents('Shot Put 1 kg', 'Shot Put 1.5 kg') < 0);
  assert.ok(A.compareEvents('Discus 500 g', 'Shot Put 1 kg') < 0);
  assert.ok(A.compareEvents('80m Hurdle', '1500m') < 0);
});

test('seasons: April to March', () => {
  assert.equal(A.seasonOf('2026-11-07'), '2026/27');
  assert.equal(A.seasonOf('2026-03-15'), '2025/26');
  assert.equal(A.seasonOf('2026-04-01'), '2026/27');
  assert.equal(A.seasonOf('1999-12-01'), '1999/00');
  assert.deepEqual(A.seasonsOf([{ date: '2024-11-02' }, { date: '2025-03-01' }, { date: '2026-10-17' }, { date: '2024-12-07' }]),
    ['2026/27', '2024/25']);
});

test('one group at a time', () => {
  const P = (id, grade, gender, event, state) => ({ id, grade, gender, event, date: '2025-01-01', state: state || 'proposed' });
  const list = [P('a', 9, 'boys', 'Long Jump'), P('b', 9, 'girls', '200m'), P('c', 7, 'girls', '60m'),
    P('d', 9, 'girls', '60m', 'declined'), P('e', 12, 'girls', 'Discus 750 g')];
  const show = (how) => A.groupsOf(list, how).map((g) => g.label + ':' + g.items.map((p) => p.id).join('') + ':' + g.waiting);
  assert.deepEqual(show('grade'), ['Grade 7:c:1', 'Grade 9:abd:2', 'Grade 12:e:1']);
  assert.deepEqual(show('gradegender'), ['Grade 7 girls:c:1', 'Grade 9 girls:bd:1', 'Grade 9 boys:a:1', 'Grade 12 girls:e:1']);
  assert.deepEqual(show('event'), ['60m:cd:1', '200m:b:1', 'Discus 750 g:e:1', 'Long Jump:a:1']);
  assert.deepEqual(show('all'), [':abcde:0']);
});

test('who does what next', () => {
  assert.equal(A.nextStep({ state: 'proposed' }, 'a@x'), 'ratify');
  assert.equal(A.nextStep({ state: 'awaiting', first: { by: 'a@x' } }, 'a@x'), 'theirs');
  assert.equal(A.nextStep({ state: 'awaiting', first: { by: 'a@x' } }, 'b@x'), 'second');
  assert.equal(A.nextStep({ state: 'ratified' }, 'a@x'), null);
});

test('the claim form', () => {
  const ok = { grade: '9', gender: 'girls', event: '60m', mark: '9.75', wind: '+1.1', date: '2017-02-11',
    meeting: ' Interclub ', location: 'QEII Park', city: '', url: 'https://results.example/2017.pdf', first: 'Dee', surname: 'Dunn' };
  const [body, why] = A.claimBody(ok, EVENTS);
  assert.equal(why, null);
  assert.deepEqual(body, { grade: 9, gender: 'girls', event: '60m', mark: '9.75', wind: '+1.1', date: '2017-02-11',
    meeting: 'Interclub', location: 'QEII Park', city: null, url: 'https://results.example/2017.pdf',
    holders: [{ first_name: 'Dee', surname: 'Dunn' }] });
  for (const [change, words] of [[{ grade: '' }, 'grade'], [{ event: '100m' }, 'event'], [{ mark: 'fast' }, 'result'],
    [{ wind: 'gusty' }, 'wind'], [{ url: 'http://x.example' }, 'https'], [{ surname: '' }, 'surname'],
    [{ gender: 'boys', event: '4 x 100m Relay' }, 'event']]) {
    const [b, w] = A.claimBody(Object.assign({}, ok, change), EVENTS);
    assert.equal(b, null, JSON.stringify(change));
    assert.match(w.toLowerCase(), new RegExp(words), JSON.stringify(change));
  }
  // a note for the committee: sent tidied, only when written
  assert.equal(A.claimBody(Object.assign({}, ok, { note: '  Checked   with the\n results ' }), EVENTS)[0].note,
    'Checked with the results');
  assert.equal('note' in A.claimBody(Object.assign({}, ok, { note: '  ' }), EVENTS)[0], false);
  // a relay: the team name and the runners are each optional, but not both
  const relayed = Object.assign({}, ok, { event: '4 x 100m Relay' });
  const [team] = A.claimBody(Object.assign({}, relayed, { team: 'NCAN A', runners: [] }), EVENTS);
  assert.deepEqual([team.team, team.holders], ['NCAN A', []]);
  const legs = [{ first: 'Ann', surname: 'One' }, { first: '', surname: 'Two' }, { first: '', surname: '' }, { first: 'Di', surname: 'Four' }];
  const [runners] = A.claimBody(Object.assign({}, relayed, { team: '', runners: legs }), EVENTS);
  assert.deepEqual([runners.team, runners.holders.map((h) => h.surname)], [undefined, ['One', 'Two', 'Four']]);
  assert.match(A.claimBody(Object.assign({}, relayed, { team: '', runners: [] }), EVENTS)[1], /team’s name, its runners, or both/);
  assert.match(A.claimBody(Object.assign({}, relayed, { runners: [{ first: 'Ann', surname: '' }] }), EVENTS)[1], /surname/);
  assert.deepEqual(A.eventsFor(EVENTS, 9, 'boys'), ['60m']);
  assert.deepEqual(A.eventsFor(EVENTS, 12, 'boys'), []);
});

test('meetings to choose from', () => {
  const c = A.meetingChoices([
    { name: 'Interclub', date: '2019-01-30', location: 'Nga Puna Wai', city: 'Christchurch', url: 'https://r.example/1', from: 'records' },
    { name: 'Interclub', date: '2024-11-02', location: null, city: null, url: 'https://x.anet.live/meets/7000', from: 'results' }]);
  // most recent first, each with its date
  assert.deepEqual(Object.keys(c), ['Interclub — 2 November 2024', 'Interclub — 30 January 2019 (Nga Puna Wai, Christchurch)']);
  // places: a location's city, when it has only one
  assert.deepEqual(A.placeChoices([{ location: 'Ngā Puna Wai', city: 'Christchurch' }, { location: 'Aorangi', city: 'Timaru' },
    { location: 'Aorangi', city: 'Timaru, New Zealand' }, { location: null, city: 'Nelson' }]),
  { 'Ngā Puna Wai': 'Christchurch', Aorangi: '' });
  assert.equal(c['Interclub — 2 November 2024'].from, 'results');
});

test('names as staff see them', () => {
  assert.equal(A.holderName({ first_name: 'Dee', surname: 'Dunn', recorded: 'D Dunn' }), 'Dee Dunn');
  assert.equal(A.holderName({ first_name: null, surname: 'Dunn', recorded: 'D. Dunn' }), 'D. Dunn');
  assert.equal(A.prettyDate('2026-11-30 14:05'), '30 November 2026');
});

test('records missing a wind reading: only events the wind counts in', () => {
  const ev = { events: [{ name: '100m', wind: true }, { name: 'Long Jump', wind: true }, { name: '400m' }, { name: 'Shot Put 2 kg' }] };
  assert.equal(A.windMissing(ev, { event: '100m', wind: null }), true);
  assert.equal(A.windMissing(ev, { event: '100m' }), true);
  assert.equal(A.windMissing(ev, { event: 'Long Jump', wind: '' }), true);
  assert.equal(A.windMissing(ev, { event: '100m', wind: 0 }), false);
  assert.equal(A.windMissing(ev, { event: 'Long Jump', wind: -1.2 }), false);
  assert.equal(A.windMissing(ev, { event: '400m', wind: null }), false);
  assert.equal(A.windMissing(ev, { event: 'Shot Put 2 kg' }), false);
  assert.equal(A.windMissing(null, { event: '100m' }), false);
});

test('the record book: wind, how a record was ratified, and its history', () => {
  assert.equal(A.windText(1.2), '+1.2 m/s');
  assert.equal(A.windText(-0.4), '−0.4 m/s');
  assert.equal(A.windText(0), '0.0 m/s');
  assert.equal(A.windAssisted({ wind: 2.1 }), true);
  assert.equal(A.windAssisted({ wind: 2.0 }), false);
  assert.equal(A.windAssisted({ wind: '3' }), true);
  assert.equal(A.windAssisted({ wind: null }), false);
  assert.equal(A.windAssisted({ wind_aided: true }), true);
  assert.equal(A.windText(null), '');
  assert.equal(A.ratifiedText({ how: 'book' }), 'From the club’s record book');
  assert.equal(A.ratifiedText({ how: 'admin', at: '2026-11-30 14:05' }), 'By an administrator alone, 30 November 2026');
  assert.equal(A.ratifiedText({ how: 'meeting', meeting: '2026-11-20' }), 'At the committee meeting of 20 November 2026');
  assert.equal(A.ratifiedText(null), '');
  const book = [
    { id: 'r1', grade: 9, gender: 'girls', event: '60m', date: '2017-02-11', until: '2019-03-02' },
    { id: 'r2', grade: 9, gender: 'girls', event: '60m', date: '2024-11-30', until: null },
    { id: 'r3', grade: 9, gender: 'boys', event: '60m', date: '2020-01-01', until: null },
    { id: 'r4', grade: 9, gender: 'girls', event: '60m', date: '2019-03-02', until: '2024-11-30' }
  ];
  const props = [
    { id: 'c1', grade: 9, gender: 'girls', event: '60m', date: '2025-12-01', state: 'proposed' },
    { id: 'c2', grade: 9, gender: 'girls', event: '60m', date: '2018-01-01', state: 'declined' },
    { id: 'c3', grade: 9, gender: 'girls', event: '60m', date: '2024-11-30', state: 'ratified' },
    { id: 'c4', grade: 9, gender: 'boys', event: '60m', date: '2021-01-01', state: 'proposed' }
  ];
  // by the meeting's date, newest first: the ratified proposal is the book's record, so it shows once
  assert.deepEqual(A.timelineOf(book, props, book[1]).map((t) => t.item.id + ':' + t.kind),
    ['c1:proposal', 'r2:current', 'r4:previous', 'c2:declined', 'r1:previous']);
  assert.deepEqual(A.timelineOf(book, [], book[2]).map((t) => t.item.id), ['r3']);
  const notes = A.notesOf({ ratified: { how: 'meeting', meeting: '2026-11-20' },
    notes: [{ at: '2026-11-21 09:00', by: 'a@club.example', kind: 'edit', text: 'Edited (mark): typo' }] });
  // newest first: the edit on the 21st comes before the ratification at the meeting on the 20th
  assert.deepEqual(notes.map((n) => n.text), ['Edited (mark): typo', 'Ratified: At the committee meeting of 20 November 2026.']);
  assert.equal(notes[0].when, '21 November 2026');
  const many = A.notesOf({ notes: [{ at: '2025-01-01 08:00', text: 'old' }, { text: 'undated' },
    { at: '2026-03-01 08:00', text: 'new' }, { at: '2026-03-01 08:00', text: 'new too' }] });
  assert.deepEqual(many.map((n) => n.text), ['new', 'new too', 'old', 'undated']);
});

test('the timeline flags the strongest of two or more proposals', () => {
  const A = require('../../assets/js/records-admin.js');
  const items = [{ kind: 'proposal', item: { mark: '9.41' } }, { kind: 'proposal', item: { mark: '9.38' } },
    { kind: 'current', item: { mark: '9.50' } }];
  assert.strictEqual(A.markStrongest(items, null, '60m'), 1);
  assert.ok(items[1].strongest && !items[0].strongest && !items[2].strongest);
  const far = [{ kind: 'proposal', item: { mark: '4.10m' } }, { kind: 'proposal', item: { mark: '4.25m' } }];
  A.markStrongest(far, { events: [{ name: 'Long Jump', kind: 'distance' }] }, 'Long Jump');
  assert.ok(far[1].strongest && !far[0].strongest);
  const one = [{ kind: 'proposal', item: { mark: '9.41' } }];
  assert.strictEqual(A.markStrongest(one, null, '60m'), 0);
});

test('wind-legal proposals come first for the strongest', () => {
  const A = require('../../assets/js/records-admin.js');
  const p = (mark, wind, flags) => ({ kind: 'proposal', item: { mark, wind, flags: flags || [] } });
  // the fastest is wind-assisted: it's the fastest proposal, and the best legal one the strongest
  const items = [p('9.69', -0.6), p('9.66', -1.1), p('9.53', 3.4, ['wind_aided']), p('9.67', 3.3)];
  assert.strictEqual(A.markStrongest(items, null, '60m'), 1);
  assert.deepEqual(items.map((t) => [!!t.strongest, !!t.fastest, t.tag || '']),
    [[false, false, ''], [true, false, 'Strongest wind-legal proposal'], [false, true, 'Fastest proposal'], [false, false, '']]);
  // a legal mark that is the best: the strongest, as before
  const legal = [p('9.50', 1.0), p('9.53', 3.4)];
  A.markStrongest(legal, null, '60m');
  assert.deepEqual(legal.map((t) => [!!t.strongest, !!t.fastest, t.tag || '']),
    [[true, false, 'Strongest proposal'], [false, false, '']]);
  // equal marks: the legal one is the strongest
  const tie = [p('9.50', 2.5), p('9.50', 1.9)];
  A.markStrongest(tie, null, '60m');
  assert.ok(tie[1].strongest && !tie[0].strongest && !tie[0].fastest);
  // all wind-assisted: the longest, and no star
  const allWindy = [p('4.10m', 2.4), p('4.25m', 2.2)];
  assert.strictEqual(A.markStrongest(allWindy, { events: [{ name: 'Long Jump', kind: 'distance' }] }, 'Long Jump'), 0);
  assert.deepEqual(allWindy.map((t) => t.tag || ''), ['', 'Longest proposal']);
});

test('the record book changes, in words', () => {
  assert.equal(A.changeText({ what: 'edited', gender: 'girls', grade: 9, event: '60m', mark: '9.81', fields: ['mark', 'value', 'location', 'city'] }),
    'Edited Girls grade 9 60m (9.81): result, place');
  assert.equal(A.changeText({ what: 'removed', gender: 'boys', grade: 12, event: 'Long Jump', mark: '5.02' }), 'Deleted Boys grade 12 Long Jump (5.02)');
  assert.equal(A.changeText({ what: 'settings', fields: ['names'] }), 'Changed how names show');
  assert.equal(A.versionNote({ note: 'back to version 7' }), 'Undo: went back to version 7');
  assert.equal(A.versionNote({ note: '' }), 'No reason given');
  assert.deepEqual(A.undoneBy([{ version: 9 }, { version: 8 }, { version: 7 }], 8).map((h) => h.version), [9, 8]);
});

test('dragging a proposal onto a record: the note proposed, and what changes', () => {
  const r = { id: 'r1', mark: '1.3', date: '2026-03-02', meeting: 'Canterbury Champs', location: 'Ngā Puna Wai', city: 'Christchurch',
    holders: [{ recorded: 'A Druce' }] };
  const p = { origin: 'results', mark: '1.30m', date: '2025-03-01', meeting: 'Canterbury Children\'s Championships 2025',
    location: 'Ngā Puna Wai', city: 'Christchurch', holders: [{ first_name: 'Arlo', surname: 'Druce' }],
    evidence: { url: 'https://results.example/2025.pdf' } };
  assert.equal(A.replaceNote(p, r), 'Replaced with the collected result of 1 March 2025 (1.30m, Canterbury Children\'s ' +
    'Championships 2025): the same performance, dated 2 March 2026 in the book.');
  const ch = A.replaceChanges(p, r);
  assert.equal(ch.sameAthlete, true);
  assert.deepEqual(ch.rows.map((x) => x[0]), ['Result', 'Held by', 'Date', 'Meeting', 'Evidence']);
  assert.equal(A.replaceChanges(Object.assign({}, p, { holders: [{ first_name: 'Sam', surname: 'Coker' }] }), r).sameAthlete, false);
});

test('the record book Meeting column says a name once', () => {
  assert.equal(A.meetingPlace({ meeting: 'Rawhiti Domain', location: 'Rawhiti Domain', city: 'Christchurch' }), 'Rawhiti Domain, Christchurch');
  assert.equal(A.meetingPlace({ meeting: 'Canterbury Champs', location: 'Ngā Puna Wai', city: 'Christchurch' }), 'Canterbury Champs, Ngā Puna Wai, Christchurch');
  assert.equal(A.meetingPlace({ meeting: 'Rawhiti Domain', city: 'Christchurch' }), 'Rawhiti Domain, Christchurch');
});

test('cityChoices offers each city once with its country, alphabetically', () => {
  assert.deepEqual(A.cityChoices([{ location: 'A', city: 'Timaru' }, { location: 'B', city: 'Christchurch, New Zealand' },
    { location: 'C', city: 'Timaru' }, { location: 'D', city: '' }, { location: 'E', city: 'Ōamaru' }, { location: 'F', city: 'Christchurch' },
    { location: 'G', city: 'christchurch,New Zealand' }],
    [{ name: 'Ausi', city: 'Sydney, Australia' }, { name: 'Bare', city: 'Sydney' }]),
    ['Christchurch, New Zealand', 'Ōamaru, New Zealand', 'Sydney, Australia', 'Timaru, New Zealand']);
  assert.deepEqual(A.cityChoices(null), []);
});

test('linking holders to athlete pages: the proposed note and the counts', () => {
  assert.equal(A.linkNote({ name: 'Jane Jones', why: ['Initial and surname match', 'grade 9 then'] }),
    'Jane Jones: initial and surname match, grade 9 then.');
  assert.equal(A.linkNote({ name: 'Jo Jones', why: [] }), 'Jo Jones.');
  assert.equal(A.linkNote(null), '');
  assert.equal(A.linkSummary({ linked: 1, unlinked: 2, results: 1 }),
    '1 of 3 holders linked to an athlete page; 1 record linked to the collected result it was set with.');
  assert.equal(A.linkSummary({ linked: 0, unlinked: 1, results: 0 }),
    '0 of 1 holder linked to an athlete page; 0 records linked to the collected result they were set with.');
  assert.equal(A.changeText({ what: 'edited', gender: 'girls', grade: 9, event: '60m', mark: '9.80', fields: ['athlete', 'result'] }),
    'Edited Girls grade 9 60m (9.80): athlete page, linked result');
  assert.equal(A.changeText({ what: 'settings', fields: ['proposed_to'] }), 'Changed who sees proposed records');
});

test('slashDates gives dd/mm/yyyy with and without leading zeros', () => {
  const t = A.slashDates('2011-02-09');
  assert.equal(t, '09/02/2011 9/2/2011');
  for (const q of ['09/02/2011', '9/2/2011', '02/2011', '2/2011']) { assert.ok(t.includes(q), q); }
  assert.equal(A.slashDates(''), '');
});

test('a record whose collected result has gone or changed: named, with what to do', () => {
  const r = { id: 'r0034', grade: 9, gender: 'girls', event: '60m', mark: '9.80', date: '2025-03-01',
    holders: [{ first_name: 'Mia', surname: 'Moss', recorded: 'M Moss' }] };
  const gone = { record: 'r0034', why: 'gone', text: 'Its result is no longer in the collected results.' };
  assert.equal(A.changedText(gone, r, true),
    'Grade 9 girls 60m record, 9.80 by Mia Moss on 1 March 2025: the result it was set from is no longer in the ' +
    'collected results (it may have been removed or moved on AthleticLIVE). Check it against its evidence link. ' +
    'Edit the record only if something is wrong.');
  assert.match(A.changedText(gone, r, false), /Ask a club administrator to edit the record only if/);
  // an older API: only the text
  const changed = { record: 'r0034', text: 'Its result now reads 9.75, not 9.80.' };
  assert.equal(A.changedText(changed, r, true),
    'Grade 9 girls 60m record, 9.80 by Mia Moss on 1 March 2025: the results it was set from now give 9.75, ' +
    'not 9.80. Edit the record if the new mark is right, or leave it if the results are wrong.');
  assert.match(A.changedText(gone, undefined, true), /^Record r0034: .*no longer in the record book/);
});

test('wind-assisted proposals waiting are hidden unless asked for', () => {
  const list = [
    { id: 1, state: 'proposed', wind: 1.2 },
    { id: 2, state: 'proposed', wind: 2.4 },
    { id: 3, state: 'awaiting', wind: null, flags: ['wind_aided'] },
    { id: 4, state: 'declined', wind: 3.1 },
    { id: 5, state: 'awaiting', wind: '2.0' },
    { id: 6, state: 'proposed' }
  ];
  assert.equal(A.windyProposal(list[1]), true);
  assert.equal(A.windyProposal(list[2]), true);
  assert.equal(A.windyProposal(list[4]), false);                      // exactly +2.0 is legal
  assert.deepEqual(A.proposalsShown(list, false).map((p) => p.id), [1, 4, 5, 6]);
  assert.deepEqual(A.proposalsShown(list, true).map((p) => p.id), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(A.proposalsShown(null, false), []);
});

test('wind-assisted results the server closed as not eligible are hidden too, and have their own timeline kind', () => {
  const list = [{ id: 1, state: 'ineligible', wind: 2.4, grade: 9, gender: 'girls', event: '60m', date: '2024-11-16' },
    { id: 2, state: 'withdrawn', wind: 2.6, grade: 9, gender: 'girls', event: '60m', date: '2024-11-17' }];
  assert.equal(A.windyHidden(list[0]), true);
  assert.equal(A.windyHidden(list[1]), false);
  assert.deepEqual(A.proposalsShown(list, false).map((p) => p.id), [2]);
  const t = A.timelineOf([], list, { grade: 9, gender: 'girls', event: '60m' });
  assert.deepEqual(t.map((x) => x.kind), ['withdrawn', 'ineligible']);
});
