/*
  dates.js - dates and times written the same way on every page (NCANDates).

  The API gives dates as "2026-11-22" and times saved on the server as New
  Zealand wall-clock time, "2026-11-22 09:38" or "2026-11-22T09:38:05". They are
  shown as written, whatever the visitor's own time zone.

    longDate('2026-11-22')        -> "22 November 2026"
    shortDate('2026-11-22')       -> "22 Nov 2026"
    dayDate('2026-11-22')         -> "Sunday 22 November 2026"
    time('09:38')                 -> "9:38 am"
    stamp('2026-11-22 09:38')     -> "22 Nov 2026 at 9:38 am"  (when something was
                                     saved or changed, on the admin pages)
    stamp('2026-11-22')           -> "22 Nov 2026"

  Anything that isn't a date is given back as it came (or '' for nothing).
  MONTHS, SHORT_MONTHS and DAYS are here for pages that need the names.

  Plain functions; tests/js/dates.test.js checks them.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANDates = api; }
}(this, function () {
  'use strict';

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'];
  var SHORT_MONTHS = MONTHS.map(function (m) { return m.slice(0, 3); });
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // "2026-11-22 09:38" -> {y: 2026, m: 11, d: 22, hh: 9, mi: 38}; no time: hh null; not a date: null
  function parts(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(value || '').trim());
    if (!m) { return null; }
    var p = { y: +m[1], m: +m[2], d: +m[3], hh: m[4] === undefined ? null : +m[4], mi: m[5] === undefined ? null : +m[5] };
    var check = new Date(Date.UTC(p.y, p.m - 1, p.d));
    if (check.getUTCMonth() !== p.m - 1 || check.getUTCDate() !== p.d) { return null; }
    return p;
  }
  function weekday(p) { return DAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()]; }

  function longDate(value) {
    var p = parts(value);
    return p ? p.d + ' ' + MONTHS[p.m - 1] + ' ' + p.y : String(value || '');
  }
  function shortDate(value) {
    var p = parts(value);
    return p ? p.d + ' ' + SHORT_MONTHS[p.m - 1] + ' ' + p.y : String(value || '');
  }
  function dayDate(value) {
    var p = parts(value);
    return p ? weekday(p) + ' ' + longDate(value) : String(value || '');
  }
  // "17:05" -> "5:05 pm", "00:30" -> "12:30 am"
  function time(value) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(value || '').trim());
    if (!m || +m[1] > 23 || +m[2] > 59) { return String(value || ''); }
    var h = +m[1];
    return (h % 12 || 12) + ':' + m[2] + (h < 12 ? ' am' : ' pm');
  }
  function stamp(value) {
    var p = parts(value);
    if (!p) { return String(value || ''); }
    var day = shortDate(value);
    if (p.hh === null) { return day; }
    return day + ' at ' + time((p.hh < 10 ? '0' : '') + p.hh + ':' + (p.mi < 10 ? '0' : '') + p.mi);
  }

  return { MONTHS: MONTHS, SHORT_MONTHS: SHORT_MONTHS, DAYS: DAYS, parts: parts, longDate: longDate,
    shortDate: shortDate, dayDate: dayDate, time: time, stamp: stamp };
}));
