(function () {
  'use strict';

  /* Club championships ------------------------------------------------
     Everything is read from the club's API, without signing in:
     /v1/club-champs lists the seasons, newest first, and
     /v1/club-champs/<season> holds a season's programme, points scale and
     confirmed results. Results are proposed from the meetings' results and
     confirmed by a club administrator or coach (see
     assets/js/club-champs-review.js); the programme is kept in the private
     ncan-api project (config/club-champs/).

     The page opens on the season named in the address
     (/club-champs/#/season/2026-27), or else the newest season whose
     programme has been entered, so a season set up early with no programme
     yet does not greet visitors with an empty page. A Saturday or a result
     follows the season (#/season/2026-27/res-2026-10-31-girls-...); an
     in-page link (#standings, #res-...) is kept in that form. An old
     address (club-champs.html?season=2026-27#res-...) is turned into it.

     Points are never stored. Each result carries the athlete's place
     among North Canterbury athletes in their grade, and the page turns
     that into points with the file's "points" list, so changing the
     scale re-scores the whole season. */

  var API = NCAN.api + '/club-champs';
  var seasons = [];   // from index.json, newest first
  var GROUPS = ['7-9', '10-14'];
  var COLUMNS = [
    { gender: 'girls', group: '7-9', label: 'Girls 7–9' },
    { gender: 'boys', group: '7-9', label: 'Boys 7–9' },
    { gender: 'girls', group: '10-14', label: 'Girls 10–14' },
    { gender: 'boys', group: '10-14', label: 'Boys 10–14' }
  ];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  var status = document.getElementById('champs-status');
  var updated = document.getElementById('champs-updated');
  var standingsOut = document.getElementById('standings-out');
  var programmeOut = document.getElementById('programme-out');
  var resultsOut = document.getElementById('results-out');
  var pointsOut = document.getElementById('points-out');
  var gradeSel = document.getElementById('filter-grade');
  var genderSel = document.getElementById('filter-gender');
  var textInput = document.getElementById('filter-text');
  // every control in either filter bar, grouped by what it sets
  function controls(kind) {
    return Array.prototype.slice.call(document.querySelectorAll('[data-filter="' + kind + '"]'));
  }
  var resultsStatus = document.getElementById('results-status');
  var printStandingsBtn = document.getElementById('standings-print');
  var certBtn = document.getElementById('standings-certificates');

  var data = null;
  var results = [];
  var names = [];   // entered names that do not look like full names
  var unlinked = 0; // results with no link to the official results
  // Saturdays opened or closed by hand, by date; forgotten when the filters change.
  // Otherwise the newest Saturday is open, or every Saturday when filtering.
  var dayOpen = {};

  function text(tag, cls, value) {
    var el = document.createElement(tag);
    if (cls) { el.className = cls; }
    if (value !== undefined && value !== null) { el.textContent = value; }
    return el;
  }

  function parseDate(iso) {
    var p = String(iso || '').split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function longDate(iso) {
    var d = parseDate(iso);
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
  }

  function shortDate(iso) {
    var d = parseDate(iso);
    return d.getDate() + ' ' + MONTHS[d.getMonth()];
  }

  function slug(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  // e.g. res-2026-10-31-girls-11-800m-maci-jayne-martin
  function rowId(r) {
    return 'res-' + [r.date, r.gender, r.grade, slug(r.event), slug(r.athlete)].concat(r.who ? [r.who] : []).join('-');
  }

  function groupOf(grade) {
    return grade <= 9 ? '7-9' : '10-14';
  }

  function title(gender) {
    return gender === 'girls' ? 'Girls' : 'Boys';
  }

  function ordinal(n) { return NCANUI.ordinal(n); }   // ui.js

  function pointsFor(place) {
    var scale = data.points;
    if (!place || place < 1) { return scale[scale.length - 1]; }
    return scale[Math.min(place, scale.length) - 1];
  }

  function eventsAt(meeting, gender, group) {
    return ((meeting[gender] || {})[group]) || [];
  }

  function todayIso() {
    var d = new Date();
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /* Results ----------------------------------------------------------- */

  // Cleans each row and checks it against the programme, so a typo in the
  // event or date is reported rather than silently scoring.
  function prepare() {
    var problems = [];
    results = [];
    names = [];
    unlinked = 0;
    (data.results || []).forEach(function (raw, i) {
      var r = {
        date: String(raw.date || '').trim(),
        gender: String(raw.gender || '').trim().toLowerCase(),
        grade: parseInt(raw.grade, 10),
        event: String(raw.event || '').trim(),
        place: parseInt(raw.place, 10) || 0,
        // runs of spaces collapse, so a stray double space does not split an athlete
        athlete: String(raw.athlete || '').replace(/\s+/g, ' ').trim(),
        // the public page names athletes "S Brown"; 'who' keeps two of them apart
        who: raw.who ? String(raw.who) : '',
        mark: raw.mark ? String(raw.mark).trim() : '',
        // m/s, for the events that measure it (sprints, hurdles, long and triple jump)
        wind: typeof raw.wind === 'number' && isFinite(raw.wind) ? raw.wind : null,
        source: raw.source ? String(raw.source).trim() : ''
      };
      var label = 'Result ' + (i + 1) + (r.athlete ? ' (' + r.athlete + ')' : '');
      if (!r.athlete) { problems.push(label + ' has no athlete'); return; }
      if (r.gender !== 'girls' && r.gender !== 'boys') {
        problems.push(label + ': gender should be girls or boys'); return;
      }
      if (!(r.grade >= 7 && r.grade <= 14)) {
        problems.push(label + ': grade should be 7 to 14'); return;
      }
      var meeting = data.meetings.filter(function (m) { return m.date === r.date; })[0];
      if (!meeting) {
        problems.push(label + ': no championship meeting on ' + r.date); return;
      }
      var allowed = eventsAt(meeting, r.gender, groupOf(r.grade));
      if (allowed.indexOf(r.event) === -1) {
        problems.push(label + ': ' + r.event + ' is not a ' + title(r.gender).toLowerCase() +
                      ' ' + groupOf(r.grade) + ' championship event on ' + shortDate(r.date));
        return;
      }
      r.points = pointsFor(r.place);
      results.push(r);
      if (!r.source) { unlinked++; }
      // full names are the rule; an initial or a single word is probably a slip
      // that would score this athlete under two names, so say so (it still counts).
      // Only with full names (signed in): the public sees initials ("S Brown") anyway.
      var parts = r.athlete.split(' ');
      if (data.full_names !== false && (parts.length < 2 || parts[0].replace(/\./g, '').length < 2)) {
        names.push(r.athlete);
      }
    });
    return problems;
  }

  /* Filters --------------------------------------------------------------
     The bar above the standings filters the results too. Search looks in
     athlete names only, ignoring capitals; events have their own filter. */

  var eventNames = [];   // every event on the programme, filled once the data loads

  /* The event box takes a full event name, in any capitals, or part of one:
     "discus" is the Discus, "jump" is every jumping event. */
  function eventFilter() {
    var typed = document.getElementById('filter-event').value.replace(/\s+/g, ' ').trim();
    if (!typed) { return { event: '', part: '' }; }
    var exact = eventNames.filter(function (n) { return n.toLowerCase() === typed.toLowerCase(); })[0];
    return exact ? { event: exact, part: '' } : { event: '', part: typed.toLowerCase() };
  }

  function eventMatches(name, f) {
    if (f.event) { return name === f.event; }
    if (f.eventPart) { return name.toLowerCase().indexOf(f.eventPart) !== -1; }
    return true;
  }

  // The grade select holds a single grade ("9") or an age group ("7-9").
  function currentFilters() {
    var g = gradeSel.value;
    var isGroup = g.indexOf('-') !== -1;
    return {
      grade: g && !isGroup ? parseInt(g, 10) : null,
      group: isGroup ? g : null,
      gender: genderSel.value,
      event: eventFilter().event,
      eventPart: eventFilter().part,
      needle: textInput.value.replace(/\s+/g, ' ').trim().toLowerCase()
    };
  }

  function isFiltered(f) {
    return f.grade !== null || !!f.group || !!f.gender || !!f.event || !!f.eventPart || !!f.needle;
  }

  function resultMatches(r, f) {
    if (f.grade !== null && r.grade !== f.grade) { return false; }
    if (f.group && groupOf(r.grade) !== f.group) { return false; }
    if (f.gender && r.gender !== f.gender) { return false; }
    if (!eventMatches(r.event, f)) { return false; }
    if (f.needle && r.athlete.toLowerCase().indexOf(f.needle) === -1) { return false; }
    return true;
  }

  /* Standings ---------------------------------------------------------- */

  function standingsFor(gender, grade) {
    var byAthlete = {};
    results.forEach(function (r) {
      if (r.gender !== gender || r.grade !== grade) { return; }
      var key = r.who ? '#' + r.who : r.athlete.toLowerCase();
      if (!byAthlete[key]) { byAthlete[key] = { athlete: r.athlete, points: 0, events: [] }; }
      byAthlete[key].points += r.points;
      byAthlete[key].events.push(r);
    });
    var rows = Object.keys(byAthlete).map(function (k) { return byAthlete[k]; });
    rows.sort(function (a, b) {
      return b.points - a.points || a.athlete.localeCompare(b.athlete);
    });
    // equal points share a rank: 1, 2, 2, 4
    rows.forEach(function (row, i) {
      row.rank = (i > 0 && row.points === rows[i - 1].points) ? rows[i - 1].rank : i + 1;
    });
    return rows;
  }

  function standingsTable(gender, grade, rows) {
    var wrap = text('div', 'table-wrap');
    var table = text('table', 'schedule champs-table');
    table.appendChild(text('caption', null, title(gender) + ' · grade ' + grade));

    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    ['Athlete', 'Place', 'Events', 'Points'].forEach(function (label) {
      var th = text('th', null, label);
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      var who = text('th', null, row.athlete);
      who.setAttribute('scope', 'row');
      tr.appendChild(who);

      var place = text('td', 'champs-num', ordinal(row.rank));
      place.setAttribute('data-label', 'Place');
      tr.appendChild(place);

      var events = text('td', 'champs-events');
      row.events.forEach(function (r, i) {
        if (i) { events.appendChild(document.createTextNode(', ')); }
        var a = text('a', 'champs-event', r.event + ' (' + r.points + ')');
        a.href = '#' + rowId(r);
        a.title = r.athlete + ', ' + r.event + ' on ' + shortDate(r.date) + ': see the result';
        events.appendChild(a);
      });
      events.setAttribute('data-label', 'Events');
      tr.appendChild(events);

      var pts = text('td', 'champs-num champs-points', row.points);
      pts.setAttribute('data-label', 'Points');
      tr.appendChild(pts);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  // The standings the filters show: [{grade, tables: [{gender, rows}]}], each
  // grade with girls then boys. Filtered after ranking, so a search never
  // changes anyone's place. The page and the printed sheet both use this.
  function standingsShown(f) {
    var blocks = [];
    for (var grade = 7; grade <= 14; grade++) {
      if (f.grade !== null && grade !== f.grade) { continue; }
      if (f.group && groupOf(grade) !== f.group) { continue; }
      var tables = [];
      ['girls', 'boys'].forEach(function (gender) {
        if (f.gender && gender !== f.gender) { return; }
        var rows = standingsFor(gender, grade).filter(function (row) {
          if (!row.events.some(function (r) { return eventMatches(r.event, f); })) {
            return false;
          }
          return !f.needle || row.athlete.toLowerCase().indexOf(f.needle) !== -1;
        });
        if (rows.length) { tables.push({ gender: gender, rows: rows }); }
      });
      if (tables.length) { blocks.push({ grade: grade, tables: tables }); }
    }
    return blocks;
  }

  function renderStandings() {
    var f = currentFilters();
    standingsOut.textContent = '';
    printStandingsBtn.disabled = true;
    certBtn.disabled = true;

    if (!results.length) {
      status.textContent = 'No results have been entered yet. Points will appear here once ' +
                           'the first championship results are in.';
      return;
    }

    var shown = 0;
    standingsShown(f).forEach(function (b) {
      var block = text('div', 'records-grade');
      var grid = text('div', 'champs-grid');
      b.tables.forEach(function (t) {
        grid.appendChild(standingsTable(t.gender, b.grade, t.rows));
        shown += t.rows.length;
      });
      block.appendChild(text('h3', 'records-grade__head', 'Grade ' + b.grade));
      block.appendChild(grid);
      standingsOut.appendChild(block);
    });
    printStandingsBtn.disabled = !shown;
    certBtn.disabled = !shown;
    status.textContent = shown
      ? shown + ' athlete' + (shown === 1 ? '' : 's') + ' on the board.'
      : (isFiltered(f) ? 'No athletes match those filters.' : 'No points yet for that selection.');
  }

  /* Programme ---------------------------------------------------------- */

  function renderProgramme() {
    var today = todayIso();
    var nextFound = false;
    var wrap = text('div', 'table-wrap');
    var table = text('table', 'schedule champs-programme');
    table.appendChild(text('caption', null, 'Championship events by Saturday'));

    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    ['Date'].concat(COLUMNS.map(function (c) { return c.label; })).forEach(function (label) {
      var th = text('th', null, label);
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    data.meetings.forEach(function (m) {
      var tr = document.createElement('tr');
      var when = text('th', null, longDate(m.date));
      when.setAttribute('scope', 'row');

      var tag = null;
      var hasResults = results.some(function (r) { return r.date === m.date; });
      if (m.date >= today && !nextFound) {
        nextFound = true;
        tag = text('span', 'champs-tag champs-tag--next', m.date === today ? 'Today' : 'Next');
      } else if (m.date < today) {
        tag = text('span', 'champs-tag', hasResults ? 'Results in' : 'Results to come');
      }
      if (hasResults) {
        // the date and its "Results in" label take you to that Saturday's results
        when.textContent = '';
        var go = text('a', 'champs-date-link', longDate(m.date));
        go.href = '#results-' + m.date;
        go.setAttribute('data-date', m.date);
        go.title = 'See the results from ' + longDate(m.date);
        if (tag) { go.appendChild(document.createTextNode(' ')); go.appendChild(tag); }
        when.appendChild(go);
      } else if (tag) {
        when.appendChild(document.createTextNode(' '));
        when.appendChild(tag);
      }
      if (m.note) { when.appendChild(text('span', 'champs-note', m.note)); }
      tr.appendChild(when);

      COLUMNS.forEach(function (c) {
        var list = eventsAt(m, c.gender, c.group);
        var td = text('td', list.length ? null : 'champs-none', list.length ? null : 'None');
        list.forEach(function (ev, i) {
          if (i) { td.appendChild(document.createTextNode(', ')); }
          var a = text('a', 'champs-event', ev);
          a.href = '#results';
          a.setAttribute('data-event', ev);
          a.setAttribute('data-gender', c.gender);
          a.setAttribute('data-group', c.group);
          a.title = 'Show the results for ' + c.label + ' ' + ev;
          td.appendChild(a);
        });
        td.setAttribute('data-label', c.label);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    programmeOut.textContent = '';
    programmeOut.appendChild(wrap);
  }

  /* Results by meeting -------------------------------------------------- */

  function renderResults() {
    var f = currentFilters();
    resultsOut.textContent = '';
    resultsStatus.textContent = '';
    if (!results.length) {
      resultsStatus.textContent = 'No results have been entered yet.';
      return;
    }
    var matching = results.filter(function (r) { return resultMatches(r, f); });
    if (isFiltered(f)) {
      resultsStatus.textContent = matching.length
        ? 'Showing ' + matching.length + ' of ' + results.length + ' results.'
        : (f.event && !f.needle ? 'No results yet for that event.' : 'No results match those filters.');
    }
    var meetingsWithResults = data.meetings.filter(function (m) {
      return matching.some(function (r) { return r.date === m.date; });
    });

    var filtered = isFiltered(f);
    var newest = meetingsWithResults.length ? meetingsWithResults[meetingsWithResults.length - 1].date : '';

    // newest first: the latest round is what people come looking for
    meetingsWithResults.slice().reverse().forEach(function (m) {
      var rows = matching.filter(function (r) { return r.date === m.date; });
      rows.sort(function (a, b) {
        // by grade, girls then boys within it, as in the standings; then by event,
        // in the programme's order; an athlete with no place (no mark) comes last
        return a.grade - b.grade || b.gender.localeCompare(a.gender) ||
               eventRank(a.event) - eventRank(b.event) || a.event.localeCompare(b.event) ||
               (a.place || 999) - (b.place || 999) || a.athlete.localeCompare(b.athlete);
      });

      var wrap = text('div', 'table-wrap');
      var table = text('table', 'schedule champs-table champs-results');
      // the heading row above says which Saturday; the caption is for screen readers
      table.appendChild(text('caption', 'visually-hidden', 'Results, ' + longDate(m.date)));

      var thead = document.createElement('thead');
      var hr = document.createElement('tr');
      ['Athlete', 'Grade', 'Event', 'Place', 'Result', 'Points'].forEach(function (label) {
        var th = text('th', null, label);
        th.setAttribute('scope', 'col');
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      table.appendChild(thead);

      var tbody = document.createElement('tbody');
      // nested bands: the grade ("Girls · grade 9"), then each event within it
      var lastBand = null, lastEvent = null;
      var bandRow = function (label, cls) {
        var btr = text('tr', cls);
        var bth = text('th', null, label);
        bth.setAttribute('scope', 'colgroup');
        bth.colSpan = 6;
        btr.appendChild(bth);
        tbody.appendChild(btr);
      };
      rows.forEach(function (r) {
        var band = title(r.gender) + ' · grade ' + r.grade;
        if (band !== lastBand) {
          bandRow(band, 'schedule__band');
          lastBand = band;
          lastEvent = null;
        }
        if (r.event !== lastEvent) {
          bandRow(r.event, 'schedule__band schedule__band--sub');
          lastEvent = r.event;
        }
        var tr = document.createElement('tr');
        tr.id = rowId(r);
        var who = text('th', null, r.athlete);
        who.setAttribute('scope', 'row');
        tr.appendChild(who);
        [['Grade', band, null],
         ['Event', r.event, null],
         ['Place', r.place ? ordinal(r.place) : '–', 'champs-num'],
         ['Result', r.mark || '–', 'champs-num'],
         ['Points', r.points, 'champs-num champs-points']].forEach(function (cell) {
          var td = text('td', cell[2], cell[0] === 'Result' && r.source ? null : cell[1]);
          td.setAttribute('data-label', cell[0]);
          if (cell[0] === 'Result' && r.source) {
            var a = text('a', 'records-source', cell[1]);
            a.href = r.source;
            a.target = '_blank';
            a.rel = 'noopener';
            a.title = 'Official results for this event';
            td.appendChild(a);
          }
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);

      var block = text('details', 'champs-day');
      block.id = 'results-' + m.date;
      block.open = m.date in dayOpen ? dayOpen[m.date] : (filtered || m.date === newest);
      var head = text('summary', 'champs-day__head');
      head.appendChild(text('h3', 'champs-day__title', longDate(m.date)));
      head.appendChild(text('span', 'champs-day__count',
                            rows.length + ' result' + (rows.length === 1 ? '' : 's')));
      if (m.results) {
        var all = text('a', 'records-source champs-day__all', 'All results');
        all.href = m.results;
        all.target = '_blank';
        all.rel = 'noopener';
        all.title = 'The full meeting on AthleticLIVE';
        head.appendChild(all);
      }
      if (m.ncan) {
        // every North Canterbury result that day, championship events or not
        var ours = text('a', 'records-source champs-day__all', 'NCAN results');
        ours.href = m.ncan;
        ours.target = '_blank';
        ours.rel = 'noopener';
        ours.title = 'All of North Canterbury’s results at this meeting, on AthleticLIVE. Places there are overall, not among NCAN athletes.';
        head.appendChild(ours);
      }
      // a sheet of the day's event winners, for reading out at Tuesday training
      var print = text('button', 'btn btn--ghost champs-day__print', 'Print winners');
      print.type = 'button';
      print.title = 'Print the winners of each championship event on ' + longDate(m.date);
      print.addEventListener('click', function (e) {
        e.preventDefault();      // a button in the summary would otherwise fold the day
        e.stopPropagation();
        printWinners(m.date);
      });
      head.appendChild(print);
      block.appendChild(head);
      var body = text('div', 'champs-day__body');
      body.appendChild(wrap);
      block.appendChild(body);
      block.addEventListener('toggle', function () { dayOpen[m.date] = block.open; });
      resultsOut.appendChild(block);
    });
  }

  /* Sheets to print -----------------------------------------------------
     Built on demand into #champs-print and printed on their own: the page's
     print styles hide everything else while body has .champs-printing. */

  function printSheet(kind) {
    var sheet = document.getElementById('champs-print');
    if (!sheet) {
      sheet = text('div');
      sheet.id = 'champs-print';
      document.body.appendChild(sheet);
    }
    sheet.className = 'champs-print' + (kind ? ' champs-print--' + kind : '');
    sheet.textContent = '';
    return sheet;
  }

  // the club's logo and the championships' name, then what this sheet is
  function printHead(sheet, what, more) {
    var head = text('div', 'champs-print__head');
    var logo = document.createElement('img');
    logo.src = '/assets/img/logo.svg';
    logo.alt = 'North Canterbury Athletic Club';
    logo.className = 'champs-print__logo';
    head.appendChild(logo);
    var words = text('div', 'champs-print__words');
    words.appendChild(text('p', 'champs-print__club', 'North Canterbury Athletic Club'));
    words.appendChild(text('h1', 'champs-print__title', 'Children’s Club Championships'));
    words.appendChild(text('p', 'champs-print__date', what));
    if (more) { words.appendChild(text('p', 'champs-print__more', more)); }
    head.appendChild(words);
    sheet.appendChild(head);
  }

  // back to this season's page: the address in words and as a QR code to scan
  function printFoot(sheet, notes) {
    var seasonId = (controls('season')[0] || {}).value || '';
    var url = 'https://ncan.nz/club-champs/' + (seasonId ? '#/season/' + encodeURIComponent(seasonId) : '');
    var foot = text('div', 'champs-print__foot');
    var words = text('div', 'champs-print__foot-words');
    words.appendChild(text('p', 'champs-print__foot-lead',
      'Every result and the standings' + (data && data.season ? ' for ' + data.season : '') + ':'));
    words.appendChild(text('p', 'champs-print__url', url.replace(/^https:\/\//, '')));
    notes.forEach(function (n) { words.appendChild(text('p', null, n)); });
    foot.appendChild(words);
    if (window.NCANQR) {
      try { foot.appendChild(NCANQR.svg(url, { size: '28mm' })); } catch (e) { /* the address in words is enough */ }
    }
    sheet.appendChild(foot);
  }

  // Prints once the sheet's pictures (the logo, uploaded signatures) have
  // loaded: printing straight away leaves an empty box where the logo goes.
  // Gives up waiting after a few seconds, so a picture that never loads
  // doesn't stop the print.
  // The paper for what's being printed: A4 landscape for certificates, A4
  // portrait otherwise. Set as the page's own @page rule while printing (a
  // named page in the stylesheet isn't followed by every browser's print
  // dialog: Chrome kept the certificates portrait, shrunk to fit).
  function setPaper(landscape) {
    var el = document.getElementById('champs-paper');
    if (!el) {
      el = document.createElement('style');
      el.id = 'champs-paper';
      document.head.appendChild(el);
    }
    el.textContent = landscape ? '@page { size: A4 landscape; margin: 10mm; }'
                               : '@page { size: A4 portrait; margin: 14mm; }';
  }
  window.addEventListener('afterprint', function () {
    var el = document.getElementById('champs-paper');
    if (el) { el.remove(); }
  });

  function printNow() {
    var sheet0 = document.getElementById('champs-print');
    setPaper(!!sheet0 && sheet0.classList.contains('champs-print--certificates'));
    document.body.classList.add('champs-printing');
    var sheet = document.getElementById('champs-print');
    var imgs = sheet ? Array.prototype.slice.call(sheet.querySelectorAll('img')) : [];
    var ready = imgs.map(function (img) {
      if (img.complete && img.naturalWidth) {
        return img.decode ? img.decode().catch(function () {}) : Promise.resolve();
      }
      return new Promise(function (resolve) {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    });
    var waited = false;
    var go = function () {
      if (waited) { return; }
      waited = true;
      // one more frame, so the pictures are laid out before the print dialog snapshots the page
      requestAnimationFrame(function () { setTimeout(function () { window.print(); }, 50); });
    };
    Promise.all(ready).then(go);
    setTimeout(go, 4000);
  }
  // the logo, fetched with the page, so it's ready by the time anyone prints
  (new Image()).src = '/assets/img/logo.svg';

  /* Winners sheet: every winner (1st, ties included) of each championship
     event that Saturday, by grade and then event, whatever the filters show. */
  function printWinners(date) {
    var rows = results.filter(function (r) { return r.date === date && r.place === 1; });
    rows.sort(function (a, b) {
      return a.grade - b.grade || b.gender.localeCompare(a.gender) ||
             eventRank(a.event) - eventRank(b.event) || a.event.localeCompare(b.event) ||
             a.athlete.localeCompare(b.athlete);
    });
    var sheet = printSheet('winners');
    printHead(sheet, 'Event winners · ' + longDate(date) + ' ' + date.slice(0, 4));

    if (!rows.length) {
      sheet.appendChild(text('p', null, 'No winners have been entered for this day yet.'));
    } else {
      var table = text('table', 'champs-print__table');
      var thead = document.createElement('thead');
      var hr = document.createElement('tr');
      ['Event', 'Winner', 'Result'].forEach(function (label) {
        var th = text('th', null, label);
        th.setAttribute('scope', 'col');
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      table.appendChild(thead);
      var tbody = document.createElement('tbody');
      var lastBand = null;
      rows.forEach(function (r) {
        var band = title(r.gender) + ' · grade ' + r.grade;
        if (band !== lastBand) {
          var btr = text('tr', 'champs-print__band');
          var bth = text('th', null, band);
          bth.setAttribute('scope', 'colgroup');
          bth.colSpan = 3;
          btr.appendChild(bth);
          tbody.appendChild(btr);
          lastBand = band;
        }
        var tr = document.createElement('tr');
        tr.appendChild(text('td', null, r.event));
        tr.appendChild(text('td', 'champs-print__who', r.athlete));
        tr.appendChild(text('td', null, r.mark || '–'));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      sheet.appendChild(table);
    }
    printFoot(sheet, ['Placings count North Canterbury athletes only, within each grade.']);
    printNow();
  }

  /* Standings sheet: the standings the filters show, grade by grade with
     girls and boys side by side, for the noticeboard or prize-giving. Each
     athlete's events and points are listed under their name, so a family can
     check the sum. The top three in each table get a gold, silver or bronze
     place. */
  function printStandings() {
    var f = currentFilters();
    var blocks = standingsShown(f);
    var sheet = printSheet('standings');

    // how far through the season: "After 4 of 10 Saturdays, to Saturday 21 November"
    var done = data.meetings.filter(function (m) {
      return results.some(function (r) { return r.date === m.date; });
    });
    var progress = done.length
      ? 'After ' + done.length + ' of ' + data.meetings.length + ' Saturday' +
        (data.meetings.length === 1 ? '' : 's') + ', to ' + longDate(done[done.length - 1].date) +
        ' ' + done[done.length - 1].date.slice(0, 4)
      : '';
    printHead(sheet, 'Standings' + (data.season ? ' · ' + data.season + ' season' : ''), progress);

    // a filtered print says what it holds
    if (isFiltered(f)) {
      var parts = [];
      if (f.group) { parts.push('Grades ' + f.group.replace('-', '–')); }
      if (f.grade !== null) { parts.push('Grade ' + f.grade); }
      if (f.gender) { parts.push(title(f.gender)); }
      if (f.event || f.eventPart) {
        parts.push('athletes with points in ' + (f.event || '“' + document.getElementById('filter-event').value.trim() + '”'));
      }
      if (f.needle) { parts.push('names with “' + textInput.value.trim() + '”'); }
      sheet.appendChild(text('p', 'champs-print__filter', 'Showing ' + parts.join(' · ')));
    }

    if (!blocks.length) {
      sheet.appendChild(text('p', null, 'No points yet for that selection.'));
    }
    blocks.forEach(function (b) {
      var grade = text('section', 'champs-print__grade');
      grade.appendChild(text('h2', 'champs-print__grade-head', 'Grade ' + b.grade));
      var grid = text('div', 'champs-print__cols' + (b.tables.length === 1 ? ' champs-print__cols--one' : ''));
      b.tables.forEach(function (t) {
        var table = text('table', 'champs-print__standings');
        table.appendChild(text('caption', null, title(t.gender)));
        var thead = document.createElement('thead');
        var hr = document.createElement('tr');
        [['Place', 'champs-print__place'], ['Athlete and events', null], ['Points', 'champs-print__pts']].forEach(function (c) {
          var th = text('th', c[1], c[0]);
          th.setAttribute('scope', 'col');
          hr.appendChild(th);
        });
        thead.appendChild(hr);
        table.appendChild(thead);
        var tbody = document.createElement('tbody');
        t.rows.forEach(function (row) {
          var tr = text('tr', row.rank <= 3 ? 'champs-print__top champs-print__top--' + row.rank : null);
          var place = text('td', 'champs-print__place');
          place.appendChild(text('span', 'champs-print__medal', row.rank));
          tr.appendChild(place);
          var who = text('th', 'champs-print__athlete');
          who.setAttribute('scope', 'row');
          who.appendChild(text('span', 'champs-print__name', row.athlete));
          var evs = text('span', 'champs-print__events');
          row.events.slice().sort(function (x, y) {
            return x.date.localeCompare(y.date) || eventRank(x.event) - eventRank(y.event);
          }).forEach(function (r, i) {
            if (i) { evs.appendChild(document.createTextNode(' · ')); }
            var one = text('span', 'champs-print__event', r.event + ' ');
            one.appendChild(text('b', null, r.points));
            evs.appendChild(one);
          });
          who.appendChild(evs);
          tr.appendChild(who);
          tr.appendChild(text('td', 'champs-print__pts', row.points));
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        grid.appendChild(table);
      });
      grade.appendChild(grid);
      sheet.appendChild(grade);
    });

    var scale = data.points.map(function (p, i) {
      return ordinal(i + 1) + (i === data.points.length - 1 ? '+' : '') + ' ' + p;
    }).join(' · ');
    printFoot(sheet, [
      'Points for each place among North Canterbury athletes in a grade: ' + scale + '.',
      'Equal points share a place. The overall club champions are celebrated at prize-giving.'
    ]);
    printNow();
  }
  printStandingsBtn.addEventListener('click', function () { if (data) { printStandings(); } });

  /* Certificates ----------------------------------------------------------
     For coaches, the committee and club administrators, signed in (who also
     see full names): one A4 landscape certificate per athlete, for one
     athlete, the leaders or the top three of each table, or everyone in the
     standings the filters show. Grade and girls or boys narrow it, as on the
     page. Until the last Saturday is done a leader is "1st place, after 4 of
     10 Saturdays"; after it, "Club Champion". */


  function seasonProgress() {
    var done = data.meetings.filter(function (m) {
      return results.some(function (r) { return r.date === m.date; });
    });
    var last = data.meetings.length ? data.meetings[data.meetings.length - 1].date : '';
    return { done: done.length, of: data.meetings.length,
             over: !!last && done.length === data.meetings.length && last < todayIso() };
  }

  // every athlete the filters show, as [{athlete, gender, grade, rank, points, events, tied}]
  function certificatePeople(f) {
    var people = [];
    standingsShown(f).forEach(function (b) {
      b.tables.forEach(function (t) {
        var all = standingsFor(t.gender, b.grade);
        t.rows.forEach(function (row) {
          var tied = all.filter(function (x) { return x.rank === row.rank; }).length > 1;
          people.push({ athlete: row.athlete, gender: t.gender, grade: b.grade, rank: row.rank,
                        points: row.points, events: row.events, tied: tied });
        });
      });
    });
    return people;
  }

  var PLACE_WORDS = ['', 'First', 'Second', 'Third'];

  // signing: {signers: [{title, name, img}], date: {show, value}}; left out,
  // blank lines for the coach, the team manager and the date
  function certificate(p, progress, signing) {
    var cert = text('section', 'champs-cert' + (p.rank <= 3 ? ' champs-cert--' + p.rank : ''));
    var frame = text('div', 'champs-cert__frame');
    // the club's logo and name, top left, as in the site's header
    var brand = text('div', 'champs-cert__brand');
    var logo = document.createElement('img');
    logo.src = '/assets/img/logo.svg';
    logo.alt = '';
    logo.className = 'champs-cert__logo';
    brand.appendChild(logo);
    var club = text('p', 'champs-cert__club', 'North Canterbury');
    club.appendChild(document.createElement('br'));
    club.appendChild(document.createTextNode('Athletic Club'));
    brand.appendChild(club);
    frame.appendChild(brand);
    if (p.rank <= 3) { frame.appendChild(text('span', 'champs-cert__seal', ordinal(p.rank))); }

    var award;
    if (p.rank === 1 && progress.over) {
      award = p.tied ? 'Joint Club Champion' : 'Club Champion';
    } else if (p.rank <= 3) {
      award = (p.tied ? 'Equal ' + PLACE_WORDS[p.rank].toLowerCase() : PLACE_WORDS[p.rank]) + ' place';
    } else {
      award = 'Certificate of Achievement';
    }
    frame.appendChild(text('h2', 'champs-cert__award', award));
    frame.appendChild(text('p', 'champs-cert__what',
      'Children’s Club Championships' + (data.season ? ' ' + data.season : '')));
    frame.appendChild(text('p', 'champs-cert__to', 'presented to'));
    frame.appendChild(text('p', 'champs-cert__name', p.athlete));
    frame.appendChild(text('p', 'champs-cert__grade', title(p.gender) + ' · Grade ' + p.grade));

    // overall place, points and events, side by side
    var facts = text('div', 'champs-cert__facts');
    [['Overall place', (p.tied ? '=' : '') + ordinal(p.rank)],
     ['Points', p.points],
     ['Events', p.events.length]].forEach(function (f) {
      var box = text('div', 'champs-cert__fact');
      box.appendChild(text('span', 'champs-cert__fact-value', f[1]));
      box.appendChild(text('span', 'champs-cert__fact-label', f[0]));
      facts.appendChild(box);
    });
    frame.appendChild(facts);
    if (!progress.over && progress.done) {
      frame.appendChild(text('p', 'champs-cert__when',
        'After ' + progress.done + ' of ' + progress.of + ' championship Saturdays'));
    }

    // each event: its place among North Canterbury athletes and its points
    var evs = text('p', 'champs-cert__events');
    p.events.slice().sort(function (x, y) {
      return x.date.localeCompare(y.date) || eventRank(x.event) - eventRank(y.event);
    }).forEach(function (r, i) {
      if (i) { evs.appendChild(document.createTextNode(' · ')); }
      var one = text('span', 'champs-cert__event',
        r.event + (r.place ? ' ' + ordinal(r.place) : '') + ' ');
      one.appendChild(text('b', null, r.points + ' pt' + (r.points === 1 ? '' : 's')));
      evs.appendChild(one);
    });
    frame.appendChild(evs);

    var sign = text('div', 'champs-cert__sign');
    var how = signing || { signers: [{ title: 'Coach' }, { title: 'Team manager' }], date: { show: true } };
    // up to two signatures, each a line, or the uploaded signature on it, with
    // its title (and name, if given) underneath; then the date, blank or filled in
    how.signers.forEach(function (o) {
      var line = text('div', 'champs-cert__line');
      var mark = text('div', 'champs-cert__mark');
      if (o.img) {
        var im = document.createElement('img');
        im.src = o.img;
        im.alt = 'Signature';
        mark.appendChild(im);
      }
      line.appendChild(mark);
      var label = o.name && o.title ? o.name + ', ' + o.title : (o.name || o.title || '');
      line.appendChild(text('span', null, label || '\u00a0'));
      sign.appendChild(line);
    });
    if (how.date && how.date.show) {
      var line = text('div', 'champs-cert__line champs-cert__line--date');
      var mark = text('div', 'champs-cert__mark');
      if (how.date.value) {
        var d = parseDate(how.date.value);
        mark.appendChild(text('span', 'champs-cert__date', d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear()));
      }
      line.appendChild(mark);
      line.appendChild(text('span', null, 'Date'));
      sign.appendChild(line);
    }
    frame.appendChild(sign);
    cert.appendChild(frame);
    return cert;
  }

  // "+1.2", "−0.4", "0.0"; nothing measured: a dash
  function windText(w) {
    if (w === null || w === undefined) { return '–'; }
    return (w > 0 ? '+' : w < 0 ? '−' : '') + Math.abs(w).toFixed(1);
  }

  // The back of a certificate: every championship result in detail, for
  // printing double-sided.
  function certificateBack(p) {
    var cert = text('section', 'champs-cert champs-cert--back');
    var frame = text('div', 'champs-cert__frame');
    var head = text('div', 'champs-cert__back-head');
    var words = text('div');
    words.appendChild(text('p', 'champs-cert__back-name', p.athlete));
    words.appendChild(text('p', 'champs-cert__back-sub',
      title(p.gender) + ' · Grade ' + p.grade + ' · Children’s Club Championships' +
      (data.season ? ' ' + data.season : '')));
    head.appendChild(words);
    var logo = document.createElement('img');
    logo.src = '/assets/img/logo.svg';
    logo.alt = '';
    logo.className = 'champs-cert__back-logo';
    head.appendChild(logo);
    frame.appendChild(head);

    // a Wind column only when one of the athlete's events measured it
    var windy = p.events.some(function (r) { return r.wind !== null && r.wind !== undefined; });
    var table = text('table', 'champs-cert__results');
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    [['Saturday', null], ['Event', null], ['Place', 'num'], ['Result', 'num']]
      .concat(windy ? [['Wind', 'num']] : []).concat([['Points', 'num']]).forEach(function (c) {
      var th = text('th', c[1], c[0]);
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    p.events.slice().sort(function (x, y) {
      return x.date.localeCompare(y.date) || eventRank(x.event) - eventRank(y.event);
    }).forEach(function (r) {
      var tr = document.createElement('tr');
      tr.appendChild(text('td', null, longDate(r.date) + ' ' + r.date.slice(0, 4)));
      var ev = text('th', null, r.event);
      ev.setAttribute('scope', 'row');
      tr.appendChild(ev);
      tr.appendChild(text('td', 'num', r.place ? ordinal(r.place) : '–'));
      tr.appendChild(text('td', 'num', r.mark || '–'));
      if (windy) {
        tr.appendChild(text('td', 'num champs-cert__results-wind', windText(r.wind)));
      }
      tr.appendChild(text('td', 'num champs-cert__results-pts', r.points));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    var tfoot = document.createElement('tfoot');
    var fr = document.createElement('tr');
    var total = text('th', null, 'Total · overall ' + (p.tied ? 'equal ' : '') + ordinal(p.rank) + ' in the grade');
    total.setAttribute('scope', 'row');
    total.colSpan = windy ? 5 : 4;
    fr.appendChild(total);
    fr.appendChild(text('td', 'num champs-cert__results-pts', p.points));
    tfoot.appendChild(fr);
    table.appendChild(tfoot);
    frame.appendChild(table);

    var scale = data.points.map(function (pt, i) {
      return ordinal(i + 1) + (i === data.points.length - 1 ? '+' : '') + ' ' + pt;
    }).join(' · ');
    var foot = text('div', 'champs-cert__back-foot');
    var notes = text('div');
    notes.appendChild(text('p', null, 'Places count North Canterbury athletes only, within the grade, so a place here ' +
                                      'is not the place in the whole race.'));
    if (windy) {
      notes.appendChild(text('p', null, 'Wind in metres per second: + is a following wind. Over +2.0 is ' +
                                        'wind-assisted, so the mark can’t be a record.'));
    }
    notes.appendChild(text('p', null, 'Points for each place: ' + scale + '.'));
    var seasonId = (controls('season')[0] || {}).value || '';
    var url = 'https://ncan.nz/club-champs/' + (seasonId ? '#/season/' + encodeURIComponent(seasonId) : '');
    notes.appendChild(text('p', 'champs-cert__back-url', url.replace(/^https:\/\//, '')));
    foot.appendChild(notes);
    if (window.NCANQR) {
      try { foot.appendChild(NCANQR.svg(url, { size: '22mm' })); } catch (e) { /* the address in words is enough */ }
    }
    frame.appendChild(foot);
    cert.appendChild(frame);
    return cert;
  }

  function printCertificates(people, back, signing) {
    var sheet = printSheet('certificates');
    var progress = seasonProgress();
    people.forEach(function (p) {
      sheet.appendChild(certificate(p, progress, signing));
      if (back) { sheet.appendChild(certificateBack(p)); }
    });
    printNow();
  }

  /* The certificate builder: options on the left (who, grade, girls or
     boys, starting from the page's filters), and on the right a preview of
     each certificate, to step through, with a summary of what will print. */
  function chooseCertificates() {
    var progress = seasonProgress();
    var box = NCANUI.dialog({ title: 'Print certificates', cls: 'champs-cert-dialog' });
    var body = text('div', 'champs-cert-dialog__body');
    var opts = text('div', 'champs-cert-dialog__opts');
    var view = text('div', 'champs-cert-dialog__view');
    body.appendChild(opts);
    body.appendChild(view);
    box.form.insertBefore(body, box.acts);

    function field(label, control) {
      var p = text('p', 'field');
      var lab = text('label', null, label);
      control.id = 'cert-' + label.toLowerCase().replace(/[^a-z]+/g, '-');
      lab.htmlFor = control.id;
      p.appendChild(lab);
      p.appendChild(control);
      opts.appendChild(p);
      return control;
    }

    // who
    var set = text('fieldset', 'champs-cert-dialog__choices');
    set.appendChild(text('legend', null, 'Who'));
    var WHO = [['leaders', 'The leader of each table'], ['top', 'The top three of each table'],
               ['all', 'Everyone in the standings'], ['one', 'One athlete']];
    var counts = {};
    WHO.forEach(function (w, i) {
      var lab = text('label', 'champs-cert-dialog__choice');
      var radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'cert-who';
      radio.value = w[0];
      radio.checked = i === 0;
      lab.appendChild(radio);
      lab.appendChild(document.createTextNode(' ' + w[1]));
      counts[w[0]] = lab.appendChild(text('span', 'champs-cert-dialog__count'));
      set.appendChild(lab);
    });
    opts.appendChild(set);
    var pickWrap = text('p', 'field champs-cert-dialog__pick');
    var pick = document.createElement('select');
    pick.setAttribute('aria-label', 'Athlete');
    pickWrap.appendChild(pick);
    set.appendChild(pickWrap);

    // narrow by grade and girls or boys, starting from the page's filters
    var grade = document.createElement('select');
    [['', 'All grades'], ['7-9', 'Grades 7–9'], ['10-14', 'Grades 10–14']].forEach(function (g) {
      var o = text('option', null, g[1]);
      o.value = g[0];
      grade.appendChild(o);
    });
    for (var g = 7; g <= 14; g++) {
      var o = text('option', null, 'Grade ' + g);
      o.value = String(g);
      grade.appendChild(o);
    }
    grade.value = gradeSel.value;
    field('Grade', grade);
    var gender = document.createElement('select');
    [['', 'Girls and boys'], ['girls', 'Girls'], ['boys', 'Boys']].forEach(function (x) {
      var o = text('option', null, x[1]);
      o.value = x[0];
      gender.appendChild(o);
    });
    gender.value = genderSel.value;
    field('Girls or boys', gender);
    var backLab = text('label', 'champs-cert-dialog__choice champs-cert-dialog__back');
    var backBox = document.createElement('input');
    backBox.type = 'checkbox';
    backBox.checked = true;
    backLab.appendChild(backBox);
    backLab.appendChild(document.createTextNode(' Results on the back (print double-sided)'));
    opts.appendChild(backLab);

    // signatures: up to two, each with its own title (Coach, Team manager or
    // Club president suggested, or anything typed), an optional name and an
    // optional signature image; then the date
    var signSet = text('fieldset', 'champs-cert-dialog__sign');
    signSet.appendChild(text('legend', null, 'Signatures'));
    var titles = document.createElement('datalist');
    titles.id = 'cert-sign-titles';
    ['Coach', 'Team manager', 'Club president'].forEach(function (t) {
      var o = document.createElement('option');
      o.value = t;
      titles.appendChild(o);
    });
    signSet.appendChild(titles);
    var signList = text('div', 'champs-cert-dialog__signers');
    signSet.appendChild(signList);
    var addSigner = text('button', 'btn btn--ghost btn--sm champs-cert-dialog__add', '+ Add a signature');
    addSigner.type = 'button';
    signSet.appendChild(addSigner);
    var signers = [];
    var MAX_SIGNERS = 2;

    function signerRow(startTitle) {
      var o = { title: startTitle, name: '', img: '' };
      signers.push(o);
      var row = text('div', 'field champs-cert-dialog__signer-more champs-cert-dialog__signer-box');
      var top = text('div', 'champs-cert-dialog__signer-top');
      var title = document.createElement('input');
      title.type = 'text';
      title.value = startTitle;
      title.placeholder = 'Title, e.g. Coach';
      title.setAttribute('aria-label', 'Signature title');
      title.setAttribute('list', titles.id);
      title.maxLength = 40;
      top.appendChild(title);
      var drop = text('button', 'btn btn--ghost btn--sm', 'Remove');
      drop.type = 'button';
      drop.title = 'Take this signature off the certificates';
      top.appendChild(drop);
      row.appendChild(top);
      var name = document.createElement('input');
      name.type = 'text';
      name.placeholder = 'Name (optional)';
      name.setAttribute('aria-label', 'Name under the signature');
      name.maxLength = 60;
      row.appendChild(name);
      var file = document.createElement('input');
      file.type = 'file';
      file.accept = 'image/png,image/jpeg,image/webp,image/svg+xml';
      file.hidden = true;
      var up = text('button', 'btn btn--ghost btn--sm', 'Upload signature');
      up.type = 'button';
      var clear = text('button', 'btn btn--ghost btn--sm', 'Clear');
      clear.type = 'button';
      clear.hidden = true;
      var thumb = text('img', 'champs-cert-dialog__sig');
      thumb.alt = 'Signature';
      thumb.hidden = true;
      var btns = text('div', 'champs-cert-dialog__sig-row');
      btns.appendChild(up);
      btns.appendChild(thumb);
      btns.appendChild(clear);
      btns.appendChild(file);
      row.appendChild(btns);
      signList.appendChild(row);

      title.addEventListener('input', function () { o.title = title.value.trim(); showOne(); });
      name.addEventListener('input', function () { o.name = name.value.trim(); showOne(); });
      up.addEventListener('click', function () { file.click(); });
      // kept in this page only, as a data: address, never sent anywhere
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        if (!f) { return; }
        if (f.size > 2 * 1024 * 1024) {
          NCANUI.tell('That image is too big', 'Use a signature image under 2 MB: a photo or scan cropped to the signature.');
          file.value = '';
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          o.img = String(reader.result);
          thumb.src = o.img;
          thumb.hidden = false;
          clear.hidden = false;
          up.textContent = 'Change';
          showOne();
        };
        reader.readAsDataURL(f);
      });
      clear.addEventListener('click', function () {
        o.img = '';
        file.value = '';
        thumb.hidden = true;
        thumb.removeAttribute('src');
        clear.hidden = true;
        up.textContent = 'Upload signature';
        showOne();
      });
      drop.addEventListener('click', function () {
        signers.splice(signers.indexOf(o), 1);
        row.remove();
        addSigner.hidden = signers.length >= MAX_SIGNERS;
        addSigner.focus();
        showOne();
      });
      addSigner.hidden = signers.length >= MAX_SIGNERS;
      return title;
    }
    signerRow('Coach');
    signerRow('Team manager');
    addSigner.addEventListener('click', function () {
      if (signers.length >= MAX_SIGNERS) { return; }
      // suggest a title not already used
      var used = signers.map(function (x) { return x.title; });
      var next = ['Coach', 'Team manager', 'Club president'].filter(function (t) { return used.indexOf(t) === -1; })[0] || '';
      signerRow(next).focus();
      showOne();
    });

    var dateRow = text('div', 'champs-cert-dialog__signer');
    var dateLab = text('label', 'champs-cert-dialog__choice');
    var dateBox = document.createElement('input');
    dateBox.type = 'checkbox';
    dateBox.checked = true;
    dateLab.appendChild(dateBox);
    dateLab.appendChild(document.createTextNode(' Date'));
    dateRow.appendChild(dateLab);
    var dateMore = text('div', 'field champs-cert-dialog__signer-more');
    var dateIn = document.createElement('input');
    dateIn.type = 'date';
    dateIn.setAttribute('aria-label', 'Date to print (leave empty for a blank line)');
    dateMore.appendChild(dateIn);
    dateMore.appendChild(text('span', 'champs-cert-dialog__hint', 'Leave empty for a blank line to write on.'));
    dateRow.appendChild(dateMore);
    signSet.appendChild(dateRow);
    dateBox.addEventListener('change', function () { dateMore.hidden = !dateBox.checked; showOne(); });
    dateIn.addEventListener('input', function () { showOne(); });
    dateIn.addEventListener('change', function () { showOne(); });
    opts.appendChild(signSet);

    function signing() {
      return { signers: signers.map(function (x) { return { title: x.title, name: x.name, img: x.img }; }),
               date: { show: dateBox.checked, value: dateIn.value } };
    }
    opts.appendChild(text('p', 'champs-cert-dialog__hint',
      'One A4 landscape page each, with the athlete’s full name, overall place, points and events.'));

    // preview and summary
    // front or back of the certificate shown
    var sides = text('div', 'champs-cert-dialog__sides');
    var side = 'front';
    var sideBtns = ['front', 'back'].map(function (k) {
      var b = text('button', 'btn btn--ghost btn--sm', k === 'front' ? 'Front' : 'Back');
      b.type = 'button';
      b.addEventListener('click', function () { side = k; showOne(); });
      sides.appendChild(b);
      return b;
    });
    view.appendChild(sides);
    var stage = text('div', 'champs-cert-preview');
    stage.setAttribute('aria-label', 'Preview');
    view.appendChild(stage);
    var nav = text('div', 'champs-cert-dialog__nav');
    var prev = text('button', 'btn btn--ghost btn--sm', '‹ Previous');
    prev.type = 'button';
    var where = text('span', 'champs-cert-dialog__where');
    where.setAttribute('aria-live', 'polite');
    var next = text('button', 'btn btn--ghost btn--sm', 'Next ›');
    next.type = 'button';
    nav.appendChild(prev);
    nav.appendChild(where);
    nav.appendChild(next);
    view.appendChild(nav);
    var summary = text('div', 'champs-cert-dialog__summary');
    view.appendChild(summary);

    var no = text('button', 'btn btn--ghost btn--sm', 'Cancel');
    no.type = 'button';
    no.addEventListener('click', function () { box.dialog.close(); });
    box.acts.appendChild(no);
    var yes = text('button', 'btn btn--sm', 'Print');
    yes.type = 'submit';
    box.acts.appendChild(yes);

    var people = [], chosen = [], at = 0;

    function who() { return box.form.querySelector('input[name="cert-who"]:checked').value; }

    function filters() {
      var gv = grade.value, isGroup = gv.indexOf('-') !== -1;
      return { grade: gv && !isGroup ? parseInt(gv, 10) : null, group: isGroup ? gv : null,
               gender: gender.value, event: '', eventPart: '', needle: '' };
    }

    function fit() {
      var cert = stage.firstChild;
      if (cert && cert.offsetWidth) {
        stage.style.setProperty('--cert-scale', stage.clientWidth / cert.offsetWidth);
      }
    }

    function showOne() {
      stage.textContent = '';
      prev.disabled = at <= 0;
      next.disabled = at >= chosen.length - 1;
      nav.hidden = chosen.length < 2;
      if (!chosen.length) {
        stage.appendChild(text('p', 'champs-cert-preview__none', 'No one to print for that choice.'));
        where.textContent = '';
        return;
      }
      if (!backBox.checked) { side = 'front'; }
      sides.hidden = !backBox.checked;
      sideBtns.forEach(function (b, i) {
        b.setAttribute('aria-pressed', String((i === 0) === (side === 'front')));
      });
      stage.appendChild(side === 'back' ? certificateBack(chosen[at]) : certificate(chosen[at], progress, signing()));
      where.textContent = (at + 1) + ' of ' + chosen.length;
      fit();
    }

    function refresh(keepPick) {
      people = certificatePeople(filters());
      var groups = {
        leaders: people.filter(function (p) { return p.rank === 1; }),
        top: people.filter(function (p) { return p.rank <= 3; }),
        all: people
      };
      Object.keys(groups).forEach(function (k) { counts[k].textContent = ' (' + groups[k].length + ')'; });
      counts.one.textContent = '';

      var was = keepPick ? pick.value : '';
      pick.textContent = '';
      people.forEach(function (p, i) {
        var o = text('option', null, p.athlete + ' · ' + title(p.gender) + ' ' + p.grade + ' · ' + ordinal(p.rank));
        o.value = String(i);
        pick.appendChild(o);
      });
      if (was && +was < people.length) { pick.value = was; }
      pickWrap.hidden = who() !== 'one';

      chosen = who() === 'one' ? (people.length ? [people[+pick.value || 0]] : []) : groups[who()];
      at = 0;

      // the summary: how many, and how they split by place
      summary.textContent = '';
      var n = chosen.length;
      summary.appendChild(text('p', 'champs-cert-dialog__total',
        n ? n + ' certificate' + (n === 1 ? '' : 's') + ' · ' + (backBox.checked ? 2 * n : n) +
            ' A4 landscape page' + (n === 1 && !backBox.checked ? '' : 's')
          : 'Nothing to print'));
      if (n && backBox.checked) {
        summary.appendChild(text('p', 'champs-cert-dialog__note',
          'Each certificate is followed by its results: print double-sided, flipping on the long edge.'));
      }
      var split = {};
      chosen.forEach(function (p) {
        var key = p.rank <= 3 ? ordinal(p.rank) + ' place' : 'Achievement';
        split[key] = (split[key] || 0) + 1;
      });
      var tags = text('p', 'champs-cert-dialog__tags');
      Object.keys(split).forEach(function (k) {
        tags.appendChild(text('span', 'champs-tag', split[k] + ' × ' + k));
      });
      if (tags.childNodes.length) { summary.appendChild(tags); }
      var tables = {};
      chosen.forEach(function (p) { tables[p.gender + p.grade] = true; });
      if (n > 1) {
        summary.appendChild(text('p', 'champs-cert-dialog__note',
          'From ' + Object.keys(tables).length + ' table' + (Object.keys(tables).length === 1 ? '' : 's') +
          ', in grade order, girls then boys.'));
      }
      if (!progress.over && chosen.some(function (p) { return p.rank === 1; })) {
        summary.appendChild(text('p', 'champs-cert-dialog__note',
          'The season isn’t over, so leaders print as “First place”, not “Club Champion”.'));
      }
      yes.disabled = !n;
      yes.textContent = n > 1 ? 'Print ' + n : 'Print';
      showOne();
    }

    set.addEventListener('change', function () { refresh(true); });
    pick.addEventListener('change', function () { refresh(true); });
    grade.addEventListener('change', function () { refresh(false); });
    gender.addEventListener('change', function () { refresh(false); });
    backBox.addEventListener('change', function () { refresh(true); });
    prev.addEventListener('click', function () { if (at > 0) { at--; showOne(); } });
    next.addEventListener('click', function () { if (at < chosen.length - 1) { at++; showOne(); } });
    window.addEventListener('resize', fit);

    var go = false;
    box.form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!chosen.length) { return; }
      go = true;
      box.dialog.close();
    });
    // print once the dialog has gone, so it isn't in the printout
    box.dialog.addEventListener('close', function () {
      window.removeEventListener('resize', fit);
      if (go) { var list = chosen.slice(); var back = backBox.checked, how = signing(); setTimeout(function () { printCertificates(list, back, how); }, 0); }
    });
    box.show(yes);
    refresh(false);
  }

  certBtn.addEventListener('click', function () { if (data) { chooseCertificates(); } });

  if (window.NCAN && NCAN.me) {
    NCAN.me().then(function (who) {
      var staff = !!who && NCAN.atLeast(who, 'coach');
      certBtn.hidden = !staff;
    }, function () { /* not signed in: no certificates */ });
  }

  window.addEventListener('afterprint', function () { document.body.classList.remove('champs-printing'); });

  /* Points explainer ---------------------------------------------------- */

  function renderPoints() {
    var scale = data.points;
    var items = scale.map(function (p, i) {
      var place = i === scale.length - 1 ? ordinal(i + 1) + ' or beyond' : ordinal(i + 1);
      return place + ': ' + p + ' point' + (p === 1 ? '' : 's');
    });
    var cards = [
      ['Points per placing', items.join(' · ')],
      ['Event champions', 'The winner of each championship event in each grade is recognised at ' +
                          'Tuesday training night.'],
      ['Club champions', 'Points add up over the season. The athlete with the most in each grade ' +
                         'is club champion, celebrated at prize-giving.']
    ];
    pointsOut.textContent = '';
    cards.forEach(function (c) {
      var li = text('li', 'honour');
      li.appendChild(text('h3', null, c[0]));
      li.appendChild(text('p', null, c[1]));
      pointsOut.appendChild(li);
    });
  }

  /* Start --------------------------------------------------------------- */

  controls('grade').forEach(function (sel) {
    var groups = text('optgroup');
    groups.label = 'Age groups';
    [['7-9', 'Grades 7–9'], ['10-14', 'Grades 10–14']].forEach(function (pair) {
      var opt = text('option', null, pair[1]);
      opt.value = pair[0];
      groups.appendChild(opt);
    });
    sel.appendChild(groups);
    var grades = text('optgroup');
    grades.label = 'Grades';
    for (var g = 7; g <= 14; g++) {
      var opt = text('option', null, 'Grade ' + g);
      opt.value = String(g);
      grades.appendChild(opt);
    }
    sel.appendChild(grades);
  });

  /* The event list comes from the programme, sprints first and field
     events last, so it reads in the same order as a meeting. */
  var EVENT_ORDER = ['60m', '100m', '200m', '400m', '600m', '800m', '1000m', '1500m',
                     'Hurdles', 'Race Walk', 'Shot Put', 'Discus', 'Javelin',
                     'Long Jump', 'High Jump', 'Triple Jump'];
  // an event's place in that order: '80m Hurdles' goes with Hurdles; unknown events last
  function eventRank(ev) {
    var i = EVENT_ORDER.indexOf(ev);
    if (i === -1) {
      EVENT_ORDER.some(function (o, j) { if (ev.indexOf(o) !== -1) { i = j; return true; } return false; });
    }
    return i === -1 ? 999 : i;
  }
  function fillEvents() {
    var seen = {};
    data.meetings.forEach(function (m) {
      ['girls', 'boys'].forEach(function (gender) {
        GROUPS.forEach(function (group) {
          eventsAt(m, gender, group).forEach(function (ev) { seen[ev] = true; });
        });
      });
    });
    var list = Object.keys(seen).sort(function (a, b) {
      var ia = EVENT_ORDER.indexOf(a), ib = EVENT_ORDER.indexOf(b);
      if (ia === -1) { ia = 999; }
      if (ib === -1) { ib = 999; }
      return ia - ib || a.localeCompare(b);
    });
    eventNames = list;
  }
  function renderFiltered() {
    dayOpen = {};
    var off = !isFiltered(currentFilters());
    controls('clear').forEach(function (btn) { btn.disabled = off; });
    if (!data) { return; }
    renderStandings();
    renderResults();
  }

  // The standings bar holds the filters; the results bar mirrors it.
  function setFilter(kind, value) {
    controls(kind).forEach(function (el) {
      if (el.value !== value) { el.value = value; }
    });
  }

  ['grade', 'gender', 'event', 'text'].forEach(function (kind) {
    controls(kind).forEach(function (el) {
      el.addEventListener(kind === 'text' || kind === 'event' ? 'input' : 'change', function () {
        setFilter(kind, el.value);
        renderFiltered();
      });
    });
  });

  function clearFilters() {
    setFilter('grade', '');
    setFilter('gender', '');
    setFilter('event', '');
    setFilter('text', '');
    renderFiltered();
  }

  controls('clear').forEach(function (btn) {
    btn.addEventListener('click', function () {
      clearFilters();
      // back to the search box in the bar that was used
      btn.closest('.records-bar').querySelector('[data-filter="text"]').focus();
    });
  });
  renderFiltered();

  // A standings link to a result the filters are hiding clears them first,
  // so the link always lands on its row.
  // res-2026-10-31-girls-... and results-2026-10-31 both carry the Saturday's date
  function dateIn(id) {
    var m = /(\d{4}-\d{2}-\d{2})/.exec(id);
    return m ? m[1] : '';
  }

  // open the Saturday holding this id, and (unless told not to) scroll to it
  function reveal(id, noScroll) {
    var el = document.getElementById(id);
    var day = el && (el.matches('details.champs-day') ? el : el.closest('details.champs-day'));
    if (day && !day.open) { day.open = true; dayOpen[dateIn(id)] = true; }
    if (el && !noScroll) { el.scrollIntoView(); }
    return el;
  }

  // a result row jumped to stands out for a moment (the CSS's .is-target)
  function flash(row) {
    Array.prototype.forEach.call(document.querySelectorAll('.champs-results tr.is-target'), function (r) {
      r.classList.remove('is-target');
    });
    if (!row || row.tagName !== 'TR') { return; }
    row.classList.add('is-target');
    Array.prototype.forEach.call(row.children, function (cell) {
      cell.style.animation = 'none';
      void cell.offsetWidth;
      cell.style.animation = '';
    });
  }

  /* The address: #/season/2026-27, then optionally a part of the page:
     #/season/2026-27/standings, .../results-2026-10-31, .../res-2026-10-31-... */
  var seasonId = '';
  function route() {
    var m = /^#\/season\/(\d{4}-\d{2})(?:\/([A-Za-z][\w-]*))?$/.exec(location.hash);
    return m ? { season: m[1], part: m[2] || '' } : null;
  }
  // arriving: straight there, as a link to a part of the page does; within the page: smoothly
  function goTo(part, arriving) {
    if (!part) { return; }
    var how = arriving ? { behavior: 'instant' } : undefined;
    if (/^res(ults)?-/.test(part)) {
      var row = reveal(part, true);
      if (row) { row.scrollIntoView(how); }
      flash(row);
      return;
    }
    var el = document.getElementById(part);
    if (el) { el.scrollIntoView(how); }
  }
  function setAddress(part) {
    if (window.history && history.replaceState) {
      history.replaceState(null, '', location.pathname + '#/season/' + seasonId + (part ? '/' + part : ''));
    }
  }
  window.addEventListener('hashchange', function () {
    var now = route();
    if (!now) {
      // a plain in-page link (#standings, #res-..., the skip link's #main): keep the season
      var part = location.hash.slice(1);
      setAddress(part);
      goTo(part);
      return;
    }
    if (now.season !== seasonId) {
      var known = seasons.some(function (x) { return x.id === now.season; });
      if (known) { loadSeason(now.season, true).catch(failed); }
      return;
    }
    goTo(now.part);
  });

  standingsOut.addEventListener('click', function (event) {
    var link = event.target.closest('a.champs-event');
    if (!link) { return; }
    event.preventDefault();
    var id = link.getAttribute('href').slice(1);
    if (!document.getElementById(id)) { clearFilters(); }
    var row = reveal(id, true);   // unfold its Saturday before jumping
    if (!row) { return; }
    var now = route();
    if (!now || now.part !== id) {
      location.hash = id;         // a jump: kept as #/season/.../<row>, scrolls and highlights it
    } else {
      // the same link again: the address doesn't change, so replay it by hand
      row.scrollIntoView();
      flash(row);
    }
  });

  /* Event dropdown ----------------------------------------------------
     A text box with its own list underneath: click or arrow down to see
     every event, type to narrow it, Enter or a click to choose. (The
     browser's built-in suggestion list can't be positioned, and some
     browsers open it well away from the box.) */
  function combobox(input) {
    var list = document.getElementById(input.getAttribute('aria-controls'));
    var active = -1;

    function options() { return Array.prototype.slice.call(list.children); }

    function highlight(i) {
      var opts = options();
      active = opts.length ? (i + opts.length) % opts.length : -1;
      opts.forEach(function (li, n) { li.setAttribute('aria-selected', n === active ? 'true' : 'false'); });
      if (active >= 0) {
        input.setAttribute('aria-activedescendant', opts[active].id);
        opts[active].scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function open(showAll) {
      var typed = showAll ? '' : input.value.trim().toLowerCase();
      var exact = eventNames.some(function (n) { return n.toLowerCase() === typed; });
      list.textContent = '';
      eventNames.forEach(function (name, i) {
        // once a whole event is chosen, the list offers every event again
        if (typed && !exact && name.toLowerCase().indexOf(typed) === -1) { return; }
        var li = text('li', 'champs-combo__option', name);
        li.id = list.id + '-' + i;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        if (name.toLowerCase() === typed) { li.classList.add('is-current'); }
        list.appendChild(li);
      });
      list.hidden = !list.children.length;
      input.setAttribute('aria-expanded', list.hidden ? 'false' : 'true');
      active = -1;
      input.removeAttribute('aria-activedescendant');
    }

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    }

    function choose(name) {
      input.value = name;
      setFilter('event', name);
      renderFiltered();
      close();
    }

    input.addEventListener('focus', function () { open(true); });
    input.addEventListener('click', function () { if (list.hidden) { open(true); } });
    input.addEventListener('input', function () { open(false); });
    input.addEventListener('blur', function () { setTimeout(close, 120); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) { open(true); }
        highlight(e.key === 'ArrowDown' ? active + 1 : (active < 0 ? -1 : active - 1));
      } else if (e.key === 'Enter') {
        if (!list.hidden && active >= 0) {
          e.preventDefault();
          choose(options()[active].textContent);
        }
      } else if (e.key === 'Escape' && !list.hidden) {
        e.preventDefault();
        close();
      }
    });
    // mousedown, so the choice lands before the box loses focus
    list.addEventListener('mousedown', function (e) {
      var li = e.target.closest('li');
      if (!li) { return; }
      e.preventDefault();
      choose(li.textContent);
    });
  }

  programmeOut.addEventListener('click', function (event) {
    var day = event.target.closest('a[data-date]');
    if (day) {
      event.preventDefault();
      var id = 'results-' + day.getAttribute('data-date');
      if (!document.getElementById(id)) { clearFilters(); }
      reveal(id);
      return;
    }
    var link = event.target.closest('a[data-event]');
    if (!link) { return; }
    event.preventDefault();
    setFilter('text', '');
    setFilter('event', link.getAttribute('data-event'));
    setFilter('gender', link.getAttribute('data-gender'));
    setFilter('grade', link.getAttribute('data-group'));
    renderFiltered();
    document.getElementById('results').scrollIntoView();
  });

  controls('event').forEach(combobox);

  function getJson(url) {
    // with the sign-in cookie: signed in, the names are full; otherwise initial and surname
    return fetch(url, { cache: 'no-cache', credentials: 'include' }).then(function (res) {
      if (!res.ok) { throw new Error('HTTP ' + res.status); }
      return res.json();
    });
  }

  // switching season starts the filters afresh: last year's grade 9 is not this year's
  function resetFilters() {
    ['grade', 'gender', 'event', 'text'].forEach(function (kind) { setFilter(kind, ''); });
  }

  // opening: the first load, when a #result in the address should be honoured
  function loadSeason(id, opening) {
    var season = seasons.filter(function (x) { return x.id === id; })[0] || seasons[0];
    setFilter('season', season.id);
    resetFilters();
    data = null;
    renderFiltered();
    status.textContent = 'Loading the ' + season.label + ' championships…';
    standingsOut.textContent = '';
    resultsOut.textContent = '';
    resultsStatus.textContent = '';
    updated.textContent = '';
    document.getElementById('champs-season').textContent = season.label;

    // The address always names the season, newest included, so any link copied
    // from it keeps pointing at that season after a newer one is added.
    // Switching season drops a #result, which belonged to the season left behind.
    var asked = route();
    seasonId = season.id;
    setAddress(opening && asked && asked.season === season.id ? asked.part : '');

    if (window.ChampsReview) { ChampsReview.season(season.id); }
    // Switching quickly, an earlier season's reply can arrive after a later one's:
    // only the season still chosen is shown (a late reply, or its error, is dropped)
    var stale = function () { return seasonId !== season.id; };
    return getJson(API + '/' + season.id).then(function (json) {
      if (stale()) { return; }
      data = json;
      document.getElementById('champs-names').hidden = json.full_names !== false;
      data.meetings = (data.meetings || []).slice().sort(function (a, b) {
        return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
      });
      if (data.season) {
        document.getElementById('champs-season').textContent = data.season;
      }
      var problems = prepare();
      fillEvents();
      renderStandings();
      renderProgramme();
      renderResults();
      renderPoints();
      // a link to a result, a Saturday or a part of the page opens it on arrival
      var arrived = route();
      if (opening && arrived && arrived.part) { goTo(arrived.part, true); }

      var note = data.updated ? 'Last updated ' + shortDate(data.updated) + ' ' +
                                parseDate(data.updated).getFullYear() + '.' : '';
      if (problems.length) {
        if (window.console) { problems.forEach(function (p) { console.warn(season.id + ': ' + p); }); }
        note += ' ' + problems.length + ' result' + (problems.length === 1 ? ' was' : 's were') +
                ' left out because ' + (problems.length === 1 ? 'it does' : 'they do') +
                ' not match the programme.';
      }
      if (unlinked) {
        note += ' ' + unlinked + ' result' + (unlinked === 1 ? ' has' : 's have') +
                ' no link to the official results yet.';
      }
      var odd = names.filter(function (n, i) { return names.indexOf(n) === i; });
      if (odd.length) {
        if (window.console) { console.warn(season.id + ': not full names: ' + odd.join(', ')); }
        note += ' Check ' + (odd.length === 1 ? 'this name, which does' : 'these names, which do') +
                ' not look like a full name: ' + odd.join(', ') + '.';
      }
      updated.textContent = note;
    }, function (err) {
      if (stale()) { return; }
      throw err;
    });
  }


  // the newest season with a programme; if none has one yet, the newest of all
  function defaultSeason(i) {
    if (i >= seasons.length) { return Promise.resolve(seasons[0].id); }
    return Promise.resolve(seasons[i].programme ? seasons[i].id : defaultSeason(i + 1));
  }

  function failed() {
    status.textContent = 'Sorry, the championships could not be loaded. Please try again later.';
    programmeOut.textContent = '';
    resultsOut.textContent = '';
  }

  controls('season').forEach(function (sel) {
    sel.addEventListener('change', function () {
      loadSeason(sel.value).catch(failed);
    });
  });

  getJson(API)
    .then(function (index) {
      seasons = (index.seasons || []).filter(function (x) { return x && x.id; });
      if (!seasons.length) { throw new Error('no seasons'); }
      controls('season').forEach(function (sel) {
        seasons.forEach(function (x) {
          var opt = text('option', null, x.label || x.id);
          opt.value = x.id;
          sel.appendChild(opt);
        });
      });
      // #/season/2026-27; an old address's ?season=2026-27 (and its #part) becomes that;
      // a plain #part with no season is the newest season's
      var r = route();
      var asked = r ? r.season : new URLSearchParams(location.search).get('season');
      if (!r && window.history && history.replaceState) {
        var part = location.hash.slice(1);
        history.replaceState(null, '', location.pathname + (asked ? '#/season/' + asked + (part ? '/' + part : '')
                                                                   : (part ? '#' + part : '')));
      }
      var known = seasons.some(function (x) { return x.id === asked; });
      return (known ? Promise.resolve(asked) : defaultSeason(0)).then(function (id) {
        return loadSeason(id, true);
      });
    })
    .catch(failed);
}());
