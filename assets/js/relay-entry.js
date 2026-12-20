/*
  relay-entry.js - "Type in a relay team" on the hand-entered results page
  (/admin/hand-results/, Upload tab): the team's event, name, time and place, then its
  runners in running order, turned into rows for the upload box (one row per runner,
  checked and added like any other rows).

  On the track a relay has four legs: each runner's row has the relay event
  ("4x100m Relay") and the team's time as the result. Off the track (cross country,
  road, trail) each runner's row has the leg's distance as the event and their split
  as the result, with the team's time beside it. A runner left blank is skipped: the
  others keep their leg numbers. The API makes the team from the rows
  (ncan/relays.py hand_teams).
*/
(function (root) {
  'use strict';

  var COLUMNS = ['athlete', 'event', 'result', 'gender', 'grade', 'place', 'of', 'leg', 'legs',
                 'team time', 'team name'];

  function cell(v) {
    var s = v == null ? '' : String(v).trim();
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // The header's columns, lowercased: split on tabs when it has any (pasted from a spreadsheet).
  function headerOf(line) {
    var sep = line.indexOf('\t') >= 0 ? '\t' : ',';
    return line.split(sep).map(function (c) { return c.trim().replace(/^"|"$/g, '').toLowerCase(); });
  }

  /* team: {track, event, name, gender, grade, time, place, of, distance};
     legs: [{athlete, split}] in running order. Returns {rows: [[...]], problems: [...]}, each
     row in COLUMNS order. */
  function rowsFor(team, legs) {
    var problems = [];
    var track = !!team.track;
    var named = (legs || []).filter(function (l) { return l && (l.athlete || '').trim(); });
    if (track && !(team.event || '').trim()) { problems.push('Give the relay event, for example 4x100m Relay.'); }
    if (track && team.event && !/relay/i.test(team.event)) { problems.push('A track relay event ends in “Relay”, for example 4x100m Relay.'); }
    if (!track && !(team.distance || '').trim()) { problems.push('Give each leg’s distance, for example 2000m.'); }
    if (!(team.time || '').trim()) { problems.push('Give the team’s time.'); }
    if (!named.length) { problems.push('Give at least one runner.'); }
    if (!track) {
      named.forEach(function (l) {
        if (!(l.split || '').trim()) { problems.push('Give ' + l.athlete.trim() + '’s split.'); }
      });
    }
    var n = (legs || []).length;
    var rows = [];
    (legs || []).forEach(function (l, i) {
      if (!l || !(l.athlete || '').trim()) { return; }
      rows.push([l.athlete, track ? team.event : team.distance, track ? team.time : l.split,
                 team.gender, team.grade, team.place, team.of, i + 1, n, team.time, team.name]);
    });
    return { rows: problems.length ? [] : rows, problems: problems };
  }

  /* The upload box's text with the rows added: a header first when the box is empty;
     otherwise each row is laid out in the box's own columns. Returns {text} or {problem}. */
  function addTo(text, rows) {
    var body = (text || '').replace(/\s+$/, '');
    if (!body) {
      return { text: [COLUMNS.map(cell).join(',')].concat(rows.map(function (r) {
        return r.map(cell).join(',');
      })).join('\n') + '\n' };
    }
    var first = body.split(/\r?\n/)[0];
    var head = headerOf(first);
    var at = function (c) {
      var i = head.indexOf(c);
      if (i < 0 && c === 'result') { i = head.indexOf('mark'); }
      if (i < 0 && c === 'team time') { i = head.indexOf('team mark'); }
      return i;
    };
    var missing = COLUMNS.filter(function (c) { return at(c) < 0; });
    if (missing.length) {
      return { problem: 'The rows already in the box have no ' + missing.join(', ') +
        ' column' + (missing.length === 1 ? '' : 's') + '. Add ' + (missing.length === 1 ? 'it' : 'them') +
        ' to the header, or add the relay to an empty box.' };
    }
    var sep = first.indexOf('\t') >= 0 ? '\t' : ',';
    var lines = rows.map(function (r) {
      var out = head.map(function () { return ''; });
      COLUMNS.forEach(function (c, i) { out[at(c)] = sep === '\t' ? String(r[i] == null ? '' : r[i]) : cell(r[i]); });
      return out.join(sep);
    });
    return { text: body + '\n' + lines.join('\n') + '\n' };
  }

  var helpers = { COLUMNS: COLUMNS, rowsFor: rowsFor, addTo: addTo, headerOf: headerOf };
  if (typeof module !== 'undefined' && module.exports) { module.exports = helpers; return; }

  // ---------------------------------------------------------------- the page
  var $ = function (x) { return document.getElementById(x); };
  function el(tag, cls, text) { return root.NCANUI.el(tag, cls, text); }

  function track() { return !$('hr-up-oos').value; }

  function drawLegs() {
    var box = $('hr-rl-legs');
    var keep = Array.prototype.map.call(box.querySelectorAll('.hr-rl-leg'), function (row) {
      return { athlete: row.querySelector('.hr-rl-athlete').value, split: row.querySelector('.hr-rl-split').value };
    });
    var n = track() ? 4 : Math.max(2, Math.min(10, parseInt($('hr-rl-n').value, 10) || 4));
    box.textContent = '';
    for (var i = 0; i < n; i++) {
      var row = el('div', 'hr-rl-leg');
      var a = el('p', 'field field--grow');
      var al = el('label', null, 'Leg ' + (i + 1) + ' runner');
      al.htmlFor = 'hr-rl-a' + i;
      var ai = el('input', 'hr-rl-athlete');
      ai.type = 'text';
      ai.id = 'hr-rl-a' + i;
      ai.autocomplete = 'off';
      ai.value = (keep[i] || {}).athlete || '';
      a.appendChild(al);
      a.appendChild(ai);
      row.appendChild(a);
      var s = el('p', 'field');
      s.hidden = track();
      var sl = el('label', null, 'Split');
      sl.htmlFor = 'hr-rl-s' + i;
      var si = el('input', 'hr-rl-split');
      si.type = 'text';
      si.id = 'hr-rl-s' + i;
      si.placeholder = '7:42';
      si.value = (keep[i] || {}).split || '';
      s.appendChild(sl);
      s.appendChild(si);
      row.appendChild(s);
      box.appendChild(row);
    }
  }

  function drawKind() {
    var t = track();
    $('hr-rl-event-f').hidden = !t;
    $('hr-rl-dist-f').hidden = t;
    $('hr-rl-n-f').hidden = t;
    $('hr-rl-kind').textContent = t
      ? 'On the track: four runners, each with the team’s time.'
      : 'Off the track (' + $('hr-up-oos').value.toLowerCase() + '): each runner’s split, with the team’s time beside it.';
    drawLegs();
  }

  function add() {
    var say = $('hr-rl-say');
    if ($('hr-up-file').files && $('hr-up-file').files.length) {
      say.textContent = 'A CSV file is chosen: clear it first, so the rows in the box are what’s checked.';
      return;
    }
    var v = function (id) { return ($(id).value || '').trim(); };
    var legs = Array.prototype.map.call($('hr-rl-legs').querySelectorAll('.hr-rl-leg'), function (row) {
      return { athlete: row.querySelector('.hr-rl-athlete').value, split: track() ? '' : row.querySelector('.hr-rl-split').value };
    });
    var got = rowsFor({ track: track(), event: v('hr-rl-event'), distance: v('hr-rl-dist'), name: v('hr-rl-name'),
                        gender: v('hr-rl-gender'), grade: v('hr-rl-grade'), time: v('hr-rl-time'),
                        place: v('hr-rl-place'), of: v('hr-rl-of') }, legs);
    if (got.problems.length) { say.textContent = got.problems.join(' '); return; }
    var box = $('hr-up-text');
    var out = addTo(box.value, got.rows);
    if (out.problem) { say.textContent = out.problem; return; }
    box.value = out.text;
    box.dispatchEvent(new Event('input'));     // anything checked before must be checked again
    say.textContent = 'Added ' + got.rows.length + ' row' + (got.rows.length === 1 ? '' : 's') +
      ' to the box. Add another team, or Check.';
    Array.prototype.forEach.call($('hr-rl-legs').querySelectorAll('input'), function (i) { i.value = ''; });
    ['hr-rl-name', 'hr-rl-time', 'hr-rl-place'].forEach(function (id) { $(id).value = ''; });
  }

  function start() {
    if (!$('hr-relay')) { return; }
    $('hr-up-oos').addEventListener('change', drawKind);
    $('hr-up-form').addEventListener('reset', function () { setTimeout(drawKind, 0); });   // Clear, or after adding
    $('hr-rl-n').addEventListener('change', drawLegs);
    $('hr-rl-add').addEventListener('click', add);
    drawKind();
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); } else { start(); }
  root.RelayEntry = helpers;
})(this);
