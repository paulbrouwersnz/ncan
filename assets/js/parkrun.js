/*
  parkrun.js - an athlete's parkrun results (issue #340), kept by the club's API
  only when their family asked for them (GET /v1/athletes/<address>/parkrun).

  - The athlete page's parkrun and junior parkrun (#parkrun), in three parts, one per
    view of the page (data-part: results, pbs, charts). For the people who manage the page,
    Update (up to the daily limit); totals; 5 km times over time with a line for
    each course run more than once and the one-off courses as points (faster is
    higher, as on the track charts); age grade over time; junior parkrun (2 km,
    from parkrun's juniors page: `junior`) apart; and the best time at each course.
    The times charts switch between Time and Pace (min/km), one choice for all of
    them, kept on the device. Pointing at (or tapping) a course in a chart's key
    fades the others.
    Each chart can be enlarged: the chart bigger, a result's details when it's
    picked, Download (an image, NCANChartImage) and Share (a public link, through
    the athlete page's share dialog, NCANAthleteShare).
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
  // course names compare by letter, so Ōrākei sits with the Os rather than after Z
  var NAMES = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // a course's colour, unique to it: in the key's order (most runs first) the first is the
  // club's green (the --accent the athlete charts draw with, so it follows dark mode too),
  // then the colours step round the colour wheel from there through blue, purple and red
  // to orange, missing out the yellow kept for PBs. Up to 12 courses take one lap; with
  // more, each further lap is a lighter, darker or richer shade, with no more than 12 hues
  // a lap while the 6 shades last, so neighbouring colours stay apart however many courses
  var SHADES = [[58, 38], [70, 56], [45, 26], [85, 46], [38, 64], [65, 30]];
  function shade(i, n) {
    if (!i) { return 'var(--accent)'; }
    var laps = Math.min(SHADES.length, Math.ceil(n / 12)), per = Math.ceil(n / laps);
    var lap = Math.floor(i / per), j = i % per, sl = SHADES[lap];
    var h = 161 + 229 * j / Math.max(1, Math.min(per, n - lap * per) - 1);
    return 'hsl(' + Math.round(h % 360) + ', ' + sl[0] + '%, ' + sl[1] + '%)';
  }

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
  /* PBs. parkrun's own PB? mark (r.pb) is a course PB: the fastest at that course so far.
     An overall PB (r.best) is the fastest at any course so far, worked out here: parkrun
     (5 km) and junior parkrun (2 km) each on their own. The first run counts, as it does
     at parkrun. */
  function markBests(results) {
    [false, true].forEach(function (junior) {
      var best = Infinity;
      results.filter(function (r) { return !r.junior === !junior; }).sort(oldest).forEach(function (r) {
        r.best = r.seconds < best;
        if (r.best) { best = r.seconds; }
      });
    });
  }
  function pbWords(r) {
    return r.best ? 'overall PB' : r.pb ? 'course PB' : '';
  }
  // a five-pointed star's path, point up, at (x, y): `out` its points' reach
  function starPath(x, y, out) {
    var d = '';
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? out * 0.45 : out;
      d += (i ? 'L' : 'M') + (x + rad * Math.cos(a)).toFixed(1) + ',' + (y + rad * Math.sin(a)).toFixed(1);
    }
    return d + 'Z';
  }
  function fastest(rs) { return rs.reduce(function (b, r) { return !b || r.seconds < b.seconds ? r : b; }, null); }
  function oldest(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }

  // {runs, fives, juniors, courses: [{event, runs, best}], fastest, juniorFastest, bestAge, latest}
  function summary(results) {
    var fives = results.filter(function (r) { return !r.junior; });
    var juniors = results.filter(function (r) { return r.junior; });
    var by = {};
    results.forEach(function (r) { (by[r.event] = by[r.event] || []).push(r); });
    var courses = Object.keys(by).map(function (e) {
      return { event: e, junior: by[e][0].junior, runs: by[e].length, best: fastest(by[e]),
               latest: by[e].reduce(function (b, r) { return !b || r.date > b.date ? r : b; }, null) };
    }).sort(function (a, b) { return b.runs - a.runs || NAMES.compare(a.event, b.event); });
    var aged = results.filter(function (r) { return typeof r.age_grade === 'number'; });
    return {
      runs: results.length, fives: fives.length, juniors: juniors.length, courses: courses,
      fastest: fastest(fives), juniorFastest: fastest(juniors),
      bestAge: aged.reduce(function (b, r) { return !b || r.age_grade > b.age_grade ? r : b; }, null),
      latest: results.reduce(function (b, r) { return !b || r.date > b.date ? r : b; }, null)
    };
  }

  // a times chart's series: each course run more than once, a line of its own (oldest
  // first, the most run first); the courses run once together as "Other courses",
  // points only, as they aren't a progression. line: whether to join the points.
  function series(results) {
    var by = {};
    results.forEach(function (r) { (by[r.event] = by[r.event] || []).push(r); });
    var names = Object.keys(by).sort(function (a, b) { return by[b].length - by[a].length || NAMES.compare(a, b); });
    var many = names.filter(function (n) { return by[n].length > 1; });
    var once = names.filter(function (n) { return by[n].length === 1; });
    var out = many.map(function (n, i) {
      return { name: n, colour: shade(i, many.length), line: true, runs: by[n].slice().sort(oldest) };
    });
    if (once.length) {
      out.push({ name: once.length === 1 ? once[0] : 'Other courses', colour: 'other', line: false,
                 runs: once.map(function (n) { return by[n][0]; }).sort(oldest) });
    }
    return out;
  }

  // the axis: round steps (about `steps` of them) as ticks, its ends just past the values
  function axis(lo, hi, steps) {
    var span = Math.max(hi - lo, 1), want = span / (steps || 5);
    var nice = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200].filter(function (s) { return s >= want; })[0] || want;
    var edge = Math.max(1, nice / 4);           // the ends: a little room, in steps of a quarter tick
    var a = Math.floor(lo / edge) * edge, b = Math.ceil(hi / edge) * edge;
    if (a === lo) { a -= edge; }
    if (b === hi) { b += edge; }
    var ticks = [];
    for (var v = Math.ceil(a / nice) * nice; v <= b + 1e-9; v += nice) { ticks.push(v); }
    return { lo: a, hi: b, ticks: ticks };
  }

  // seconds per kilometre: a junior parkrun is 2 km, a parkrun 5 km
  function pace(r) { return r.seconds / (r.junior ? 2 : 5); }
  // 291.6 -> "4:52 /km"
  function paceText(s) { return clock(Math.round(s)) + ' /km'; }

  var helpers = { clock: clock, day: day, summary: summary, series: series, axis: axis, pace: pace,
                  paceText: paceText, shade: shade };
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
  function icon(d) {
    var s = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
    s.appendChild(svg('path', { d: d }));
    return s;
  }

  var page = { data: null, name: '', slug: '', charts: [], specs: {} };

  /* A chart's facts, kept so it can be drawn at any size (the page, enlarged, an image):
     {title, lines, value(r), label(v), lower, note, event (for a share)} */
  // the times charts show Time or Pace (min/km): one choice for them all, kept on the device
  var MEASURE = 'time';
  try { MEASURE = localStorage.getItem('ncan-parkrun-measure') === 'pace' ? 'pace' : 'time'; } catch (e) { /* time */ }
  // name: "parkrun 5 km" -> "parkrun 5 km times" or "parkrun 5 km pace (min/km)"
  function timesSpec(rs, name) {
    var paced = MEASURE === 'pace';
    var title = name + (paced ? ' pace (min/km)' : ' times');
    return { key: name.replace(/\s+/g, '-'), title: title, event: name + (paced ? ' pace' : ' times'), lines: series(rs), measured: true,
             rebuild: function () { return timesSpec(rs, name); },
             value: paced ? pace : function (r) { return r.seconds; },
             label: paced ? function (v) { return clock(Math.round(v)); } : clock, lower: true,
             note: (paced ? 'Minutes per kilometre. ' : '') + 'Faster is higher. A line for each course run more than ' +
               'once; the others are points only, as times on different courses aren’t quite alike.' };
  }
  // the Time / Pace switch: changing it redraws every times chart, and the enlarged one
  function measureSwitch() {
    var box = el('div', 'parkrun-measure');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Show');
    [['time', 'Time'], ['pace', 'Pace']].forEach(function (m) {
      var b = el('button', null, m[1]);
      b.type = 'button';
      b.setAttribute('aria-pressed', MEASURE === m[0] ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (MEASURE === m[0]) { return; }
        MEASURE = m[0];
        try { localStorage.setItem('ncan-parkrun-measure', MEASURE); } catch (e) { /* not kept */ }
        var open = zoom.dlg && zoom.dlg.open && zoom.spec && zoom.spec.measured;
        if (page.data) { render(page.data, page.name, page.slug); }
        if (open) { zoomOpen(zoom.base.rebuild(), zoom.at, null); }
        var back = document.querySelector((open ? '#parkrun-zoom ' : '.ath-panel:not(.is-off) ') + '.parkrun-measure [aria-pressed="true"]');
        if (back) { back.focus(); }
      });
      box.appendChild(b);
    });
    return box;
  }
  function ageSpec(rs) {
    return { key: 'age-grade', title: 'parkrun 5 km age grade', event: 'parkrun 5 km age grade',
             lines: [{ name: 'Age grade', colour: shade(0, 1), line: true, runs: rs.slice().sort(oldest) }],
             overallOnly: true,   // overall PBs only: a course PB isn't much on this chart
             value: function (r) { return typeof r.age_grade === 'number' ? r.age_grade : null; },
             label: function (v) { return Math.round(v) + '%'; }, lower: false,
             note: 'Age grade compares a time with the best for that age and gender: higher is better, whatever the age.' };
  }
  function shown(spec) {
    var all = [];
    spec.lines.forEach(function (s) { all = all.concat(s.runs.filter(function (r) { return spec.value(r) != null; })); });
    return all;
  }

  /* The chart as SVG: dates along, values up (higher is better). opts: {W, H, pick(r, g)}.
     Each series is a <g data-series=i>; svg.ncanPoints: [{r, g}] */
  function drawSvg(spec, opts) {
    var W = opts.W || 760, H = opts.H || 300, L = 64, R = 16, T = 16, B = 40;
    var all = shown(spec);
    var vals = all.map(spec.value), ts = all.map(function (r) { return t(r.date); });
    var ax = axis(Math.min.apply(null, vals), Math.max.apply(null, vals), H > 380 ? 8 : 5);
    var t0 = Math.min.apply(null, ts), t1 = Math.max.apply(null, ts);
    if (t1 === t0) { t0 -= 864e5 * 15; t1 += 864e5 * 15; }
    var room = (t1 - t0) * 0.03;
    t0 -= room; t1 += room;
    var X = function (iso) { return L + (t(iso) - t0) / (t1 - t0) * (W - L - R); };
    var Y = function (v) {
      var f = (v - ax.lo) / (ax.hi - ax.lo || 1);
      return spec.lower ? T + f * (H - T - B) : H - B - f * (H - T - B);
    };
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'parkrun-chart__svg', role: 'img',
      'aria-label': spec.title + ': ' + all.length + ' results' });
    ax.ticks.forEach(function (v) {
      s.appendChild(svg('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'parkrun-chart__grid' }));
      s.appendChild(svg('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'parkrun-chart__tick' }, spec.label(v)));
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
    s.ncanPoints = [];
    spec.lines.forEach(function (line, i) {
      var g = svg('g', { class: 'parkrun-series', 'data-series': String(i) });
      var runs = line.runs.filter(function (r) { return spec.value(r) != null; });
      // a course's own colour, or the grey of the others
      if (line.colour === 'other') { g.setAttribute('class', 'parkrun-series parkrun-series--other'); }
      else { g.style.setProperty('--pr', line.colour); }
      if (line.line && runs.length > 1) {
        g.appendChild(svg('polyline', { class: 'parkrun-line', fill: 'none',
          points: runs.map(function (r) { return X(r.date).toFixed(1) + ',' + Y(spec.value(r)).toFixed(1); }).join(' ') }));
      }
      runs.forEach(function (r) {
        // an overall PB a star, a course PB a ringed dot (both yellow-edged), the rest a dot
        var cls2 = 'parkrun-dot', coursePb = r.pb && !spec.overallOnly;
        var dot = r.best
          ? svg('path', { d: starPath(X(r.date), Y(spec.value(r)), 8.5), class: cls2 + ' parkrun-dot--best' })
          : svg('circle', { cx: X(r.date), cy: Y(spec.value(r)), r: coursePb ? 5.5 : 3.5,
                            class: cls2 + (coursePb ? ' parkrun-dot--pb' : '') });
        var said = r.best || coursePb ? pbWords(r) : '';
        dot.appendChild(svg('title', null, r.event + ', ' + day(r.date) + ': ' + spec.label(spec.value(r)) + (said ? ' (' + said + ')' : '')));
        if (opts.pick) {
          dot.setAttribute('tabindex', '0');
          dot.setAttribute('role', 'button');
          dot.setAttribute('aria-label', r.event + ', ' + day(r.date) + ': ' + spec.label(spec.value(r)) + (said ? ', ' + said : ''));
          var go = function () { opts.pick(r, dot); };
          dot.addEventListener('click', go);
          // pointing (or tabbing) only picks it in the enlarged chart; on the page, a
          // click or Enter opens the enlarged chart
          if (opts.hover) {
            dot.addEventListener('mouseenter', go);
            dot.addEventListener('focus', go);
          } else {
            dot.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
          }
        }
        s.ncanPoints.push({ r: r, g: dot });
        g.appendChild(dot);
      });
      s.appendChild(g);
    });
    return s;
  }

  /* The key: a course's entry, pointed at or focused, fades the other courses; a click
     or tap keeps it lit (again to let go). */
  function keyFor(spec, svgEl) {
    var key = el('ul', 'parkrun-key');
    var lit = -1;
    var show = function (i) {
      svgEl.classList.toggle('is-keying', i >= 0);
      Array.prototype.forEach.call(svgEl.querySelectorAll('.parkrun-series'), function (g) {
        g.classList.toggle('is-lit', +g.getAttribute('data-series') === i);
      });
    };
    spec.lines.forEach(function (l, i) {
      var li = el('li');
      var mark = el('span', 'parkrun-key__mark' + (l.colour === 'other' ? ' parkrun-key__mark--other' : ''));
      if (l.colour !== 'other') { mark.style.setProperty('--pr', l.colour); }
      li.appendChild(mark);
      li.appendChild(document.createTextNode(l.name + ' (' + l.runs.length + ')'));
      li.dataset.words = l.name + ' (' + l.runs.length + ')';
      if (spec.lines.length > 1) {
        li.tabIndex = 0;
        li.setAttribute('role', 'button');
        li.setAttribute('aria-pressed', 'false');
        li.addEventListener('mouseenter', function () { show(i); });
        li.addEventListener('focus', function () { show(i); });
        li.addEventListener('mouseleave', function () { show(lit); });
        li.addEventListener('blur', function () { show(lit); });
        var keep = function () {
          lit = lit === i ? -1 : i;
          Array.prototype.forEach.call(key.children, function (x, j) { x.setAttribute('aria-pressed', j === lit && x.hasAttribute('role') ? 'true' : 'false'); });
          show(lit);
        };
        li.addEventListener('click', keep);
        li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); keep(); } });
      }
      key.appendChild(li);
    });
    var marks = function (cls, words) {
      var li = el('li', 'parkrun-key__pb');
      var m = el('span', 'parkrun-key__mark ' + cls);
      if (cls === 'parkrun-key__mark--best') {
        m.dataset.shape = 'star';
        var s = svg('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' });
        s.appendChild(svg('path', { d: starPath(10, 10.8, 8.6) }));
        m.appendChild(s);
      }
      li.appendChild(m);
      li.appendChild(document.createTextNode(words));
      li.dataset.words = words;
      key.appendChild(li);
    };
    if (shown(spec).some(function (r) { return r.best; })) { marks('parkrun-key__mark--best', 'A new overall PB at the time'); }
    if (!spec.overallOnly && shown(spec).some(function (r) { return r.pb && !r.best; })) { marks('parkrun-key__mark--pb', 'A new course PB at the time'); }
    return key;
  }

  // a chart's card on the page: its title, Enlarge, the chart, its key and note
  function card(spec) {
    if (!shown(spec).length) { return null; }
    var fig = el('figure', 'parkrun-chart');
    var head = el('div', 'parkrun-chart__head');
    head.appendChild(el('figcaption', 'parkrun-chart__title', spec.title));
    var tools = el('div', 'parkrun-chart__tools');
    if (spec.measured) { tools.appendChild(measureSwitch()); }
    var big = el('button', 'ath-chart__zoom');
    big.type = 'button';
    big.title = 'Enlarge';
    big.setAttribute('aria-label', 'Enlarge the ' + spec.title + ' chart');
    big.appendChild(icon('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'));
    big.addEventListener('click', function () { zoomOpen(spec, null, big); });
    tools.appendChild(big);
    head.appendChild(tools);
    fig.appendChild(head);
    var s = drawSvg(spec, { pick: function (r) { zoomOpen(spec, r, big); } });
    s.classList.add('is-pickable');
    fig.appendChild(s);
    fig.appendChild(keyFor(spec, s));
    if (spec.note) { fig.appendChild(el('p', 'parkrun-chart__note', spec.note)); }
    return fig;
  }

  /* Enlarged: a dialog of its own, laid out as the athlete page's enlarged chart ---- */

  var zoom = { spec: null, base: null, kind: 'all', at: null, from: null, dlg: null };
  // the enlarged chart's dates: the chips, as on the enlarged track charts, but by the calendar
  // year (parkrun runs all year, not by season)
  var RANGES = [['all', 'All results'], ['year', 'Last 12 months'], ['this', 'This year'],
                ['last', 'Last year'], ['pick', 'Pick dates']];
  function isoDay(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  // {from, to}: 'YYYY-MM-DD' or '' for no limit
  function zoomRange() {
    var now = new Date(), y = now.getFullYear();
    if (zoom.kind === 'this') { return { from: y + '-01-01', to: '' }; }
    if (zoom.kind === 'last') { return { from: (y - 1) + '-01-01', to: (y - 1) + '-12-31' }; }
    if (zoom.kind === 'year') {
      // the day after the same date a year ago (29 February a year ago is 28 February)
      var m = now.getMonth(), a = new Date(y - 1, m, Math.min(now.getDate(), new Date(y - 1, m + 1, 0).getDate()) + 1);
      return { from: isoDay(a), to: isoDay(now) };
    }
    if (zoom.kind === 'pick') {
      var f = $('parkrun-zoom-from').value, to = $('parkrun-zoom-to').value;
      if (f && to && f > to) { var x = f; f = to; to = x; }
      return { from: f, to: to };
    }
    return { from: '', to: '' };
  }
  // the chart's facts with only the results in the dates picked (the colours stay the page's)
  function zoomSpec() {
    var r = zoomRange(), base = zoom.base, out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    out.lines = base.lines.map(function (line) {
      var l = {};
      Object.keys(line).forEach(function (k) { l[k] = line[k]; });
      l.runs = line.runs.filter(function (x) { return (!r.from || x.date >= r.from) && (!r.to || x.date <= r.to); });
      return l;
    }).filter(function (l) { return l.runs.length; });
    return out;
  }
  function zoomRanged() {
    Array.prototype.forEach.call(document.querySelectorAll('#parkrun-zoom-ranges [data-range]'), function (b) {
      b.setAttribute('aria-pressed', b.dataset.range === zoom.kind ? 'true' : 'false');
    });
    $('parkrun-zoom-pick').hidden = zoom.kind !== 'pick';
    zoom.spec = zoomSpec();
    zoomDraw();
    zoomTell();
  }
  /* The enlarged chart in the address (athlete.js sets helpers.onZoom and writes it):
     which chart, and its dates as they'll still read later: This year and Last year as
     the year itself, picked dates covering exactly one calendar year as that year. */
  function zoomState() {
    if (!zoom.dlg || !zoom.dlg.open || !zoom.base || !zoom.base.key) { return null; }
    var r = zoomRange(), out = { chart: zoom.base.key, year: '', range: '', from: '', to: '' };
    var y = /^(\d{4})-01-01$/.exec(r.from || '');
    if (zoom.kind === 'year') { out.range = 'year'; }
    else if (zoom.kind === 'this') { out.year = String(new Date().getFullYear()); }
    else if (y && r.to === y[1] + '-12-31') { out.year = y[1]; }
    else if (zoom.kind === 'pick') { out.from = r.from; out.to = r.to; }
    return out;
  }
  function zoomTell() { if (helpers.onZoom) { helpers.onZoom(zoomState()); } }
  // open a chart as an address says: { chart (its key), year, range: 'year', from, to }.
  // False when this page has no such chart.
  function openChart(want) {
    var spec = want && page.specs[want.chart];
    if (!spec) { return false; }
    if (zoom.dlg && zoom.dlg.open && zoom.base && zoom.base.key === spec.key && sameState(zoomState(), want)) { return true; }
    var d = zoomBuild(), now = new Date().getFullYear();
    zoom.from = null; zoom.kind = 'all';
    $('parkrun-zoom-from').value = ''; $('parkrun-zoom-to').value = '';
    if (want.range === 'year') { zoom.kind = 'year'; }
    else if (want.year && +want.year === now) { zoom.kind = 'this'; }
    else if (want.year && +want.year === now - 1) { zoom.kind = 'last'; }
    else if (want.year) { zoom.kind = 'pick'; $('parkrun-zoom-from').value = want.year + '-01-01'; $('parkrun-zoom-to').value = want.year + '-12-31'; }
    else if (want.from || want.to) { zoom.kind = 'pick'; $('parkrun-zoom-from').value = want.from || ''; $('parkrun-zoom-to').value = want.to || ''; }
    zoomOpen(spec, null, null);
    return !!d;
  }
  function sameState(a, b) {
    if (!a || !b) { return false; }
    return ['chart', 'year', 'range', 'from', 'to'].every(function (k) { return (a[k] || '') === (b[k] || ''); });
  }
  function closeChart() { if (zoom.dlg && zoom.dlg.open) { zoom.dlg.close(); } }
  function zoomBuild() {
    if (zoom.dlg) { return zoom.dlg; }
    var d = el('dialog', 'ath-zoom parkrun-zoom');
    d.id = 'parkrun-zoom';
    d.setAttribute('aria-labelledby', 'parkrun-zoom-title');
    d.innerHTML =
      '<div class="ath-zoom__head">' +
        '<h2 class="ath-zoom__title" id="parkrun-zoom-title" tabindex="-1">Chart</h2>' +
        '<div class="ath-zoom__actions">' +
          '<span id="parkrun-zoom-measure"></span>' +
          '<label class="visually-hidden" for="parkrun-zoom-shape">Image shape</label>' +
          '<select class="ath-zoom__shape" id="parkrun-zoom-shape" title="Image shape">' +
            '<option value="auto">Auto</option><option value="landscape">Landscape 3:2</option>' +
            '<option value="portrait">Portrait 4:5</option><option value="square">Square 1:1</option></select>' +
          '<button type="button" class="ath-zoom__download ath-zoom__share" id="parkrun-zoom-share" hidden>' +
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/></svg>' +
            '<span class="ath-zoom__download-words">Share</span></button>' +
          '<button type="button" class="ath-zoom__download" id="parkrun-zoom-download">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg>' +
            '<span class="ath-zoom__download-words">Download</span></button>' +
          '<button type="button" class="ath-zoom__close" id="parkrun-zoom-close" aria-label="Close the enlarged chart">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
        '</div>' +
        '<span class="visually-hidden" id="parkrun-zoom-said" aria-live="polite"></span>' +
      '</div>' +
      '<div class="ath-zoom__ranges" id="parkrun-zoom-ranges" role="group" aria-label="Dates shown">' +
        RANGES.map(function (x) {
          return '<button type="button" class="ath-zoom__chip" data-range="' + x[0] + '" aria-pressed="false">' + x[1] + '</button>';
        }).join('') +
        '<span class="ath-zoom__pick" id="parkrun-zoom-pick" hidden>' +
          '<label>From <input type="date" id="parkrun-zoom-from"></label>' +
          '<label>To <input type="date" id="parkrun-zoom-to"></label>' +
        '</span>' +
      '</div>' +
      '<div class="ath-zoom__body">' +
        '<div class="ath-zoom__chart"><div id="parkrun-zoom-chart"></div><div id="parkrun-zoom-key"></div></div>' +
        '<aside class="ath-zoom__details" id="parkrun-zoom-details" aria-live="polite" aria-label="Result details"></aside>' +
      '</div>';
    document.body.appendChild(d);
    var shape = $('parkrun-zoom-shape');
    try { shape.value = localStorage.getItem('ncan-chart-shape') || 'auto'; } catch (e) { /* auto */ }
    shape.addEventListener('change', function () {
      try { localStorage.setItem('ncan-chart-shape', shape.value); } catch (e) { /* not kept */ }
    });
    $('parkrun-zoom-close').addEventListener('click', function () { d.close(); });
    Array.prototype.forEach.call(d.querySelectorAll('#parkrun-zoom-ranges [data-range]'), function (b) {
      b.addEventListener('click', function () {
        zoom.kind = b.dataset.range;
        zoomRanged();
        if (zoom.kind === 'pick') { $('parkrun-zoom-from').focus(); }
      });
    });
    ['parkrun-zoom-from', 'parkrun-zoom-to'].forEach(function (id) { $(id).addEventListener('change', zoomRanged); });
    // Left and Right move between results in date order (only the lit course's, when one is
    // picked in the key), as on the enlarged track charts
    d.addEventListener('keydown', function (e) {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || /INPUT|SELECT/.test(e.target.tagName)) { return; }
      var pts = zoomOrder();
      if (!pts.length) { return; }
      var at = -1;
      pts.forEach(function (p, i) { if (p.r === zoom.at) { at = i; } });
      var n = at < 0 ? (e.key === 'ArrowRight' ? 0 : pts.length - 1)
        : Math.max(0, Math.min(pts.length - 1, at + (e.key === 'ArrowRight' ? 1 : -1)));
      e.preventDefault();
      pts[n].g.focus();
      zoomPick(pts[n].r, pts[n].g);
    });
    d.addEventListener('close', function () { if (zoom.from) { zoom.from.focus(); } if (helpers.onZoom) { helpers.onZoom(null); } });
    $('parkrun-zoom-download').addEventListener('click', zoomDownload);
    $('parkrun-zoom-share').addEventListener('click', function () {
      window.NCANAthleteShare.open({ facts: zoomFacts, image: zoomImage, back: $('parkrun-zoom-share'),
                                      shape: $('parkrun-zoom-shape') });
    });
    zoom.dlg = d;
    return d;
  }
  function zoomDraw() {
    var box = $('parkrun-zoom-chart');
    box.textContent = '';
    var k = $('parkrun-zoom-key');
    k.textContent = '';
    var none = !shown(zoom.spec).length;
    $('parkrun-zoom-download').disabled = none;
    $('parkrun-zoom-share').disabled = none;
    if (none) {
      box.appendChild(el('p', 'records-status', 'No results in these dates.'));
      zoomDetails(null);
      return;
    }
    // as wide as there's room for, and as tall as the screen leaves (not taller than wide)
    var w = Math.max(320, Math.round(box.clientWidth || 1000));
    var h = Math.max(280, Math.min(Math.round(w * 0.62), Math.round(window.innerHeight - 280)));
    var s = drawSvg(zoom.spec, { W: w, H: h, pick: zoomPick, hover: true });
    s.classList.add('is-pickable');
    box.appendChild(s);
    k.appendChild(keyFor(zoom.spec, s));
    if (zoom.spec.note) { k.appendChild(el('p', 'parkrun-chart__note', zoom.spec.note)); }
    var at = zoom.at && s.ncanPoints.filter(function (p) { return p.r === zoom.at; })[0];
    if (at) { zoomPick(at.r, at.g); } else { zoomDetails(null); }
  }
  // the enlarged chart's points in date order: the lit course's only, when one is lit
  function zoomOrder() {
    var s = document.querySelector('#parkrun-zoom-chart svg');
    if (!s || !s.ncanPoints) { return []; }
    var lit = s.classList.contains('is-keying') ? s.querySelector('.parkrun-series.is-lit') : null;
    return s.ncanPoints.filter(function (p) { return !lit || lit.contains(p.g); })
      .slice().sort(function (a, b) { return a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : 0; });
  }
  function zoomPick(r, dot) {
    zoom.at = r;
    Array.prototype.forEach.call(document.querySelectorAll('#parkrun-zoom-chart .parkrun-dot.is-selected'), function (x) {
      x.classList.remove('is-selected');
    });
    if (dot) { dot.classList.add('is-selected'); }
    zoomDetails(r);
  }
  // a result's details beside the chart: when picked, or a prompt
  function zoomDetails(r) {
    var box = $('parkrun-zoom-details');
    box.textContent = '';
    if (!r) {
      box.appendChild(el('p', 'ath-zoom__prompt', 'Point at or tap a result for its details, or use the left and right arrow keys.'));
      return;
    }
    box.appendChild(el('p', 'ath-zoom__mark', clock(r.seconds)));
    if (r.best || r.pb) {
      box.appendChild(el('p', 'ath-zoom__tags', r.best && r.pb ? 'A new overall PB at the time, and a course PB'
        : r.best ? 'A new overall PB at the time' : 'A new course PB at the time'));
    }
    var dl = el('dl', 'ath-zoom__facts');
    [['Course', r.event + (r.junior ? ' (2 km)' : '')], ['Date', day(r.date)], ['Pace', paceText(pace(r))],
     ['Run', r.run ? '#' + r.run : ''], ['Place', r.pos ? String(r.pos) : ''],
     ['Age grade', typeof r.age_grade === 'number' ? r.age_grade.toFixed(2) + '%' : '']].forEach(function (f) {
      if (!f[1]) { return; }
      dl.appendChild(el('dt', null, f[0]));
      dl.appendChild(el('dd', null, f[1]));
    });
    box.appendChild(dl);
    if (r.event_url) {
      var p = el('p', 'ath-zoom__link');
      var a = el('a', null, 'parkrun’s results for that day');
      a.href = r.event_url.replace(/results\/?$/, 'results/') + (r.run ? r.run + '/' : '');
      a.target = '_blank'; a.rel = 'noopener';
      p.appendChild(a);
      box.appendChild(p);
    }
  }
  function zoomOpen(spec, r, from) {
    var d = zoomBuild();
    // from the page: all results; a redraw (Time / Pace) keeps the dates picked
    if (from) {
      zoom.from = from; zoom.kind = 'all';
      $('parkrun-zoom-from').value = ''; $('parkrun-zoom-to').value = '';
    }
    zoom.base = spec; zoom.at = r || null;
    $('parkrun-zoom-title').textContent = spec.title;
    var sw = $('parkrun-zoom-measure');
    sw.textContent = '';
    if (spec.measured) { sw.appendChild(measureSwitch()); }
    $('parkrun-zoom-share').hidden = !(window.NCANAthleteShare && window.NCANAthleteShare.can());
    if (!d.open) { d.showModal(); }
    zoomRanged();
    $('parkrun-zoom-title').focus();
  }
  function zoomFacts() {
    var dates = shown(zoom.spec).map(function (r) { return r.date; }).sort();
    var chip = document.querySelector('#parkrun-zoom-ranges [aria-pressed="true"]');
    return { event: zoom.spec.event, from: dates[0] || '', to: dates[dates.length - 1] || '',
             range: chip && zoom.kind !== 'pick' ? chip.textContent : '',
             view: 'timeline', wind: '' };
  }
  // the enlarged chart as an image (a canvas), with this name above it
  function zoomImage(title, scale) {
    var IMG = window.NCANChartImage, d = zoom.dlg, cs = window.getComputedStyle(d);
    var css = function (sel, prop, dflt) { var x = d.querySelector(sel); return x ? window.getComputedStyle(x)[prop] : dflt; };
    var key = [];
    Array.prototype.forEach.call(d.querySelectorAll('#parkrun-zoom-key .parkrun-key li'), function (li) {
      var sw = li.querySelector('.parkrun-key__mark');
      if (sw) { key.push({ swatch: sw, words: li.dataset.words || li.textContent.trim() }); }
    });
    var holder = null;
    var draw = function (w, h) {
      holder = document.createElement('div');
      holder.setAttribute('aria-hidden', 'true');
      holder.style.cssText = 'position:absolute;left:-10000px;top:0;width:' + w + 'px;pointer-events:none';
      var s = drawSvg(zoom.spec, { W: w, H: h });
      var lit = d.querySelector('#parkrun-zoom-chart svg.is-keying .parkrun-series.is-lit');
      if (lit) {
        s.classList.add('is-keying');
        var g = s.querySelector('.parkrun-series[data-series="' + lit.getAttribute('data-series') + '"]');
        if (g) { g.classList.add('is-lit'); }
      }
      holder.appendChild(s);
      d.appendChild(holder);
      return s;
    };
    var f = zoomFacts();
    var dark = (function () {
      var m = String(cs.backgroundColor).match(/\d+(\.\d+)?/g);
      return m ? (+m[0] * 299 + +m[1] * 587 + +m[2] * 114) / 1000 < 128 : false;
    }());
    return IMG.render({
      scale: scale,
      shape: IMG.pick($('parkrun-zoom-shape').value, window.innerWidth, window.innerHeight),
      draw: draw,
      done: function () { if (holder) { holder.remove(); holder = null; } },
      dark: dark,
      title: title,
      subtitle: IMG.subtitle(zoom.spec.title, '', f.from, f.to),
      key: key,
      note: zoom.spec.note || '',
      colours: { bg: cs.backgroundColor, heading: css('.ath-zoom__title', 'color', cs.color),
                 text: cs.color, soft: css('.ath-zoom__prompt', 'color', cs.color) },
      fonts: { display: css('.ath-zoom__title', 'fontFamily', cs.fontFamily), sans: cs.fontFamily }
    });
  }
  function zoomDownload() {
    var IMG = window.NCANChartImage, said = $('parkrun-zoom-said'), b = $('parkrun-zoom-download');
    if (!IMG) { return; }
    b.disabled = true;
    said.textContent = 'Making the image…';
    zoomImage(page.name).then(function (canvas) {
      return IMG.save(canvas, IMG.fileName(page.name, zoom.spec.title));
    }).then(function (how) {
      said.textContent = how === 'shared' ? 'Image shared.' : 'Image saved.';
    }).catch(function () { said.textContent = 'Sorry, the image could not be made.'; })
      .then(function () { b.disabled = false; });
  }

  // "2026-12-01T09:50:00" (the server's time, New Zealand) -> "9:50am, 01/12/2026"
  function ranAt(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(iso || ''));
    if (!m) { return ''; }
    var h = +m[4];
    return (h % 12 || 12) + ':' + m[5] + (h < 12 ? 'am' : 'pm') + ', ' + m[3] + '/' + m[2] + '/' + m[1];
  }

  function stat(dl, value, words) {
    var d = el('div', 'stat');
    d.appendChild(el('dt', null, value));
    d.appendChild(el('dd', null, words));
    dl.appendChild(d);
  }

  /* Update, above the totals: for the people who manage the page (the API gives them
     `id`), up to the daily limit */
  function updater(data, first) {
    var box = el('div', 'parkrun-update');
    var b = el('button', 'btn btn--accent btn--sm', 'Update parkrun results');
    b.type = 'button';
    var said = el('p', 'parkrun-update__said');
    said.setAttribute('role', 'status');
    var left = function (d) {
      var ran = ranAt(d.fetched);
      var last = ran ? 'Last retrieved ' + ran + '.' : '';
      var now = !d.switched_on ? 'Getting parkrun results isn’t switched on just now.'
        : d.pulls_left === 0 ? 'No more updates today: try again tomorrow.'
        : d.pulls_left == null ? '' : d.pulls_left + ' update' + (d.pulls_left === 1 ? '' : 's') + ' left today.';
      return [last, now].filter(Boolean).join(' ');
    };
    b.disabled = !data.switched_on || data.pulls_left === 0;
    said.textContent = left(data);
    b.addEventListener('click', function () {
      b.disabled = true;
      said.textContent = 'Getting ' + first + '’s results from parkrun…';
      NCAN.send('/athletes/' + encodeURIComponent(page.slug) + '/parkrun/update', {}).then(function (r) {
        if (r.status === 200) { render(r.body, page.name, page.slug, 'Updated: ' + (r.body.results || []).length + ' results.'); return; }
        said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').';
        b.disabled = false;
      }, function (e) { said.textContent = e.message; b.disabled = false; });
    });
    box.appendChild(b);
    box.appendChild(said);
    return box;
  }

  // 1 -> "1st", 22 -> "22nd", 13 -> "13th"
  function ordinal(n) {
    var s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th';
    return n + s;
  }
  // the tab's lede: the latest result, e.g. "Latest: Riverside parkrun, 6 Dec 2026: 22:15,
  // 12th, 61.4% age grade. A new overall PB."
  function latestWords(r) {
    if (!r) { return 'No parkrun results yet.'; }
    var bits = [r.time || clock(r.seconds)];
    if (r.pos) { bits.push(ordinal(r.pos)); }
    if (typeof r.age_grade === 'number') { bits.push(r.age_grade.toFixed(1) + '% age grade'); }
    return 'Latest: ' + r.event + ', ' + day(r.date) + ': ' + bits.join(', ') + '.' + (pbWords(r) ? ' A new ' + pbWords(r) + '.' : '');
  }

  // the run's results page at parkrun: the course's results link (".../riverlution/results/")
  // and the run's number; only parkrun's own https addresses
  function runUrl(r) {
    var u = r && r.event_url;
    if (!u || !r.run || !/^https:\/\/www\.parkrun\.[a-z.]+\/[^?#]*results\/$/.test(u)) { return ''; }
    return u + r.run + '/';
  }

  /* The athlete page's parkrun tabs: parkrun (5 km) and junior parkrun (2 km), each a tab
     of its own, there only when it has results. One update gets both. The page hears
     which have results ("ncan:parkrun") to show their tabs. */
  function render(data, name, slug, message) {
    page.data = data; page.name = name || ''; page.slug = slug || page.slug;
    var rs = data.results || [];
    var first = (name || '').split(' ')[0] || 'This athlete';
    markBests(rs);
    var fives = rs.filter(function (r) { return !r.junior; }), juniors = rs.filter(function (r) { return r.junior; });
    part('parkrun', fives, data.total || fives.length, data, first, message, false);
    part('junior-parkrun', juniors, data.junior_total || juniors.length, data, first, message, true);
    try {
      document.dispatchEvent(new CustomEvent('ncan:parkrun', { detail: { fives: fives.length, juniors: juniors.length } }));
    } catch (e) { /* an old browser: the tabs as they were */ }
  }
  function part(id, rs, count, data, first, message, junior) {
    var out = $(id + '-out');
    if (!out) { return; }
    out.textContent = '';
    if (!rs.length) { return; }
    var sum = summary(rs);
    var lede = $(id + '-lede'), link = runUrl(sum.latest);
    lede.textContent = latestWords(sum.latest);
    if (link) {   // "Latest" links to that run's results at parkrun
      lede.textContent = lede.textContent.replace(/^Latest/, '');
      var a = el('a', null, 'Latest');
      a.href = link; a.target = '_blank'; a.rel = 'noopener';
      lede.insertBefore(a, lede.firstChild);
    }
    // the athlete page shows one view at a time (Results, Personal bests or Charts):
    // each part says which it belongs to
    var whole = out;
    var parts = {};
    ['results', 'pbs', 'charts'].forEach(function (v) {
      parts[v] = el('div', 'parkrun-part');
      parts[v].setAttribute('data-part', v);
      whole.appendChild(parts[v]);
    });
    out = parts.results;
    if ('id' in data && data.id) {
      var up = updater(data, first);
      if (message) { up.querySelector('.parkrun-update__said').textContent = message + ' ' + up.querySelector('.parkrun-update__said').textContent; }
      out.appendChild(up);
    }
    var dl = el('dl', 'stats__grid ath-stats');
    var what = junior ? 'junior parkrun' : 'parkrun';
    stat(dl, String(count), count === 1 ? what : what + 's');
    stat(dl, String(sum.courses.length), sum.courses.length === 1 ? 'Course' : 'Courses');
    var quick = fastest(rs);
    if (quick) { stat(dl, clock(quick.seconds), junior ? 'Fastest 2 km' : 'Fastest 5 km'); }
    if (sum.bestAge) { stat(dl, sum.bestAge.age_grade.toFixed(1) + '%', 'Best age grade'); }
    out.appendChild(dl);

    var charts = el('div', 'parkrun-charts');
    (junior ? [timesSpec(rs, 'junior parkrun 2 km')] : [timesSpec(rs, 'parkrun 5 km'), ageSpec(rs)]).forEach(function (spec) {
      page.specs[spec.key] = spec;
      var c = card(spec);
      if (c) { charts.appendChild(c); }
    });
    parts.charts.appendChild(charts);

    // the best and latest at each course
    out.appendChild(el('h3', 'ath-sub__title ath-sub__title--plain', 'Each course'));
    var wrap = el('div', 'table-wrap');
    out.appendChild(wrap);
    sortTable(wrap, sum.courses, COURSE_COLS, sorts[id + '-courses'] || (sorts[id + '-courses'] = { key: 'parkruns', dir: -1 }),
      'Best and latest time at each ' + what + ' course', function (x, y) { return NAMES.compare(x.event, y.event); });

    // each overall PB, the newest first
    parts.pbs.appendChild(el('h3', 'ath-sub__title ath-sub__title--plain', 'Personal bests'));
    var wrap2 = el('div', 'table-wrap');
    parts.pbs.appendChild(wrap2);
    sortTable(wrap2, rs.filter(function (r) { return r.best; }), PB_COLS, sorts[id + '-pbs'] || (sorts[id + '-pbs'] = { key: 'Date', dir: -1 }),
      'Each ' + what + ' personal best', function (x, y) { return oldest(y, x); });

    if (data.profile) {
      var p = el('p', 'records-note');
      var a2 = el('a', null, first + '’s parkrun profile');
      a2.href = data.profile; a2.target = '_blank'; a2.rel = 'noopener';
      p.appendChild(a2);
      out.appendChild(p);
    }
  }

  /* The tables: each heading sorts the table (again to turn it round), as on the results
     table. A column: {key, head, label (when the heading needs more words), by (what it
     sorts by), dir (the way it starts: 1 up, -1 down), cell (its cell for a row)}. Each
     table's sort is kept while the page is open. */
  var sorts = {};
  function td(words) { return el('td', null, words); }
  // a time linking to parkrun's results for that day, when there's a link
  function runCell(r) {
    var cell = el('td');
    var link = r && r.event_url ? r.event_url.replace(/results\/?$/, 'results/') + (r.run ? r.run + '/' : '') : '';
    if (link) {
      var a = el('a', null, clock(r.seconds));
      a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.title = 'parkrun’s results for that day';
      cell.appendChild(a);
    } else if (r) { cell.textContent = clock(r.seconds); }
    return cell;
  }
  function rowHead(words) { var th = el('th', null, words); th.scope = 'row'; return th; }
  // Each course: names A to Z, the fastest, the most parkruns and the newest first
  var COURSE_COLS = [
    { key: 'Course', head: 'Course', dir: 1, by: function (co) { return co.event; }, cell: function (co) { return rowHead(co.event); } },
    { key: 'parkruns', head: 'parkruns', dir: -1, by: function (co) { return co.runs; }, cell: function (co) { return td(String(co.runs)); } },
    { key: 'Best', head: 'Best', dir: 1, by: function (co) { return co.best ? co.best.seconds : Infinity; }, cell: function (co) { return runCell(co.best); } },
    { key: 'BestOn', head: 'On', label: 'Best on', dir: -1, by: function (co) { return co.best ? co.best.date : ''; },
      cell: function (co) { return td(co.best ? day(co.best.date) : ''); } },
    { key: 'Latest', head: 'Latest', dir: 1, by: function (co) { return co.latest ? co.latest.seconds : Infinity; }, cell: function (co) { return runCell(co.latest); } },
    { key: 'LatestOn', head: 'On', label: 'Latest on', dir: -1, by: function (co) { return co.latest ? co.latest.date : ''; },
      cell: function (co) { return td(co.latest ? day(co.latest.date) : ''); } }
  ];
  // Personal bests: each overall PB, the newest first to start with
  var PB_COLS = [
    { key: 'Date', head: 'Date', dir: -1, by: function (r) { return r.date; }, cell: function (r) { return rowHead(day(r.date)); } },
    { key: 'Course', head: 'Course', dir: 1, by: function (r) { return r.event; }, cell: function (r) { return td(r.event); } },
    { key: 'Time', head: 'Time', dir: 1, by: function (r) { return r.seconds; }, cell: runCell },
    { key: 'Pace', head: 'Pace', dir: 1, by: function (r) { return pace(r); }, cell: function (r) { return td(paceText(pace(r))); } },
    { key: 'Age', head: 'Age grade', dir: -1, by: function (r) { return typeof r.age_grade === 'number' ? r.age_grade : -1; },
      cell: function (r) { return td(typeof r.age_grade === 'number' ? r.age_grade.toFixed(1) + '%' : ''); } }
  ];
  function sortTable(wrap, rows, cols, state, label, tie) {
    wrap.textContent = '';
    var by = cols.filter(function (c) { return c.key === state.key; })[0].by;
    var sorted = rows.slice().sort(function (a, b) {
      var x = by(a), y = by(b);
      var c = typeof x === 'string' ? NAMES.compare(x, y) : (x < y ? -1 : x > y ? 1 : 0);
      return c * state.dir || tie(a, b);
    });
    var table = el('table', 'schedule parkrun-courses');
    table.setAttribute('aria-label', label);
    var head = el('tr');
    cols.forEach(function (col) {
      var th = el('th');
      th.scope = 'col';
      var on = state.key === col.key;
      if (on) { th.setAttribute('aria-sort', state.dir > 0 ? 'ascending' : 'descending'); }
      var b = el('button', 'ath-sort' + (on ? ' is-active' : ''), col.head);
      if (col.label) { b.setAttribute('aria-label', col.label); }
      b.type = 'button';
      b.appendChild(el('span', 'ath-sort__arrow', on ? (state.dir > 0 ? '▲' : '▼') : '↕'));
      b.addEventListener('click', function () {
        if (on) { state.dir = -state.dir; } else { state.key = col.key; state.dir = col.dir; }
        sortTable(wrap, rows, cols, state, label, tie);
        var again = wrap.querySelector('.ath-sort.is-active');
        if (again) { again.focus(); }
      });
      th.appendChild(b);
      head.appendChild(th);
    });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
    var body = el('tbody');
    sorted.forEach(function (row) {
      var tr = el('tr');
      cols.forEach(function (col) { tr.appendChild(col.cell(row)); });
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
  }

  /* Page settings: the ID, and getting the results --------------------------- */

  // what linking a parkrun ID means, said plainly before anyone links one
  function rules(first) {
    var box = el('div', 'parkrun-rules');
    box.setAttribute('role', 'note');
    box.appendChild(el('p', 'parkrun-rules__head', 'Only add ' + first + '’s own parkrun ID'));
    var ul = el('ul');
    ['A parkrun ID belongs to one person. Add only the ID of the athlete this page is for: never anyone else’s, ' +
       'even a family member’s.',
     'Using these tools to get or look at anyone else’s parkrun results is misuse, and it isn’t acceptable.',
     'The club records who adds and updates each ID. Misuse means the club removes the ID and its results, and ' +
       'may stop that person adding or updating parkrun results. It also risks parkrun’s permission for the ' +
       'whole club.'].forEach(function (w) { ul.appendChild(el('li', null, w)); });
    box.appendChild(ul);
    return box;
  }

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
          window.NCANUI.ask({ title: 'Remove ' + first + '’s parkrun ID?', text: 'Every parkrun result the club has kept for ' + first +
            ' goes too.', ok: 'Remove', danger: true }).then(function (ok) {
            if (!ok) { return; }
            busy(true);
            NCAN.send(base + '/remove', {}).then(function (r) {
              if (r.status === 200) { draw(r.body); said('Removed: the club no longer keeps any parkrun results for ' + first + '.'); }
              else { said(why(r)); }
            }, function (e) { said(e.message); }).then(function () { busy(false); });
          });
        });
        row.appendChild(rm);
        out.appendChild(row);
        out.appendChild(el('p', 'mem-help', left(d)));
        return;
      }
      var form = el('form', 'access-add');
      form.noValidate = true;
      var field = el('p', 'field field--grow');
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
      out.appendChild(rules(first));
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
      // the person linking it says, in so many words, that it is this athlete's own ID
      out.appendChild(rules(first));
      var ok = el('p', 'field ath-check parkrun-ok');
      var box2 = el('input');
      box2.type = 'checkbox'; box2.id = 'parkrun-ok';
      var lab = el('label', null, 'I confirm parkrun ID ' + c.id + ' belongs to ' + first + ', the athlete this page is ' +
        'for, and that I may add it as ' + first + '’s parent or caregiver (or as ' + first + ', 16 or over).');
      lab.htmlFor = 'parkrun-ok';
      ok.appendChild(box2); ok.appendChild(lab);
      out.appendChild(ok);
      var row = el('div', 'btn-row');
      var yes = el('button', 'btn btn--accent', 'Yes, get the results');
      yes.type = 'button';
      yes.disabled = true;
      box2.addEventListener('change', function () { yes.disabled = !box2.checked; });
      yes.addEventListener('click', function () {
        if (!box2.checked) { return; }
        get(c.id, 'Getting the results from parkrun…', true);
      });
      var no = el('button', 'btn btn--ghost', 'No, that’s someone else');
      no.type = 'button';
      no.addEventListener('click', load);
      row.appendChild(yes); row.appendChild(no);
      out.appendChild(row);
    }
    function get(id, words, confirmed) {
      busy(true);
      said(words);
      NCAN.send(base + '/update', confirmed ? { id: id, confirm: true } : { id: id }).then(function (r) {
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
  helpers.openChart = openChart;
  helpers.closeChart = closeChart;
  helpers.onZoom = null;
  helpers.settings = settings;
  return helpers;
}));
