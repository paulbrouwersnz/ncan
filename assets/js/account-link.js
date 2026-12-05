/*
  account-link.js - the header's "Sign in" / "My NCAN" link, on every page
  (loaded deferred from partials/head.html), and the banner an admin sees on
  every page while acting as another role.

  The link always works as it is written: /sign-in/, which signs people in
  and then, or straight away when they already are, sends them on to their
  own page (/me/, My NCAN, with the club tools below for staff). Pages that need signing in have their
  own sign-in box, which brings people back to that page instead.

  Only the words change. Most visitors never sign in, so the club's API is
  asked only when this device has signed in before (a hint ncan-account.js
  keeps in localStorage): then GET /auth/me says whether the person still is.
  Nothing on the page waits for it, and if the API can't be reached the link
  just says "Sign in".

  Acting as another role: an admin can choose on /admin/ to act as a coach, the
  committee or one family (POST /auth/act-as in the API). The API then answers
  them as that role everywhere, and records every change as the admin. While
  that lasts, every page shows a banner saying so, with Back to admin.

  Your name: someone signed in who hasn't given their name shows to others in team
  chat as "Name not set yet". Every page then shows a small banner asking for it,
  with a box to type it and save (POST /me/profile), or "Not now" (asked again a
  week later, on this browser). When the club's membership records have a name for
  the email (GET /me/profile's `suggested`), it is offered, but never saved without
  a press: a family's shared email often has a child's name on it. Not on Your
  profile itself (its own name box asks), nor while acting as another role.

  On /sign-in/ itself the link is left alone.

  Kept testable in Node (tests/js/account-link.test.js): the words of the banner,
  and when to ask for a name.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANActing = api;
  api.start(root);
}(this, function () {
  'use strict';

  var AS = { coach: 'a coach', committee: 'the committee', family: 'a family' };

  // "13:24", in New Zealand time, from the API's "2026-11-22T00:24:00Z"
  function untilText(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) { return ''; }
    try {
      return d.toLocaleTimeString('en-NZ', { timeZone: 'Pacific/Auckland', hour: 'numeric', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  // The banner's words, for {role, email, until} and the admin's own email
  function bannerText(acting, admin) {
    if (!acting || !AS[acting.role]) { return ''; }
    var who = acting.role === 'family' && acting.email ? 'the family of ' + acting.email : AS[acting.role];
    var until = untilText(acting.until);
    return 'You’re acting as ' + who + ': pages and tools show what they see. ' +
      'Any change you make is recorded as you' + (admin ? ' (' + admin + ')' : '') + '.' +
      (until ? ' Ends at ' + until + '.' : '');
  }

  function banner(doc, api, who) {
    var box = doc.createElement('div');
    box.className = 'acting-banner';
    box.setAttribute('role', 'status');
    var wrap = doc.createElement('div');
    wrap.className = 'wrap acting-banner__wrap';
    var p = doc.createElement('p');
    p.textContent = bannerText(who.acting, who.email);
    var back = doc.createElement('button');
    back.type = 'button';
    back.className = 'acting-banner__back';
    back.textContent = 'Back to admin';
    back.addEventListener('click', function () {
      back.disabled = true;
      fetch(api + '/auth/act-as/stop', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' }, body: '{}'
      }).then(function () { location.href = '/me/'; }, function () { back.disabled = false; });
    });
    wrap.appendChild(p);
    wrap.appendChild(back);
    box.appendChild(wrap);
    var header = doc.querySelector('.site-header');
    if (header && header.parentNode) { header.parentNode.insertBefore(box, header.nextSibling); }
    else { doc.body.insertBefore(box, doc.body.firstChild); }
  }

  // ------------------------------------------------------------ asking for a name

  var SNOOZE_KEY = 'ncan-name-later';
  var SNOOZE_DAYS = 7;

  // Ask this person for their name on this page? `later`: the time "Not now" was
  // pressed (ms), or 0
  function askName(who, path, later, now) {
    if (!who || who.name || who.acting) { return false; }
    if (/^\/(my\/profile|sign-in)\/?/.test(path || '')) { return false; }
    return !(later && now - later < SNOOZE_DAYS * 864e5);
  }

  function suggestText(name) {
    return 'The club’s membership records have “' + name + '” for this email. If that’s you, use it. ' +
      'If it’s your child’s name, type your own instead.';
  }

  function nameBanner(win, api) {
    var doc = win.document;
    var box = doc.createElement('div');
    box.className = 'name-banner';
    var wrap = doc.createElement('div');
    wrap.className = 'wrap name-banner__wrap';
    var head = doc.createElement('p');
    head.className = 'name-banner__head';
    head.textContent = 'What’s your name? In team chat and club lists you show as “Name not set yet” until you add it.';
    var form = doc.createElement('form');
    form.className = 'name-banner__form';
    var label = doc.createElement('label');
    label.className = 'visually-hidden';
    label.htmlFor = 'name-banner-input';
    label.textContent = 'Your name';
    var input = doc.createElement('input');
    input.type = 'text';
    input.id = 'name-banner-input';
    input.maxLength = 80;
    input.autocomplete = 'name';
    input.placeholder = 'Your first and last name';
    var save = doc.createElement('button');
    save.type = 'submit';
    save.className = 'btn btn--accent btn--sm';
    save.textContent = 'Save';
    var later = doc.createElement('button');
    later.type = 'button';
    later.className = 'name-banner__later';
    later.textContent = 'Not now';
    var hint = doc.createElement('p');
    hint.className = 'name-banner__hint';
    hint.hidden = true;
    var status = doc.createElement('p');
    status.className = 'name-banner__status';
    status.setAttribute('role', 'status');
    [label, input, save, later].forEach(function (e) { form.appendChild(e); });
    [head, form, hint, status].forEach(function (e) { wrap.appendChild(e); });
    box.appendChild(wrap);

    later.addEventListener('click', function () {
      try { win.localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch (e) { /* blocked */ }
      box.parentNode.removeChild(box);
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = input.value.replace(/\s+/g, ' ').trim();
      if (!name) { status.textContent = 'Type your name first.'; input.focus(); return; }
      save.disabled = true;
      status.textContent = 'Saving…';
      win.fetch(api + '/me/profile', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          save.disabled = false;
          if (!res.ok) { status.textContent = body.error || 'Sorry, that couldn’t be saved. Please try again.'; return; }
          wrap.textContent = '';
          var done = doc.createElement('p');
          done.className = 'name-banner__head';
          done.textContent = 'Thanks, ' + name + '. That’s the name people see now. You can change it on Your profile.';
          wrap.appendChild(done);
          win.setTimeout(function () { if (box.parentNode) { box.parentNode.removeChild(box); } }, 6000);
        });
      }, function () {
        save.disabled = false;
        status.textContent = 'The club’s server couldn’t be reached. Please try again.';
      });
    });

    var header = doc.querySelector('.site-header');
    var after = doc.querySelector('.acting-banner') || header;
    if (after && after.parentNode) { after.parentNode.insertBefore(box, after.nextSibling); }
    else { doc.body.insertBefore(box, doc.body.firstChild); }

    // GameDay's name for this email, offered with a button (never filled in and saved by itself)
    win.fetch(api + '/me/profile', { credentials: 'include', cache: 'no-store' }).then(function (res) {
      return res.ok ? res.json() : null;
    }).then(function (p) {
      if (!p || p.name || !p.suggested) { return; }
      hint.textContent = suggestText(p.suggested) + ' ';
      var use = doc.createElement('button');
      use.type = 'button';
      use.className = 'name-banner__use';
      use.textContent = 'Use “' + p.suggested + '”';
      use.addEventListener('click', function () { input.value = p.suggested; input.focus(); });
      hint.appendChild(use);
      hint.hidden = false;
    }).catch(function () { /* no suggestion */ });
  }

  function start(win) {
    var doc = win.document;
    var links = doc.querySelectorAll('[data-account-link]');
    if (/^\/sign-in\/?/.test(win.location.pathname)) { return; }

    var hinted = false;
    try { hinted = win.localStorage.getItem('ncan-signed-in') === '1'; } catch (e) { /* blocked */ }
    if (!hinted) { return; }

    var local = /^(localhost|127\.0\.0\.1)$/.test(win.location.hostname);
    var api = local ? 'http://' + win.location.hostname + ':8765/v1' : 'https://api.ncan.nz/v1';
    win.fetch(api + '/auth/me', { credentials: 'include', cache: 'no-store' }).then(function (res) {
      if (res.status === 401) {
        try { win.localStorage.removeItem('ncan-signed-in'); } catch (e) { /* blocked */ }
        return;
      }
      if (!res.ok) { return; }
      [].forEach.call(links, function (a) {
        a.textContent = 'My NCAN';
      });
      return res.json().then(function (who) {
        if (who && who.acting) { banner(doc, api, who); }
        var snoozed = 0;
        try { snoozed = Number(win.localStorage.getItem(SNOOZE_KEY)) || 0; } catch (e) { /* blocked */ }
        if (askName(who, win.location.pathname, snoozed, Date.now())) { nameBanner(win, api); }
      });
    }).catch(function () { /* API unreachable: leave "Sign in" */ });
  }

  return { AS: AS, untilText: untilText, bannerText: bannerText, askName: askName, suggestText: suggestText,
    start: start };
}));
