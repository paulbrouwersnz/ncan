/*
  The athlete page's address: what it says, and how to write it.

    /athlete/#/sam-brown                               the page
    /athlete/#/sam-brown/track                         a tab
    /athlete/#/sam-brown/track/pbs                     Track and field's Personal bests (or charts)
    /athlete/#/sam-brown/track/2025-26                 one season
    /athlete/#/sam-brown/track/2025-11-07              one meeting day
    /athlete/#/sam-brown/track/club                    representing North Canterbury (other-teams: anyone else)
    /athlete/#/sam-brown/track/wind-legal              wind-legal marks only
    /athlete/#/sam-brown/track/charts/2025-26/long-jump  any of them together, and one event last
    /athlete/#/sam-brown/track/events-100m+200m        some events switched off: the ones shown
    /athlete/#/sam-brown/xc/2025-26                    Cross country and road, one season
    /athlete/#/sam-brown/chart/long-jump               an enlarged chart
    /athlete/#/sam-brown/chart/long-jump/2025-26       its dates: one season, last-12-months,
                                                       or from-2025-10-01 and/or to-2026-02-28
    /athlete/#/sam-brown/seasons/2025-26/card          a season's card, open
    /athlete/#/sam-brown/track/pbs/long-jump/card      an event's PB card, open (only for the
                                                       people who may share for the athlete)
    /athlete/#/sam-brown/parkrun/chart/parkrun-5-km    an enlarged parkrun chart (age-grade, or on
                                                       junior-parkrun junior-parkrun-2-km), and its
                                                       dates: a calendar year (2025), last-12-months,
                                                       or from-2025-01-01 and/or to-2025-06-30

  After the tab, each part is known by its shape, so the order never matters when
  reading; written, it is always view, season or day, team, wind, event. Results is
  the default view and is never written. A part the page doesn't know is ignored.
  Seasons are written 2025-26 for the 2025/26 season (the Club champs page's way).

  Every address the page has made before still reads the same: #/sam-brown/track/long-jump,
  #/sam-brown/track/pbs/long-jump, old section names such as #/sam-brown/out-of-stadia
  (athlete.js maps those to their tabs), numbers for names, and so on.

  Kept apart from athlete.js so the Node tests can check it
  (tests/js/athlete-address.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANAthleteAddress = api; }
}(this, function () {
  'use strict';

  var VIEWS = ['results', 'pbs', 'charts'];
  var TEAMS = { club: 'club', 'other-teams': 'rep' };          // part -> the Representing filter's value
  var TEAM_PART = { club: 'club', rep: 'other-teams' };        // and back
  var WORD = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  // '2025/26' <-> '2025-26'
  function seasonPart(season) {
    var m = /^(\d{4})\/(\d{2})$/.exec(season || '');
    return m ? m[1] + '-' + m[2] : '';
  }
  function seasonOfPart(part) {
    var m = /^(\d{4})-(\d{2})$/.exec(part || '');
    return m ? m[1] + '/' + m[2] : '';
  }
  function isDay(part) { return /^\d{4}-\d{2}-\d{2}$/.test(part || ''); }

  function empty(id) {
    return { id: id, section: '', view: '', season: '', day: '', team: '', wind: false, event: '', chart: '',
             card: false, range: '', from: '', to: '', pchart: '', year: '', events: [] };
  }

  // what an address names, or null when it names no athlete
  function parse(hash) {
    hash = String(hash || '');
    // an enlarged chart, and its dates: #/sam-brown/chart/100m-hurdles/2025-26
    var c = /^#\/([a-z0-9]+(?:-[a-z0-9]+)*)\/chart\/([a-z0-9]+(?:-[a-z0-9]+)*)((?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)\/?$/.exec(hash);
    if (c) {
      var z = empty(c[1]);
      z.chart = c[2];
      (c[3] || '').split('/').slice(1).forEach(function (part) {
        var d = /^(from|to)-(\d{4}-\d{2}-\d{2})$/.exec(part);
        if (seasonOfPart(part)) { if (!z.season) { z.season = seasonOfPart(part); } }
        else if (part === 'last-12-months') { z.range = 'year'; }
        else if (d) { if (!z[d[1]]) { z[d[1]] = d[2]; } }
      });
      return z;
    }
    var m = /^#\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/([A-Za-z][\w-]*)((?:\/[a-z0-9]+(?:[-+][a-z0-9]+)*)*))?\/?$/.exec(hash);
    if (!m) { return null; }
    var out = empty(m[1]);
    out.section = m[2] || '';
    var charted = false;     // after 'chart': an enlarged parkrun chart, then its dates
    (m[3] || '').split('/').slice(1).forEach(function (part) {
      // the events shown, when some are switched off: events-100m+200m+long-jump
      var ev = /^events-([a-z0-9]+(?:[-+][a-z0-9]+)*)$/.exec(part);
      if (ev && !charted) { if (!out.events.length) { out.events = ev[1].split('+'); } return; }
      if (!WORD.test(part)) { return; }
      if (part === 'chart' && !charted) { charted = true; return; }
      if (charted) {
        var d = /^(from|to)-(\d{4}-\d{2}-\d{2})$/.exec(part);
        if (!out.pchart) { out.pchart = part; }
        else if (part === 'last-12-months') { out.range = 'year'; }
        else if (/^\d{4}$/.test(part)) { if (!out.year) { out.year = part; } }
        else if (d) { if (!out[d[1]]) { out[d[1]] = d[2]; } }
        return;
      }
      if (VIEWS.indexOf(part) !== -1) { if (!out.view) { out.view = part; } }
      else if (seasonOfPart(part)) { if (!out.season) { out.season = seasonOfPart(part); } }
      else if (isDay(part)) { if (!out.day) { out.day = part; } }
      else if (TEAMS[part]) { if (!out.team) { out.team = TEAMS[part]; } }
      else if (part === 'wind-legal') { out.wind = true; }
      else if (part === 'card') { out.card = true; }
      else if (!out.event) { out.event = part; }
    });
    return out;
  }

  // the address for a state: { id, tab, view, season, day, team, wind, event, events }
  function build(s) {
    var parts = ['#', s.id];
    if (s.tab) {
      parts.push(s.tab);
      if (s.view && s.view !== 'results' && VIEWS.indexOf(s.view) !== -1) { parts.push(s.view); }
      if (s.day && isDay(s.day)) { parts.push(s.day); }
      else if (seasonPart(s.season)) { parts.push(seasonPart(s.season)); }
      if (TEAM_PART[s.team]) { parts.push(TEAM_PART[s.team]); }
      if (s.wind) { parts.push('wind-legal'); }
      if (s.event && WORD.test(s.event)) { parts.push(s.event); }
      else if (s.events && s.events.length && s.events.every(function (e) { return WORD.test(e); })) {
        parts.push('events-' + s.events.join('+'));
      }
      if (s.card && s.tab === 'seasons' && seasonPart(s.season)) { parts.push('card'); }
      if (s.card && s.tab === 'track' && s.view === 'pbs' && s.event && WORD.test(s.event)) { parts.push('card'); }
    }
    return parts.join('/');
  }

  // an enlarged chart's address: { id, chart, season } for one season, { range: 'year' } for
  // the last 12 months, { from, to } for picked dates (either may be empty); else all its dates
  function buildChart(s) {
    var parts = ['#', s.id, 'chart', s.chart];
    if (seasonPart(s.season)) { parts.push(seasonPart(s.season)); }
    else if (s.range === 'year') { parts.push('last-12-months'); }
    else {
      if (isDay(s.from)) { parts.push('from-' + s.from); }
      if (isDay(s.to)) { parts.push('to-' + s.to); }
    }
    return parts.join('/');
  }

  // an enlarged parkrun chart's address: { id, tab, chart, year } for a calendar year,
  // { range: 'year' } for the last 12 months, { from, to } for picked dates; else all its dates
  function buildParkrunChart(s) {
    var parts = ['#', s.id, s.tab, 'chart', s.chart];
    if (/^\d{4}$/.test(s.year || '')) { parts.push(s.year); }
    else if (s.range === 'year') { parts.push('last-12-months'); }
    else {
      if (isDay(s.from)) { parts.push('from-' + s.from); }
      if (isDay(s.to)) { parts.push('to-' + s.to); }
    }
    return parts.join('/');
  }

  // what follows the athlete in an address ('/track/2025-26' of '#/123/track/2025-26')
  function rest(hash) {
    var m = /^#\/[^/]+(\/.*)?$/.exec(String(hash || ''));
    return m && m[1] ? m[1] : '';
  }

  return { parse: parse, build: build, buildChart: buildChart, buildParkrunChart: buildParkrunChart, rest: rest, seasonPart: seasonPart, seasonOfPart: seasonOfPart,
           VIEWS: VIEWS };
}));
