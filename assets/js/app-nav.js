/*
  app-nav.js - the header on My NCAN's own pages, for someone signed in: Home,
  Results, Team chat, Calendar and Me in place of the club's public menu (Why
  NCAN, Programmes...), with the club site one link away. Step 1 of the athlete
  pages' navigation (the "My NCAN as an app" plan): the same five places the
  club's app will have.

  Which pages: My NCAN (/me/), the Athletes list (/athletes/), an athlete's
  page and its settings (/athlete/), Me with Your profile, Membership and
  Shared links (/my/...), the team chat (/chat/) and the calendar. Every other page keeps the public menu, whose "Sign in" link says
  "My NCAN" once signed in (account-link.js).

  Loaded deferred from partials/head.html before account-link.js, which calls
  it: early() as soon as this device has signed in before (so the public menu
  doesn't flash first), then show() with GET /auth/me's answer, or undo() when
  the API says they're signed out. The items are swapped into #primary-nav's
  list, so the page's own Menu button opens them on a phone as before.

  The five places:
    Home      /me/
    Results   a family's athlete: the one they last looked at, else the first
              (GET /auth/me's `own`); staff (coaches, the committee, admins):
              the Athletes list, at its search. A family with no athlete
              linked: /me/, which says so. Staff's club tools are on Home,
              first after their own athletes, and linked from Me.
    Team chat /chat/, for the people the website's chat is on for
              (GET /web-chat's `on`)
    Calendar  /calendar/
    Me        /my/: their account, and each athlete's membership, shared links
              and page settings (my-hub.js)

  On a phone (40em or narrower) the five places are also a bar along the
  bottom of the screen, always in reach, and the header keeps only the logo
  and "Club site" (the Menu button would only repeat the bar). The bar steps
  aside while someone types, so it doesn't sit on top of the keyboard.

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

  // Is this one of My NCAN's own pages? The calendar and the Athletes list count
  // too, being where Calendar and staff's Results go: the club's public pages,
  // with My NCAN's header and bar for someone signed in
  function isAppPage(path) {
    return /^\/(me|athletes?|my|chat|calendar)(\/|$)/.test(path || '');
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
    if (isStaff(who)) { return '/athletes/#athletes'; }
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

  // `short`: the bar's label, under its icon
  var ITEMS = [
    { key: 'home', text: 'Home', short: 'Home', href: '/me/' },
    { key: 'results', text: 'Results', short: 'Results', href: '/me/' },
    { key: 'chat', text: 'Team chat', short: 'Chat', href: '/chat/' },
    { key: 'calendar', text: 'Calendar', short: 'Calendar', href: '/calendar/' },
    { key: 'me', text: 'Me', short: 'Me', href: '/my/' }
  ];

  // The bar's icons: 24x24 line drawings, drawn in the text colour
  var ICONS = {
    home: 'M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5',
    results: 'M12 21.5a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9.5v4l2.5 2.5M10 2h4M12 2v3.5M18.5 6.5L20 5',
    chat: 'M4 5h16v11H9l-5 4z',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
    me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6'
  };
  var SVG = 'http://www.w3.org/2000/svg';

  function icon(doc, key) {
    var svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', ICONS[key]);
    svg.appendChild(path);
    return svg;
  }

  // The phone's bar along the bottom: the same five places, each an icon over a word
  function bar(doc, here) {
    var nav = doc.createElement('nav');
    nav.className = 'app-bar';
    nav.id = 'app-bar';
    nav.setAttribute('aria-label', 'My NCAN');
    var list = doc.createElement('ul');
    ITEMS.forEach(function (item) {
      var li = doc.createElement('li');
      var a = doc.createElement('a');
      a.href = item.href;
      a.setAttribute('data-app', item.key);
      if (item.key === here) { a.setAttribute('aria-current', 'page'); }
      a.appendChild(icon(doc, item.key));
      var word = doc.createElement('span');
      word.textContent = item.short;
      a.appendChild(word);
      li.appendChild(a);
      list.appendChild(li);
    });
    nav.appendChild(list);
    return nav;
  }

  // Typing: the bar steps aside, so it isn't on top of the keyboard or the box
  function typing(el) {
    if (!el || !el.tagName) { return false; }
    if (el.isContentEditable) { return true; }
    var tag = el.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'select') { return true; }
    if (tag !== 'input') { return false; }
    return !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(el.type || '');
  }

  function onFocus(e) {
    var body = e.target && e.target.ownerDocument && e.target.ownerDocument.body;
    if (body) { body.classList.toggle('is-typing', e.type === 'focusin' && typing(e.target)); }
  }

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
    if (doc.body && !doc.getElementById('app-bar')) {
      doc.body.appendChild(bar(doc, here));
      doc.body.classList.add('has-app-bar');
      doc.addEventListener('focusin', onFocus);
      doc.addEventListener('focusout', onFocus);
    }
    return true;
  }

  function each(doc, key, fn) {
    Array.prototype.forEach.call(doc.querySelectorAll('[data-app="' + key + '"]'), fn);
  }

  // Signed in after all: Results goes to their athlete, Team chat only when it's on for them
  function show(win, who, chatOn) {
    if (!early(win) && !saved) { return; }
    var doc = win.document;
    var store = storage(win);
    var last = '';
    try { last = (store && store.getItem(LAST)) || ''; } catch (e) { /* blocked */ }
    var href = resultsHref(who, last);
    each(doc, 'results', function (a) { a.href = href; });
    each(doc, 'chat', function (a) { a.parentNode.hidden = chatOn === false; });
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
    var appBar = doc.getElementById('app-bar');
    if (appBar) { appBar.parentNode.removeChild(appBar); }
    doc.body.classList.remove('has-app-bar', 'is-typing');
    doc.removeEventListener('focusin', onFocus);
    doc.removeEventListener('focusout', onFocus);
    saved = null;
  }

  // The athlete page keeps the family's athlete last looked at, for Results
  function remember(win, who, slug) {
    if (!own(who).some(function (a) { return a.slug === slug; })) { return; }
    var store = storage(win);
    try { if (store) { store.setItem(LAST, slug); } } catch (e) { /* blocked */ }
    if (isStaff(who)) { return; }
    each(win.document, 'results', function (a) { a.href = '/athlete/#/' + slug; });
  }

  return { LAST: LAST, isAppPage: isAppPage, current: current, resultsHref: resultsHref, siblings: siblings,
    crumbParent: crumbParent, settingsParent: settingsParent, typing: typing, early: early, show: show, undo: undo, remember: remember };
}));
