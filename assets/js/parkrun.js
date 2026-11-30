/*
  parkrun.js - an athlete's parkrun results (issue #340), kept by the club's API
  only when their family asked for them (GET /v1/athletes/<address>/parkrun).

  - The athlete page's parkrun tab (#parkrun): a summary, 5 km times over time
    with a line for each course (faster is higher, as on the track charts), age
    grade over time, junior parkrun (2 km, from parkrun's juniors page: `junior`)
    apart, and the best time at each course.
  - Page settings (#ath-parkrun): add the parkrun ID, confirm the name parkrun
    gives for it, get the results, update them (up to the daily limit), or remove
    the ID and its results.

  The data helpers are kept apart from the page so the Node tests can check them
  (tests/js/parkrun.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANParkrun = api; }
}(this, function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var COURSES_SHOWN = 4;    // courses with a line of their own; the rest are "Other courses"

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // 1461 -> "24:21"; 3910 -> "1:05:10"
  function clock(s) {
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h ? h + ':' + pad(m) + ':' + pad(sec) : m + ':' + pad(sec);
  }
  // "2026-11-28" -> "28 Nov 2026"
  function day(iso) {
    var p = String(iso || '').split('-');
    return p.length === 3 ? +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0] : '';
  }
  function fastest(rs) { return rs.reduce(function (b, r) { return !b || r.seconds < b.seconds ? r : b; }, null); }

  // {runs, fives, juniors, courses: [{event, runs, best}], fastest, juniorFastest, bestAge, latest}
  function summary(results) {
    var fives = results.filter(function (r) { return !r.junior; });
    var juniors = results.filter(function (r) { return r.junior; });
    var by = {};
    results.forEach(function (r) { (by[r.event] = by[r.event] || []).push(r); });
    var courses = Object.keys(by).map(function (e) {
      return { event: e, junior: by[e][0].junior, runs: by[e].length, best: fastest(by[e]) };
    }).sort(function (a, b) { return b.runs - a.runs || a.event.localeCompare(b.event); });
    var aged = results.filter(function (r) { return typeof r.age_grade === 'number'; });
    return {
      runs: results.length, fives: fives.length, juniors: juniors.length, courses: courses,
      fastest: fastest(fives), juniorFastest: fastest(juniors),
      bestAge: aged.reduce(function (b, r) { return !b || r.age_grade > b.age_grade ? r : b; }, null),
      latest: results.reduce(function (b, r) { return !b || r.date > b.date ? r : b; }, null)
    };
  }

  // the lines of a times chart: the courses run most, each its own, oldest first;
  // the rest together as "Other courses"
  function series(results) {
    var by = {};
    results.forEach(function (r) { (by[r.event] = by[r.event] || []).push(r); });
    var names = Object.keys(by).sort(function (a, b) { return by[b].length - by[a].length || a.localeCompare(b); });
    var own = names.slice(0, COURSES_SHOWN), rest = names.slice(COURSES_SHOWN);
    var old = function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; };
    var out = own.map(function (n, i) { return { name: n, colour: i, runs: by[n].slice().sort(old) }; });
    if (rest.length) {
      var other = [];
      rest.forEach(function (n) { other = other.concat(by[n]); });
      out.push({ name: rest.length === 1 ? rest[0] : 'Other courses', colour: 'other', runs: other.sort(old) });
    }
    return out;
  }

  // round numbers either side of the values, a step that gives about five lines
  function axis(lo, hi, steps) {
    var span = Math.max(hi - lo, 1), want = span / (steps || 5);
    var nice = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].filter(function (s) { return s >= want; })[0] || want;
    var a = Math.floor(lo / nice) * nice, b = Math.ceil(hi / nice) * nice;
    var ticks = [];
    for (var v = a; v <= b + 1e-9; v += nice) { ticks.push(v); }
    return { lo: a, hi: b, ticks: ticks };
  }

  var helpers = { clock: clock, day: day, summary: summary, series: series, axis: axis, COURSES_SHOWN: COURSES_SHOWN };
  if (typeof document === 'undefined') { return helpers; }

  /* The page ------------------------------------------------------------------ */

  var $ = function (x) { return document.getElementById(x); };
  var NS = 'http://www.w3.org/2000/svg';
  function el(tag, cls, words) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (words != null) { e.textContent = words; }
    return e;
  }
  function svg(tag, attrs, words) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (words != null) { e.textContent = words; }
    return e;
  }
  function t(iso) { return Date.parse(iso + 'T00:00:00Z'); }

  /* A chart: dates along, values up (higher is better). value(r) the number,
     label(v) its words, lower: whether smaller values are better (times). */
  function chart(title, lines, value, label, lower, note) {
    var W = 760, H = 300, L = 64, R = 16, T = 16, B = 40;
    var all = [];
    lines.forEach(function (s) { all = all.concat(s.runs.filter(function (r) { return value(r) != null; })); });
    var fig = el('figure', 'parkrun-chart');
    fig.appendChild(el('figcaption', 'parkrun-chart__title', title));
    if (!all.length) { return null; }
    var vals = all.map(value), ts = all.map(function (r) { return t(r.date); });
    var ax = axis(Math.min.apply(null, vals), Math.max.apply(null, vals), 5);
    var t0 = Math.min.apply(null, ts), t1 = Math.max.apply(null, ts);
    if (t1 === t0) { t0 -= 864e5 * 15; t1 += 864e5 * 15; }
    var pad = (t1 - t0) * 0.03;
    t0 -= pad; t1 += pad;
    var X = function (iso) { return L + (t(iso) - t0) / (t1 - t0) * (W - L - R); };
    var Y = function (v) {
      var f = (v - ax.lo) / (ax.hi - ax.lo || 1);
      return lower ? T + f * (H - T - B) : H - B - f * (H - T - B);
    };
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'parkrun-chart__svg', role: 'img',
      'aria-label': title + ': ' + all.length + ' results' });
    ax.ticks.forEach(function (v) {
      s.appendChild(svg('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'parkrun-chart__grid' }));
      s.appendChild(svg('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'parkrun-chart__tick' }, label(v)));
    });
    // a year on the date axis at each 1 January
    var y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
    for (var y = y0; y <= y1 + 1; y++) {
      var at = Date.UTC(y, 0, 1);
      if (at < t0 || at > t1) { continue; }
      var x = L + (at - t0) / (t1 - t0) * (W - L - R);
      s.appendChild(svg('line', { x1: x, x2: x, y1: T, y2: H - B, class: 'parkrun-chart__year' }));
      s.appendChild(svg('text', { x: x, y: H - B + 18, 'text-anchor': 'middle', class: 'parkrun-chart__tick' }, String(y)));
    }
    lines.forEach(function (line) {
      var runs = line.runs.filter(function (r) { return value(r) != null; });
      var cls = 'parkrun-line parkrun-line--' + line.colour;
      if (runs.length > 1) {
        s.appendChild(svg('polyline', { class: cls, fill: 'none',
          points: runs.map(function (r) { return X(r.date).toFixed(1) + ',' + Y(value(r)).toFixed(1); }).join(' ') }));
      }
      runs.forEach(function (r) {
        var dot = svg('circle', { cx: X(r.date), cy: Y(value(r)), r: r.pb ? 5.5 : 3.5,
          class: 'parkrun-dot parkrun-dot--' + line.colour + (r.pb ? ' parkrun-dot--pb' : '') });
        dot.appendChild(svg('title', null, r.event + ', ' + day(r.date) + ': ' + label(value(r)) + (r.pb ? ' (PB)' : '')));
        s.appendChild(dot);
      });
    });
    fig.appendChild(s);
    if (lines.length > 1 || lines.some(function (l) { return l.runs.some(function (r) { return r.pb; }); })) {
      var key = el('ul', 'parkrun-key');
      lines.forEach(function (l) {
        var li = el('li');
        li.appendChild(el('span', 'parkrun-key__mark parkrun-key__mark--' + l.colour));
        li.appendChild(document.createTextNode(l.name + ' (' + l.runs.length + ')'));
        key.appendChild(li);
      });
      var pb = el('li');
      pb.appendChild(el('span', 'parkrun-key__mark parkrun-key__mark--pb'));
      pb.appendChild(document.createTextNode('A new parkrun PB at the time'));
      key.appendChild(pb);
      fig.appendChild(key);
    }
    if (note) { fig.appendChild(el('p', 'parkrun-chart__note', note)); }
    return fig;
  }

  function stat(dl, value, words) {
    var d = el('div', 'stat');
    d.appendChild(el('dt', null, value));
    d.appendChild(el('dd', null, words));
    dl.appendChild(d);
  }

  // the athlete page's parkrun tab
  function render(data, name) {
    var out = $('parkrun-out');
    if (!out) { return; }
    out.textContent = '';
    var rs = data.results || [];
    var first = (name || '').split(' ')[0] || 'This athlete';
    var sum = summary(rs);
    $('parkrun-lede').textContent = first + '’s parkrun results' +
      (data.fetched ? ', as parkrun had them on ' + day(String(data.fetched).slice(0, 10)) : '') +
      '. Kept by the club only because ' + first + '’s family asked for them.';
    var dl = el('dl', 'stats__grid ath-stats');
    var fivesRun = data.total || sum.fives, juniorsRun = data.junior_total || sum.juniors;
    if (fivesRun) { stat(dl, String(fivesRun), fivesRun === 1 ? 'parkrun' : 'parkruns'); }
    if (juniorsRun) { stat(dl, String(juniorsRun), juniorsRun === 1 ? 'junior parkrun' : 'junior parkruns'); }
    stat(dl, String(sum.courses.length), sum.courses.length === 1 ? 'Course' : 'Courses');
    if (sum.fastest) { stat(dl, clock(sum.fastest.seconds), 'Fastest 5 km'); }
    if (sum.juniorFastest) { stat(dl, clock(sum.juniorFastest.seconds), 'Fastest junior 2 km'); }
    if (sum.bestAge) { stat(dl, sum.bestAge.age_grade.toFixed(1) + '%', 'Best age grade'); }
    out.appendChild(dl);

    var fives = rs.filter(function (r) { return !r.junior; }), juniors = rs.filter(function (r) { return r.junior; });
    var charts = el('div', 'parkrun-charts');
    var c = chart('5 km times', series(fives), function (r) { return r.seconds; }, clock, true,
      'Faster is higher. Each course has its own line; times on different courses aren’t quite alike.');
    if (c) { charts.appendChild(c); }
    c = chart('Age grade, 5 km', [{ name: 'Age grade', colour: 0, runs: fives.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }) }],
      function (r) { return typeof r.age_grade === 'number' ? r.age_grade : null; },
      function (v) { return Math.round(v) + '%'; }, false,
      'Age grade compares a time with the best for that age and gender: higher is better, whatever the age.');
    if (c) { charts.appendChild(c); }
    c = chart('Junior parkrun 2 km times', series(juniors), function (r) { return r.seconds; }, clock, true, null);
    if (c) { charts.appendChild(c); }
    out.appendChild(charts);

    // the best at each course
    var table = el('table', 'schedule parkrun-courses');
    table.appendChild(el('caption', 'visually-hidden', 'Best time at each parkrun course'));
    var head = el('tr');
    ['Course', 'parkruns', 'Best', 'On'].forEach(function (w) { var th = el('th', null, w); th.scope = 'col'; head.appendChild(th); });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
    var body = el('tbody');
    sum.courses.forEach(function (co) {
      var tr = el('tr');
      var name = el('th', null, co.event + (co.junior ? ' (2 km)' : ''));
      name.scope = 'row';
      tr.appendChild(name);
      tr.appendChild(el('td', null, String(co.runs)));
      var best = el('td');
      if (co.best && co.best.event_url) {
        var a = el('a', null, clock(co.best.seconds));
        a.href = co.best.event_url.replace(/results\/?$/, 'results/') + (co.best.run ? co.best.run + '/' : '');
        a.target = '_blank'; a.rel = 'noopener'; a.title = 'parkrun’s results for that day';
        best.appendChild(a);
      } else if (co.best) { best.textContent = clock(co.best.seconds); }
      tr.appendChild(best);
      tr.appendChild(el('td', null, co.best ? day(co.best.date) : ''));
      body.appendChild(tr);
    });
    table.appendChild(body);
    // the heading above the table's box, not inside it
    out.appendChild(el('h3', 'ath-sub__title ath-sub__title--plain', 'Each course'));
    var wrap = el('div', 'table-wrap');
    wrap.appendChild(table);
    out.appendChild(wrap);
    if (data.profile) {
      var p = el('p', 'records-note');
      var a2 = el('a', null, first + '’s parkrun profile');
      a2.href = data.profile; a2.target = '_blank'; a2.rel = 'noopener';
      p.appendChild(a2);
      out.appendChild(p);
    }
  }

  /* Page settings: the ID, and getting the results --------------------------- */

  function settings(slug, name) {
    var box = $('ath-parkrun');
    if (!box) { return; }
    var first = (name || '').split(' ')[0] || 'the athlete';
    var base = '/athletes/' + encodeURIComponent(slug) + '/parkrun';
    var out = $('parkrun-set');
    var said = function (w) { $('parkrun-said').textContent = w || ''; };
    var why = function (r) { return (r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').'; };
    var busy = function (on) {
      Array.prototype.forEach.call(box.querySelectorAll('button, input'), function (b) { b.disabled = on; });
    };
    function left(d) {
      if (!d.switched_on) { return 'Getting parkrun results isn’t switched on yet.'; }
      if (d.pulls_left === null || d.pulls_left === undefined) { return ''; }
      return d.pulls_left === 0 ? 'No more updates today: try again tomorrow.'
        : d.pulls_left + ' update' + (d.pulls_left === 1 ? '' : 's') + ' left today.';
    }
    function draw(d) {
      out.textContent = '';
      box.hidden = false;
      if (d.id) {
        var p = el('p', 'parkrun-now');
        p.appendChild(el('strong', null, 'parkrun ID ' + d.id));
        p.appendChild(document.createTextNode(' · ' + (d.results || []).length + ' results' +
          (d.fetched ? ', got on ' + day(String(d.fetched).slice(0, 10)) : '')));
        out.appendChild(p);
        var row = el('div', 'btn-row');
        var up = el('button', 'btn btn--accent', 'Update ' + first + '’s parkrun results');
        up.type = 'button';
        up.disabled = !d.switched_on || d.pulls_left === 0;
        up.addEventListener('click', function () { get(d.id, 'Getting the results from parkrun…'); });
        row.appendChild(up);
        var rm = el('button', 'btn btn--ghost', 'Remove the parkrun ID');
        rm.type = 'button';
        rm.addEventListener('click', function () {
          if (!confirm('Remove ' + first + '’s parkrun ID and every parkrun result the club has kept?')) { return; }
          busy(true);
          NCAN.send(base + '/remove', {}).then(function (r) {
            if (r.status === 200) { draw(r.body); said('Removed: the club no longer keeps any parkrun results for ' + first + '.'); }
            else { said(why(r)); }
          }, function (e) { said(e.message); }).then(function () { busy(false); });
        });
        row.appendChild(rm);
        out.appendChild(row);
        out.appendChild(el('p', 'mem-help', left(d)));
        return;
      }
      var form = el('form', 'access-add');
      form.noValidate = true;
      var field = el('p', 'records-field records-field--grow');
      var lab = el('label', null, first + '’s parkrun ID');
      lab.htmlFor = 'parkrun-id';
      var input = el('input');
      input.id = 'parkrun-id'; input.type = 'text'; input.autocomplete = 'off'; input.placeholder = 'A1234567';
      input.maxLength = 12;
      field.appendChild(lab); field.appendChild(input);
      form.appendChild(field);
      var go = el('button', 'btn btn--accent', 'Check the ID');
      go.type = 'submit';
      go.disabled = !d.switched_on || d.pulls_left === 0;
      form.appendChild(go);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var id = input.value.trim();
        if (!/^[Aa]?\s*\d{1,10}$/.test(id)) { said('A parkrun ID is the number on the barcode: A1234567, or just 1234567.'); return; }
        busy(true);
        said('Asking parkrun…');
        NCAN.send(base + '/check', { id: id }).then(function (r) {
          busy(false);
          if (r.status !== 200) { said(why(r)); return; }
          said('');
          confirmName(r.body);
        }, function (err) { busy(false); said(err.message); });
      });
      out.appendChild(form);
      out.appendChild(el('p', 'mem-help', 'The number on ' + first + '’s parkrun barcode. ' + left(d)));
    }
    // parkrun's name for the ID: is it this athlete?
    function confirmName(c) {
      out.textContent = '';
      var p = el('p', 'parkrun-check');
      p.appendChild(document.createTextNode('parkrun says ' + c.id + ' is '));
      p.appendChild(el('strong', null, c.name));
      var runs = [c.total ? c.total + ' parkrun' + (c.total === 1 ? '' : 's') : '',
        c.junior_total ? c.junior_total + ' junior parkrun' + (c.junior_total === 1 ? '' : 's') : ''].filter(Boolean);
      p.appendChild(document.createTextNode(', with ' + (runs.join(' and ') || 'no parkruns yet') +
        '. Is this ' + first + '?'));
      out.appendChild(p);
      var row = el('div', 'btn-row');
      var yes = el('button', 'btn btn--accent', 'Yes, get the results');
      yes.type = 'button';
      yes.addEventListener('click', function () { get(c.id, 'Getting the results from parkrun…'); });
      var no = el('button', 'btn btn--ghost', 'No, that’s someone else');
      no.type = 'button';
      no.addEventListener('click', load);
      row.appendChild(yes); row.appendChild(no);
      out.appendChild(row);
    }
    function get(id, words) {
      busy(true);
      said(words);
      NCAN.send(base + '/update', { id: id }).then(function (r) {
        if (r.status === 200) {
          draw(r.body);
          said('Done: ' + (r.body.results || []).length + ' parkrun results on ' + first + '’s page.');
        } else { said(why(r)); load(); }
      }, function (e) { said(e.message); }).then(function () { busy(false); });
    }
    function load() {
      NCAN.get(base).then(function (d) { if ('id' in d) { draw(d); } }, function () { box.hidden = true; });
    }
    load();
  }

  helpers.render = render;
  helpers.settings = settings;
  return helpers;
}));
