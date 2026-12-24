(function () {
  'use strict';

  /* Athlete page ------------------------------------------------------
     Reads the athlete from the club's API (GET /v1/athletes/<id>; see
     assets/js/ncan-account.js), only for someone signed in who may see
     them: their family, a coach or an administrator. Anyone else gets
     "not found". The athlete is in the address after #/: a URL-safe version
     of their name (/athlete/#/sam-brown), given by the API, never a number
     (Privacy Act IPP 13), and the part after # never reaches the web server.
     A section of the page follows it (/athlete/#/sam-brown/out-of-stadia); an
     in-page link (#out-of-stadia) is kept in that form. An old link's number
     (#/24222905) still works and is swapped for the name.

     The filters (season, team, wind, events) feed every section: the
     personal bests, the charts and the table all describe the same set
     of results. */

  var SVG = 'http://www.w3.org/2000/svg';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var WIND_LIMIT = 2.0;   // over this a mark is wind-assisted
  // events that change implement or height between grades
  var SPEC_CHANGES = /shot|discus|javelin|hammer|hurdle|vortex|weight/i;
  // a meeting's running order: sprints, distance, hurdles, walks, throws, jumps
  var FIELD_ORDER = ['Shot Put', 'Discus', 'Javelin', 'Hammer', 'Vortex',
                     'Long Jump', 'Triple Jump', 'High Jump', 'Pole Vault'];

  var $ = function (id) { return document.getElementById(id); };
  var athlete = null;
  var recordChips = {};   // {date|event|source: the chip for a result that set a club record}
  // seasons on the charts (assets/js/athlete-seasons.js); the page still works without it
  var SEASONS = window.NCANSeasons || null;
  // the page's address (assets/js/athlete-address.js): what it says and how to write it
  var ADDRESS = window.NCANAthleteAddress;
  var SEASONS_ON = true;     // "Show seasons": winter bands and season names; kept on the device
  try { SEASONS_ON = localStorage.getItem('ncan-athlete-seasons') !== '0'; } catch (e) { /* default */ }
  var BY_SEASON = false;     // the charts' view: Timeline (false) or By season; kept on the device
  try { BY_SEASON = localStorage.getItem('ncan-athlete-chart-view') === 'season'; } catch (e) { /* default */ }
  // wind-adjusted estimates (assets/js/wind-adjust.js); the page still works without it
  var WIND = window.NCANWind || null;
  var WIND_ADJ = false;      // the charts' marks: As run (false) or Wind adjusted; kept on the device
  try { WIND_ADJ = localStorage.getItem('ncan-athlete-wind-view') === 'adjusted'; } catch (e) { /* default */ }
  // the value axis: flipped (true) puts better down. Time charts start that way, as a
  // time's number goes down as it gets better ("↓ faster"); distance charts start with
  // further up. Clicking a chart's "faster" flips every time chart, "further" every
  // distance one; each is kept on the device
  var FLIP = { faster: true, further: false };
  try {
    FLIP.faster = localStorage.getItem('ncan-athlete-chart-flip-faster') !== '0';
    FLIP.further = localStorage.getItem('ncan-athlete-chart-flip-further') === '1';
  } catch (e) { /* default */ }
  var HIDE_EMPTY = false;    // "Hide empty months": off by default; kept on the device
  try { HIDE_EMPTY = localStorage.getItem('ncan-athlete-hide-months') === '1'; } catch (e) { /* default */ }
  // the downloaded image's shape: what's picked beside Download, which starts as last time's pick
  function storedShape() {
    try { return localStorage.getItem('ncan-chart-shape') || 'auto'; } catch (e) { return 'auto'; }
  }
  function shapeChoice() {
    var sel = document.getElementById('ath-zoom-shape');
    return sel && sel.value ? sel.value : storedShape();
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  var TODAY = isoOf(new Date());
  // what the last drawing of the charts used, for the enlarged chart
  var CHART = { groups: [], pbOf: {}, sbOf: {} };
  var CHARTS_FIRST = 4;     // charts shown before Show all charts
  var chartsAll = false;    // Show all charts pressed (for this visit)
  var eventsOff = {};    // events switched off with the chips
  var dayOnly = '';      // one meeting day's results only ('YYYY-MM-DD'), from the address or the Overview
  // The season chosen, in Track and field or Cross country and road: one season for both,
  // so switching sport keeps it. A sport with no results in it shows all seasons and says
  // so (seasonMissed), and keeps the choice for the sport that has it.
  var seasonWant = '';
  var FOLD_OVER = 100;      // Results by season: more than this, and seasons past the latest two start folded
  var seasonsOpen = {};     // the folded seasons opened (for this visit)
  var seasonMissed = '';
  var clearFilters = function () {};
  var EVENT_NAMES = [];  // every event with a chip, in chip order
  function eventSlug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  // the one event shown, when the chips show just one of several; else ''
  // the events shown, as address parts, when some (not all but one) are switched off; else []
  function eventsShown() {
    if (!EVENT_NAMES.some(function (n) { return eventsOff[n]; })) { return []; }
    return EVENT_NAMES.filter(function (n) { return !eventsOff[n]; }).map(eventSlug);
  }
  function onlyEvent() {
    var on = EVENT_NAMES.filter(function (n) { return !eventsOff[n]; });
    return EVENT_NAMES.length > 1 && on.length === 1 ? on[0] : '';
  }

  function text(tag, cls, value) {
    var el = document.createElement(tag);
    if (cls) { el.className = cls; }
    if (value !== undefined && value !== null) { el.textContent = value; }
    return el;
  }
  function svg(tag, attrs) {
    var el = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }
  function parseDate(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  // a Date's wall-clock time as a day number, the same count as NCANSeasons.dayNum()
  function dayNumOf(d) {
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 864e5;
  }
  function longDate(iso) { var d = parseDate(iso); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
  function shortDate(d) { return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3); }
  function ordinal(n) { return NCANUI.ordinal(n); }   // ui.js

  /* Marks --------------------------------------------------------------- */

  function better(r) { return r.field ? 'higher' : 'lower'; }
  function isBetter(a, b) { return a.field ? a.value > b.value : a.value < b.value; }
  // only a timed mark can be wind-assisted: not a false start (FS), DNF or DQ
  function windy(r) { return !r.field && typeof r.value === 'number' && typeof r.wind === 'number' && r.wind > WIND_LIMIT; }
  // a wind-assisted mark is written with a w after it, as results lists do: 32.27w
  // Marks in words, not results-sheet shorthand: 'FS' is a false start, '15.87q'
  // is 15.87 (qualified for the next round, shown as its own tag). A wind-assisted
  // mark is said in words beside it rather than with a 'w'.
  var NO_MARK_WORDS = {
    FS: 'False start', DNF: 'Did not finish', DQ: 'Disqualified', DNS: 'Did not start',
    NM: 'No mark', ND: 'No distance', NH: 'No height', NT: 'No time',
    FOUL: 'Foul', F: 'Foul', UNTIMED: 'Untimed', UNMEASURED: 'Not measured'
  };
  // Marks as the official results show them (12.47, 2:44.87, 4.56m): the event
  // says whether it's a time or a distance. Field marks always end in m.
  function markText(r) {
    var m = (r.mark || '').trim();
    if (NO_MARK_WORDS[m.toUpperCase()]) { return NO_MARK_WORDS[m.toUpperCase()]; }
    m = m.replace(/\s*[qQ]$/, '');
    if (!m) { return '–'; }
    if (r.field && typeof r.value === 'number') { return m.replace(/\s*m$/i, '') + 'm'; }
    return m;
  }
  // The same mark in words, for chart descriptions read on their own or aloud:
  // 12.47 seconds, 2 minutes 44.87 seconds, 4.56 metres.
  function markSpoken(r) {
    if (typeof r.value !== 'number') { return markText(r); }
    var m = markText(r);
    if (r.field) { return m.replace(/m$/, '') + ' metres'; }
    var p = m.split(':');
    if (p.length === 1) { return m + ' seconds'; }
    if (p.length === 2) { return +p[0] + ' minute' + (+p[0] === 1 ? ' ' : 's ') + p[1] + ' seconds'; }
    return +p[0] + ' hour' + (+p[0] === 1 ? ' ' : 's ') + +p[1] + ' minutes ' + p[2] + ' seconds';
  }
  function qualified(r) { return typeof r.value === 'number' && /[qQ]$/.test((r.mark || '').trim()); }
  function windText(w) { return (w > 0 ? '+' : '') + w.toFixed(1); }
  // A result's wind-adjusted estimate ({ value, rough }), or null: a guide only,
  // never the mark. noEstimate: a reading on an event that has estimates, but
  // beyond its limit.
  function windEst(r) { return WIND && typeof r.value === 'number' ? WIND.estimate(r.event, r.value, r.wind) : null; }
  function noEstimate(r) {
    return !!WIND && typeof r.value === 'number' && typeof r.wind === 'number' && WIND.applies(r.event) && !windEst(r);
  }
  function estWords(r, e) {
    return 'Wind adjusted ≈ ' + formatValue(e.value, r.field) + (e.rough ? ' (rough)' : '');
  }

  // A result's age group: the grade the meeting recorded, or else the one worked
  // out from the member's birth year (U16-U20, Senior, Masters, or a grade).
  function groupOf(r) { return r.grade ? 'Grade ' + r.grade : r.age_group || ''; }
  function groupShort(r) { return r.grade ? String(r.grade) : (r.age_group || '').replace(/^Grade /, ''); }
  // for sorting: the age in years each group stands for
  function groupAge(r) {
    var g = groupOf(r), m = /(\d+)/.exec(g);
    if (!g) { return null; }
    if (g === 'Senior') { return 20; }
    if (g === 'Masters') { return 35; }
    return /^U/.test(g) ? +m[1] - 1 : +m[1];
  }

  // Throws: the implement's weight, as the meeting published it, or - with "Infer
  // unrecorded throw weights" ticked - the usual one for the grade or age group
  // (ncan-api's config/implements.json). Personal bests for throws are per weight.
  var INFER = false, PER_WEIGHT = false;
  try {
    INFER = localStorage.getItem('ncan-athlete-infer') === '1';
    PER_WEIGHT = localStorage.getItem('ncan-athlete-perweight') === '1';
  } catch (e) { /* defaults */ }
  function isThrow(r) { return THROWS.test(r.event); }
  function weightOf(r) { return r.implement || (INFER && r.implement_usual) || ''; }
  function weightGuessed(r) { return !r.implement && INFER && !!r.implement_usual; }
  function weightWords(r) {
    var w = weightOf(r);
    return w ? w + (weightGuessed(r) ? ' (usual for the grade)' : '') : 'weight not recorded';
  }
  // what a personal best is counted within: the event, and for a throw its weight
  function pbKey(r) { return isThrow(r) ? r.event + ' ' + (weightOf(r) || '(weight not recorded)') : r.event; }
  // lightest first; an unknown weight last
  function weightOrder(w) {
    var m = /([\d.]+)\s*(kg|g|lb)/.exec(w || '');
    if (!m) { return 1e9; }
    return m[2] === 'g' ? +m[1] / 1000 : m[2] === 'lb' ? +m[1] * 0.4536 : +m[1];
  }

  // Results that set a new personal best when they happened: in date order, each
  // wind-legal mark better than every earlier one in that event (and, for a throw,
  // at that weight; a first mark doesn't count). Worked out once over all results,
  // whatever is filtered.
  var newPb = [], newPbPrev = [];   // and the best each one beat, for PB cards
  function findNewPbs(all) {
    var bestSoFar = {};
    all.filter(function (r) { return typeof r.value === 'number' && !windy(r); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })
      .forEach(function (r) {
        var k = pbKey(r), b = bestSoFar[k];
        if (b && isBetter(r, b)) { newPb.push(r); newPbPrev.push(b); }
        if (!b || isBetter(r, b)) { bestSoFar[k] = r; }
      });
  }
  function isNewPb(r) { return newPb.indexOf(r) !== -1; }

  /* Share cards (assets/js/pb-card.js): any measured result can be made into a card. Its
     headline says what it was: a new PB, the PB, the season's best, or just the result
     (with the place when it was 1st to 3rd). A wind-assisted mark is never a PB card. */
  function cardable(r) { return !!(window.NCANPbCard && r && typeof r.value === 'number'); }
  function cardKind(r, pbs, sbs) {
    if (!windy(r)) {
      if (isNewPb(r) && pbBefore(r)) { return 'newpb'; }
      if (isNewPb(r) || (pbs && pbs[pbKey(r)] === r)) { return 'pb'; }
      if (sbs && sbs[pbKey(r) + '|' + r.season] === r) { return 'sb'; }
    }
    return 'result';
  }
  function pbBefore(r) { var i = newPb.indexOf(r); return i === -1 ? null : newPbPrev[i]; }
  // how many new PBs in this event (and weight) this season, up to and including this one
  function pbsInSeason(r) {
    return newPb.filter(function (p) { return pbKey(p) === pbKey(r) && p.season === r.season && p.date <= r.date; }).length;
  }
  function eventLabel(r) { return r.event + (isThrow(r) && weightOf(r) ? ' (' + weightOf(r) + ')' : ''); }
  // the share icon that sits beside a mark's link
  function cardButton(r, kind, oos) {
    var b = text('button', 'ath-pb-share');
    b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 15V3M7 8l5-5 5 5M5 13v7h14v-7"/></svg>';
    b.title = 'Share card';
    b.setAttribute('aria-label', 'Make a share card of ' + (oos ? oos.event + ' ' + r.mark : eventLabel(r) + ' ' + markText(r)) + ', ' + longDate(r.date));
    b.addEventListener('click', function () { cardOpen(r, b, kind || 'result', oos); });
    return b;
  }

  // seconds as 12.34 or 1:02.34; metres as 4.56m
  function formatValue(v, field, axis) {
    if (field) { return v.toFixed(2) + ' m'; }
    if (v >= 60 && axis) {
      // short enough for a chart's scale: 1:02 min, 1:02.5 min
      var am = Math.floor(v / 60), as = v - am * 60;
      var st = Math.abs(as - Math.round(as)) < 0.005 ? String(Math.round(as)) : as.toFixed(1);
      return am + ':' + (as < 10 ? '0' : '') + st + ' min';
    }
    if (v >= 60) {
      var m = Math.floor(v / 60), s = v - m * 60;
      return m + ' min ' + (s < 10 ? '0' : '') + s.toFixed(2) + ' s';
    }
    return v.toFixed(2) + ' s';
  }
  function difference(first, last, field) {
    var d = last - first;
    if (Math.abs(d) < 0.005) { return 'level'; }
    var good = field ? d > 0 : d < 0;
    var amount = field ? Math.abs(d).toFixed(2) + ' m' : Math.abs(d).toFixed(2) + ' s';
    return (good ? 'better by ' : 'down by ') + amount;
  }

  function eventRank(name) {
    var fi = FIELD_ORDER.indexOf(name);
    if (fi !== -1) { return 10000 + fi; }
    var m = /^(\d+)m/.exec(name);
    var dist = m ? +m[1] : 9000;
    if (/hurdle/i.test(name)) { return 5000 + dist; }
    if (/walk/i.test(name)) { return 7000 + dist; }
    return dist;
  }

  /* Filtering ----------------------------------------------------------- */

  function filters() {
    return { season: $('ath-season').value, team: $('ath-team').value, wind: $('ath-wind').checked, day: dayOnly };
  }
  function isFiltered(f) {
    return !!f.season || !!f.team || f.wind || !!f.day || Object.keys(eventsOff).some(function (k) { return eventsOff[k]; });
  }
  // what the page describes: results passing season, team and the event chips
  function shown() {
    var f = filters();
    return athlete.results.filter(function (r) {
      if (f.season && r.season !== f.season) { return false; }
      if (f.day && r.date !== f.day) { return false; }
      if (f.team === 'club' && !r.club) { return false; }
      if (f.team === 'rep' && r.club) { return false; }
      if (eventsOff[r.event]) { return false; }
      return true;
    });
  }
  // marks that can count as a best: numeric, and wind-legal when asked
  function countable(rs) {
    var f = filters();
    return rs.filter(function (r) { return typeof r.value === 'number' && !(f.wind && windy(r)); });
  }

  function byEvent(rs) {
    var out = {};
    rs.forEach(function (r) { (out[r.event] = out[r.event] || []).push(r); });
    return Object.keys(out).sort(function (a, b) { return eventRank(a) - eventRank(b) || a.localeCompare(b); })
      .map(function (name) { return { name: name, results: out[name] }; });
  }

  // as byEvent, but a throw is split by weight: "Shot Put 3kg", "Shot Put 4kg"
  function byWeight(rs) {
    var out = {}, first = {};
    rs.forEach(function (r) {
      var k = pbKey(r);
      (out[k] = out[k] || []).push(r);
      first[k] = first[k] || r;
    });
    return Object.keys(out).sort(function (a, b) {
      var ra = first[a], rb = first[b];
      return eventRank(ra.event) - eventRank(rb.event) || ra.event.localeCompare(rb.event) ||
             weightOrder(weightOf(ra)) - weightOrder(weightOf(rb));
    }).map(function (k) { return { name: k, results: out[k] }; });
  }

  function best(rs) {
    return rs.reduce(function (b, r) { return !b || isBetter(r, b) ? r : b; }, null);
  }

  /* Summary ------------------------------------------------------------- */

  // Totals: track and field for every result the filters show (the event chips too),
  // and cross country, road and relay legs apart, in their own section. A finished
  // race counts at its length (timed or "Untimed"), jumps and throws their marks.
  // Empty ones are left out.
  var JUMPS = /^(long jump|triple jump|high jump|pole vault)/i;
  var THROWS = /^(shot put|discus|javelin|hammer|vortex|weight throw|turbo jav)/i;
  // 1st, 2nd and 3rd places, each in a block of its own with its medal; all three
  // once there's any podium, so the row reads the same from athlete to athlete
  var MEDALS = [['🥇', '1st place', '1st places'], ['🥈', '2nd place', '2nd places'], ['🥉', '3rd place', '3rd places']];
  // the medal row, emptied, made if needed; or none, taken away if it was there
  function medalRow(dl, wanted) {
    var row = document.getElementById(dl.id + '-medals');
    if (!wanted) {
      if (row) { row.parentNode.removeChild(row); }
      return null;
    }
    if (!row) {
      row = text('dl', 'stats__grid ath-stats ath-medals');
      row.id = dl.id + '-medals';
      row.setAttribute('aria-label', 'Podium places');
      dl.parentNode.insertBefore(row, dl.nextSibling);
    }
    row.textContent = '';
    return row;
  }
  function statBlock(dl, value, label, medal) {
    var div = text('div', medal ? 'stat stat--medal' : 'stat');
    var dt = text('dt');
    if (medal) {
      var icon = text('span', 'stat__medal', medal);
      icon.setAttribute('aria-hidden', 'true');
      dt.appendChild(icon);
    }
    dt.appendChild(document.createTextNode(value));
    div.appendChild(dt);
    div.appendChild(text('dd', null, label));
    dl.appendChild(div);
  }

  // At a glance: track and field, relay legs included, as the filters show it. Cross
  // country, road and trail have totals of their own, in their section (renderOffStats).
  function renderStats(track) {
    $('glance').hidden = !athlete.results.length;
    statsInto($('ath-stats'), onlyEvent() ? track : track.concat(relaysShown()));
  }
  function renderOffStats(list) {
    statsInto($('oos-stats'), list);
  }
  // the totals, and a row of podium places when there are any, into a <dl>
  function statsInto(dl, rs) {
    dl.textContent = '';
    var t = { run: 0, walked: 0, jumped: 0, thrown: 0 }, meets = {}, seasons = {}, relays = {};
    var places = [0, 0, 0];
    rs.forEach(function (r) {
      meets[r.date + r.meeting] = 1;
      seasons[r.season] = 1;
      if (r.place >= 1 && r.place <= 3) {
        // a relay team's podium counts once, however many legs this athlete ran for it
        if (r.relay) { relays[[r.date, r.meeting, r.event, r.division || '', r.place, r.relay.team_mark || ''].join('|')] = r.place; }
        else { places[r.place - 1]++; }
      }
      // "800m", or "Cross country 3000m" / "Road relay 2000m" (a relay leg's length)
      var len = (r.oos ? /(\d+)m(?![a-z])/i : /^(\d+)m(?![a-z])/i).exec(r.event);
      var race = /walk/i.test(r.event) ? 'walked' : 'run';
      if (r.value === undefined || r.value === null) {
        if (len && /^untimed$/i.test(r.mark || '')) { t[race] += +len[1]; }
      } else if (JUMPS.test(r.event)) { t.jumped += r.value; }
      else if (THROWS.test(r.event)) { t.thrown += r.value; }
      else if (len) { t[race] += +len[1]; }
    });
    Object.keys(relays).forEach(function (k) { places[relays[k] - 1]++; });
    var podiums = places[0] + places[1] + places[2];
    var n = function (v, dp) { return v.toLocaleString('en-NZ', { maximumFractionDigits: dp || 0 }); };
    // metres, until 10,000 m reads better as km
    var dist = function (m) { return m >= 10000 ? n(m / 1000, 1) + ' km' : n(m, 1) + ' m'; };
    var many = function (k, one, more) { return [n(k), k === 1 ? one : more]; };
    [many(rs.length, 'Result', 'Results'), many(Object.keys(meets).length, 'Meeting', 'Meetings'),
     many(byEvent(rs).length, 'Event', 'Events'), many(Object.keys(seasons).length, 'Season', 'Seasons'),
     t.run ? [n(t.run / 1000, 1) + ' km', 'Run'] : null,
     t.walked ? [n(t.walked / 1000, 1) + ' km', 'Race walked'] : null,
     t.jumped ? [dist(t.jumped), 'Jumped'] : null,
     t.thrown ? [dist(t.thrown), 'Thrown'] : null].filter(Boolean).forEach(function (x) {
      statBlock(dl, x[0], x[1]);
    });
    // the medals: a row of their own, under the rest, only when there's a podium
    var row = medalRow(dl, podiums > 0);
    if (row) {
      MEDALS.forEach(function (m, i) { statBlock(row, n(places[i]), places[i] === 1 ? m[1] : m[2], m[0]); });
    }
    dl.hidden = false;
  }

  function renderPbs(groups) {
    var out = $('ath-pbs');
    out.textContent = '';
    var list = text('ul', 'ath-pbs__list');
    groups.forEach(function (g) {
      var marks = countable(g.results);
      var li = text('li', 'ath-pb');
      var h = text('h3', 'ath-pb__event');
      var ev = g.results[0] && g.results[0].event;
      if (ev && EVENT_NAMES.length > 1) {
        var eb = text('button', 'ath-pb__event-btn', g.name);
        eb.type = 'button';
        eb.title = 'Show only ' + ev + ', on the charts';
        eb.addEventListener('click', function () { showOnly(ev); showTab('track', 'charts', true); });
        h.appendChild(eb);
      } else {
        h.textContent = g.name;
      }
      li.appendChild(h);
      var pb = best(marks);
      if (!pb) {
        li.appendChild(text('p', 'ath-pb__mark ath-pb__mark--none', 'No result'));
        li.appendChild(text('p', 'ath-pb__meta', g.results.length + ' result' + (g.results.length === 1 ? '' : 's') + ', none measured'));
      } else {
        var mark = text('p', 'ath-pb__mark');
        var a = text('a', 'records-source', markText(pb));
        a.href = pb.source; a.target = '_blank'; a.rel = 'noopener';
        a.title = 'Official result';
        mark.appendChild(a);
        if (cardable(pb)) { var only = {}; only[pbKey(pb)] = pb; mark.appendChild(cardButton(pb, cardKind(pb, only))); }
        li.appendChild(mark);
        li.appendChild(text('p', 'ath-pb__meta', longDate(pb.date) + (groupOf(pb) ? ' · ' + groupOf(pb) : '')));
        // a weight filled in from the grade, not published by the meeting: say so
        if (isThrow(pb) && g.results.some(weightGuessed)) {
          li.appendChild(text('p', 'ath-pb__meta ath-pb__guess', g.results.every(weightGuessed)
            ? 'Weight inferred from the grade: the meetings didn’t publish it.'
            : 'Includes results whose weight was inferred from the grade.'));
        }
        if (windy(pb)) {
          // a wind-assisted best doesn't count officially, so give the legal one too
          li.classList.add('ath-pb--wind');
          li.appendChild(text('p', 'ath-pb__wind', 'Wind-assisted ' + windText(pb.wind) + ' m/s'));
          var legal = best(marks.filter(function (r) { return !windy(r); }));
          var lp = text('p', 'ath-pb__legal');
          if (legal) {
            lp.appendChild(document.createTextNode('Best wind-legal: '));
            var la = text('a', 'records-source', markText(legal));
            la.href = legal.source; la.target = '_blank'; la.rel = 'noopener'; la.title = 'Official result';
            // the mark and its share icon never split across lines
            var lk = text('span', 'ath-nowrap');
            lk.appendChild(la);
            if (cardable(legal)) { var lo = {}; lo[pbKey(legal)] = legal; lk.appendChild(cardButton(legal, cardKind(legal, lo))); }
            lp.appendChild(lk);
            lp.appendChild(document.createTextNode(' · ' + longDate(legal.date)));
          } else {
            lp.textContent = 'No wind-legal result yet';
          }
          li.appendChild(lp);
        }
        var sorted = marks.slice().sort(function (x, y) { return x.date < y.date ? -1 : 1; });
        if (sorted.length > 1) {
          li.appendChild(text('p', 'ath-pb__trend',
            sorted.length + ' results · first to latest ' +
            difference(sorted[0].value, sorted[sorted.length - 1].value, pb.field)));
        } else {
          li.appendChild(text('p', 'ath-pb__trend', 'One result so far'));
        }
        li.appendChild(chartLink(pb));
      }
      list.appendChild(li);
    });
    out.appendChild(list);
  }

  /* Charts --------------------------------------------------------------
     Small multiples, one per event, all sharing the time axis of the
     results shown so they line up by date. Times start with faster down,
     distances with further up; clicking a chart's "faster" or "further" flips
     that kind of chart (FLIP). */

  function niceStep(span, target) {
    var raw = span / target, pow = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / pow;
    return pow * (n < 1.5 ? 1 : n < 3 ? 2 : n < 3.5 ? 2.5 : n < 7.5 ? 5 : 10);
  }

  /* opts (all optional): W and H, the size; yTicks, about how many value labels;
     dateTicks, the span in days under which every result date is a tick; sbOf,
     each season's best (key|season -> result); zoom, drawn in the enlarged view
     (no maximise button, points select rather than open); select(i), called
     with the point picked; hide, the calendar months (1-12) to take out of the date
     axis (Hide empty months), each run of them drawn as a narrow // break.
     The By season view (BY_SEASON, for an event with results in more than one
     season) draws every season on one April-to-March axis instead, one line per
     season in its own colour, with the season names as the key. */
  function chart(group, t0, t1, pbOf, opts) {
    opts = opts || {};
    var W = opts.W || 600, H = opts.H || 250, L = 62, R = 18, T = 18, B = 40;
    var sbOf = opts.sbOf || {};
    var span = (t1 - t0) / 864e5;
    var field = group.results[0].field;
    // Same-day results (heats, semi, final) are spread a little sideways so each
    // can be seen and hovered: qualifying rounds first, then the rest in order.
    var pts = countable(group.results).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (qualified(b) ? 1 : 0) - (qualified(a) ? 1 : 0);
    });
    var SPREAD = $('ath-spread').checked ? 9 : 0;
    var sameDay = {};
    pts.forEach(function (p) { (sameDay[p.date] = sameDay[p.date] || []).push(p); });
    Object.keys(sameDay).forEach(function (d) {
      var day = sameDay[d];
      day.forEach(function (p, i) { p.dx = (i - (day.length - 1) / 2) * SPREAD; });
    });
    var px = function (p) { return x(p.date) + (p.dx || 0); };
    // the seasons charted, oldest first; By season needs at least two to compare
    var seasonOf = function (p) { return p.season || (SEASONS ? SEASONS.seasonOf(p.date) : ''); };
    var seasonsIn = [];
    pts.forEach(function (p) { var se = seasonOf(p); if (se && seasonsIn.indexOf(se) === -1) { seasonsIn.push(se); } });
    seasonsIn.sort();
    var canSwitch = !!SEASONS && seasonsIn.length > 1;
    var bySeason = canSwitch && BY_SEASON;
    // Wind adjusted: the line and points stay on the marks as run; each estimate
    // sits at the end of a stalk from its point, and a result beyond the wind
    // limit is greyed out, as it has none
    var canAdjust = pts.some(function (p) { return !!windEst(p); });
    var adjusted = canAdjust && WIND_ADJ;
    var shown = function (p) { var e = adjusted && windEst(p); return e ? e.value : p.value; };
    // season bands and names: over 60 days only, as one season adds nothing
    var bands = !!SEASONS && SEASONS_ON && span > 60 && !bySeason;
    if (bands) { T = 34; }   // season names sit just above the chart area
    var card = text('figure', 'ath-chart' + (bySeason ? ' ath-chart--seasons' : ''));
    var cap = text('figcaption', 'ath-chart__title');
    cap.appendChild(text('span', 'ath-chart__name', group.name + (adjusted ? ', wind-adjusted estimate' : '')));
    var end = text('span', 'ath-chart__end');
    // the switches sit on the enlarged chart; the page's are above its charts, one set for them all
    if (canSwitch && opts.zoom) { end.appendChild(viewToggle(group, bySeason, true)); }
    if (canAdjust && opts.zoom) { end.appendChild(windToggle(group, adjusted, true)); }
    card.ncanCan = { season: canSwitch, wind: canAdjust };
    end.appendChild(dirButton(group, field, opts.zoom));
    if (!opts.zoom && SEASONS) { end.appendChild(zoomButton(group)); }
    cap.appendChild(end);
    card.appendChild(cap);
    if (bySeason) {
      // the key: each season's name in its line's colour
      var key = text('ul', 'ath-chart__key');
      key.setAttribute('aria-label', 'Seasons');
      seasonsIn.forEach(function (se) {
        var li = text('li', SEASONS.seasonOf(TODAY) === se ? 'is-current' : null);
        li.setAttribute('style', '--season: ' + SEASONS.seasonColour(se));
        var sw = text('span', 'ath-key__swatch');
        sw.setAttribute('aria-hidden', 'true');
        li.appendChild(sw);
        li.appendChild(document.createTextNode(SEASONS.label(se, TODAY, false)));
        key.appendChild(li);
      });
      card.appendChild(key);
    }
    if (!pts.length) {
      card.appendChild(text('p', 'ath-chart__empty', 'No measured results to chart.'));
      return card;
    }

    // the scale holds the marks as run and, when shown, the estimates
    var vals = pts.map(function (p) { return p.value; });
    if (adjusted) { vals = vals.concat(pts.map(shown)); }
    var lo = Math.min.apply(null, vals);
    var hi = Math.max.apply(null, vals);
    // at least 3% of the mark either side, so marks a hundredth apart still get a readable scale
    var pad = Math.max((hi - lo) * 0.15, hi * 0.03);
    lo = Math.max(0, lo - pad); hi += pad;
    var step = niceStep(hi - lo, opts.yTicks || 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;

    // one date only: put it in the middle (dates compare by value, not as objects)
    var oneDay = +t1 === +t0;
    var x = bySeason
      ? function (d) { return L + SEASONS.dayOfSeason(d) / (SEASONS.SEASON_DAYS - 1) * (W - L - R); }
      : function (d) { return L + (oneDay ? (W - L - R) / 2 : (parseDate(d) - t0) / (t1 - t0) * (W - L - R)); };
    // Hide empty months: the axis without them, each run of them a break GAP wide
    var GAP = 14, EDGE = 8, sq = null;
    if (SEASONS && opts.hide && opts.hide.length && (bySeason || !oneDay)) {
      sq = bySeason ? SEASONS.squash(SEASONS.REF_SEASON, SEASONS.REF_SEASON + SEASONS.SEASON_DAYS, opts.hide)
                    : SEASONS.squash(dayNumOf(t0), dayNumOf(t1), opts.hide);
    }
    var sqX = function (n) { return L + EDGE + SEASONS.place(sq, n, W - L - R - 2 * EDGE, GAP); };
    var dayN = function (d) { return bySeason ? SEASONS.REF_SEASON + SEASONS.dayOfSeason(d) : SEASONS.dayNum(d); };
    if (sq) { x = function (d) { return sqX(dayN(d)); }; }
    // flipped, better goes lower: for times (smaller is better) the smaller goes lower
    var up = field ? !FLIP.further : FLIP.faster;   // bigger values higher
    var y = function (v) { var f = (v - lo) / (hi - lo); return up ? T + (1 - f) * (H - T - B) : T + f * (H - T - B); };

    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img',
                         'aria-label': group.name + ' progression, ' + pts.length + ' results' +
                                       (bySeason ? '; by season, one line per season on an April to March axis' +
                                                   (SEASONS_ON ? ', winter months shaded grey' : '')
                                                 : bands ? '; grey bands mark winter months' : '') +
                                       (sq ? '; months with no results in any season left out' : '') });
    s.classList.add('ath-chart__svg');

    // seasons, behind everything: winter (April to September) shaded, a dashed line
    // at each 1 April, the season's name above, a faint "Winter" or "Summer" in each band
    if (bands) {
      var from = isoOf(t0), to = isoOf(t1), sp = SEASONS.spans(from, to);
      var xd = function (day) {
        return Math.max(L, Math.min(W - R, sq ? sqX(SEASONS.dayNum(day)) : L + (parseDate(day) - t0) / (t1 - t0) * (W - L - R)));
      };
      var short = !opts.zoom && window.matchMedia && window.matchMedia('(max-width: 480px)').matches;
      sp.halves.forEach(function (h) {
        var a = xd(h.from), b = xd(SEASONS.nextDay(h.to));
        if (h.kind === 'winter') {
          s.appendChild(svg('rect', { x: a, y: T, width: Math.max(0, b - a), height: H - T - B, class: 'ath-winter' }));
        }
        if (b - a > 60) {
          var w = svg('text', { x: (a + b) / 2, y: H - B - 7, class: 'ath-band-word', 'aria-hidden': 'true' });
          w.textContent = h.kind === 'winter' ? 'Winter' : 'Summer';
          s.appendChild(w);
        }
      });
      SEASONS.boundaries(from, to).forEach(function (day) {
        if (sq && SEASONS.isHidden(sq, SEASONS.dayNum(day))) { return; }   // in a break
        var bx = xd(day);
        s.appendChild(svg('line', { x1: bx, x2: bx, y1: T - 4, y2: H - B, class: 'ath-season-line' }));
      });
      sp.seasons.forEach(function (se) {
        var a = xd(se.from), b = xd(SEASONS.nextDay(se.to));
        var words = SEASONS.label(se.season, TODAY, short);
        if (b - a < words.length * 6.6 + 8) { return; }   // too narrow: its name is in each point's label
        var sl = svg('text', { x: (a + b) / 2, y: T - 10, class: 'ath-season-label', 'aria-hidden': 'true' });
        sl.textContent = words;
        s.appendChild(sl);
      });
    }

    // By season: winter (April to September) shaded across the one season's axis
    if (bySeason && SEASONS_ON) {
      var oct = x('2000-10-01');
      s.appendChild(svg('rect', { x: L, y: T, width: oct - L, height: H - T - B, class: 'ath-winter' }));
      [['Winter', L, oct], ['Summer', oct, W - R]].forEach(function (h) {
        if (h[2] - h[1] < 60) { return; }   // too narrow, e.g. winter's months hidden
        var bw = svg('text', { x: (h[1] + h[2]) / 2, y: H - B - 7, class: 'ath-band-word', 'aria-hidden': 'true' });
        bw.textContent = h[0];
        s.appendChild(bw);
      });
    }

    // value grid
    for (var v = lo; v <= hi + step / 2; v += step) {
      var gy = y(v);
      s.appendChild(svg('line', { x1: L, x2: W - R, y1: gy, y2: gy, class: 'ath-grid' }));
      var lab = svg('text', { x: L - 8, y: gy + 4, class: 'ath-axis ath-axis--y' });
      lab.textContent = formatValue(v, field, true);
      s.appendChild(lab);
    }
    // date axis: each result date when close together, else month starts
    var ticks = [], dateTicks = opts.dateTicks || 60;
    if (bySeason) {
      // month starts, April to March
      var lastM = -Infinity;
      SEASONS.seasonMonths().forEach(function (m) {
        if (sq && SEASONS.isHidden(sq, SEASONS.REF_SEASON + m.day)) { return; }
        var mx = sq ? sqX(SEASONS.REF_SEASON + m.day) : L + m.day / (SEASONS.SEASON_DAYS - 1) * (W - L - R);
        s.appendChild(svg('line', { x1: mx, x2: mx, y1: H - B, y2: H - B + 5, class: 'ath-tick' }));
        if (mx - lastM < 34) { return; }
        lastM = mx;
        var ml = svg('text', { x: mx, y: H - B + 20, class: 'ath-axis ath-axis--x' });
        ml.textContent = m.month;
        s.appendChild(ml);
      });
    } else if (span <= dateTicks) {
      pts.forEach(function (p) { if (ticks.indexOf(p.date) === -1) { ticks.push(p.date); } });
      ticks = ticks.map(parseDate);
    } else {
      var d = new Date(t0.getFullYear(), t0.getMonth() + 1, 1);
      var wide = W > 700;   // the enlarged chart has room for more month starts
      var shownDays = sq ? sq.shown : span;   // with months hidden, fewer to fit
      var every = shownDays > (wide ? 1460 : 730) ? 6 : shownDays > (wide ? 730 : 365) ? 3 : 1;
      for (; d <= t1; d = new Date(d.getFullYear(), d.getMonth() + every, 1)) {
        if (!sq || !SEASONS.isHidden(sq, dayNumOf(d))) { ticks.push(d); }
      }
    }
    var lastTick = -Infinity;
    ticks.forEach(function (d) {
      var tx = sq ? sqX(dayNumOf(d)) : oneDay ? (W - L - R) / 2 + L : L + (d - t0) / (t1 - t0) * (W - L - R);
      s.appendChild(svg('line', { x1: tx, x2: tx, y1: H - B, y2: H - B + 5, class: 'ath-tick' }));
      if (tx - lastTick < 44) { return; }   // a tick, but no label on top of the last one
      lastTick = tx;
      var lab = svg('text', { x: tx, y: H - B + 20, class: 'ath-axis ath-axis--x' });
      lab.textContent = span <= dateTicks ? shortDate(d) : MONTHS[d.getMonth()].slice(0, 3) + ' ' + String(d.getFullYear()).slice(2);
      s.appendChild(lab);
    });
    s.appendChild(svg('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'ath-baseline' }));
    // a // on the date axis where each run of hidden months was
    if (sq) {
      SEASONS.breaks(sq, W - L - R - 2 * EDGE, GAP).forEach(function (b) {
        var bx = L + EDGE + b, by = H - B;
        s.appendChild(svg('rect', { x: bx - 6, y: by - 4, width: 12, height: 8, class: 'ath-break-mask' }));
        [-3, 3].forEach(function (o) {
          s.appendChild(svg('line', { x1: bx + o - 2.5, y1: by + 6, x2: bx + o + 2.5, y2: by - 6, class: 'ath-break' }));
        });
      });
    }

    // The line breaks where the implement changes: for a throw where its weight
    // changes (labelled with the weight), for hurdles where the grade changes. A
    // chart for one weight has nothing to break.
    var throwChart = isThrow(group.results[0]);
    var breaks = throwChart ? !PER_WEIGHT : SPEC_CHANGES.test(group.name);
    var stage = throwChart ? weightOf : groupOf;
    // A result with no weight or grade recorded (school meetings give neither)
    // carries on from the one before, joining that line rather than starting one.
    var runs = [], run = [], known = null;
    pts.forEach(function (p) {
      var g = stage(p) || known;
      // By season: each season is its own line (results are in date order, so each season's are together)
      if (run.length && bySeason && seasonOf(p) !== seasonOf(run[0])) { runs.push(run); run = []; known = null; g = stage(p); }
      if (run.length && breaks && g && known && g !== known) { runs.push(run); run = []; }
      if (g) { known = g; }
      p.lineGrade = g;
      run.push(p);
    });
    runs.push(run);
    var lastLabel = -Infinity;
    runs.forEach(function (r) {
      if (r.length > 1) {
        var line = { 'class': 'ath-line',
          points: r.map(function (p) { return px(p) + ',' + y(p.value); }).join(' ') };
        if (bySeason) {
          var rse = seasonOf(r[0]);
          line['class'] += ' ath-line--season' + (rse === SEASONS.seasonOf(TODAY) ? ' ath-line--current' : '');
          line.style = '--season: ' + SEASONS.seasonColour(rse);
        }
        s.appendChild(svg('polyline', line));
      }
      // Wind adjusted: the same progression through the estimates, hidden until the
      // enlarged chart's "Wind-adjusted estimate" key entry is picked (then the as-run line fades)
      var ests = adjusted ? r.filter(function (p) { return !!windEst(p); }) : [];
      if (ests.length > 1) {
        var eline = { 'class': 'ath-line ath-line--est',
          points: ests.map(function (p) { return px(p) + ',' + y(windEst(p).value); }).join(' ') };
        if (bySeason) {
          eline['class'] += ' ath-line--season';
          eline.style = '--season: ' + SEASONS.seasonColour(seasonOf(ests[0]));
        }
        s.appendChild(svg('polyline', eline));
      }
      // a label where each grade's (or weight's) line starts, unless it would overlap
      // the last one; a line starting with unrecorded results takes the first it has
      var named = null;
      for (var i = 0; i < r.length && !named; i++) { named = r[i].lineGrade; }
      if (!bySeason && breaks && runs.length > 1 && named && x(r[0].date) - lastLabel > 40) {
        var gl = svg('text', { x: x(r[0].date), y: T + 2, class: 'ath-axis ath-axis--grade' });
        gl.textContent = named;
        s.appendChild(gl);
        lastLabel = x(r[0].date);
      }
    });

    // points, each focusable with its details
    var links = [];
    pts.forEach(function (p, i) {
      var isPb = p === pbOf[pbKey(p)];
      var isSb = sbOf[pbKey(p) + '|' + p.season] === p;
      // Wind adjusted: the estimate on a stalk from the point (none when it equals
      // the mark); a result with no estimate, as the wind was beyond the limit, greyed out
      var est = adjusted ? windEst(p) : null, none = adjusted && noEstimate(p);
      if (est && est.value === p.value) { est = null; }
      var cls = 'ath-point' + (isPb ? ' ath-point--pb' : isNewPb(p) ? ' ath-point--newpb' : '') +
                (p.club ? '' : ' ath-point--rep') +
                (windy(p) ? (isPb ? ' ath-point--pb-wind' : ' ath-point--wind') : '') +
                (none ? ' ath-point--noest' : '');
      var g = svg('a', { href: p.source, target: '_blank', rel: 'noopener', class: 'ath-point-link' });
      // which chart key entries this point belongs to, so the enlarged chart's key can light them up
      g.setAttribute('data-key', [isPb ? 'pb' : isNewPb(p) ? 'newpb' : '', isSb ? 'sb' : '', p.club ? '' : 'rep',
        windy(p) ? (isPb ? 'pbwind' : 'wind') : '', !isPb && !isNewPb(p) && p.club && !windy(p) ? 'result' : '',
        est ? 'est' : '', none ? 'noest' : '']
        .filter(Boolean).join(' '));
      if (bySeason) { g.setAttribute('style', '--season: ' + SEASONS.seasonColour(seasonOf(p))); }
      var label = markSpoken(p) + (windy(p) ? ' (wind-assisted)' : '') + ', ' + longDate(p.date) + ', ' + p.meeting +
                  (p.combined ? ', part of a ' + p.combined.toLowerCase() : '') +
                  (isThrow(p) ? ', ' + weightWords(p) : '') +
                  (groupOf(p) ? ', ' + groupOf(p) : '') +
                  (typeof p.wind === 'number' ? ', wind ' + (p.wind > 0 ? '+' : '') + p.wind.toFixed(1) : '') +
                  (p.unattached ? ', entered Unattached' : p.club ? '' : ', representing ' + p.team) + (isPb ? ', personal best' : isNewPb(p) ? ', a new personal best at the time' : '') +
                  (p.season ? ', ' + p.season + ' season' : '') + (isSb ? ', season best' : '') +
                  (est ? '. ' + estWords(p, est) + ', a guide, not an official result' : '') +
                  (none ? '. No wind-adjusted estimate: the wind is beyond the ±' + WIND.limits(p.event).limit +
                          ' m/s limit for estimates' : '');
      g.setAttribute('aria-label', label);
      var cx = px(p), cy = y(p.value);
      if (est) {
        // the estimate: a faint dotted stalk from the point, ending in a faint dotted circle
        var ey = y(est.value);
        g.appendChild(svg('line', { x1: cx, x2: cx, y1: cy, y2: ey, class: 'ath-shift' }));
        g.appendChild(svg('circle', { cx: cx, cy: ey, r: 4.5, class: 'ath-est' }));
      }
      var shape = p.club
        ? svg('circle', { cx: cx, cy: cy, r: isPb ? 8 : 5.5, class: cls })
        : svg('rect', { x: cx - 6, y: cy - 6, width: 12, height: 12, transform: 'rotate(45 ' + cx + ' ' + cy + ')', class: cls });
      var title = svg('title'); title.textContent = label;
      shape.appendChild(title);
      // a season's best gets a light green surround behind the point, like the new PB's yellow one; it shows round PB and new PB markers too
      if (isSb) { g.appendChild(svg('circle', { cx: cx, cy: cy, r: (isPb ? 8 : 5.5) + 4.5, class: 'ath-sb' + (none ? ' ath-sb--noest' : '') })); }
      g.appendChild(shape);
      links.push(g);
      if (opts.select) {
        // in the enlarged chart a point selects its result; the details panel links to it
        g.addEventListener('click', function (e) {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) { return; }
          e.preventDefault();
          opts.select(i);
        });
        g.addEventListener('focus', function () { opts.select(i); });
      }
      g.addEventListener('mouseenter', function () { tip(card, label, cx / W, cy / H); });
      g.addEventListener('focus', function () { tip(card, label, cx / W, cy / H); });
      g.addEventListener('mouseleave', function () { tip(card); });
      g.addEventListener('blur', function () { tip(card); });
      s.appendChild(g);
    });

    card.appendChild(s);
    card.ncanPoints = pts;
    card.ncanLinks = links;
    var notes = [];
    if (breaks && !bySeason && runs.length > 1) {
      notes.push(throwChart ? 'The line breaks where the implement weight changes; the personal best is marked at each weight.'
                            : 'The line breaks where the grade changes, as the hurdles get higher.');
    }
    if (throwChart && pts.some(function (p) { return !weightOf(p); })) {
      notes.push('Results without a recorded weight join the line before them.');
    }
    var unmeasured = group.results.length - pts.length;
    if (unmeasured > 0) { notes.push(unmeasured + ' result' + (unmeasured === 1 ? '' : 's') + ' without a time or distance that counts, not charted.'); }
    if (notes.length) { card.appendChild(text('p', 'ath-chart__note', notes.join(' '))); }
    if (adjusted) {
      // the event's limits, e.g. "Greyed out: no estimate (wind beyond ±4 m/s)"
      var lim = WIND.limits(pts[0].event);
      var wn = text('p', 'ath-chart__note ath-chart__note--wind',
        'Wind-adjusted estimates are a guide, not official results. The line joins the results as run; dotted circles on dotted stalks: estimates. ' +
        'Greyed out: no estimate (wind beyond ±' + lim.limit + ' m/s).' +
        (lim.rough < lim.limit ? ' Rough over ±' + lim.rough + ' m/s.' : '') +
        (opts.zoom ? ' Pick Wind-adjusted estimate in the key for a dashed line through the estimates.' : '') + ' ');
      if (!opts.zoom) {
        var hb = text('button', 'ath-chart__help', 'How they are worked out');
        hb.type = 'button';
        hb.addEventListener('click', function () {
          var help = $('ath-wind-help');
          if (!help) { return; }
          help.hidden = false;
          help.open = true;
          help.scrollIntoView({ behavior: 'smooth', block: 'start' });
          var sum = help.querySelector('summary');
          if (sum) { sum.focus({ preventScroll: true }); }
        });
        wn.appendChild(hb);
      }
      card.appendChild(wn);
    }
    return card;
  }

  // a floating label over the chart for the point under the pointer
  function tip(card, label, fx, fy) {
    var t = card.querySelector('.ath-tip');
    if (!label) { if (t) { t.hidden = true; } return; }
    if (!t) { t = text('div', 'ath-tip'); t.setAttribute('aria-hidden', 'true'); card.appendChild(t); }
    t.textContent = label;
    t.hidden = false;
    t.style.left = Math.min(Math.max(fx * 100, 18), 82) + '%';
    t.style.top = (fy * 100) + '%';
  }

  function renderCharts(groups) {
    var out = $('ath-charts');
    out.textContent = '';
    if ($('ath-wind-help')) { $('ath-wind-help').hidden = true; }
    var all = [];
    groups.forEach(function (g) { all = all.concat(countable(g.results)); });
    if (!all.length) {
      out.appendChild(text('p', 'records-status', 'No measured results to chart for these filters.'));
      pageSwitches(false, false);
      windKey(document.querySelector('main .ath-key'), false);
      return;
    }
    var dates = all.map(function (r) { return parseDate(r.date); });
    var t0 = new Date(Math.min.apply(null, dates)), t1 = new Date(Math.max.apply(null, dates));
    if (t1 - t0 > 0) {   // a little room either side
      var padMs = (t1 - t0) * 0.06;
      t0 = new Date(t0 - padMs); t1 = new Date(+t1 + padMs);
    }
    // the personal best for each event, and for a throw each weight
    var pbOf = {}, rs = [];
    groups.forEach(function (g) { rs = rs.concat(g.results); });
    byWeight(rs).forEach(function (g) { pbOf[g.name] = best(countable(g.results)); });
    // and each season's best, the same as the table's "Season best" badge
    var sbOf = SEASONS ? SEASONS.bests(countable(rs), pbKey, isBetter) : {};
    CHART = { groups: groups, pbOf: pbOf, sbOf: sbOf };
    // Hide empty months: only months with no result for any event shown, so the charts still line up
    var hide = HIDE_EMPTY && SEASONS ? SEASONS.emptyMonths(all.map(function (r) { return r.date; })) : null;
    var canSeason = false, canAdj = false;
    // the four events with the most starts, then Show all charts; events picked with
    // the chips show exactly those
    var picked = Object.keys(eventsOff).some(function (k) { return eventsOff[k]; });
    var top = groups.slice().sort(function (a, b) { return b.results.length - a.results.length; }).slice(0, CHARTS_FIRST);
    var limit = !chartsAll && !picked && groups.length > CHARTS_FIRST;
    groups.forEach(function (g) {
      var card = chart(g, t0, t1, pbOf, { sbOf: sbOf, hide: hide });
      canSeason = canSeason || card.ncanCan.season;
      canAdj = canAdj || card.ncanCan.wind;
      if (limit && top.indexOf(g) === -1) { card.classList.add('is-more'); }
      out.appendChild(card);
    });
    if (groups.length > CHARTS_FIRST && !picked) {
      var more = text('button', 'btn btn--ghost ath-charts__more', chartsAll
        ? 'Show the ' + CHARTS_FIRST + ' events with the most starts'
        : 'Show all ' + groups.length + ' charts');
      more.type = 'button';
      more.setAttribute('aria-expanded', chartsAll ? 'true' : 'false');
      more.addEventListener('click', function () {
        chartsAll = !chartsAll;
        renderCharts(PER_WEIGHT ? byWeight(shown()) : byEvent(shown()));
        if (!chartsAll) { $('progress').scrollIntoView(); }
      });
      out.appendChild(more);
    }
    // one set of switches for every chart, above them: each only when some chart can use it
    pageSwitches(canSeason, canAdj);
    // how wind-adjusted estimates are worked out: only when a chart has them
    var help = $('ath-wind-help');
    if (help) { help.hidden = !canAdj; }
    windKey(document.querySelector('main .ath-key'), canAdj && WIND_ADJ);
    keyInUse(out);
  }
  // the page's chart key lists only the kinds of mark these charts have (the enlarged
  // chart's copy keeps them all, and greys out those its chart hasn't)
  function keyInUse(out) {
    var used = {};
    Array.prototype.forEach.call(out.querySelectorAll('[data-key]'), function (g) {
      (g.getAttribute('data-key') || '').split(' ').forEach(function (k) { if (k) { used[k] = 1; } });
    });
    Array.prototype.forEach.call(document.querySelectorAll('main .ath-key:not(.ath-zoom__key) li[data-key]'), function (li) {
      li.classList.toggle('is-unused', !used[li.dataset.key]);
    });
  }
  // Timeline / By season and As run / Wind adjusted above the page's charts
  function pageSwitches(canSeason, canAdj) {
    var box = $('ath-chart-switches');
    if (!box) { return; }
    box.textContent = '';
    var all = { name: 'every chart' };
    if (canSeason) { box.appendChild(viewToggle(all, BY_SEASON, false)); }
    if (canAdj) { box.appendChild(windToggle(all, WIND_ADJ, false)); }
    box.hidden = !box.children.length;
  }
  // the key's Wind adjusted entries (estimate, no estimate): only while estimates are shown
  function windKey(key, on) {
    if (!key) { return; }
    Array.prototype.forEach.call(key.querySelectorAll('li[data-key="est"], li[data-key="noest"]'), function (li) {
      li.hidden = !on;
    });
  }

  /* The enlarged chart ---------------------------------------------------
     A maximise button on each chart opens it in a dialog, redrawn larger by
     chart() with more labels, its own date range (the chips) and a details
     panel for the result picked. The page's filters carry in; the range picked
     stays inside, so closing returns the page as it was. Opening adds
     #/<athlete>/chart/<event> to the address, so Back closes it and the link
     opens straight on that chart. */

  var zoom = { slug: '', group: null, kind: 'all', card: null, at: -1, pushed: false, key: '' };

  // the page's chart settings copied into the enlarged chart: [page box, enlarged box, enlarged row]
  var ZOOM_CHECKS = [['ath-wind', 'ath-zoom-wind', 'ath-zoom-wind-field'],
                     ['ath-spread', 'ath-zoom-spread', 'ath-zoom-spread-field'],
                     ['ath-seasons', 'ath-zoom-seasons', 'ath-zoom-seasons-field']];
  // each shown in the enlarged chart only when it's offered on the page, and ticked the same
  function zoomChecks() {
    ZOOM_CHECKS.forEach(function (c) {
      var page = $(c[0]), box = $(c[1]), row = $(c[2]);
      if (!page || !box || !row) { return; }
      var field = page.closest('.ath-check');
      row.hidden = !field || field.hidden;
      box.checked = page.checked;
    });
  }

  /* Timeline / By season, on each chart with more than one season. The choice
     applies to every chart on the page and the enlarged one, and is kept on the
     device. */
  function viewToggle(group, bySeason, inZoom) {
    return chartSwitch(group, inZoom, 'Chart view', [['timeline', 'Timeline'], ['season', 'By season']],
      bySeason ? 'season' : 'timeline', function (v) {
        BY_SEASON = v === 'season';
        try { localStorage.setItem('ncan-athlete-chart-view', v); } catch (e) { /* not kept */ }
      });
  }
  /* As run / Wind adjusted, on each chart with at least one wind-adjusted
     estimate: the same kind of switch, also for every chart and kept on the device. */
  function windToggle(group, adjusted, inZoom) {
    return chartSwitch(group, inZoom, 'Wind', [['asrun', 'As run'], ['adjusted', 'Wind adjusted']],
      adjusted ? 'adjusted' : 'asrun', function (v) {
        WIND_ADJ = v === 'adjusted';
        try { localStorage.setItem('ncan-athlete-wind-view', v); } catch (e) { /* not kept */ }
      });
  }
  /* "↑ faster" / "↑ further" on each chart: a button that flips the value axis, so
     better is down ("↓ faster"). "faster" flips every time chart (on the page and the
     enlarged one), "further" every distance chart; each is kept on the device. */
  function dirButton(group, field, inZoom) {
    var word = field ? 'further' : 'faster';
    var flipped = FLIP[word];
    var b = text('button', 'ath-chart__dir', (flipped ? '↓ ' : '↑ ') + word);
    b.type = 'button';
    b.dataset.chart = inZoom ? 'zoom' : (SEASONS ? SEASONS.slug(group.name) : group.name);
    b.setAttribute('aria-pressed', flipped ? 'true' : 'false');
    b.setAttribute('aria-label', 'Flip the value axis of every ' + (field ? 'distance' : 'time') + ' chart: ' +
      word + ' is ' + (flipped ? 'down' : 'up'));
    b.title = 'Flip the ' + (field ? 'distance' : 'time') + ' charts: ' + word + ' ' + (flipped ? 'up' : 'down');
    b.addEventListener('click', function () {
      FLIP[word] = !flipped;
      try { localStorage.setItem('ncan-athlete-chart-flip-' + word, FLIP[word] ? '1' : '0'); } catch (e) { /* not kept */ }
      render();
      var dlg = $('ath-zoom');
      if (dlg && dlg.open && zoom.group) { zoomDraw(); }
      // back to the same button, now redrawn
      var again = document.querySelector((inZoom ? '#ath-zoom-chart' : 'main') +
        ' .ath-chart__dir[data-chart="' + b.dataset.chart.replace(/"/g, '\\"') + '"]');
      if (again) { again.focus(); }
    });
    return b;
  }
  // a pair of pressed-or-not buttons on a chart; pick(value) sets the choice, then every chart is redrawn
  function chartSwitch(group, inZoom, name, options, on, pick) {
    var w = text('span', 'ath-view');
    w.setAttribute('role', 'group');
    w.setAttribute('aria-label', name + ' for ' + group.name);
    options.forEach(function (o) {
      var b = text('button', 'ath-view__btn', o[1]);
      b.type = 'button';
      b.dataset.view = o[0];
      b.dataset.chart = inZoom ? (SEASONS ? SEASONS.slug(group.name) : group.name) : 'all';
      b.setAttribute('aria-pressed', o[0] === on ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (o[0] === on) { return; }
        pick(o[0]);
        render();
        var dlg = $('ath-zoom');
        if (dlg && dlg.open && zoom.group) { zoomDraw(); }
        // back to the same switch, now redrawn
        var again = document.querySelector((inZoom ? '#ath-zoom-chart' : '#ath-chart-switches') +
          ' .ath-view__btn[data-chart="' + b.dataset.chart + '"][data-view="' + o[0] + '"]');
        if (again) { again.focus(); }
      });
      w.appendChild(b);
    });
    return w;
  }

  // a personal best card's way to its event's chart, enlarged (with its own address)
  // An enlarged chart opens on the dates the page is filtered to: its season, or its one
  // meeting day; else all its results. Changing the dates in it leaves the page's filter
  // alone: the chart is a closer look, not a new filter.
  function pageRange() {
    if (dayOnly) { return { from: dayOnly, to: dayOnly }; }
    var season = $('ath-season') ? $('ath-season').value : '';
    return season ? { season: season } : null;
  }
  function chartAddress(slug, range) {
    var s = { id: current, chart: slug };
    if (range) { s.season = range.season || ''; s.from = range.from || ''; s.to = range.to || ''; }
    return ADDRESS.buildChart(s);
  }
  function chartLink(r) {
    var b = text('button', 'ath-pb__chart', 'See the chart');
    b.type = 'button';
    b.addEventListener('click', function () {
      var g = CHART.groups.filter(function (x) { return x.results.indexOf(r) !== -1; })[0];
      if (!g || !SEASONS) { return; }
      var slug = SEASONS.slug(g.name), range = pageRange();
      if (window.history && history.pushState) {
        history.pushState(null, '', chartAddress(slug, range));
        zoom.pushed = true;
      }
      zoomOpen(slug, range);
    });
    return b;
  }

  function zoomButton(group) {
    var b = text('button', 'ath-chart__zoom');
    b.type = 'button';
    b.dataset.chart = SEASONS.slug(group.name);
    b.setAttribute('aria-label', 'Enlarge the ' + group.name + ' chart');
    b.title = 'Enlarge';
    var icon = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
    icon.appendChild(svg('path', { d: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5' }));
    b.appendChild(icon);
    b.addEventListener('click', function () {
      var range = pageRange();
      if (window.history && history.pushState) {
        history.pushState(null, '', chartAddress(b.dataset.chart, range));
        zoom.pushed = true;
      }
      zoomOpen(b.dataset.chart, range);
    });
    return b;
  }

  // the seasons the range chips call This season and Last season, today
  function zoomSeasons() {
    var now = SEASONS.seasonOf(TODAY);
    return { now: now, last: SEASONS.seasonOf(SEASONS.bounds(+now.slice(0, 4) - 1).from) };
  }
  // the dates an address gives the enlarged chart (#/sam-brown/chart/long-jump/2025-26):
  // a season (This season or Last season when it is one of those, else its dates picked),
  // last-12-months, or picked dates; none: All results
  function zoomRangeOf(p) {
    if (!p) { return; }
    var ss = zoomSeasons();
    if (p.season === ss.now) { zoom.kind = 'this'; }
    else if (p.season === ss.last) { zoom.kind = 'last'; }
    else if (p.season) {
      var b = SEASONS.bounds(p.season);
      zoom.kind = 'pick'; $('ath-zoom-from').value = b.from; $('ath-zoom-to').value = b.to;
    } else if (p.range === 'year') { zoom.kind = 'year'; }
    else if (p.from || p.to) { zoom.kind = 'pick'; $('ath-zoom-from').value = p.from; $('ath-zoom-to').value = p.to; }
  }
  // the enlarged chart's own address, with its dates. This season and Last season are
  // written as the season they are today, so the link still shows the same dates next year.
  function zoomAddress() {
    var ss = zoomSeasons(), s = { id: current, chart: zoom.slug };
    if (zoom.kind === 'this') { s.season = ss.now; }
    else if (zoom.kind === 'last') { s.season = ss.last; }
    else if (zoom.kind === 'year') { s.range = 'year'; }
    else if (zoom.kind === 'pick') {
      s.from = $('ath-zoom-from').value; s.to = $('ath-zoom-to').value;
      // picked dates that are exactly one season: written as that season
      var whole = s.from && SEASONS.seasonOf(s.from), b = whole && SEASONS.bounds(whole);
      if (b && b.from === s.from && b.to === s.to) { s.season = whole; }
    }
    return ADDRESS.buildChart(s);
  }
  function zoomReaddress() {
    if ($('ath-zoom').open && location.hash !== zoomAddress() && window.history && history.replaceState) {
      history.replaceState(null, '', zoomAddress());
    }
  }
  // open the chart for this event (p: the address, for its dates); false if the page has none
  function zoomOpen(slug, p) {
    var dlg = $('ath-zoom');
    var g = CHART.groups.filter(function (x) { return SEASONS.slug(x.name) === slug; })[0];
    if (!g || !dlg || !dlg.showModal) { return false; }
    zoom.slug = slug; zoom.group = g; zoom.kind = 'all';
    $('ath-zoom-from').value = ''; $('ath-zoom-to').value = '';
    zoomRangeOf(p);
    $('ath-zoom-title').textContent = g.name;
    var sb = $('ath-zoom-share');
    if (sb) { sb.hidden = !shareCan(); }
    zoomChips();
    zoomChecks();
    if (!dlg.open) { dlg.showModal(); }
    zoomDraw();
    $('ath-zoom-title').focus();
    return true;
  }

  // closing: back to where the address was before, and to the button that opened it
  function zoomClose(byAddress) {
    var dlg = $('ath-zoom');
    if (dlg.open) { dlg.close(); }
    zoom.key = '';
    keyCounts();
    if (!byAddress) {
      if (zoom.pushed) { history.back(); }
      else if (window.history && history.replaceState) { history.replaceState(null, '', tabAddress()); }
    }
    zoom.pushed = false;
    var b = document.querySelector('.ath-chart__zoom[data-chart="' + zoom.slug + '"]');
    if (b) { b.focus(); }
  }

  function zoomChips() {
    Array.prototype.forEach.call(document.querySelectorAll('#ath-zoom-ranges [data-range]'), function (b) {
      b.setAttribute('aria-pressed', b.dataset.range === zoom.kind ? 'true' : 'false');
    });
    $('ath-zoom-pick').hidden = zoom.kind !== 'pick';
  }

  function zoomDraw() {
    var r = SEASONS.range(zoom.kind, TODAY, { from: $('ath-zoom-from').value, to: $('ath-zoom-to').value });
    var rs = zoom.group.results.filter(function (x) { return SEASONS.inRange(x.date, r); });
    var pts = countable(rs);
    var out = $('ath-zoom-chart');
    out.textContent = '';
    zoom.card = null; zoom.at = -1;
    zoomDetails(null);
    if (!pts.length) {
      out.appendChild(text('p', 'records-status', 'No measured results in these dates.'));
      keyCounts();
      return;
    }
    var dates = pts.map(function (x) { return parseDate(x.date); });
    var t0 = new Date(Math.min.apply(null, dates)), t1 = new Date(Math.max.apply(null, dates));
    if (t1 - t0 > 0) { var padMs = (t1 - t0) * 0.04; t0 = new Date(t0 - padMs); t1 = new Date(+t1 + padMs); }
    // the key's wind entries first: they can add a row to the key, which takes room from the chart
    windKey(document.querySelector('#ath-zoom .ath-key'), WIND_ADJ && pts.some(function (p) { return !!windEst(p); }));
    // drawn at the size it shows, so its labels stay the page's size: not a scaled-up copy
    var W = Math.max(320, Math.round(out.clientWidth || 1100));
    // wide screens: the chart fills the height left in the dialog, so there's no gap above the key.
    // Phones stack the details under the chart, so they keep a shape set by the width.
    var room = window.matchMedia('(max-width: 760px)').matches ? 0 : Math.round(out.clientHeight);
    var H = room > 320 ? room - 52 : Math.max(260, Math.min(560, Math.round(W * 0.5), window.innerHeight - 240));
    // Hide empty months here goes by this event's results in every season, whatever the dates picked
    var hide = HIDE_EMPTY ? SEASONS.emptyMonths(countable(zoom.group.results).map(function (x) { return x.date; })) : null;
    zoom.drawn = { rs: rs, t0: t0, t1: t1, hide: hide };
    zoom.card = chart({ name: zoom.group.name, results: rs }, t0, t1, CHART.pbOf,
      { W: W, H: H, yTicks: H > 380 ? 8 : 6, dateTicks: 90, zoom: true, sbOf: CHART.sbOf, select: zoomSelect, hide: hide });
    out.appendChild(zoom.card);
    // the key's Wind adjusted entries come and go with this chart and can add a line to the key,
    // taking height from the chart: set them now, then measure the room again
    keyCounts();
    if (room > 320) {
      out.textContent = '';
      room = Math.round(out.clientHeight);
      out.appendChild(zoom.card);
    }
    // the row above the chart (switch, "↑ faster", the wind note) may be taller or shorter than
    // allowed for: drawn once more at the height that fits exactly
    var over = room > 320 ? zoom.card.offsetHeight - room : 0;
    if (over > 2 || over < -2) {
      out.textContent = '';
      zoom.card = chart({ name: zoom.group.name, results: rs }, t0, t1, CHART.pbOf,
        { W: W, H: Math.max(260, H - over), yTicks: H - over > 380 ? 8 : 6, dateTicks: 90, zoom: true, sbOf: CHART.sbOf, select: zoomSelect, hide: hide });
      out.appendChild(zoom.card);
    }
    keyCounts();
    keyShow(zoom.key);
  }

  // the enlarged chart's key: which entry is kept lit, and how many marks each has here
  function keyMatch(g, key) { return (' ' + (g.getAttribute('data-key') || '') + ' ').indexOf(' ' + key + ' ') !== -1; }
  function keyShow(key) {
    var links = zoom.card ? zoom.card.ncanLinks : [];
    if (links.length && links[0].ownerSVGElement) {
      links[0].ownerSVGElement.classList.toggle('is-keying', !!key);
      links[0].ownerSVGElement.classList.toggle('is-keying--est', key === 'est');
    }
    links.forEach(function (g) { g.classList.toggle('is-lit', !!key && keyMatch(g, key)); });
  }
  function keyPin(key) {
    zoom.key = zoom.key === key ? '' : key;
    keyCounts();
    keyShow(zoom.key);
  }
  function keyCounts() {
    var links = zoom.card ? zoom.card.ncanLinks : [];
    windKey(document.querySelector('#ath-zoom .ath-key'), !!(zoom.card && zoom.card.querySelector('.ath-chart__note--wind')));
    Array.prototype.forEach.call(document.querySelectorAll('#ath-zoom .ath-key li[data-key]'), function (li) {
      var n = links.filter(function (g) { return keyMatch(g, li.dataset.key); }).length;
      li.classList.toggle('is-none', n === 0);
      li.setAttribute('aria-pressed', zoom.key === li.dataset.key ? 'true' : 'false');
      li.setAttribute('aria-label', li.dataset.words + ': ' + (n === 1 ? '1 result' : n + ' results') + ' on this chart. Highlight them');
    });
  }

  function zoomSelect(i) {
    if (!zoom.card) { return; }
    zoom.at = i;
    zoom.card.ncanLinks.forEach(function (g, n) { g.classList.toggle('is-selected', n === i); });
    zoomDetails(zoom.card.ncanPoints[i]);
  }

  /* The enlarged chart saved as a PNG (assets/js/chart-image.js): exactly as shown, with
     the athlete, event and dates above it, the key for the marks it has, and ncan.nz.
     Made on the device; phones that can share files open the share sheet. */
  function zoomDownload() {
    var b = $('ath-zoom-download'), said = $('ath-zoom-said'), sel = $('ath-zoom-shape');
    var chartSvg = zoom.card && zoom.card.querySelector('svg.ath-chart__svg');
    if (!chartSvg || b.disabled) {
      said.textContent = 'There are no results in these dates to save.';
      return;
    }
    var who = (window.NCAN && NCAN.athlete && NCAN.athlete.name) || '';
    var name = window.NCANChartImage.fileName(who, zoom.group.name);
    b.disabled = true;
    b.classList.add('is-busy');
    if (sel) { sel.disabled = true; }
    said.textContent = 'Making the image…';
    zoomImage(who).then(function (canvas) { return window.NCANChartImage.save(canvas, name); }).then(function (how) {
      said.textContent = how === 'shared' ? 'Chart shared.' : how === 'cancelled' ? '' : 'Chart saved as ' + name + '.';
    }).catch(function () {
      said.textContent = 'Sorry, the chart could not be saved as an image.';
      var words = b.querySelector('.ath-zoom__download-words');
      if (words) { words.textContent = 'Couldn’t save'; setTimeout(function () { words.textContent = 'Download'; }, 3000); }
    }).then(function () {
      b.disabled = false;
      b.classList.remove('is-busy');
      if (sel) { sel.disabled = false; }
    });
  }

  // what the enlarged chart shows: its event, first and last dates, range and view
  function zoomFacts() {
    var dlg = $('ath-zoom');
    var pts = (zoom.card && zoom.card.ncanPoints) || [];
    var dates = pts.map(function (p) { return p.date; }).sort();
    var chip = dlg.querySelector('#ath-zoom-ranges [aria-pressed="true"]');
    return { event: zoom.group.name, from: dates[0] || '', to: dates[dates.length - 1] || '',
             range: chip ? chip.textContent.trim() : '',
             view: zoom.card && zoom.card.classList.contains('ath-chart--seasons') ? 'by-season' : 'timeline',
             wind: zoom.card && zoom.card.querySelector('.ath-chart__note--wind') ? 'adjusted' : '' };
  }

  // the enlarged chart as an image (a canvas), with this name above it
  function zoomImage(title, scale) {
    var IMG = window.NCANChartImage;
    var dlg = $('ath-zoom'), cs = window.getComputedStyle(dlg);
    var css = function (sel, prop, dflt) {
      var el = dlg.querySelector(sel);
      return el ? window.getComputedStyle(el)[prop] : dflt;
    };
    // the key: each season's line (By season), then the marks this chart has
    var key = [];
    Array.prototype.forEach.call(zoom.card.querySelectorAll('.ath-chart__key li'), function (li) {
      var sw = li.querySelector('.ath-key__swatch');
      if (sw) { key.push({ swatch: sw, words: li.textContent.trim() }); }
    });
    Array.prototype.forEach.call(dlg.querySelectorAll('.ath-zoom__key li[data-key]'), function (li) {
      var sw = li.querySelector('.ath-key__mark');
      if (sw && !li.hidden && !li.classList.contains('is-none')) { key.push({ swatch: sw, words: li.dataset.words || li.textContent.trim() }); }
    });
    var f = zoomFacts();
    // with Wind adjusted on, the image says so and carries the chart's caution
    var wn = zoom.card && zoom.card.querySelector('.ath-chart__note--wind');
    var windNote = wn ? wn.textContent.trim() : '';
    // the chart drawn again at the size the image's shape leaves for it, out of sight on the
    // page so the stylesheet reaches it, with the same result selected and key entry lit
    var holder = null;
    var draw = function (w, h) {
      var d = zoom.drawn;
      holder = document.createElement('div');
      holder.setAttribute('aria-hidden', 'true');
      // off screen, not hidden: its styles are copied into the image, visibility included
      holder.style.cssText = 'position:absolute;left:-10000px;top:0;width:' + w + 'px;pointer-events:none';
      var card = chart({ name: zoom.group.name, results: d.rs }, d.t0, d.t1, CHART.pbOf,
        { W: w, H: h, yTicks: h > 380 ? 8 : 6, dateTicks: 90, zoom: true, sbOf: CHART.sbOf, select: function () {}, hide: d.hide });
      holder.appendChild(card);
      $('ath-zoom-chart').appendChild(holder);
      var links = card.ncanLinks || [];
      if (zoom.at >= 0 && links[zoom.at]) { links[zoom.at].classList.add('is-selected'); }
      var s = card.querySelector('svg.ath-chart__svg');
      if (zoom.key && s) {
        s.classList.add('is-keying');
        s.classList.toggle('is-keying--est', zoom.key === 'est');
        links.forEach(function (g) { g.classList.toggle('is-lit', keyMatch(g, zoom.key)); });
      }
      return s;
    };
    var done = function () { if (holder) { holder.remove(); holder = null; } };
    var dark = (function () {
      var m = String(cs.backgroundColor).match(/\d+(\.\d+)?/g);
      return m ? (+m[0] * 299 + +m[1] * 587 + +m[2] * 114) / 1000 < 128 : false;
    }());
    return IMG.render({
      scale: scale,
      shape: IMG.pick(shapeChoice(), window.innerWidth, window.innerHeight),
      draw: draw,
      done: done,
      dark: dark,
      title: title,
      subtitle: IMG.subtitle(f.event + (windNote ? ', wind-adjusted estimate' : ''), f.range, f.from, f.to),
      key: key,
      note: windNote,
      colours: { bg: cs.backgroundColor, heading: css('.ath-zoom__title', 'color', cs.color),
                 text: cs.color, soft: css('.ath-zoom__prompt', 'color', cs.color) },
      fonts: { display: css('.ath-zoom__title', 'fontFamily', cs.fontFamily), sans: cs.fontFamily }
    });
  }

  /* Sharing the enlarged chart publicly (POST /v1/athletes/<address>/shares). The image is
     made here with the name as chosen and shown before anything leaves the device; then it's
     uploaded and the API gives back a public link. A share is never changed afterwards. */
  var share = { canvas: null, style: 'full', busy: false, seq: 0, url: '', source: null };
  // what's being shared: the enlarged chart, or another chart that brings its own facts and
  // image (the parkrun charts, parkrun.js, through NCANAthleteShare.open)
  function shareSrc() {
    return share.source || { facts: zoomFacts, image: zoomImage, back: $('ath-zoom-share'), shape: $('ath-zoom-shape') };
  }

  // only the athlete's GameDay contacts and admins, and not while the club has paused sharing
  /* The share usage badges ([data-share-usage]: in the Share dialog, the PB card's
     public link, and Shared charts): today's shares and live shares against the limits. */
  function usageNow() {
    var S = window.NCANSharedCharts;
    return S && S.usage && NCAN.athlete ? S.usage(NCAN.athlete.share_usage) : null;
  }
  function usageShow() {
    var u = usageNow();
    Array.prototype.forEach.call(document.querySelectorAll('[data-share-usage]'), function (p) {
      p.textContent = '';
      p.hidden = !u;
      if (!u) { return; }
      p.setAttribute('aria-label', u.said);
      p.title = u.said;
      u.badges.forEach(function (b) {
        var s = document.createElement('span');
        s.className = 'share-usage__badge' + (b.full ? ' is-full' : '');
        s.setAttribute('aria-hidden', 'true');
        s.appendChild(document.createTextNode(b.label + ' '));
        var n = document.createElement('b');
        n.textContent = b.used + ' / ' + b.max;
        s.appendChild(n);
        p.appendChild(s);
      });
    });
    if ($('ath-share-go')) { shareButtons(); }
    if ($('ath-card-go')) { cardButtons(); }
  }
  function usageFull() { var u = usageNow(); return !!(u && u.full); }
  document.addEventListener('ncan:athlete', usageShow);
  document.addEventListener('ncan:share-usage', usageShow);

  function shareCan() {
    return !!(window.NCANChartImage && window.NCAN && NCAN.sendFile && NCAN.athlete && NCAN.athlete.can_share);
  }

  function shareOpen() {
    if (!zoom.card || !zoom.card.querySelector('svg.ath-chart__svg')) {
      $('ath-zoom-said').textContent = 'There are no results in these dates to share.';
      return;
    }
    shareOpenWith(null);
  }
  // source: {facts() -> {event, from, to, range, view, wind}, image(name, scale) -> Promise<canvas>, back}
  function shareOpenWith(source) {
    var d = $('ath-share');
    if (!d || !d.showModal || !shareCan()) { return; }
    share.source = source;
    var IMG = window.NCANChartImage, who = NCAN.athlete.name || '';
    // the image's shape: as picked beside Download, and picked here too
    var from = shareSrc().shape, pick = $('ath-share-shape');
    if (pick) { pick.value = (from && from.value) || storedShape(); }
    share.style = 'full';
    share.url = '';
    $('ath-share-name-full').checked = true;
    $('ath-share-eg-full').textContent = IMG.shownName(who, 'full');
    $('ath-share-eg-first').textContent = IMG.shownName(who, 'first');
    $('ath-share-ok').checked = false;
    $('ath-share-form').hidden = false;
    $('ath-share-done').hidden = true;
    sayShare($('ath-share-said'), '');
    d.showModal();
    $('ath-share-title').focus();
    shareDraw();
  }

  // the preview, made again whenever the name changes
  function shareDraw() {
    var IMG = window.NCANChartImage, n = ++share.seq;
    var img = $('ath-share-preview'), box = $('ath-share-box'), said = $('ath-share-said');
    var who = IMG.shownName(NCAN.athlete.name, share.style);
    share.canvas = null;
    img.hidden = true;
    box.classList.add('is-busy');
    sayShare(said, 'Making the image…');
    shareButtons();
    var src = shareSrc();
    src.image(who).then(function (canvas) {
      if (n !== share.seq) { return; }
      share.canvas = canvas;
      img.src = canvas.toDataURL('image/png');
      var f = src.facts();
      img.alt = 'The image that will be shared: ' + who + ', ' + IMG.subtitle(f.event, f.range, f.from, f.to) + '.';
      img.hidden = false;
      sayShare(said, '');
    }).catch(function () {
      if (n === share.seq) { sayShare(said, 'Sorry, the image could not be made.'); }
    }).then(function () {
      if (n === share.seq) { box.classList.remove('is-busy'); shareButtons(); }
    });
  }

  function shareButtons() {
    var go = $('ath-share-go');
    go.disabled = share.busy || !share.canvas || !$('ath-share-ok').checked || !shareCan() || usageFull();
    Array.prototype.forEach.call(document.querySelectorAll('#ath-share-names input'), function (r) {
      r.disabled = share.busy;
    });
    $('ath-share-ok').disabled = share.busy;
  }

  // a PNG, or a JPEG (type 'image/jpeg') for a card with a photo behind it: far smaller
  function blobOf(canvas, type) {
    return new Promise(function (ok) {
      if (type === 'image/jpeg') { canvas.toBlob(ok, 'image/jpeg', 0.92); } else { canvas.toBlob(ok, 'image/png'); }
    });
  }

  // a share's message: a warning (in its warning box) or a plain note
  function sayShare(el, text, warn) {
    el.textContent = text;
    el.classList.toggle('is-warn', !!warn);
    el.setAttribute('role', warn ? 'alert' : 'status');
  }

  // an image over the API's limit: says how big it is, and the limit, in MB
  function tooBig(what, size, hint) {
    var IMG = window.NCANChartImage;
    var e = new Error('Too big to share: this ' + what + ' is ' + (size ? IMG.mb(size) : 'over the limit') +
                      ', and the most a shared image can be is ' + IMG.mb(IMG.SHARE_MAX) + '. ' + hint);
    e.warn = true;
    return e;
  }

  function shareCreate() {
    var go = $('ath-share-go'), said = $('ath-share-said');
    if (go.disabled) { return; }
    var IMG = window.NCANChartImage, src = shareSrc(), f = src.facts(), style = share.style;
    var hint = 'Try fewer dates.', size = 0;
    share.busy = true;
    go.classList.add('is-busy');
    shareButtons();
    sayShare(said, 'Making the public link…');
    blobOf(share.canvas).then(function (blob) {
      // a very busy chart: made again a little smaller, to fit the API's limit
      if (blob && blob.size > IMG.SHARE_MAX) {
        return src.image(IMG.shownName(NCAN.athlete.name, style), 1.25).then(blobOf);
      }
      return blob;
    }).then(function (blob) {
      if (!blob) { throw new Error('Sorry, the image could not be made.'); }
      size = blob.size;
      if (blob.size > IMG.SHARE_MAX) { throw tooBig('chart', blob.size, hint); }
      // no answer: the end of this chain says so
      return NCAN.sendFile('/athletes/' + encodeURIComponent(NCAN.athlete.slug) + '/shares?' +
        IMG.shareQuery({ event: f.event, from: f.from, to: f.to, view: f.view, name: style, wind: f.wind }), blob);
    }).then(function (r) {
      if (r.status === 201 && r.body && r.body.share && r.body.share.url) {
        if (r.body.usage) { NCAN.athlete.share_usage = r.body.usage; usageShow(); }
        shareDone(r.body.share); return;
      }
      if (r.status === 413) { throw tooBig('chart', size, hint); }
      sayShare(said, (r.body && r.body.error) || 'Sorry, the chart could not be shared (' + r.status + ').');
      // refused (sharing paused, or no longer theirs to share): no Share until the page reloads
      if (r.status === 403) {
        NCAN.athlete.can_share = false;
        $('ath-zoom-share').hidden = true;
      }
    }).catch(function (e) {
      sayShare(said, (e && e.message) || 'Sorry, the chart could not be shared.', e && e.warn);
    }).then(function () {
      share.busy = false;
      go.classList.remove('is-busy');
      shareButtons();
    });
  }

  function shareDone(s) {
    share.url = s.url;
    $('ath-share-form').hidden = true;
    $('ath-share-done').hidden = false;
    var link = $('ath-share-link');
    link.value = s.url;
    $('ath-share-open').href = s.url;
    $('ath-share-send').hidden = !navigator.share;
    sayShare($('ath-share-said'), 'Your public link is ready.');
    document.dispatchEvent(new CustomEvent('ncan:shared', { detail: s }));   // the Shared charts list (shared-charts.js)
    link.focus();
    link.select();
    if (link.scrollIntoView) { link.scrollIntoView({ block: 'nearest' }); }
    shareCopy();   // copied straight away, so it's ready to paste
  }

  // the share link copied (ui.js); quiet when it's copied as the box opens
  function shareCopy(e) { return NCANUI.copy(share.url, $('ath-share-copy'), !e); }


  function shareSetUp() {
    var d = $('ath-share'), b = $('ath-zoom-share');
    if (!d || !b || d.ncanReady) { return; }
    d.ncanReady = true;
    b.addEventListener('click', shareOpen);
    Array.prototype.forEach.call(d.querySelectorAll('[data-share-close]'), function (c) {
      c.addEventListener('click', function () { d.close(); });
    });
    // closing (a button or Esc): anything still being made is dropped, and back to Share
    d.addEventListener('close', function () {
      share.seq++;
      share.canvas = null;
      var back = shareSrc().back;
      if (!share.busy) { (share.source ? back : b.hidden ? $('ath-zoom-close') : b).focus(); }
    });
    Array.prototype.forEach.call(d.querySelectorAll('#ath-share-names input'), function (r) {
      r.addEventListener('change', function () { if (r.checked) { share.style = r.value; shareDraw(); } });
    });
    $('ath-share-ok').addEventListener('change', shareButtons);
    // a new shape: the chart's own picker follows (and is kept), and the preview is made again
    $('ath-share-shape').addEventListener('change', function () {
      var v = $('ath-share-shape').value, from = shareSrc().shape;
      if (from) { from.value = v; }
      try { localStorage.setItem('ncan-chart-shape', v); } catch (e) { /* not kept */ }
      shareDraw();
    });
    $('ath-share-go').addEventListener('click', shareCreate);
    $('ath-share-copy').addEventListener('click', shareCopy);
    $('ath-share-send').addEventListener('click', function () {
      navigator.share({ title: 'Chart from North Canterbury Athletic Club', url: share.url }).catch(function () { /* closed */ });
    });
  }

  // other charts on the page (parkrun.js) share through the same dialog and limits
  window.NCANAthleteShare = {
    can: function () { return shareCan() && !usageFull(); },
    open: function (source) { shareSetUp(); shareOpenWith(source); }
  };

  /* A PB card: drawn here from the result, shown, then saved (share sheet or download).
     The athlete's GameDay contacts and admins can also make a public link of it, through
     the same share API as charts (view=pb-card). */
  var card = { r: null, kind: 'pb', style: 'podium', pbTitle: true, thens: [], then: 0, spans: [], span: 0, surface: 'blue', oos: null, photo: null, picked: null, pos: { x: 50, y: 50, zoom: 1 },
               drawing: false, again: false, shape: 'square', surname: false, where: false, canvas: null, seq: 0, busy: false, from: null, url: '' };

  // where the result's meeting was ({location, city}), from the page's meeting_places
  // (an AthleticLIVE meeting by its number; one typed in by hand by name, as "hand:<name>")
  function cardWhere(r) {
    var all = (NCAN.athlete && NCAN.athlete.meeting_places) || {};
    if (r && r.manual) { return all['hand:' + r.meeting] || null; }
    var n = window.NCANMeetingLinks ? NCANMeetingLinks.meetNumber(r && r.source) : null;
    return (n && all[String(n)]) || null;
  }

  // the Track list: the club's track colours (admins set them, and which one each location
  // starts on: /admin/track-colours/), as the athlete page sends them
  function cardTracks(list) {
    var PB = window.NCANPbCard, sel = $('ath-card-surface');
    if (!PB || !sel || !list || !list.length) { return; }
    PB.setTracks(list);
    sel.textContent = '';
    list.forEach(function (c) {
      if (PB.SURFACES.indexOf(c.id) < 0) { return; }
      var o = document.createElement('option');
      o.value = c.id; o.textContent = c.name;
      sel.appendChild(o);
    });
  }
  // the track a card starts on: its location's colour if an admin set one, else blue
  function cardTrackFor(r) {
    var w = cardWhere(r), PB = window.NCANPbCard;
    return (w && w.track && PB && PB.SURFACES.indexOf(w.track) >= 0) ? w.track : 'blue';
  }

  function cardFacts() {
    var r = card.r;
    // cross country, road and relay legs: no PBs (courses differ), their own race name and grade
    if (card.oos) {
      // the pace per km, last year's race beaten (when the sharer shows it), km this season
      var PB = window.NCANPbCard, history = (athlete && athlete.offTrack) || [];
      var d = window.NCANEventNames.distance(r.event);
      return PB.facts({ kind: 'result', name: NCAN.athlete && NCAN.athlete.name, surname: card.surname, result: r,
        showPlace: card.place, where: card.where ? cardWhere(r) : null,
        mark: r.mark, event: card.oos.event, group: r.oos_grade || '', out: true,
        pace: d && typeof r.value === 'number' ? r.value / (d / 1000) : 0,
        lastYear: card.faster ? PB.lastYear(r, history) : null, km: PB.kmThisSeason(r, history) });
    }
    var prev = pbBefore(r), then = card.thens[card.then], span = card.spans[card.span];
    return window.NCANPbCard.facts({ kind: card.kind, name: NCAN.athlete && NCAN.athlete.name, surname: card.surname, showPlace: card.place, result: r, prev: prev,
      mark: markText(r), prevMark: prev ? markText(prev) : '', event: eventLabel(r), group: groupOf(r),
      record: setRecordOf(r),
      pbsThisSeason: pbsInSeason(r), where: card.where ? cardWhere(r) : null, pbTitle: card.pbTitle,
      then: then ? { value: then.r.value, mark: markText(then.r), date: then.r.date, label: then.label } : null,
      progress: span ? { points: span.points.map(function (q) { return { value: q.value, date: q.date, mark: markText(q) }; }), span: span.span,
                         hide: emptyMonthsOf(r) } : null });
  }

  // earlier marks in the same event (and weight) that count towards a PB: measured, wind-legal, before r
  // the Progress line card leaves out the months with no result for this event in any
  // season, as the progress chart's Hide empty months does
  function emptyMonthsOf(r) {
    if (!SEASONS) { return []; }
    var k = pbKey(r);
    return SEASONS.emptyMonths(((athlete && athlete.everything) || []).filter(function (q) {
      return typeof q.value === 'number' && pbKey(q) === k;
    }).map(function (q) { return q.date; }));
  }
  function marksBefore(r) {
    var k = pbKey(r);
    return ((athlete && athlete.everything) || []).filter(function (q) {
      return q !== r && typeof q.value === 'number' && !windy(q) && pbKey(q) === k && q.date <= r.date;
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  /* Then and now: what a new PB can be set against, each once: the PB it beat (first, the
     default), the first recorded mark, the best of each earlier season (newest first), and
     every earlier PB in the progression. [{ r, label (for the card), words (for the list) }] */
  function thenChoices(r) {
    if (card.kind !== 'newpb' || !pbBefore(r)) { return []; }
    var before = marksBefore(r), out = [], seen = [];
    var add = function (q, label) {
      if (!q || !isBetter(r, q) || seen.indexOf(q) >= 0) { return; }
      seen.push(q);
      out.push({ r: q, label: label, words: label + ': ' + markText(q) + ', ' + longDate(q.date) });
    };
    add(pbBefore(r), 'Previous best');
    add(before[0], 'First result');
    var seasons = {};
    before.forEach(function (q) {
      if (!q.season || q.season === r.season) { return; }
      var b = seasons[q.season];
      if (!b || isBetter(q, b)) { seasons[q.season] = q; }
    });
    Object.keys(seasons).sort().reverse().forEach(function (s) { add(seasons[s], 'Best in ' + s); });
    newPb.filter(function (q) { return before.indexOf(q) >= 0; }).reverse().forEach(function (q) { add(q, 'Earlier best'); });
    return out;
  }
  /* Progress line: where the line starts - this season, since an earlier season, or all
     seasons; it always ends at this mark. Only spans with two marks at least, and none
     that adds no marks to the one before it. [{ span (for the card), words (for the list), points }] */
  function progressChoices(r) {
    var out = [], last = -1;
    if (windy(r)) { return out; }
    var before = marksBefore(r), seasons = [];
    before.forEach(function (q) { if (q.season && seasons.indexOf(q.season) < 0) { seasons.push(q.season); } });
    seasons = seasons.filter(function (s) { return !r.season || s < r.season; }).sort().reverse();
    var push = function (pts, span, words) {
      if (pts.length < 2 || pts.length === last) { return; }
      last = pts.length;
      out.push({ span: span, words: words, points: pts });
    };
    if (r.season) { push(before.filter(function (q) { return q.season === r.season; }).concat([r]), r.season + ' season', 'This season (' + r.season + ')'); }
    seasons.forEach(function (s, i) {
      var pts = before.filter(function (q) { return q.season >= s; }).concat([r]);
      if (i === seasons.length - 1) { push(pts, 'All seasons', 'All seasons (since ' + s + ')'); }
      else { push(pts, 'Since ' + s, 'Since ' + s); }
    });
    if (!r.season) { push(before.concat([r]), 'All seasons', 'All seasons'); }
    return out;
  }
  // a list's options from [{ words }], the first chosen
  function cardChoices(sel, list) {
    sel.textContent = '';
    list.forEach(function (c, i) {
      var o = document.createElement('option');
      o.value = String(i); o.textContent = c.words;
      sel.appendChild(o);
    });
    sel.value = '0';
  }
  // the Compare with and Seasons lists show with their own styles
  function cardStyleRows() {
    $('ath-card-then-row').hidden = card.style !== 'thennow';
    $('ath-card-span-row').hidden = card.style !== 'progress';
  }

  /* The Photo card's photo: one picked on this device for this card, else the athlete's
     profile photo (fetched with the sign-in, as a local copy the canvas can read). With
     no profile photo, picking one is the only way to a Photo card. Nothing picked here
     leaves the device unless a public link is made of the finished card. */
  var headerPhoto = { slug: null, url: null, focus: null, loading: null };
  function cardPhoto() {
    if (card.picked) { return card.picked; }
    return headerPhoto.url ? { url: headerPhoto.url, focus: headerPhoto.focus } : null;
  }
  function loadHeaderPhoto() {
    var a = NCAN.athlete, p = a && a.photo;
    if (!p || !p.url) { return Promise.resolve(null); }
    if (headerPhoto.slug === a.slug && (headerPhoto.url || headerPhoto.loading)) { return headerPhoto.loading || Promise.resolve(headerPhoto.url); }
    headerPhoto.slug = a.slug; headerPhoto.focus = p.focus || null;
    headerPhoto.loading = fetch(p.url, { credentials: 'include' })
      .then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.blob(); })
      .then(function (b) { headerPhoto.url = URL.createObjectURL(b); return headerPhoto.url; })
      .catch(function () { return null; })
      .then(function (u) { headerPhoto.loading = null; return u; });
    return headerPhoto.loading;
  }
  /* Where the photo sits on the card: starts at the photo's own focus point, not zoomed.
     Kept when the shape changes (it stays within the photo's edges); reset when the
     photo does. */
  function cardPosReset() {
    var ph = cardPhoto(), f = window.NCANPbCard.parseFocus(ph && ph.focus);
    card.pos = { x: f.x, y: f.y, zoom: 1 };
    $('ath-card-zoom').value = 100;
  }
  function cardPhotoWords() {
    var has = !!(NCAN.athlete && NCAN.athlete.photo && NCAN.athlete.photo.url);
    var box = $('ath-card-photo'), on = card.style === 'photo' && !!cardPhoto();
    box.hidden = card.style !== 'photo';
    $('ath-card-adjust').hidden = !on;
    var view = $('ath-card-box');
    view.classList.toggle('is-adjustable', on);
    if (on) { view.tabIndex = 0; view.setAttribute('aria-describedby', 'ath-card-adjust-hint'); }
    else { view.removeAttribute('tabindex'); view.removeAttribute('aria-describedby'); }
    $('ath-card-use-header').hidden = !(card.picked && has);
    $('ath-card-pick-words').textContent = card.picked || has ? 'Use a different photo' : 'Choose a photo';
    $('ath-card-photo-said').textContent = card.picked ? 'Using the photo you chose. It stays on this device.'
      : has ? (headerPhoto.url ? 'Using the profile photo.' : 'Loading the profile photo…')
      : 'There’s no profile photo yet: choose a photo for the card. It stays on this device.';
  }
  function cardPhotoSetUp() {
    if (card.picked) { URL.revokeObjectURL(card.picked.url); card.picked = null; }
    $('ath-card-file').value = '';
    cardPosReset();
    cardPhotoWords();
    loadHeaderPhoto().then(function () {
      if (!card.picked) { cardPosReset(); }
      cardPhotoWords();
      if (card.style === 'photo' && $('ath-card').open) { cardDraw(); }
    });
  }

  // the Track choice shows for the Event card, when its scene has a track
  function cardSurfaceWords() {
    var PB = window.NCANPbCard, f = card.r && cardFacts();
    $('ath-card-surface-row').hidden = !(card.style === 'event' && f && PB.sceneHasTrack(PB.sceneFor(f.event)));
  }
  /* oos: { event } for a cross country, road or relay result, which opens as an Event
     card (hills, a road) rather than in club colours. */
  function cardOpen(r, from, kind, oos) {
    var d = $('ath-card');
    if (!d || !d.showModal || !window.NCANPbCard) { return; }
    card.r = r; card.from = from; card.url = ''; card.kind = kind || 'pb'; card.oos = oos || null;
    if (oos) { card.style = 'event'; }
    // Then and now: a new PB, against an earlier mark; Progress line: two marks at least
    card.thens = oos ? [] : thenChoices(r); card.then = 0;
    card.spans = oos ? [] : progressChoices(r); card.span = 0;
    cardChoices($('ath-card-then'), card.thens);
    cardChoices($('ath-card-span'), card.spans);
    var styleSel = $('ath-card-style'), tn = styleSel.querySelector('option[value="thennow"]'), pl = styleSel.querySelector('option[value="progress"]');
    tn.hidden = tn.disabled = !card.thens.length;
    pl.hidden = pl.disabled = !card.spans.length;
    if ((card.style === 'thennow' && !card.thens.length) || (card.style === 'progress' && !card.spans.length)) { card.style = 'podium'; }
    styleSel.value = card.style;
    cardStyleRows();
    // "Personal best" at the top of a PB card: on, unless the sharer turns it off
    card.pbTitle = true;
    $('ath-card-pbtitle').checked = true;
    $('ath-card-pbtitle-row').hidden = !(card.kind === 'pb' || card.kind === 'newpb');
    cardSurfaceWords();
    cardPhotoSetUp();
    $('ath-card-title').textContent = { newpb: 'Share this personal best', pb: 'Share this personal best',
      sb: 'Share this season best' }[card.kind] || 'Share this result';
    card.surname = window.NCANPbCard.surnameByDefault(r);
    $('ath-card-surname').checked = card.surname;
    // the place on a medal: offered for any place (a relay's is the team's), on at first for 1st to 3rd
    var placed = r.place >= 1;
    card.place = placed && r.place <= 3;
    $('ath-card-place-row').hidden = !placed;
    $('ath-card-place').checked = card.place;
    // the meeting's location: offered (and on at first) only when the meeting has a place saved
    var where = !!cardWhere(r);
    card.where = where;
    $('ath-card-where-row').hidden = !where;
    $('ath-card-where').checked = where;
    // out of the stadium: "faster than last year", offered (and on at first) when they were
    var faster = !!(card.oos && window.NCANPbCard.lastYear(r, (athlete && athlete.offTrack) || []));
    card.faster = faster;
    $('ath-card-faster-row').hidden = !faster;
    $('ath-card-faster').checked = faster;
    card.surface = cardTrackFor(r);
    $('ath-card-surface').value = card.surface;
    $('ath-card-ok').checked = false;
    $('ath-card-form').hidden = false;
    $('ath-card-done').hidden = true;
    $('ath-card-public').hidden = !shareCan();
    sayShare($('ath-card-said'), '');
    d.showModal();
    $('ath-card-title').focus();
    cardDraw();
  }

  /* quiet: placing the photo; the old card stays on screen while the new one is drawn,
     and a burst of moves draws once at a time (the latest position wins). */
  function cardDraw(quiet) {
    if (quiet && card.drawing) { card.again = true; return; }
    var PB = window.NCANPbCard, n = ++card.seq, f = cardFacts();
    var img = $('ath-card-preview'), box = $('ath-card-box'), said = $('ath-card-said');
    var root = window.getComputedStyle(document.documentElement);
    $('ath-card-caption').value = PB.caption(f);
    if (!quiet) {
      card.canvas = null;
      img.hidden = true;
      box.classList.add('is-busy');
      sayShare(said, 'Making the card…');
      cardButtons();
    }
    card.drawing = true; card.again = false;
    var ph = cardPhoto();
    PB.render(f, card.shape, { display: root.getPropertyValue('--font-display') || 'sans-serif',
                               sans: root.getPropertyValue('--font-sans') || 'sans-serif' },
              { style: card.style, surface: card.surface, photo: ph && ph.url, focus: card.pos.x + '% ' + card.pos.y + '%', zoom: card.pos.zoom }).then(function (canvas) {
      if (n !== card.seq) { return; }
      card.canvas = canvas;
      img.src = canvas.toDataURL('image/png');
      img.alt = 'The card: ' + (f.headline ? f.headline.toLowerCase() + ' for ' : '') + f.name + ', ' + f.event + ' ' + f.mark +
        (card.style === 'thennow' && f.then ? ', up from ' + f.then.mark + ' (' + f.then.label.toLowerCase() + ', ' + f.then.date + ')' : '') +
        (card.style === 'progress' && f.progress ? ', with a line of ' + f.progress.points.length + ' results (' + f.progress.span.toLowerCase() + ')' : '') +
        (f.better ? ' (' + f.better + ')' : '') + ', ' + f.meeting + ', ' + f.date + '.';
      img.hidden = false;
      sayShare(said, '');
    }).catch(function () {
      if (n === card.seq) { sayShare(said, 'Sorry, the card could not be made.'); }
    }).then(function () {
      card.drawing = false;
      if (n === card.seq) { box.classList.remove('is-busy'); cardButtons(); }
      if (card.again && $('ath-card').open) { cardDraw(true); }
    });
  }

  // move or zoom the Photo card's photo, then redraw
  function cardNudge(dx, dy, zoom) {
    var c = card.canvas, p = c && c.photo;
    if (!p || card.style !== 'photo') { return; }
    if (zoom) { card.pos = { x: card.pos.x, y: card.pos.y, zoom: Math.min(window.NCANPbCard.ZOOM_MAX, Math.max(1, zoom)) }; }
    if (dx || dy) { card.pos = window.NCANPbCard.move(card.pos, dx, dy, p.iw, p.ih, p.w, p.h); }
    $('ath-card-zoom').value = Math.round(card.pos.zoom * 100);
    cardDraw(true);
  }
  function cardAdjustSetUp() {
    var box = $('ath-card-box'), img = $('ath-card-preview'), drag = null;
    img.draggable = false;
    img.addEventListener('pointerdown', function (e) {
      if (!box.classList.contains('is-adjustable') || !card.canvas || !card.canvas.photo) { return; }
      e.preventDefault();
      // card pixels per screen pixel: the card is drawn at its layout size, shown smaller
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, k: card.canvas.photo.w / (img.clientWidth || 1) };
      img.setPointerCapture(e.pointerId);
      box.classList.add('is-dragging');
    });
    img.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) { return; }
      var dx = (e.clientX - drag.x) * drag.k, dy = (e.clientY - drag.y) * drag.k;
      drag.x = e.clientX; drag.y = e.clientY;
      if (dx || dy) { cardNudge(dx, dy); }
    });
    var end = function (e) {
      if (!drag || e.pointerId !== drag.id) { return; }
      drag = null; box.classList.remove('is-dragging');
    };
    img.addEventListener('pointerup', end);
    img.addEventListener('pointercancel', end);
    box.addEventListener('keydown', function (e) {
      if (!box.classList.contains('is-adjustable')) { return; }
      var step = e.shiftKey ? 60 : 15, k = e.key;
      var moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[k]) { e.preventDefault(); cardNudge(moves[k][0], moves[k][1]); }
      else if (k === '+' || k === '=') { e.preventDefault(); cardNudge(0, 0, card.pos.zoom + 0.1); }
      else if (k === '-' || k === '_') { e.preventDefault(); cardNudge(0, 0, card.pos.zoom - 0.1); }
    });
    $('ath-card-zoom').addEventListener('input', function () { cardNudge(0, 0, (+this.value || 100) / 100); });
    $('ath-card-reset').addEventListener('click', function () { cardPosReset(); cardDraw(true); });
  }

  function cardButtons() {
    var phone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var save = $('ath-card-save');
    save.textContent = phone && navigator.canShare ? 'Share…' : 'Download';
    save.disabled = card.busy || !card.canvas;
    $('ath-card-go').disabled = card.busy || !card.canvas || !$('ath-card-ok').checked || !shareCan() || usageFull();
    Array.prototype.forEach.call(document.querySelectorAll('#ath-card-shape, #ath-card-surname, #ath-card-ok'), function (i) {
      i.disabled = card.busy;
    });
  }

  function cardSave() {
    var said = $('ath-card-said');
    if (!card.canvas) { return; }
    window.NCANChartImage.save(card.canvas, window.NCANPbCard.fileName(cardFacts())).then(function (how) {
      sayShare(said, how === 'saved' ? 'Card saved.' : how === 'shared' ? 'Card shared.' : '');
    }).catch(function () { sayShare(said, 'Sorry, the card could not be saved.'); });
  }

  // copies the words, and says so on the button (ui.js); resolves true when they were copied
  function copyText(button, value, words, quiet) { return NCANUI.copy(value, button, quiet); }


  // the card within the API's limit: a JPEG with a photo behind it, else a PNG. One
  // still too big is made smaller until it fits (never under the API's 400 px a side)
  function cardBlob(canvas, type) {
    var MAX = window.NCANChartImage.SHARE_MAX;
    var fit = function (src, scale) {
      return blobOf(src, type).then(function (blob) {
        if (!blob || blob.size <= MAX) { return blob; }
        // an image's size goes roughly with its area
        var k = scale * Math.min(0.9, Math.sqrt(MAX / blob.size) * 0.95);
        var w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
        if (Math.min(w, h) < 400) { return blob; }
        var small = document.createElement('canvas');
        small.width = w; small.height = h;
        var x = small.getContext('2d');
        x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
        x.drawImage(canvas, 0, 0, w, h);
        return fit(small, k);
      });
    };
    return fit(canvas, 1);
  }

  function cardCreate() {
    var go = $('ath-card-go'), said = $('ath-card-said');
    if (go.disabled) { return; }
    var IMG = window.NCANChartImage, r = card.r;
    var hint = 'Try another photo or shape.', size = 0;
    card.busy = true;
    go.classList.add('is-busy');
    cardButtons();
    sayShare(said, 'Making the public link…');
    cardBlob(card.canvas, card.style === 'photo' || card.style === 'event' ? 'image/jpeg' : 'image/png').then(function (blob) {
      if (!blob) { throw new Error('Sorry, the card could not be made.'); }
      size = blob.size;
      if (blob.size > IMG.SHARE_MAX) { throw tooBig('card', blob.size, hint); }
      // no answer: the end of this chain says so
      return NCAN.sendFile('/athletes/' + encodeURIComponent(NCAN.athlete.slug) + '/shares?' +
        IMG.shareQuery({ event: (card.oos ? card.oos.event : eventLabel(r)).slice(0, 60), from: r.date, to: r.date, view: 'pb-card',
                         name: card.surname ? 'full' : 'first', kind: card.kind || 'pb',
                         source: r.source || '' }), blob);
    }).then(function (res) {
      if (res.status === 201 && res.body && res.body.share && res.body.share.url) {
        var s = res.body.share;
        if (res.body.usage) { NCAN.athlete.share_usage = res.body.usage; usageShow(); }
        card.url = s.url;
        $('ath-card-form').hidden = true;
        $('ath-card-done').hidden = false;
        $('ath-card-link').value = s.url;
        $('ath-card-open').href = s.url;
        sayShare(said, 'Your public link is ready.');
        document.dispatchEvent(new CustomEvent('ncan:shared', { detail: s }));   // the Shared charts list
        var link = $('ath-card-link');
        link.focus(); link.select();
        if (link.scrollIntoView) { link.scrollIntoView({ block: 'nearest' }); }
        // copied straight away (where the browser lets it), so it's ready to paste
        copyText($('ath-card-link-copy'), s.url, 'Copy link', true).then(function (ok) {
          if (ok && card.url === s.url) { sayShare(said, 'Your public link is ready, and copied.'); }
        });
        return;
      }
      if (res.status === 413) { throw tooBig('card', size, hint); }
      sayShare(said, (res.body && res.body.error) || 'Sorry, the card could not be shared (' + res.status + ').');
      if (res.status === 403) { NCAN.athlete.can_share = false; $('ath-card-public').hidden = true; }
    }).catch(function (e) {
      sayShare(said, (e && e.message) || 'Sorry, the card could not be shared.', e && e.warn);
    }).then(function () {
      card.busy = false;
      go.classList.remove('is-busy');
      cardButtons();
    });
  }

  function cardSetUp() {
    var d = $('ath-card');
    if (!d || !window.NCANPbCard || card.ready) { return; }
    card.ready = true;   // once: reached from either way a page is drawn
    Array.prototype.forEach.call(d.querySelectorAll('[data-card-close]'), function (c) {
      c.addEventListener('click', function () { d.close(); });
    });
    d.addEventListener('close', function () {
      if (d.open) { return; }   // a late close event after it was opened again
      card.seq++;
      card.canvas = null;
      if (card.from && document.contains(card.from)) { card.from.focus(); }
    });
    $('ath-card-style').addEventListener('change', function () { card.style = this.value; cardStyleRows(); cardPhotoWords(); cardSurfaceWords(); cardDraw(); });
    $('ath-card-then').addEventListener('change', function () { card.then = +this.value || 0; cardDraw(); });
    $('ath-card-span').addEventListener('change', function () { card.span = +this.value || 0; cardDraw(); });
    $('ath-card-pbtitle').addEventListener('change', function () { card.pbTitle = this.checked; cardDraw(); });
    $('ath-card-surface').addEventListener('change', function () { card.surface = this.value; cardDraw(); });
    $('ath-card-file').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) { return; }
      if (!/^image\//.test(file.type)) { $('ath-card-photo-said').textContent = 'That isn’t a photo: choose a JPEG, PNG or WebP.'; return; }
      if (card.picked) { URL.revokeObjectURL(card.picked.url); }
      card.picked = { url: URL.createObjectURL(file), focus: null };
      cardPosReset(); cardPhotoWords(); cardDraw();
    });
    $('ath-card-use-header').addEventListener('click', function () {
      if (card.picked) { URL.revokeObjectURL(card.picked.url); card.picked = null; }
      $('ath-card-file').value = '';
      cardPosReset(); cardPhotoWords(); cardDraw();
    });
    $('ath-card-shape').addEventListener('change', function () { card.shape = this.value; cardDraw(); });
    $('ath-card-surname').addEventListener('change', function () { card.surname = this.checked; cardDraw(); });
    $('ath-card-place').addEventListener('change', function () { card.place = this.checked; cardDraw(); });
    $('ath-card-where').addEventListener('change', function () { card.where = this.checked; cardDraw(); });
    $('ath-card-faster').addEventListener('change', function () { card.faster = this.checked; cardDraw(); });
    $('ath-card-ok').addEventListener('change', cardButtons);
    $('ath-card-save').addEventListener('click', cardSave);
    cardAdjustSetUp();
    $('ath-card-go').addEventListener('click', cardCreate);
    $('ath-card-copy').addEventListener('click', function () { copyText(this, $('ath-card-caption').value, 'Copy caption'); });
    $('ath-card-link-copy').addEventListener('click', function () { copyText(this, card.url, 'Copy link'); });
  }

  /* Season cards (assets/js/season-card.js) ---------------------------------
     A collector card of one season, from every result in it, whatever the
     filters show: per event (and throwing weight), the starts, the season's
     best legal mark, the personal best at the season's end, new PBs set, wins
     and top-three places; and the season's cross country, road and relay races.
     The card's number is the season's place among the athlete's seasons: the
     first is their rookie card. */
  /* The ratified club record a result set ({state, joint, ...} from recordChips), for the
     shared cards; a proposal isn't on them, as a card can be shown to anyone. */
  function setRecordOf(r) {
    if (!r || !window.NCANRecordEntries) { return null; }
    var c = recordChips[NCANRecordEntries.key(r.date, r.event, r.source)];
    return c && c.state !== 'proposed' && c.state !== 'wind' ? c : null;
  }
  function seasonCardInput(season) {
    var track = (athlete.results || []).filter(function (r) { return seasonKey(r) === season; });
    var races = (athlete.offTrack || []).filter(function (r) { return seasonKey(r) === season; });
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    var seasons = [];
    all.forEach(function (r) { var s = seasonKey(r); if (seasons.indexOf(s) < 0) { seasons.push(s); } });
    seasons.sort();
    var legal = function (r) { return typeof r.value === 'number' && !windy(r); };
    var events = byWeight(track).map(function (g) {
      var key = g.name, first = g.results[0];
      var marks = g.results.filter(legal), sb = best(marks);
      // the personal best by the season's end, and the one it started from
      var upTo = (athlete.everything || []).filter(function (q) { return legal(q) && pbKey(q) === key && seasonKey(q) <= season; });
      var before = upTo.filter(function (q) { return seasonKey(q) < season; });
      var pb = best(upTo), pbBefore = best(before);
      var placed = g.results.filter(function (r) { return r.place >= 1; });
      return {
        event: eventLabel(first), field: !!first.field, starts: g.results.length,
        sb: sb ? { mark: markText(sb), value: sb.value } : null,
        pb: pb ? { mark: markText(pb), value: pb.value } : null,
        pbBefore: pbBefore ? { mark: markText(pbBefore), value: pbBefore.value } : null,
        newPbs: g.results.filter(isNewPb).length,
        wins: placed.filter(function (r) { return r.place === 1; }).length,
        podiums: placed.filter(function (r) { return r.place <= 3; }).length,
        points: marks.slice().sort(function (a, b) { return cmp(a.date, b.date); })
          .map(function (r) { return { value: r.value, date: r.date, pb: isNewPb(r) }; })
      };
    });
    var raceList = races.slice().sort(function (a, b) { return cmp(b.date, a.date); }).map(function (r) {
      var leg = r.relay;
      var dist = /\d+m$/.test(r.event) ? inKm(r.event.match(/(\d+m)$/)[1]) : '';
      return {
        date: r.date, kind: leg ? 'Relay' : r.oos, mark: r.mark || '', place: r.place || 0, of: r.of || 0, team: !!leg,
        race: leg ? r.oos + ' relay, leg ' + leg.leg + (dist ? ' (' + dist + ')' : '')
                  : r.oos + ' ' + inKm(r.event.replace(/^(Cross country|Road) /, ''))
      };
    });
    var meetings = {};
    track.concat(races).forEach(function (r) { meetings[r.date + '|' + r.meeting] = 1; });
    var count = function (rs) { var m = {}; rs.forEach(function (r) { m[r.date + '|' + r.meeting] = 1; }); return Object.keys(m).length; };
    var latest = track.concat(races).sort(function (a, b) { return cmp(b.date, a.date); })[0];
    var lastDay = latest ? latest.date : '';
    return {
      name: athlete.name, season: season, cardNo: seasons.indexOf(season) + 1, rookie: seasons.indexOf(season) === 0,
      grade: latest ? (latest.oos ? latest.oos_grade || '' : groupOf(latest)) : '',
      meetings: Object.keys(meetings).length, trackMeetings: count(track), oosMeetings: count(races), upTo: lastDay ? longDate(lastDay) : '',
      surnameByDefault: window.NCANPbCard ? window.NCANPbCard.surnameByDefault(latest) : false,
      today: isoOf(new Date()),
      firstDay: track.concat(races).reduce(function (m, r) { return !m || r.date < m ? r.date : m; }, '') || lastDay,
      lastDay: lastDay,
      events: events, races: raceList,
      // the club records set this season, oldest first: [{event, mark, joint}]
      records: track.slice().sort(function (a, b) { return cmp(a.date, b.date); })
        .filter(function (r) { return setRecordOf(r); })
        .map(function (r) { return { event: eventLabel(r), mark: markText(r), joint: setRecordOf(r).joint }; })
    };
  }
  /* While a season card is open, the address says so (#/sam-brown/seasons/2025-26/card),
     so it can be copied; closed, the address is the tab's again. */
  var cardAddressed = false;
  function seasonCardOpen(season, from) {
    if (!window.NCANSeasonCard || !athlete) { return; }
    var d = $('sc');
    if (d && !cardAddressed) {
      cardAddressed = true;
      d.addEventListener('close', function () {
        if (!d.open && /\/card$/.test(location.hash) && window.history && history.replaceState) {
          history.replaceState(null, '', tabAddress());
        }
      });
    }
    if (window.history && history.replaceState) {
      history.replaceState(null, '', ADDRESS.build({ id: current, tab: 'seasons', season: season, card: true }));
    }
    window.NCANSeasonCard.open(seasonCardInput(season), from, {
      headerPhoto: function () {
        return loadHeaderPhoto().then(function (url) { return url ? { url: url, focus: headerPhoto.focus } : null; });
      },
      // a public link (GET /s/<id> shows it as a card to turn over): for the people who manage the page
      canShare: function () { return shareCan() && !usageFull(); },
      share: seasonCardShare,
      shareClip: seasonCardClip
    });
  }
  /* A season card's clip added to the share just made (POST /v1/shares/<id>/clip):
     the photo side playing, recorded by season-card.js. Sent with XMLHttpRequest, not
     fetch, so info.progress(sent, total) can show how much has gone. Resolves the
     share with it. */
  function seasonCardClip(share, blob, info) {
    info = info || {};
    return new Promise(function (ok, fail) {
      var x = new XMLHttpRequest();
      x.open('POST', NCAN.api + '/shares/' + encodeURIComponent(share.id) + '/clip?confirm=1&sound=' + (info.sound ? 1 : 0));
      x.withCredentials = true;
      x.setRequestHeader('Content-Type', blob.type || 'video/mp4');
      if (x.upload && info.progress) {
        x.upload.onprogress = function (e) { info.progress(e.loaded, e.lengthComputable ? e.total : blob.size); };
      }
      x.onerror = function () { fail(new Error('the club’s results service could not be reached.')); };
      x.onload = function () {
        var body = null;
        try { body = JSON.parse(x.responseText); } catch (e) { body = null; }
        if (x.status === 201 && body && body.share) {
          if (body.usage) { NCAN.athlete.share_usage = body.usage; usageShow(); }
          document.dispatchEvent(new CustomEvent('ncan:shared', { detail: body.share }));   // the Shared charts list
          ok(body.share);
          return;
        }
        // 404 from the route itself: the API hasn't been updated for clips yet
        fail(new Error(x.status === 413 ? 'the clip is too big to send (12 MB at most).'
          : x.status === 404 ? 'the club’s server can’t take clips yet. Try again once it has been updated.'
          : (body && body.error) || 'the clip couldn’t be sent (' + x.status + ').'));
      };
      x.send(blob);
    });
  }
  /* The season card made public (POST .../shares, view=season-card): one image, the
     photo side and the stats side next to each other (sides=2), or the stats side
     alone. info: { type, sides, season, from, to, surname }. Resolves the share. */
  function seasonCardShare(canvas, info) {
    var IMG = window.NCANChartImage, size = 0, hint = 'Try another photo or look.';
    // sent at full size, never shrunk to fit: too big is said instead
    return blobOf(canvas, info.type).then(function (blob) {
      if (!blob) { throw new Error('Sorry, the card could not be made.'); }
      size = blob.size;
      if (blob.size > IMG.SHARE_MAX) { throw tooBig('card', blob.size, hint); }
      // no answer: the caller says so (season-card.js)
      return NCAN.sendFile('/athletes/' + encodeURIComponent(NCAN.athlete.slug) + '/shares?' +
        IMG.shareQuery({ event: info.season + ' season', from: info.from, to: info.to, view: 'season-card',
                         name: info.surname ? 'full' : 'first' }) + '&sides=' + info.sides, blob);
    }).then(function (res) {
      if (res.status === 201 && res.body && res.body.share && res.body.share.url) {
        if (res.body.usage) { NCAN.athlete.share_usage = res.body.usage; usageShow(); }
        document.dispatchEvent(new CustomEvent('ncan:shared', { detail: res.body.share }));   // the Shared charts list
        return res.body.share;
      }
      if (res.status === 413) { throw tooBig('card', size, hint); }
      if (res.status === 403) { NCAN.athlete.can_share = false; }
      var e = new Error((res.body && res.body.error) || 'Sorry, the card could not be shared (' + res.status + ').');
      e.refused = res.status === 403;
      throw e;
    });
  }

  // the result picked: mark, date, meeting, wind, grade or weight, PB or season best
  function zoomDetails(p) {
    var out = $('ath-zoom-details');
    out.textContent = '';
    if (!p) {
      out.appendChild(text('p', 'ath-zoom__prompt', 'Select a result to see its details, or use the ← and → keys.'));
      return;
    }
    var zm = text('p', 'ath-zoom__mark', markText(p) + (windy(p) ? ' (wind-assisted)' : ''));
    if (cardable(p)) { zm.appendChild(cardButton(p, cardKind(p, CHART.pbOf, CHART.sbOf))); }
    out.appendChild(zm);
    var tags = text('p', 'ath-zoom__tags');
    if (p === CHART.pbOf[pbKey(p)]) { tags.appendChild(text('span', 'champs-tag ath-badge', 'Personal best')); }
    else if (isNewPb(p)) { tags.appendChild(text('span', 'champs-tag ath-badge ath-badge--newpb', 'New personal best at the time')); }
    if (CHART.sbOf[pbKey(p) + '|' + p.season] === p) { tags.appendChild(text('span', 'champs-tag ath-badge', 'Season best')); }
    if (tags.children.length) { out.appendChild(tags); }
    var dl = text('dl', 'ath-zoom__facts');
    var add = function (k, v) { if (v) { dl.appendChild(text('dt', null, k)); dl.appendChild(text('dd', null, v)); } };
    add('Date', longDate(p.date) + (p.season ? ' (' + p.season + ' season)' : ''));
    add('Meeting', p.meeting);
    if (typeof p.wind === 'number') { add('Wind', windText(p.wind) + ' m/s'); }
    var ze = windEst(p);
    if (ze && ze.value !== p.value) { add('Wind adjusted', '≈ ' + formatValue(ze.value, p.field) + (ze.rough ? ' (rough)' : '') + ', a guide, not an official result'); }
    else if (noEstimate(p)) {
      add('Wind adjusted', 'No estimate: the wind speed exceeds the ±' + WIND.limits(p.event).limit + ' m/s limit for estimation');
    }
    if (isThrow(p)) { add('Weight', weightWords(p)); }
    add(p.grade ? 'Grade' : 'Age group', groupOf(p));
    if (p.place) { add('Place', ordinal(p.place) + (p.of ? ' of ' + p.of : '')); }
    if (p.unattached) { add('Entered', 'Unattached'); } else if (!p.club) { add('Representing', p.team); }
    if (p.combined) { add('Part of', p.combined); }
    out.appendChild(dl);
    if (p.source) {
      var a = text('a', 'records-source', 'Official result');
      a.href = p.source; a.target = '_blank'; a.rel = 'noopener';
      var lp = text('p', 'ath-zoom__link'); lp.appendChild(a);
      out.appendChild(lp);
    }
  }

  function zoomSetUp() {
    var dlg = $('ath-zoom');
    if (!dlg || !SEASONS) { return; }
    // the chart key (personal best, result, wind...) under the enlarged chart too: a copy
    // of the page's, so the two never differ
    var pageKey = document.querySelector('main .ath-key');
    var body = dlg.querySelector('.ath-zoom__body');
    if (pageKey && body && !dlg.querySelector('.ath-key')) {
      var k = pageKey.cloneNode(true);
      k.removeAttribute('id');
      k.classList.add('ath-zoom__key');
      body.parentNode.insertBefore(k, body.nextSibling);
      // pointing at (or tabbing to) a key entry lights up its marks; a click or tap keeps it lit
      Array.prototype.forEach.call(k.querySelectorAll('li[data-key]'), function (li) {
        li.setAttribute('tabindex', '0');
        li.setAttribute('role', 'button');
        li.setAttribute('aria-pressed', 'false');
        li.dataset.words = li.textContent.trim();
        var show = function () { keyShow(li.dataset.key); };
        var back = function () { keyShow(zoom.key); };
        li.addEventListener('mouseenter', show);
        li.addEventListener('focus', show);
        li.addEventListener('mouseleave', back);
        li.addEventListener('blur', back);
        li.addEventListener('click', function () { keyPin(li.dataset.key); });
        li.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); keyPin(li.dataset.key); }
        });
      });
    }
    $('ath-zoom-close').addEventListener('click', function () { zoomClose(); });
    var dl = $('ath-zoom-download'), shapeSel = $('ath-zoom-shape');
    if (dl) { if (window.NCANChartImage) { dl.addEventListener('click', zoomDownload); } else { dl.hidden = true; } }
    shareSetUp();
    if (shapeSel) {
      if (!window.NCANChartImage) { shapeSel.hidden = true; }
      shapeSel.value = storedShape();
      if (!shapeSel.value) { shapeSel.value = 'auto'; }
      shapeSel.addEventListener('change', function () {
        try { localStorage.setItem('ncan-chart-shape', shapeSel.value); } catch (e) { /* this visit only */ }
      });
    }
    // Esc: close the same way as the button, so the address goes back too
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); zoomClose(); });
    Array.prototype.forEach.call(document.querySelectorAll('#ath-zoom-ranges [data-range]'), function (b) {
      b.addEventListener('click', function () {
        zoom.kind = b.dataset.range;
        zoomChips();
        zoomDraw();
        zoomReaddress();
        if (zoom.kind === 'pick') { $('ath-zoom-from').focus(); }
      });
    });
    ['ath-zoom-from', 'ath-zoom-to'].forEach(function (id) {
      $(id).addEventListener('change', function () { zoomDraw(); zoomReaddress(); });
    });
    // a window resized or a phone turned: drawn again at the new size, keeping the result picked
    var resizing = null;
    window.addEventListener('resize', function () {
      if (!dlg.open) { return; }
      clearTimeout(resizing);
      resizing = setTimeout(function () {
        var at = zoom.at;
        zoomDraw();
        if (at >= 0 && zoom.card && at < zoom.card.ncanLinks.length) { zoomSelect(at); }
      }, 150);
    });
    // Left and Right move between results in date order
    dlg.addEventListener('keydown', function (e) {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !zoom.card || /INPUT|SELECT/.test(e.target.tagName)) { return; }
      var n = SEASONS.step(zoom.card.ncanLinks.length, zoom.at, e.key === 'ArrowRight' ? 1 : -1);
      if (n < 0) { return; }
      e.preventDefault();
      zoom.card.ncanLinks[n].focus();
      zoomSelect(n);
    });
  }

  /* Table ---------------------------------------------------------------- */

  // Table order: up to three columns, each with a direction (1 = ascending).
  // Clicking a heading puts it first and keeps the earlier ones as tie-breakers,
  // so event, then wind, then date is: click Date, then Wind, then Event.
  // Date starts newest first; Mark starts best first (for times, the smallest).
  var DEFAULT_SORT = [{ key: 'Date', dir: -1 }];
  var sorts = DEFAULT_SORT.slice();
  var SORT_FIRST = { Date: -1, Mark: 1 };
  var MAX_SORTS = 3;
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function missingLast(a, b, dir) {
    var na = a === null || a === undefined || a === '', nb = b === null || b === undefined || b === '';
    if (na || nb) { return na === nb ? 0 : na ? 1 : -1; }
    return dir * cmp(a, b);
  }
  function teamOf(r) { return r.unattached ? 'Unattached' : r.club ? 'North Canterbury' : r.team; }
  function byColumn(k, d, a, b) {
    if (k === 'Date') { return d * cmp(a.date, b.date); }
    if (k === 'Event') { return d * (eventRank(a.event) - eventRank(b.event)); }
    if (k === 'Result') {
      // marks only compare within an event: events in running order, then best first
      var c = eventRank(a.event) - eventRank(b.event);
      if (c) { return c; }
      var va = typeof a.value === 'number' ? (a.field ? -a.value : a.value) : null;
      var vb = typeof b.value === 'number' ? (b.field ? -b.value : b.value) : null;
      return missingLast(va, vb, d);
    }
    if (k === 'Wind') { return missingLast(typeof a.wind === 'number' ? a.wind : null, typeof b.wind === 'number' ? b.wind : null, d); }
    if (k === 'Place') { return missingLast(a.place, b.place, d); }
    if (k === 'Age group') { return missingLast(groupAge(a), groupAge(b), d); }
    if (k === 'Meeting') { return d * cmp(a.meeting.toLowerCase(), b.meeting.toLowerCase()); }
    if (k === 'Representing') { return d * cmp(teamOf(a).toLowerCase(), teamOf(b).toLowerCase()); }
    return 0;
  }
  function order(a, b) {
    for (var i = 0; i < sorts.length; i++) {
      var c = byColumn(sorts[i].key, sorts[i].dir, a, b);
      if (c) { return c; }
    }
    // still level: newest first, then running order
    return cmp(b.date, a.date) || eventRank(a.event) - eventRank(b.event);
  }
  function sortWords(x) {
    var words = {
      Date: ['oldest first', 'newest first'], Event: ['running order', 'reverse running order'],
      Mark: ['best first', 'best last'], Wind: ['lowest first', 'highest first'],
      Place: ['1st first', 'last first'], 'Age group': ['youngest first', 'oldest first'],
      Meeting: ['A–Z', 'Z–A'], Representing: ['A–Z', 'Z–A']
    }[x.key];
    return x.key + ' (' + words[x.dir > 0 ? 0 : 1] + ')';
  }

  /* Seasons in the tables ---------------------------------------------------
     A season runs 1 April to 31 March (assets/js/athlete-seasons.js), so a
     winter's cross country and the summer's track share one: 2026/27. */
  function seasonKey(r) {
    return r.season || (SEASONS ? SEASONS.seasonOf(r.date) : String(r.date).slice(0, 4));
  }
  // [{ season, results }], newest season first
  function bySeasonOf(rs) {
    var out = {};
    rs.forEach(function (r) { var s = seasonKey(r); (out[s] = out[s] || []).push(r); });
    return Object.keys(out).sort().reverse().map(function (s) { return { season: s, results: out[s] }; });
  }
  /* A season's band across the table: its name, a few counts, and the button
     for the season's collector card (assets/js/season-card.js). */
  function seasonBand(season, span, part, counts) {
    var band = text('tr', 'schedule__band ath-season-band');
    band.id = seasonBandId(season, part);
    var th = text('th');
    th.setAttribute('scope', 'colgroup');
    th.colSpan = span;
    var line = text('div', 'ath-season-band__line');
    var today = SEASONS ? isoOf(new Date()) : '';
    line.appendChild(text('span', 'ath-season-band__name', (SEASONS ? SEASONS.label(season, today) : season) + ' season'));
    var said = counts.filter(Boolean).join(' · ');
    if (said) { line.appendChild(text('span', 'ath-season-band__counts', said)); }
    /* the card only once this table's part of the season has finished: cross
       country, road and relays from 1 October, track and field from 1 April */
    var inSeason = function (r) { return seasonKey(r) === season; };
    if (window.NCANSeasonCard && athlete &&
        window.NCANSeasonCard.canMake(season, isoOf(new Date()),
          part === 'track' && (athlete.results || []).some(inSeason),
          part === 'oos' && (athlete.offTrack || []).some(inSeason))) {
      var b = text('button', 'ath-season-band__card');
      b.type = 'button';
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="3" width="14" height="18" rx="2"/>' +
        '<path d="M8 15h8M8 18h5M12 6.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"/></svg>';
      b.appendChild(text('span', null, 'Season card'));
      b.title = 'Make a collector card of the ' + season + ' season';
      b.setAttribute('aria-label', 'Make a collector card of the ' + season + ' season');
      b.addEventListener('click', function () { seasonCardOpen(season, b); });
      line.appendChild(b);
    }
    th.appendChild(line);
    band.appendChild(th);
    return band;
  }

  function renderTable(rs, groups) {
    var out = $('ath-table');
    out.textContent = '';
    if (!rs.length) { out.appendChild(text('p', 'records-status', 'No results for these filters.')); return; }
    // personal and season bests per event, and for a throw per weight
    var pbs = {}, sbs = {};
    byWeight(rs).forEach(function (g) {
      var c = countable(g.results);
      pbs[g.name] = best(c);
      var seasons = {};
      c.forEach(function (r) { (seasons[r.season] = seasons[r.season] || []).push(r); });
      Object.keys(seasons).forEach(function (s) { sbs[g.name + '|' + s] = best(seasons[s]); });
    });

    var how = text('p', 'ath-sorted', 'Sorted by ' + sorts.map(sortWords).join(', then ') + '. ');
    if (sorts.length > 1 || sorts[0].key !== 'Date' || sorts[0].dir !== -1) {
      var reset = text('button', 'ath-sorted__reset', 'Reset sort');
      reset.type = 'button';
      reset.addEventListener('click', function () { sorts = DEFAULT_SORT.slice(); render(); });
      how.appendChild(reset);
    }
    out.appendChild(how);
    var wrap = text('div', 'table-wrap');
    var table = text('table', 'schedule ath-table');
    table.appendChild(text('caption', 'visually-hidden', 'All results for ' + athlete.name));
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    // each heading sorts the table; the arrow shows the column and direction in use
    ['Date', 'Event', 'Result', 'Wind', 'Place', 'Age group', 'Meeting', 'Representing'].forEach(function (h) {
      var th = text('th');
      th.setAttribute('scope', 'col');
      var at = -1;
      sorts.forEach(function (x, i) { if (x.key === h) { at = i; } });
      var on = at !== -1, dir = on ? sorts[at].dir : 0;
      if (at === 0) { th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending'); }
      var b = text('button', 'ath-sort' + (on ? ' is-active' : ''), h);
      b.type = 'button';
      b.appendChild(text('span', 'ath-sort__arrow', on ? (dir > 0 ? '▲' : '▼') : '↕'));
      if (on && sorts.length > 1) { b.appendChild(text('span', 'ath-sort__n', String(at + 1))); }
      b.title = at === 0 ? 'Reverse the ' + h.toLowerCase() + ' order' : 'Sort by ' + h.toLowerCase() + ' first';
      b.addEventListener('click', function () {
        if (at === 0) { sorts[0] = { key: h, dir: -dir }; }
        else {
          sorts = sorts.filter(function (x) { return x.key !== h; });
          sorts.unshift({ key: h, dir: SORT_FIRST[h] || 1 });
          sorts = sorts.slice(0, MAX_SORTS);
        }
        render();
      });
      th.appendChild(b);
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    var newestFirst = function (a, b) { return order(a, b); };
    if ($('ath-group').value === 'season') {
      // a band per season, newest season first, its results in the table's sort order.
      // A long history (over FOLD_OVER results shown) opens with the two latest seasons
      // and the older ones folded under their bands, each a tap to open: the filters
      // narrow the list, they aren't needed just to make it readable.
      var seasonsHere = bySeasonOf(rs);
      var fold = rs.length > FOLD_OVER && seasonsHere.length > 2;
      seasonsHere.forEach(function (s, i) {
        var body = document.createElement('tbody');
        body.className = 'ath-season-group';
        var pbsIn = s.results.filter(isNewPb).length;
        var band = seasonBand(s.season, 8, 'track', [
          s.results.length + ' result' + (s.results.length === 1 ? '' : 's'),
          pbsIn ? pbsIn + ' new personal best' + (pbsIn === 1 ? '' : 's') : ''
        ]);
        body.appendChild(band);
        if (fold && i >= 2 && !seasonsOpen[s.season]) {
          body.classList.add('is-folded');
          var more = text('button', 'ath-only__all ath-season-band__open', 'Show ' + s.results.length + ' result' +
            (s.results.length === 1 ? '' : 's'));
          more.type = 'button';
          more.setAttribute('aria-expanded', 'false');
          more.addEventListener('click', function () {
            seasonsOpen[s.season] = true;
            body.classList.remove('is-folded');
            more.remove();
          });
          band.querySelector('.ath-season-band__line').appendChild(more);
        }
        s.results.slice().sort(newestFirst).forEach(function (r) { body.appendChild(row(r, pbs, sbs)); });
        table.appendChild(body);
      });
      wrap.appendChild(table);
      out.appendChild(wrap);
      return;
    }
    if ($('ath-group').value === 'event') {
      // a band per event, in a meeting's running order, its results newest first
      groups.forEach(function (g) {
        var band = text('tr', 'schedule__band');
        // a throw has a personal best at each weight: "3kg 8.45m, 4kg 7.10m"
        var bests = byWeight(g.results).map(function (w) { return pbs[w.name]; }).filter(Boolean);
        var pbWords = !bests.length ? '' : isThrow(bests[0])
          ? ' · personal best' + (bests.length > 1 ? 's ' : ' ') + bests.map(function (b) {
              return (weightOf(b) || 'weight not recorded') + ' ' + markText(b);
            }).join(', ')
          : ' · personal best ' + markText(bests[0]);
        var bth = text('th', null, g.name + ' · ' + g.results.length + ' result' +
                                   (g.results.length === 1 ? '' : 's') + pbWords);
        bth.setAttribute('scope', 'colgroup');
        bth.colSpan = 8;
        band.appendChild(bth);
        tbody.appendChild(band);
        g.results.slice().sort(newestFirst).forEach(function (r) { tbody.appendChild(row(r, pbs, sbs)); });
      });
    } else {
      rs.slice().sort(newestFirst).forEach(function (r) { tbody.appendChild(row(r, pbs, sbs)); });
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    out.appendChild(wrap);
  }

  // A result typed in by hand carries its id (`hand`) only for a club administrator (the
  // API takes it off for anyone else): a pencil opens it on the hand-entered results page.
  function handPencil(r) {
    if (!r.hand) { return null; }
    var a = text('a', 'ath-hand-edit');
    a.href = '/admin/hand-results/?edit=' + encodeURIComponent(r.hand);
    a.title = 'Edit this hand-entered result';
    a.setAttribute('aria-label', 'Edit this hand-entered result (' + r.hand + ')');
    a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4L19 9l-4-4L4 16z"/>' +
      '<path d="M13 7l4 4"/></svg>';
    return a;
  }

  function row(r, pbs, sbs) {
      var tr = document.createElement('tr');
      // dd/mm/yyyy in the table; the full date is kept for screen readers and on hover
      var p = r.date.split('-');
      var when = text('th', 'records-date', p[2] + '/' + p[1] + '/' + p[0]);
      when.title = longDate(r.date);
      when.setAttribute('scope', 'row');
      tr.appendChild(when);
      var cells = [
        ['Event', r.event, null],   // with its multi-event, if any, added below
        ['Result', null, 'records-perf'],
        ['Wind', typeof r.wind === 'number' ? (r.wind > 0 ? '+' : '') + r.wind.toFixed(1) : '–', 'champs-num'],
        ['Place', r.place ? ordinal(r.place) + (r.of ? ' of ' + r.of : '') : '–', 'champs-num'],
        ['Age group', groupShort(r) || '–', 'champs-num'],
        ['Meeting', r.meeting, null],
        ['Representing', r.unattached ? 'Unattached' : r.club ? 'North Canterbury' : r.team, null]
      ];
      cells.forEach(function (c) {
        var td = text('td', c[2], c[1]);
        td.setAttribute('data-label', c[0]);
        if (c[0] === 'Event' && isThrow(r)) {
          // the implement: as published, inferred from the grade, or not recorded
          var wt = text('span', 'ath-combined ath-implement' + (weightOf(r) ? '' : ' ath-implement--none'),
                        weightOf(r) ? weightOf(r) + (weightGuessed(r) ? ' (usual)' : '') : 'Weight not recorded');
          if (weightGuessed(r)) { wt.title = 'Not published by the meeting: the usual weight for the grade'; }
          td.appendChild(wt);
        }
        if (c[0] === 'Event' && r.combined) {
          // a pentathlon's 200m is still a 200m; say which multi-event it was part of
          td.appendChild(text('span', 'ath-combined', r.combined));
        }
        if (c[0] === 'Result') {
          var a = text('a', 'records-source', markText(r));
          a.href = r.source; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Official result';
          // the mark on the left, its share icon on the right
          var ml = text('div', 'ath-markline');
          ml.appendChild(a);
          var pen = handPencil(r);
          if (pen) { ml.appendChild(pen); }
          if (cardable(r)) { ml.appendChild(cardButton(r, cardKind(r, pbs, sbs))); }
          td.appendChild(ml);
          if (pbs[pbKey(r)] === r) { td.appendChild(text('span', 'champs-tag champs-tag--next ath-badge', 'Personal best')); }
          else if (isNewPb(r)) { td.appendChild(text('span', 'champs-tag champs-tag--next ath-badge ath-badge--newpb', 'New personal best')); }
          else if (sbs[pbKey(r) + '|' + r.season] === r) { td.appendChild(text('span', 'champs-tag ath-badge', 'Season best')); }
          if (qualified(r)) { td.appendChild(text('span', 'champs-tag ath-badge', 'Qualified')); }
          // the result that set a club record (or is proposed as one)
          var rc = recordChips[window.NCANRecordEntries ? NCANRecordEntries.key(r.date, r.event, r.source) : ''];
          if (rc) {
            var chip = text('span', 'champs-tag ath-badge ath-record ath-record--' + rc.state, rc.text);
            chip.title = rc.title;
            td.appendChild(chip);
          }
        }
        // every wind reading is a tag; one over +2.0 m/s is outlined, like the
        // wind-assisted points on the charts
        if (c[0] === 'Wind' && typeof r.wind === 'number') {
          td.textContent = '';
          var assisted = windy(r);
          var w = text('span', 'champs-tag ath-badge ath-wind' + (assisted ? ' ath-wind--assisted' : ''), windText(r.wind));
          w.title = assisted ? 'Wind-assisted: over +2.0 m/s, so not a legal result' : 'Wind-legal';
          var te = windEst(r);
          if (te && te.value !== r.value) { w.title += '. ' + estWords(r, te) + ' (a guide)'; }
          td.appendChild(w);
        }
        tr.appendChild(td);
      });
      return tr;
  }

  /* Cross country, road and trail -------------------------------------------
     Newest first, in a table of their own. No PBs or charts: courses differ.
     The grade is the out-of-stadia one (U10-U20 in two-year grades, then
     Senior and Masters by age on the day), with the race's own division. */
  // cross country and road distances in km: '3000m' -> '3 km', '2500m' -> '2.5 km'
  function inKm(name) {
    return name.replace(/(\d+)m\b/g, function (_, m) { return String(+(m / 1000).toFixed(3)) + ' km'; });
  }
  // the share icon for a cross country, road or relay result: an Event card of the race
  function oosCardButton(r, event) { return cardButton(r, 'result', { event: event }); }
  // Cross country and road's season filter: the seasons with races, newest first; shown
  // when there are two or more. An address for the tab can name one (#/sam-brown/xc/2025-26).
  function oosSetUp(list) {
    var sel = $('oos-season');
    if (!sel) { return; }
    var seasons = bySeasonOf(list).map(function (s) { return s.season; });
    seasons.forEach(function (season) {
      var o = text('option', null, season); o.value = season; sel.appendChild(o);
    });
    $('oos-filters').hidden = seasons.length < 2;
    sel.addEventListener('change', function () {
      seasonWant = sel.value; seasonMissed = '';
      drawOffTrack();
      if (tabNow === 'xc' && location.hash !== tabAddress() && window.history && history.replaceState) {
        history.replaceState(null, '', tabAddress());
      }
    });
    var start = here && here.section ? tabOf(here.section, here.view) : null;
    if (start && start[0] === 'xc' && here.season) {
      var has = seasons.indexOf(here.season) !== -1;
      sel.value = has ? here.season : '';
      seasonWant = here.season;
      seasonMissed = has ? '' : here.season;
    }
  }
  function drawOffTrack() {
    var all = athlete.xc || [], season = $('oos-season') ? $('oos-season').value : '';
    renderOffTrack(season ? all.filter(function (r) { return seasonKey(r) === season; }) : all);
    showFiltered();
  }
  function renderOffTrack(list) {
    var table = $('offtrack-table');
    Array.prototype.slice.call(table.tBodies).forEach(function (b) { b.remove(); });
    $('out-of-stadia').hidden = !(athlete.xc || list).length;
    if (list.length) { renderOffStats(list); }
    // a band per season, newest first; each season's races newest first
    bySeasonOf(list).forEach(function (s) {
      var body = document.createElement('tbody');
      body.className = 'ath-season-group';
      var wins = s.results.filter(function (r) { return r.place === 1; }).length;
      body.appendChild(seasonBand(s.season, 7, 'oos', [
        s.results.length + ' race' + (s.results.length === 1 ? '' : 's'),
        wins ? wins + ' win' + (wins === 1 ? '' : 's') : ''
      ]));
      table.appendChild(body);
      s.results.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
      .forEach(function (r) { body.appendChild(offTrackRow(r)); });
    });
  }
  // a race's row: date, race, time, place, grade, meeting, who for
  function offTrackRow(r) {
    var tr = document.createElement('tr');
    var p = r.date.split('-');
    var when = text('th', 'records-date', p[2] + '/' + p[1] + '/' + p[0]);
    when.title = longDate(r.date);
    when.setAttribute('scope', 'row');
    tr.appendChild(when);
    var leg = r.relay;
    // a track relay (4x100m, sprint medley): the team's time and place, in the race's grade
    var trackLeg = !!(leg && r.oos === 'Track');
    var race = trackLeg ? r.event + ', leg ' + leg.leg + (leg.legs ? ' of ' + leg.legs : '')
             : leg ? 'Relay, leg ' + leg.leg + (leg.legs ? ' of ' + leg.legs : '') +
                     (/\d+m$/.test(r.event) ? ' (' + inKm(r.event.match(/(\d+m)$/)[1]) + ')' : '')
                   : inKm(r.event.replace(/^(Cross country|Road) /, ''));
    var cells = [
      ['Race', null, null],
      ['Time', null, 'records-perf'],
      ['Place', r.place ? ordinal(r.place) + (r.of ? ' of ' + r.of : '') + (leg ? ' (team)' : '') : '–', 'champs-num'],
      ['Grade', r.oos_grade || '–', 'champs-num'],
      ['Meeting', r.meeting, null],
      ['Representing', (r.unattached ? 'Unattached' : r.club ? 'North Canterbury' : r.team) +
        (leg && leg.team_name ? ' (' + leg.team_name + ')' : ''), null]
    ];
    cells.forEach(function (c) {
      var td = text('td', c[2], c[1]);
      td.setAttribute('data-label', c[0]);
      if (c[0] === 'Race') {
        td.appendChild(text('span', null, race));
        // on Track and field's relays table, "Track" goes without saying
        var kind = trackLeg ? (r.division && r.division !== r.oos_grade ? r.division : '') : r.oos + (r.division ? ' · ' + r.division : '');
        if (kind) { td.appendChild(text('span', 'ath-combined', kind)); }
      }
      if (c[0] === 'Time') {
        var a = text('a', 'records-source', r.mark || '–');
        a.href = r.source; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Official result';
        if (window.NCANPbCard && r.mark) {
          // the time and its share icon never split across lines
          var keep = text('span', 'ath-nowrap');
          keep.appendChild(a);
          keep.appendChild(oosCardButton(r, trackLeg ? r.event : leg ? r.oos + ' relay' + (/\d+m$/.test(r.event) ? ' ' + inKm(r.event.match(/(\d+m)$/)[1]) : '') : r.oos + ' ' + race));
          td.appendChild(keep);
        } else { td.appendChild(a); }
        var hp = handPencil(r);
        if (hp) { td.appendChild(hp); }
        // a track relay's time is the team's: said once, under it
        if (trackLeg) { td.appendChild(text('span', 'ath-combined', 'Team time')); }
        else if (leg && leg.team_mark) { td.appendChild(text('span', 'ath-combined', 'Team ' + leg.team_mark)); }
      }
      tr.appendChild(td);
    });
    return tr;
  }

  /* Track relays: on Track and field, in a table of their own under its results. A
     leg's time is the team's, so they are never personal bests or charted. They go by
     the track filters (season, meeting day, team), and not in one event's view. */
  function isTrackRelay(r) { return !!(r.relay && r.oos === 'Track'); }
  function relaysShown() {
    var f = filters();
    return (athlete.trackRelays || []).filter(function (r) {
      if (f.season && seasonKey(r) !== f.season) { return false; }
      if (f.day && r.date !== f.day) { return false; }
      if (f.team === 'club' && !r.club) { return false; }
      if (f.team === 'rep' && r.club) { return false; }
      return true;
    });
  }
  function renderRelays() {
    var box = $('ath-relays'), table = $('relays-table');
    if (!box || !table) { return; }
    Array.prototype.slice.call(table.tBodies).forEach(function (b) { b.remove(); });
    var list = relaysShown();
    box.hidden = !list.length || !!onlyEvent();
    bySeasonOf(list).forEach(function (s) {
      var body = document.createElement('tbody');
      body.className = 'ath-season-group';
      body.appendChild(seasonBand(s.season, 7, 'relay', [
        s.results.length + ' leg' + (s.results.length === 1 ? '' : 's')
      ]));
      table.appendChild(body);
      s.results.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
      .forEach(function (r) { body.appendChild(offTrackRow(r)); });
    });
  }

  /* Everything ----------------------------------------------------------- */

  function render() {
    var rs = shown();
    var groups = byEvent(rs);
    var f = filters();
    $('ath-clear').disabled = !isFiltered(f);
    var only = onlyEvent(), line = $('ath-only');
    if (line) {
      line.hidden = !only;
      if (only) { $('ath-only-name').textContent = only; }
    }
    // one meeting day only: which, and the way back to its whole season
    var dayLine = $('ath-day');
    if (dayLine) {
      var meet = f.day && athlete.results.filter(function (r) { return r.date === f.day; })[0];
      dayLine.hidden = !meet;
      if (meet) { $('ath-day-name').textContent = (meet.meeting ? meet.meeting + ', ' : '') + longDate(meet.date); }
    }
    // the address says what is shown: the view, season or day, team, wind-legal and one
    // event (#/sam-brown/track/pbs/2025-26/long-jump), so a copied link shows the same
    if (tabsOn && tabNow === 'track' && location.hash !== tabAddress() && window.history && history.replaceState) {
      history.replaceState(null, '', tabAddress());
    }
    $('ath-status').textContent = rs.length === athlete.results.length
      ? ''
      : 'Showing ' + rs.length + ' of ' + athlete.results.length + ' results.';
    renderStats(rs);
    // personal bests per event, and for a throw per weight; the charts the same
    // when "a separate chart for each throwing weight" is ticked
    renderPbs(byWeight(rs));
    renderCharts(PER_WEIGHT ? byWeight(rs) : groups);
    renderTable(rs, groups);
    renderRelays();
    showFiltered();
  }

  // Chart options: the settings few people need, closed until opened; open or closed is
  // kept on this device. Hidden when none of them applies to this athlete.
  function optionsSetUp() {
    var box = $('ath-options');
    if (!box) { return; }
    box.hidden = !box.querySelector('.ath-check:not([hidden])');
    try { box.open = localStorage.getItem('ncan-athlete-options') === '1'; } catch (e) { /* closed */ }
    box.addEventListener('toggle', function () {
      try { localStorage.setItem('ncan-athlete-options', box.open ? '1' : '0'); } catch (e) { /* not kept */ }
    });
  }

  // only this event shown ('' for every event); quiet: set the chips, draw nothing
  var setChips = function () {};
  function showOnly(name, quiet) {
    eventsOff = {};
    if (name) { EVENT_NAMES.forEach(function (n) { if (n !== name) { eventsOff[n] = true; } }); }
    setChips();
    if (!quiet) { render(); }
  }
  // the event in an address, by its slug; one this athlete hasn't done is ignored
  function showOnlySlug(s, quiet) {
    var name = EVENT_NAMES.filter(function (n) { return eventSlug(n) === s; })[0];
    if (name) { showOnly(name, quiet); return true; }
    return false;
  }

  function setUp() {
    var seasons = {};
    athlete.results.forEach(function (r) { seasons[r.season] = 1; });
    Object.keys(seasons).sort().reverse().forEach(function (s) {
      var o = text('option', null, s); o.value = s; $('ath-season').appendChild(o);
    });
    if (!athlete.results.some(function (r) { return !r.club; })) {
      $('ath-team').disabled = true;
    }
    // a filter with only one choice is noise, for a new athlete above all: one season, or
    // only ever North Canterbury, hides it (the wind filter hides itself the same way).
    // With none left, the bar goes; the line under the tabs still offers Clear filters.
    $('ath-season').parentNode.hidden = Object.keys(seasons).length < 2;
    $('ath-team').parentNode.hidden = $('ath-team').disabled;
    $('ath-season').closest('.records-bar').hidden = $('ath-season').parentNode.hidden &&
      $('ath-team').parentNode.hidden && $('ath-wind').parentNode.hidden;

    var chips = $('ath-events');
    EVENT_NAMES = byEvent(athlete.results).map(function (g) { return g.name; });
    // one event: no chips to choose between
    chips.hidden = $('ath-events-label').hidden = EVENT_NAMES.length < 2;
    EVENT_NAMES.forEach(function (name) {
      var wrap = text('span', 'ath-chip');
      var b = text('button', 'cal-filter__chip');
      b.type = 'button';
      b.setAttribute('aria-pressed', 'true');
      b.appendChild(text('span', 'cal-filter__dot'));
      b.appendChild(document.createTextNode(name));
      b.addEventListener('click', function () {
        eventsOff[name] = !eventsOff[name];
        b.setAttribute('aria-pressed', eventsOff[name] ? 'false' : 'true');
        render();
      });
      wrap.appendChild(b);
      // Only: this event and no other (shown on hover or focus; always on a phone)
      if (EVENT_NAMES.length > 1) {
        b.title = 'Double-click to show only ' + name;
        b.addEventListener('dblclick', function () { showOnly(name); });
        var o = text('button', 'ath-chip__only', 'Only');
        o.type = 'button';
        o.setAttribute('aria-label', 'Show only ' + name);
        o.addEventListener('click', function () { showOnly(name); });
        wrap.appendChild(o);
      }
      chips.appendChild(wrap);
    });

    // one filter bar, at the top of Track and field, for personal bests, charts and results
    ['ath-team', 'ath-wind'].forEach(function (id) { $(id).addEventListener('change', render); });
    // another season: the meeting day picked (if any) goes too
    $('ath-season').addEventListener('change', function () {
      dayOnly = ''; seasonWant = $('ath-season').value; seasonMissed = ''; render();
    });
    if ($('ath-day-all')) { $('ath-day-all').addEventListener('click', function () { dayOnly = ''; render(); }); }

    setChips = function () {
      Array.prototype.forEach.call(chips.querySelectorAll('.cal-filter__chip'), function (b) {
        b.setAttribute('aria-pressed', eventsOff[b.textContent] ? 'false' : 'true');
      });
    };
    if ($('ath-only-all')) { $('ath-only-all').addEventListener('click', function () { showOnly(''); }); }
    // an address for Track and field (#/sam-brown/track/2025-26/long-jump): its filters
    var start = here && here.section ? tabOf(here.section, here.view) : null;
    if (start && start[0] === 'track') { setTrackFilters(here); }
    function clearAll() {
      $('ath-season').value = ''; $('ath-team').value = ''; $('ath-wind').checked = false;
      dayOnly = '';
      eventsOff = {};
      seasonWant = ''; seasonMissed = '';
      if ($('oos-season') && $('oos-season').value) { $('oos-season').value = ''; drawOffTrack(); }
      setChips();
      render();
    }
    clearFilters = clearAll;
    $('ath-clear').addEventListener('click', clearAll);

    // "Show seasons": the winter bands and season names (season-best rings always show)
    if (SEASONS) {
      $('ath-seasons-field').hidden = false;
      $('ath-seasons').checked = SEASONS_ON;
      $('ath-seasons').addEventListener('change', function () {
        SEASONS_ON = this.checked;
        try { localStorage.setItem('ncan-athlete-seasons', SEASONS_ON ? '1' : '0'); } catch (e) { /* not kept */ }
        render();
      });
      // "Hide empty months", on the page and in the enlarged chart: one setting, off by default
      $('ath-hidemonths-field').hidden = false;
      var hideBoxes = [$('ath-hidemonths'), $('ath-zoom-hidemonths')].filter(Boolean);
      hideBoxes.forEach(function (box) {
        box.checked = HIDE_EMPTY;
        box.addEventListener('change', function () {
          HIDE_EMPTY = this.checked;
          hideBoxes.forEach(function (b) { b.checked = HIDE_EMPTY; });
          try { localStorage.setItem('ncan-athlete-hide-months', HIDE_EMPTY ? '1' : '0'); } catch (e) { /* not kept */ }
          render();
          if ($('ath-zoom') && $('ath-zoom').open && zoom.group) { zoomDraw(); }
        });
      });
    }
    // the enlarged chart's copies of the page's settings: a change there is made on the
    // page (kept and redrawn as usual), then the enlarged chart is drawn again
    ZOOM_CHECKS.forEach(function (c) {
      var box = $(c[1]);
      if (!box) { return; }
      box.addEventListener('change', function () {
        $(c[0]).checked = box.checked;
        $(c[0]).dispatchEvent(new Event('change'));
        if ($('ath-zoom').open && zoom.group) {
          // the page's filters may have changed what this chart holds
          var slug = zoom.slug;
          zoom.group = CHART.groups.filter(function (x) { return SEASONS.slug(x.name) === slug; })[0] ||
                       { name: zoom.group.name, results: [] };
          zoomDraw();
        }
      });
    });
    // help tips: shown on hover and focus by the stylesheet; a tap or click keeps one open
    Array.prototype.forEach.call(document.querySelectorAll('.help-tip__btn'), function (b) {
      b.addEventListener('click', function () {
        var open = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
        b.parentNode.classList.toggle('is-open', open);
      });
      b.addEventListener('blur', function () {
        b.setAttribute('aria-expanded', 'false');
        b.parentNode.classList.remove('is-open');
      });
    });

    // grouping is a viewing preference, kept on this device when it can be. By season is
    // the default; the key is new with it, so a choice kept from before starts by season
    try {
      var saved = localStorage.getItem('ncan-athlete-grouping');
      if (saved === 'event' || saved === 'date' || saved === 'season') { $('ath-group').value = saved; }
    } catch (e) { /* private mode or blocked storage: start from the default */ }
    $('ath-group').addEventListener('change', function () {
      try { localStorage.setItem('ncan-athlete-grouping', $('ath-group').value); } catch (e) { /* not kept */ }
      render();
    });
  }

  // A meeting day's results on the page: Track and field filtered to that day, every
  // event (#/sam-brown/track/2025-11-07); a race: Cross country and road, its season
  function openDay(r) {
    if (r.oos && !isTrackRelay(r)) { setOosSeason(seasonKey(r)); showTab('xc', '', true); return; }
    eventsOff = {};
    setChips();
    setTrackFilters({ day: r.date, season: seasonKey(r) });
    render();
    showTab('track', 'results', true);
  }

  // The meetings this athlete's results come from, like results-sources.html but
  // for one athlete: every result, whatever the filters above show.
  function renderSources() {
    var meets = {}, order = [];
    (athlete.everything || []).concat(athlete.offTrack || []).forEach(function (r) {
      var m = /^(https?:\/\/[^/]+\/meets\/\d+)\//.exec(r.source || '');
      var key = m ? m[1] : 'hand:' + r.meeting;
      if (!meets[key]) {
        meets[key] = { name: r.meeting, type: r.type, link: m ? m[1] : r.source, live: !!m, results: [] };
        order.push(key);
      }
      meets[key].results.push(r);
    });
    var list = order.map(function (k) {
      var m = meets[k];
      m.results.sort(function (a, b) { return cmp(a.date, b.date) || eventRank(a.event) - eventRank(b.event); });
      m.first = m.results[0].date; m.last = m.results[m.results.length - 1].date;
      m.season = m.results[0].season;
      return m;
    }).sort(function (a, b) { return cmp(b.first, a.first) || cmp(a.name, b.name); });
    var out = $('ath-sources-list');
    out.textContent = '';
    var seasons = [];
    list.forEach(function (m) { if (seasons.indexOf(m.season) === -1) { seasons.push(m.season); } });
    seasons.forEach(function (season) {
      var group = text('div', 'records-grade');
      group.appendChild(text('h3', 'records-grade__head', season + ' season'));
      list.filter(function (m) { return m.season === season; }).forEach(function (m) {
        var block = text('details', 'champs-day src-meeting');
        var head = text('summary', 'champs-day__head');
        var title = text('h4', 'champs-day__title src-meeting__title', m.name);
        if (!m.live) {
          // a meeting entered manually from its published results, not from AthleticLIVE
          var hand = text('span', 'ath-manual', '✍️');
          hand.title = 'Entered manually from the published results';
          hand.setAttribute('role', 'img');
          hand.setAttribute('aria-label', 'Entered manually');
          title.appendChild(hand);
        }
        head.appendChild(title);
        var when = m.first === m.last ? longDate(m.first) : longDate(m.first) + ' – ' + longDate(m.last);
        head.appendChild(text('span', 'champs-day__count', when + (m.type ? ' · ' + m.type : '')));
        head.appendChild(text('span', 'champs-tag champs-tag--next ath-badge',
          m.results.length + ' result' + (m.results.length === 1 ? '' : 's')));
        block.appendChild(head);
        var body = text('div', 'champs-day__body src-meeting__body');
        var link = text('a', 'records-source', m.live ? 'Meeting on AthleticLIVE' : 'Published results');
        link.href = m.link; link.target = '_blank'; link.rel = 'noopener';
        var p = text('p', 'src-meeting__link');
        // the day's results here, with the page's filters (the first day of a longer meeting)
        var day = text('button', 'ath-only__all', 'See these results here');
        day.type = 'button';
        day.addEventListener('click', function () { openDay(m.results[0]); window.scrollTo(0, 0); });
        p.appendChild(day);
        p.appendChild(document.createTextNode(' · '));
        p.appendChild(link);
        // the meeting's other links (an organiser's PDF, a photo finish, a livestream), if any
        var also = window.NCANMeetingLinks ? NCANMeetingLinks.forMeeting(athlete.meeting_links, m.link) : [];
        also.forEach(function (l, i) {
          p.appendChild(document.createTextNode(i ? ' · ' : ' · Also: '));
          var x = text('a', 'records-source', l.label);
          x.href = l.url; x.target = '_blank'; x.rel = 'noopener';
          p.appendChild(x);
        });
        body.appendChild(p);
        var ul = text('ul', 'src-results');
        m.results.forEach(function (r) {
          var li = text('li');
          li.appendChild(text('span', 'src-results__event', r.event));
          var a = text('a', 'records-source', markText(r));
          a.href = r.source; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Official result';
          li.appendChild(a);
          var bits = [];
          if (r.place) { bits.push(ordinal(r.place) + (r.of ? ' of ' + r.of : '')); }
          if (!r.club) { bits.push(r.team); } else if (r.unattached) { bits.push('Unattached'); }
          if (bits.length) { li.appendChild(text('span', 'src-results__meta', ' · ' + bits.join(' · '))); }
          if (isNewPb(r)) { li.appendChild(text('span', 'champs-tag champs-tag--next ath-badge ath-badge--newpb', 'New personal best')); }
          ul.appendChild(li);
        });
        body.appendChild(ul);
        block.appendChild(body);
        group.appendChild(block);
      });
      out.appendChild(group);
    });
    $('ath-sources').hidden = !list.length;
  }

  /* Tabs ------------------------------------------------------------------
     Overview, Track and field, Cross country and road, Seasons and Meetings, one at
     a time, each with its own address (#/sam-brown/track). Track and field shows
     Results, Personal bests or Charts (#/sam-brown/track/charts), Results first.
     The last tab chosen is kept on this device; when there are results from a
     meeting since this athlete's page was last opened here, it opens on Overview
     once, to show them. Addresses made before the tabs, for a section of one long
     page (#/sam-brown/out-of-stadia), lead to the tab that holds it now. */
  var TABS = ['overview', 'track', 'xc', 'parkrun', 'junior-parkrun', 'seasons', 'meetings'];
  var VIEWS = ['results', 'pbs', 'charts'];
  var VIEW_PART = { results: 'all-results', pbs: 'summary', charts: 'progress' };
  var OLD = { 'out-of-stadia': ['xc'], glance: ['track'], summary: ['track', 'pbs'],
    progress: ['track', 'charts'], 'all-results': ['track', 'results'], 'ath-sources': ['meetings'] };
  var tabNow = '', viewNow = 'results', tabsOn = null;
  function keep(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* not kept */ } }
  function kept(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  // [tab, view] for a section in an address, or null
  function tabOf(section, view) {
    if (OLD[section]) { return OLD[section]; }
    if (TABS.indexOf(section) !== -1) { return [section, VIEWS.indexOf(view) !== -1 ? view : '']; }
    return null;
  }
  function tabAddress() {
    var s = { id: current, tab: tabNow };
    if (tabNow === 'track') {
      var f = filters(), only = onlyEvent();
      s.view = viewNow; s.season = f.season; s.day = f.day; s.team = f.team; s.wind = f.wind;
      s.event = only ? eventSlug(only) : '';
      s.events = only ? [] : eventsShown();
    }
    if (tabNow === 'xc') { s.season = $('oos-season') ? $('oos-season').value : ''; }
    if (tabNow !== 'track' && SPORTS.indexOf(tabNow) !== -1) { s.view = viewNow; }
    return ADDRESS.build(s);
  }
  // Track and field's filters as an address sets them (p: what ADDRESS.parse read). The
  // address says them all, so a filter it leaves out is cleared; a season, day or event
  // this athlete has no results in is ignored. One event (long-jump) shows only it; the
  // events shown (events-100m+200m) switch the rest off; neither: every event on.
  function setTrackFilters(p) {
    if (!athlete || !athlete.results) { return; }
    var day = p.day && athlete.results.filter(function (r) { return r.date === p.day; })[0];
    dayOnly = day ? p.day : '';
    var season = day ? day.season : p.season;
    var has = Array.prototype.some.call($('ath-season').options, function (o) { return o.value && o.value === season; });
    $('ath-season').value = has ? season : '';
    seasonWant = season || '';
    seasonMissed = season && !has ? season : '';
    $('ath-team').value = p.team && !$('ath-team').disabled ? p.team : '';
    $('ath-wind').checked = !!p.wind && !$('ath-wind').parentNode.hidden;
    if (p.event && showOnlySlug(p.event, true)) { return; }
    // the events shown (events-100m+200m), when some were switched off; none named: all
    var named = (p.events || []).filter(function (e) { return EVENT_NAMES.some(function (n) { return eventSlug(n) === e; }); });
    eventsOff = {};
    if (named.length) {
      EVENT_NAMES.forEach(function (n) { if (named.indexOf(eventSlug(n)) === -1) { eventsOff[n] = true; } });
    }
    setChips();
  }
  // Cross country and road's season, as an address sets it
  function setOosSeason(season) {
    var sel = $('oos-season');
    if (!sel) { return; }
    var has = Array.prototype.some.call(sel.options, function (o) { return o.value && o.value === season; });
    sel.value = has ? season : '';
    seasonWant = season || '';
    seasonMissed = season && !has ? season : '';
    drawOffTrack();
  }
  /* The tab bar: Latest (overview), Results, Personal bests, Progress (charts), Seasons and
     Meetings, and under Results, Personal bests and Progress the sport they show (Track and field, Cross
     country and road, parkrun, junior parkrun: only those with results, and only when
     there's more than one). Inside, a tab is still the part shown (overview, track, xc,
     parkrun, junior-parkrun, seasons, meetings) and viewNow the view of a sport, so every
     address made before still opens what it did. */
  var SPORTS = ['track', 'xc', 'parkrun', 'junior-parkrun'];
  var sportNow = '';
  function sportsOn() { return SPORTS.filter(function (t) { return tabsOn && tabsOn[t]; }); }
  function navOn(nav) { return VIEWS.indexOf(nav) !== -1 ? sportsOn().length > 0 : !!(tabsOn && tabsOn[nav]); }
  // a tab of the bar picked: a view keeps the sport shown (else the last one, else the first)
  function pickNav(nav, chosen) {
    if (VIEWS.indexOf(nav) === -1) { showTab(nav, '', chosen); return; }
    var on = sportsOn();
    var sport = on.indexOf(tabNow) !== -1 ? tabNow : on.indexOf(sportNow) !== -1 ? sportNow : on[0];
    showTab(sport, nav, chosen);
  }
  function navTabs() { return Array.prototype.slice.call($('ath-tabs').querySelectorAll('[role="tab"]')); }
  // which tabs and sports there are, as the results come in (parkrun's come later)
  function navRefresh() {
    navTabs().forEach(function (b) { b.hidden = !navOn(b.dataset.nav); });
    Array.prototype.forEach.call($('ath-sports').querySelectorAll('[data-sport]'), function (b) {
      b.hidden = !tabsOn[b.dataset.sport];
    });
    $('ath-sports').hidden = SPORTS.indexOf(tabNow) === -1 || sportsOn().length < 2;
  }
  function tabsSetUp(available) {
    tabsOn = available;
    var tabs = navTabs();
    tabs.forEach(function (b) {
      b.addEventListener('click', function () { pickNav(b.dataset.nav, true); });
      // arrow keys move along the tabs, as a tab list does
      b.addEventListener('keydown', function (e) {
        var on = tabs.filter(function (x) { return !x.hidden; }), i = on.indexOf(b);
        var to = e.key === 'ArrowRight' ? on[(i + 1) % on.length] : e.key === 'ArrowLeft' ? on[(i - 1 + on.length) % on.length]
          : e.key === 'Home' ? on[0] : e.key === 'End' ? on[on.length - 1] : null;
        if (to) { e.preventDefault(); to.focus(); pickNav(to.dataset.nav, true); }
      });
    });
    Array.prototype.forEach.call($('ath-sports').querySelectorAll('[data-sport]'), function (b) {
      b.addEventListener('click', function () { showTab(b.dataset.sport, viewNow, true); });
    });
    // "Every race is under Results" (cross country's Personal bests and Charts)
    Array.prototype.forEach.call(document.querySelectorAll('[data-goto]'), function (b) {
      b.addEventListener('click', function () { pickNav(b.dataset.goto, true); });
    });
    // the line under the tabs: Clear filters, whichever tab it's on
    if ($('ath-filtered-clear')) {
      $('ath-filtered-clear').addEventListener('click', function () {
        clearFilters();          // Track and field's (when it has results)
        seasonWant = ''; seasonMissed = '';
        if ($('oos-season') && $('oos-season').value) { $('oos-season').value = ''; drawOffTrack(); }
        showFiltered();
      });
    }
    navRefresh();
    $('ath-tabs').hidden = false;
    // the bar stays just under the site header, however tall that is
    var stick = function () {
      var h = $('site-header');
      if (h) { document.documentElement.style.setProperty('--ath-tabs-top', h.offsetHeight + 'px'); }
    };
    stick();
    window.addEventListener('resize', stick);
  }
  // chosen: by a click (a new step in the history, and kept as the tab to open next time)
  // The shared season, for the sport about to show: set its season list to the season
  // chosen when it has results in it, else all seasons (and say so: seasonMissed)
  function syncSeason(tab) {
    var sel = tab === 'track' ? $('ath-season') : tab === 'xc' ? $('oos-season') : null;
    if (!sel || !athlete || !athlete.results) { return; }
    var has = !seasonWant || Array.prototype.some.call(sel.options, function (o) { return o.value && o.value === seasonWant; });
    var want = has ? seasonWant : '';
    seasonMissed = has ? '' : seasonWant;
    if (sel.value === want) { return; }
    sel.value = want;
    if (tab === 'track') { dayOnly = ''; render(); } else { drawOffTrack(); }
  }
  // The line under the tabs that says what's filtered (athlete-filtered.js)
  function showFiltered() {
    var box = $('ath-filtered'), FILTERED = window.NCANAthleteFiltered;
    if (!box || !FILTERED || !athlete || !athlete.results) { return; }
    var meet = dayOnly && athlete.results.filter(function (r) { return r.date === dayOnly; })[0];
    var only = onlyEvent();
    var off = only ? 0 : EVENT_NAMES.filter(function (n) { return eventsOff[n]; }).length;
    var shownSeason = tabNow === 'xc' ? ($('oos-season') ? $('oos-season').value : '') : $('ath-season').value;
    var said = FILTERED.line({
      tab: tabNow, season: seasonWant, shownSeason: shownSeason, missed: seasonMissed,
      first: String((window.NCAN && NCAN.athlete && NCAN.athlete.name) || '').split(/\s+/)[0],
      dayWords: meet ? (meet.meeting ? meet.meeting + ', ' : '') + longDate(meet.date) : '',
      team: $('ath-team').value, wind: $('ath-wind').checked, only: only, eventsOff: off
    });
    box.hidden = !said;
    $('ath-filtered-words').textContent = said ? said.text : '';
    $('ath-filtered-clear').hidden = !(said && said.clear);
  }

  function showTab(tab, view, chosen) {
    if (!tabsOn) { return; }
    if (!tabsOn[tab]) { tab = 'overview'; }
    var sport = SPORTS.indexOf(tab) !== -1;
    if (sport && VIEWS.indexOf(view) !== -1) { viewNow = view; }
    // another part of the page, not just another view or sport
    var moved = sport !== (SPORTS.indexOf(tabNow) !== -1) || (!sport && tab !== tabNow);
    tabNow = tab;
    if (sport) { sportNow = tab; }
    syncSeason(tab);
    Array.prototype.forEach.call(document.querySelectorAll('.ath-panel'), function (p) {
      p.classList.toggle('is-off', p.dataset.tab !== tab);
    });
    var panel = document.querySelector('.ath-panel[data-tab="' + tab + '"]');
    navTabs().forEach(function (b) {
      var on = b.dataset.nav === (sport ? viewNow : tab);
      if (on && panel) { b.setAttribute('aria-controls', panel.id); }
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      var list = b.parentNode;
      if (on && list.scrollWidth > list.clientWidth) {     // a phone: the chosen tab in view
        list.scrollLeft = Math.max(0, b.offsetLeft - 16);
      }
    });
    // the sport switch: under a view, when there's more than one sport
    $('ath-sports').hidden = !sport || sportsOn().length < 2;
    Array.prototype.forEach.call($('ath-sports').querySelectorAll('[data-sport]'), function (b) {
      b.setAttribute('aria-pressed', b.dataset.sport === tab ? 'true' : 'false');
    });
    Object.keys(VIEW_PART).forEach(function (v) { $(VIEW_PART[v]).classList.toggle('is-off', v !== viewNow); });
    // Track and field's totals and places go with its Results; the other sports' panels
    // show the parts for the view (CSS, by data-view)
    if ($('glance')) { $('glance').classList.toggle('is-off', viewNow !== 'results'); }
    ['out-of-stadia', 'parkrun', 'junior-parkrun'].forEach(function (id) {
      if ($(id)) { $(id).setAttribute('data-view', viewNow); }
    });
    Array.prototype.forEach.call($('ath-views').querySelectorAll('[data-view]'), function (b) {
      b.setAttribute('aria-pressed', b.dataset.view === viewNow ? 'true' : 'false');
    });
    showFiltered();
    var address = tabAddress();
    if (location.hash !== address && window.history && history.replaceState) {
      if (chosen) { history.pushState(null, '', address); } else { history.replaceState(null, '', address); }
    }
    if (chosen) {
      keep('ncan-athlete-tab', tab);
      // another tab, scrolled down past the tabs: back up to its top. Results, Personal
      // bests or Charts stays where it is, the switch under the pointer.
      var top = $('tabs-top').getBoundingClientRect().top;
      if (moved && top < 0) { window.scrollBy(0, top - ($('site-header') ? $('site-header').offsetHeight : 0)); }
    }
  }
  // the tab to open with: the one in the address; Overview once when there are new
  // results since the page was last opened on this device; else the last one chosen
  function firstTab(section, view) {
    var t = section ? tabOf(section, view) : null;
    var latest = latestResult(), seen = {};
    try { seen = JSON.parse(kept('ncan-athlete-seen') || '{}') || {}; } catch (e) { seen = {}; }
    var fresh = !!(latest && seen[current] && seen[current] < latest.date);
    if (latest && seen[current] !== latest.date) {
      delete seen[current];
      seen[current] = latest.date;
      var names = Object.keys(seen);
      if (names.length > 100) { delete seen[names[0]]; }    // the longest unseen goes: kept small
      keep('ncan-athlete-seen', JSON.stringify(seen));
    }
    if (t) { return t; }
    if (fresh) { return ['overview']; }
    var last = kept('ncan-athlete-tab');
    // parkrun loads after the rest: Overview until it has, then that tab (the third item)
    return [tabsOn && tabsOn[last] ? last : 'overview', '', PARKRUN.indexOf(last) !== -1 ? last : ''];
  }
  function startTabs(section, view) {
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    tabsSetUp({ overview: all.length > 0, track: (athlete.everything || []).length + (athlete.trackRelays || []).length > 0,
      xc: (athlete.xc || []).length > 0, seasons: all.length > 0, meetings: !$('ath-sources').hidden });
    renderOverview();
    renderSeasons();
    var first = firstTab(section, view);
    showTab(first[0], first[1] || '', false);
    parkrunTab(first[2] || (PARKRUN.indexOf(section) !== -1 ? section : ''), here);
    cardFromAddress(here);
  }
  // an address with a season's card open (#/sam-brown/seasons/2025-26/card): open it, for a
  // season the athlete has results in (season-card.js says which parts are over yet)
  function cardFromAddress(p) {
    if (p && p.card && p.section === 'track' && p.view === 'pbs' && p.event) { return pbCardFromAddress(p); }
    if (!p || !p.card || !p.season || p.section !== 'seasons' || !athlete) { return; }
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    if (!all.some(function (r) { return seasonKey(r) === p.season; })) { return; }
    var d = $('sc');
    if (d && d.open) { return; }
    seasonCardOpen(p.season, null);
  }
  /* An event's PB card from the address (#/sam-brown/track/pbs/long-jump/card): opened
     only for the people the results service lets share for this athlete (the athlete,
     their family and admins, while the club hasn't paused sharing: can_share). Anyone
     else sees Personal bests as usual, and the address loses its /card. The card is
     the one the PB's own Share card button opens. */
  function pbCardFromAddress(p) {
    var d = $('ath-card');
    if (d && d.open) { return; }
    // the event must be the one Personal bests now shows (an event the athlete hasn't
    // done leaves them all showing, and opens nothing)
    var only = onlyEvent();
    var btn = NCAN.athlete && NCAN.athlete.can_share && only && eventSlug(only) === p.event &&
              $('ath-pbs').querySelector('.ath-pb .ath-pb-share');
    if (!btn) {
      if (window.history && history.replaceState) { history.replaceState(null, '', tabAddress()); }
      return;
    }
    btn.click();
    if (window.history && history.replaceState) {
      history.replaceState(null, '', ADDRESS.build({ id: current, tab: 'track', view: 'pbs', event: p.event, card: true }));
    }
    // closed: back to the PBs' own address
    d.addEventListener('close', function back() {
      d.removeEventListener('close', back);
      if (/\/card$/.test(location.hash) && window.history && history.replaceState) { history.replaceState(null, '', tabAddress()); }
    });
  }

  /* parkrun (parkrun.js): a parkrun tab and a junior parkrun tab, each only when the family
     has asked for the results and there are some of that kind. An address or a remembered
     tab that wanted one (wanted: its name) opens it once they've loaded. */
  var PARKRUN = ['parkrun', 'junior-parkrun'];
  function parkrunTab(wanted, asked) {
    if (!window.NCANParkrun) { return; }
    // after each drawing, an update too: the tabs with results
    document.addEventListener('ncan:parkrun', function (e) {
      var has = { parkrun: e.detail.fives > 0, 'junior-parkrun': e.detail.juniors > 0 };
      PARKRUN.forEach(function (tab) {
        tabsOn[tab] = has[tab];
        $(tab).hidden = !has[tab];
      });
      navRefresh();
      if (PARKRUN.indexOf(tabNow) !== -1 && !has[tabNow]) { showTab(has.parkrun ? 'parkrun' : 'junior-parkrun', '', false); }
    });
    NCAN.get('/athletes/' + current + '/parkrun').then(function (d) {
      if (!d || !(d.results || []).length) { return; }
      NCANParkrun.render(d, athlete.name, current);
      // the enlarged chart in the address: #/sam-brown/parkrun/chart/parkrun-5-km/2025
      NCANParkrun.onZoom = function (z) {
        if (PARKRUN.indexOf(tabNow) === -1 || !window.history || !history.replaceState) { return; }
        var to = z ? ADDRESS.buildParkrunChart({ id: current, tab: tabNow, chart: z.chart, year: z.year,
                                                 range: z.range, from: z.from, to: z.to }) : tabAddress();
        if (location.hash !== to) { history.replaceState(null, '', to); }
      };
      var p = asked || ADDRESS.parse(location.hash) || {};
      var want = wanted || (PARKRUN.indexOf(p.section) !== -1 ? p.section : '');
      if (want && tabsOn[want]) {
        showTab(want, p.section === want ? p.view || '' : '', false);
        if (p.pchart && p.section === want) { parkrunChart(p); }
      }
    }, function () { /* none, or not theirs: no tab */ });
  }

  // an enlarged parkrun chart as the address says; one this page hasn't got: the tab
  function parkrunChart(p) {
    if (!window.NCANParkrun || !NCANParkrun.openChart) { return; }
    if (!NCANParkrun.openChart({ chart: p.pchart, year: p.year, range: p.range, from: p.from, to: p.to }) &&
        window.history && history.replaceState) {
      history.replaceState(null, '', tabAddress());
    }
  }

  /* Overview ---------------------------------------------------------------- */

  function latestResult() {
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    return all.reduce(function (a, r) { return !a || r.date > a.date ? r : a; }, null);
  }
  // the season's best legal mark so far in its event (and weight), when it isn't a PB
  function seasonBestSoFar(r) {
    if (r.oos || typeof r.value !== 'number' || windy(r) || isNewPb(r)) { return false; }
    var same = countable(athlete.everything || []).filter(function (q) {
      return pbKey(q) === pbKey(r) && seasonKey(q) === seasonKey(r) && q.date <= r.date && !windy(q);
    });
    return same.length > 1 && best(same) === r;
  }
  function todayIso() { return isoOf(new Date()); }
  function thisSeason() { return SEASONS ? SEASONS.seasonOf(todayIso()) : ''; }
  function seasonName(season) { return season; }
  // "6 meetings · 14 events · 3 new PBs · 4 cross country and road races"
  function seasonCounts(season) {
    var inIt = function (r) { return seasonKey(r) === season; };
    var track = (athlete.everything || []).filter(inIt), races = (athlete.offTrack || []).filter(inIt);
    var meets = {};
    track.concat(races).forEach(function (r) { meets[r.date + r.meeting] = 1; });
    var n = function (k, one, more) { return k ? k + ' ' + (k === 1 ? one : more) : ''; };
    return [n(Object.keys(meets).length, 'meeting', 'meetings'), n(byEvent(track).length, 'event', 'events'),
      n(newPb.filter(inIt).length, 'new PB', 'new PBs'), n(races.length, 'cross country and road race', 'cross country and road races')].filter(Boolean).join(' · ');
  }
  // the whole season over, with results in it: the Overview's and the Seasons tab's card
  function canCardWhole(season) {
    var inIt = function (r) { return seasonKey(r) === season; };
    return !!(window.NCANSeasonCard && window.NCANSeasonCard.overviewCard(season, todayIso(),
      (athlete.everything || []).some(inIt), (athlete.offTrack || []).some(inIt)));
  }
  // the same gold Season card button as on the season bands (seasonBand)
  function seasonCardButton(season) {
    var b = text('button', 'ath-season-band__card ath-card-open');
    b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="3" width="14" height="18" rx="2"/>' +
      '<path d="M8 15h8M8 18h5M12 6.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z"/></svg>';
    b.appendChild(text('span', null, 'Season card'));
    b.title = 'Make a collector card of the ' + season + ' season';
    b.setAttribute('aria-label', 'Make a collector card of the ' + season + ' season');
    b.addEventListener('click', function () { seasonCardOpen(season, b); });
    return b;
  }
  function renderOverview() {
    var box = $('ov-latest');
    box.textContent = '';
    var last = latestResult();
    if (!last) { return; }
    $('overview').hidden = false;
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    var rows = all.filter(function (r) { return r.date === last.date && r.meeting === last.meeting; });
    box.appendChild(text('h2', 'ath-latest__title', 'Latest meeting'));
    box.appendChild(text('p', 'ath-latest__meta', last.meeting + ' · ' + longDate(last.date)));
    var list = text('ul', 'ath-latest__list');
    rows.forEach(function (r) {
      var li = text('li', 'ath-latest__row');
      var name = !r.oos ? eventLabel(r)
        : r.relay ? r.oos + ' relay, leg ' + r.relay.leg
        : r.oos + ' ' + inKm(r.event.replace(/^(Cross country|Road) /, ''));
      li.appendChild(text('span', 'ath-latest__event', name));
      var a = text('a', 'ath-latest__mark', (r.oos ? r.mark : markText(r)) || '–');
      a.href = r.source; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Official result';
      li.appendChild(a);
      li.appendChild(text('span', 'ath-latest__place', r.place ? ordinal(r.place) + (r.relay ? ' (team)' : '') : ''));
      var badge = r.oos ? '' : isNewPb(r) ? 'PB' : seasonBestSoFar(r) ? 'SB' : '';
      // PB or SB: a pill that says what it stands for on hover or tap (abbr-tips.js)
      li.appendChild(badge && window.NCANAbbr ? window.NCANAbbr.pill(badge, 'ath-latest__badge')
        : text('span', 'ath-latest__badge' + (badge ? '' : ' is-none'), badge));
      list.appendChild(li);
    });
    box.appendChild(list);
    var go = text('button', 'ath-latest__all', 'All results from this meeting');
    go.type = 'button';
    go.addEventListener('click', function () { openDay(last); });
    box.appendChild(go);

    // this season (or the latest one with results), and the latest season card
    var now = $('ov-season');
    now.textContent = '';
    var season = thisSeason(), said = seasonCounts(season);
    if (!said) { season = seasonKey(last); said = seasonCounts(season); }
    // say whether it's the season under way or the latest one with results
    var isCurrent = season === thisSeason();
    now.appendChild(text('p', 'ath-season-now__kicker' + (isCurrent ? ' ath-season-now__kicker--current' : ''),
      isCurrent ? 'Current season' : 'Most recent season' + (thisSeason() ? ' \u00b7 nothing yet in ' + seasonName(thisSeason()) : '')));
    now.appendChild(text('h3', 'ath-season-now__title', seasonName(season) + ' season'));
    now.appendChild(text('p', 'ath-season-now__line', said));
    // that season's results, with the season filter set to it (Track and field)
    if ((athlete.everything || []).some(function (r) { return seasonKey(r) === season; })) {
      var see = text('button', 'ath-only__all ath-season-now__see', 'See ' + season + ' results');
      see.type = 'button';
      see.addEventListener('click', function () {
        dayOnly = '';
        setTrackFilters({ season: season });
        render();
        showTab('track', 'results', true);
      });
      var seeLine = text('p', 'ath-season-now__more');
      seeLine.appendChild(see);
      now.appendChild(seeLine);
    }
    // the card of the season shown, once it's over (never another season's card here)
    if (canCardWhole(season)) {
      now.appendChild(seasonCardButton(season));
    }
    // more than one season: the way to all of them, on the Seasons tab
    var seasonsAll = bySeasonOf(all).length;
    if (seasonsAll > 1 && tabsOn && tabsOn.seasons) {
      var toSeasons = text('a', 'ath-season-now__all', 'All ' + seasonsAll + ' seasons');
      toSeasons.href = '#/' + current + '/seasons';
      toSeasons.addEventListener('click', function (e) {
        e.preventDefault();
        showTab('seasons', '', true);
        window.scrollTo(0, 0);
      });
      var p = text('p', 'ath-season-now__more');
      p.appendChild(toSeasons);
      now.appendChild(p);
    }

    // where else the athlete appears: only when they do
    var links = $('ov-links');
    links.textContent = '';
    if ((athlete.everything || []).some(function (r) { return /club champ|ncan champ|north canterbury champ/i.test(r.meeting); })) {
      var li = text('li');
      var a2 = text('a', null, 'Club championships');
      a2.href = '/club-champs/';
      li.appendChild(a2);
      li.appendChild(document.createTextNode(': the club’s championship results and placings'));
      links.appendChild(li);
    }
    renderRecords();
    // club records the athlete holds now (the API lists them: club_records), from an API
    // that doesn't list them all yet (club_record_entries): the Records block does then
    var held = athlete.club_record_entries ? [] : athlete.club_records || [];
    if (held.length) {
      var lr = text('li');
      var a3 = text('a', null, held.length === 1 ? 'A club record' : held.length + ' club records');
      a3.href = '/records/';
      lr.appendChild(a3);
      lr.appendChild(document.createTextNode(': ' + held.map(function (r) {
        return 'Grade ' + r.grade + ' ' + r.event + ' (' + r.performance + ')';
      }).join(', ')));
      links.appendChild(lr);
    }
    links.hidden = !links.children.length;
  }

  /* Club records ------------------------------------------------------------ */

  /* The club records the athlete holds, held before, and (for whoever the committee's
     setting allows) has had proposed: one entry for each run of their own records in an
     event, its best mark first and the earlier ones under it (record-entries.js). */
  function renderRecords() {
    var box = $('ov-records');
    if (!box) { return; }
    box.textContent = '';
    var entries = athlete.club_record_entries || [];
    box.hidden = !entries.length || !window.NCANRecordEntries;
    if (box.hidden) { return; }
    var R = NCANRecordEntries;
    var count = function (state) { return entries.filter(function (e) { return e.state === state; }).length; };
    box.appendChild(text('h3', 'ath-records__title', 'Club records'));
    box.appendChild(text('p', 'ath-records__meta', [
      count('current') ? count('current') + ' held now' : '',
      count('former') ? count('former') + ' held before' : '',
      count('proposed') ? count('proposed') + ' proposed' : '',
      count('wind') ? count('wind') + ' wind-assisted, not eligible' : ''].filter(Boolean).join(' \u00b7 ')));
    var table = text('table', 'ath-records__table');
    var head = text('tr');
    ['Event', 'Result', 'Wind', 'Set', 'Status'].forEach(function (h) {
      var th = text('th', null, h);
      th.scope = 'col';
      head.appendChild(th);
    });
    var thead = text('thead');
    thead.appendChild(head);
    table.appendChild(thead);
    var CHIP = { current: 'Club record', former: 'Former record', proposed: 'Proposed', wind: 'Not eligible' };
    var hasWind = function (m) { return m.wind !== null && m.wind !== undefined && m.wind !== '' && !isNaN(Number(m.wind)); };
    // wind-assisted: a following wind over +2.0 m/s, or ratified (or flagged) as wind-aided
    var windy = function (m) { return !!m.wind_aided || (hasWind(m) && Number(m.wind) > 2.0); };
    var markCell = function (m, joint) {
      var td = text('td', 'ath-records__mark');
      // the result itself (the wind has its own column); linked to the collected result's
      // official results, else to the record's evidence
      var shown = m.mark || m.performance;
      var href = (m.result && m.result.source) || m.evidence || '';
      var mark = href ? text('a', null, shown) : text('span', null, shown);
      if (href) {
        mark.href = href; mark.target = '_blank'; mark.rel = 'noopener';
        mark.title = m.result && m.result.source ? 'Official results' : 'Evidence';
      }
      td.appendChild(mark);
      if (joint) { td.appendChild(text('span', 'ath-records__joint', 'Joint')); }
      if (windy(m)) {
        var wa = text('span', 'ath-records__windy', 'Wind-assisted');
        wa.title = 'Wind-assisted: a following wind over +2.0 m/s';
        td.appendChild(wa);
      }
      return td;
    };
    var windCell = function (m) {
      var td = text('td', 'ath-records__wind');
      if (hasWind(m)) {
        var w = Number(m.wind);
        td.textContent = (w > 0 ? '+' : w < 0 ? '−' : '') + Math.abs(w).toFixed(1);
        td.title = 'Wind, m/s';
      }
      return td;
    };
    var setCell = function (m) {
      var td = text('td', 'ath-records__set');
      td.appendChild(text('span', null, m.date ? longDate(m.date) : ''));
      if (m.meeting) { td.appendChild(text('span', 'ath-records__sub', m.meeting)); }
      return td;
    };
    // newest first, by the date of each entry's best mark; on the same date a record before a proposal
    var STATE_ORDER = { current: 0, former: 1, proposed: 2, wind: 3 };
    var dateOf = function (e) { return (e.marks[0] && e.marks[0].date) || ''; };
    entries = entries.map(function (e, i) { return { e: e, i: i }; }).sort(function (a, b) {
      return dateOf(b.e) < dateOf(a.e) ? -1 : dateOf(b.e) > dateOf(a.e) ? 1
        : (STATE_ORDER[a.e.state] || 0) - (STATE_ORDER[b.e.state] || 0) || a.i - b.i;
    }).map(function (x) { return x.e; });
    entries.forEach(function (e) {
      var group = text('tbody', 'ath-records__group ath-records__group--' + e.state);
      var best = e.marks[0];
      var tr = text('tr', 'ath-records__row');
      var ev = text('th', 'ath-records__event');
      ev.scope = 'row';
      ev.appendChild(text('span', 'ath-records__name', e.event || ''));
      ev.appendChild(text('span', 'ath-records__sub', 'Grade ' + e.grade + ' ' + (e.gender || '')));
      tr.appendChild(ev);
      tr.appendChild(markCell(best, e.joint));
      tr.appendChild(windCell(best));
      tr.appendChild(setCell(best));
      var st = text('td', 'ath-records__status');
      st.appendChild(text('span', 'ath-records__chip ath-records__chip--' + e.state, CHIP[e.state] || ''));
      // the status line without its opening words: "since Nov 2024", "set 3 times, 2019-2024"
      var said = e.state === 'wind' ? R.windWords(e)
        : R.label(e).replace(/^Club record,? ?/, '').replace(/^Record proposed:? ?/, '');
      if (said) { st.appendChild(text('span', 'ath-records__sub', said.charAt(0).toUpperCase() + said.slice(1))); }
      tr.appendChild(st);
      group.appendChild(tr);
      // the athlete's earlier marks in this run of records, under it
      e.marks.slice(1).forEach(function (m) {
        var er = text('tr', 'ath-records__row ath-records__row--earlier');
        var lead = text('th', 'ath-records__event');
        lead.scope = 'row';
        lead.appendChild(text('span', 'ath-records__sub', 'Earlier result'));
        er.appendChild(lead);
        er.appendChild(markCell(m, false));
        er.appendChild(windCell(m));
        er.appendChild(setCell(m));
        var until = text('td', 'ath-records__status');
        if (m.until) { until.appendChild(text('span', 'ath-records__sub', 'Until ' + longDate(m.until))); }
        er.appendChild(until);
        group.appendChild(er);
      });
      table.appendChild(group);
    });
    box.appendChild(table);
  }

  /* Seasons ----------------------------------------------------------------- */

  /* A season tile's ways into its results: Track and field's Results, Personal bests
     and Charts with the season filter set to it, and the Cross country and road tab
     with its season filter set to it. Only the parts the athlete has results in that
     season. Each is an ordinary link to that address (#/sam-brown/track/pbs/2025-26),
     so it can be copied, shared or opened in a new tab; followed here, the page's
     address handler sets the filters and opens the tab. */
  function seasonBandId(season, part) { return 'ath-band-' + part + '-' + String(season).replace(/\W+/g, '-'); }
  function seasonLink(words, href) {
    var a = text('a', 'ath-season-tile__link', words);
    a.href = href;
    return a;
  }
  function seasonLinks(season) {
    var inIt = function (r) { return seasonKey(r) === season; };
    var hasTrack = (athlete.everything || []).concat(athlete.trackRelays || []).some(inIt) && tabsOn && tabsOn.track;
    var hasOos = (athlete.xc || []).some(inIt) && tabsOn && tabsOn.xc;
    if (!hasTrack && !hasOos) { return null; }
    var box = text('div', 'ath-season-tile__links');
    if (hasTrack) {
      var row = text('p', 'ath-season-tile__part');
      row.appendChild(text('span', 'ath-season-tile__what', 'Track & field'));
      [['results', 'Results'], ['pbs', 'Personal bests'], ['charts', 'Charts']].forEach(function (v) {
        row.appendChild(seasonLink(v[1], ADDRESS.build({ id: current, tab: 'track', view: v[0], season: season })));
      });
      box.appendChild(row);
    }
    if (hasOos) {
      var row2 = text('p', 'ath-season-tile__part');
      row2.appendChild(text('span', 'ath-season-tile__what', 'Cross country & road'));
      row2.appendChild(seasonLink('Results', ADDRESS.build({ id: current, tab: 'xc', season: season })));
      box.appendChild(row2);
    }
    return box;
  }

  function renderSeasons() {
    var list = $('seasons-list');
    list.textContent = '';
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    bySeasonOf(all).forEach(function (s) {
      var li = text('li', 'ath-season-tile');
      li.appendChild(text('h3', 'ath-season-tile__name', seasonName(s.season) + ' season'));
      li.appendChild(text('p', 'ath-season-tile__line', seasonCounts(s.season)));
      var links = seasonLinks(s.season);
      if (links) { li.appendChild(links); }
      var shared = seasonShares[s.season];
      if (shared) { li.classList.add('has-shared'); li.appendChild(sharedSeasonCard(s.season, shared)); }
      if (canCardWhole(s.season)) { li.appendChild(seasonCardButton(s.season)); }
      else { li.appendChild(text('p', 'ath-season-tile__wait', 'Its season card can be made once the season is over.')); }
      list.appendChild(li);
    });
    $('seasons').hidden = !all.length;
  }

  /* A season's card as it was shared, with its photo or clip (the committee's Q9):
     only when a public link to it is still working, and only for the people who may
     share (GET /v1/athletes/<address>/shares answers no one else). The newest such
     card of each season; the others keep the plain card drawn from the results. */
  var seasonShares = {};
  function loadSeasonShares() {
    if (!SEASONS || !SEASONS.sharedCards || !NCAN.athlete || !NCAN.athlete.slug) { return; }
    var slug = NCAN.athlete.slug;
    NCAN.get('/athletes/' + encodeURIComponent(slug) + '/shares').then(function (r) {
      if (!NCAN.athlete || NCAN.athlete.slug !== slug) { return; }
      seasonShares = SEASONS.sharedCards(r && r.shares);
      if (athlete) { renderSeasons(); }
    }, function () { /* not theirs to share (or signed out): the tab as it was */ });
  }
  document.addEventListener('ncan:shared', function (e) {
    if (e.detail && e.detail.view === 'season-card') { loadSeasonShares(); }
  });
  // the shared card's image, opening its public link (which plays the clip, if it has one)
  function sharedSeasonCard(season, s) {
    var fig = text('figure', 'ath-season-shared' + (s.clip ? ' has-clip' : ''));
    var a = text('a', 'ath-season-shared__link');
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener';
    var img = document.createElement('img');
    img.className = 'ath-season-shared__img';
    img.src = s.image;
    img.alt = 'The ' + seasonName(season) + ' season card, as shared' + (s.clip ? ', with a clip' : '');
    img.loading = 'lazy';
    img.decoding = 'async';
    if (s.width && s.height) { img.width = s.width; img.height = s.height; }
    a.appendChild(img);
    if (s.clip) {
      var play = text('span', 'ath-season-shared__play', '▶');
      play.setAttribute('aria-hidden', 'true');
      a.appendChild(play);
    }
    fig.appendChild(a);
    var cap = text('figcaption', 'ath-season-shared__cap',
      'Shared publicly' + (s.clip ? ', with a clip' : '') + (s.at ? ' on ' + longDate(String(s.at).slice(0, 10)) : '') + '. ');
    var open = text('a', '', 'Open the link');
    open.href = s.url;
    open.target = '_blank';
    open.rel = 'noopener';
    cap.appendChild(open);
    fig.appendChild(cap);
    return fig;
  }

  function describe() {
    var name = athlete.name;
    document.title = name + ' — North Canterbury Athletic Club';
    $('page-heading').textContent = name;
    $('crumb-name').textContent = name;
    var bits = [];
    var group = athlete.group || (athlete.grade ? 'Grade ' + athlete.grade : '');
    if (group) { bits.push(group + ' in ' + athlete.season); }
    var adult = group && !/^Grade /.test(group);   // women and men from U16
    bits.push(athlete.gender === 'girls' ? (adult ? 'Women' : 'Girls')
      : athlete.gender === 'boys' ? (adult ? 'Men' : 'Boys') : 'North Canterbury');
    $('ath-eyebrow').textContent = bits.join(' · ');
    $('ath-lede').textContent = latestLine();
    if (athlete.updated) { $('ath-updated').textContent = 'Last updated ' + longDate(athlete.updated) + '.'; }
  }

  // The heading's line about this athlete: their latest meeting (track and field,
  // cross country, road or relays), and how many new personal bests this season.
  //   "Latest: Twilight Meet, 22 November 2026 · 2 new PBs this season"
  function latestLine() {
    var all = (athlete.everything || []).concat(athlete.offTrack || []);
    if (!all.length) { return ''; }
    var last = all.reduce(function (a, r) { return !a || r.date > a.date ? r : a; }, null);
    var words = 'Latest: ' + last.meeting + ', ' + longDate(last.date);
    var season = SEASONS ? SEASONS.seasonOf(new Date().toISOString().slice(0, 10)) : '';
    var pbs = newPb.filter(function (r) { return seasonKey(r) === season; }).length;
    if (pbs) { words += ' · ' + pbs + ' new PB' + (pbs === 1 ? '' : 's') + ' this season'; }
    return words;
  }

  function missing(message) {
    $('ath-status').textContent = message;
    $('page-heading').textContent = 'Athlete not found';
    $('ath-lede').textContent = 'There is no page for this athlete that you can see. They may not have a result yet, ' +
      'their family may have asked for it to be removed, or it isn’t linked to your email address.';
    // nothing to show under the message: no empty Personal bests block either
    ['summary', 'progress', 'all-results'].forEach(function (id) { $(id).hidden = true; });
    document.querySelector('.ath-filters').hidden = true;
  }

  // Not signed in: a sign-in box, which brings them back to this page.
  function signedOut() {
    $('ath-status').textContent = '';
    ['progress', 'all-results'].forEach(function (id) { $(id).hidden = true; });
    document.querySelector('.ath-filters').hidden = true;
    NCAN.signIn($('ath-signin'));
  }

  var whoNow = NCAN.me();
  whoNow.then(function (who) { NCAN.account($('account'), who); }, function () { /* shown below */ });

  // The heading's place in My NCAN (app-nav.js): the breadcrumb's parent (My NCAN for
  // the athlete's family, Athletes for staff), the family's other athletes to switch
  // to (keeping the tab and what it shows), and this athlete kept for the header's Results
  function placeInMyNcan() {
    // app-nav.js is loaded deferred: it's there by the time the page has been read
    if (!window.NCANAppNav && document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', placeInMyNcan);
      return;
    }
    var nav = window.NCANAppNav;
    if (!nav) { return; }
    whoNow.then(function (who) {
      if (!who) { return; }
      var parent = nav.crumbParent(who, current);
      $('crumb-parent').textContent = parent.text;
      $('crumb-parent').href = parent.href;
      nav.remember(window, who, current);
      var others = nav.siblings(who, current);
      var box = $('ath-switch');
      box.textContent = '';
      box.hidden = !others.length;
      others.forEach(function (a) {
        var link = text('a', 'ath-switch__one', a.first);
        link.href = '/athlete/#/' + a.slug;
        link.title = a.name;
        if (a.current) { link.setAttribute('aria-current', 'page'); }
        // the same tab and view, and the filters: the season (shared by track and cross
        // country), Representing, wind-legal and one event. Ones the other athlete has no
        // results for are ignored there, and the page says so.
        else {
          link.addEventListener('click', function () {
            if (!tabNow || tabNow === 'overview') { return; }
            var s = { id: a.slug, tab: tabNow, view: SPORTS.indexOf(tabNow) !== -1 ? viewNow : '' };
            if (tabNow === 'track' || tabNow === 'xc') { s.season = seasonWant; }
            if (tabNow === 'track') {
              var f = filters(), only = onlyEvent();
              s.team = f.team; s.wind = f.wind; s.event = only ? eventSlug(only) : '';
              s.events = only ? [] : eventsShown();
            }
            link.href = '/athlete/' + ADDRESS.build(s);
          });
        }
        box.appendChild(link);
      });
    }, function () { /* signed out: the page says so */ });
  }

  // The address: /athlete/#/sam-brown, or /athlete/#/sam-brown/out-of-stadia for a section.
  // (An old link, athlete.html?a=sam-brown#out-of-stadia, is turned into this before it
  // gets here: by athlete.html, or by 404.html; the same is done for one on this page.)
  // A section renamed: links made before keep working (off-track was renamed out-of-stadia in Nov 2026).
  var RENAMED = { 'off-track': 'out-of-stadia' };
  function route() {
    var plain = RENAMED[location.hash.slice(1)];
    if (plain) { history.replaceState(null, '', '#' + plain); }
    // what the address says (athlete-address.js): an enlarged chart (#/sam-brown/chart/100m-hurdles),
    // or a tab and what it shows (#/sam-brown/track/charts/2025-26/long-jump)
    var p = ADDRESS.parse(location.hash);
    if (p && RENAMED[p.section]) {
      history.replaceState(null, '', '#/' + p.id + '/' + RENAMED[p.section]);
      return ADDRESS.parse('#/' + p.id + '/' + RENAMED[p.section]);
    }
    return p;
  }
  var here = route();
  if (!here) {
    var old = new URLSearchParams(location.search);
    var was = old.get('a') || old.get('id');
    if (was) {
      location.replace('/athlete/#/' + was + (location.hash.length > 1 ? '/' + location.hash.slice(1) : ''));
      return;
    }
    missing('No athlete given. Find one on the athletes page.');
    return;
  }
  var id = here.id;
  var current = id;           // the athlete in the address once loaded: their name, not a number

  // a section of the page: its tab (an old section's too); anything else, scrolled to
  function goTo(section, view) {
    var t = tabOf(section, view);
    if (t && tabsOn) { showTab(t[0], t[1] || '', false); return; }
    var el = section && document.getElementById(section);
    if (el && !el.hidden) { el.scrollIntoView(); }
  }
  // another athlete: load the page afresh; another section: scroll there. A plain
  // in-page link (#out-of-stadia, the skip link's #main) keeps the athlete in the address.
  window.addEventListener('hashchange', function () {
    var now = route();
    if (!now) {
      var section = location.hash.slice(1);
      if (window.history && history.replaceState) {
        history.replaceState(null, '', '#/' + current + (section ? '/' + section : ''));
      }
      goTo(section);
      return;
    }
    if (now.id !== current && now.id !== id) { location.reload(); return; }
    // Back (or Forward) into or out of an enlarged chart
    var dlg = $('ath-zoom');
    if (now.chart) {
      if (!(dlg && dlg.open && zoom.slug === now.chart) && !zoomOpen(now.chart, now)) {
        history.replaceState(null, '', tabAddress());
      }
      return;
    }
    if (dlg && dlg.open) { zoomClose(true); return; }
    // Back (or Forward) into or out of an enlarged parkrun chart
    if (window.NCANParkrun && NCANParkrun.closeChart && PARKRUN.indexOf(now.section) !== -1) {
      if (now.pchart) {
        if (tabsOn && tabsOn[now.section]) { showTab(now.section, '', false); parkrunChart(now); }
        return;
      }
      NCANParkrun.closeChart();
    }
    // Track and field's filters, or Cross country and road's season, as the address says
    // (a link on the Seasons tab, or Back and Forward)
    var to = now.section ? tabOf(now.section, now.view) : null;
    if (to && to[0] === 'track' && EVENT_NAMES.length) { setTrackFilters(now); render(); }
    if (to && to[0] === 'xc') { setOosSeason(now.season); }
    var before = tabNow;
    // Track and field with no view named is its Results (Back from Personal bests or Charts)
    if (now.section) { goTo(now.section, now.view || (now.section === 'track' ? 'results' : '')); }
    else if (tabsOn) { showTab('overview', '', false); }
    // another tab, from a link further down the page: its top in view
    if (tabNow !== before && $('tabs-top')) {
      var top = $('tabs-top').getBoundingClientRect().top;
      if (top < 0) { window.scrollBy(0, top - ($('site-header') ? $('site-header').offsetHeight : 0)); }
    }
    cardFromAddress(now);
  });

  NCAN.get('/athletes/' + id)
    .then(function (json) {
      // an address that has moved (a corrected name, two numbers joined) or an old
      // number: go to the page's address now, keeping the section
      if (json.same_as) {
        current = json.slug || String(json.same_as);
        location.replace('/athlete/#/' + current + ADDRESS.rest(location.hash));
        location.reload();
        return;
      }
      // an old link by number: show the page's own address instead
      if (json.slug && json.slug !== id && window.history && history.replaceState) {
        history.replaceState(null, '', '#/' + json.slug + ADDRESS.rest(location.hash));
      }
      current = json.slug || id;
      athlete = json;
      // the header photo (athlete-photo.js): the athlete's own, and who may change it
      NCAN.athlete = { slug: current, name: json.name, photo: json.photo || null,
        can_change_photo: !!json.can_change_photo, can_remove_photo: !!json.can_remove_photo,
        can_share: !!json.can_share, share_usage: json.share_usage || null,
        meeting_places: json.meeting_places || {} };
      cardTracks(json.track_colours);
      document.dispatchEvent(new CustomEvent('ncan:athlete', { detail: NCAN.athlete }));
      placeInMyNcan();
      loadSeasonShares();   // the Seasons tab's shared cards, for the people who may share
      // Page settings (who can see the page, its photo, shared links; admins' tools), for
      // the people who may change any of them: the athlete's contacts, admins, coaches
      // (who may remove a photo), and the athlete and family who may change its preferred
      // name. Everyone else never sees the button.
      if (json.can_change_photo || json.can_remove_photo || json.can_change_name) {
        $('ath-settings-link').href = '/athlete/settings/#/' + current;
        $('ath-settings-link').hidden = false;
      }
      // cross country, road and trail races have a section of their own, and track
      // relay legs a table of their own under Track and field's results: the track
      // sections (PBs, charts, the results table) never see either
      var offTrack = json.results.filter(function (r) { return r.oos; });
      json.results = json.results.filter(function (r) { return !r.oos; });
      athlete.offTrack = offTrack;     // both, for the season cards, Latest and Seasons
      athlete.xc = offTrack.filter(function (r) { return !isTrackRelay(r); });
      athlete.trackRelays = offTrack.filter(isTrackRelay);
      oosSetUp(athlete.xc);
      drawOffTrack();
      // the heading's buttons go only to sections that have results
      // Odd distances run only at October's opening meetings (145m, 600m...) are
      // hidden unless asked for; the choice is kept on this device.
      athlete.everything = json.results;
      recordChips = window.NCANRecordEntries ? NCANRecordEntries.chips(json.club_record_entries) : {};
      findNewPbs(json.results);
      // the spread switch, only for an athlete with more than one mark in an event on a day
      var days = {};
      var sameDay = json.results.some(function (r) {
        if (typeof r.value !== 'number') { return false; }
        var k = r.event + '|' + r.date;
        if (days[k]) { return true; }
        days[k] = 1;
        return false;
      });
      if (sameDay) {
        $('ath-spread-field').hidden = false;
        try { $('ath-spread').checked = localStorage.getItem('ncan-athlete-spread') === '1'; } catch (e) { /* default */ }
        $('ath-spread').addEventListener('change', function () {
          try { localStorage.setItem('ncan-athlete-spread', $('ath-spread').checked ? '1' : '0'); } catch (e) { /* not kept */ }
          render();
        });
      }
      // "Infer unrecorded throw weights", only if some throw has no published weight
      // but a usual one; it changes which results are personal bests, so the page
      // starts again. The choice is kept on this device.
      if (json.results.some(function (r) { return isThrow(r) && !r.implement && r.implement_usual; })) {
        $('ath-infer-field').hidden = false;
        $('ath-infer').checked = INFER;
        $('ath-infer').addEventListener('change', function () {
          try { localStorage.setItem('ncan-athlete-infer', this.checked ? '1' : '0'); } catch (e) { /* not kept */ }
          location.reload();
        });
      }
      // "A separate chart for each throwing weight", only if an event has two weights
      var weights = {};
      json.results.filter(isThrow).forEach(function (r) {
        (weights[r.event] = weights[r.event] || {})[weightOf(r) || '?'] = 1;
      });
      if (Object.keys(weights).some(function (e) { return Object.keys(weights[e]).length > 1; })) {
        $('ath-perweight-field').hidden = false;
        $('ath-perweight').checked = PER_WEIGHT;
        $('ath-perweight').addEventListener('change', function () {
          PER_WEIGHT = this.checked;
          try { localStorage.setItem('ncan-athlete-perweight', PER_WEIGHT ? '1' : '0'); } catch (e) { /* not kept */ }
          render();
        });
      }
      var early = false;
      try { early = localStorage.getItem('ncan-athlete-early') === '1'; } catch (e) { /* default */ }
      // an athlete with only early-season results sees them all, with no switch
      var onlyEarly = json.results.length && json.results.every(function (r) { return r.early; });
      if (onlyEarly) { early = true; }
      if (!onlyEarly && json.results.some(function (r) { return r.early; })) {
        $('ath-early-field').hidden = false;
        $('ath-early').checked = early;
        $('ath-early').addEventListener('change', function () {
          try { localStorage.setItem('ncan-athlete-early', this.checked ? '1' : '0'); } catch (e) { /* not kept */ }
          location.reload();
        });
      }
      if (!early) { athlete.results = json.results.filter(function (r) { return !r.early; }); }
      // the wind-legal filter only means something if there is a wind-assisted mark
      if (!athlete.results.some(windy)) {
        $('ath-wind').parentNode.hidden = true;
      }
      describe();
      var first = json.name.split(' ')[0];
      // no track and field results: a member with no results yet, or one who only
      // runs cross country and road
      if (!json.results.length) {
        if (!offTrack.length) {
          $('ath-lede').textContent = first + ' is registered with the club for ' + json.season + ', with no published ' +
            'results yet. Results appear here a few days after a meeting publishes them.';
        }
        ['track', 'summary', 'progress', 'all-results'].forEach(function (x) { $(x).hidden = true; });
        // track relay legs only: Track and field is their table alone
        if (athlete.trackRelays.length) {
          $('all-results').hidden = false;
          $('all-results').querySelector('.section-head').hidden = true;
          $('all-results').querySelector('.records-bar').hidden = true;
          $('ath-updated').hidden = true;
          renderRelays();
        }
        // cross country and road results still have share cards: the card dialog's controls
        cardSetUp();
        if (offTrack.length) {
          athlete.everything = [];
          renderSources();
          startTabs(here.section, here.view);
        }
        return;
      }
      renderSources();
      setUp();
      optionsSetUp();
      zoomSetUp();
      cardSetUp();
      render();
      // a tab in the address: that one; a chart: the charts, with it opened
      if (here.chart) {
        startTabs('track', 'charts');
        history.replaceState(null, '', '#/' + current + '/chart/' + here.chart);   // the chart's own address, while open
        if (!zoomOpen(here.chart, here)) { history.replaceState(null, '', tabAddress()); } else { zoomReaddress(); }
        return;
      }
      startTabs(here.section, here.view);
    })
    .catch(function (err) {
      if (err.status === 401) { signedOut(); }
      else if (err.status === 404) { missing('There is no page for athlete ' + id + ' that you can see.'); }
      else { $('ath-status').textContent = 'Sorry, this page could not be loaded. Please try again later.'; }
    });
}());
