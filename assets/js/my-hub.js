/*
  my-hub.js - Me (/my/), the header's Me: who is signed in (with Your profile),
  and a card for each athlete they're family for (GET /v1/auth/me's `own`)
  holding that athlete's own things: Membership (/my/membership/#/athlete/<x>,
  with this season's state from GET /v1/me/membership), Shared links
  (/my/shares/#/athlete/<x>, with how many are live, GET /v1/me/shares) and
  Page settings (/athlete/settings/#/<x>, for the people who may change any of
  them: GET /v1/athletes/<x>'s can_change_photo, can_remove_photo or
  can_change_name). Step 3 of the athlete pages' navigation: their results are
  under Results, everything else about them under Me.

  Staff get a link to their club tools on My NCAN. The round pictures come from
  me.js (NCANMe.account) and avatar.js, as on My NCAN.

  The wording is kept testable in Node (tests/js/my-hub.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANMyHub = api;
  if (root.document) { root.document.addEventListener('DOMContentLoaded', function () { api.start(root); }); }
}(this, function () {
  'use strict';

  // this season's membership line for an athlete: {member, current} from GET /me/membership
  function membershipText(m, season) {
    if (!m) { return 'Their National ID, seasons and registrations.'; }
    var s = season ? String(season).replace('/', '–') : 'this season';
    if (!m.member) { return 'Not on the club’s members list yet.'; }
    return m.current ? 'Registered for ' + s + '.' : 'Not registered for ' + s + ' yet.';
  }

  function sharesText(n) {
    if (!n) { return 'No public links to their charts or cards.'; }
    return n === 1 ? '1 card or chart shared publicly.' : n + ' cards and charts shared publicly.';
  }

  // {slug: live shares} from GET /me/shares
  function shareCounts(shares) {
    var out = {};
    (shares || []).forEach(function (s) {
      if (!s || s.removed) { return; }
      var key = s.address || s.athlete;
      if (key) { out[key] = (out[key] || 0) + 1; }
    });
    return out;
  }

  // may change any of the page's settings (GET /athletes/<x>)
  function maySet(page) {
    return !!(page && (page.can_change_photo || page.can_remove_photo || page.can_change_name));
  }

  // ------------------------------------------------------------ the page

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) { e.className = cls; }
    if (text) { e.textContent = text; }
    return e;
  }

  function row(doc, title, href, about) {
    var li = el(doc, 'li', 'me-card__row');
    var h = el(doc, 'h4', 'me-card__title');
    var a = el(doc, 'a', null, title);
    a.href = href;
    h.appendChild(a);
    li.appendChild(h);
    var p = el(doc, 'p', null, about);
    li.appendChild(p);
    li.ncanAbout = p;
    return li;
  }

  function card(win, a) {
    var doc = win.document;
    var Avatar = win.NCANAvatar;
    var li = el(doc, 'li', 'me-card');
    var head = el(doc, 'div', 'me-card__head');
    var pic = Avatar ? Avatar.make(doc, Avatar.initials(a.name), null, 48) : el(doc, 'span');
    head.appendChild(pic);
    var h = el(doc, 'h3', 'me-card__name');
    var name = el(doc, 'a', null, a.name);
    name.href = '/athlete/#/' + a.slug;
    h.appendChild(name);
    head.appendChild(h);
    li.appendChild(head);
    var list = el(doc, 'ul', 'me-card__links');
    var mem = row(doc, 'Membership', '/my/membership/#/athlete/' + a.slug, membershipText(null));
    var shares = row(doc, 'Shared links', '/my/shares/#/athlete/' + a.slug, sharesText(0));
    var settings = row(doc, 'Page settings', '/athlete/settings/#/' + a.slug,
      'Who can see their page, its photo, their preferred name and parkrun.');
    settings.hidden = true;
    list.appendChild(mem);
    list.appendChild(shares);
    list.appendChild(settings);
    li.appendChild(list);
    return { li: li, pic: pic, mem: mem, shares: shares, settings: settings };
  }

  function start(win) {
    var doc = win.document;
    var N = win.NCAN;
    var $ = function (id) { return doc.getElementById(id); };
    var status = $('my-status'), out = $('my-out');
    if (!N || !out) { return; }
    N.me().then(function (who) {
      status.hidden = true;
      if (!who) {
        N.signIn($('my-signin'), null, null, 'Sign in to see your account');
        return;
      }
      if (win.NCANMe) { win.NCANMe.account(win, who); }
      N.account($('me-who'), who);
      if (N.atLeast(who, 'coach')) { $('me-staff').hidden = false; }
      var own = (who.own || []).filter(function (a) { return a && a.slug && a.name; });
      $('my-athletes-heading').hidden = false;
      if (!own.length) { $('my-empty').hidden = false; return; }
      var cards = {};
      own.forEach(function (a) {
        var c = card(win, a);
        cards[a.slug] = c;
        out.appendChild(c.li);
        N.get('/athletes/' + encodeURIComponent(a.slug)).then(function (page) {
          c.settings.hidden = !maySet(page);
          if (page && page.photo && page.photo.url && win.NCANAvatar) { win.NCANAvatar.setPhoto(doc, c.pic, page.photo); }
        }, function () { /* no page: no settings */ });
      });
      N.get('/me/membership').then(function (r) {
        (r && r.athletes || []).forEach(function (m) {
          if (cards[m.slug]) { cards[m.slug].mem.ncanAbout.textContent = membershipText(m, r.season); }
        });
      }, function () { /* the plain line stays */ });
      N.get('/me/shares').then(function (r) {
        var n = shareCounts(r && r.shares);
        Object.keys(cards).forEach(function (slug) { cards[slug].shares.ncanAbout.textContent = sharesText(n[slug] || 0); });
      }, function () { /* the plain line stays */ });
    }, function (err) {
      status.textContent = err.status === 0 ? err.message : 'Sorry, your account couldn’t be loaded. Please try again later.';
    });
  }

  return { membershipText: membershipText, sharesText: sharesText, shareCounts: shareCounts, maySet: maySet, start: start };
}));
