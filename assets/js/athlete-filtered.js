/*
  athlete-filtered.js - the athlete page's one line under its tabs that says what
  is filtered, wherever you are on the page, so a filter left on is never a
  surprise (the "Athlete pages: filters across pages" review, item 3).

  The filters belong to the visit, not to one tab: Track and field's season,
  Representing, wind-legal and event chips, and the season shared with Cross
  country and road. This line says which are on and where they apply:

    Track and field   Showing 2025/26 · North Canterbury · wind-legal marks · Clear
    Cross country     Showing 2025/26 · Clear
    parkrun           The season filter doesn't apply to parkrun, which goes by
                      calendar year.
    Latest, Seasons,  Filters are on for results (2025/26 · wind-legal), but
    Meetings          don't apply here. · Clear

  and, when a season was asked for that this sport has no results in (switching
  sport, or switching to a brother or sister who didn't compete that season):

    Ella has no track and field results in 2025/26, so all seasons are shown.

  Kept apart from athlete.js so the Node tests can check the wording
  (tests/js/athlete-filtered.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANAthleteFiltered = api; }
}(this, function () {
  'use strict';

  var SPORT_WORDS = { track: 'track and field results', xc: 'cross country or road races' };
  var TEAM_WORDS = { club: 'North Canterbury', rep: 'other teams' };

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // What's on, in Track and field's words: ['2025/26', 'North Canterbury', ...]
  function trackParts(s) {
    var parts = [];
    if (s.dayWords) { parts.push(s.dayWords); }
    else if (s.season) { parts.push(s.season); }
    if (s.team && TEAM_WORDS[s.team]) { parts.push(TEAM_WORDS[s.team]); }
    if (s.wind) { parts.push('wind-legal marks'); }
    if (s.only) { parts.push(s.only + ' only'); }
    else if (s.eventsOff) { parts.push(plural(s.eventsOff, 'event', 'events') + ' hidden'); }
    return parts;
  }

  /*
    The line for the tab shown. s:
      tab       overview | track | xc | parkrun | junior-parkrun | seasons | meetings
      season    the season chosen (shared by track and xc), '' for all
      shownSeason  the season this sport shows ('' when it has none of `season`)
      missed    a season asked for that this sport has no results in ('' if none)
      first     the athlete's first name, for a missed season
      dayWords  one meeting day shown, in words ('' if none)
      team, wind, only, eventsOff   Track and field's other filters
    Returns { text, clear } (clear: offer Clear filters), or null for no line.
  */
  function line(s) {
    s = s || {};
    var tab = s.tab || '';
    var missed = s.missed && SPORT_WORDS[tab]
      ? (s.first || 'This athlete') + ' has no ' + SPORT_WORDS[tab] + ' in ' + s.missed + ', so all seasons are shown.'
      : '';
    if (tab === 'track') {
      var parts = trackParts({ season: s.shownSeason, dayWords: s.dayWords, team: s.team, wind: s.wind,
        only: s.only, eventsOff: s.eventsOff });
      if (missed) { return { text: missed + (parts.length ? ' Showing ' + parts.join(' · ') + '.' : ''), clear: true }; }
      return parts.length ? { text: 'Showing ' + parts.join(' · '), clear: true } : null;
    }
    if (tab === 'xc') {
      if (missed) { return { text: missed, clear: true }; }
      return s.shownSeason ? { text: 'Showing ' + s.shownSeason, clear: true } : null;
    }
    if (tab === 'parkrun' || tab === 'junior-parkrun') {
      return s.season
        ? { text: 'The season filter doesn’t apply to ' + (tab === 'parkrun' ? 'parkrun' : 'junior parkrun') +
            ', which goes by calendar year.', clear: true }
        : null;
    }
    // Latest, Seasons, Meetings: say what's still on, for when they go back
    var on = trackParts({ season: s.season, dayWords: s.dayWords, team: s.team, wind: s.wind, only: s.only, eventsOff: s.eventsOff });
    return on.length ? { text: 'Filters are on for results (' + on.join(' · ') + '), but don’t apply here.', clear: true } : null;
  }

  return { line: line, trackParts: trackParts };
}));
