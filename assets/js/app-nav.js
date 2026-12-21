/*
  app-nav.js - the header on My NCAN's own pages, for someone signed in: Home,
  Results, Team chat, Calendar and Me in place of the club's public menu (Why
  NCAN, Programmes...), with the club site one link away. Step 1 of the athlete
  pages' navigation (the "My NCAN as an app" plan): the same five places the
  club's app will have.

  Which pages: My NCAN (/me/), an athlete's page and its settings (/athlete/),
  Your profile, Membership and Shared links (/my/...) and the team chat
  (/chat/). Every other page keeps the public menu, whose "Sign in" link says
  "My NCAN" once signed in (account-link.js).

  Loaded deferred from partials/head.html before account-link.js, which calls
  it: early() as soon as this device has signed in before (so the public menu
  doesn't flash first), then show() with GET /auth/me's answer, or undo() when
  the API says they're signed out. The items are swapped into #primary-nav's
  list, so the page's own Menu button opens them on a phone as before.

  The five places:
    Home      /me/
    Results   a family's athlete: the one they last looked at, else the first
              (GET /auth/me's `own`); staff: the Athletes list. A family with
              no athlete linked: /me/, which says so.
    Team chat /chat/, for the people the website's chat is on for
              (GET /web-chat's `on`)
    Calendar  /calendar/
    Me        /my/: their account, and each athlete's membership, shared links
              and page settings (my-hub.js)

  Kept testable in Node (tests/js/app-nav.test.js): which pages, which place is
  current, where Results goes, and the athletes a family switches between.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANAppNav = api;
}(this, function () {
  'use strict';

  var LAST = 'ncan-last-athlete';     // the slug of the family's athlete last looked at
  var STAFF = ['coach', 'committee', 'admin'];

  // Is this one of My NCAN's own pages?
  function isAppPage(path) {
    return /^\/(me|athlete|my|chat)(\/|$)/.test(path || '');
  }

  // The place this page belongs to: home, results, chat or me ('' for none)
  function current(path) {
    path = path || '';
    if (/^\/me(\/|$)/.test(path)) { return 'home'; }
    if (/^\/athlete\/settings(\/|$)/.test(path)) { return 'me'; }
    if (/^\/athletes?(\/|$)/.test(path)) { return 'results'; }
    if (/^\/chat(\/|$)/.test(path)) { return 'chat'; }
    if (/^\/calendar(\/|$)/.test(path)) { return 'calendar'; }
    if (/^\/my(\/|$)/.test(path)) { return 'me'; }
    return '';
  }

  function isStaff(who) {
    return !!who && STAFF.indexOf(who.role) !== -1;
  }

  // The family's own athletes with a page: [{name, slug}]
  function own(who) {
    return ((who && who.own) || []).filter(function (a) { return a && a.slug && a.name; });
  }

  // Where Results goes. `last`: the slug last looked at on this device, or ''
  function resultsHref(who, last) {
    if (isStaff(who)) { return '/athletes/'; }
    var mine = own(who);
    if (!mine.length) { return '/me/'; }
    var pick = mine.filter(function (a) { return a.slug === last; })[0] || mine[0];
    return '/athlete/#/' + pick.slug;
  }

  // The athletes to switch between on an athlete's page: the family's own, when
  // there are two or more and this page is one of them; else []. Each
  // {name, slug, first (their first name), current}
  function siblings(who, slug) {
    var mine = own(who);
    if (mine.length < 2 || !mine.some(function (a) { return a.slug === slug; })) { return []; }
    return mine.map(function (a) {
      return { name: a.name, slug: a.slug, first: String(a.name).split(/\s+/)[0], current: a.slug === slug };
    });
  }

  // The breadcrumb's parent for an athlete's page: My NCAN for their own family,
  // the Athletes list for staff looking at someone else's
  function crumbParent(who, slug) {
    var mine = own(who).some(function (a) { return a.slug === slug; });
    if (!mine && isStaff(who)) { return { text: 'Athletes', href: '/athletes/' }; }
    return { text: 'My NCAN', href: '/me/' };
  }

  // The breadcrumb's parent for an athlete's page settings: Me for their own family
  // (where the athlete's settings, membership and shared links live), Athletes for staff
  function settingsParent(who, slug) {
    var p = crumbParent(who, slug);
    return p.href === '/me/' ? { text: 'Me', href: '/my/' } : p;
  }

  // ------------------------------------------------------------ the header

  var ITEMS = [
    { key: 'home', text: 'Home', href: '/me/' },
    { key: 'results', text: 'Results', href: '/me/' },
    { key: 'chat', text: 'Team chat', href: '/chat/' },
    { key: 'calendar', text: 'Calendar', href: '/calendar/' },
    { key: 'me', text: 'Me', href: '/my/' }
  ];

  var saved = null;   // the public menu, to put back

  function storage(win) {
    try { return win.localStorage; } catch (e) { return null; }
  }

  function early(win) {
    var doc = win.document;
    if (!isAppPage(win.location.pathname) || saved) { return false; }
    var nav = doc.getElementById('primary-nav');
    var list = nav && nav.querySelector('ul');
    var header = doc.getElementById('site-header');
    var cta = header && header.querySelector('.site-header__cta');
    if (!list || !header) { return false; }
    saved = { list: list.innerHTML, label: nav.getAttribute('aria-label'), cta: cta ? cta.innerHTML : null };
    var here = current(win.location.pathname);
    list.textContent = '';
    ITEMS.forEach(function (item) {
      var li = doc.createElement('li');
      var a = doc.createElement('a');
      a.href = item.href;
      a.textContent = item.text;
      a.setAttribute('data-app', item.key);
      if (item.key === here) { a.setAttribute('aria-current', 'page'); }
      li.appendChild(a);
      list.appendChild(li);
    });
    var club = doc.createElement('li');
    club.className = 'nav__account';
    var back = doc.createElement('a');
    back.href = '/';
    back.textContent = 'Club site';
    club.appendChild(back);
    list.appendChild(club);
    nav.setAttribute('aria-label', 'My NCAN');
    if (cta) {
      cta.textContent = '';
      var site = doc.createElement('a');
      site.className = 'site-header__account';
      site.href = '/';
      site.textContent = 'Club site';
      cta.appendChild(site);
    }
    header.classList.add('site-header--app');
    return true;
  }

  // Signed in after all: Results goes to their athlete, Team chat only when it's on for them
  function show(win, who, chatOn) {
    if (!early(win) && !saved) { return; }
    var doc = win.document;
    var store = storage(win);
    var last = '';
    try { last = (store && store.getItem(LAST)) || ''; } catch (e) { /* blocked */ }
    var results = doc.querySelector('#primary-nav [data-app="results"]');
    if (results) { results.href = resultsHref(who, last); }
    var chat = doc.querySelector('#primary-nav [data-app="chat"]');
    if (chat) { chat.parentNode.hidden = chatOn === false; }
  }

  // Signed out: the public menu back
  function undo(win) {
    if (!saved) { return; }
    var doc = win.document;
    var nav = doc.getElementById('primary-nav');
    var header = doc.getElementById('site-header');
    var cta = header && header.querySelector('.site-header__cta');
    nav.querySelector('ul').innerHTML = saved.list;
    if (saved.label) { nav.setAttribute('aria-label', saved.label); }
    if (cta && saved.cta !== null) { cta.innerHTML = saved.cta; }
    header.classList.remove('site-header--app');
    saved = null;
  }

  // The athlete page keeps the family's athlete last looked at, for Results
  function remember(win, who, slug) {
    if (!own(who).some(function (a) { return a.slug === slug; })) { return; }
    var store = storage(win);
    try { if (store) { store.setItem(LAST, slug); } } catch (e) { /* blocked */ }
    var results = win.document.querySelector('#primary-nav [data-app="results"]');
    if (results && !isStaff(who)) { results.href = '/athlete/#/' + slug; }
  }

  return { LAST: LAST, isAppPage: isAppPage, current: current, resultsHref: resultsHref, siblings: siblings,
    crumbParent: crumbParent, settingsParent: settingsParent, early: early, show: show, undo: undo, remember: remember };
}));
