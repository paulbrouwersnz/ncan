/*
  moved.js - the site's pages moved into folders in November 2026
  (calendar.html -> /calendar/). This sends anyone with an old address to the
  new one, keeping what came after it:

    calendar.html#june                       -> /calendar/#june
    athlete.html?a=sam-brown#out-of-stadia   -> /athlete/#/sam-brown/out-of-stadia
    athlete.html?id=24222905                 -> /athlete/#/24222905
    club-champs.html?season=2026-27#res-...  -> /club-champs/#/season/2026-27/res-...
    index.html#join                          -> /#join

  and pages renamed since (FOLDERS), keeping what came after them:

    /tuesday-training/#/plan/2026-12-01      -> /junior-athletics/#/plan/2026-12-01
    /admin/shared-charts/#...                -> /admin/shared/#...

  and /admin/, the staff tools page until December 2026: the tools are on My
  NCAN now, so it goes to plain /me/; its old sections (/admin/#corrections)
  go to their own pages, as they did before:

    /admin/  or  admin.html                  -> /me/
    /admin/#corrections                      -> /admin/corrections/

  and addresses typed or printed without the # (GitHub Pages has no such pages, so
  404.html sends them on to the page that reads them):

    /athlete/sam-brown/track/pbs             -> /athlete/#/sam-brown/track/pbs
    /records/grade-12/girls                  -> /records/#/grade-12/girls
    /calendar/2026-12-13/colgate-games       -> /calendar/#/2026-12-13/colgate-games
    /gallery/2019-canterbury-champs/photo/dsc-0080 -> /gallery/2019-canterbury-champs/#/photo/dsc-0080
    /safeguarding/raising-a-concern          -> /safeguarding/#raising-a-concern   (a section)

  and, on 404.html only, a short athlete address: /sam-brown (or /sam-brown/pbs) goes
  to /athlete/#/sam-brown once the results service answers with that athlete's page;
  anything else stays "Page not found". Signed out, the service answers the same for
  every name, so the page adds a line with a link to sign in and carry on there.

  Used by the old .html pages and old folders (each a small page that only sends
  you on, to be deleted a few months after the move) and by 404.html, which keeps doing it for
  good: GitHub Pages shows 404.html for any address that doesn't exist.
*/
(function () {
  'use strict';

  // every page as it was named before the move
  var PAGES = ['index', 'admin', 'athlete', 'athletes', 'athletics-nz-library-inventory', 'calendar',
               'club-champs', 'coaches-officials-volunteers', 'committee', 'gallery', 'history',
               'monday-training', 'open-day', 'privacy', 'records', 'resources', 'results-sources',
               'safeguarding'];

  // folders renamed: old name -> new (shared plan links and printed QR codes
  // point at /tuesday-training/; /admin/shared-charts/ moved in November 2026)
  var FOLDERS = { 'tuesday-training': 'junior-athletics', 'admin/shared-charts': 'admin/shared' };

  // /admin/'s old sections, each on its own page since November 2026
  var ADMIN_SECTIONS = { review: 'review', upload: 'members-list', roll: 'members-list', members: 'membership',
                         merges: 'merges', corrections: 'corrections', addresses: 'addresses', blocks: 'blocked',
                         'page-photos': 'header-photos' };
  function adminAddress(hash) {
    var part = hash.length > 1 ? hash.slice(1) : '';
    return ADMIN_SECTIONS.hasOwnProperty(part) ? '/admin/' + ADMIN_SECTIONS[part] + '/' : '/me/';
  }

  // the new address for an old one, or null if it isn't one of the old pages
  function newAddress(path, search, hash) {
    if (/^\/admin(?:\/(?:index\.html)?)?$/.test(path)) { return adminAddress(hash); }
    var f = /^\/([a-z0-9-]+(?:\/[a-z0-9-]+)?)(?:\/(?:index\.html)?)?$/.exec(path);
    if (f && FOLDERS.hasOwnProperty(f[1])) { return '/' + FOLDERS[f[1]] + '/' + search + hash; }
    var m = /^\/([a-z0-9-]+)\.html$/.exec(path);
    if (!m || PAGES.indexOf(m[1]) === -1) { return null; }
    var page = m[1];
    if (page === 'admin') { return adminAddress(hash); }
    var query = new URLSearchParams(search);
    var part = hash.length > 1 ? hash.slice(1) : '';
    if (page === 'athlete') {
      var who = query.get('a') || query.get('id');
      return '/athlete/' + (who ? '#/' + who + (part ? '/' + part : '') : '');
    }
    if (page === 'club-champs') {
      var season = query.get('season');
      return '/club-champs/' + (season ? '#/season/' + season + (part ? '/' + part : '') : hash);
    }
    return (page === 'index' ? '/' : '/' + page + '/') + search + hash;
  }

  // pages whose address says what they show after a # (#/...), and the information
  // pages, whose sections have a readable #name (heading-links.js)
  var HASH_PAGES = ['athlete', 'athletes', 'records', 'calendar', 'club-champs', 'recaps', 'results-sources',
                    'junior-athletics', 'admin/hand-results', 'admin/members-list'];
  var SECTION_PAGES = ['history', 'resources', 'coaches-officials-volunteers', 'committee', 'safeguarding',
                       'privacy', 'athletics-nz-library-inventory'];
  // an address without its #: the page and what follows it, or null
  function withoutHash(path, search, hash) {
    if (hash && hash.length > 1) { return null; }
    var bits = path.replace(/\/+$/, '').split('/').slice(1).map(function (b) {
      try { return decodeURIComponent(b); } catch (e) { return b; }
    });
    if (bits.length < 2 || !bits.every(function (b) { return /^[A-Za-z0-9][\w.-]*$/.test(b); })) { return null; }
    for (var n = 2; n >= 1; n--) {
      var page = bits.slice(0, n).join('/'), rest = bits.slice(n);
      if (!rest.length) { continue; }
      if (HASH_PAGES.indexOf(page) !== -1) { return '/' + page + '/' + search + '#/' + rest.join('/').toLowerCase(); }
      if (n === 1 && SECTION_PAGES.indexOf(page) !== -1 && rest.length === 1) { return '/' + page + '/' + search + '#' + rest[0].toLowerCase(); }
    }
    // one photo in an album: /gallery/<album>/photo/<name>
    if (bits[0] === 'gallery' && bits.length === 4 && bits[2] === 'photo') {
      return '/gallery/' + bits[1] + '/' + search + '#/photo/' + bits[3].toLowerCase();
    }
    return null;
  }
  // a short athlete address: '/sam-brown/pbs' -> { who: 'sam-brown', rest: '/pbs' }; a name
  // has two words or more, so a mistyped page (/calender) is never taken for one
  function shortAthlete(path) {
    var m = /^\/([a-z]+(?:-[a-z]+)+(?:-\d+)?)((?:\/[a-z0-9-]+)*)\/?$/.exec(String(path || '').toLowerCase());
    if (!m || PAGES.indexOf(m[1]) !== -1 || HASH_PAGES.indexOf(m[1]) !== -1 || SECTION_PAGES.indexOf(m[1]) !== -1) { return null; }
    return { who: m[1], rest: m[2] || '' };
  }

  // 404.html's line about an athlete's page, linked to that page: signed out, it shows a
  // sign-in box and then the athlete
  function offerSignIn(page) {
    if (document.readyState === 'loading') {      // this runs in the head: the line may not be there yet
      document.addEventListener('DOMContentLoaded', function () { offerSignIn(page); });
      return;
    }
    var line = document.getElementById('athlete-sign-in');
    if (!line) { return; }
    line.querySelector('a').href = page;
    line.hidden = false;
  }

  var to = newAddress(location.pathname, location.search, location.hash) ||
           withoutHash(location.pathname, location.search, location.hash);
  if (to) { location.replace(to); }
  else if (document.documentElement.hasAttribute('data-not-found') && window.fetch) {
    // on 404.html: an athlete by that name? Only their page itself (200) means yes. Signed
    // out (401) could be any name, real or not, so it only offers the way to sign in; any
    // other answer adds nothing, so the page never hints that a name exists
    var guess = shortAthlete(location.pathname);
    if (guess) {
      var api = window.NCANApiBase.API + '/athletes/' + guess.who;
      window.fetch(api, { credentials: 'include' }).then(function (r) {
        var page = '/athlete/#/' + guess.who + guess.rest;
        if (r.status === 200) { location.replace(page); }
        else if (r.status === 401) { offerSignIn(page); }
      }, function () { /* no answer: Page not found stands */ });
    }
  }
  window.NCANMoved = { newAddress: newAddress, withoutHash: withoutHash, shortAthlete: shortAthlete };
}());
