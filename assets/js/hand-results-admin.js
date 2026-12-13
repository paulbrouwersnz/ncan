/*
  hand-results-admin.js - Hand-entered results (/admin/hand-results/): the results
  typed in by hand, for coaches, the committee and club administrators to read,
  and for administrators to add, edit, delete, change a whole meeting, and undo.

  Everything comes from the club's API (see assets/js/ncan-account.js):
    GET  /v1/hand-results               a page of results, filtered and sorted, with
                                        each one's problems and a count of each kind
    GET  /v1/hand-results/{rid}         one result and every change to it
    GET  /v1/hand-results/meetings      every meeting the results come from
    GET  /v1/hand-results/changes       the change log, a page at a time
    GET  /v1/hand-results/export        administrators: what's shown, as CSV or JSON
    POST /v1/hand-results               administrators: add a result
    POST /v1/hand-results/{rid}         ... edit or delete one (with the version read)
    POST /v1/hand-results/meeting       ... rename, re-date, re-type, re-source, check or delete a meeting
    POST /v1/hand-results/undo          ... undo a change
    POST /v1/hand-results/import        ... upload a meeting's results (checked first, nothing
                                            saved while any row has an error)
    GET|POST /v1/hand-results/apply     ... Apply now: a collect, so changes reach athlete pages
    POST /v1/records/evidence/upload    ... a PDF of a source that blocks downloads
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };

  function el(tag, cls, text) { return NCANUI.el(tag, cls, text); }   // ui.js
  function button(words, onClick, cls) {
    var b = el('button', cls || 'btn btn--ghost btn--sm', words);
    b.type = 'button';
    b.addEventListener('click', function () { onClick(b); });
    return b;
  }

  // The kinds of problem the API finds (ncan/hand_checks.py), in the order shown.
  var KINDS = [
    ['missing', 'Missing field'], ['unreadable', 'Unreadable result'], ['bad_date', 'Bad date'],
    ['unknown_event', 'Unknown event'], ['bad_grade', 'Bad grade or gender'], ['bad_place', 'Bad place'],
    ['bad_value', 'Not an accepted value'], ['no_page', 'Won’t reach a page'],
    ['no_birth_year', 'No birth year'], ['no_wind', 'No wind'], ['strong_wind', 'Very strong wind'],
    ['out_of_line', 'Out of line'], ['sprints', 'Sprints disagree'],
    ['grade_differs', 'Grade or gender differs'], ['places', 'Places disagree'],
    ['duplicate', 'Possible duplicate'], ['source', 'No club copy of the source']
  ];
  var KIND_WORDS = {};
  KINDS.forEach(function (k) { KIND_WORDS[k[0]] = k[1]; });
  var ERRORS = { missing: 1, unreadable: 1, bad_date: 1, unknown_event: 1, bad_grade: 1, bad_place: 1, bad_value: 1 };
  function kindWords(k) { return KIND_WORDS[k] || k; }
  // The API sends the counts as [{kind, results}]: {kind: results}.
  function countsOf(list) {
    var out = {};
    if (Array.isArray(list)) {
      list.forEach(function (c) { if (c && c.kind) { out[c.kind] = c.results; } });
    } else if (list && typeof list === 'object') { out = list; }
    return out;
  }

  var TYPES = ['Interclub', 'Championships', 'School', 'Colgate Games', 'Masters', 'Twilight',
               'Quadrathon', 'Relays', 'Sub-centre', 'Cross country', 'Road', 'Trail'];

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function prettyDate(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : (d || '');
  }
  function prettyWhen(at) {   // dates.js: "22 Nov 2026 at 9:38 am", as on every admin page
    return window.NCANDates.stamp(at);
  }
  function windWords(w) {
    if (w === null || w === undefined || w === '') { return ''; }
    var n = +w;
    return isNaN(n) ? String(w) : (n > 0 ? '+' : '') + n.toFixed(1);
  }
  // A list of query words, leaving out the empty ones.
  function query(o) {
    var parts = [];
    Object.keys(o).forEach(function (k) {
      if (o[k] !== '' && o[k] !== null && o[k] !== undefined) {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(o[k]));
      }
    });
    return parts.length ? '?' + parts.join('&') : '';
  }

  // A change: {status, body} from the API; the API's own words on a refusal.
  // (A 429 already shows the shared "too many changes" dialog: ncan-account.js.)
  function send(path, data) {
    return NCAN.send(path, data).then(function (r) {
      if (r.status >= 400) {
        var e = new Error((r.body && r.body.error) || 'Sorry, that could not be saved.');
        e.status = r.status;
        e.body = r.body || {};
        throw e;
      }
      return r.body;
    }, function (e) { throw e; });
  }

  /* The pager: First, Previous, where we are, Next, Last ---------------------- */
  // Pages count from 1. The buttons match the record book's.
  function pager(page, pages, where, go) {
    var bar = el('div', 'rec-pager rec-pager--end');
    var left = el('div', 'rec-pager__side rec-pager__side--start');
    var right = el('div', 'rec-pager__side rec-pager__side--end');
    function b(text, label, to, off) {
      var btn = button(text, function () { go(to); }, 'btn btn--ghost btn--sm');
      btn.setAttribute('aria-label', label);
      btn.disabled = off;
      return btn;
    }
    left.appendChild(b('« First', 'First page', 1, page <= 1));
    left.appendChild(b('← Previous', 'Previous page', page - 1, page <= 1));
    right.appendChild(b('Next →', 'Next page', page + 1, page >= pages));
    right.appendChild(b('Last »', 'Last page', pages, page >= pages));
    bar.appendChild(left);
    bar.appendChild(el('p', 'rec-pager__where', where));
    bar.appendChild(right);
    return bar;
  }
  function count(n) { return Number(n).toLocaleString('en-NZ'); }
  function perPage(id, key, fallback, max, changed) {
    var box = $(id);
    try { var kept = window.localStorage.getItem(key); if (kept) { box.value = kept; } } catch (e) { /* not kept */ }
    function value() {
      var n = Math.round(Number(box.value));
      return n >= 1 ? Math.min(n, max) : fallback;
    }
    var later;
    box.addEventListener('input', function () {
      clearTimeout(later);
      later = setTimeout(function () {
        try { window.localStorage.setItem(key, String(value())); } catch (e) { /* not kept */ }
        changed();
      }, 300);
    });
    return value;
  }
  function toTop(id) {
    var box = $(id);
    if (box && box.getBoundingClientRect().top < 0) { box.scrollIntoView({ block: 'start' }); }
  }

  // A reason box and a button that stays off until there is a reason (and, with
  // `tick`, a tick): the shape of every change on this page.
  function askWhy(label, go, opts) {
    opts = opts || {};
    var box = el('div', 'hr-ask');
    var p = el('p', 'field field--grow');
    var id = 'hr-why-' + Math.random().toString(36).slice(2);
    var lab = el('label', null, opts.prompt || 'Why (kept in the change log)');
    lab.htmlFor = id;
    var input = el('input');
    input.type = 'text';
    input.id = id;
    input.maxLength = opts.max || 300;
    p.appendChild(lab);
    p.appendChild(input);
    box.appendChild(p);
    var tick = null;
    if (opts.tick) {
      var tl = el('label', 'hr-tick');
      tick = el('input');
      tick.type = 'checkbox';
      tl.appendChild(tick);
      tl.appendChild(document.createTextNode(' ' + opts.tick));
      box.appendChild(tl);
    }
    var acts = el('p', 'hr-acts');
    var go_ = button(label, function () {
      go_.disabled = true;
      status.textContent = 'Saving…';
      go(input.value.trim()).then(function () { status.textContent = ''; }, function (e) {
        status.textContent = (e && e.message) || 'Sorry, that could not be saved.';
        ready();
      });
    }, opts.danger ? 'btn btn--sm btn--danger' : 'btn btn--sm');
    acts.appendChild(go_);
    if (opts.cancel) { acts.appendChild(button('Cancel', opts.cancel)); }
    box.appendChild(acts);
    var status = el('p', 'access-status');
    status.setAttribute('role', 'status');
    box.appendChild(status);
    function ready() { go_.disabled = !input.value.trim() || (tick && !tick.checked); }
    input.addEventListener('input', ready);
    if (tick) { tick.addEventListener('change', ready); }
    ready();
    box.focusFirst = function () { input.focus(); };
    return box;
  }

  /* Results -------------------------------------------------------------------- */
  var state = { sort: '', page: 1, problem: '' };
  var FIELDS = ['q', 'meeting', 'season', 'kind', 'grade', 'gender', 'event', 'from', 'to', 'status', 'notes'];
  var ticked = {};          // rid -> its row's open warnings, for the bulk bar (this page only)
  var isAdmin = false;
  var asked = 0;          // only the latest answer is drawn

  function filters() {
    var f = {};
    FIELDS.forEach(function (k) { f[k] = ($('hr-' + k).value || '').trim(); });
    f.problem = state.problem;
    f.sort = state.sort;
    return f;
  }

  // Columns: [words, the API's sort name or null].
  var COLS = [['Date', 'date'], ['Athlete', 'athlete'], ['Event', 'event'], ['Result', null],
              ['Wind', null], ['Grade', 'grade'], ['Meeting', 'meeting'], ['Problems', 'problems']];

  function sortHead(words, key) {
    var th = el('th');
    th.scope = 'col';
    if (!key) { th.textContent = words; return th; }
    var on = state.sort.replace(/^-/, '') === key || (!state.sort && key === 'date');
    var down = state.sort === '-' + key || (!state.sort && key === 'date');
    if (on) { th.setAttribute('aria-sort', down ? 'descending' : 'ascending'); }
    var b = el('button', 'ath-sort' + (on ? ' is-active' : ''), words);
    b.type = 'button';
    b.appendChild(el('span', 'ath-sort__arrow', on ? (down ? '▼' : '▲') : '↕'));
    b.addEventListener('click', function () {
      // date and problems start newest (most) first; the rest A to Z
      var newestFirst = key === 'date' || key === 'problems';
      if (on) { state.sort = down ? key : '-' + key; }
      else { state.sort = newestFirst ? '-' + key : key; }
      state.page = 1;
      loadResults().then(function () {
        var again = document.querySelector('#hr-list .ath-sort.is-active');
        if (again) { again.focus(); }
      });
    });
    th.appendChild(b);
    return th;
  }

  function problemChips(counts) {
    var box = $('hr-problems');
    box.textContent = '';
    var kinds = KINDS.filter(function (k) { return counts[k[0]]; });
    if (!kinds.length && !state.problem) { return; }
    box.appendChild(el('span', 'hr-problems__label', 'Show only:'));
    function chip(key, words, n) {
      var b = el('button', 'hr-chip' + (state.problem === key ? ' is-on' : ''), words);
      b.type = 'button';
      b.setAttribute('aria-pressed', state.problem === key ? 'true' : 'false');
      if (n !== null) { b.appendChild(el('span', 'hr-chip__n', String(n))); }
      b.addEventListener('click', function () {
        state.problem = state.problem === key ? '' : key;
        state.page = 1;
        loadResults();
      });
      box.appendChild(b);
    }
    chip('any', 'Any problem', null);
    chip('none', 'No problems', null);
    kinds.forEach(function (k) { chip(k[0], k[1], counts[k[0]]); });
    if (state.problem && !counts[state.problem] && state.problem !== 'any' && state.problem !== 'none') {
      chip(state.problem, kindWords(state.problem), 0);
    }
  }

  function drawResults(r) {
    problemChips(countsOf(r.counts));
    var from = (r.page - 1) * r.per_page + 1;
    var to = Math.min(r.total, r.page * r.per_page);
    $('hr-summary').textContent = r.total ? (r.total === 1 ? '1 result.' : count(r.total) + ' results.') : 'No results match.';
    var out = $('hr-list');
    out.textContent = '';
    if (!r.results.length) { return; }
    var table = el('table', 'schedule hr-results');
    var thead = el('thead');
    var hr = el('tr');
    if (isAdmin) {
      var all = el('th', 'hr-tick-cell');
      all.scope = 'col';
      var ab = el('input');
      ab.type = 'checkbox';
      ab.setAttribute('aria-label', 'Tick every result on this page');
      ab.checked = r.results.length > 0 && r.results.every(function (x) { return ticked[x.rid]; });
      ab.addEventListener('change', function () {
        r.results.forEach(function (x) { if (ab.checked) { ticked[x.rid] = x.problems || []; } else { delete ticked[x.rid]; } });
        $('hr-list').querySelectorAll('tbody .hr-tick-cell input').forEach(function (b) { b.checked = ab.checked; });
        bulkBar();
      });
      all.appendChild(ab);
      hr.appendChild(all);
    }
    COLS.forEach(function (c) { hr.appendChild(sortHead(c[0], c[1])); });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el('tbody');
    r.results.forEach(function (x) {
      var tr = el('tr');
      var probs = x.problems || [];
      var open = probs.filter(function (p) { return !p.resolved; });
      if (open.some(function (p) { return p.level === 'error'; })) { tr.className = 'hr-row--error'; }
      else if (open.length) { tr.className = 'hr-row--warning'; }
      if (isAdmin) {
        var tc = el('td', 'hr-tick-cell');
        var tb = el('input');
        tb.type = 'checkbox';
        tb.checked = !!ticked[x.rid];
        tb.setAttribute('aria-label', 'Tick ' + (x.athlete || x.rid) + ', ' + (x.event_shown || x.event || ''));
        tb.addEventListener('change', function () {
          if (tb.checked) { ticked[x.rid] = probs; } else { delete ticked[x.rid]; }
          bulkBar();
        });
        tb.addEventListener('dblclick', function (e) { e.stopPropagation(); });
        tc.appendChild(tb);
        tr.appendChild(tc);
      }
      if (isAdmin) {
        tr.tabIndex = 0;
        tr.title = 'Double-click, or press Enter, to edit';
        tr.addEventListener('dblclick', function () { openOne(x.rid, true); });
        tr.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && e.target === tr) { openOne(x.rid, true); }
        });
      }
      tr.appendChild(el('td', null, prettyDate(x.date)));
      var who = el('td');
      var name = button(x.athlete || '—', function () { openOne(x.rid); }, 'hr-link');
      name.title = 'See ' + x.rid + ' and its changes';
      who.appendChild(name);
      if (x.page) {
        who.appendChild(document.createTextNode(' '));
        var a = el('a', 'hr-page', 'page');
        a.href = '/athlete/#/' + (x.address || x.page);
        who.appendChild(a);
      }
      tr.appendChild(who);
      tr.appendChild(el('td', null, x.event_shown || x.event));
      tr.appendChild(el('td', 'hr-num', x.mark));
      tr.appendChild(el('td', 'hr-num', windWords(x.wind)));
      tr.appendChild(el('td', null, [x.grade, x.gender].filter(Boolean).join(' ') || x.division || ''));
      tr.appendChild(el('td', 'hr-meeting', x.meeting));
      var pc = el('td');
      if (probs.length) {
        var ul = el('ul', 'hr-probs');
        probs.forEach(function (p) {
          var li = el('li', 'hr-prob hr-prob--' + (p.resolved ? 'resolved' : p.level), (p.resolved ? '✓ ' : '') + kindWords(p.kind));
          li.title = p.resolved ? 'Resolved by ' + p.resolved.by + ': ' + p.resolved.why : p.text;
          ul.appendChild(li);
        });
        pc.appendChild(ul);
      }
      if (x.notes && x.notes.length) {
        var nn = el('span', 'hr-notes-n', '✎ ' + x.notes.length);
        nn.title = x.notes.length === 1 ? '1 note' : x.notes.length + ' notes';
        pc.appendChild(nn);
      }
      tr.appendChild(pc);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    out.appendChild(table);
    if (r.pages > 1) {
      out.appendChild(pager(r.page, r.pages, 'Results ' + count(from) + '–' + count(to) + ' of ' + count(r.total),
                            function (p) {
        state.page = p;
        loadResults().then(function () { toTop('hr-list'); });
      }));
    }
  }

  // With rows ticked: mark one kind of warning resolved on them all (or open it again),
  // with one reason.
  function bulkBar() {
    var bar = $('hr-bulk');
    if (!bar) { return; }
    var rids = Object.keys(ticked);
    bar.textContent = '';
    bar.hidden = !rids.length;
    if (!rids.length) { return; }
    var openKinds = {}, doneKinds = {};
    rids.forEach(function (rid) {
      (ticked[rid] || []).forEach(function (p) {
        if (ERRORS[p.kind]) { return; }
        var into = p.resolved ? doneKinds : openKinds;
        into[p.kind] = (into[p.kind] || 0) + 1;
      });
    });
    bar.appendChild(el('p', 'hr-bulk__n', rids.length === 1 ? '1 result ticked' : rids.length + ' results ticked'));
    var p = el('p', 'field');
    var lab = el('label', null, 'Do');
    var sel = el('select');
    sel.id = 'hr-bulk-do';
    lab.htmlFor = sel.id;
    function opt(value, words) { var o = el('option', null, words); o.value = value; sel.appendChild(o); }
    KINDS.forEach(function (k) {
      if (openKinds[k[0]]) { opt('resolve:' + k[0], 'Mark “' + k[1] + '” resolved (' + openKinds[k[0]] + ')'); }
    });
    KINDS.forEach(function (k) {
      if (doneKinds[k[0]]) { opt('reopen:' + k[0], 'Open “' + k[1] + '” again (' + doneKinds[k[0]] + ')'); }
    });
    p.appendChild(lab);
    p.appendChild(sel);
    var clear = button('Untick all', function () {
      ticked = {};
      $('hr-list').querySelectorAll('.hr-tick-cell input').forEach(function (b) { b.checked = false; });
      bulkBar();
    }, 'btn btn--ghost btn--sm');
    if (!sel.options.length) {
      bar.appendChild(el('p', 'hr-note', 'None of the ticked results has a warning to resolve. Errors are fixed by editing.'));
      bar.appendChild(clear);
      return;
    }
    bar.appendChild(p);
    var ask = askWhy('Do it', function (why) {
      var v = sel.value.split(':');
      return send('/hand-results/resolve', { rids: rids, kind: v[1], why: why, reopen: v[0] === 'reopen' }).then(function (r) {
        var n = (r && r.rids || []).length;
        refreshAll();
        $('hr-summary').textContent = (n === 1 ? '1 result' : n + ' results') + (v[0] === 'reopen' ? ' opened again.' : ' marked resolved.');
      });
    }, { prompt: 'Why (kept in the change log), for example “Checked against the PDF: correct”' });
    bar.appendChild(ask);
    bar.appendChild(clear);
  }

  function exportLinks(f) {
    if (!isAdmin) { return; }
    var q = {};
    Object.keys(f).forEach(function (k) { if (k !== 'sort') { q[k] = f[k]; } });
    q.format = 'csv';
    $('hr-export-csv').href = NCAN.api + '/hand-results/export' + query(q);
    q.format = 'json';
    $('hr-export-json').href = NCAN.api + '/hand-results/export' + query(q);
    $('hr-export').hidden = false;
  }

  /* The address: the tab and the results' filters, so a list can be shared with
     another admin: /admin/hand-results/#/2025-26/track/grade-12/girls/event/long-jump/search/smith
     (assets/js/filter-address.js). Also meeting/<its name>, from-2025-11-01, to-...,
     resolved or all-problems, with-notes or without-notes; meetings or changes first
     for those tabs. Written as the filters change, without new steps in the history. */
  var ADDR = window.NCANFilterAddress;
  var STATUS_PART = { resolved: 'resolved', all: 'all-problems' };
  var NOTES_PART = { yes: 'with-notes', no: 'without-notes' };
  var tabNow = 'results';
  function seasonPart(v) { return v ? v.replace('/', '-') : ''; }
  function address() {
    if (!ADDR) { return ''; }
    var v = function (k) { return ($('hr-' + k).value || '').trim(); };
    var parts = [];
    if (tabNow !== 'results') { parts.push(tabNow); }
    if (v('season')) { parts.push(seasonPart(v('season'))); }
    if (v('kind')) { parts.push(ADDR.slug(v('kind'))); }
    if (v('grade')) { parts.push('grade-' + v('grade')); }
    if (v('gender')) { parts.push(v('gender')); }
    if (v('meeting') && ADDR.slug(v('meeting'))) { parts.push('meeting', ADDR.slug(v('meeting'))); }
    if (v('event') && ADDR.slug(v('event'))) { parts.push('event', ADDR.slug(v('event'))); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(v('from'))) { parts.push('from-' + v('from')); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(v('to'))) { parts.push('to-' + v('to')); }
    if (STATUS_PART[v('status')]) { parts.push(STATUS_PART[v('status')]); }
    if (NOTES_PART[v('notes')]) { parts.push(NOTES_PART[v('notes')]); }
    return ADDR.build(parts, v('q'));
  }
  function writeAddress() { if (ADDR) { ADDR.write(address()); } }
  // the address's filters into the boxes; false when it says nothing (the page's own
  // links within it, #main, are left alone)
  function fromAddress() {
    if (!ADDR || /^#[^/]/.test(location.hash)) { return false; }
    var a = ADDR.parse(location.hash), parts = a.parts;
    var set = { season: '', kind: '', grade: '', gender: '', meeting: '', event: '', from: '', to: '', status: '', notes: '', q: a.search };
    var tab = 'results';
    var pick = function (id, part) {
      var hit = '';
      Array.prototype.forEach.call($('hr-' + id).options, function (o) {
        if (!hit && o.value && (id === 'season' ? seasonPart(o.value) : ADDR.slug(o.value)) === part) { hit = o.value; }
      });
      return hit;
    };
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], d = /^(from|to)-(\d{4}-\d{2}-\d{2})$/.exec(p), g = /^grade-(\d+)$/.exec(p);
      if (i === 0 && TABS.indexOf(p) !== -1) { tab = p; }
      else if (p === 'meeting' && parts[i + 1]) {
        var slug = parts[++i];
        set.meeting = '';
        meetings.forEach(function (m) { if (!set.meeting && ADDR.slug(m.meeting) === slug) { set.meeting = m.meeting; } });
        if (!set.meeting) { set.meeting = slug.replace(/-/g, ' '); }
      }
      else if (p === 'event' && parts[i + 1]) { set.event = parts[++i].replace(/-/g, ' '); }
      else if (d) { set[d[1]] = d[2]; }
      else if (g) { set.grade = pick('grade', g[1]); }
      else if (ADDR.gender(p)) { set.gender = ADDR.gender(p); }
      else if (p === 'resolved' || p === 'all-problems') { set.status = p === 'resolved' ? 'resolved' : 'all'; }
      else if (p === 'with-notes' || p === 'without-notes') { set.notes = p === 'with-notes' ? 'yes' : 'no'; }
      else if (pick('season', p)) { set.season = pick('season', p); }
      else if (pick('kind', p)) { set.kind = pick('kind', p); }
    }
    Object.keys(set).forEach(function (k) { $('hr-' + k).value = set[k]; });
    state.page = 1;
    showTab(tab);
    return true;
  }

  function loadResults() {
    writeAddress();
    var f = filters();
    var q = {};
    Object.keys(f).forEach(function (k) { q[k] = f[k]; });
    q.page = state.page;
    q.per_page = resultsPer();
    var mine = ++asked;
    $('hr-summary').textContent = 'Loading…';
    exportLinks(f);
    return NCAN.get('/hand-results' + query(q)).then(function (r) {
      if (mine !== asked) { return; }
      ticked = {};
      bulkBar();
      drawResults(r);
    }, function (e) {
      if (mine !== asked) { return; }
      $('hr-list').textContent = '';
      $('hr-summary').textContent = (e && e.message) || 'Sorry, the results could not be loaded.';
    });
  }

  var typing;
  var resultsPer = function () { return 50; };
  function setUpFilters() {
    FIELDS.forEach(function (k) {
      var box = $('hr-' + k);
      var later = box.tagName === 'INPUT' && (box.type === 'search' || box.type === 'text');
      box.addEventListener(later ? 'input' : 'change', function () {
        clearTimeout(typing);
        typing = setTimeout(function () { state.page = 1; loadResults(); }, later ? 350 : 0);
      });
    });
    $('hr-filters').addEventListener('submit', function (e) { e.preventDefault(); });
    resultsPer = perPage('hr-per', 'ncan-hand-results-per', 50, 500, function () { state.page = 1; loadResults(); });
    $('hr-clear').addEventListener('click', function () {
      FIELDS.forEach(function (k) { $('hr-' + k).value = ''; });
      state.problem = '';
      state.page = 1;
      loadResults();
    });
  }

  // Everything changed: the list, the meetings and the change log are read again.
  function refreshAll() {
    loadResults();
    loadMeetings();
    if (changesLoaded) { loadChanges(); }
    applyState();            // the bar at the bottom: how many changes Apply now would bring on
  }

  /* One result: its fields, problems and history; an administrator edits it ------ */
  // [field, words, how it's typed: text | number | date | select list]
  var EDITABLE = [
    ['athlete', 'Athlete', 'text'], ['date', 'Date', 'date'], ['meeting', 'Meeting', 'text'],
    ['type', 'Meeting type', TYPES], ['oos', 'Where it was run', ['', 'Cross country', 'Road', 'Trail']],
    ['event', 'Event', 'text'], ['mark', 'Result', 'text'], ['wind', 'Wind (m/s)', 'number'],
    ['place', 'Place', 'number'], ['of', 'Of', 'number'], ['grade', 'Grade', ['', '7', '8', '9', '10', '11', '12', '13', '14']],
    ['gender', 'Girls or boys', ['', 'girls', 'boys']], ['division', 'Division', 'text'], ['team', 'Team', 'text'],
    ['implement', 'Implement', 'text'], ['source', 'Source (web address)', 'text']
  ];
  var NUMERIC = { wind: true, place: true, of: true, grade: true };
  var SHOWN_TOO = [['rid', 'Id'], ['added', 'Added'], ['added_by', 'Added by'], ['changed', 'Changed'],
                   ['changed_by', 'Changed by']];

  function openDialog(head) {
    var d = $('hr-one');
    $('hr-one-head').textContent = head;
    $('hr-one-out').textContent = 'Loading…';
    if (d.showModal && !d.open) { d.showModal(); } else { d.setAttribute('open', ''); }
  }

  function openOne(rid, edit, note) {
    openDialog(rid);
    NCAN.get('/hand-results/' + encodeURIComponent(rid)).then(function (r) { drawOne(r, edit, note); }, function (e) {
      $('hr-one-out').textContent = (e && e.message) || 'Sorry, that result could not be loaded.';
    });
  }

  // The API answers {result, history}.
  function drawOne(r, edit, note) {
    var x = (r && r.result) || r || {};
    var hist = (r && r.history) || [];
    $('hr-one-head').textContent = (x.athlete || x.rid) + ', ' + (x.event_shown || x.event || '');
    var out = $('hr-one-out');
    out.textContent = '';
    if (note) { out.appendChild(el('p', 'hr-note-box', note)); }
    if (isAdmin && edit) {
      out.appendChild(editForm(x, function (saved, words) { drawOne(saved, false, words); refreshAll(); },
                               function () { drawOne(r, false); }));
    } else {
      out.appendChild(fieldList(x));
      if (isAdmin) {
        var acts = el('p', 'hr-acts');
        acts.appendChild(button('Edit', function () { drawOne(r, true); }, 'btn btn--sm'));
        var delBox = el('div');
        acts.appendChild(button('Delete…', function () {
          delBox.textContent = '';
          var ask = askWhy('Delete the result', function (why) {
            return send('/hand-results/' + x.rid, { 'delete': true, version: x.version, why: why }).then(function () {
              $('hr-one-out').textContent = '';
              $('hr-one-out').appendChild(el('p', 'hr-note-box', x.rid + ' is deleted. Undo it under Changes if that was a mistake.'));
              refreshAll();
            }, conflict);
          }, { tick: 'Yes, delete this result', danger: true, cancel: function () { delBox.textContent = ''; } });
          delBox.appendChild(ask);
          ask.focusFirst();
        }, 'btn btn--ghost btn--sm'));
        out.appendChild(acts);
        out.appendChild(delBox);
      }
    }
    var probs = x.problems || [];
    out.appendChild(el('h3', null, probs.length ? 'Problems' : 'No problems found'));
    if (probs.length) {
      var ul = el('ul', 'hr-one-probs');
      probs.forEach(function (p) {
        var li = el('li', 'hr-prob--' + (p.resolved ? 'resolved' : p.level));
        li.appendChild(el('strong', null, kindWords(p.kind) + (p.level === 'error' ? ' (error)' : '') + ': '));
        li.appendChild(document.createTextNode(p.text));
        if (p.resolved) {
          li.appendChild(el('span', 'hr-resolved', 'Resolved by ' + p.resolved.by + ', ' + prettyWhen(p.resolved.at) +
                                                     ': “' + p.resolved.why + '”'));
        }
        if (isAdmin && p.kind === 'source' && !p.resolved && x.source) {
          // a page that blocks downloads: the administrator's own PDF of it, as the club's copy
          var pick = el('input');
          pick.type = 'file';
          pick.accept = 'application/pdf,image/png,image/jpeg,image/webp';
          pick.hidden = true;
          var upStatus = el('span', 'access-status');
          upStatus.setAttribute('role', 'status');
          var ub = button('Upload a PDF of the source…', function () { pick.click(); }, 'btn btn--ghost btn--sm hr-resolve');
          pick.addEventListener('change', function () {
            var f = pick.files && pick.files[0];
            if (!f) { return; }
            ub.disabled = true;
            upStatus.textContent = 'Uploading…';
            upStatus.classList.add('is-busy');
            NCAN.sendFile('/records/evidence/upload?url=' + encodeURIComponent(x.source) + '&name=' +
                          encodeURIComponent(f.name), f).then(function (res) {
              upStatus.classList.remove('is-busy');
              if (res.status >= 400) {
                ub.disabled = false;
                upStatus.textContent = (res.body && res.body.error) || 'Sorry, that could not be uploaded.';
                return;
              }
              openOne(x.rid, false, 'The PDF is kept as the club’s copy of ' + x.source + ', for every result from it.');
              refreshAll();
            }, function (e) {
              ub.disabled = false;
              upStatus.classList.remove('is-busy');
              upStatus.textContent = (e && e.message) || 'Sorry, that could not be uploaded.';
            });
          });
          li.appendChild(ub);
          li.appendChild(pick);
          li.appendChild(upStatus);
        }
        if (isAdmin && p.level === 'warning') {
          var box = el('div');
          var b = button(p.resolved ? 'Open again…' : 'Mark resolved…', function () {
            b.hidden = true;
            box.textContent = '';
            var ask = askWhy(p.resolved ? 'Open it again' : 'Mark resolved', function (why) {
              return send('/hand-results/resolve', { rids: [x.rid], kind: p.kind, why: why, reopen: !!p.resolved })
                .then(function () { openOne(x.rid); refreshAll(); });
            }, { prompt: p.resolved ? 'Why open it again?' : 'Why is it fine? For example “Checked against the PDF: correct”',
                 cancel: function () { box.textContent = ''; b.hidden = false; } });
            box.appendChild(ask);
            ask.focusFirst();
          }, 'btn btn--ghost btn--sm hr-resolve');
          li.appendChild(b);
          li.appendChild(box);
        }
        ul.appendChild(li);
      });
      out.appendChild(ul);
    }
    var notes = (x.notes || []).slice().reverse();
    out.appendChild(el('h3', null, notes.length ? 'Notes' : 'No notes'));
    if (notes.length) {
      var nl = el('ul', 'hr-notes');
      notes.forEach(function (n) {
        var li = el('li', 'hr-change');
        li.appendChild(el('p', null, n.text));
        li.appendChild(el('p', 'hr-change__by', prettyWhen(n.at) + ' by ' + n.by));
        nl.appendChild(li);
      });
      out.appendChild(nl);
    }
    if (isAdmin) {
      var noteBox = el('div');
      var nb = button('Add a note…', function () {
        nb.hidden = true;
        noteBox.textContent = '';
        var ask = askWhy('Add the note', function (text) {
          return send('/hand-results/note', { rid: x.rid, text: text }).then(function (got) {
            drawOne(got, false);
            refreshAll();
          });
        }, { prompt: 'Note (kept with the result, with who and when)', max: 1000,
             cancel: function () { noteBox.textContent = ''; nb.hidden = false; } });
        noteBox.appendChild(ask);
        ask.focusFirst();
      }, 'btn btn--ghost btn--sm');
      out.appendChild(nb);
      out.appendChild(noteBox);
    }
    out.appendChild(el('h3', null, 'Changes'));
    if (!hist.length) { out.appendChild(el('p', 'mem-help', 'None yet.')); return; }
    var hl = el('ul', 'hr-history');
    hist.forEach(function (c) { hl.appendChild(changeItem(c)); });
    out.appendChild(hl);
  }

  // A 409: the result changed (or went) since it was read: show it as it is now.
  function conflict(e) {
    if (e && e.status === 409) {
      var now = e.body && e.body.result;
      if (now && now.rid) {
        openOne(now.rid, false, 'Not saved: someone changed this result while you were editing it. Here it is as it ' +
          'stands now. Make your change again if it’s still needed.');
        refreshAll();
        return Promise.reject(new Error(e.message));
      }
    }
    return Promise.reject(e);
  }

  // the source box's label carries a link to what's typed in it, kept in step as it changes
  function sourceLink(lab, box) {
    var a = el('a', 'hr-source-link', 'Open');
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('aria-label', 'Open the source in a new tab');
    function update() {
      var u = box.value.trim();
      var ok = /^https?:\/\/\S+$/i.test(u);
      a.hidden = !ok;
      if (ok) { a.href = u; a.title = u; } else { a.removeAttribute('href'); }
    }
    // a click on the link opens it, without moving into the box
    a.addEventListener('click', function (e) { e.stopPropagation(); });
    box.addEventListener('input', update);
    lab.appendChild(document.createTextNode(' '));
    lab.appendChild(a);
    update();
  }

  function fieldList(x) {
    var dl = el('dl', 'hr-fields');
    EDITABLE.concat(SHOWN_TOO).forEach(function (f) {
      var v = x[f[0]];
      if (v === null || v === undefined || v === '') { return; }
      if (f[0] === 'date') { v = prettyDate(v); }
      if (f[0] === 'added' || f[0] === 'changed') { v = prettyWhen(v); }
      if (f[0] === 'wind') { v = windWords(v); }
      dl.appendChild(el('dt', null, f[1]));
      var dd = el('dd');
      if (f[0] === 'source' && /^https?:\/\//.test(v)) {
        var a = el('a', null, v);
        a.href = v;
        a.rel = 'noopener';
        a.target = '_blank';
        dd.appendChild(a);
      } else { dd.textContent = String(v); }
      dl.appendChild(dd);
    });
    if (x.rid) {
      dl.appendChild(el('dt', null, 'Athlete page'));
      var pd = el('dd');
      if (x.page) {
        var pa = el('a', null, x.address || String(x.page));
        pa.href = '/athlete/#/' + (x.address || x.page);
        pd.appendChild(pa);
      } else { pd.textContent = x.lands || 'None'; }
      dl.appendChild(pd);
    }
    return dl;
  }

  // The fields to send: changed ones only for an edit (an emptied one is taken off),
  // the filled ones for a new result. Numbers go as numbers.
  // Where it was run follows a cross country, road or trail type: a meeting of that type
  // can only have been run there. Any other type (a Championships, say) leaves it open.
  var OFF_TRACK = { 'Cross country': true, 'Road': true, 'Trail': true };
  function lockWhere(typeBox, whereBox) {
    var note = el('span', 'hr-where-note', ' (set by the type)');
    note.hidden = true;
    var lab = whereBox.parentNode.querySelector('label');
    (lab || whereBox.parentNode).appendChild(note);
    function set(v) {
      if (whereBox.value === v) { return; }
      whereBox.value = v;
      whereBox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function sync() {
      var t = typeBox.value;
      var locked = !!OFF_TRACK[t];
      if (locked) { set(t); }
      // the type set it and now doesn't: back to Track, to choose again
      else if (whereBox.disabled) { set(''); }
      whereBox.disabled = locked;
      note.hidden = !locked;
    }
    typeBox.addEventListener('change', sync);
    sync();
    return sync;
  }

  function changedFields(x, form, isNew) {
    var out = {};
    EDITABLE.forEach(function (f) {
      var box = form.querySelector('[name="' + f[0] + '"]');
      var v = box.value.trim();
      var was = x[f[0]] === null || x[f[0]] === undefined ? '' : String(x[f[0]]);
      if (!isNew && v === was) { return; }
      if (isNew && v === '') { return; }
      out[f[0]] = v === '' ? null : (NUMERIC[f[0]] && !isNaN(+v) ? +v : v);
    });
    return out;
  }

  function editForm(x, saved, cancel) {
    var isNew = !x.rid;
    var form = el('form', 'hr-edit');
    form.noValidate = true;
    form.autocomplete = 'off';
    var grid = el('div', 'hr-edit__grid');
    EDITABLE.forEach(function (f) {
      var p = el('p', 'field');
      var id = 'hr-f-' + f[0];
      var lab = el('label', null, f[1]);
      lab.htmlFor = id;
      var box;
      var v = x[f[0]] === null || x[f[0]] === undefined ? '' : String(x[f[0]]);
      if (Array.isArray(f[2])) {
        box = el('select');
        var opts = f[2].slice();
        if (v && opts.indexOf(v) === -1) { opts.push(v); }        // keep what's stored, even if unusual
        if (opts[0] !== '') { opts.unshift(''); }
        opts.forEach(function (o) {
          var op = el('option', null, o || (f[0] === 'oos' ? 'Track' : '—'));
          op.value = o;
          box.appendChild(op);
        });
      } else {
        box = el('input');
        box.type = f[2] === 'date' ? 'date' : 'text';
        if (f[2] === 'number') { box.inputMode = 'decimal'; }
      }
      box.id = id;
      box.name = f[0];
      box.value = v;
      p.appendChild(lab);
      p.appendChild(box);
      if (f[0] === 'source') { sourceLink(lab, box); }
      grid.appendChild(p);
    });
    form.appendChild(grid);
    lockWhere(form.querySelector('[name="type"]'), form.querySelector('[name="oos"]'));
    form.appendChild(el('p', 'mem-help', isNew
      ? 'Athlete, date, meeting, meeting type, event, result and source are needed. The result is checked before it’s saved.'
      : 'Clear a box to take that field off. The result is checked again before it’s saved.'));
    var ask = askWhy(isNew ? 'Add the result' : 'Save the changes', function (why) {
      var fields = changedFields(x, form, isNew);
      if (!Object.keys(fields).length) {
        return Promise.reject(new Error(isNew ? 'Fill in the result first.' : 'Nothing has changed.'));
      }
      if (isNew) {
        return send('/hand-results', { results: [fields], why: why }).then(function (r) {
          var rid = r.rids && r.rids[0];
          return NCAN.get('/hand-results/' + rid).then(function (one) {
            saved(one, rid + ' is added. It reaches the athlete pages after the next collect.');
          });
        });
      }
      return send('/hand-results/' + x.rid, { fields: fields, version: x.version, why: why }).then(function (r) {
        saved(r, 'Saved. It reaches the athlete pages after the next collect.');
      }, conflict);
    }, { cancel: cancel });
    form.appendChild(ask);
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    setTimeout(function () { var first = form.querySelector('input,select'); if (first) { first.focus(); } }, 0);
    return form;
  }

  function addResult() {
    openDialog('Add a result');
    var out = $('hr-one-out');
    out.textContent = '';
    var blank = {};
    var m = ($('hr-meeting').value || '').trim();
    var known = meetings.filter(function (x) { return x.meeting === m; })[0];
    if (known) {               // start from the meeting being looked at
      blank.meeting = known.meeting;
      if (known.from === known.to) { blank.date = known.from; }
      if ((known.types || []).length === 1) { blank.type = known.types[0]; }
      if ((known.sources || []).length === 1) { blank.source = known.sources[0]; }
    }
    out.appendChild(editForm(blank, function (one, words) { drawOne(one, false, words); refreshAll(); },
                             function () { $('hr-one').close(); }));
  }

  /* The change log --------------------------------------------------------------- */
  var ACTIONS = { move: 'Moved from the file in git', add: 'Added', 'import': 'Imported',
                  edit: 'Edited', 'delete': 'Deleted', undo: 'Undid a change', meeting: 'Changed a meeting',
                  note: 'Added a note', resolve: 'Marked resolved', reopen: 'Opened again' };
  var SET_WORDS = { meeting: 'renamed to', date: 'date', type: 'type', source: 'source' };
  function changeItem(c, withUndo) {
    var li = el('li', 'hr-change');
    var head = el('p', 'hr-change__head');
    var what = ACTIONS[c.action] || c.action;
    if (c.action === 'meeting' && c.deleted) { what = 'Deleted a meeting'; }
    if (c.kind && (c.action === 'resolve' || c.action === 'reopen')) { what += ' (' + kindWords(c.kind) + ')'; }
    head.appendChild(el('strong', null, what));
    var n = c.results || (c.rids || []).length;
    if (c.action === 'meeting') {
      var bits = [c.meeting];
      Object.keys(c.sets || {}).forEach(function (k) {
        bits.push((SET_WORDS[k] || k) + ' ' + (k === 'date' ? prettyDate(c.sets[k]) : c.sets[k]));
      });
      if (!(c.sets && c.sets.meeting) && c.checked && c.checked.before.join('|') !== c.checked.after.join('|')) {
        bits.push(c.checked.after.length > c.checked.before.length ? 'put on the checked list' : 'taken off the checked list');
      }
      head.appendChild(document.createTextNode(': ' + bits.join(', ') +
        (n ? ' (' + n + (n === 1 ? ' result' : ' results') + ')' : '')));
    } else if (c.athlete) { head.appendChild(document.createTextNode(': ' + c.athlete)); }
    else if (n) { head.appendChild(document.createTextNode(': ' + n + (n === 1 ? ' result' : ' results'))); }
    if (c.undoes) { head.appendChild(document.createTextNode(' (change ' + c.undoes + ')')); }
    li.appendChild(head);
    li.appendChild(el('p', 'hr-change__by', 'Change ' + c.id + ', ' + prettyWhen(c.at) + (c.by ? ' by ' + c.by : '')));
    if (c.why) { li.appendChild(el('p', 'hr-change__why', '“' + c.why + '”')); }
    if (c.fields && c.fields.length) {
      var ul = el('ul', 'hr-change__fields');
      c.fields.forEach(function (f) {
        ul.appendChild(el('li', null, f.field + ': ' + (f.before === null || f.before === undefined ? '—' : f.before) +
          ' → ' + (f.after === null || f.after === undefined ? '—' : f.after)));
      });
      li.appendChild(ul);
    }
    if (withUndo && isAdmin && c.can_undo) {
      var box = el('div');
      var undo = button('Undo this change…', function () {
        undo.hidden = true;
        box.textContent = '';
        var ask = askWhy('Undo it', function (why) {
          return send('/hand-results/undo', { log: c.id, why: why }).then(function () { refreshAll(); });
        }, { cancel: function () { box.textContent = ''; undo.hidden = false; } });
        box.appendChild(ask);
        ask.focusFirst();
      });
      li.appendChild(undo);
      li.appendChild(box);
    } else if (withUndo && isAdmin && c.action !== 'move') {
      li.appendChild(el('p', 'hr-note', 'Can’t be undone now: something it changed has changed since. Undo the later change first.'));
    }
    return li;
  }

  var changePage = 1;
  var changesLoaded = false;
  function loadChanges() {
    var out = $('hr-change-out');
    out.textContent = 'Loading…';
    return NCAN.get('/hand-results/changes' + query({ page: changePage })).then(function (r) {
      out.textContent = '';
      if (!r.changes.length) { out.appendChild(el('p', 'rec-book-table__none', 'No changes yet.')); return; }
      var ul = el('ul', 'hr-history');
      r.changes.forEach(function (c) { ul.appendChild(changeItem(c, true)); });
      out.appendChild(ul);
      if (r.pages > 1) {
        var cf = (r.page - 1) * r.per_page + 1, ct = Math.min(r.total, r.page * r.per_page);
        out.appendChild(pager(r.page, r.pages, 'Changes ' + count(cf) + '–' + count(ct) + ' of ' + count(r.total), function (p) {
          changePage = p;
          loadChanges().then(function () { toTop('hr-change-out'); });
        }));
      }
    }, function (e) { out.textContent = (e && e.message) || 'Sorry, the changes could not be loaded.'; });
  }

  /* Meetings -------------------------------------------------------------------- */
  var meetings = [];
  function dateSpan(m) {
    if (!m.from) { return ''; }
    return m.from === m.to ? prettyDate(m.from) : prettyDate(m.from) + ' – ' + prettyDate(m.to);
  }

  // An administrator's changes to one meeting, in a row under it.
  function meetingForm(m, close) {
    var box = el('div', 'hr-meeting-edit');
    var grid = el('div', 'hr-edit__grid');
    function field(name, words, input) {
      var p = el('p', 'field');
      var id = 'hr-m-' + name;
      var lab = el('label', null, words);
      lab.htmlFor = id;
      input.id = id;
      p.appendChild(lab);
      p.appendChild(input);
      grid.appendChild(p);
      return input;
    }
    var nameBox = el('input'); nameBox.type = 'text'; nameBox.value = m.meeting;
    field('name', 'Name', nameBox);
    var dateBox = el('input'); dateBox.type = 'date';
    var oneDay = m.from && m.from === m.to;
    dateBox.value = oneDay ? m.from : '';
    dateBox.disabled = !oneDay && m.results > 0;
    field('date', oneDay || !m.results ? 'Date' : 'Date (more than one day: change each result)', dateBox);
    var typeBox = el('select');
    var types = TYPES.slice();
    (m.types || []).forEach(function (t) { if (types.indexOf(t) === -1) { types.push(t); } });
    [''].concat(types).forEach(function (t) {
      var o = el('option', null, t || ((m.types || []).length > 1 ? 'Mixed: leave as they are' : '—'));
      o.value = t;
      typeBox.appendChild(o);
    });
    typeBox.value = (m.types || []).length === 1 ? m.types[0] : '';
    field('type', 'Type', typeBox);
    var sourceBox = el('input'); sourceBox.type = 'text';
    sourceBox.value = (m.sources || []).length === 1 ? m.sources[0] : '';
    sourceBox.placeholder = (m.sources || []).length > 1 ? 'More than one: leave empty to keep them' : '';
    field('source', 'Source (web address)', sourceBox);
    box.appendChild(grid);
    var tl = el('label', 'hr-tick');
    var checkedBox = el('input'); checkedBox.type = 'checkbox'; checkedBox.checked = !!m.checked;
    tl.appendChild(checkedBox);
    tl.appendChild(document.createTextNode(' On the checked list (every club result in it has been read)'));
    box.appendChild(tl);

    var ask = askWhy('Save the changes', function (why) {
      var body = { meeting: m.meeting, why: why };
      if (nameBox.value.trim() && nameBox.value.trim() !== m.meeting) { body.name = nameBox.value.trim(); }
      if (!dateBox.disabled && dateBox.value && dateBox.value !== (oneDay ? m.from : '')) { body.date = dateBox.value; }
      if (typeBox.value && !((m.types || []).length === 1 && m.types[0] === typeBox.value)) { body.type = typeBox.value; }
      if (sourceBox.value.trim() && !((m.sources || []).length === 1 && m.sources[0] === sourceBox.value.trim())) {
        body.source = sourceBox.value.trim();
      }
      if (checkedBox.checked !== !!m.checked) { body.checked = checkedBox.checked; }
      if (Object.keys(body).length === 2) { return Promise.reject(new Error('Nothing has changed.')); }
      return send('/hand-results/meeting', body).then(function () { refreshAll(); });
    }, { cancel: close });
    box.appendChild(ask);

    if (m.results) {
      var delBox = el('div');
      var del = button('Delete the meeting…', function () {
        del.hidden = true;
        delBox.textContent = '';
        delBox.appendChild(askWhy('Delete all ' + m.results + (m.results === 1 ? ' result' : ' results'), function (why) {
          return send('/hand-results/meeting', { meeting: m.meeting, 'delete': true, why: why }).then(function () {
            refreshAll();
          });
        }, { tick: 'Yes, delete every result of ' + m.meeting, danger: true,
             cancel: function () { delBox.textContent = ''; del.hidden = false; } }));
      }, 'btn btn--ghost btn--sm');
      box.appendChild(del);
      box.appendChild(delBox);
    }
    setTimeout(function () { nameBox.focus(); }, 0);
    return box;
  }

  // [words, sort key, first direction: 1 A to Z / smallest, -1 newest / most]
  var COLS_M = [['Date', 'date', -1], ['Meeting', 'meeting', 1], ['Type', 'type', 1], ['Results', 'results', -1],
                ['With problems', 'with_problems', -1], ['Without a page', 'without_page', -1], ['Checked', 'checked', -1]];
  var NAMES = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  var mSort = { key: 'date', dir: -1 }, mPage = 1;
  var meetingsPer = function () { return 25; };
  function mValue(m, key) {
    if (key === 'date') { return m.from || ''; }
    if (key === 'type') { return (m.types || []).join(', '); }
    if (key === 'checked') { return m.checked ? 1 : 0; }
    if (key === 'meeting') { return m.meeting; }
    return m[key] || 0;
  }
  function mCompare(a, b) {
    var x = mValue(a, mSort.key), y = mValue(b, mSort.key);
    var c = mSort.dir * (typeof x === 'number' ? x - y : NAMES.compare(x, y));
    // ties: newest first, then by name
    return c || NAMES.compare(b.from || '', a.from || '') || NAMES.compare(a.meeting, b.meeting);
  }
  var M_ONLY = [['hr-m-problems', function (m) { return m.with_problems > 0; }],
                ['hr-m-nopage', function (m) { return m.without_page > 0; }],
                ['hr-m-unchecked', function (m) { return !m.checked; }],
                ['hr-m-empty', function (m) { return !m.results; }]];
  function shownMeetings() {
    var q = $('hr-m-find').value.trim().toLowerCase();
    var type = $('hr-m-type').value;
    return meetings.filter(function (m) {
      if (q && (m.meeting + ' ' + dateSpan(m) + ' ' + (m.from || '')).toLowerCase().indexOf(q) === -1) { return false; }
      if (type && (m.types || []).indexOf(type) === -1) { return false; }
      return M_ONLY.every(function (o) { return !$(o[0]).checked || o[1](m); });
    }).sort(mCompare);
  }
  function mHead(c) {
    var th = el('th');
    th.scope = 'col';
    var on = mSort.key === c[1];
    if (on) { th.setAttribute('aria-sort', mSort.dir > 0 ? 'ascending' : 'descending'); }
    var b = el('button', 'ath-sort' + (on ? ' is-active' : ''), c[0]);
    b.type = 'button';
    b.appendChild(el('span', 'ath-sort__arrow', on ? (mSort.dir > 0 ? '▲' : '▼') : '↕'));
    b.addEventListener('click', function () {
      if (on) { mSort.dir = -mSort.dir; } else { mSort.key = c[1]; mSort.dir = c[2]; }
      mPage = 1;
      drawMeetings();
      var again = document.querySelector('#hr-meeting-out .ath-sort.is-active');
      if (again) { again.focus(); }
    });
    th.appendChild(b);
    return th;
  }
  function drawMeetings() {
    var out = $('hr-meeting-out');
    out.textContent = '';
    // the tab's badge: every meeting
    $('hr-tab-meetings-n').textContent = meetings.length ? count(meetings.length) : '';
    // each filter box shows how many it would show, and hides when that's none
    M_ONLY.forEach(function (o) {
      var n = meetings.filter(o[1]).length;
      $(o[0] + '-n').textContent = ' (' + count(n) + ')';
      if (!n) { $(o[0]).checked = false; }
      $(o[0]).closest('p').hidden = !n;
    });
    var types = {};
    meetings.forEach(function (m) { (m.types || []).forEach(function (t) { types[t] = true; }); });
    var sel = $('hr-m-type'), had = sel.value;
    sel.textContent = '';
    [''].concat(Object.keys(types).sort(NAMES.compare)).forEach(function (t) {
      var o = el('option', null, t || 'Any');
      o.value = t;
      sel.appendChild(o);
    });
    sel.value = types[had] ? had : '';

    var shown = shownMeetings();
    $('hr-m-summary').textContent = shown.length === meetings.length
      ? count(meetings.length) + (meetings.length === 1 ? ' meeting.' : ' meetings.')
      : count(shown.length) + ' of ' + count(meetings.length) + ' meetings.';
    if (!shown.length) {
      out.appendChild(el('p', 'rec-book-table__none', meetings.length
        ? 'No meetings match. Clear the Find box or the ticked boxes to see them all.' : 'No meetings yet.'));
      return;
    }
    var per = meetingsPer(), pages = Math.max(1, Math.ceil(shown.length / per));
    if (mPage > pages) { mPage = pages; }
    var from = (mPage - 1) * per;
    var page = shown.slice(from, from + per);

    var table = el('table', 'schedule hr-meetings');
    var thead = el('thead');
    var tr = el('tr');
    COLS_M.forEach(function (c) { tr.appendChild(mHead(c)); });
    if (isAdmin) { var blank = el('th'); blank.scope = 'col'; blank.appendChild(el('span', 'visually-hidden', 'Change')); tr.appendChild(blank); }
    thead.appendChild(tr);
    table.appendChild(thead);
    var tbody = el('tbody');
    page.forEach(function (m) {
      var row = el('tr');
      row.appendChild(el('td', null, dateSpan(m)));
      var mc = el('td');
      if (m.results) {
        mc.appendChild(button(m.meeting, function () {
          FIELDS.forEach(function (k) { $('hr-' + k).value = ''; });
          $('hr-meeting').value = m.meeting;
          state.problem = '';
          state.page = 1;
          showTab('results');
          loadResults();
        }, 'hr-link'));
      } else {
        mc.appendChild(document.createTextNode(m.meeting));
        mc.appendChild(el('span', 'hr-note', ' No club results.'));
      }
      row.appendChild(mc);
      row.appendChild(el('td', null, (m.types || []).join(', ')));
      row.appendChild(el('td', 'hr-num', String(m.results)));
      row.appendChild(el('td', 'hr-num' + (m.with_problems ? ' hr-warn' : ''), m.with_problems ? String(m.with_problems) : ''));
      row.appendChild(el('td', 'hr-num' + (m.without_page ? ' hr-warn' : ''), m.without_page ? String(m.without_page) : ''));
      row.appendChild(el('td', null, m.checked ? 'Yes' : ''));
      tbody.appendChild(row);
      if (isAdmin) {
        var ac = el('td');
        var formRow = el('tr', 'hr-meeting-edit-row');
        formRow.hidden = true;
        var cell = el('td');
        cell.colSpan = COLS_M.length + 1;
        formRow.appendChild(cell);
        var edit = button('Change', function () {
          var open = formRow.hidden;
          formRow.hidden = !open;
          edit.textContent = open ? 'Cancel' : 'Change';
          edit.setAttribute('aria-expanded', open ? 'true' : 'false');
          cell.textContent = '';
          if (open) {
            cell.appendChild(meetingForm(m, function () {
              formRow.hidden = true;
              edit.textContent = 'Change';
              edit.setAttribute('aria-expanded', 'false');
              edit.focus();
            }));
          }
        });
        edit.setAttribute('aria-expanded', 'false');
        ac.appendChild(edit);
        row.appendChild(ac);
        tbody.appendChild(formRow);
      }
    });
    table.appendChild(tbody);
    out.appendChild(table);
    if (pages > 1) {
      out.appendChild(pager(mPage, pages, 'Meetings ' + count(from + 1) + '–' + count(from + page.length) + ' of ' +
                            count(shown.length), function (p) {
        mPage = p;
        drawMeetings();
        toTop('hr-meeting-out');
      }));
    }
  }
  function setUpMeetingFilters() {
    var later;
    $('hr-m-find').addEventListener('input', function () {
      clearTimeout(later);
      later = setTimeout(function () { mPage = 1; drawMeetings(); }, 200);
    });
    $('hr-m-type').addEventListener('change', function () { mPage = 1; drawMeetings(); });
    M_ONLY.forEach(function (o) { $(o[0]).addEventListener('change', function () { mPage = 1; drawMeetings(); }); });
    meetingsPer = perPage('hr-m-per', 'ncan-hand-results-meetings-per', 25, 500, function () { mPage = 1; drawMeetings(); });
  }
  var seasonsDone = false;
  function loadMeetings() {
    return NCAN.get('/hand-results/meetings').then(function (r) {
      meetings = r.meetings || [];
      var list = $('hr-meeting-list');
      list.textContent = '';
      var seasons = {};
      meetings.forEach(function (m) {
        var o = el('option');
        o.value = m.meeting;
        list.appendChild(o);
        if (!m.from) { return; }
        // a season runs April to March: 2024/25 from April 2024
        var y = +m.from.slice(0, 4), mo = +m.from.slice(5, 7);
        seasons[mo >= 4 ? y : y - 1] = true;
      });
      if (!seasonsDone) {
        seasonsDone = true;
        var sel = $('hr-season');
        Object.keys(seasons).sort().reverse().forEach(function (s) {
          var w = s + '/' + String(+s + 1).slice(2);
          var o = el('option', null, w);
          o.value = w;
          sel.appendChild(o);
        });
      }
      drawMeetings();
    }, function () { $('hr-meeting-out').textContent = 'Sorry, the meetings could not be loaded.'; });
  }

  /* Upload: a meeting's results from a CSV file, or rows pasted from a spreadsheet ---- */
  // The import's columns (ncan/hand_import.py), for a blank file to start from.
  var TEMPLATE = 'athlete,event,result,gender,grade,division,wind,place,of,round,implement,date,source\r\n';
  var upText = '';          // what was checked: the file's text or the rows pasted
  var upReport = null;
  var UP_BOXES = ['hr-up-file', 'hr-up-text', 'hr-up-meeting', 'hr-up-type', 'hr-up-date', 'hr-up-source', 'hr-up-oos'];

  function upMeeting() {
    return { meeting: $('hr-up-meeting').value.trim(), type: $('hr-up-type').value, date: $('hr-up-date').value,
             source: $('hr-up-source').value.trim(), oos: $('hr-up-oos').value };
  }
  function upRead() {
    var f = $('hr-up-file').files && $('hr-up-file').files[0];
    if (f) { return f.text(); }
    return Promise.resolve($('hr-up-text').value);
  }
  // Anything changed after a check: it must be checked again before it's added.
  function upStale() {
    if (!upReport) { return; }
    upReport = null;
    $('hr-up-out').textContent = '';
    $('hr-up-summary').textContent = 'Changed since the check: check it again.';
  }
  function setUpUpload() {
    var sel = $('hr-up-type');
    TYPES.forEach(function (t) { var o = el('option', null, t); o.value = t; sel.appendChild(o); });
    $('hr-up-template').href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE);
    lockWhere(sel, $('hr-up-oos'));
    UP_BOXES.forEach(function (id) {
      $(id).addEventListener('input', upStale);
      $(id).addEventListener('change', upStale);
    });
    $('hr-up-check').addEventListener('click', upCheck);
    $('hr-up-clear').addEventListener('click', function () {
      $('hr-up-form').reset();
      $('hr-up-type').dispatchEvent(new Event('change'));   // unlock Where it was run again
      upReport = null;
      $('hr-up-out').textContent = '';
      $('hr-up-summary').textContent = '';
    });
  }
  function upCheck() {
    var btn = $('hr-up-check');
    btn.disabled = true;
    upReport = null;
    $('hr-up-out').textContent = '';
    $('hr-up-summary').textContent = 'Checking every row…';
    $('hr-up-summary').classList.add('is-busy');
    upRead().then(function (text) {
      upText = text;
      return send('/hand-results/import', { text: text, meeting: upMeeting(), check: true });
    }).then(function (rep) {
      btn.disabled = false;
      $('hr-up-summary').classList.remove('is-busy');
      upReport = rep;
      drawReport(rep, true);
    }, function (e) {
      btn.disabled = false;
      $('hr-up-summary').classList.remove('is-busy');
      $('hr-up-summary').textContent = (e && e.message) || 'Sorry, that could not be checked.';
    });
  }
  function plural(n, one) { return count(n) + ' ' + one + (n === 1 ? '' : 's'); }
  function drawReport(rep, onlyProblems) {
    var out = $('hr-up-out');
    out.textContent = '';
    var n = rep.results || 0;
    $('hr-up-summary').textContent = plural(n, 'result') + ': ' + (rep.errors
      ? plural(rep.errors, 'error') + ' to fix in the file. Nothing is saved while there are any.'
      : rep.warnings ? 'no errors, and ' + plural(rep.warnings, 'warning') + ' to look at.' : 'no problems found.');
    if ((rep.file || []).length) {
      out.appendChild(el('h3', null, 'Problems with the file'));
      var fl = el('ul', 'hr-one-probs');
      rep.file.forEach(function (t) { fl.appendChild(el('li', 'hr-prob--error', t)); });
      out.appendChild(fl);
    }
    var srcs = rep.sources || [];
    var missing = srcs.filter(function (s) { return !s.copy; }).length;
    if (missing) {
      out.appendChild(el('p', 'mem-help', (srcs.length === 1 ? 'Its source has' : missing + ' of its ' + srcs.length +
        ' sources have') + ' no club copy yet: the club keeps a copy when the results are added. A website that blocks ' +
        'downloads (Athletic.net, SportSplits) needs a PDF of the page uploaded: open a result and use “Upload a PDF of the source”.'));
    }
    var rows = rep.rows || [];
    var withProblems = rows.filter(function (row) { return (row.problems || []).length; }).length;
    if (rows.length) {
      if (withProblems && withProblems < rows.length) {
        var lab = el('label', 'hr-tick');
        var only = el('input');
        only.type = 'checkbox';
        only.checked = onlyProblems;
        only.addEventListener('change', function () { drawReport(rep, only.checked); });
        lab.appendChild(only);
        lab.appendChild(document.createTextNode(' Only the ' + plural(withProblems, 'row') + ' with problems'));
        var p = el('p', 'rec-show__all');
        p.appendChild(lab);
        out.appendChild(p);
      }
      var wrap = el('div', 'table-wrap hr-table');
      var table = el('table', 'schedule hr-results hr-up-rows');
      var head = el('tr');
      ['Line', 'Athlete', 'Event', 'Result', 'Date', 'Lands on', 'Problems'].forEach(function (w) {
        var th = el('th', null, w);
        th.scope = 'col';
        head.appendChild(th);
      });
      var thead = el('thead');
      thead.appendChild(head);
      table.appendChild(thead);
      var tbody = el('tbody');
      rows.forEach(function (row) {
        var probs = row.problems || [];
        if (onlyProblems && withProblems && !probs.length) { return; }
        var x = row.result || {};
        var tr = el('tr');
        if (probs.some(function (p) { return p.level === 'error'; })) { tr.className = 'hr-row--error'; }
        else if (probs.length) { tr.className = 'hr-row--warning'; }
        var lands = row.name ? row.name : row.page ? 'Page ' + row.page : 'No page';
        [String(row.line), x.athlete || '', (x.event || '') + (x.round ? ' (' + x.round + ')' : ''),
         (x.mark || '') + (x.wind ? ' ' + windWords(x.wind) : ''), prettyDate(x.date), lands].forEach(function (v, i) {
          var td = el('td', null, v);
          td.setAttribute('data-label', ['Line', 'Athlete', 'Event', 'Result', 'Date', 'Lands on'][i]);
          tr.appendChild(td);
        });
        var pc = el('td');
        pc.setAttribute('data-label', 'Problems');
        if (probs.length) {
          var ul = el('ul', 'hr-one-probs hr-up-probs');
          probs.forEach(function (p) {
            var li = el('li', 'hr-prob--' + p.level);
            li.appendChild(el('strong', null, kindWords(p.kind) + (p.level === 'error' ? ' (error)' : '') + ': '));
            li.appendChild(document.createTextNode(p.text));
            ul.appendChild(li);
          });
          pc.appendChild(ul);
        } else { pc.textContent = '–'; }
        tr.appendChild(pc);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      out.appendChild(wrap);
    }
    if (rep.errors || !n) { return; }
    var ask = askWhy('Add the ' + plural(n, 'result'), function (why) {
      return send('/hand-results/import', { text: upText, meeting: upMeeting(), why: why,
                                            warnings_seen: !!rep.warnings }).then(function (got) {
        upReport = null;
        $('hr-up-form').reset();
        $('hr-up-type').dispatchEvent(new Event('change'));   // unlock Where it was run again
        out.textContent = '';
        $('hr-up-summary').textContent = '';
        out.appendChild(addedBox(got));
        refreshAll();
      });
    }, { prompt: 'Why (kept in the change log), for example “Colgate Games 2023, from the published results”',
         tick: rep.warnings ? 'I’ve looked at the warnings: add them anyway' : null });
    out.appendChild(ask);
  }

  // What an upload added, with Apply now and Undo right there (so nobody has to find the bar at the top).
  function addedBox(got) {
    var box = el('div', 'hr-done');
    var p = el('p', 'hr-done__words');
    p.appendChild(el('strong', null, 'Added ' + plural(got.results, 'result') + '.'));
    p.appendChild(document.createTextNode(' They’re saved, but not on the athlete pages yet. Applying takes about a minute.'));
    box.appendChild(p);
    var go = button('Apply now', applyNow, 'btn btn--accent btn--sm js-apply-done');
    box.appendChild(go);
    var more = el('div', 'hr-done__undo');
    var undo = button('Undo', function () {
      undo.hidden = true;
      var ask = askWhy('Undo the upload', function (why) {
        return send('/hand-results/undo', { log: got.log, why: why }).then(function () {
          box.textContent = '';
          box.appendChild(el('p', 'hr-done__words', 'Undone: the ' + plural(got.results, 'result') + ' are no longer saved.'));
          refreshAll();
        });
      }, { cancel: function () { more.textContent = ''; undo.hidden = false; } });
      more.appendChild(ask);
      ask.focusFirst();
    });
    box.appendChild(undo);
    box.appendChild(more);
    return box;
  }

  /* Apply now: a collect, so the changes reach the athlete pages ------------------ */
  var applyTimer;
  function applyWords(st) {
    var c = (st && st.collect) || {};
    if (st && st.running) {
      return 'Bringing the changes onto the athlete pages' + (c.started ? ' (started ' + prettyWhen(c.started) + ')' : '') +
        '. This takes a few minutes.';
    }
    if (c.state === 'failed') {
      return 'The last update of the athlete pages stopped' + (c.finished ? ' (' + prettyWhen(c.finished) + ')' : '') +
        (c.message ? ': ' + c.message : '') + '.';
    }
    if (c.finished) { return 'Athlete pages last updated ' + prettyWhen(c.finished) + '. Changes since then show after Apply now.'; }
    return 'Changes show on the athlete pages after Apply now.';
  }
  var applyLast = null;
  // The bar at the bottom of the screen: while changes wait for Apply now, or while it runs.
  function dockWords(st, running) {
    if (running) { return 'Bringing the changes onto the athlete pages. This takes about a minute.'; }
    var w = st && st.waiting;
    var n = w ? (w.results || w.changes || 0) : 0;
    if (!n) { return ''; }
    return w.results ? plural(w.results, 'changed result') + (w.results === 1 ? ' isn’t' : ' aren’t') + ' on the athlete pages yet.'
      : plural(w.changes, 'change') + (w.changes === 1 ? ' isn’t' : ' aren’t') + ' on the athlete pages yet.';
  }
  function drawDock(st, running) {
    var words = dockWords(st, running);
    $('hr-dock').hidden = !words;
    document.body.classList.toggle('has-hr-dock', !!words);
    $('hr-dock-words').textContent = words;
    $('hr-dock-words').classList.toggle('is-busy', running);
    $('hr-dock-go').disabled = running;
    $('hr-dock-go').textContent = running ? 'Applying…' : 'Apply now';
  }
  function drawApply(st) {
    applyLast = st;
    var running = !!(st && st.running);
    drawDock(st, running);
    var applied = !running && st && st.waiting && !st.waiting.changes;
    Array.prototype.forEach.call(document.querySelectorAll('.js-apply-done'), function (b) {
      b.disabled = running || !!applied;
      b.textContent = running ? 'Applying…' : applied ? 'On the athlete pages' : 'Apply now';
    });
    $('hr-apply').hidden = false;
    $('hr-apply-words').textContent = applyWords(st);
    $('hr-apply-words').classList.toggle('is-busy', running);
    $('hr-apply-go').disabled = running;
    $('hr-apply-go').textContent = running ? 'Applying…' : 'Apply now';
    clearTimeout(applyTimer);
    if (running) { applyTimer = setTimeout(applyState, 5000); }
  }
  function applyState() {
    if (!isAdmin) { return Promise.resolve(); }
    return NCAN.get('/hand-results/apply').then(drawApply, function () { /* the line stays as it was */ });
  }
  function applyNow() {
    $('hr-apply-go').disabled = true;
    $('hr-dock-go').disabled = true;
    send('/hand-results/apply', {}).then(drawApply, function (e) {
      if (e && e.status === 409 && e.body && e.body.collect) { drawApply(e.body); return; }
      $('hr-apply-words').textContent = (e && e.message) || 'Sorry, that could not be started.';
      $('hr-apply-go').disabled = false;
      $('hr-dock-go').disabled = false;
    });
  }

  /* Tabs ------------------------------------------------------------------------- */
  var TABS = ['results', 'meetings', 'changes'];
  function showTab(name) {
    TABS.forEach(function (t) {
      var on = t === name;
      $('hr-tab-' + t).setAttribute('aria-selected', on ? 'true' : 'false');
      $('hr-tab-' + t).tabIndex = on ? 0 : -1;
      $('hr-' + t).hidden = !on;
    });
    if (name === 'changes' && !changesLoaded) { changesLoaded = true; loadChanges(); }
    tabNow = name;
    writeAddress();
  }
  function setUpTabs() {
    TABS.forEach(function (t, i) {
      var b = $('hr-tab-' + t);
      b.addEventListener('click', function () { showTab(t); });
      b.addEventListener('keydown', function (e) {
        var j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
        if (j === null) { return; }
        j = (j + TABS.length) % TABS.length;
        showTab(TABS[j]);
        $('hr-tab-' + TABS[j]).focus();
      });
    });
    $('hr-one-close').addEventListener('click', function () { $('hr-one').close(); });
    $('hr-one').addEventListener('click', function (e) { if (e.target === $('hr-one')) { $('hr-one').close(); } });
  }

  /* Start ------------------------------------------------------------------------ */
  if (window.NCANHandResultsTest) {
    window.NCANHandResultsTest.api = { prettyDate: prettyDate, windWords: windWords, query: query,
                                       kindWords: kindWords, countsOf: countsOf, changedFields: changedFields };
    return;
  }
  NCAN.staffOnly('coach').then(function (who) {
    if (!who) { return; }
    isAdmin = NCAN.atLeast(who, 'admin');
    if (isAdmin) {
      $('hr-help').textContent = 'Double-click a result, or select it and press Enter, to edit it. Every change asks why, ' +
        'is checked before it’s saved, and can be undone under Changes. Changes reach the athlete pages when you press ' +
        'Apply now (or at the next collect).';
      $('hr-add').hidden = false;
      $('hr-add').addEventListener('click', addResult);
      TABS.push('upload');
      $('hr-tab-upload').hidden = false;
      setUpUpload();
      $('hr-apply-go').addEventListener('click', applyNow);
      $('hr-dock-go').addEventListener('click', applyNow);
      applyState();
    }
    setUpTabs();
    setUpFilters();
    setUpMeetingFilters();
    // a link's filters need the meetings (a meeting is named by its name in lowercase
    // words) and the seasons, so the list is read after them when there are any
    var linked = ADDR && /^#\//.test(location.hash);
    var first = linked ? loadMeetings().then(function () { fromAddress(); return loadResults(); })
                       : Promise.all([loadMeetings(), loadResults()]);
    window.addEventListener('hashchange', function () {
      if (!/^#[^/]/.test(location.hash) && location.hash !== address() && fromAddress()) { loadResults(); }
      else if (!location.hash) { FIELDS.forEach(function (k) { $('hr-' + k).value = ''; }); showTab('results'); loadResults(); }
    });
    first.then(function () {
      $('admin-status').hidden = true;
      $('hand-results').hidden = false;
      // from an athlete's page: /admin/hand-results/?edit=h00042 opens that result
      var asked = /[?&](edit|rid)=(h\d{5,7})\b/.exec(window.location.search);
      if (asked) { openOne(asked[2], asked[1] === 'edit' && isAdmin); }
    });
  });
}());
