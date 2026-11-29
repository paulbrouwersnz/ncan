/*
  staff-counts.js - what's waiting for an administrator, on the staff tools
  (/me/'s Club tools and /admin/).

  The tool boxes carry hidden count badges (id admin-count-<count>, written from
  partials/staff-tools.json). For an admin, load() asks the API how many are
  waiting:

    review  GET /v1/admin/review  - what the last collect couldn't settle, less
                                    the entries already acted on on this device
                                    (admin.js keeps them in sessionStorage
                                    'ncan-admin-applied' until the next collect)
    recaps  GET /v1/admin/recaps  - meeting recaps three seasons old to look at
    shares  GET /v1/admin/shares  - live shared cards and charts, and whether
                                    season card clips are past 80% of their space

  show() fills the badges and, when anything needs doing, puts a "Waiting for
  you" strip at the top of the tools, each item a link to its tool. Live shares
  only get a badge: nothing about them is waiting. New counts (a coach's, say)
  are one more entry in ITEMS.

  The wording helpers are kept apart from the page so the Node tests can check
  them (tests/js/staff-counts.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANCounts = api;
}(this, function () {
  'use strict';

  var APPLIED = 'ncan-admin-applied';

  // the entries acted on on this device, until a collect has finished since (as admin.js)
  function appliedKeys(storage, collect) {
    var kept = {};
    try { kept = JSON.parse((storage && storage.getItem(APPLIED)) || '{}') || {}; } catch (e) { kept = {}; }
    if (collect && collect.state !== 'running' && collect.finished &&
        kept.since && collect.finished > kept.since) { kept = {}; }
    return kept.keys || [];
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // what can be waiting: its count's name, the tool it links to, the strip's words and
  // what a screen reader hears; `badge` false keeps it off the box (clips has no box)
  var ITEMS = [
    { key: 'review', href: '/admin/review/', words: 'Needs a look',
      said: function (n) { return plural(n, 'thing', 'things') + ' to look at'; } },
    { key: 'recaps', href: '/admin/recaps/', words: 'Recaps to review',
      said: function (n) { return plural(n, 'meeting recap needs', 'meeting recaps need') + ' a look: published three seasons ago'; } },
    { key: 'clips', href: '/admin/shared/', words: 'Clip space over 80%', flag: true, badge: false,
      said: function () { return 'Season card clips are using over 80% of their space'; } }
  ];

  // {review, recaps, shares, clips} -> the strip's items, in order; none when nothing waits
  function waiting(counts) {
    counts = counts || {};
    return ITEMS.filter(function (it) { return counts[it.key] > 0; }).map(function (it) {
      var n = counts[it.key];
      return { key: it.key, href: it.href, words: it.words, count: it.flag ? null : n, said: it.said(n) };
    });
  }

  // the badges on the boxes: {id: [text, aria-label]}
  function badges(counts) {
    counts = counts || {};
    var out = {};
    ITEMS.forEach(function (it) {
      if (it.badge !== false && counts[it.key] > 0) { out['admin-count-' + it.key] = [String(counts[it.key]), it.said(counts[it.key])]; }
    });
    if (counts.shares > 0) {
      out['admin-count-shares'] = [String(counts.shares), plural(counts.shares, 'live share', 'live shares')];
    }
    return out;
  }

  // ------------------------------------------------------------ the page

  // Promise of {review, recaps, shares, clips}; a count that couldn't be fetched is left out
  function load(win) {
    var N = win.NCAN, counts = {};
    var storage = null;
    try { storage = win.sessionStorage; } catch (e) { storage = null; }
    var quiet = function () { /* the boxes still work without the count */ };
    return Promise.all([
      N.get('/admin/review').then(function (r) {
        var done = appliedKeys(storage, r.collect);
        counts.review = (r.items || []).filter(function (i) { return done.indexOf(i.key) === -1; }).length;
      }, quiet),
      N.get('/admin/recaps').then(function (r) { counts.recaps = r.review || 0; }, quiet),
      N.get('/admin/shares').then(function (r) {
        counts.shares = r.live || 0;
        counts.clips = r.clips && r.clips.warn ? 1 : 0;
      }, quiet)
    ]).then(function () { return counts; });
  }

  // the badges, and the strip above the first group of boxes in `where` (the tools' section)
  function show(doc, where, counts) {
    var marks = badges(counts);
    Object.keys(marks).forEach(function (id) {
      var b = doc.getElementById(id);
      if (!b) { return; }
      b.textContent = marks[id][0];
      b.setAttribute('aria-label', marks[id][1]);
      b.hidden = false;
    });
    var old = doc.getElementById('tools-waiting');
    if (old) { old.parentNode.removeChild(old); }
    var items = waiting(counts);
    if (!items.length || !where || !where.querySelector) { return null; }
    var strip = doc.createElement('div');
    strip.id = 'tools-waiting';
    strip.className = 'tools-waiting';
    strip.setAttribute('role', 'status');
    var head = doc.createElement('b');
    head.className = 'tools-waiting__head';
    head.textContent = 'Waiting for you';
    strip.appendChild(head);
    items.forEach(function (it) {
      var a = doc.createElement('a');
      a.href = it.href;
      a.className = 'tools-waiting__item';
      a.setAttribute('aria-label', it.said);
      a.appendChild(doc.createTextNode(it.words));
      if (it.count !== null) {
        var c = doc.createElement('span');
        c.className = 'admin-count';
        c.textContent = String(it.count);
        a.appendChild(doc.createTextNode(' '));
        a.appendChild(c);
      }
      strip.appendChild(a);
    });
    // just above the first group of boxes
    var first = where.querySelector('.admin-tools__group');
    if (first) { first.parentNode.insertBefore(strip, first); } else { where.appendChild(strip); }
    return strip;
  }

  // for an admin: fetch the counts and show them; others have nothing waiting yet
  function start(win, who, where) {
    if (!who || who.role !== 'admin' || !win.NCAN) { return Promise.resolve(null); }
    return load(win).then(function (counts) { return show(win.document, where, counts); });
  }

  return { APPLIED: APPLIED, appliedKeys: appliedKeys, waiting: waiting, badges: badges,
    load: load, show: show, start: start };
}));
