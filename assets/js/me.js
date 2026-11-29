/*
  me.js - My NCAN (/me/), where everyone lands after signing in.

  First, My athletes:

  A card for each athlete this person is family for (GET /v1/auth/me, `own`),
  styled like the Club admin page's cards: a small round photo (their athlete
  page's photo, GET /v1/athletes/<address>, centred on its focus point, or their
  initials when it has none), Results and progression, Membership
  (/my/membership/), and, when any of their cards or charts are shared publicly
  (GET /v1/me/shares), Shared links with a count badge, linking to
  where they are managed on /athletes/.

  Below the cards: who is signed in, with their own photo in a circle (or a
  round initial) and behind the heading, Sign out, and links to Your profile,
  privacy and contacting the club. Someone not signed in gets the sign-in box,
  which brings them back here.

  Then, for coaches, the committee and admins, Club tools (showTools): the same
  boxes as /admin/, by the job, written into the page from
  partials/staff-tools.json (tools/staff_tools.py). Each group and each box
  says the lowest role it is for (data-lowest), and those the signed-in role
  doesn't reach are hidden; a chip says the role. "Club tools" in Your account
  jumps down to them, leaving the address as /me/. staff-counts.js adds
  the count badges and a "Waiting for you" strip (club champs to confirm for
  all staff; needs a look, recaps and clip space for admins).

  Each group folds (a <details>), and how a person leaves it is remembered on
  that device (localStorage 'ncan-tools-open'). Until then, groups start open
  for coaches and the committee; for an admin they start folded, and those with
  something waiting open once the counts are in. Admins also get Find a tool,
  which filters the boxes as they type, and View as, a box under Sign-in and
  access (act-as.js). Staff with no athletes of
  their own get a one-line note in place of the parents' "No athletes linked
  yet" box.

  Your profile (/my/profile/, startProfile) is where families and staff alike
  change their own photo (athlete-photo.js, GET/POST /v1/me/photo); Club admin
  shows the same Your account circle (admin.js calls account()).

  The wording helpers are kept apart from the page so the Node tests can check
  them (tests/js/me.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANMe = api;
  if (root.document) { root.document.addEventListener('DOMContentLoaded', function () { api.start(root); }); }
}(this, function () {
  'use strict';

  // "Sam Brown" -> "SB", "Aroha Te Whare-Smith" -> "AT", "sam" -> "S"
  function initials(name) {
    var words = String(name || '').trim().split(/[\s@._-]+/).filter(Boolean);
    if (!words.length) { return '?'; }
    var first = words[0].charAt(0);
    var second = words.length > 1 && !/@/.test(name) ? words[1].charAt(0) : '';
    return (first + second).toUpperCase();
  }

  // The signed-in person's circle: the first letter of their email address
  function emailInitial(email) {
    var c = String(email || '').trim().charAt(0);
    return c && /[a-z0-9]/i.test(c) ? c.toUpperCase() : '?';
  }

  // {address or name: how many live shares}, from GET /v1/me/shares
  function shareCounts(shares) {
    var out = {};
    (shares || []).forEach(function (s) {
      if (!s || s.removed) { return; }
      var key = s.address || s.athlete;
      if (key) { out[key] = (out[key] || 0) + 1; }
    });
    return out;
  }

  // One card per athlete, in the order the API gives (by name)
  function cards(own, shares) {
    var counts = shareCounts(shares);
    return (own || []).filter(function (a) { return a && a.name; }).map(function (a) {
      return {
        name: a.name,
        slug: a.slug || null,
        href: a.slug ? '/athlete/#/' + a.slug : null,
        initials: initials(a.name),
        shares: counts[a.slug] || counts[a.name] || 0
      };
    });
  }

  function sharesText(n) {
    return n === 1 ? '1 card or chart shared publicly' : n + ' cards and charts shared publicly';
  }

  // the roles the staff tools are for, lowest first; role reaches a box when it is at least the box's
  var RANK = ['coach', 'committee', 'admin'];
  var ROLE_NAMES = { coach: 'Coach', committee: 'Committee', admin: 'Administrator' };
  function reaches(role, lowest) {
    return RANK.indexOf(role) >= 0 && RANK.indexOf(role) >= RANK.indexOf(lowest);
  }
  function roleName(role) {
    return ROLE_NAMES[role] || '';
  }

  // Whether a group of tools starts open: as this person left it on this device, or
  // else open for coaches and the committee (a few groups), and folded for an admin
  // until something in it is waiting (openWaiting)
  function startsOpen(saved, group, role) {
    if (saved && Object.prototype.hasOwnProperty.call(saved, group)) { return !!saved[group]; }
    return role !== 'admin';
  }

  // Find a tool: every word typed starts a word of the box's title or blurb (any
  // order, any case), so "view" finds View as but not Club champs review
  function matches(text, typed) {
    var words = String(typed || '').toLowerCase().split(/\s+/).filter(Boolean);
    var hay = String(text || '').toLowerCase().split(/[^a-z0-9À-ɏ]+/).filter(Boolean);
    return words.every(function (w) {
      return hay.some(function (h) { return h.indexOf(w) === 0; });
    });
  }

  // ------------------------------------------------------------ the page

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) { e.className = cls; }
    if (text) { e.textContent = text; }
    return e;
  }

  // photo: {url, focus} from the athlete's page (GET /v1/athletes/<address>), shown
  // round and centred on the same focus point as the page's heading
  function avatar(doc, letters, photo) {
    var box = el(doc, 'span', 'avatar');
    box.setAttribute('aria-hidden', 'true');
    box.appendChild(el(doc, 'span', 'avatar__text', letters));
    if (photo) { setPhoto(doc, box, photo); }
    return box;
  }

  function setPhoto(doc, box, photo) {
    if (!photo || !photo.url) { return; }
    var img = el(doc, 'img', 'avatar__img');
    img.alt = '';
    img.decoding = 'async';
    img.style.objectPosition = photo.focus || '50% 50%';
    img.addEventListener('load', function () {
      // centred on the focus point, as the editor shows it (anchor-grid.js)
      var A = doc.defaultView && doc.defaultView.NCANAnchor;
      if (A && img.naturalWidth && img.naturalHeight) {
        img.style.objectPosition = A.centred(photo.focus, img.naturalWidth / img.naturalHeight, 1);
      }
      box.classList.add('avatar--photo');
    });
    img.addEventListener('error', function () { img.remove(); });
    img.src = photo.url;
    box.appendChild(img);
  }

  // one row of a card, as on the Club admin page: a title (a link, or plain when
  // not there yet), a count badge, and a line saying what it is
  function row(doc, title, href, about, count) {
    var li = el(doc, 'li', 'me-card__row');
    var h = el(doc, 'h4', 'me-card__title');
    if (href) {
      var a = el(doc, 'a', null, title);
      a.href = href;
      h.appendChild(a);
    } else {
      h.appendChild(el(doc, 'span', 'me-card__soon', title));
    }
    if (count) {
      var badge = el(doc, 'span', 'admin-count', String(count));
      badge.title = sharesText(count);
      h.appendChild(doc.createTextNode(' '));
      h.appendChild(badge);
    }
    li.appendChild(h);
    li.appendChild(el(doc, 'p', null, about));
    return li;
  }

  function card(doc, c) {
    var li = el(doc, 'li', 'me-card');
    var head = el(doc, 'div', 'me-card__head');
    var pic = avatar(doc, c.initials);
    head.appendChild(pic);
    var h = el(doc, 'h3', 'me-card__name');
    if (c.href) {
      var a = el(doc, 'a', null, c.name);
      a.href = c.href;
      h.appendChild(a);
    } else {
      h.textContent = c.name;
    }
    head.appendChild(h);
    li.appendChild(head);

    var list = el(doc, 'ul', 'me-card__links');
    list.appendChild(c.href
      ? row(doc, 'Results and progression', c.href, 'Every result, with charts of their progression and personal bests.')
      : row(doc, 'No athlete page yet', null, 'It appears once they have a result or are registered with the club.'));
    list.appendChild(row(doc, 'Membership', c.slug ? '/my/membership/#/athlete/' + c.slug : '/my/membership/',
      'Their National ID, seasons and registrations with the club, Athletics Canterbury and Athletics NZ.'));
    if (c.shares) {
      list.appendChild(row(doc, 'Shared links', c.slug ? '/my/shares/#/athlete/' + c.slug : '/my/shares/',
        'Public links to their charts and cards: open, copy, download or remove them.', c.shares));
    }
    li.appendChild(list);
    li.ncanAvatar = pic;
    return li;
  }

  // Your account (on /me/, /my/profile/, and /admin/ for staff, admin.js): their round
  // photo or initial in #me-avatar. On /my/profile/ the photo's editor (athlete-photo.js,
  // started by the ncan:me event) shows the photo and tells this circle when it changes;
  // elsewhere the photo is fetched here and shown behind the heading too.
  function account(win, who) {
    var doc = win.document;
    var box = doc.getElementById('me-avatar'), acct = doc.getElementById('me-account');
    if (!box || !who) { return; }
    var mine = who.name ? initials(who.name) : emailInitial(who.email);
    var draw = function (photo) {
      box.textContent = '';
      box.appendChild(avatar(doc, mine, photo));
    };
    draw(null);
    doc.addEventListener('ncan:own-photo', function (e) { draw(e.detail); });
    if (acct) { acct.hidden = false; }
    if (doc.getElementById('me-photo')) {
      doc.dispatchEvent(new win.CustomEvent('ncan:me', { detail: who }));
      return;
    }
    var photo = who.photo;
    if (!photo || !photo.url || !win.fetch || !win.URL) { return; }
    win.fetch(photo.url, { credentials: 'include' })
      .then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.blob(); })
      .then(function (blob) {
        var url = win.URL.createObjectURL(blob);
        var N = win.NCAN;
        if (N && N.pageHead) { N.pageHead.photo({ photo: { src: url, webp: url }, focus: photo.focus }); }
        draw({ url: url, focus: photo.focus });
      })
      .catch(function () { /* the initial stays */ });
  }

  // Club tools, for staff: show the section, the boxes their role reaches, and the role chip;
  // "Club tools" in Your account scrolls down to it without changing the address
  var FOLDS = 'ncan-tools-open';      // {group: open?}, on this device
  function readFolds(win) {
    try { return JSON.parse(win.localStorage.getItem(FOLDS) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveFold(win, group, open) {
    try {
      var saved = readFolds(win);
      saved[group] = open;
      win.localStorage.setItem(FOLDS, JSON.stringify(saved));
    } catch (e) { /* not remembered: they start as usual next time */ }
  }

  // open or fold a group from the page (not the person), so it isn't remembered
  function setOpen(group, open) {
    if (group.open === open) { return; }
    group.setAttribute('data-auto', open ? 'open' : 'shut');
    group.open = open;
  }

  // each group starts as remembered, or as startsOpen says; the person's own
  // opening and folding is remembered on this device
  function folding(win, section, role) {
    var saved = readFolds(win);
    var groups = section.querySelectorAll('details.admin-tools__group');
    Array.prototype.forEach.call(groups, function (g) {
      var name = g.getAttribute('data-group');
      setOpen(g, startsOpen(saved, name, role));
      g.addEventListener('toggle', function () {
        var auto = g.getAttribute('data-auto');
        g.removeAttribute('data-auto');
        if (auto === (g.open ? 'open' : 'shut')) { return; }
        saveFold(win, name, g.open);
      });
    });
  }

  // once the counts are in: open the folded groups with something waiting,
  // unless this person chose to keep them folded
  function openWaiting(win, section) {
    var saved = readFolds(win);
    Array.prototype.forEach.call(section.querySelectorAll('details.admin-tools__group'), function (g) {
      if (Object.prototype.hasOwnProperty.call(saved, g.getAttribute('data-group'))) { return; }
      var waiting = Array.prototype.some.call(g.querySelectorAll('.admin-count'), function (b) {
        return !b.hidden && !(b.closest('[hidden]'));
      });
      if (waiting) { setOpen(g, true); }
    });
  }

  // Find a tool, for admins: hides the boxes that don't match, and the groups left
  // empty, opening the rest while there's something typed
  function findTool(doc, section) {
    var row = doc.getElementById('tools-find-row'), input = doc.getElementById('tools-find');
    var none = doc.getElementById('tools-find-none');
    if (!row || !input) { return; }
    row.hidden = false;
    var groups = section.querySelectorAll('details.admin-tools__group');
    input.addEventListener('input', function () {
      var typed = input.value.trim(), any = false;
      Array.prototype.forEach.call(groups, function (g) {
        if (g.hidden) { return; }
        var shown = 0;
        Array.prototype.forEach.call(g.querySelectorAll('.card'), function (c) {
          var ok = !typed || matches(c.textContent, typed);
          c.classList.toggle('is-filtered-out', !ok);
          if (ok && !c.hidden) { shown++; }
        });
        g.classList.toggle('is-filtered-out', !!typed && !shown);
        if (typed && shown) {
          if (!g.hasAttribute('data-was-open')) { g.setAttribute('data-was-open', g.open ? '1' : '0'); }
          setOpen(g, true);
        } else if (!typed && g.hasAttribute('data-was-open')) {
          setOpen(g, g.getAttribute('data-was-open') === '1');
          g.removeAttribute('data-was-open');
        }
        if (shown) { any = true; }
      });
      if (none) {
        none.hidden = !typed || any;
        none.textContent = 'No tool matches “' + typed + '”.';
      }
    });
  }

  function showTools(doc, who) {
    var section = doc.getElementById('me-tools');
    if (!section || !reaches(who.role, 'coach')) { return false; }
    var win = doc.defaultView || {};
    var marked = section.querySelectorAll('[data-lowest]');
    for (var i = 0; i < marked.length; i++) {
      marked[i].hidden = !reaches(who.role, marked[i].getAttribute('data-lowest'));
    }
    var chip = doc.getElementById('me-tools-role');
    if (chip) { chip.textContent = roleName(who.role); }
    if (section.querySelectorAll('details.admin-tools__group').length) { folding(win, section, who.role); }
    if (who.role === 'admin') {
      findTool(doc, section);
      if (win.NCANActAs) { win.NCANActAs.start(win, who); }
    }
    section.hidden = false;
    var link = doc.getElementById('me-staff');
    if (link) {
      link.hidden = false;
      link.addEventListener('click', function (e) {
        e.preventDefault();
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var head = doc.getElementById('me-tools-heading');
        if (head) { head.focus({ preventScroll: true }); }
      });
    }
    return true;
  }

  // /my/profile/: their account and their own photo's editor
  function startProfile(win) {
    var doc = win.document;
    var N = win.NCAN;
    var $ = function (id) { return doc.getElementById(id); };
    var status = $('profile-status');
    if (!N) { return; }
    N.me().then(function (who) {
      status.hidden = true;
      if (!who) {
        N.signIn($('profile-signin'), null, null, 'Sign in to change your profile');
        return;
      }
      account(win, who);
      N.account($('me-who'), who);
      if (N.atLeast(who, 'coach')) { $('me-staff').hidden = false; }
    }, function (err) {
      status.textContent = err.status === 0 ? err.message
        : 'Sorry, your profile couldn’t be loaded. Please try again later.';
    });
  }

  function start(win) {
    var doc = win.document;
    var N = win.NCAN;
    var $ = function (id) { return doc.getElementById(id); };
    var status = $('me-status'), out = $('me-out'), signin = $('me-signin');
    var who_el = $('me-who'), empty = $('me-empty');
    if ($('profile-status')) { startProfile(win); return; }
    if (!N || !out) { return; }

    N.me().then(function (who) {
      status.hidden = true;
      if (!who) {
        N.signIn(signin, null, null, 'Sign in to see your athletes');
        return;
      }
      // who is signed in
      account(win, who);
      N.account(who_el, who);
      var staff = showTools(doc, who);
      // what's waiting for their role: count badges and the "Waiting for you" strip (staff-counts.js)
      if (staff && win.NCANCounts) {
        win.NCANCounts.start(win, who, $('me-tools')).then(function () { openWaiting(win, $('me-tools')); });
      }

      var own = Array.isArray(who.own) ? who.own : [];
      if (!own.length) {
        (staff ? $('me-empty-staff') : empty).hidden = false;
        return;
      }
      var drawn = [];
      var draw = function (shares) {
        out.textContent = '';
        drawn = cards(own, shares).map(function (c) {
          var li = card(doc, c);
          out.appendChild(li);
          return { c: c, li: li };
        });
      };
      draw([]);
      // each athlete's photo and its focus point, from their page (a family has a few)
      var photos = {};
      var addPhotos = function () {
        drawn.forEach(function (d) {
          if (photos[d.c.slug]) { setPhoto(doc, d.li.ncanAvatar, photos[d.c.slug]); }
        });
      };
      own.forEach(function (a) {
        if (!a.slug) { return; }
        N.get('/athletes/' + encodeURIComponent(a.slug)).then(function (page) {
          if (page && page.photo && page.photo.url) {
            photos[a.slug] = page.photo;
            drawn.forEach(function (d) {
              if (d.c.slug === a.slug) { setPhoto(doc, d.li.ncanAvatar, page.photo); }
            });
          }
        }, function () { /* initials stay */ });
      });
      N.get('/me/shares').then(function (r) { draw(r && r.shares); addPhotos(); }, function () { /* no counts */ });
    }, function (err) {
      status.hidden = false;
      status.textContent = err.status === 0 ? err.message
        : 'Sorry, your athletes couldn’t be loaded. Please try again later.';
    });
  }

  return { initials: initials, emailInitial: emailInitial, shareCounts: shareCounts, cards: cards,
    sharesText: sharesText, reaches: reaches, roleName: roleName, showTools: showTools,
    startsOpen: startsOpen, matches: matches,
    account: account, start: start };
}));
