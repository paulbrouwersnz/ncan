/*
  records-admin.js - Club records (/admin/records/): new children's club records,
  for coaches, the committee and administrators.

  The record book and the proposals are kept on the club's server (the ncan-api
  project's ncan/records.py and ncan/record_claims.py):

    GET  /v1/records/proposals[?all=1]       proposed and claimed records, the
                                             record each would replace, flags
    POST /v1/records/claims                  claim a record (any date, with a link)
    POST /v1/records/claims/{id}/note        a note (coaches and above)
    POST /v1/records/claims/{id}/ratify      ratify, second, or ratify alone with
                                             the committee meeting's date
    POST /v1/records/claims/{id}/decline     with the reason
    POST /v1/records/{record id}             edit a record, its evidence link or its
                                             holders' names (administrators)
    POST /v1/records/places                  one spelling for a place: every record at
                                             it moves to the new location and city
    POST /v1/records/settings                how holders are named on /records/
    POST /v1/records/undo                    the record book back a version
    (the proposals also carry `book`: every record with its holders' first names
    and surnames, evidence link and wind; one a later record replaced has `until`)

  Coaches see the proposals and the record book with its history, add notes and
  claim records; the committee (and admins) ratify and decline; only admins edit
  the record book, its places, how names show, and undo. Two committee members ratify each record:
  one ratifies, a different one seconds. One can ratify alone by giving the date
  of the committee meeting where it was agreed and minuted.

  The wording helpers are kept apart from the page so the Node tests can check
  them (tests/js/records-admin.test.js). No athlete data is in this file.
*/
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./event-names.js') : root.NCANEventNames);
  if (node) { module.exports = api; return; }
  root.NCANRecordsAdmin = api;
}(this, function (E) {
  'use strict';

  var FLAGS = {
    wind_aided: ['Wind-aided', 'warn', 'A following wind over 2.0 metres a second helps a sprinter or jumper ' +
      'enough to make the result unfair to compare, so World Athletics and Athletics NZ don’t accept such results as ' +
      'records in the 200m and shorter, the hurdles, long jump and triple jump. The club committee agreed in December ' +
      '2026 that only wind-legal results qualify for club records, so it can’t be ratified: decline it.'],
    weight_unproven: ['Weight not established', 'warn', 'The results don’t say which implement was thrown, so this ' +
      'is compared with the record for the usual weight for the grade. Ratified, the records page says the weight ' +
      'was assumed until someone adds evidence of it.'],
    own_record: ['Their own record', 'info', 'This equals a record the same athlete already holds, perhaps in less ' +
      'wind. Ratified, it replaces their earlier performance rather than listing them twice.'],
    other_grade: ['Another grade’s race', 'look', 'They ran in another grade’s race (for a relay: a runner is ' +
      'from another grade than the race’s; the record is the race’s grade, as the official results give it). ' +
      'Check which grade the record belongs to before ratifying.'],
    changed: ['Result changed', 'look', 'Its result has changed since it was proposed (a correction, or the meeting ' +
      'read again). Check the official result before ratifying.'],
    implausible: ['Check the result', 'look', 'This beats the record by so much that it’s more likely a misread ' +
      'result than a record. Check the official result before ratifying.'],
    runners_incomplete: ['Runners missing', 'look', 'Fewer than four of this relay team’s runners are known. Add ' +
      'the rest on Relays to check (results sources page) before ratifying.']
  };
  var STATES = { proposed: 'Waiting for the committee', awaiting: 'Waiting for a second committee member',
    ratified: 'Ratified', declined: 'Declined', withdrawn: 'Withdrawn', ineligible: 'Not eligible: wind-assisted' };

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // what one saved version of the record book changed, in words ("Edited Girls grade 9 60m
  // (9.80): mark, date"), for the list of changes an administrator can undo
  var FIELD_WORDS = { mark: 'result', value: null, wind: 'wind', date: 'date', meeting: 'meeting', meet: null,
    location: 'place', city: 'place', holders: 'names', team: 'team', evidence: 'evidence link',
    until: 'when it stood until', ratified: 'ratification', origin: null, names: 'how names show',
    athlete: 'athlete page', result: 'linked result', proposed_to: 'who sees proposed records' };
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  function fieldWords(fields) {
    return uniq((fields || []).map(function (f) { return f in FIELD_WORDS ? FIELD_WORDS[f] : f; }).filter(Boolean));
  }
  function changeText(c) {
    if (!c) { return ''; }
    if (c.what === 'settings') { return 'Changed ' + fieldWords(c.fields).join(', '); }
    var what = { added: 'Added', removed: 'Deleted', edited: 'Edited' }[c.what] || c.what;
    var sex = c.gender ? c.gender.charAt(0).toUpperCase() + c.gender.slice(1) + ' ' : '';
    var out = what + ' ' + sex + 'grade ' + c.grade + ' ' + c.event + (c.mark ? ' (' + c.mark + ')' : '');
    var fields = fieldWords(c.fields);
    return fields.length ? out + ': ' + fields.join(', ') : out;
  }
  // a version's note as it reads in the list ("back to version 7" was an undo)
  function versionNote(h) {
    var m = /^back to version (\d+)$/.exec((h && h.note) || '');
    if (m) { return 'Undo: went back to version ' + m[1]; }
    return (h && h.note) || 'No reason given';
  }
  // the versions an undo back to before version v takes away, newest first
  function undoneBy(history, v) {
    return (history || []).filter(function (h) { return h.version >= v; });
  }

  // A date as people in New Zealand type it, both ways: '19/02/2011 19/2/2011', so Find matches
  // dd/mm/yyyy with or without leading zeros, and parts such as '02/2011'.
  function slashDates(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) { return ''; }
    return m[3] + '/' + m[2] + '/' + m[1] + ' ' + (+m[3]) + '/' + (+m[2]) + '/' + m[1];
  }

  function prettyDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) { return iso || ''; }
    var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December'];
    return +m[3] + ' ' + months[+m[2] - 1] + ' ' + m[1];
  }

  // a holder as staff see them: first name and surname, or the name as recorded
  function holderName(h) {
    if (!h) { return ''; }
    if (h.first_name && h.surname) { return h.first_name + ' ' + h.surname; }
    return h.recorded || h.surname || h.first_name || '';
  }
  function holders(list) { return (list || []).map(holderName).join(', '); }

  // linking holders to athlete pages: the note proposed for a chosen page ("Jane Jones: initial
  // and surname match, grade 9 then."), and how many are linked
  function linkNote(c) {
    if (!c || !c.name) { return ''; }
    var why = (c.why || []).join(', ');
    return c.name + (why ? ': ' + why.charAt(0).toLowerCase() + why.slice(1) : '') + '.';
  }
  function linkSummary(n) {
    if (!n) { return ''; }
    var linked = n.linked || 0, all = linked + (n.unlinked || 0), res = n.results || 0;
    return linked + ' of ' + plural(all, 'holder', 'holders') + ' linked to an athlete page; ' +
      plural(res, 'record', 'records') + ' linked to the collected result ' + (res === 1 ? 'it was' : 'they were') + ' set with.';
  }
  // the wind beside a mark, when it was recorded: "+1.2 m/s"
  function windText(wind) {
    if (wind === null || wind === undefined || wind === '' || isNaN(Number(wind))) { return ''; }
    var w = Number(wind);
    return (w > 0 ? '+' : w < 0 ? '−' : '') + Math.abs(w).toFixed(1) + ' m/s';
  }
  // wind-assisted: a following wind over +2.0 m/s (or ratified knowing it was)
  function windAssisted(r) {
    r = r || {};
    if (r.wind_aided) { return true; }
    if (r.wind === null || r.wind === undefined || r.wind === '' || isNaN(Number(r.wind))) { return false; }
    return Number(r.wind) > 2.0;
  }
  // a wind-assisted proposal: over +2.0 m/s, or flagged wind-aided when it was proposed
  function windyProposal(p) {
    return windAssisted(p) || ((p || {}).flags || []).indexOf('wind_aided') !== -1;
  }
  // a wind-assisted result kept out of the proposals: one the server closed as not eligible
  // ('ineligible'), or one still waiting from before the rule
  function windyHidden(p) {
    return p.state === 'ineligible' || ((p.state === 'proposed' || p.state === 'awaiting') && windyProposal(p));
  }
  // the proposals to show: only wind-legal results are eligible for records (the committee's
  // decision of December 2026), so wind-assisted ones are left out unless asked for.
  // Those declined or withdrawn stay, as history.
  function proposalsShown(list, showWindy) {
    return (list || []).filter(function (p) { return showWindy || !windyHidden(p); });
  }
  // missing a wind reading: an event the wind counts in (the event list's 'wind') with no wind recorded
  function windMissing(events, r) {
    r = r || {};
    var counts = ((events || {}).events || []).some(function (e) { return e.name === r.event && e.wind; });
    return counts && (r.wind === null || r.wind === undefined || r.wind === '' || isNaN(Number(r.wind)));
  }
  // how a record in the book was ratified
  function ratifiedText(r) {
    r = r || {};
    var on = prettyDate(String(r.at || '').slice(0, 10));
    if (r.how === 'book') { return 'From the club’s record book'; }
    if (r.how === 'admin') { return 'By an administrator alone' + (on ? ', ' + on : ''); }
    if (r.how === 'meeting') { return 'At the committee meeting of ' + prettyDate(r.meeting); }
    if (r.how === 'two') { return 'By two committee members' + (on ? ', ' + on : ''); }
    return '';
  }
  // a record's timeline for its grade, girls or boys and event, by the date of the meeting:
  // the records in the book (the current one, and those it replaced) and the proposals that
  // weren't ratified (open, declined or withdrawn: a ratified one is a record in the book),
  // newest first
  var TIMELINE_KINDS = ['previous', 'current', 'proposal', 'declined', 'withdrawn', 'ineligible'];
  function timelineOf(book, proposals, r) {
    var same = function (x) { return x.grade === r.grade && x.gender === r.gender && x.event === r.event; };
    var out = (book || []).filter(same).map(function (x) { return { kind: x.until ? 'previous' : 'current', item: x }; });
    (proposals || []).filter(function (p) { return same(p) && p.state !== 'ratified' && p.state !== 'matched'; }).forEach(function (p) {
      out.push({ kind: p.state === 'declined' || p.state === 'withdrawn' || p.state === 'ineligible' ? p.state : 'proposal', item: p });
    });
    return out.sort(function (a, b) {
      return String(b.item.date).localeCompare(String(a.item.date)) ||
        TIMELINE_KINDS.indexOf(b.kind) - TIMELINE_KINDS.indexOf(a.kind);
    });
  }
  // with two or more proposals waiting: flags the strongest (the fastest time, or the
  // longest distance; equal best ones all). Wind-legal marks come first: when the best mark
  // is wind-assisted (over +2.0 m/s), it's flagged the fastest (or longest) proposal instead,
  // and the best wind-legal one is the strongest wind-legal proposal. Each flagged item gets
  // `strongest` (the star) or `fastest`, and `tag`, its words. Returns how many got the star.
  function markStrongest(items, events, event) {
    var open = items.filter(function (t) { return t.kind === 'proposal' && markValue(t.item.mark) !== null; });
    if (open.length < 2) { return 0; }
    var ev = ((events || {}).events || []).filter(function (e) { return e.name === event; })[0];
    var far = ev ? ev.kind === 'distance' : /jump|vault|put|discus|javelin|hammer|throw|vortex/i.test(event);
    var better = function (a, b) { return far ? a > b + 1e-9 : a < b - 1e-9; };
    var bestOf = function (list) {
      var best = null;
      list.forEach(function (t) { var v = markValue(t.item.mark); if (best === null || better(v, best)) { best = v; } });
      return best;
    };
    var at = function (list, v) { return list.filter(function (t) { return Math.abs(markValue(t.item.mark) - v) < 1e-9; }); };
    var windy = function (t) { return windAssisted(t.item) || (t.item.flags || []).indexOf('wind_aided') !== -1; };
    var legal = open.filter(function (t) { return !windy(t); });
    var best = bestOf(open), bestLegal = legal.length ? bestOf(legal) : null;
    var star = function (list, words) { list.forEach(function (t) { t.strongest = true; t.tag = words; }); return list.length; };
    if (bestLegal !== null && !better(best, bestLegal)) {
      // a wind-legal mark is the best (or equal best): the strongest, as before; an equal
      // wind-assisted one isn't, since the legal one comes first
      return star(at(legal, bestLegal), 'Strongest proposal');
    }
    at(open, best).forEach(function (t) { t.fastest = true; t.tag = far ? 'Longest proposal' : 'Fastest proposal'; });
    return bestLegal === null ? 0 : star(at(legal, bestLegal), 'Strongest wind-legal proposal');
  }
  // notes newest first, by when each was written; a note with no date goes last, and notes
  // written at the same moment keep their order
  function newestFirst(notes) {
    return notes.map(function (n, i) { return { n: n, i: i }; }).sort(function (a, b) {
      var x = String(a.n.at || ''), y = String(b.n.at || '');
      if (x !== y) { return x < y ? 1 : -1; }
      return a.i - b.i;
    }).map(function (o) { return o.n; });
  }
  // a record's notes as the page lists them, newest first: how it was ratified, the notes on
  // the proposal it came from, the reason for each edit, and what happened to its evidence
  function notesOf(r) {
    var out = [];
    var how = ratifiedText(r.ratified);
    if (how) { out.push({ at: (r.ratified || {}).at || (r.ratified || {}).meeting || '', when: '', who: '', text: 'Ratified: ' + how + '.' }); }
    (r.notes || []).forEach(function (n) {
      out.push({ at: n.at || '', when: prettyDate(String(n.at || '').slice(0, 10)), who: n.by || '', text: n.text || '' });
    });
    return newestFirst(out);
  }
  var RELAY_RUNNERS = 4;   // the club's relay rules: four runners, in running order

  function whoHolds(x) {
    var names = holders(x.holders);
    if (x.team) { return names ? x.team + ': ' + names : x.team; }
    return names;
  }

  // a record whose collected result has gone or changed since (record_claims.changed_records), named
  // by its grade, event, mark, holder and date, with what changed and what to do. editor: may edit
  function changedText(c, r, editor) {
    if (!r) {
      return 'Record ' + c.record + ': ' + c.text + ' It’s no longer in the record book, so nothing needs doing.';
    }
    var who = whoHolds(r);
    var name = 'Grade ' + r.grade + ' ' + r.gender + ' ' + r.event + ' record' + (r.until ? ' (an earlier one)' : '') +
      ', ' + (r.mark || r.performance || '') + (who ? ' by ' + who : '') + (r.date ? ' on ' + prettyDate(r.date) : '');
    var act = editor ? ' Edit the record' : ' Ask a club administrator to edit the record';
    if (c.why === 'changed' || (!c.why && /now reads/.test(c.text))) {
      var now = c.now || (/now reads (.+?), not/.exec(c.text) || [])[1] || 'something else';
      return name + ': the results it was set from now give ' + now + ', not ' + r.mark + '.' +
        act + ' if the new mark is right, or leave it if the results are wrong.';
    }
    return name + ': the result it was set from is no longer in the collected results (it may have been ' +
      'removed or moved on AthleticLIVE). Check it against its evidence link.' + act + ' only if something is wrong.';
  }
  // how a proposal stands against the record: "Beats the record (9.80, 2019)"
  function comparedText(p) {
    var rec = (p.record || [])[0];
    var was = rec ? ' (' + rec.mark + ', ' + prettyDate(rec.date) + ')' : '';
    if (p.compared === 'first') { return 'The first record in this event'; }
    if (p.compared === 'equal') { return 'Equals the record' + was; }
    if (p.compared === 'worse') { return 'A record set on or before its date now beats it'; }
    return 'Beats the record' + was;
  }

  // [[label, kind, explanation]] for a proposal's flags, those needing a look first
  function flagLabels(flags) {
    var order = ['other_grade', 'runners_incomplete', 'changed', 'implausible', 'wind_aided', 'weight_unproven', 'own_record'];
    return order.filter(function (f) { return (flags || []).indexOf(f) !== -1; }).map(function (f) {
      var x = FLAGS[f];
      return [x[0], x[1], x[2], f];
    });
  }

  // the record events for a grade and gender, from config/records/events.json
  function eventsFor(events, grade, gender) {
    return ((((events || {}).grades || {})[String(grade)] || {})[gender] || []).slice();
  }
  function isRelay(events, name) {
    return ((events || {}).events || []).some(function (e) { return e.name === name && e.relay; });
  }

  // the form's values -> [body, null] or [null, what's wrong]
  function claimBody(v, events) {
    var grade = parseInt(v.grade, 10);
    if (!(grade >= 7 && grade <= 14)) { return [null, 'Choose the grade.']; }
    if (v.gender !== 'girls' && v.gender !== 'boys') { return [null, 'Choose girls or boys.']; }
    if (eventsFor(events, grade, v.gender).indexOf(v.event) === -1) { return [null, 'Choose the event.']; }
    var mark = String(v.mark || '').trim();
    if (!/^\d+([.:]\d+)*m?$/.test(mark)) { return [null, 'The result: a time or distance, e.g. 12.41, 1:06.65 or 4.81.']; }
    var wind = String(v.wind || '').trim();
    if (wind && !/^[+-]?\d+(\.\d+)?$/.test(wind)) { return [null, 'The wind: a number like 1.2 or -0.4, or leave it empty.']; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date || '')) { return [null, 'Give the date.']; }
    if (!String(v.meeting || '').trim()) { return [null, 'Give the meeting.']; }
    if (!/^https:\/\/\S+\.\S+/.test(String(v.url || '').trim())) {
      return [null, 'Give the https address of the official results.'];
    }
    var people, team = null;
    if (isRelay(events, v.event)) {
      // the team name and the runners are each optional, but not both
      team = String(v.team || '').trim() || null;
      people = (v.runners || []).map(function (r) {
        return { first_name: String(r.first || '').trim() || null, surname: String(r.surname || '').trim() || null };
      }).filter(function (r) { return r.first_name || r.surname; });
      if (people.some(function (r) { return !r.surname; })) { return [null, 'Give each runner’s surname (and first name, if known).']; }
      if (!team && !people.length) { return [null, 'Give the relay team’s name, its runners, or both.']; }
    } else {
      var first = String(v.first || '').trim(), surname = String(v.surname || '').trim();
      if (!surname) { return [null, 'Give the athlete’s surname (and first name, if known).']; }
      people = [{ first_name: first || null, surname: surname }];
    }
    var body = { grade: grade, gender: v.gender, event: v.event, mark: mark, wind: wind || null, date: v.date,
      meeting: String(v.meeting).trim(), location: String(v.location || '').trim() || null,
      city: String(v.city || '').trim() || null,
      url: String(v.url).trim(), holders: people };
    if (team) { body.team = team; }
    var note = String(v.note || '').replace(/\s+/g, ' ').trim();
    if (note) { body.note = note.slice(0, 600); }
    return [body, null];
  }

  function placeText(x) { return [x.location, x.city].filter(Boolean).join(', '); }
  // the record book's Meeting column: the meeting, then its place, without saying a
  // name twice (a meeting named after its ground, "Rawhiti Domain, Rawhiti Domain")
  function meetingPlace(x) {
    var seen = {};
    return [x.meeting, x.location, x.city].filter(function (w) {
      var k = String(w || '').trim().toLowerCase();
      if (!k || seen[k]) { return false; }
      seen[k] = true;
      return true;
    }).join(', ');
  }

  // the places a claim can choose from: {location: its city, when only one is known}
  function placeChoices(places) {
    var out = {};
    (places || []).forEach(function (p) {
      if (!p.location) { return; }
      if (!(p.location in out)) { out[p.location] = p.city || ''; } else if (out[p.location] !== (p.city || '')) { out[p.location] = ''; }
    });
    return out;
  }

  // the cities for type-ahead on every City box, as "City, Country" ("Invercargill,
  // New Zealand"): those in the book and on the results sources (places and meetings).
  // A city saved without its country ("Invercargill", from the old book) takes the
  // country it has elsewhere, or New Zealand. Each once, in alphabetical order
  // (macrons and capitals ignored).
  function cityChoices(places, meetings) {
    var full = {}, bare = {};
    (places || []).concat(meetings || []).forEach(function (p) {
      var c = String((p && p.city) || '').trim().replace(/\s*,\s*/g, ', ');
      if (!c) { return; }
      if (c.indexOf(',') > 0) { full[c.toLowerCase()] = full[c.toLowerCase()] || c; } else { bare[c] = true; }
    });
    var abc = new Intl.Collator('en', { sensitivity: 'base' });
    Object.keys(bare).forEach(function (c) {
      var known = Object.keys(full).some(function (k) { return abc.compare(k.split(', ')[0], c) === 0; });
      if (!known) { full[(c + ', New Zealand').toLowerCase()] = c + ', New Zealand'; }
    });
    return Object.keys(full).map(function (k) { return full[k]; }).sort(abc.compare);
  }

  // the meetings a claim can choose from, most recent first, as the list shows them
  // ("Interclub — 30 January 2021 (Ngā Puna Wai, Christchurch)"): {label: meeting}
  function meetingChoices(meetings) {
    var out = {};
    (meetings || []).slice().sort(function (a, b) {
      return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
    }).forEach(function (m) {
      var label = m.name + ' — ' + prettyDate(m.date) + (placeText(m) ? ' (' + placeText(m) + ')' : '');
      if (!out[label]) { out[label] = m; }
    });
    return out;
  }

  // a holder as initial and surname, lower case, to compare ("a surname")
  function initialKey(h) {
    if (!h) { return ''; }
    var surname = h.surname, first = h.first_name;
    var words = String(h.recorded || '').trim().split(/\s+/);
    if (!surname) {
      if (words.length < 2) { return ''; }
      surname = words.slice(1).join(' ');
    }
    // no first name yet: the initial the club recorded ("A Surname")
    if (!first && words.length > 1) { first = words[0]; }
    return ((first || '').charAt(0) + ' ' + surname).toLowerCase();
  }
  function markValue(m) {
    var s = String(m || '').toLowerCase().replace(/m$/, '').trim();
    if (/^\d+\.\d+\.\d+$/.test(s)) { s = s.replace('.', ':'); }
    var parts = s.split(':'), v = 0;
    for (var i = 0; i < parts.length; i += 1) { if (!/^\d+(\.\d+)?$/.test(parts[i])) { return null; } v = v * 60 + Number(parts[i]); }
    return v;
  }
  // a proposal that looks like the current record itself: the same mark by the same
  // athlete within three days (a date out by a day or two in the book or the results).
  // Returns how many days apart, or null.
  function sameAsRecord(p) {
    var me = initialKey((p.holders || [])[0]);
    var mine = markValue(p.mark);
    if (!me || mine === null) { return null; }
    var best = null;
    (p.record || []).forEach(function (r) {
      var v = markValue(r.mark);
      if (v === null || Math.abs(v - mine) > 1e-9) { return; }
      if (!(r.holders || []).some(function (h) { return initialKey(h) === me; })) { return; }
      var days = Math.round(Math.abs(Date.parse(r.date) - Date.parse(p.date)) / 864e5);
      if (days <= 3 && (best === null || days < best)) { best = days; }
    });
    return best;
  }

  // dragging a proposal onto a record: the note proposed for the change (the administrator
  // can change it, but not leave it empty)
  function replaceNote(p, r) {
    return 'Replaced with the ' + (p.origin === 'claim' ? 'claimed' : 'collected') + ' result of ' + prettyDate(p.date) +
      ' (' + [p.mark, p.meeting].filter(Boolean).join(', ') + '): the same performance' +
      (r.date !== p.date ? ', dated ' + prettyDate(r.date) + ' in the book' : '') + '.';
  }
  // and what the record would become: {rows: [[what, now, becomes]] for each detail that
  // changes, sameAthlete: whether the book's holder looks like the proposal's athlete}
  function replaceChanges(p, r) {
    var same = (r.holders || []).some(function (h) {
      var k = initialKey(h);
      return k && (p.holders || []).some(function (m) { return initialKey(m) === k; });
    });
    var wind = function (w) { return w == null ? '' : (w > 0 ? '+' : '') + w + ' m/s'; };
    var rows = [
      ['Result', r.mark, p.mark],
      ['Held by', whoHolds(r), whoHolds(p)],
      ['Date', prettyDate(r.date), prettyDate(p.date)],
      ['Meeting', r.meeting, p.meeting],
      ['Place', placeText(r), placeText(p)],
      ['Wind', wind(r.wind), wind(p.wind)],
      ['Evidence', r.url || '', (p.evidence && p.evidence.url) || '']
    ];
    return { rows: rows.filter(function (x) { return String(x[1] || '') !== String(x[2] || ''); }), sameAthlete: same };
  }

  /* The wind-adjusted estimate the athlete pages show (wind-adjust.js, W): what a sprint,
     hurdles or long or triple jump mark might have been with no wind. A guide only.
     The record event's name ("80m Hurdle") is looked up as the results name it
     ("80m Hurdles"). Returns "wind adjusted ≈ 15.53", "… (rough)", or ''. */
  function windWords(W, events, event, mark, wind) {
    if (!W || typeof wind !== 'number') { return ''; }
    var ev = ((events || {}).events || []).filter(function (e) { return e.name === event; })[0];
    var name = ev && ev.results && ev.results[0];
    var v = markValue(mark);
    if (!name || v === null) { return ''; }
    var e = W.estimate(name, v, wind);
    if (!e || Math.abs(e.value - v) < 1e-9) { return ''; }
    var text;
    if (ev.kind === 'distance') { text = e.value.toFixed(2) + 'm'; }
    else if (e.value >= 60) {
      var s = (e.value % 60).toFixed(2);
      text = Math.floor(e.value / 60) + ':' + (s.length < 5 ? '0' : '') + s;
    } else { text = e.value.toFixed(2); }
    return 'wind adjusted ≈ ' + text + (e.rough ? ' (rough)' : '');
  }

  /* Events in the records page's order (records.js): sprints by distance, hurdles,
     relays, distance, walks, throws (discus, shot put ...), jumps; implements lightest first. */
  var compareEvents = E.compareEvents;   // event-names.js, shared with Records and the season card
  var GENDER = { girls: 0, boys: 1 };
  function genderOrder(p) { return GENDER[p.gender] || 0; }
  function byRecordsPage(a, b) {
    return (a.grade - b.grade) || (genderOrder(a) - genderOrder(b)) || compareEvents(a.event, b.event) ||
      String(a.date).localeCompare(String(b.date));
  }
  function byEvent(a, b) {
    return compareEvents(a.event, b.event) || (a.grade - b.grade) || (genderOrder(a) - genderOrder(b)) ||
      String(a.date).localeCompare(String(b.date));
  }
  // the furthest beyond the record standing on its date first (margin: a fraction of that
  // record, so events compare); an event's first record, with nothing to beat, last
  function byBest(a, b) {
    var m = function (p) { return typeof p.margin === 'number' ? p.margin : -Infinity; };
    var x = m(a), y = m(b);
    return x === y ? 0 : y > x ? 1 : -1;
  }
  function looks(p) { return (p.needs_a_look || []).length ? 0 : 1; }
  var SORTS = {
    page: ['As the records page (grade, girls then boys, event)', null],
    event: ['By event, in track order', byEvent],
    newest: ['Newest first', function (a, b) { return String(b.date).localeCompare(String(a.date)); }],
    oldest: ['Oldest first', function (a, b) { return String(a.date).localeCompare(String(b.date)); }],
    best: ['Best first (furthest beyond the record)', byBest],
    mine: ['Yours to act on first', null],
    look: ['Needs a look first', function (a, b) { return looks(a) - looks(b); }]
  };
  // '2026-11-07' -> '2026/27': a season runs April to March, as the collected results count it
  function seasonOf(date) {
    var m = /^(\d{4})-(\d{2})/.exec(date || '');
    if (!m) { return ''; }
    var start = +m[2] >= 4 ? +m[1] : +m[1] - 1;
    return start + '/' + String((start + 1) % 100).padStart(2, '0');
  }
  // the seasons the proposals come from, newest first
  function seasonsOf(list) {
    var seen = {};
    (list || []).forEach(function (p) { var s = seasonOf(p.date); if (s) { seen[s] = true; } });
    return Object.keys(seen).sort().reverse();
  }

  /* One group at a time, to work through: by grade, by grade and gender, or by event.
     Groups run in the records page's order; each keeps the list's own order inside it.
     Returns [{key, label, items, waiting}]. */
  var GROUPINGS = {
    all: 'All on one page',
    grade: 'One grade at a time',
    gradegender: 'One grade and gender at a time',
    event: 'One event at a time'
  };
  function groupsOf(list, how) {
    var key, label, order;
    if (how === 'grade') {
      key = function (p) { return String(p.grade); };
      label = function (p) { return 'Grade ' + p.grade; };
      order = function (a, b) { return a.grade - b.grade; };
    } else if (how === 'gradegender') {
      key = function (p) { return p.grade + '|' + p.gender; };
      label = function (p) { return 'Grade ' + p.grade + ' ' + p.gender; };
      order = function (a, b) { return (a.grade - b.grade) || (genderOrder(a) - genderOrder(b)); };
    } else if (how === 'event') {
      key = function (p) { return p.event; };
      label = function (p) { return p.event; };
      order = function (a, b) { return compareEvents(a.event, b.event); };
    } else {
      return [{ key: 'all', label: '', items: (list || []).slice(), waiting: 0 }];
    }
    var groups = {}, firsts = [];
    (list || []).forEach(function (p) {
      var k = key(p);
      if (!groups[k]) { groups[k] = { key: k, label: label(p), items: [], waiting: 0 }; firsts.push(p); }
      groups[k].items.push(p);
      if (p.state === 'proposed' || p.state === 'awaiting') { groups[k].waiting += 1; }
    });
    firsts.sort(order);
    return firsts.map(function (p) { return groups[key(p)]; });
  }

  // the proposals in the chosen order; those decided or withdrawn always last
  function sortProposals(list, how, me) {
    var open = function (p) { return p.state === 'proposed' || p.state === 'awaiting' ? 0 : 1; };
    var first = (SORTS[how] || SORTS.page)[1];
    if (how === 'mine') {
      first = function (a, b) {
        var act = function (p) { var s = nextStep(p, me); return s === 'ratify' || s === 'second' ? 0 : 1; };
        return act(a) - act(b);
      };
    }
    return (list || []).slice().sort(function (a, b) {
      return (open(a) - open(b)) || (first ? first(a, b) : 0) || byRecordsPage(a, b);
    });
  }

  // what this committee member does next with a proposal: 'ratify', 'second', 'theirs' or null
  function nextStep(p, me) {
    if (p.state === 'proposed') { return 'ratify'; }
    if (p.state === 'awaiting') { return (p.first || {}).by === me ? 'theirs' : 'second'; }
    return null;
  }

  // ------------------------------------------------------------ the page

  function start(win) {
    var doc = win.document, N = win.NCAN;
    var $ = function (id) { return doc.getElementById(id); };
    var data = null, who = null, book = [], whole = [];

    function el(tag, cls, words) {
      var e = doc.createElement(tag);
      if (cls) { e.className = cls; }
      if (words !== undefined && words !== null) { e.textContent = words; }
      return e;
    }
    function button(words, cls, onClick) {
      var b = el('button', cls || 'btn btn--ghost btn--sm', words);
      b.type = 'button';
      b.addEventListener('click', function () { onClick(b); });
      return b;
    }
    function field(labelText, input, cls) {
      var p = el('p', cls || 'field');
      var l = el('label', null, labelText);
      l.htmlFor = input.id;
      p.appendChild(l);
      p.appendChild(input);
      return p;
    }
    function input(id, type, extra) {
      var i = el('input');
      i.id = id;
      i.type = type || 'text';
      Object.keys(extra || {}).forEach(function (k) { i.setAttribute(k, extra[k]); });
      return i;
    }
    // `box`, when given, is locked with a spinner while the API works (form-lock.js),
    // in place of the 'Saving…' words
    function send(path, body, said, then, box) {
      var lock = function (on) { if (box && win.FormLock) { win.FormLock.lock(box, on); } };
      if (box && win.FormLock) { said.textContent = ''; lock(true); } else { said.textContent = 'Saving…'; }
      return N.send(path, body).then(function (r) {
        lock(false);
        if (r.status >= 400) { said.textContent = (r.body && r.body.error) || 'That didn’t work (' + r.status + ').'; return; }
        said.textContent = '';
        if (then) { then(r.body); }
      }, function (e) { lock(false); said.textContent = e.message || 'The club’s server couldn’t be reached.'; });
    }
    var committee = function () { return data && data.can_ratify; };
    var canEdit = function () { return !!(data && data.can_edit); };
    // a proposal a club administrator can ratify alone: one from before this season
    var earlier = function (p) {
      return !!(data && data.can_ratify_alone && data.season_start && String(p.date) < data.season_start);
    };

    /* Deleting a record (current or earlier; a club administrator): a reason and a tick to
       say they mean it before the button works. Returns [the Delete button, its panel]. */
    function deletePanel(r, idPrefix, box, then) {
      var what = 'grade ' + r.grade + ' ' + r.gender + ' ' + r.event + ' ' + (r.mark || '') + (whoHolds(r) ? ' (' + whoHolds(r) + ')' : '');
      var del = el('div', 'rec-delete');
      del.hidden = true;
      del.appendChild(el('p', 'rec-delete__warn', r.until
        ? 'Delete the earlier ' + what + ' record from the record book? It comes out of this history and off the athlete’s ' +
          'page. Any record it replaced stands until the next one that beats it, and the proposal it came from is declined. ' +
          'The deletion is kept in the log, and Undo under Changes and undo brings the book back.'
        : 'Delete the ' + what + ' record from the record book? It comes off the public ' +
          'records page within five minutes. Any record it replaced stands again, and the proposal it came from is declined. ' +
          'The deletion is kept in the log, and Undo below brings the book back.'));
      var delWhy = input(idPrefix + '-delwhy-' + r.id, 'text', { maxlength: '300' });
      del.appendChild(field('Why it’s deleted (kept in the log)', delWhy, 'field field--grow'));
      var sure = input(idPrefix + '-sure-' + r.id, 'checkbox');
      var sureL = el('label', 'rec-check');
      sureL.appendChild(sure);
      sureL.appendChild(doc.createTextNode(' Yes, delete this record.'));
      del.appendChild(sureL);
      var delSaid = el('p', 'access-status');
      delSaid.setAttribute('role', 'status');
      var go = button('Delete the record', 'btn btn--sm btn--danger', function () {
        send('/records/' + r.id, { delete: true, confirm: r.id, why: delWhy.value }, delSaid, function () { (then || load)(); }, box);
      });
      var ready = function () { go.disabled = !(sure.checked && delWhy.value.trim()); };
      sure.addEventListener('change', ready);
      delWhy.addEventListener('input', ready);
      ready();
      del.appendChild(go);
      // Cancel closes the delete panel and forgets the reason and the tick
      del.appendChild(button('Cancel', 'btn btn--ghost btn--sm', function () {
        del.hidden = true;
        delWhy.value = '';
        sure.checked = false;
        delSaid.textContent = '';
        ready();
        delOpen.setAttribute('aria-expanded', 'false');
        delOpen.focus();
      }));
      del.appendChild(delSaid);
      var delOpen = button('Delete', 'btn btn--danger btn--sm rec-delete__open', function () {
        del.hidden = false;
        delOpen.setAttribute('aria-expanded', 'true');
        delWhy.focus();
      });
      delOpen.setAttribute('aria-label', 'Delete this record');
      delOpen.setAttribute('aria-expanded', 'false');
      return [delOpen, del];
    }

    /* Add a note on a record (current or earlier) without changing it: anyone on staff. The
       note is kept in the log and shows with the record's notes; the book gets no new
       version. Returns [the button, the row it opens]. */
    function recordNote(r, idPrefix, then) {
      var row = el('div', 'share-row__why rec-note-row');
      row.hidden = true;
      var text = input(idPrefix + '-' + r.id, 'text', { maxlength: '600' });
      row.appendChild(field('A note on this record (kept in the log)', text, 'field field--grow'));
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      var add = button('Add the note', 'btn btn--sm', function () {
        if (!text.value.trim()) { said.textContent = 'Write the note first.'; text.focus(); return; }
        send('/records/' + r.id + '/note', { text: text.value }, said, function () {
          text.value = '';
          if (then) { then(); }
        }, row);
      });
      row.appendChild(add);
      row.appendChild(said);
      var open = button('Add a note', null, function () {
        row.hidden = !row.hidden;
        open.setAttribute('aria-expanded', String(!row.hidden));
        if (!row.hidden) { text.focus(); }
      });
      open.setAttribute('aria-expanded', 'false');
      return [open, row];
    }

    function actions(p, flags, after) {
      var box = el('div', 'rec-acts');
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      var row = el('div', 'share-row__acts');
      box.appendChild(row);
      // notes: anyone on staff
      var noteRow = el('div', 'share-row__why');
      noteRow.hidden = true;
      var note = input('note-' + p.id, 'text', { maxlength: '600' });
      noteRow.appendChild(field('A note for the committee', note, 'rec-why'));
      noteRow.appendChild(button('Add the note', 'btn btn--sm', function () {
        send('/records/claims/' + p.id + '/note', { text: note.value }, said, after);
      }));
      row.appendChild(button('Add a note', null, function () { noteRow.hidden = !noteRow.hidden; if (!noteRow.hidden) { note.focus(); } }));
      if (committee()) {
        var step = nextStep(p, who.email);
        // what the committee confirms first: wind, weight, or a look
        var checks = [];
        function tick(id, words) {
          var c = input('chk-' + id + '-' + p.id, 'checkbox');
          var l = el('label', 'rec-check');
          l.appendChild(c);
          l.appendChild(doc.createTextNode(' ' + words));
          checks.push([id, c]);
          return l;
        }
        var confirm = el('div', 'rec-confirm');
        flags.forEach(function (f) {
          if (f[3] === 'weight_unproven') { confirm.appendChild(tick('weight_unproven', 'We accept it without evidence of the weight thrown.')); }
        });
        if ((p.needs_a_look || []).length) { confirm.appendChild(tick('anyway', 'We’ve looked at what needed a look.')); }
        function body(extra) {
          var b = extra || {};
          checks.forEach(function (c) { b[c[0]] = c[1].checked; });
          return b;
        }
        if (checks.length) { box.insertBefore(confirm, row); }
        // wind-assisted: never eligible (the committee, December 2026), so only Decline
        var windyP = flags.some(function (f) { return f[3] === 'wind_aided'; });
        if (windyP) { step = null; }
        // Add a note first, then Ratify (or Second it)
        if (step === 'ratify' || step === 'second') {
          row.appendChild(button(step === 'ratify' ? 'Ratify' : 'Second it', 'btn btn--sm', function () {
            send('/records/claims/' + p.id + '/ratify', body(), said, after);
          }));
        } else if (step === 'theirs') {
          box.insertBefore(el('p', 'mem-help', 'You ratified this: a different committee member needs to second it.'), row);
        }
        // a club administrator ratifies a record from an earlier season alone
        if (step && earlier(p)) {
          var alone = button('Ratify alone (earlier season)', step === 'theirs' ? 'btn btn--sm' : null, function () {
            send('/records/claims/' + p.id + '/ratify', body({ alone: true }), said, after);
          });
          row.appendChild(alone);
        }
        var aloneRow = el('div', 'share-row__why');
        aloneRow.hidden = true;
        var when = input('met-' + p.id, 'date');
        aloneRow.appendChild(field('The committee meeting where it was agreed and minuted', when, 'rec-why'));
        aloneRow.appendChild(button('Ratify it', 'btn btn--sm', function () {
          send('/records/claims/' + p.id + '/ratify', body({ meeting_date: when.value }), said, after);
        }));
        if (!windyP) { row.appendChild(button('Ratify at a committee meeting', null, function () { aloneRow.hidden = !aloneRow.hidden; })); }
        var whyRow = el('div', 'share-row__why');
        whyRow.hidden = true;
        var why = input('why-' + p.id, 'text', { maxlength: '300' });
        whyRow.appendChild(field('Why it’s declined', why, 'rec-why'));
        whyRow.appendChild(button('Decline it', 'btn btn--sm', function () {
          send('/records/claims/' + p.id + '/decline', { why: why.value }, said, after);
        }));
        row.appendChild(button('Decline', null, function () { whyRow.hidden = !whyRow.hidden; if (!whyRow.hidden) { why.focus(); } }));
        box.appendChild(aloneRow);
        box.appendChild(whyRow);
      }
      box.appendChild(noteRow);
      box.appendChild(said);
      return box;
    }

    // what the collected results changed in records already in the book, each with buttons to open it
    function drawChanged() {
      var ch = $('rec-changed');
      ch.textContent = '';
      (data.changed || []).forEach(function (c) {
        var r = (whole || []).filter(function (x) { return x.id === c.record; })[0];
        var box = el('div', 'rec-flag rec-flag--look rec-changed__item');
        box.appendChild(el('p', null, changedText(c, r, canEdit())));
        if (r) {
          var row = el('div', 'rec-changed__act');
          if (canEdit()) {
            row.appendChild(button('Edit this record', 'btn btn--sm', function (b) { editDialog(r, b); }));
          }
          var hb = button('History', null, function () { timeline(r, hb); });
          hb.setAttribute('aria-haspopup', 'dialog');
          row.appendChild(hb);
          box.appendChild(row);
        }
        ch.appendChild(box);
      });
    }
    // the proposals waiting for the committee, counted by grade, gender and event
    var isOpen = function (p) { return p.state === 'proposed' || p.state === 'awaiting'; };
    var keyOf = function (x) { return x.grade + '|' + x.gender + '|' + x.event; };
    // the proposals shown: wind-assisted ones waiting only with their box ticked
    function shownProposals() {
      var box = $('rec-book-windyprop');
      return proposalsShown(data.proposals, !!(box && box.checked));
    }
    function windyWaiting() { return (data.proposals || []).filter(windyHidden); }
    function waitingBy() {
      var n = {};
      shownProposals().filter(isOpen).forEach(function (p) { n[keyOf(p)] = (n[keyOf(p)] || 0) + 1; });
      return n;
    }
    // "N waiting": shows only the events with proposals waiting, or everything again
    function showWaiting(on) {
      $('rec-book-waiting').checked = on;
      bookPage = 0;
      drawBook();
    }

    // the claim form: grade and gender choose the events
    function setUpClaim() {
      var f = $('rec-claim');
      function fillEvents() {
        var sel = $('claim-event');
        var was = sel.value;
        sel.textContent = '';
        sel.appendChild(el('option', null, 'Choose…')).value = '';
        eventsFor(data.events, $('claim-grade').value, $('claim-gender').value).forEach(function (e) {
          var o = el('option', null, e);
          o.value = e;
          sel.appendChild(o);
        });
        sel.value = was;
        var relay = isRelay(data.events, sel.value);
        $('claim-person').hidden = relay;
        $('claim-relay').hidden = !relay;
        lookUp();
      }
      // a relay at an AthleticLIVE meeting: the club's teams in it, read from AthleticLIVE,
      // to fill in the time, team name and runners with one click (all still changeable)
      var asked = '';
      function lookUp() {
        var v = { url: $('claim-url').value.trim(), date: $('claim-date').value, grade: $('claim-grade').value,
          gender: $('claim-gender').value, event: $('claim-event').value };
        var box = $('claim-found'), said = $('claim-found-said'), list = $('claim-found-list');
        var can = isRelay(data.events, v.event) && /^https:\/\/[^\/\s]+\/meets\/\d+/.test(v.url) &&
          /^\d{4}-\d{2}-\d{2}$/.test(v.date) && v.grade && v.gender;
        var q = can ? Object.keys(v).map(function (k) { return k + '=' + encodeURIComponent(v[k]); }).join('&') : '';
        if (q === asked) { return; }
        asked = q;
        list.textContent = '';
        box.hidden = !can;
        if (!can) { return; }
        said.textContent = 'Looking for the club’s teams in this relay on AthleticLIVE…';
        N.get('/records/claim-marks?' + q).then(function (r) {
          if (asked !== q) { return; }
          var found = (r && r.marks) || [];
          said.textContent = found.length
            ? 'The club’s teams in this relay on AthleticLIVE. Choose one to fill in its time, team and runners:'
            : (r && r.error) || 'AthleticLIVE has no North Canterbury team in this relay on that day. Type it in below.';
          found.forEach(function (m) {
            var b = el('button', 'btn btn--ghost btn--sm rec-found__pick',
              m.mark + ' · ' + m.team + (m.holders.length ? ': ' + m.holders.map(function (h) {
                return [h.first_name, h.surname].filter(Boolean).join(' ');
              }).join(', ') : ''));
            b.type = 'button';
            b.addEventListener('click', function () {
              $('claim-mark').value = m.mark;
              $('claim-wind').value = '';
              $('claim-team').value = m.team || '';
              [1, 2, 3, 4].forEach(function (n) {
                var h = m.holders[n - 1] || {};
                $('claim-leg' + n + '-first').value = h.first_name || '';
                $('claim-leg' + n + '-surname').value = h.surname || '';
              });
              if (m.source) { $('claim-url').value = m.source; asked = q.replace(/url=[^&]*/, 'url=' + encodeURIComponent(m.source)); }
              said.textContent = 'Filled in from ' + m.team + '’s result. Check it, change anything that differs, then claim it.';
            });
            list.appendChild(b);
          });
        }, function (e) {
          if (asked !== q) { return; }
          said.textContent = ((e && e.message) || 'AthleticLIVE couldn’t be read.') + ' Type the result in below.';
        });
      }
      ['claim-grade', 'claim-gender', 'claim-event'].forEach(function (id) { $(id).addEventListener('change', fillEvents); });
      ['claim-url', 'claim-date'].forEach(function (id) { $(id).addEventListener('change', lookUp); });
      fillEvents();
      // a place we know: choosing a location fills in its city (when it has only one)
      var spots = placeChoices(data.places);
      var plist = $('claim-places');
      plist.textContent = '';
      Object.keys(spots).sort().forEach(function (loc) {
        var o = el('option');
        o.value = loc;
        plist.appendChild(o);
      });
      $('claim-location').addEventListener('change', function () {
        var city = spots[$('claim-location').value.trim()];
        if (city && !$('claim-city').value.trim()) { $('claim-city').value = city; }
      });
      // a meeting we know: choosing it fills in its date, place and results link (all
      // still changeable); a meeting typed in is just kept as text on the claim
      var choices = meetingChoices(data.meetings);
      var list = $('claim-meetings');
      list.textContent = '';
      Object.keys(choices).forEach(function (label) {
        var o = el('option');
        o.value = label;
        list.appendChild(o);
      });
      $('claim-meeting').addEventListener('input', function () {
        var m = choices[$('claim-meeting').value];
        if (!m) { $('claim-known').textContent = ''; return; }
        $('claim-meeting').value = m.name;
        $('claim-date').value = m.date || '';
        $('claim-location').value = m.location || '';
        $('claim-city').value = m.city || '';
        $('claim-url').value = m.url || '';
        lookUp();
        $('claim-known').textContent = m.from === 'results'
          ? 'From Results sources: filled in its date, place and results link. Its records are proposed after each ' +
            'collect, so only a relay from it is claimed here.'
          : 'From the record book: filled in its date, place and results link. Change any that differ.';
      });
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var v = {};
        ['grade', 'gender', 'event', 'mark', 'wind', 'date', 'meeting', 'location', 'city', 'url', 'first', 'surname', 'team', 'note']
          .forEach(function (k) { v[k] = $('claim-' + k).value; });
        v.runners = [1, 2, 3, 4].map(function (n) {
          return { first: $('claim-leg' + n + '-first').value, surname: $('claim-leg' + n + '-surname').value };
        });
        var got = claimBody(v, data.events);
        if (!got[0]) { $('claim-status').textContent = got[1]; return; }
        send('/records/claims', got[0], $('claim-status'), function () {
          f.reset();
          fillEvents();
          $('claim-status').textContent = 'Claimed: it’s waiting for the committee in its event’s History (the clock) in the record book above.';
          load();
        });
      });
    }

    // the record book: everyone here sees it and each record's history; administrators
    // edit a record, rename places, choose how names show, and undo
    // waitingFirst: events with proposals waiting sort to the top (the button in the yellow bar): the table opens in grade order
    var bookSort = { key: 'grade', dir: 1, waitingFirst: false }, bookPage = 0;
    // how many records a page shows: the number box, kept on this device
    function bookPer() {
      var n = Math.round(Number($('rec-book-per').value));
      return n >= 1 ? Math.min(n, 1000) : 25;
    }
    var byText = function (f) {
      return function (a, b) { return String(f(a) || '').localeCompare(String(f(b) || ''), 'en', { sensitivity: 'base', numeric: true }); };
    };
    var BOOK_COLS = [
      { key: 'grade', head: 'Grade', cmp: function (a, b) { return a.grade - b.grade; }, cell: function (r) { return String(r.grade); } },
      { key: 'gender', head: 'Girls or boys', cmp: function (a, b) { return genderOrder(a) - genderOrder(b); },
        cell: function (r) { return r.gender === 'girls' ? 'Girls' : r.gender === 'boys' ? 'Boys' : r.gender; } },
      { key: 'event', head: 'Event', cmp: function (a, b) { return compareEvents(a.event, b.event); }, cell: function (r) { return r.event; } },
      { key: 'mark', head: 'Result', cmp: function (a, b) { return (parseFloat(a.mark) || 0) - (parseFloat(b.mark) || 0); },
        cell: function (r) { return markCell(r); } },
      { key: 'holders', head: 'Held by', cmp: byText(whoHolds), cell: function (r) { return holdersCell(r); } },
      { key: 'date', head: 'Date', cmp: byText(function (r) { return r.date; }), cell: function (r) { return prettyDate(r.date); }, dir: -1 },
      { key: 'meeting', head: 'Meeting', cmp: byText(function (r) { return r.meeting; }),
        cell: meetingPlace }
    ];
    // the mark, linked to its evidence when the club holds one, with the wind when recorded
    // the holders, each linked to their athlete page where they're linked to one
    function holdersCell(r) {
      var pages = (data && data.pages) || {};
      var page = function (h) { return h.athlete && pages[String(h.athlete)]; };
      if (!(r.holders || []).some(function (h) { var p = page(h); return p && p.address; })) { return whoHolds(r); }
      var span = el('span');
      if (r.team) { span.appendChild(doc.createTextNode(r.team + ((r.holders || []).length ? ': ' : ''))); }
      r.holders.forEach(function (h, i) {
        if (i) { span.appendChild(doc.createTextNode(', ')); }
        var p = page(h);
        if (p && p.address) {
          var a = el('a', null, holderName(h));
          a.href = '/athlete/#/' + p.address;
          a.title = 'Athlete page: ' + (p.name || holderName(h));
          span.appendChild(a);
        } else {
          span.appendChild(doc.createTextNode(holderName(h)));
        }
      });
      return span;
    }
    function markCell(r) {
      var span = el('span', 'rec-mark');
      var mark = r.mark || r.performance || '';
      if (r.none) { span.appendChild(el('span', 'rec-mark__none', 'No record yet')); return span; }
      var tied = tiesOf(r);
      if (r.url) {
        var a = el('a', null, mark);
        a.href = r.url;
        a.target = '_blank';
        a.rel = 'noopener';
        a.title = 'The evidence (opens in a new tab)';
        span.appendChild(a);
      } else {
        span.appendChild(doc.createTextNode(mark));
      }
      var w = windText(r.wind);
      if (w) { span.appendChild(el('span', 'rec-mark__wind', ' ' + w)); }
      if (windAssisted(r)) {
        var wa = el('span', 'rec-mark__tie rec-mark__windy', 'Wind-assisted');
        wa.title = 'Wind-assisted: a following wind over +2.0 m/s';
        span.appendChild(wa);
      }
      // a tie: beside the mark, above the evidence chips
      if (tied > 1) {
        var tie = el('span', 'rec-mark__tie', 'Tie');
        tie.title = 'A tie: ' + tied + ' athletes hold this record';
        span.appendChild(doc.createTextNode(' '));
        span.appendChild(tie);
      }
      // the club's copy and any other evidence: small chips on a line of their own under the mark
      var evs = el('span', 'rec-mark__ev');
      var chip = function (href, words, title, copy) {
        var c = el('a', 'rec-ev-chip' + (copy ? ' rec-ev-chip--copy' : ''));
        c.href = href;
        c.target = '_blank';
        c.rel = 'noopener';
        c.title = title;
        c.setAttribute('aria-label', title + ' (opens in a new tab)');
        if (copy) {
          c.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 4h18v4H3z"/>' +
            '<path d="M5 8v12h14V8"/><path d="M10 12h4"/></svg>';
        }
        c.appendChild(doc.createTextNode(words));
        evs.appendChild(c);
      };
      if (r.copy && r.copy.url) {
        var served = r.serve_copy || (data && data.evidence && data.evidence.serve === 'copies');
        chip(r.copy.url, 'Club copy', 'The club’s copy of the evidence, kept ' + prettyDate(String(r.copy.at || '').slice(0, 10)) +
          (served ? '. The records page links to it' : ''), true);
      }
      (r.more || []).forEach(function (m, i) {
        chip(m.url, 'Link ' + (i + 2), 'Other evidence for this record, link ' + (i + 2), false);
      });
      if (evs.firstChild) { span.appendChild(evs); }
      return span;
    }
    // how many hold a current record jointly (1 when it isn't a tie, 0 for a past record)
    function tiesOf(r) {
      if (r.until || r.none) { return 0; }
      return book.filter(function (x) { return keyOf(x) === keyOf(r); }).length;
    }
    // the bar above the table: how many proposals wait, and a button to show just those events
    function drawWaitingBar(open, events, mine, only) {
      var bar = $('rec-waiting');
      bar.textContent = '';
      bar.classList.toggle('is-none', !open);
      var p = el('p', 'rec-waiting__words');
      if (!open) {
        p.textContent = 'No proposed records wait for the committee.';
      } else {
        p.appendChild(el('b', null, plural(open, 'proposed record waits', 'proposed records wait') + ' for the committee'));
        p.appendChild(doc.createTextNode(' in ' + plural(events, 'event', 'events') +
          (committee() ? ', ' + mine + ' for you to act on' : '') +
          (bookSort.waitingFirst ? '. They’re at the top of the table, shaded, with the number on their History button.'
            : '. They’re shaded, with the number on their History button.')));
      }
      if (data.results_start) {
        p.appendChild(doc.createTextNode(' Proposals come from the results collected since ' + prettyDate(data.results_start) +
          '; anything older, and relays, are claimed below.'));
      }
      var windy = $('rec-book-windyprop').checked ? 0 : windyWaiting().length;
      if (windy) {
        p.appendChild(doc.createTextNode(' ' + plural(windy, 'wind-assisted result is', 'wind-assisted results are') +
          ' hidden, since only wind-legal results are eligible for records.'));
      }
      bar.appendChild(p);
      if (open) {
        bar.appendChild(button(only ? 'Show the whole record book' : 'Show only these ' + plural(events, 'event', 'events'),
          'btn btn--sm', function () { showWaiting(!only); }));
        if (!bookSort.waitingFirst && !only) {
          bar.appendChild(button('Put them at the top', 'btn btn--ghost btn--sm', function () {
            bookSort.waitingFirst = true; bookPage = 0; drawBook();
          }));
        }
      }
    }
    function fillCell(td, v) {
      if (v && v.nodeType) { td.appendChild(v); } else { td.textContent = v; }
    }
    // paging a table brings the top of that table into view, not the top of its section
    function toTable(id) {
      var box = $(id);
      if (!box) { return; }
      var t = box.classList.contains('table-wrap') ? box : (box.querySelector('.table-wrap') || box);
      if (t.scrollIntoView) { t.scrollIntoView({ block: 'start' }); }
    }
    // a pager under a table: First and Previous on the left, where we are in the middle, Next and
    // Last on the right. words: [first, previous, next, last], e.g. newest/newer/older/oldest
    function pagerBar(page, pages, where, go, words) {
      words = words || ['First', 'Previous', 'Next', 'Last'];
      var bar = el('div', 'rec-pager rec-pager--end');
      var side = function (cls) { return el('div', 'rec-pager__side ' + cls); };
      var left = side('rec-pager__side--start'), right = side('rec-pager__side--end');
      var b = function (text, label, to, off) {
        var btn = button(text, 'btn btn--ghost btn--sm', function () { go(to); });
        btn.setAttribute('aria-label', label);
        btn.disabled = off;
        return btn;
      };
      left.appendChild(b('« ' + words[0], words[0] + ' page', 0, page === 0));
      left.appendChild(b('← ' + words[1], words[1] + ' page', page - 1, page === 0));
      right.appendChild(b(words[2] + ' →', words[2] + ' page', page + 1, page === pages - 1));
      right.appendChild(b(words[3] + ' »', words[3] + ' page', pages - 1, page === pages - 1));
      bar.appendChild(left);
      bar.appendChild(el('p', 'rec-pager__where', where));
      bar.appendChild(right);
      return bar;
    }

    // a filter box's count beside it; with none to show, the box is unticked and hidden
    function filterCount(id, n) {
      var box = $(id), count = $(id + '-n');
      if (count) { count.textContent = ' (' + n + ')'; }
      if (!n) { box.checked = false; }
      box.closest('p').hidden = !n;
    }

    function drawBook() {
      var wrap = $('rec-book-list');
      wrap.textContent = '';
      var q = $('rec-book-find').value.trim().toLowerCase();
      var waiting = waitingBy();
      // each filter box shows how many it would show, and is hidden (and unticked) when that's none
      filterCount('rec-book-windyprop', windyWaiting().length);
      filterCount('rec-book-waiting', Object.keys(waiting).length);
      filterCount('rec-book-windy', book.filter(windAssisted).length);
      filterCount('rec-book-nowind', book.filter(function (r) { return windMissing(data.events, r); }).length);
      filterCount('rec-book-noev', book.filter(function (r) { return !r.url; }).length);
      var onlyWaiting = $('rec-book-waiting').checked, onlyWindy = $('rec-book-windy').checked, onlyNoWind = $('rec-book-nowind').checked, onlyNoEv = $('rec-book-noev').checked;
      var onlyUnlinked = canEdit() && $('rec-book-unlinked').checked, unlinked = onlyUnlinked ? unlinkedRecords() : {};
      var have = {};
      book.forEach(function (r) { have[keyOf(r)] = true; });
      var rows = book.slice();
      shownProposals().filter(isOpen).forEach(function (p) {
        if (have[keyOf(p)]) { return; }
        have[keyOf(p)] = true;
        rows.push({ grade: p.grade, gender: p.gender, event: p.event, holders: [], mark: '', none: true });
      });
      var events = Object.keys(waiting).length, open = 0;
      Object.keys(waiting).forEach(function (k) { open += waiting[k]; });
      var mine = committee() ? shownProposals().filter(function (p) {
        var st = isOpen(p) && nextStep(p, who.email); return st === 'ratify' || st === 'second';
      }).length : 0;
      drawWaitingBar(open, events, mine, onlyWaiting);
      var shown = rows.filter(function (r) {
        if (onlyWaiting && !waiting[keyOf(r)]) { return false; }
        if (onlyWindy && !windAssisted(r)) { return false; }
        if (onlyNoWind && (r.none || !windMissing(data.events, r))) { return false; }
        if (onlyNoEv && (r.none || r.url)) { return false; }
        if (onlyUnlinked && (r.none || !unlinked[r.id])) { return false; }
        return !q || [r.event, 'grade ' + r.grade, r.gender, whoHolds(r), r.date, prettyDate(r.date), slashDates(r.date), r.meeting]
          .join(' ').toLowerCase().indexOf(q) !== -1;
      });
      // 'waiting': by how many proposals wait in each event (the badge in the last heading)
      var col = bookSort.key === 'waiting'
        ? { cmp: function (a, b) { return (waiting[keyOf(a)] || 0) - (waiting[keyOf(b)] || 0); } }
        : BOOK_COLS.filter(function (c) { return c.key === bookSort.key; })[0] || BOOK_COLS[1];
      shown.sort(function (a, b) {
        return (bookSort.waitingFirst ? (waiting[keyOf(b)] ? 1 : 0) - (waiting[keyOf(a)] ? 1 : 0) : 0) ||
          col.cmp(a, b) * bookSort.dir || byRecordsPage(a, b);
      });
      // a tie (two or more current records in one event) stays together, where its first one sorts,
      // when sorted by grade, girls or boys, event or proposals. Sorted by result, holder, date or
      // meeting, every record takes its own place (each still says Tie), so dates run in order.
      var keepTies = ['grade', 'gender', 'event', 'waiting'].indexOf(bookSort.key) !== -1 || !bookSort.key;
      var tieAt = {}, grouped = [];
      shown.forEach(function (r) {
        r.tiePos = '';
        if (!keepTies || r.none || tiesOf(r) < 2) { grouped.push(r); return; }
        var k = keyOf(r);
        if (!tieAt[k]) { tieAt[k] = []; grouped.push(tieAt[k]); }
        tieAt[k].push(r);
      });
      shown = [];
      grouped.forEach(function (g) {
        if (!Array.isArray(g)) { shown.push(g); return; }
        g.forEach(function (r, i) { r.tiePos = g.length < 2 ? '' : i === 0 ? 'first' : i === g.length - 1 ? 'last' : 'mid'; shown.push(r); });
      });
      $('rec-book-sum').textContent = (q || onlyWaiting || onlyWindy || onlyNoWind || onlyNoEv || onlyUnlinked ? shown.length + ' of ' + plural(rows.length, 'row', 'rows') + ' shown.'
        : plural(book.length, 'record', 'records') + '.') +
        ' Choose History (the clock) for a record’s timeline, where the committee acts on its proposals' +
        (canEdit() ? '. Double-click a record to edit it.' : '.');
      if (!shown.length) { wrap.appendChild(el('p', 'rec-book-table__none', q ? 'No records match “' + $('rec-book-find').value.trim() + '”' + (onlyWaiting || onlyWindy || onlyNoWind || onlyNoEv || onlyUnlinked ? ' with the boxes ticked' : '') + '. Check the spelling, or clear the box to see them all.' : 'No records match the boxes ticked.')); return; }
      var per = bookPer(), pages = Math.ceil(shown.length / per);
      bookPage = Math.max(0, Math.min(bookPage, pages - 1));
      var from = bookPage * per, all = shown.length;
      shown = shown.slice(from, from + per);
      var table = el('table', 'schedule');
      table.setAttribute('aria-label', 'The record book');
      var head = el('tr');
      BOOK_COLS.forEach(function (c) {
        var th = el('th');
        th.scope = 'col';
        var on = c.key === bookSort.key;
        if (on) { th.setAttribute('aria-sort', bookSort.dir > 0 ? 'ascending' : 'descending'); }
        var sb = el('button', 'ath-sort' + (on ? ' is-active' : ''), c.head);
        sb.type = 'button';
        sb.appendChild(el('span', 'ath-sort__arrow', on ? (bookSort.dir > 0 ? '▲' : '▼') : '↕'));
        sb.addEventListener('click', function () {
          if (on && !bookSort.waitingFirst) { bookSort.dir = -bookSort.dir; } else if (!on) { bookSort.key = c.key; bookSort.dir = c.dir || 1; }
          bookSort.waitingFirst = false;
          bookPage = 0;
          drawBook();
          var again = wrap.querySelector('.ath-sort.is-active');
          if (again) { again.focus(); }
        });
        th.appendChild(sb);
        head.appendChild(th);
      });
      var last = el('th', 'rec-book__waiting-head');
      last.scope = 'col';
      if (open) {
        // the proposals waiting, in all; choosing it sorts by how many wait in each event
        var onW = bookSort.key === 'waiting' && !bookSort.waitingFirst;
        if (onW) { last.setAttribute('aria-sort', bookSort.dir > 0 ? 'ascending' : 'descending'); }
        var wb = el('button', 'ath-sort rec-sort-waiting' + (onW ? ' is-active' : ''));
        wb.type = 'button';
        wb.title = 'Sort by the number of proposals waiting';
        wb.appendChild(el('span', 'visually-hidden', 'History. ' + plural(open, 'proposal', 'proposals') +
          ' waiting: sort by the number in each event'));
        var badge = el('span', 'rec-badge rec-badge--head', String(open));
        badge.setAttribute('aria-hidden', 'true');
        wb.appendChild(badge);
        var arrow = el('span', 'ath-sort__arrow', onW ? (bookSort.dir > 0 ? '▲' : '▼') : '↕');
        arrow.setAttribute('aria-hidden', 'true');
        wb.appendChild(arrow);
        wb.addEventListener('click', function () {
          if (onW) { bookSort.dir = -bookSort.dir; } else { bookSort.key = 'waiting'; bookSort.dir = -1; }
          bookSort.waitingFirst = false;
          bookPage = 0;
          drawBook();
          var again = wrap.querySelector('.rec-sort-waiting');
          if (again) { again.focus(); }
        });
        last.appendChild(wb);
      } else {
        last.appendChild(el('span', 'visually-hidden', 'History'));
      }
      head.appendChild(last);
      var thead = el('thead');
      thead.appendChild(head);
      table.appendChild(thead);
      var tbody = el('tbody');
      shown.forEach(function (r) {
        var w = waiting[keyOf(r)] || 0;
        var tr = el('tr', (w ? 'is-waiting' : '') + (r.tiePos ? ' is-tie is-tie-' + r.tiePos : ''));
        BOOK_COLS.forEach(function (c) {
          var td = el('td');
          // the rest of a tie: its grade, girls or boys and event are the first one's
          if ((r.tiePos === 'mid' || r.tiePos === 'last') && (c.key === 'grade' || c.key === 'gender' || c.key === 'event')) {
            td.className = 'rec-tie-same';
            td.appendChild(el('span', 'visually-hidden', String(c.cell(r))));
          } else {
            fillCell(td, c.cell(r));
          }
          td.setAttribute('data-label', c.head);
          tr.appendChild(td);
        });
        var td = el('td', 'rec-book-table__act');
        var hb = iconButton(ICONS.history, 'History', function () { timeline(r, hb); });
        hb.setAttribute('aria-haspopup', 'dialog');
        hb.setAttribute('aria-label', 'History: grade ' + r.grade + ' ' + r.gender + ' ' + r.event +
          (w ? ', ' + plural(w, 'proposal', 'proposals') + ' waiting' : ''));
        if (w) {
          hb.classList.add('has-badge');
          hb.title = 'History: ' + plural(w, 'proposal', 'proposals') + ' waiting';
          hb.appendChild(el('span', 'rec-badge', String(w)));
        }
        td.appendChild(hb);
        if (canEdit() && !r.none) {
          var open = function () {
            editDialog(r, tr);
          };
          tr.classList.add('is-editable');
          tr.dataset.id = r.id;
          tr.tabIndex = 0;
          tr.title = 'Double-click to edit';
          tr.setAttribute('aria-label', 'Grade ' + r.grade + ' ' + r.gender + ' ' + r.event + ': press Enter to edit');
          tr.addEventListener('dblclick', function (e) {
            if (e.target.closest('a, button, input')) { return; }
            var sel = win.getSelection && win.getSelection();
            if (sel && sel.removeAllRanges) { sel.removeAllRanges(); }
            open();
          });
          tr.addEventListener('keydown', function (e) {
            if (e.target === tr && e.key === 'Enter') { e.preventDefault(); open(); }
          });
        }
        tr.appendChild(td);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      if (pages > 1) {
        wrap.appendChild(pagerBar(bookPage, pages,
          'Records ' + (from + 1) + '–' + (from + shown.length) + ' of ' + all + ' (page ' + (bookPage + 1) + ' of ' + pages + ')',
          function (i) { bookPage = i; drawBook(); toTable('rec-book-list'); }));
      }
    }
    var SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">';
    var ICONS = {
      history: SVG + '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4.5H8"/><path d="M12 7.5V12l3 2"/></svg>',
      edit: SVG + '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg>',
      cancel: SVG + '<path d="M6 6l12 12M18 6L6 18"/></svg>',
      claim: SVG + '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/>' +
        '<path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/></svg>',
      results: SVG + '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
      book: SVG + '<path d="M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2z"/><path d="M22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z"/></svg>'
    };
    function iconButton(icon, words, onClick) {
      var b = button('', 'btn btn--ghost btn--sm rec-icon-btn', onClick);
      b.innerHTML = icon;
      b.title = words;
      b.shutIcon = [icon, words];
      return b;
    }
    function notesList(notes) {
      var ul = el('ul', 'rec-notes');
      notes.forEach(function (n) {
        var li = el('li');
        if (n.when || n.who) { li.appendChild(el('span', 'rec-notes__who', [n.when, n.who].filter(Boolean).join(' \u00b7 '))); }
        li.appendChild(el('span', 'rec-notes__text', n.text));
        ul.appendChild(li);
      });
      return ul;
    }

    // Edit: the editor in a dialog over the page, shaded behind like History. Save, Cancel,
    // Escape, × or a click on the shade close it; after a note or a link it redraws from the
    // reloaded book, so what it shows stays current
    var edDialog = null;
    function editDialog(r, from, saved) {
      if (!edDialog) {
        edDialog = el('dialog', 'dialog rec-edit-dialog');
        edDialog.setAttribute('aria-labelledby', 'rec-edit-head');
        var inner = el('div', 'dialog-form');
        var head = el('div', 'dialog-form__head');
        var h = el('h2');
        h.id = 'rec-edit-head';
        head.appendChild(h);
        var x = el('button', 'dialog-form__close', '×');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', function () { edDialog.close(); });
        head.appendChild(x);
        inner.appendChild(head);
        inner.appendChild(el('p', 'dialog-form__meta'));
        inner.appendChild(el('div', 'rec-edit-body'));
        edDialog.appendChild(inner);
        edDialog.addEventListener('click', function (e) { if (e.target === edDialog) { edDialog.close(); } });
        // Escape is the editor's own Cancel; the dialog's cancel event would close it anyway
        edDialog.addEventListener('close', function () {
          edDialog.querySelector('.rec-edit-body').textContent = '';
          var f = edDialog.from;
          edDialog.record = null;
          if (f && f.isConnected) { f.focus(); }
        });
        doc.body.appendChild(edDialog);
      }
      var d = edDialog;
      d.from = from;
      d.record = r.id;
      d.saved = saved;
      $('rec-edit-head').textContent = 'Edit grade ' + r.grade + ' ' + r.gender + ', ' + r.event;
      var meta = d.querySelector('.dialog-form__meta');
      meta.textContent = '';
      var shown = r.mark || r.performance || '';
      // the result links to its evidence, as it does in the table
      if (r.url) {
        var ev = el('a', null, shown);
        ev.href = r.url;
        ev.target = '_blank';
        ev.rel = 'noopener';
        ev.title = 'The evidence (opens in a new tab)';
        meta.appendChild(ev);
      } else {
        meta.appendChild(doc.createTextNode(shown));
      }
      meta.appendChild(doc.createTextNode((whoHolds(r) ? ' · ' + whoHolds(r) : '') + ' · ' +
        prettyDate(r.date) + (r.until ? ' · an earlier record' : '')));
      var body = d.querySelector('.rec-edit-body');
      var keep = body.scrollTop;
      body.textContent = '';
      editor(r, body, function () { d.close(); }, function (x) {
        if (d.saved) { d.saved(x); }
        // the reload after saving redraws the table: focus goes back to the record's new row
        d.refocus = x.id;
        d.close();
      });
      if (!d.open) {
        if (d.showModal) { d.showModal(); } else { d.setAttribute('open', ''); }
        var first = body.querySelector('input');
        if (first) { first.focus(); }
      } else { body.scrollTop = keep; }
    }
    function editRedraw() {
      if (edDialog && !edDialog.open && edDialog.refocus) {
        var back = doc.querySelector('.rec-book-table tr[data-id="' + edDialog.refocus + '"]');
        edDialog.refocus = null;
        if (back) {
          back.focus();
          if (back.scrollIntoView) { back.scrollIntoView({ block: 'center' }); }
          // pulse the saved row for a few seconds so it's easy to find after the table redraws
          back.classList.remove('is-saved');
          void back.offsetWidth;
          back.classList.add('is-saved');
          win.setTimeout(function () { back.classList.remove('is-saved'); }, 3600);
        }
        return;
      }
      if (!edDialog || !edDialog.open || !edDialog.record) { return; }
      var r = (whole || []).filter(function (x) { return x.id === edDialog.record; })[0];
      if (!r) { edDialog.close(); return; }
      // a field changed and not saved yet: leave the dialog as it is rather than lose it
      var typed = [].slice.call(edDialog.querySelectorAll('.rec-edit-body input, .rec-edit-body textarea'))
        .some(function (i) {
          // a note or an athlete link saves on its own and reloads, so those don't count
          if (i.closest('.rec-note-row, .rec-link-slot')) { return false; }
          if (i.type === 'checkbox' || i.type === 'radio') { return i.checked !== i.defaultChecked; }
          return i.value !== i.defaultValue;
        });
      if (typed) { return; }
      var from = edDialog.from;
      // a reload redraws the table: point focus back at the same record's new row
      var row = doc.querySelector('.rec-book-table tr[data-id="' + r.id + '"]');
      editDialog(r, row || from, edDialog.saved);
    }

    // History: a dialog with the record's timeline, by the date of each meeting
    var TL_WORDS = { proposal: 'Proposed', current: 'Current record', previous: 'Earlier record',
      declined: 'Declined', withdrawn: 'Withdrawn', ineligible: 'Not eligible: wind-assisted' };
    var tlDialog = null;
    function timelineDialog() {
      if (tlDialog) { return tlDialog; }
      tlDialog = el('dialog', 'dialog rec-tl-dialog');
      tlDialog.setAttribute('aria-labelledby', 'rec-tl-head');
      var inner = el('div', 'dialog-form');
      var head = el('div', 'dialog-form__head');
      var h = el('h2');
      h.id = 'rec-tl-head';
      head.appendChild(h);
      var x = el('button', 'dialog-form__close', '\u00d7');
      x.type = 'button';
      x.setAttribute('aria-label', 'Close');
      x.addEventListener('click', function () { tlDialog.close(); });
      head.appendChild(x);
      inner.appendChild(head);
      inner.appendChild(el('div', 'rec-tl-body'));
      tlDialog.appendChild(inner);
      // a click on the shaded backdrop closes it too
      tlDialog.addEventListener('click', function (e) { if (e.target === tlDialog) { tlDialog.close(); } });
      tlDialog.addEventListener('close', function () { if (tlDialog.from) { tlDialog.from.focus(); } });
      doc.body.appendChild(tlDialog);
      return tlDialog;
    }
    function timeline(r, from) {
      var d = timelineDialog();
      d.from = from;
      $('rec-tl-head').textContent = 'Grade ' + r.grade + ' ' + r.gender + ', ' + r.event;
      var body = d.querySelector('.rec-tl-body');
      var keep = body.scrollTop;
      body.textContent = '';
      var items = timelineOf(whole, shownProposals(), r);
      var hid = $('rec-book-windyprop').checked ? 0 : windyWaiting().filter(function (p) { return keyOf(p) === keyOf(r); }).length;
      if (hid) {
        var hp = el('p', 'mem-help rec-tl-hidden', plural(hid, 'wind-assisted result is', 'wind-assisted results are') +
          ' hidden here: only wind-legal results are eligible for records. ');
        hp.appendChild(button(hid === 1 ? 'Show it' : 'Show them', 'btn btn--ghost btn--sm', function () {
          $('rec-book-windyprop').checked = true; drawBook(); timeline(r, from);
        }));
        body.appendChild(hp);
      }
      markStrongest(items, data && data.events, r.event);
      // after ratifying, declining or a note: the page reloads and the timeline redraws
      var again = function () { load().then(function () { if (d.open) { timeline(r, from); } }); };
      var ol = el('ol', 'rec-tl');
      var currents = items.filter(function (t) { return t.kind === 'current'; }).map(function (t) { return t.item; });
      items.forEach(function (t) { ol.appendChild(timelineItem(t, again, ol, currents)); });
      body.appendChild(ol);
      if (!d.open) {
        if (d.showModal) { d.showModal(); } else { d.setAttribute('open', ''); }
        d.querySelector('.dialog-form__close').focus();
      } else { body.scrollTop = keep; }
    }
    function day(at) { return prettyDate(String(at || '').slice(0, 10)); }
    function timelineItem(t, again, ol, currents) {
      var x = t.item, book = t.kind === 'current' || t.kind === 'previous';
      var li = el('li', 'rec-tl__item rec-tl__item--' + t.kind + (t.strongest ? ' rec-tl__item--strongest' : '') +
        (t.fastest ? ' rec-tl__item--fastest' : ''));
      var when = el('p', 'rec-tl__when');
      when.appendChild(el('span', null, prettyDate(x.date)));
      when.appendChild(el('b', 'rec-tl__tag', TL_WORDS[t.kind]));
      if (t.strongest) { when.appendChild(el('b', 'rec-tl__tag rec-tl__tag--strongest', t.tag || 'Strongest proposal')); }
      if (t.fastest) { when.appendChild(el('b', 'rec-tl__tag rec-tl__tag--fastest', t.tag)); }
      if (t.kind === 'current' && tiesOf(x) > 1) { when.appendChild(el('b', 'rec-tl__tag rec-tl__tag--tie', 'Tie')); }
      li.appendChild(when);
      var movable = t.kind === 'proposal' && canEdit() && currents.length;
      li.appendChild(movable ? grabIcon(x, li, ol, currents, again) : originIcon(x.origin || 'book', book));
      if (t.kind === 'current') { li.dataset.record = x.id; }
      if (t.kind === 'current' && canEdit()) { dropTarget(li, x, ol, currents, again); }
      var what = el('p', 'rec-tl__what');
      what.appendChild(markCell(book ? x : { mark: x.mark, wind: x.wind, url: x.evidence && x.evidence.url, copy: x.copy }));
      var holder = whoHolds(x);
      if (holder) { what.appendChild(doc.createTextNode(' ' + holder)); }
      li.appendChild(what);
      var where = [x.meeting, placeText(x)].filter(Boolean).join(', ');
      if (where) { li.appendChild(el('p', 'rec-tl__meta', where)); }
      var notes = [];
      if (book) {
        if (x.until) { li.appendChild(el('p', 'rec-tl__meta', 'Stood until ' + prettyDate(x.until) + '.')); }
        notes = notesOf(x);
      } else {
        var said = [x.origin === 'claim' ? 'Claimed by ' + ((x.created || {}).by || 'staff') + '.' : 'From the collected results.'];
        if (x.state === 'proposed') { said.push('Waiting for the committee.'); }
        if (x.state === 'awaiting' && x.first) {
          said.push('Ratified by ' + x.first.by + ' on ' + day(x.first.at) + '; waiting for a second committee member.');
        }
        if (t.kind === 'proposal' && x.compared) { said.push(comparedText(x)); }
        li.appendChild(el('p', 'rec-tl__meta', said.join(' ')));
        if (x.state === 'declined' && x.declined) {
          notes.push({ at: x.declined.at, when: day(x.declined.at), who: x.declined.by || '', text: 'Declined: ' + (x.declined.why || '') });
        }
        if (x.state === 'ineligible' && x.ineligible) {
          notes.push({ at: x.ineligible.at, when: day(x.ineligible.at), who: '', text: x.ineligible.why || '' });
        }
        if (x.state === 'withdrawn' && x.withdrawn) {
          notes.push({ at: x.withdrawn.at, when: day(x.withdrawn.at), who: '', text: 'Withdrawn: ' + (x.withdrawn.why || '') });
        }
        (x.notes || []).forEach(function (n) { notes.push({ at: n.at, when: day(n.at), who: n.by || '', text: n.text || '' }); });
        notes = newestFirst(notes);
      }
      if (notes.length) { li.appendChild(notesList(notes)); }
      if (book) {
        var rn = recordNote(x, 'tl-note', again);
        var nb = el('div', 'rec-acts rec-note');
        var nr = el('div', 'share-row__acts');
        nr.appendChild(rn[0]);
        nb.appendChild(nr);
        nb.appendChild(rn[1]);
        // an earlier record has no row in the table, so it's deleted from here
        if (t.kind === 'previous' && canEdit()) {
          var dp = deletePanel(x, 'tl', nb, again);
          nr.appendChild(dp[0]);
          nb.appendChild(dp[1]);
        }
        li.appendChild(nb);
      }
      // a proposal waiting: what needs a look, and what the committee can do with it
      if (t.kind === 'proposal') {
        var same = sameAsRecord(x);
        if (same !== null) {
          var swap = canEdit();
          var look = el('div', 'rec-flag rec-flag--look rec-same');
          look.appendChild(el('p', null, same === 0
            ? 'This looks like the record itself: the same result, by the same athlete, on the same day. ' +
              (swap ? 'To keep this result’s evidence, drag its icon (top right) onto the record to replace the record’s details with it; or decline it, saying so.'
                : 'Decline it, saying so, rather than ratifying it twice.')
            : 'This looks like the record itself: the same result by the same athlete, ' + plural(same, 'day', 'days') +
              ' apart (a meeting over more than one day, or a date out in the book or the results). Check which date is ' +
              'right. ' + (swap ? 'If it’s this result’s, drag its icon (top right) onto the record to replace the record’s details with it; if it’s the book’s, decline this one, saying so.'
                : 'If it’s the book’s, decline this one, saying so; if it’s this result’s, a club administrator can replace the record’s details with it.')));
          li.appendChild(look);
        }
        var flags = flagLabels(x.flags);
        if (flags.length) {
          var fl = el('ul', 'rec-flags');
          flags.forEach(function (f) {
            var item = el('li', 'rec-flag rec-flag--' + f[1]);
            item.appendChild(el('b', null, f[0] + (f[3] === 'wind_aided' && x.wind != null ? ' ' + (x.wind > 0 ? '+' : '') + x.wind : '')));
            item.appendChild(doc.createTextNode(' ' + f[2]));
            fl.appendChild(item);
          });
          li.appendChild(fl);
        }
        li.appendChild(actions(x, flags, again));
      }
      return li;
    }
    /* An administrator drags a waiting proposal by its icon onto a current record (the same
       performance, with the record's details wrong) to replace that record's details with
       the proposal's. The drop shows what will change and asks for a note first; clicking
       the icon or pressing Enter on it does the same without dragging (on a phone). */
    var dragging = null;
    function grabIcon(p, li, ol, currents, again) {
      var b = originIcon(p.origin || 'results', false, 'button');
      b.type = 'button';
      b.className += ' rec-tl__grab';
      b.draggable = true;
      b.removeAttribute('role');
      var words = b.title + '. Drag onto the current record to replace its details with this one';
      b.title = words;
      b.setAttribute('aria-label', words + ' (or press Enter)');
      b.addEventListener('dragstart', function (e) {
        dragging = { p: p, li: li };
        try { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move'; } catch (err) { /* old browsers */ }
        ol.classList.add('rec-tl--dragging');
        li.classList.add('rec-tl__item--dragged');
      });
      b.addEventListener('dragend', function () {
        dragging = null;
        ol.classList.remove('rec-tl--dragging');
        li.classList.remove('rec-tl__item--dragged');
        Array.prototype.forEach.call(ol.querySelectorAll('.rec-tl__item--over'), function (o) { o.classList.remove('rec-tl__item--over'); });
      });
      b.addEventListener('click', function () { plan(p, currents[0], ol, currents, again); });
      return b;
    }
    function dropTarget(li, r, ol, currents, again) {
      li.classList.add('rec-tl__item--target');
      li.addEventListener('dragover', function (e) {
        if (!dragging) { return; }
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* old browsers */ }
        li.classList.add('rec-tl__item--over');
      });
      li.addEventListener('dragleave', function (e) {
        if (!li.contains(e.relatedTarget)) { li.classList.remove('rec-tl__item--over'); }
      });
      li.addEventListener('drop', function (e) {
        if (!dragging) { return; }
        e.preventDefault();
        var p = dragging.p;
        li.classList.remove('rec-tl__item--over');
        plan(p, r, ol, currents, again);
      });
    }
    function plan(p, r, ol, currents, again) {
      var old = ol.querySelector('.rec-tl__plan');
      if (old) { old.parentNode.removeChild(old); }
      var box = el('li', 'rec-tl__plan');
      box.setAttribute('aria-label', 'Replace a record with this proposal');
      box.appendChild(el('h3', 'rec-tl__plan-head', 'Replace the record with this proposal?'));
      var target = r;
      var pick = null;
      if (currents.length > 1) {
        pick = el('select');
        pick.id = 'rec-plan-record';
        currents.forEach(function (c) {
          var o = el('option', null, c.mark + ', ' + whoHolds(c) + ', ' + prettyDate(c.date));
          o.value = c.id;
          if (c.id === r.id) { o.selected = true; }
          pick.appendChild(o);
        });
        box.appendChild(field('Record to replace', pick));
      }
      var what = el('div', 'rec-tl__plan-what');
      box.appendChild(what);
      var noteIn = el('textarea');
      noteIn.id = 'rec-plan-note';
      noteIn.rows = 3;
      noteIn.maxLength = 300;
      noteIn.required = true;
      var noted = false;
      noteIn.addEventListener('input', function () { noted = true; check(); });
      box.appendChild(field('Note kept with the change (needed)', noteIn, 'field field--grow'));
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      var row = el('div', 'share-row__acts');
      var go = button('Replace the record', 'btn btn--sm', function () {
        var why = noteIn.value.replace(/\s+/g, ' ').trim();
        if (!why) { said.textContent = 'Write a note saying why the record is replaced.'; noteIn.focus(); return; }
        go.disabled = true;
        send('/records/claims/' + p.id + '/replace', { record: target.id, why: why }, said, again)
          .then(function () { go.disabled = !noteIn.value.trim(); });
      });
      var stop = button('Cancel', 'btn btn--ghost btn--sm', function () {
        if (box.parentNode) { box.parentNode.removeChild(box); }
      });
      row.appendChild(go);
      row.appendChild(stop);
      box.appendChild(row);
      box.appendChild(said);
      function check() {
        var empty = !noteIn.value.trim();
        go.disabled = empty;
        said.textContent = empty ? 'Write a note saying why the record is replaced.' : '';
      }
      function show() {
        what.textContent = '';
        var ch = replaceChanges(p, target);
        what.appendChild(el('p', null, 'The ' + (target.mark || '') + ' record held by ' + (whoHolds(target) || 'nobody named') +
          ' (' + prettyDate(target.date) + ') takes the details of the proposal of ' + prettyDate(p.date) + ':'));
        if (ch.rows.length) {
          var t = el('table', 'rec-tl__plan-table');
          var head = el('tr');
          ['', 'Now', 'Becomes'].forEach(function (w) { head.appendChild(el('th', null, w)); });
          t.appendChild(head);
          ch.rows.forEach(function (x) {
            var tr = el('tr');
            tr.appendChild(el('th', null, x[0]));
            tr.appendChild(el('td', null, x[1] || '—'));
            tr.appendChild(el('td', null, x[2] || '—'));
            t.appendChild(tr);
          });
          what.appendChild(t);
        } else {
          what.appendChild(el('p', null, 'None of the details shown here change.'));
        }
        var then = el('ul', 'rec-tl__plan-then');
        then.appendChild(el('li', null, 'It keeps its ratification.'));
        if (!ch.sameAthlete) {
          then.appendChild(el('li', null, 'The holder in the book doesn’t look like the proposal’s athlete: the proposal’s athlete takes their place.'));
        }
        currents.filter(function (c) { return c.id !== target.id; }).forEach(function (c) {
          then.appendChild(el('li', null, 'The tied record held by ' + (whoHolds(c) || 'nobody named') + ' stays as it is.'));
        });
        then.appendChild(el('li', null, 'The proposal is closed and leaves the timeline; the note shows with the record.'));
        then.appendChild(el('li', null, 'The change is kept under Changes to the record book, where it can be undone.'));
        what.appendChild(then);
        if (!noted) { noteIn.value = replaceNote(p, target); }
        check();
      }
      if (pick) {
        pick.addEventListener('change', function () {
          target = currents.filter(function (c) { return c.id === pick.value; })[0] || target;
          show();
          var at = recordItem(ol, target.id);
          if (at) { ol.insertBefore(box, at.nextSibling); }
        });
      }
      show();
      // under the record it replaces
      var at = recordItem(ol, target.id);
      ol.insertBefore(box, at ? at.nextSibling : ol.firstChild);
      if (box.scrollIntoView) { box.scrollIntoView({ block: 'nearest' }); }
      noteIn.focus();
    }
    function recordItem(ol, id) {
      return Array.prototype.filter.call(ol.children, function (c) { return c.dataset && c.dataset.record === id; })[0];
    }
    // where an entry came from: claimed by hand, proposed automatically from the collected
    // results, or the club's original record book
    function originIcon(origin, isRecord, tag) {
      var then = isRecord ? ', then ratified' : '';
      var words = origin === 'claim' ? 'Claimed by hand' + then
        : origin === 'results' ? 'Proposed automatically from the collected results' + then
          : 'From the club’s original record book';
      var s = el(tag || 'span', 'rec-tl__origin rec-tl__origin--' + (ICONS[origin] ? origin : 'book'));
      s.innerHTML = ICONS[origin] || ICONS.book;
      s.title = words;
      s.setAttribute('role', 'img');
      s.setAttribute('aria-label', words);
      return s;
    }
    // the club's copy of a record's evidence: when it was kept, or why it couldn't be, and a
    // button to keep it (again)
    function sizeText(n) {
      n = Number(n) || 0;
      return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    }
    function kindText(type) {
      return ({ 'application/pdf': 'PDF', 'text/html': 'page' })[type] || String(type || 'file').split('/').pop();
    }
    function copyBox(r) {
      var box = el('div', 'rec-copy');
      if (!r.url) { box.appendChild(el('p', 'mem-help', 'No evidence link, so no copy.')); return box; }
      var p = el('p', 'mem-help');
      if (r.copy) {
        p.appendChild(doc.createTextNode('Club copy: kept ' + prettyDate(String(r.copy.at || '').slice(0, 10)) +
          ' (' + kindText(r.copy.type) + ', ' + sizeText(r.copy.size) + '). '));
        var a = el('a', null, 'Open the copy');
        a.href = r.copy.url;
        a.target = '_blank';
        a.rel = 'noopener';
        p.appendChild(a);
      } else if (r.copy_failed) {
        p.appendChild(doc.createTextNode('No club copy: ' + r.copy_failed.error + '.'));
      } else {
        p.appendChild(doc.createTextNode('No club copy yet.'));
      }
      box.appendChild(p);
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      box.appendChild(button(r.copy ? 'Keep a fresh copy' : 'Keep a copy now', 'btn btn--ghost btn--sm', function (b) {
        b.disabled = true;
        said.textContent = 'Keeping a copy…';
        N.send('/records/evidence', { action: 'preserve', url: r.url, again: !!r.copy }).then(function (res) {
          b.disabled = false;
          if (res.status >= 400) { said.textContent = (res.body && res.body.error) || 'That didn’t work (' + res.status + ').'; load(); return; }
          said.textContent = 'Kept.';
          load();
        }, function (e) { b.disabled = false; said.textContent = e.message || 'The club’s server couldn’t be reached.'; });
      }));
      box.appendChild(uploadButton(r.url, said, r.copy));
      if (r.copy) { box.appendChild(removeCopy(r.url, said)); }
      box.appendChild(said);
      return box;
    }
    // "Delete the copy": asks why (kept in the log), then deletes the club's copy of the link,
    // which is then a link with no copy, to keep again or upload
    function removeCopy(url, said) {
      var wrap = el('span', 'rec-copy-remove');
      var ask = el('span', 'rec-copy-remove__ask');
      ask.hidden = true;
      var why = el('input');
      why.type = 'text';
      why.maxLength = 300;
      why.placeholder = 'Why (kept in the log)';
      why.setAttribute('aria-label', 'Why the copy is being deleted (kept in the log)');
      var open = button('Delete the copy', 'btn btn--ghost btn--sm', function () {
        open.hidden = true;
        ask.hidden = false;
        why.focus();
      });
      var go = button('Delete it', 'btn btn--danger btn--sm', function () {
        var reason = why.value.trim();
        if (!reason) { said.textContent = 'Say why the copy is being deleted.'; why.focus(); return; }
        go.disabled = true;
        said.textContent = 'Deleting the copy…';
        N.send('/records/evidence', { action: 'remove', url: url, why: reason }).then(function (res) {
          go.disabled = false;
          if (res.status >= 400) { said.textContent = (res.body && res.body.error) || 'That didn’t work (' + res.status + ').'; return; }
          said.textContent = 'Deleted. This link has no club copy now.';
          load();
        }, function (e) { go.disabled = false; said.textContent = e.message || 'The club’s server couldn’t be reached.'; });
      });
      go.setAttribute('aria-label', 'Delete the club’s copy of this link');
      var cancel = button('Cancel', 'btn btn--ghost btn--sm', function () {
        ask.hidden = true;
        open.hidden = false;
        why.value = '';
        said.textContent = '';
        open.focus();
      });
      why.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); go.click(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel.click(); }
      });
      ask.appendChild(why);
      ask.appendChild(go);
      ask.appendChild(cancel);
      wrap.appendChild(open);
      wrap.appendChild(ask);
      return wrap;
    }
    // an administrator's own copy of a link: a page built in the browser (Athletic.net, a whole
    // AthleticLIVE meeting), saved as a PDF from their browser, or a picture of a results sheet
    var UPLOAD_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    var MAX_UPLOAD = 20 * 1024 * 1024;
    function uploadButton(url, said, had) {
      var pick = el('input');
      pick.type = 'file';
      pick.accept = '.pdf,application/pdf,image/png,image/jpeg,image/webp';
      pick.hidden = true;
      var b = button(had ? 'Upload a copy instead' : 'Upload a copy', 'btn btn--ghost btn--sm', function () { pick.click(); });
      b.title = 'For a page that can’t be downloaded: save it as a PDF from your browser (Print, then Save as PDF) and upload that';
      pick.addEventListener('change', function () {
        var f = pick.files && pick.files[0];
        pick.value = '';
        if (!f) { return; }
        if (UPLOAD_TYPES.indexOf(f.type) < 0) { said.textContent = 'Upload a PDF, or a PNG, JPEG or WebP picture.'; return; }
        if (f.size > MAX_UPLOAD) { said.textContent = 'That file is over 20 MB.'; return; }
        b.disabled = true;
        said.textContent = 'Uploading ' + f.name + '…';
        N.sendFile('/records/evidence/upload?url=' + encodeURIComponent(url) + '&name=' + encodeURIComponent(f.name), f).then(function (res) {
          b.disabled = false;
          if (res.status >= 400) { said.textContent = (res.body && res.body.error) || 'That didn’t work (' + res.status + ').'; return; }
          said.textContent = 'Uploaded: it’s now the club’s copy of this link.';
          load();
        }, function (e) { b.disabled = false; said.textContent = e.message || 'The club’s server couldn’t be reached.'; });
      });
      var span = el('span', 'rec-upload');
      span.appendChild(pick);
      span.appendChild(b);
      return span;
    }

    // every evidence link without a club copy, with the records (or proposals) that use it and
    // why it couldn't be kept: each record can be edited here, or given an uploaded copy
    function linksOf(r) {
      return (r.url ? [{ url: r.url, copy: r.copy, copy_failed: r.copy_failed }] : []).concat(r.more || []);
    }
    var evPage = 0, EV_PER = 10;
    // a long link, shortened for the table: its site, then the end of its path
    function shortLink(u) {
      var m = /^https?:\/\/(?:www\.)?([^\/?#]+)(.*)$/.exec(u);
      if (!m) { return { site: u, rest: '' }; }
      var rest = m[2] || '';
      if (rest.length > 42) { rest = '…' + rest.slice(-40); }
      return { site: m[1], rest: rest };
    }
    // which records and open proposals use an evidence link, as lines for a reader:
    // "Grade 12 boys 100m · 13.11 · C Broderson · 11 March 2023"
    function usesOf(url) {
      var out = [];
      (data.book || []).forEach(function (r) {
        if (!linksOf(r).some(function (l) { return l.url === url; })) { return; }
        out.push('Grade ' + r.grade + ' ' + r.gender + ' ' + r.event + ' · ' + (r.mark || r.performance) +
          (whoHolds(r) ? ' · ' + whoHolds(r) : '') + ' · ' + prettyDate(r.date) + (r.until ? ' (an earlier record)' : ''));
      });
      (data.proposals || []).filter(isOpen).forEach(function (c) {
        if ((c.evidence && c.evidence.url) !== url) { return; }
        out.push('Proposal: grade ' + c.grade + ' ' + c.gender + ' ' + c.event + ' · ' + c.mark + ' · ' + prettyDate(c.date));
      });
      return out;
    }
    var evSaved = null;
    function drawUncopied() {
      var box = $('rec-ev-none');
      if (!box) { return; }
      box.textContent = '';
      var by = {}, order = [];
      function add(link, item) {
        if (!link.url || link.copy) { return; }
        if (!by[link.url]) { by[link.url] = { url: link.url, failed: link.copy_failed, items: [] }; order.push(link.url); }
        by[link.url].items.push(item);
      }
      (data.book || []).forEach(function (r) { linksOf(r).forEach(function (l) { add(l, { record: r }); }); });
      // open proposals only, as the count above has it
      (data.proposals || []).filter(isOpen).forEach(function (c) {
        var u = c.evidence && c.evidence.url;
        if (u) { add({ url: u, copy: c.copy, copy_failed: c.copy_failed }, { proposal: c }); }
      });
      // the record just saved here: still listed (under its new link, perhaps), or gone because
      // its evidence now has a club copy
      if (evSaved) {
        var sr = (data.book || []).filter(function (x) { return x.id === evSaved; })[0];
        var still = sr && order.some(function (u) { return by[u].items.some(function (it) { return it.record === sr; }); });
        if (sr) {
          box.appendChild(el('p', 'access-status rec-ev-saved', 'Saved grade ' + sr.grade + ' ' + sr.gender + ' ' + sr.event +
            (still ? '. Its evidence still has no club copy, so it’s listed below.' :
              '. Its evidence has a club copy now, so it’s no longer listed here.')));
        }
        evSaved = null;
      }
      if (!order.length) { box.appendChild(el('p', 'mem-help', 'Every evidence link has a club copy.')); return; }
      box.appendChild(el('p', 'mem-help', plural(order.length, 'link has', 'links have') + ' no club copy. ' +
        'Edit a record to link one event’s results instead, or upload a copy saved from your browser.'));
      var pages = Math.ceil(order.length / EV_PER);
      evPage = Math.max(0, Math.min(evPage, pages - 1));
      var from = evPage * EV_PER, page = order.slice(from, from + EV_PER);
      var wrap = el('div', 'table-wrap rec-ev-table');
      var table = el('table', 'schedule');
      table.setAttribute('aria-label', 'Links without a club copy');
      var head = el('tr');
      ['Evidence link', 'Used by', 'Copy'].forEach(function (h) { head.appendChild(el('th', null, h)); });
      var thead = el('thead');
      thead.appendChild(head);
      table.appendChild(thead);
      var tbody = el('tbody');
      page.forEach(function (u) {
        var g = by[u], tr = el('tr');
        var link = el('td', 'rec-ev-table__link');
        link.setAttribute('data-label', 'Evidence link');
        var sl = shortLink(u);
        var a = el('a');
        a.href = u;
        a.target = '_blank';
        a.rel = 'noopener';
        a.title = u;
        a.appendChild(el('b', null, sl.site));
        if (sl.rest) { a.appendChild(el('span', 'rec-ev-table__path', sl.rest)); }
        link.appendChild(a);
        link.appendChild(el('p', 'rec-ev-table__why' + (g.failed ? ' is-failed' : ''),
          g.failed ? 'Couldn’t be kept: ' + g.failed.error + '.' : 'Not tried yet.'));
        tr.appendChild(link);
        var used = el('td', 'rec-ev-table__used');
        used.setAttribute('data-label', 'Used by');
        var edits = [];
        var edRow = el('tr', 'rec-book-table__edit');
        edRow.hidden = true;
        var edCell = el('td');
        edCell.colSpan = 3;
        edRow.appendChild(edCell);
        var close = function () {
          edCell.textContent = ''; edRow.hidden = true; tr.classList.remove('is-editing');
          edits.forEach(function (x) { x.textContent = 'Edit'; });
        };
        var toggle = function (r, eb) {
          close();
          editDialog(r, eb, function (x) { evSaved = x.id; });
        };
        g.items.forEach(function (it) {
          var line = el('p', 'rec-ev-table__item');
          if (it.record) {
            var r = it.record;
            line.appendChild(el('span', null, 'Grade ' + r.grade + ' ' + r.gender + ' ' + r.event + ' · ' + (r.mark || r.performance) +
              (whoHolds(r) ? ' · ' + whoHolds(r) : '') + ' · ' + prettyDate(r.date) + (r.until ? ' (an earlier record)' : '')));
            var eb = button('Edit', 'btn btn--ghost btn--sm', function () { toggle(r, eb); });
            eb.setAttribute('aria-label', 'Edit grade ' + r.grade + ' ' + r.gender + ' ' + r.event);
            edits.push(eb);
            line.appendChild(eb);
          } else {
            var c = it.proposal;
            line.appendChild(el('span', null, 'Proposal: grade ' + c.grade + ' ' + c.gender + ' ' + c.event + ' · ' + c.mark +
              ' · ' + prettyDate(c.date)));
          }
          used.appendChild(line);
        });
        tr.appendChild(used);
        var act = el('td', 'rec-ev-table__act');
        act.setAttribute('data-label', 'Copy');
        var said = el('p', 'access-status');
        said.setAttribute('role', 'status');
        act.appendChild(uploadButton(u, said, false));
        act.appendChild(said);
        tr.appendChild(act);
        tbody.appendChild(tr);
        // the record's editor opens in a row of its own under the link
        tbody.appendChild(edRow);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      box.appendChild(wrap);
      if (pages > 1) {
        wrap.appendChild(pagerBar(evPage, pages,
          'Links ' + (from + 1) + '–' + (from + page.length) + ' of ' + order.length + ' (page ' + (evPage + 1) + ' of ' + pages + ')',
          function (i) { evPage = i; drawUncopied(); toTable('rec-ev-none'); }));
      }
    }

    // the evidence copies (administrators): how many are kept, serving them on the records page,
    // and keeping the missing ones, a few at a time
    function drawEvidence() {
      var ev = (data && data.evidence) || { links: 0, kept: 0, failed: 0, missing: 0, size: 0, serve: 'links' };
      var sum = $('rec-ev-sum');
      if (!sum) { return; }
      sum.textContent = ev.links ?
        ev.kept + ' of ' + ev.links + ' evidence link' + (ev.links === 1 ? '' : 's') + ' have a club copy' + (ev.kept ? ' (' + sizeText(ev.size) + ')' : '') +
        (ev.missing ? '; ' + ev.missing + ' still to keep' + (ev.failed ? ', ' + ev.failed + ' of which couldn’t be kept last time' : '') : '') + '.' :
        'No record or open proposal has an evidence link yet.';
      $('rec-ev-serve').checked = ev.serve === 'copies';
      $('rec-ev-missing').disabled = !ev.missing;
    }
    function setUpEvidence() {
      var serve = $('rec-ev-serve');
      if (!serve) { return; }
      $('rec-ev-save').addEventListener('click', function () {
        send('/records/evidence', { action: 'serve', serve: serve.checked ? 'copies' : 'links', why: $('rec-ev-why').value },
          $('rec-ev-status'), function () {
            $('rec-ev-status').textContent = serve.checked ?
              'Saved: the records page links every record with a club copy to it, within five minutes.' :
              'Saved: the records page links the original evidence again (except records set to serve their copy), within five minutes.';
            load();
          });
      });
      var go = $('rec-ev-missing'), said = $('rec-ev-progress');
      go.addEventListener('click', function () {
        // the server starts the run and gives back when, so a link that fails isn't tried again
        var since = null, kept = 0, failed = [];
        go.disabled = true;
        function next() {
          said.textContent = 'Keeping copies… ' + kept + ' kept so far' + (failed.length ? ', ' + failed.length + ' couldn’t be' : '') + '.';
          N.send('/records/evidence', since ? { action: 'missing', since: since, limit: 4 } : { action: 'missing', limit: 4 }).then(function (r) {
            if (r.status >= 400) { said.textContent = (r.body && r.body.error) || 'That didn’t work (' + r.status + ').'; go.disabled = false; return; }
            since = r.body.since || since;
            kept += r.body.kept.length;
            failed = failed.concat(r.body.failed);
            if (r.body.left && (r.body.kept.length || r.body.failed.length)) { next(); return; }
            said.textContent = 'Done: ' + kept + ' cop' + (kept === 1 ? 'y' : 'ies') + ' kept' +
              (failed.length ? '; ' + failed.length + ' couldn’t be:' : '.');
            if (failed.length) {
              var ul = el('ul', 'rec-ev-failed');
              failed.forEach(function (f) {
                var li = el('li');
                var a = el('a', null, f.url);
                a.href = f.url;
                a.target = '_blank';
                a.rel = 'noopener';
                li.appendChild(a);
                li.appendChild(doc.createTextNode(': ' + (f.error || 'not kept')));
                var uses = usesOf(f.url);
                if (uses.length) {
                  var sub = el('ul', 'rec-ev-failed__uses');
                  sub.setAttribute('aria-label', 'Used by');
                  uses.forEach(function (t) { sub.appendChild(el('li', null, t)); });
                  li.appendChild(sub);
                }
                ul.appendChild(li);
              });
              said.appendChild(ul);
            }
            load();
          }, function (e) { said.textContent = e.message || 'The club’s server couldn’t be reached.'; go.disabled = false; });
        }
        next();
      });
    }

    // the editor (administrators)
    function editor(r, cell, close, saved) {
      var box = el('div', 'rec-edit');
      box.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); close(); } });
      var markWas = r.mark || r.performance.replace(/\s*\(.*\)$/, '');
      var windWas = r.wind === null || r.wind === undefined ? '' : String(r.wind);
      var mark = input('ed-mark-' + r.id, 'text', { value: markWas });
      var wind = input('ed-wind-' + r.id, 'text', { value: windWas });
      var date = input('ed-date-' + r.id, 'date', { value: r.date });
      box.appendChild(field('Result', mark));
      box.appendChild(field('Wind', wind));
      box.appendChild(field('Date', date));
      var meet = input('ed-meet-' + r.id, 'text', { value: r.meeting || '', maxlength: '120' });
      box.appendChild(field('Meeting', meet, 'field field--grow'));
      var loc = input('ed-loc-' + r.id, 'text', { value: r.location || '', maxlength: '80', list: 'claim-places' });
      var city = input('ed-city-' + r.id, 'text', { value: r.city || '', maxlength: '80', list: 'claim-cities' });
      box.appendChild(field('Location', loc));
      box.appendChild(field('City and country', city));
      var url = input('ed-url-' + r.id, 'url', { value: r.url || '', maxlength: '500', placeholder: 'https://' });
      box.appendChild(field('Evidence link (blank for none)', url, 'field field--grow'));
      // the team and holders' names go with the record's fields, above Why
      var team = null;
      if (r.relay) {
        team = input('ed-team-' + r.id, 'text', { value: r.team || '', maxlength: '40' });
        var teamRow = el('div', 'rec-edit__runner');
        teamRow.appendChild(field('Team name (optional)', team));
        box.appendChild(teamRow);
      }
      // a relay: four runner rows in running order, filled where the runners are known; a
      // blank row is a runner not known. Anyone else: one row for each holder.
      var rows = (r.holders || []).slice();
      if (r.relay) {
        while (rows.length < RELAY_RUNNERS) { rows.push({}); }
      }
      var names = rows.map(function (h, i) {
        var a = input('ed-first-' + r.id + '-' + i, 'text', { value: h.first_name || '', maxlength: '40' });
        var b = input('ed-sur-' + r.id + '-' + i, 'text', { value: h.surname || '', maxlength: '60' });
        // a runner's recorded name would widen their row out of line, so it goes in a hover note
        var was = h.recorded && !r.relay ? ' (recorded as ' + h.recorded + ')' : '';
        if (r.relay && h.recorded) { a.title = b.title = 'Recorded as ' + h.recorded; }
        // a relay's runner gets a row of their own, so first name and surname stay together
        var row = r.relay ? el('div', 'rec-edit__runner') : box;
        row.appendChild(field((r.relay ? 'Runner ' + (i + 1) + ': first name' : 'First name') + was, a));
        row.appendChild(field(r.relay ? 'Runner ' + (i + 1) + ': surname' : 'Surname', b));
        if (r.relay) { box.appendChild(row); }
        return [a, b];
      });
      // Why and the buttons sit here, under the fields most edits change; Save sends every field
      var acts = el('div', 'rec-edit__acts');
      // other evidence links (a newspaper report, another results page): each kept like the main
      // one. Rarely used, so folded away; it sits above Why and Save, which save its links.
      var MORE = 5;
      var moreBox = el('details', 'rec-more');
      var moreHead = el('summary', 'rec-more__head', 'Other evidence links');
      moreBox.appendChild(moreHead);
      function moreCount() {
        moreHead.textContent = 'Other evidence links' + (moreInputs.length ? ' (' + moreInputs.length + ')' : '');
      }
      var moreList = el('div', 'rec-more__list');
      moreBox.appendChild(moreList);
      var moreInputs = [], moreN = 0;
      var addMore = button('Add another link', 'btn btn--ghost btn--sm', function () {
        var i = moreRow({ url: '' });
        i.focus();
      });
      function moreRow(link) {
        var row = el('div', 'rec-more__row');
        var inp = input('ed-more-' + r.id + '-' + (moreN++), 'url', { value: link.url || '', maxlength: '500', placeholder: 'https://' });
        row.appendChild(field('Link', inp, 'field field--grow'));
        row.appendChild(button('Remove', 'btn btn--ghost btn--sm rec-more__remove', function () {
          row.parentNode.removeChild(row);
          moreInputs = moreInputs.filter(function (x) { return x !== inp; });
          addMore.disabled = moreInputs.length >= MORE;
          moreCount();
          addMore.focus();
        }));
        if (link.url) { row.appendChild(copyBox(link)); }
        moreList.appendChild(row);
        moreInputs.push(inp);
        addMore.disabled = moreInputs.length >= MORE;
        moreCount();
        return inp;
      }
      (r.more || []).forEach(moreRow);
      moreBox.appendChild(addMore);
      box.appendChild(moreBox);
      var moreWas = (r.more || []).map(function (m) { return m.url; }).join('\n');
      var serveCopy = null;
      if (r.copy) {
        serveCopy = input('ed-serve-' + r.id, 'checkbox');
        serveCopy.checked = serveCopy.defaultChecked = !!r.serve_copy;
        var sl = el('label', 'rec-check rec-edit__serve');
        sl.appendChild(serveCopy);
        sl.appendChild(doc.createTextNode(' Link the records page to the club’s copy, not the original' +
          (data.evidence && data.evidence.serve === 'copies' ? ' (every record’s copy is served now anyway)' : '')));
        box.appendChild(sl);
      }
      box.appendChild(acts);
      box.appendChild(copyBox(r));
      box.appendChild(resultLine(r));
      (r.holders || []).forEach(function (h, i) { box.appendChild(holderLink(r, h, i)); });
      var why = input('ed-why-' + r.id, 'text', { maxlength: '300' });
      acts.appendChild(field('Why (kept in the log)', why, 'field field--grow'));
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      acts.appendChild(button('Save the changes', 'btn btn--sm', function () {
        var set = {};
        if (mark.value.trim() !== markWas) { set.mark = mark.value.trim(); }
        if (wind.value.trim() !== windWas) { set.wind = wind.value.trim(); }
        if (url.value.trim() !== (r.url || '')) { set.url = url.value.trim(); }
        var more = moreInputs.map(function (i) { return i.value.trim(); }).filter(Boolean);
        if (more.join('\n') !== moreWas) { set.more = more; }
        if (serveCopy && serveCopy.checked !== !!r.serve_copy) { set.serve_copy = serveCopy.checked; }
        if (date.value !== r.date) { set.date = date.value; }
        if (meet.value.trim() !== (r.meeting || '')) { set.meeting = meet.value.trim(); }
        if (loc.value.trim() !== (r.location || '')) { set.location = loc.value.trim(); }
        if (city.value.trim() !== (r.city || '')) { set.city = city.value.trim(); }
        if (team && team.value.trim() !== (r.team || '')) { set.team = team.value.trim(); }
        var body = { set: set, why: why.value };
        if (names.length) {
          var people = names.map(function (n) { return { first_name: n[0].value.trim(), surname: n[1].value.trim() }; });
          if (r.relay) {
            // each runner named needs a surname; blank rows are left out by the server
            var half = people.filter(function (n) { return n.first_name && !n.surname; });
            if (half.length) { said.textContent = 'Give each runner’s surname, or clear their row.'; return; }
          }
          body.holders = people;
        }
        send('/records/' + r.id, body, said, function (out) {
          if (out && out.unchanged) {
            // nothing saved or logged: the note in Why would be lost, so say where it goes
            said.textContent = 'Nothing has changed. To keep a note without changing the record, use Add a note.';
            return;
          }
          said.textContent = 'Saved.';
          if (saved) { saved(r); }
          load();
        }, box);
      }));
      var edNote = recordNote(r, 'ed-note', function () { load(); });
      acts.appendChild(edNote[0]);
      acts.appendChild(button('Cancel', 'btn btn--ghost btn--sm', close));
      var dp = deletePanel(r, 'ed', box);
      var delOpen = dp[0], del = dp[1];
      acts.appendChild(delOpen);
      acts.appendChild(edNote[1]);
      acts.appendChild(del);
      acts.appendChild(said);
      cell.appendChild(box);
      mark.focus();
    }
    // the record's collected result in its editor: linked, still to link, or not expected (a
    // record from before the collected results, a relay, or a record held jointly)
    function resultLine(r) {
      var p = el('p', 'mem-help rec-result-line');
      if (r.result) {
        p.textContent = 'Linked to its collected result: ' + [r.result.meeting, prettyDate(r.result.date)]
          .filter(Boolean).join(', ') + '.';
      } else if (r.result_expected) {
        p.textContent = 'Not linked to its collected result yet. It’s found when the holder’s athlete page is linked, ' +
          'if their result has the same date, event and time or distance.';
      } else if (data.results_start && r.date && r.date < data.results_start) {
        p.textContent = 'Set before the collected results begin (' + prettyDate(data.results_start) +
          '), so this record links to its athletes only.';
      } else {
        p.textContent = 'This record links to its athletes only: a relay, a record held jointly, or an event the results don’t have.';
      }
      return p;
    }
    // a holder's athlete page in the record's editor: Unlink when linked, the chooser when not
    function holderLink(r, h, i) {
      var wrap = el('div', 'rec-holder-link');
      var line = el('p', 'rec-holder-link__line');
      wrap.appendChild(line);
      line.appendChild(doc.createTextNode(holderName(h) + ': '));
      if (!h.athlete) {
        line.appendChild(doc.createTextNode('no athlete page linked yet. Choose one:'));
        wrap.appendChild(linkSlot(r, i));
        return wrap;
      }
      var p = (data.pages || {})[String(h.athlete)];
      if (p && p.address) {
        line.appendChild(doc.createTextNode('athlete page '));
        var a = el('a', null, p.name || 'their page');
        a.href = '/athlete/#/' + p.address;
        a.target = '_blank';
        a.rel = 'noopener';
        line.appendChild(a);
      } else {
        line.appendChild(doc.createTextNode('linked to an athlete page that no longer exists. Link them again below, or'));
      }
      var undo = el('div', 'rec-holder-link__undo');
      undo.hidden = true;
      var why = input('ed-unlink-' + r.id + '-' + i, 'text', { maxlength: '300' });
      undo.appendChild(field('Why unlink them (kept in the log)', why, 'field field--grow'));
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      var go = button('Unlink', 'btn btn--sm', function () {
        send('/records/' + r.id + '/link', { holder: i, athlete: null, why: why.value, since: data.version }, said,
          function () { load(); loadLinks(); }, undo);
      });
      go.disabled = true;
      why.addEventListener('input', function () { go.disabled = !why.value.trim(); });
      undo.appendChild(go);
      var open = button('Unlink…', 'btn btn--ghost btn--sm', function () { undo.hidden = false; why.focus(); });
      open.setAttribute('aria-label', 'Unlink ' + holderName(h) + ' from their athlete page');
      undo.appendChild(button('Cancel', 'btn btn--ghost btn--sm', function () {
        undo.hidden = true;
        why.value = '';
        go.disabled = true;
        open.focus();
      }));
      line.appendChild(doc.createTextNode(' '));
      line.appendChild(open);
      wrap.appendChild(undo);
      wrap.appendChild(said);
      if (!(p && p.address)) { wrap.appendChild(linkSlot(r, i)); }
      return wrap;
    }

    // athlete pages for record holders (administrators): the holders not linked to one, each with
    // the pages that may be them, best first (from /records/links); linking is in each record's editor
    var links = null, athleteIndex = null;
    function loadLinks() {
      if (!canEdit()) { return Promise.resolve(); }
      return N.get('/records/links').then(function (r) {
        links = r;
        linkCount();
        if ($('rec-book-unlinked').checked) { drawBook(); }
      }, function () { /* no suggestions; another page can still be found by name */ });
    }
    // the records with a holder not linked to an athlete page (or linked to one that's gone)
    function unlinkedRecords() {
      var ids = {};
      if (links) {
        (links.holders || []).forEach(function (x) { ids[x.record] = true; });
      } else {
        book.forEach(function (r) {
          if ((r.holders || []).some(function (h) { return !h.athlete; })) { ids[r.id] = true; }
        });
      }
      return ids;
    }
    // a record that could be linked to its collected result and isn't (current records only)
    function linkCount() {
      var was = $('rec-book-unlinked').checked;
      filterCount('rec-book-unlinked', canEdit() ? Object.keys(unlinkedRecords()).length : 0);
      if (was && !$('rec-book-unlinked').checked) { drawBook(); }
    }
    function linkFor(r, i) {
      var x = links && (links.holders || []).filter(function (y) { return y.record === r.id && y.holder === i; })[0];
      return x || { record: r.id, holder: i, candidates: [] };
    }
    // the chooser under an unlinked holder in the editor, once the suggestions are in
    function linkSlot(r, i) {
      var slot = el('div', 'rec-link-slot');
      var fill = function () { slot.textContent = ''; slot.appendChild(linkChooser(linkFor(r, i))); };
      if (links) { fill(); return slot; }
      slot.appendChild(el('p', 'access-status', 'Looking for athlete pages…'));
      loadLinks().then(fill);
      return slot;
    }
    function athleteNames() {
      if (athleteIndex) { return Promise.resolve(athleteIndex); }
      return N.get('/athletes').then(function (r) {
        athleteIndex = {};
        var dl = $('rec-athlete-names');
        dl.textContent = '';
        (r.athletes || []).forEach(function (a) {
          var v = a.name + ' (' + (a.slug || a.id) + ')';
          athleteIndex[v] = { athlete: a.id, name: a.name };
          var o = el('option');
          o.value = v;
          dl.appendChild(o);
        });
        return athleteIndex;
      }, function () { athleteIndex = null; });
    }
    // choosing a holder's athlete page in the record's editor: the suggested pages, best first,
    // or another found by name, with a note; nothing is linked until Link is pressed
    // one click where the athlete page's whole name and its collected result both match the
    // record: the note is filled in and can be changed; nothing is linked until it's pressed
    function quickLink(x, c, group, said) {
      var q = el('div', 'rec-quick');
      var line = el('p', 'rec-quick__what');
      line.appendChild(el('strong', null, c.name));
      line.appendChild(doc.createTextNode(': their collected result matches exactly, with the same name, date, event and time or distance.'));
      if (c.address) {
        var a = el('a', 'rec-link__page', 'View page');
        a.href = '/athlete/#/' + c.address;
        a.target = '_blank';
        a.rel = 'noopener';
        a.setAttribute('aria-label', 'View ' + c.name + '’s athlete page');
        line.appendChild(doc.createTextNode(' '));
        line.appendChild(a);
      }
      q.appendChild(line);
      var note = input(group + '-quick', 'text', { maxlength: '300',
        value: 'Their collected result matches exactly: the same name, date, event and time or distance.' });
      q.appendChild(field('Note (kept in the log)', note, 'field field--grow'));
      var go = button('Link to this result and athlete', 'btn btn--sm', function () {
        send('/records/' + x.record + '/link', { holder: x.holder, athlete: c.athlete, why: note.value, since: data.version },
          said, function () { load(); loadLinks(); }, q);
      });
      go.setAttribute('aria-label', 'Link ' + holderName(x) + ' to ' + c.name + '’s athlete page and collected result');
      note.addEventListener('input', function () { go.disabled = !note.value.trim(); });
      q.appendChild(go);
      q.appendChild(el('p', 'mem-help rec-quick__or', 'Or choose another page below.'));
      return q;
    }
    function linkChooser(x) {
      var item = el('div', 'rec-link rec-link--editor');
      var group = 'rl-' + x.record + '-' + x.holder;
      var fs = el('fieldset', 'rec-link__choices');
      fs.appendChild(el('legend', 'visually-hidden', 'Athlete page for ' + holderName(x)));
      var chosen = null, noted = false;
      var note = input(group + '-why', 'text', { maxlength: '300' });
      var said = el('p', 'access-status');
      said.setAttribute('role', 'status');
      var exact = (x.candidates || [])[0];
      if (exact && exact.exact) { item.appendChild(quickLink(x, exact, group, said)); }
      var go = button('Link', 'btn btn--sm', function () {
        send('/records/' + x.record + '/link', { holder: x.holder, athlete: chosen.athlete, why: note.value, since: data.version },
          said, function () { load(); loadLinks(); }, item);
      });
      go.disabled = true;
      var ready = function () { go.disabled = !(chosen && note.value.trim()); };
      var choose = function (c) {
        chosen = c;
        if (!noted) { note.value = linkNote(c); }
        ready();
      };
      (x.candidates || []).forEach(function (c, i) {
        var lab = el('label', 'rec-link__choice');
        var r = el('input');
        r.type = 'radio';
        r.name = group;
        r.id = group + '-' + i;
        r.addEventListener('change', function () { choose(c); });
        lab.appendChild(r);
        lab.appendChild(doc.createTextNode(' '));
        lab.appendChild(el('strong', null, c.name));
        lab.appendChild(doc.createTextNode(': ' + (c.why || []).join(', ')));
        fs.appendChild(lab);
        if (c.address) {
          var a = el('a', 'rec-link__page', 'View page');
          a.href = '/athlete/#/' + c.address;
          a.target = '_blank';
          a.rel = 'noopener';
          a.setAttribute('aria-label', 'View ' + c.name + '’s athlete page');
          lab.appendChild(doc.createTextNode(' '));
          lab.appendChild(a);
        }
      });
      if (!(x.candidates || []).length) {
        fs.appendChild(el('p', 'mem-help', 'No athlete page fits this name, grade and gender.'));
      }
      // any other page, found by name
      var other = el('label', 'rec-link__choice rec-link__other');
      var ro = el('input');
      ro.type = 'radio';
      ro.name = group;
      var find = input(group + '-find', 'text', { list: 'rec-athlete-names', placeholder: 'Start typing a name',
        'aria-label': 'Another athlete page for ' + holderName(x) });
      var fromFind = function () {
        ro.checked = true;
        var hit = athleteIndex && athleteIndex[find.value];
        choose(hit ? { athlete: hit.athlete, name: hit.name, why: ['found by name'] } : null);
      };
      ro.addEventListener('change', fromFind);
      find.addEventListener('focus', function () { athleteNames(); });
      find.addEventListener('input', fromFind);
      other.appendChild(ro);
      other.appendChild(doc.createTextNode(' Another page: '));
      other.appendChild(find);
      fs.appendChild(other);
      item.appendChild(fs);
      note.addEventListener('input', function () { noted = true; ready(); });
      item.appendChild(field('Note (kept in the log)', note, 'field field--grow'));
      item.appendChild(go);
      item.appendChild(said);
      return item;
    }

    function drawPlaces() {
      var ul = $('rec-places');
      ul.textContent = '';
      (data.places || []).filter(function (p) { return p.records; }).forEach(function (p) {
        var li = el('li', 'rec-book__row');
        li.appendChild(el('span', null, (placeText(p) || '(none)') + ': ' + plural(p.records, 'record', 'records')));
        li.appendChild(button('Rename', null, function () {
          var old = li.querySelector('.rec-edit');
          if (old) { li.removeChild(old); return; }
          var box = el('div', 'rec-edit');
          var n = (data.places || []).indexOf(p);
          var loc = input('pl-loc-' + n, 'text', { value: p.location || '', maxlength: '80', list: 'claim-places' });
          var city = input('pl-city-' + n, 'text', { value: p.city || '', maxlength: '80', list: 'claim-cities' });
          var why = input('pl-why-' + n, 'text', { maxlength: '300' });
          box.appendChild(field('Location', loc));
          box.appendChild(field('City and country', city));
          box.appendChild(field('Why (kept in the log)', why, 'field field--grow'));
          var said = el('p', 'access-status');
          box.appendChild(button('Move these records', 'btn btn--sm', function () {
            send('/records/places', { from_location: p.location, from_city: p.city, location: loc.value,
              city: city.value, why: why.value }, said, function (b) {
              said.textContent = plural(b.records, 'record', 'records') + ' moved.';
              load();
            });
          }));
          box.appendChild(said);
          li.appendChild(box);
        }));
        ul.appendChild(li);
      });
    }
    function setUpBook() {
      $('rec-book').hidden = false;
      $('rec-book-admin').hidden = !canEdit();
      $('rec-book-find').addEventListener('input', function () { bookPage = 0; drawBook(); });
      $('rec-book-waiting').addEventListener('change', function () { showWaiting($('rec-book-waiting').checked); });
      $('rec-book-windyprop').addEventListener('change', function () { bookPage = 0; drawBook(); });
      $('rec-book-windy').addEventListener('change', function () { bookPage = 0; drawBook(); });
      $('rec-book-nowind').addEventListener('change', function () { bookPage = 0; drawBook(); });
      $('rec-book-noev').addEventListener('change', function () { bookPage = 0; drawBook(); });
      $('rec-book-unlinked').addEventListener('change', function () { bookPage = 0; drawBook(); });
      var per = $('rec-book-per');
      try {
        var kept = win.localStorage.getItem('ncan-records-book-per');
        if (kept && Number(kept) >= 1) { per.value = kept; }
      } catch (e) { /* not kept */ }
      per.addEventListener('input', function () {
        if (!(Number(per.value) >= 1)) { return; }
        bookPage = 0;
        try { win.localStorage.setItem('ncan-records-book-per', String(bookPer())); } catch (e) { /* not kept */ }
        drawBook();
      });
      var names = $('rec-names');
      names.value = data.names || 'initial';
      $('rec-names-save').addEventListener('click', function () {
        send('/records/settings', { names: names.value, why: $('rec-names-why').value }, $('rec-names-status'), function () {
          $('rec-names-status').textContent = 'Saved: the records page shows the new style within five minutes.';
        });
      });
      var pto = $('rec-proposed-to');
      pto.value = data.proposed_to || 'coach';
      $('rec-proposed-save').addEventListener('click', function () {
        send('/records/settings', { proposed_to: pto.value, why: $('rec-proposed-why').value }, $('rec-proposed-status'), function () {
          $('rec-proposed-status').textContent = 'Saved.';
          load();
        });
      });
      setUpEvidence();
      drawBook();
      drawPlaces();
      loadLinks();
    }

    // the recent changes to the record book, newest first, each with what it changed; undoing
    // one takes the book back to before it (and so undoes those after it), saved as a new version
    var changesPage = 0, CHANGES_PER = 10;
    function drawChanges() {
      var box = $('rec-changes'), hist = data.history || [];
      box.textContent = '';
      if (!hist.length) { box.appendChild(el('p', 'mem-help', 'Nothing has been saved to the record book yet.')); return; }
      var pages = Math.ceil(hist.length / CHANGES_PER);
      changesPage = Math.max(0, Math.min(changesPage, pages - 1));
      var from = changesPage * CHANGES_PER, page = hist.slice(from, from + CHANGES_PER);
      var wrap = el('div', 'table-wrap rec-ch-table');
      var table = el('table', 'schedule');
      table.setAttribute('aria-label', 'Changes to the record book, newest first');
      var head = el('tr');
      ['Version', 'Saved', 'Why', 'What changed', 'Undo'].forEach(function (t) { head.appendChild(el('th', null, t)); });
      var thead = el('thead');
      thead.appendChild(head);
      table.appendChild(thead);
      var tbody = el('tbody');
      page.forEach(function (h, k) {
        var i = from + k;
        var tr = el('tr', i === 0 ? 'is-now' : '');
        var v = el('td', 'rec-ch-table__ver');
        v.setAttribute('data-label', 'Version');
        v.appendChild(el('b', null, String(h.version)));
        if (i === 0) { v.appendChild(el('span', 'rec-change__tag', 'The book now')); }
        tr.appendChild(v);
        var at = String(h.saved_at || '');
        var saved = el('td', 'rec-ch-table__saved');
        saved.setAttribute('data-label', 'Saved');
        saved.appendChild(el('span', null, window.NCANDates.stamp(at)));   // dates.js, as on every admin page
        if (h.saved_by) { saved.appendChild(el('span', 'rec-ch-table__who', h.saved_by)); }
        tr.appendChild(saved);
        var why = el('td', null, versionNote(h));
        why.setAttribute('data-label', 'Why');
        tr.appendChild(why);
        var what = el('td', 'rec-ch-table__what');
        what.setAttribute('data-label', 'What changed');
        var ch = h.changes || [];
        if (ch.length) {
          var ul = el('ul', 'rec-change__list');
          ch.slice(0, 6).forEach(function (c) { ul.appendChild(el('li', null, changeText(c))); });
          if (ch.length > 6) { ul.appendChild(el('li', null, 'and ' + (ch.length - 6) + ' more')); }
          what.appendChild(ul);
        } else {
          what.appendChild(el('span', 'rec-ch-table__none', h.changes ? 'No records changed' : '—'));
        }
        tr.appendChild(what);
        var act = el('td', 'rec-ch-table__act');
        act.setAttribute('data-label', 'Undo');
        tbody.appendChild(tr);
        if (h.can_undo) {
          var said = el('p', 'access-status');
          said.setAttribute('role', 'status');
          var confirmRow = el('tr', 'rec-book-table__edit rec-ch-table__confirm');
          confirmRow.hidden = true;
          var cell = el('td');
          cell.colSpan = 5;
          var confirmBox = el('div', 'rec-change__confirm');
          var go = button(i === 0 ? 'Undo this' : 'Undo this and later', 'btn btn--ghost btn--sm', function () {
            var open = confirmRow.hidden;
            confirmRow.hidden = !open;
            tr.classList.toggle('is-editing', open);
            go.textContent = open ? 'Cancel' : (i === 0 ? 'Undo this' : 'Undo this and later');
            go.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) { confirmBox.querySelector('button').focus(); } else { said.textContent = ''; }
          });
          go.setAttribute('aria-label', i === 0 ? 'Undo version ' + h.version :
            'Undo version ' + h.version + ' and the changes after it');
          go.setAttribute('aria-expanded', 'false');
          var gone = undoneBy(hist, h.version);
          confirmBox.appendChild(el('p', null, 'This takes the record book back to version ' + (h.version - 1) +
            ', undoing ' + (gone.length === 1 ? 'this change' : 'these ' + gone.length + ' changes') + ':'));
          var ul2 = el('ul', 'rec-change__list');
          gone.forEach(function (g) { ul2.appendChild(el('li', null, 'Version ' + g.version + ': ' + versionNote(g))); });
          confirmBox.appendChild(ul2);
          confirmBox.appendChild(el('p', 'mem-help', 'The undo is saved as a new version, so it can be undone too. ' +
            'Proposals ratified or declined in these changes aren’t reopened. The records page shows the result within five minutes.'));
          var row = el('p', 'rec-change__row');
          row.appendChild(button('Yes, go back to version ' + (h.version - 1), 'btn btn--sm', function () {
            send('/records/undo', { version: h.version - 1, since: data.version }, said, function (b) {
              $('rec-changes-status').textContent = 'The record book is back to version ' + (h.version - 1) +
                ' (saved as version ' + b.version + ').';
              changesPage = 0;
              load();
            });
          }));
          row.appendChild(button('Cancel', 'btn btn--ghost btn--sm', function () { go.click(); go.focus(); }));
          confirmBox.appendChild(row);
          confirmBox.appendChild(said);
          cell.appendChild(confirmBox);
          confirmRow.appendChild(cell);
          act.appendChild(go);
          tr.appendChild(act);
          tbody.appendChild(confirmRow);
        } else {
          tr.appendChild(act);
        }
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      box.appendChild(wrap);
      if (pages > 1) {
        wrap.appendChild(pagerBar(changesPage, pages,
          'Versions ' + page[0].version + '–' + page[page.length - 1].version + ' (page ' + (changesPage + 1) + ' of ' + pages + ')',
          function (p) { changesPage = p; drawChanges(); toTable('rec-changes'); }, ['Newest', 'Newer', 'Older', 'Oldest']));
      }
    }

    function load() {
      return N.get('/records/proposals?all=1').then(function (r) {
        data = r;
        whole = data.book || [];
        book = whole.filter(function (r) { return !r.until; });
        var clist = $('claim-cities');
        if (clist) {
          clist.textContent = '';
          cityChoices(data.places, data.meetings).forEach(function (c) {
            var o = el('option');
            o.value = c;
            clist.appendChild(o);
          });
        }
        $('rec-main').hidden = false;
        drawChanged();
        if (!$('rec-book').hidden) { drawBook(); if (canEdit()) { drawPlaces(); } }
        if (canEdit()) { drawChanges(); drawEvidence(); drawUncopied(); linkCount(); }
        editRedraw();
      }, function (e) { $('rec-status').textContent = (e && e.message) || 'Sorry, the records could not be loaded.'; });
    }

    N.staffOnly('coach', { signInWords: 'Club records are looked after by club coaches, the committee and administrators. Sign in with your email address.' }).then(function (me) {
      if (!me) { return; }
      who = me;
      $('admin-status').hidden = true;
      load().then(function () {
        if (!data) { return; }
        setUpClaim();
        if (data.book) { setUpBook(); }
      });
    });
    return true;
  }

  return { FLAGS: FLAGS, plural: plural, windText: windText, windAssisted: windAssisted, windMissing: windMissing, windyProposal: windyProposal, windyHidden: windyHidden, proposalsShown: proposalsShown, ratifiedText: ratifiedText, timelineOf: timelineOf, markStrongest: markStrongest, notesOf: notesOf, prettyDate: prettyDate, slashDates: slashDates, changeText: changeText, versionNote: versionNote, undoneBy: undoneBy, holderName: holderName, linkNote: linkNote, linkSummary: linkSummary, comparedText: comparedText, changedText: changedText,
    flagLabels: flagLabels, eventsFor: eventsFor, sortProposals: sortProposals, groupsOf: groupsOf, seasonOf: seasonOf, seasonsOf: seasonsOf, compareEvents: compareEvents, windWords: windWords, sameAsRecord: sameAsRecord, meetingPlace: meetingPlace, replaceNote: replaceNote, replaceChanges: replaceChanges, meetingChoices: meetingChoices, placeChoices: placeChoices, cityChoices: cityChoices, isRelay: isRelay, claimBody: claimBody, nextStep: nextStep,
    start: start };
}));
