/*
  An athlete's club records, as their page shows them: the words for each entry
  ("Club record, set 3 times, since Nov 2024", "Club record 2019–2024", "Record proposed", and a
  wind-assisted result better than the record: "Better than the club record, but wind-assisted …")
  and the chip for each result that set one. The entries come from the API
  (club_record_entries on GET /v1/athletes/<address>, ncan/record_links.py).
  Kept apart from the page so the Node tests can check it (tests/js/record-entries.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANRecordEntries = api; }
}(this, function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function parts(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
    return m ? { y: +m[1], m: +m[2], d: +m[3], t: Date.UTC(+m[1], +m[2] - 1, +m[3]) } : null;
  }
  function monthYear(p) { return MONTHS[p.m - 1] + ' ' + p.y; }

  /* How long a record stood, in words that fit: "2019–2024" across years, "Mar–May 2025"
     or "Mar 2025" within one, "3 weeks in 2025" or "4 days in 2025" under four weeks,
     and the day itself when it was replaced the day it was set. until null: "since Nov 2024". */
  function span(from, until) {
    var a = parts(from);
    if (!a) { return ''; }
    if (!until) { return 'since ' + monthYear(a); }
    var b = parts(until);
    if (!b || b.t < a.t) { return String(a.y); }
    var days = Math.round((b.t - a.t) / 86400000);
    var years = a.y === b.y ? String(a.y) : a.y + '–' + b.y;
    if (days < 1) { return a.d + ' ' + monthYear(a); }
    if (days < 7) { return days + (days === 1 ? ' day in ' : ' days in ') + years; }
    if (days < 28) {
      var w = Math.floor(days / 7);
      return w + (w === 1 ? ' week in ' : ' weeks in ') + years;
    }
    if (a.y !== b.y) { return years; }
    if (a.m === b.m) { return monthYear(a); }
    return MONTHS[a.m - 1] + '–' + MONTHS[b.m - 1] + ' ' + a.y;
  }

  /* Why a wind-assisted result that beat the record isn't one, and, when the record it beat was
     itself wind-assisted, that the rule is new (the record stays). */
  var NOT_ELIGIBLE = 'Wind-assisted (over +2.0 m/s), so it doesn\u2019t qualify for a club record';
  var RULE = 'The current record is wind-assisted too: it was ratified before the club committee agreed ' +
    'that all new club records must be wind-legal.';
  function windWords(e) {
    return NOT_ELIGIBLE + '.' + (e.record_wind_aided ? ' ' + RULE : '');
  }

  /* An entry's status line. */
  function label(e) {
    if (e.state === 'wind') {
      return (e.equals ? 'Equalled the club record' : e.first ? 'The best in this event' : 'Better than the club record') +
        ', but ' + NOT_ELIGIBLE.charAt(0).toLowerCase() + NOT_ELIGIBLE.slice(1);
    }
    if (e.state === 'proposed') {
      return e.equals ? 'Record proposed: equals the club record'
        : e.first ? 'Record proposed: the first in this event' : 'Record proposed';
    }
    var times = e.set > 1 ? ', set ' + e.set + ' times,' : '';
    return 'Club record' + times + ' ' + span(e.from, e.state === 'current' ? null : e.until);
  }

  /* "Grade 9 girls 60m". */
  function title(e) {
    return 'Grade ' + e.grade + ' ' + (e.gender || '') + ' ' + (e.event || '');
  }

  /* The key a result row and a record's result share. */
  function key(date, event, source) { return [date || '', event || '', source || ''].join('|'); }

  /* {key: {state, text, title}} for each result that set (or is proposed as) a club record:
     "Club record" while it stands, "Club record 2019–2024" after, "Record proposed". */
  function chips(entries) {
    var out = {};
    (entries || []).forEach(function (e) {
      (e.marks || []).forEach(function (m) {
        var r = m.result;
        if (!r || !r.source) { return; }
        var c = e.state === 'wind'
          ? { state: 'wind', text: (e.equals ? 'Equalled' : 'Beat') + ' club record \u00b7 wind-assisted, not eligible' }
          : e.state === 'proposed'
          ? { state: 'proposed', text: 'Record proposed' }
          : !m.until ? { state: 'current', text: 'Club record' }
          : { state: 'former', text: 'Club record ' + span(m.date, m.until) };
        c.joint = !!e.joint && c.state !== 'proposed' && c.state !== 'wind';
        c.event = e.event;
        c.title = c.state === 'wind' ? label(e) + '. ' + title(e) + '.' + (e.record_wind_aided ? ' ' + RULE : '')
          : title(e) + (c.joint ? ', a joint record' : '');
        out[key(r.date, r.event, r.source)] = c;
      });
    });
    return out;
  }

  return { span: span, label: label, title: title, key: key, chips: chips, windWords: windWords, RULE: RULE };
}));
