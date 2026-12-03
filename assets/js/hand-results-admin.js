/*
  hand-results-admin.js - Hand-entered results (/admin/hand-results/): the results
  typed in by hand, for coaches, the committee and club administrators. Read only
  for now: adding, editing and deleting come later.

  Everything comes from the club's API (see assets/js/ncan-account.js):
    GET /v1/hand-results               a page of results, filtered and sorted, with
                                       each one's problems and a count of each kind
    GET /v1/hand-results/{rid}         one result and every change to it
    GET /v1/hand-results/meetings      every meeting the results come from
    GET /v1/hand-results/changes       the change log, a page at a time
    GET /v1/hand-results/export        administrators: what's shown, as CSV or JSON
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };

  function el(tag, cls, words) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (words !== undefined && words !== null) { e.textContent = words; }
    return e;
  }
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
  function kindWords(k) { return KIND_WORDS[k] || k; }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function prettyDate(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    return m ? (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : (d || '');
  }
  function prettyWhen(at) {
    var m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(at || '');
    return m ? prettyDate(m[1]) + ', ' + m[2] : (at || '');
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

  /* The pager: First, Previous, where we are, Next, Last ---------------------- */
  function pager(page, pages, where, go) {
    var bar = el('div', 'rec-pager rec-pager--end');
    var left = el('div', 'rec-pager__side');
    var right = el('div', 'rec-pager__side');
    var first = button('First', function () { go(1); });
    var prev = button('Previous', function () { go(page - 1); });
    var next = button('Next', function () { go(page + 1); });
    var last = button('Last', function () { go(pages); });
    first.disabled = prev.disabled = page <= 1;
    next.disabled = last.disabled = page >= pages;
    left.appendChild(first); left.appendChild(prev);
    right.appendChild(next); right.appendChild(last);
    bar.appendChild(left);
    bar.appendChild(el('p', 'rec-pager__where', where));
    bar.appendChild(right);
    return bar;
  }
  function toTop(id) {
    var box = $(id);
    if (box && box.getBoundingClientRect().top < 0) { box.scrollIntoView({ block: 'start' }); }
  }

  /* Results -------------------------------------------------------------------- */
  var state = { sort: '', page: 1, problem: '' };
  var FIELDS = ['q', 'meeting', 'season', 'kind', 'grade', 'gender', 'event', 'from', 'to'];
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
    var on = state.sort.replace(/^-/, '') === key;
    var down = state.sort === '-' + key || (!state.sort && key === 'date');
    th.setAttribute('aria-sort', on || (!state.sort && key === 'date') ? (down ? 'descending' : 'ascending') : 'none');
    var b = el('button', 'hr-sort', words);
    b.type = 'button';
    b.addEventListener('click', function () {
      // date and changed start newest first; the rest A to Z
      var newestFirst = key === 'date' || key === 'problems';
      if (on || (!state.sort && key === 'date')) { state.sort = down ? key : '-' + key; }
      else { state.sort = newestFirst ? '-' + key : key; }
      state.page = 1;
      loadResults();
    });
    th.appendChild(b);
    return th;
  }

  function problemChips(counts, total) {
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
    problemChips(r.counts || {}, r.total);
    var from = (r.page - 1) * r.per_page + 1;
    var to = Math.min(r.total, r.page * r.per_page);
    $('hr-summary').textContent = r.total
      ? (r.total === 1 ? '1 result.' : r.total + ' results' + (r.pages > 1 ? ', showing ' + from + '–' + to : '') + '.')
      : 'No results match.';
    var out = $('hr-list');
    out.textContent = '';
    if (!r.results.length) { return; }
    var table = el('table', 'schedule hr-results');
    var thead = el('thead');
    var hr = el('tr');
    COLS.forEach(function (c) { hr.appendChild(sortHead(c[0], c[1])); });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el('tbody');
    r.results.forEach(function (x) {
      var tr = el('tr');
      var probs = x.problems || [];
      if (probs.some(function (p) { return p.level === 'error'; })) { tr.className = 'hr-row--error'; }
      else if (probs.length) { tr.className = 'hr-row--warning'; }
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
          var li = el('li', 'hr-prob hr-prob--' + p.level, kindWords(p.kind));
          li.title = p.text;
          ul.appendChild(li);
        });
        pc.appendChild(ul);
      }
      tr.appendChild(pc);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    out.appendChild(table);
    if (r.pages > 1) {
      out.appendChild(pager(r.page, r.pages, 'Page ' + r.page + ' of ' + r.pages, function (p) {
        state.page = p;
        loadResults().then(function () { toTop('hr-list'); });
      }));
    }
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

  function loadResults() {
    var f = filters();
    var q = {};
    Object.keys(f).forEach(function (k) { q[k] = f[k]; });
    q.page = state.page;
    var mine = ++asked;
    $('hr-summary').textContent = 'Loading…';
    exportLinks(f);
    return NCAN.get('/hand-results' + query(q)).then(function (r) {
      if (mine !== asked) { return; }
      drawResults(r);
    }, function (e) {
      if (mine !== asked) { return; }
      $('hr-list').textContent = '';
      $('hr-summary').textContent = (e && e.message) || 'Sorry, the results could not be loaded.';
    });
  }

  var typing;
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
    $('hr-clear').addEventListener('click', function () {
      FIELDS.forEach(function (k) { $('hr-' + k).value = ''; });
      state.problem = '';
      state.page = 1;
      loadResults();
    });
  }

  /* One result and its history -------------------------------------------------- */
  var SHOWN = [['rid', 'Id'], ['athlete', 'Athlete'], ['date', 'Date'], ['meeting', 'Meeting'],
               ['type', 'Meeting type'], ['oos', 'Cross country, road or trail'], ['event', 'Event'],
               ['mark', 'Result'], ['wind', 'Wind'], ['place', 'Place'], ['of', 'Of'], ['grade', 'Grade'],
               ['gender', 'Girls or boys'], ['division', 'Division'], ['team', 'Team'], ['implement', 'Implement'],
               ['source', 'Source'], ['added', 'Added'], ['added_by', 'Added by'], ['changed', 'Changed'],
               ['changed_by', 'Changed by']];

  function openOne(rid) {
    var d = $('hr-one');
    $('hr-one-head').textContent = rid;
    $('hr-one-out').textContent = 'Loading…';
    if (d.showModal && !d.open) { d.showModal(); } else { d.setAttribute('open', ''); }
    NCAN.get('/hand-results/' + encodeURIComponent(rid)).then(drawOne, function (e) {
      $('hr-one-out').textContent = (e && e.message) || 'Sorry, that result could not be loaded.';
    });
  }

  function drawOne(x) {
    $('hr-one-head').textContent = (x.athlete || x.rid) + ', ' + (x.event_shown || x.event);
    var out = $('hr-one-out');
    out.textContent = '';
    var dl = el('dl', 'hr-fields');
    SHOWN.forEach(function (f) {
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
    dl.appendChild(el('dt', null, 'Athlete page'));
    var pd = el('dd');
    if (x.page) {
      var pa = el('a', null, x.address || String(x.page));
      pa.href = '/athlete/#/' + (x.address || x.page);
      pd.appendChild(pa);
    } else { pd.textContent = x.lands || 'None'; }
    dl.appendChild(pd);
    out.appendChild(dl);

    var probs = x.problems || [];
    out.appendChild(el('h3', null, probs.length ? 'Problems' : 'No problems found'));
    if (probs.length) {
      var ul = el('ul', 'hr-one-probs');
      probs.forEach(function (p) {
        var li = el('li', 'hr-prob--' + p.level);
        li.appendChild(el('strong', null, kindWords(p.kind) + (p.level === 'error' ? ' (error)' : '') + ': '));
        li.appendChild(document.createTextNode(p.text));
        ul.appendChild(li);
      });
      out.appendChild(ul);
    }

    var hist = x.history || [];
    out.appendChild(el('h3', null, 'Changes'));
    if (!hist.length) { out.appendChild(el('p', 'mem-help', 'None yet.')); return; }
    var hl = el('ul', 'hr-history');
    hist.forEach(function (c) { hl.appendChild(changeItem(c)); });
    out.appendChild(hl);
  }

  /* The change log --------------------------------------------------------------- */
  var ACTIONS = { move: 'Moved from the file in git', add: 'Added', 'import': 'Imported',
                  edit: 'Edited', 'delete': 'Deleted', undo: 'Undid a change' };
  function changeItem(c) {
    var li = el('li', 'hr-change');
    var head = el('p', 'hr-change__head');
    head.appendChild(el('strong', null, ACTIONS[c.action] || c.action));
    var n = c.results || (c.rids || []).length;
    if (c.athlete) { head.appendChild(document.createTextNode(': ' + c.athlete)); }
    else if (n) { head.appendChild(document.createTextNode(': ' + n + (n === 1 ? ' result' : ' results'))); }
    li.appendChild(head);
    li.appendChild(el('p', 'hr-change__by', prettyWhen(c.at) + (c.by ? ' by ' + c.by : '')));
    if (c.why) { li.appendChild(el('p', 'hr-change__why', '“' + c.why + '”')); }
    if (c.fields && c.fields.length) {
      var ul = el('ul', 'hr-change__fields');
      c.fields.forEach(function (f) {
        ul.appendChild(el('li', null, f.field + ': ' + (f.before === null || f.before === undefined ? '—' : f.before) +
          ' → ' + (f.after === null || f.after === undefined ? '—' : f.after)));
      });
      li.appendChild(ul);
    }
    return li;
  }

  var changePage = 1;
  function loadChanges() {
    var out = $('hr-change-out');
    out.textContent = 'Loading…';
    return NCAN.get('/hand-results/changes' + query({ page: changePage })).then(function (r) {
      out.textContent = '';
      if (!r.changes.length) { out.appendChild(el('p', 'mem-help', 'No changes yet.')); return; }
      var ul = el('ul', 'hr-history');
      r.changes.forEach(function (c) { ul.appendChild(changeItem(c)); });
      out.appendChild(ul);
      if (r.pages > 1) {
        out.appendChild(pager(r.page, r.pages, 'Page ' + r.page + ' of ' + r.pages, function (p) {
          changePage = p;
          loadChanges().then(function () { toTop('hr-change-out'); });
        }));
      }
    }, function (e) { out.textContent = (e && e.message) || 'Sorry, the changes could not be loaded.'; });
  }

  /* Meetings -------------------------------------------------------------------- */
  var meetings = [];
  function dateSpan(m) {
    return m.from === m.to ? prettyDate(m.from) : prettyDate(m.from) + ' – ' + prettyDate(m.to);
  }
  function drawMeetings() {
    var out = $('hr-meeting-out');
    out.textContent = '';
    var table = el('table', 'schedule hr-meetings');
    var thead = el('thead');
    var tr = el('tr');
    ['Date', 'Meeting', 'Type', 'Results', 'With problems', 'Without a page'].forEach(function (w) {
      var th = el('th', null, w);
      th.scope = 'col';
      tr.appendChild(th);
    });
    thead.appendChild(tr);
    table.appendChild(thead);
    var tbody = el('tbody');
    meetings.forEach(function (m) {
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
        mc.appendChild(el('span', 'hr-note', ' Checked: no club results.'));
      }
      row.appendChild(mc);
      row.appendChild(el('td', null, (m.types || []).join(', ')));
      row.appendChild(el('td', 'hr-num', String(m.results)));
      row.appendChild(el('td', 'hr-num' + (m.with_problems ? ' hr-warn' : ''), m.with_problems ? String(m.with_problems) : ''));
      row.appendChild(el('td', 'hr-num' + (m.without_page ? ' hr-warn' : ''), m.without_page ? String(m.without_page) : ''));
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    out.appendChild(table);
  }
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
        // a season runs April to March: 2024/25 from April 2024
        var y = +m.from.slice(0, 4), mo = +m.from.slice(5, 7);
        var s = mo >= 4 ? y : y - 1;
        seasons[s] = true;
      });
      var sel = $('hr-season');
      Object.keys(seasons).sort().reverse().forEach(function (s) {
        var o = el('option', null, s + '/' + String(+s + 1).slice(2));
        o.value = s + '/' + String(+s + 1).slice(2);
        sel.appendChild(o);
      });
      drawMeetings();
    }, function () { $('hr-meeting-out').textContent = 'Sorry, the meetings could not be loaded.'; });
  }

  /* Tabs ------------------------------------------------------------------------- */
  var TABS = ['results', 'meetings', 'changes'];
  var changesLoaded = false;
  function showTab(name) {
    TABS.forEach(function (t) {
      var on = t === name;
      $('hr-tab-' + t).setAttribute('aria-selected', on ? 'true' : 'false');
      $('hr-tab-' + t).tabIndex = on ? 0 : -1;
      $('hr-' + t).hidden = !on;
    });
    if (name === 'changes' && !changesLoaded) { changesLoaded = true; loadChanges(); }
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
    window.NCANHandResultsTest.api = { prettyDate: prettyDate, windWords: windWords, query: query, kindWords: kindWords };
    return;
  }
  NCAN.me().then(function (who) {
    NCAN.account($('account'), who);
    if (!who) {
      $('admin-status').textContent = '';
      $('admin-signin').hidden = false;
      NCAN.signIn($('admin-signin'), 'This page is for coaches, the committee and club administrators. Sign in with your email address.');
      return;
    }
    if (!NCAN.atLeast(who, 'coach')) {
      $('admin-status').textContent = 'This page is for coaches, the committee and club administrators. ';
      var mine = el('a', null, 'Go to your own page');
      mine.href = NCAN.home(who);
      $('admin-status').appendChild(mine);
      $('admin-status').appendChild(document.createTextNode('.'));
      return;
    }
    isAdmin = NCAN.atLeast(who, 'admin');
    setUpTabs();
    setUpFilters();
    Promise.all([loadMeetings(), loadResults()]).then(function () {
      $('admin-status').hidden = true;
      $('hand-results').hidden = false;
    });
  });
}());
