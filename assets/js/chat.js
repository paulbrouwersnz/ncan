/*
  chat.js - the club's team chat on the website (/chat/): the same teams,
  announcements and chats as the club's app, from the club's API (ncan-api's
  docs/API.md, "Team messages", "The team chat on the website").

  Shown only to the people an administrator switched it on for (Club tools, Team
  chat on the website: GET /v1/web-chat says `on`). The API keeps every
  safeguarding rule, so this page only shows what it's given:
  - team chats and announcements, the club's announcements, and comments on any
    announcement (which their author or the team's managers can turn off);
  - family chats: a message for one athlete goes to their parents and guardians,
    and the page says so above the messages and where you type;
  - sub chats, with guests from outside the team, which managers start and look
    after (who's in, archiving), joining one only when they choose to;
  - @mentions (and @everyone, for managers), links, and pictures, PDFs and videos
    up to 20 MB;
  - safeguarding concerns (to the safeguarding team, or some of them) and issue
    reports; reporting and removing a message;
  - teens' own accounts (asking, and a guardian approving), and the banner that
    asks a team's managers to keep it going before its end date;
  - reactions, pinned messages, polls, and (managers) who has seen an announcement;
  - a team's events and who's going, /calendar (managers add an event from the
    club calendar), the volunteer roster and saying whether you can help, your
    volunteer jobs, training blocks, and where a team's results go: the pages in
    chat-events.js.

  Notifications: browser notifications through Web Push (sw.js, at the site's
  root), turned on from this page or from the bar every page offers (chat-push.js,
  which also keeps them working from any page, and stops them at sign-out); unread counts on each chat, in the tab's title
  and on the installed app's icon; messages that mention you marked; and muting
  one chat (notifications on the website), or a whole team (phone and browser).

  The address says what's open (#/team/12/chat ...): chat-util.js reads and writes
  it, and lists every address.

  What's typed and not sent is kept for each chat (chat-drafts.js), until it's
  sent or the person signs out.
*/
(function () {
  'use strict';

  var U = window.ChatUtil;
  var $ = function (id) { return document.getElementById(id); };
  var POLL_MS = 10000;          // the open chat, while the page is in front, when the API can't wait (below)
  var LIST_MS = 60000;          // the list of chats

  function el(tag, cls, text) { return NCANUI.el(tag, cls, text); }   // ui.js
  function btn(text, cls, onClick) {
    var b = el('button', cls || 'btn btn--ghost btn--sm', text);
    b.type = 'button';
    if (onClick) { b.addEventListener('click', function () { onClick(b); }); }
    return b;
  }
  // a round picture beside someone's name: the photo they (or, for a child, a parent or
  // guardian) chose to show on their teams, from the API with this browser's cookie, or
  // their initials, as in the app (avatar.js, the same as on /me/)
  function avatar(name, photo, size) {
    return window.NCANAvatar.make(document, window.NCANAvatar.initials(name), photo, size || 32);
  }
  function link(text, href, cls) {
    var a = el('a', cls, text);
    a.href = href;
    return a;
  }
  function said(box, text, bad) {
    box.textContent = text || '';
    box.classList.toggle('chat-said--bad', !!bad);
  }
  // for NCANUI.sending (ui.js): says it in this status line, brought into view
  function bad(box) {
    return function (words) {
      said(box, words, true);
      box.scrollIntoView({ block: 'nearest' });
    };
  }
  function errorText(r, fallback) {
    return (r && r.body && r.body.error) || (r && r.message) || fallback || 'Sorry, something went wrong.';
  }
  function plural(n, one, many) { return NCANUI.plural(n, one, many); }   // ui.js

  /* State ------------------------------------------------------------------- */
  var who = null;               // /auth/me
  var drafts = null;            // what's typed and not sent, for each chat: chat-drafts.js
  var web = null;               // /web-chat: {on, push_key, muted}
  var teams = [];               // /teams, each with .channels, .family, .subs added
  var guestSubs = [];           // sub chats I'm in on teams I'm not otherwise on
  var club = { unread: 0 };
  var concerns = [];
  var concernsLost = false;     // the concerns couldn't be loaded last time: `concerns` may be out of date
  var route = { kind: 'home' };
  var open = null;              // the open conversation: {route, conv, messages, page, last, first, done}
  var pollTimer = null;
  var waiting = null;           // the open chat's request that waits for a change: its AbortController
  var features = { jobs: false, blocks: false };   // whether the API has volunteer rosters and training blocks yet

  function teamById(id) {
    for (var i = 0; i < teams.length; i++) { if (teams[i].id === id) { return teams[i]; } }
    return null;
  }
  function managing(teamId) {
    var t = teamById(teamId);
    return !!(t && t.roles && t.roles.indexOf('manager') >= 0);
  }
  function isMuted(place) { return !!(place && web && web.muted.indexOf(place) >= 0); }

  /* A small dialog (in place of the browser's confirm and prompt): ui.js, the same on every page */
  function ask(opts) { return NCANUI.ask(Object.assign({ max: 600 }, opts)); }


  function tell(title, text) { return ask({ title: title, text: text, ok: 'OK', cancel: 'Close' }); }

  // events, rosters, jobs and training blocks (chat-events.js), with these helpers
  var EV = window.ChatEvents({
    U: U, el: el, btn: btn, link: link, avatar: avatar, ask: ask, tell: tell, said: said, bad: bad, errorText: errorText,
    seenBadge: seenBadge, seenDialog: seenDialog,
    plural: plural, pane: pane, paneHead: paneHead, focusHead: focusHead, teamById: teamById,
    who: function () { return who; }, teams: function () { return teams; }
  });

  /* The list of chats -------------------------------------------------------- */
  function loadList() {
    return NCAN.get('/teams').then(function (doc) {
      var list = doc.teams || [];
      return Promise.all(list.map(function (t) {
        return Promise.all([
          NCAN.get('/teams/' + t.id + '/channels').catch(function () { return { channels: [], muted: false }; }),
          NCAN.get('/teams/' + t.id + '/family').catch(function () { return { chats: [] }; }),
          NCAN.get('/teams/' + t.id + '/subchats').catch(function () { return { subchats: [] }; }),
          NCAN.get('/teams/' + t.id + '/events').catch(function () { return null; })
        ]).then(function (r) {
          t.channels = r[0].channels || [];
          t.muted = !!r[0].muted;
          t.family = r[1].chats || [];
          t.subs = r[2].subchats || [];
          t.events = r[3] ? r[3].events || [] : null;     // null: the API has no events for it
          t.canAddEvents = !!(r[3] && r[3].can_add);
          return t;
        });
      })).then(function (full) {
        teams = full;
        var mine = {};
        teams.forEach(function (t) { mine[t.id] = true; });
        return Promise.all([
          NCAN.get('/me/subchats').catch(function () { return { subchats: [] }; }),
          NCAN.get('/club/announcements').catch(function () { return null; }),
          NCAN.get('/safeguarding/concerns').catch(function (e) {   // null: couldn't be loaded, which isn't "none"
            return e.status === 404 || e.status === 403 ? { concerns: [] } : null;
          }),
          checkExtras()
        ]).then(function (r) {
          features = r[3];
          guestSubs = (r[0].subchats || []).filter(function (s) { return !mine[s.team.id]; });
          var c = r[1];
          // the API's count (all of them); before it had one, this page's
          club = { unread: !c ? 0 : typeof c.unread === 'number' ? c.unread
            : c.messages.filter(function (m) { return m.id > (c.read_upto || 0) && !m.mine; }).length };
          concernsLost = !r[2];
          if (r[2]) { concerns = r[2].concerns || []; }
          renderList();
        });
      });
    });
  }

  // whether the API has volunteer rosters and training blocks (asked once)
  var extrasAsked = null;
  function checkExtras() {
    extrasAsked = extrasAsked || Promise.all([
      NCAN.get('/me/jobs').then(function () { return true; }, function () { return false; }),
      NCAN.get('/blocks').then(function () { return true; }, function () { return false; })
    ]).then(function (r) { return { jobs: r[0], blocks: r[1] }; });
    return extrasAsked;
  }

  // every chat in the list, as {route, name, unread, place}
  function chats() {
    var out = [{ route: { kind: 'club' }, name: 'Club announcements', unread: club.unread, place: 'club' }];
    teams.forEach(function (t) {
      (t.channels || []).forEach(function (c) {
        out.push({ route: { kind: c.channel, team: t.id }, unread: c.unread, place: 'team:' + t.id + ':' + c.channel,
                   teamMuted: t.muted });
      });
      (t.subs || []).forEach(function (s) {
        if (s['in'] !== false) { out.push({ route: { kind: 'sub', id: s.id }, unread: s.unread, place: 'sub:' + s.id }); }
      });
      (t.family || []).forEach(function (f) {
        out.push({ route: { kind: 'family', team: t.id, id: f.id }, unread: f.unread, place: 'family:' + f.id });
      });
    });
    guestSubs.forEach(function (s) { out.push({ route: { kind: 'sub', id: s.id }, unread: s.unread, place: 'sub:' + s.id }); });
    concerns.forEach(function (c) { out.push({ route: { kind: 'concern', id: c.id }, unread: c.unread, place: null }); });
    return out;
  }

  function showUnread() {
    var n = U.unread(chats().filter(function (c) { return !c.teamMuted; }), web && web.muted);
    var base = document.title.replace(/^\(\d+\) /, '');
    document.title = n ? '(' + n + ') ' + base : base;
    if (navigator.setAppBadge) {
      (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(function () {});
    }
  }

  function item(r, name, opts) {
    opts = opts || {};
    var a = link('', U.address(r), 'chat-item');
    if (U.address(r) === U.address(plain(route)) || opts.current) { a.setAttribute('aria-current', 'page'); }
    a.appendChild(el('span', 'chat-item__name', name));
    if (opts.sub) { a.appendChild(el('span', 'chat-item__sub', opts.sub)); }
    if (opts.muted) {
      var m = el('span', 'chat-item__muted', 'Muted');
      a.appendChild(m);
    }
    if (opts.unread) {
      var b = el('span', 'chat-badge' + (opts.muted ? ' chat-badge--quiet' : ''), String(opts.unread));
      b.setAttribute('aria-label', opts.badgeLabel || plural(opts.unread, 'new message'));
      a.appendChild(b);
    }
    return a;
  }

  function closing(t) {
    if (!t.archive_on || t.archived) { return null; }
    var left = U.daysUntil(t.archive_on);
    return left <= U.REMIND_DAYS ? left : null;
  }

  function renderList() {
    var box = $('chat-list');
    box.textContent = '';
    var top = el('div', 'chat-list__group');
    top.appendChild(item({ kind: 'club' }, 'Club announcements', { unread: club.unread, muted: isMuted('club') }));
    box.appendChild(top);

    if (!teams.length && !guestSubs.length) {
      box.appendChild(el('p', 'chat-list__empty', 'You’re not on a team yet. A coach adds you, or your child, to a team.'));
    }
    teams.forEach(function (t) {
      var g = el('section', 'chat-list__group');
      var h = el('h2', 'chat-list__team');
      var name = link(t.name, U.address({ kind: 'team', team: t.id }), 'chat-list__team-link');
      if (U.address({ kind: 'team', team: t.id }) === U.address(route)) { name.setAttribute('aria-current', 'page'); }
      h.appendChild(name);
      var left = closing(t);
      if (left !== null) {
        h.appendChild(el('span', 'chat-tag chat-tag--warn', left <= 1 ? 'Closes tomorrow' : 'Closes in ' + left + ' days'));
      }
      if (t.muted) { h.appendChild(el('span', 'chat-tag', 'Team muted')); }
      g.appendChild(h);
      (t.channels || []).forEach(function (c) {
        var place = 'team:' + t.id + ':' + c.channel;
        g.appendChild(item({ kind: c.channel, team: t.id }, c.channel === 'chat' ? 'Team chat' : 'Announcements',
          { unread: c.unread, muted: t.muted || isMuted(place) }));
      });
      if (t.events && (t.events.length || t.canAddEvents)) {
        var next = U.upcoming(t.events)[0], waiting = U.toAnswer(t.events);
        g.appendChild(item({ kind: 'events', team: t.id }, 'Events', {
          sub: next ? next.title + ' · ' + next.when : 'Nothing coming up',
          unread: waiting, badgeLabel: plural(waiting, 'event') + ' to answer',
          current: route.team === t.id && (route.kind === 'event' || route.kind === 'roster') }));
      }
      (t.subs || []).forEach(function (s) {
        var r = s['in'] === false ? { kind: 'sub', id: s.id, view: 'people' } : { kind: 'sub', id: s.id };
        g.appendChild(item(r, s.name, { sub: s['in'] === false ? 'Sub chat · you’re not in it' : 'Sub chat',
          unread: s.unread, muted: isMuted('sub:' + s.id) }));
      });
      (t.family || []).forEach(function (f) {
        g.appendChild(item({ kind: 'family', team: t.id, id: f.id }, (f.name || 'Athlete') + '’s family',
          { sub: 'Family chat', unread: f.unread, muted: isMuted('family:' + f.id) }));
      });
      box.appendChild(g);
    });
    if (guestSubs.length) {
      var gs = el('section', 'chat-list__group');
      gs.appendChild(el('h2', 'chat-list__team', 'Invited'));
      guestSubs.forEach(function (s) {
        gs.appendChild(item({ kind: 'sub', id: s.id }, s.name, { sub: 'A chat of ' + s.team.name,
          unread: s.unread, muted: isMuted('sub:' + s.id) }));
      });
      box.appendChild(gs);
    }
    var tellClub = el('section', 'chat-list__group chat-list__group--club');
    tellClub.appendChild(el('h2', 'chat-list__team', 'Tell the club'));
    var concernUnread = concerns.reduce(function (n, c) { return n + (c.unread || 0); }, 0);
    tellClub.appendChild(item({ kind: 'safeguarding' }, 'Safeguarding', {
      sub: concerns.length ? plural(concerns.length, 'concern')
        : concernsLost ? 'Concerns couldn’t be loaded' : 'Raise a concern', unread: concernUnread }));
    tellClub.appendChild(item({ kind: 'issue' }, 'Report an issue'));
    if (NCAN.atLeast(who, 'committee') && !(who && who.acting)) {
      tellClub.appendChild(item({ kind: 'reports' }, 'Reported messages', { sub: 'For the safeguarding contacts' }));
    }
    box.appendChild(tellClub);
    var yours = el('section', 'chat-list__group chat-list__group--you');
    yours.appendChild(el('h2', 'chat-list__team', 'You'));
    if (features.jobs) { yours.appendChild(item({ kind: 'jobs' }, 'My volunteer jobs', { sub: 'And when you can help' })); }
    if (features.blocks) { yours.appendChild(item({ kind: 'training' }, 'Training blocks')); }
    yours.appendChild(item({ kind: 'settings' }, 'Notifications and settings'));
    box.appendChild(yours);
    showUnread();
  }

  /* The pane ----------------------------------------------------------------- */
  function pane() {
    var p = $('chat-pane');
    p.textContent = '';
    return p;
  }

  function paneHead(p, title, sub, back) {
    var h = el('div', 'chat-pane__head');
    var b = link('All chats', '#/', 'chat-back');
    h.appendChild(b);
    var t = el('div', 'chat-pane__titles');
    var h2 = el('h2', 'chat-pane__title', title);
    h2.tabIndex = -1;
    t.appendChild(h2);
    if (sub) { t.appendChild(el('p', 'chat-pane__sub', sub)); }
    h.appendChild(t);
    var tools = el('div', 'chat-pane__tools');
    h.appendChild(tools);
    if (back) { tools.appendChild(link(back[0], back[1], 'chat-pane__link')); }
    p.appendChild(h);
    return tools;
  }

  // a route without the message it was opened at
  function plain(r) {
    var c = {};
    Object.keys(r || {}).forEach(function (k) { if (k !== 'msg') { c[k] = r[k]; } });
    return c;
  }

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = null;
    if (waiting) { waiting.abort(); waiting = null; }
  }

  function show() {
    route = U.parse(location.hash);
    stopPolling();
    open = null;
    document.body.classList.toggle('chat-has-pane', route.kind !== 'home');
    renderList();
    var conv = U.conversation(route);
    if (conv) { return showConversation(route, conv); }
    switch (route.kind) {
      case 'team': return showTeam(route.team);
      case 'new-sub': return showNewSub(route.team);
      case 'sub': return showSubPeople(route.id);
      case 'safeguarding': return showSafeguarding();
      case 'issue': return showIssue();
      case 'reports': return showReports(false);
      case 'settings': return showSettings();
      case 'events': return EV.showEvents(route.team);
      case 'event': return EV.showEvent(route.team, route.id);
      case 'roster': return EV.showRoster(route.team, route.id);
      case 'jobs': return EV.showJobs();
      case 'training': return EV.showTraining();
      default: return showHome();
    }
  }

  function focusHead() {
    var h = document.querySelector('.chat-pane__title');
    if (h && document.body.classList.contains('chat-has-pane') && window.matchMedia('(max-width: 800px)').matches) {
      h.focus({ preventScroll: false });
    }
  }

  /* Home: notifications, and pick a chat ------------------------------------- */
  function showHome() {
    var p = pane();
    paneHead(p, 'Your chats', 'The same teams, announcements and chats as the club’s app.');
    var body = el('div', 'chat-pane__body chat-home');
    body.appendChild(el('p', null, 'Pick a chat from the list. New messages show a count beside each chat, and messages that mention you are marked.'));
    var more = el('p', null, 'Browser notifications, quiet hours and muted chats are in ');
    more.appendChild(link('Notifications and settings', U.address({ kind: 'settings' })));
    more.appendChild(document.createTextNode('.'));
    body.appendChild(more);
    body.appendChild(notifyBox({ onlyWhenOff: true }));
    p.appendChild(body);
  }

  /* Browser notifications ------------------------------------------------------ */
  // NCANPush: chat-push.js, from the page's head (the same on every page)
  function pushSupported() {
    return !!(window.NCANPush && NCANPush.supported(window) && web && web.push_key);
  }

  function subscribe() { return NCANPush.subscribe(web.push_key, window); }

  function unsubscribe(keepalive) { return NCANPush.forget(keepalive, window); }

  // onlyWhenOff (the home pane): left out while they're already on for this browser, as
  // Notifications and settings has them; once shown it stays, so turning them on there is seen
  function notifyBox(opts) {
    opts = opts || {};
    var box = el('div', 'chat-card chat-notify');
    if (opts.onlyWhenOff) { box.hidden = true; }
    box.appendChild(el('h3', null, 'Browser notifications'));
    var line = el('p');
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    box.appendChild(line);
    var acts = el('p', 'chat-actions');
    box.appendChild(acts);
    box.appendChild(status);

    function draw() {
      acts.textContent = '';
      if (!pushSupported()) {
        box.hidden = false;
        line.textContent = web && !web.push_key
          ? 'Browser notifications aren’t available from the club’s service just now.'
          : 'This browser can’t show notifications from a website. On an iPhone or iPad (iOS 16.4 or later), open ncan.nz in Safari, tap Share, then Add to Home Screen, open NCAN from your Home Screen, sign in there and turn them on. Or use the club’s app.';
        return;
      }
      if (Notification.permission === 'denied') {
        box.hidden = false;
        line.textContent = 'Notifications are blocked for ncan.nz in this browser’s settings. Allow them there, then come back.';
        return;
      }
      NCANPush.current(window).then(function (sub) {
        acts.textContent = '';
        if (sub && Notification.permission === 'granted') {
          if (box.hidden) { return; }
          line.textContent = 'On for this browser. A notification says which chat, who wrote it and the start of the message (only which chat, for anything about safeguarding). Nothing comes in your quiet hours (' +
            (opts.onlyWhenOff ? 'in Notifications and settings' : 'below') + '), except urgent announcements and safeguarding concerns.';
          acts.appendChild(btn('Turn off on this browser', null, function (b) {
            b.disabled = true;
            unsubscribe().then(draw, function (e) { said(status, e.message, true); b.disabled = false; });
          }));
        } else {
          box.hidden = false;
          line.textContent = 'Get a notification on this computer or phone when there’s something new in your chats, even when this page is closed. It shows which chat, who wrote it and the start of the message, except for anything about safeguarding.';
          acts.appendChild(btn('Turn on notifications', 'btn btn--sm', function (b) {
            b.disabled = true;
            said(status, '');
            Notification.requestPermission().then(function (answer) {
              if (answer !== 'granted') { draw(); return null; }
              return subscribe().then(function () { said(status, 'Notifications are on for this browser.'); draw(); });
            }).catch(function (e) { said(status, e.message || 'They couldn’t be turned on.', true); b.disabled = false; });
          }));
        }
      });
    }
    draw();
    return box;
  }

  /* Quiet hours: the club's, or my own (GET/POST /v1/me/quiet-hours) ------------ */
  function hourName(h) {
    h = Number(h);
    if (h === 0 || h === 24) { return 'midnight'; }
    if (h === 12) { return 'noon'; }
    return (h % 12) + (h < 12 ? ' am' : ' pm');
  }

  function hoursText(v) {
    var m = /^(\d+)-(\d+)$/.exec(v || '');
    return v === 'off' ? 'none' : m ? hourName(m[1]) + ' to ' + hourName(m[2]) : '9 pm to 7 am';
  }

  function quietBox() {
    var box = el('div', 'chat-card chat-quiet');
    box.appendChild(el('h3', null, 'Quiet hours'));
    var line = el('p', null, 'Loading…');
    box.appendChild(line);
    var form = el('div', 'chat-quiet__choices');
    box.appendChild(form);
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    box.appendChild(status);
    box.appendChild(el('p', 'note', 'For notifications on your phone and in this browser, New Zealand time. Urgent announcements and safeguarding concerns still come.'));

    function hourSelect(value) {
      var sel = el('select');
      for (var h = 0; h <= 23; h++) {
        var o = el('option', null, hourName(h));
        o.value = String(h);
        sel.appendChild(o);
      }
      sel.value = String(Number(value) % 24);
      return sel;
    }

    var saved = null;           // the last answer, shown again when a choice isn't saved
    function draw(q) {
      saved = q;
      form.textContent = '';
      line.textContent = 'When notifications wait until morning. The club’s quiet hours are ' + hoursText(q.club) + '.';
      var mine = /^(\d+)-(\d+)$/.exec(q.own || '') || /^(\d+)-(\d+)$/.exec(q.club || '') || [null, '21', '7'];
      var start = hourSelect(mine[1]);
      var end = hourSelect(mine[2]);
      var name = 'quiet-' + Math.random().toString(36).slice(2);
      function choice(value, text, extra) {
        var label = el('label', 'chat-quiet__choice');
        var r = el('input');
        r.type = 'radio';
        r.name = name;
        r.checked = value === 'club' ? q.own === null : value === 'off' ? q.own === 'off' : !!q.own && q.own !== 'off';
        r.addEventListener('change', function () { if (r.checked) { save(value === 'club' ? null : value === 'off' ? 'off' : start.value + '-' + end.value); } });
        label.appendChild(r);
        label.appendChild(document.createTextNode(' ' + text));
        if (extra) { label.appendChild(extra); }
        form.appendChild(label);
        return r;
      }
      choice('club', 'The club’s (' + hoursText(q.club) + ')');
      var hours = el('span', 'chat-quiet__hours');
      hours.appendChild(document.createTextNode(' from '));
      hours.appendChild(start);
      hours.appendChild(document.createTextNode(' to '));
      hours.appendChild(end);
      var own = choice('own', 'My own:', hours);
      choice('off', 'None: notify me at any time');
      function changed() { own.checked = true; save(start.value + '-' + end.value); }
      start.addEventListener('change', changed);
      end.addEventListener('change', changed);
    }

    function save(hours) {
      said(status, 'Saving…');
      NCANUI.sending(null, function (words) { draw(saved); bad(status)(words); }, NCAN.send('/me/quiet-hours', { hours: hours }), function (r) {
        if (r.status !== 200) { draw(saved); said(status, (r.body && r.body.error) || 'Sorry, that wasn’t saved.', true); return; }
        draw(r.body);
        said(status, r.body.own === null ? 'You have the club’s quiet hours.'
          : 'Saved: your quiet hours are ' + hoursText(r.body.own) + '.');
      });
    }

    NCAN.get('/me/quiet-hours').then(draw, function () {
      line.textContent = 'Quiet hours can’t be changed just now.';
    });
    return box;
  }

  /* One conversation ------------------------------------------------------------ */
  function convTitle(r) {
    var t = r.team ? teamById(r.team) : null;
    switch (r.kind) {
      case 'chat': return [t ? t.name : 'Team chat', 'Team chat'];
      case 'announcements': return [t ? t.name : 'Announcements', 'Announcements'];
      case 'club': return ['Club announcements', 'From the committee, for everyone in the club'];
      case 'family':
        var f = t && (t.family || []).filter(function (x) { return x.id === r.id; })[0];
        return [(f && f.name ? f.name + '’s family' : 'Family chat'), (t ? t.name + ' · ' : '') + 'Family chat'];
      case 'sub':
        var s = subById(r.id);
        return [s ? s.name : 'Sub chat', s ? 'Sub chat · ' + s.team.name : 'Sub chat'];
      case 'comments': return ['Comments', t ? t.name + ' · announcement' : 'Club announcement'];
      case 'concern': return ['Safeguarding concern', 'Only the people named below can see it'];
      default: return ['Chat', null];
    }
  }

  function subById(id) {
    var all = guestSubs.slice();
    teams.forEach(function (t) { all = all.concat(t.subs || []); });
    return all.filter(function (s) { return s.id === id; })[0] || null;
  }

  function teamOf(r) {
    if (r.team) { return r.team; }
    if (r.kind === 'sub') { var s = subById(r.id); return s ? s.team.id : null; }
    return null;
  }

  function showConversation(r, conv) {
    var p = pane();
    var titles = convTitle(r);
    var tools = paneHead(p, titles[0], titles[1]);
    var tid = teamOf(r);
    var t = tid ? teamById(tid) : null;
    if (r.kind === 'sub') { tools.appendChild(link('People', U.address({ kind: 'sub', id: r.id, view: 'people' }), 'chat-pane__link')); }
    if (t && r.kind !== 'sub') { tools.appendChild(link('Team', U.address({ kind: 'team', team: t.id }), 'chat-pane__link')); }
    if (r.kind === 'comments') {
      tools.appendChild(link('Back to announcements', r.team ? U.address({ kind: 'announcements', team: r.team }) : '#/club', 'chat-pane__link'));
    }
    if (conv.place) { tools.appendChild(muteButton(conv.place)); }

    if (t && (r.kind === 'chat' || r.kind === 'announcements')) {
      var banner = extendBanner(t);
      if (banner) { p.appendChild(banner); }
      var coming = nextEventStrip(t);
      if (coming) { p.appendChild(coming); }
    }
    var notice = el('div', 'chat-notice');
    notice.hidden = true;
    p.appendChild(notice);
    var pins = el('div', 'chat-pins');
    pins.hidden = true;
    p.appendChild(pins);
    var original = null;
    if (r.kind === 'comments') {            // the announcement itself, above its comments
      original = el('div', 'chat-original');
      original.hidden = true;
      p.appendChild(original);
    }
    var list = el('ol', 'chat-messages');
    list.setAttribute('aria-label', 'Messages');
    var older = btn('Show earlier messages', 'btn btn--ghost btn--sm chat-older');
    older.hidden = true;
    var scroller = el('div', 'chat-scroll');
    scroller.appendChild(older);
    scroller.appendChild(list);
    p.appendChild(scroller);
    var foot = el('div', 'chat-foot');
    p.appendChild(foot);
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    p.appendChild(status);

    open = { route: r, conv: conv, messages: [], page: null, last: 0, first: 0, list: list, scroller: scroller,
             foot: foot, notice: notice, older: older, status: status, team: tid, composer: null,
             original: original, pins: pins };
    var me = open;
    older.addEventListener('click', function () { loadOlder(me); });
    var reading = null;
    scroller.addEventListener('scroll', function () {
      clearTimeout(reading);
      reading = setTimeout(function () { if (open === me) { markRead(me); } }, 400);
    }, { passive: true });
    list.appendChild(el('li', 'chat-messages__empty', 'Loading…'));
    load(me, false).then(function () { watch(me); });
    focusHead();
  }

  function muteButton(place) {
    var b = btn(isMuted(place) ? 'Unmute' : 'Mute', 'btn btn--ghost btn--sm chat-mute');
    b.setAttribute('aria-pressed', isMuted(place) ? 'true' : 'false');
    b.title = 'Notifications from this chat on the website';
    b.addEventListener('click', function () {
      var on = !isMuted(place);
      NCANUI.sending(b, null, NCAN.send('/web-chat/mute', { place: place, muted: on }), function (r) {
        if (r.status !== 200) { return tell('Couldn’t change that', errorText(r)); }
        web.muted = r.body.muted || [];
        b.textContent = on ? 'Unmute' : 'Mute';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        renderList();
      });
    });
    return b;
  }

  // Live: the newest page is asked for again with ?wait=<its live mark>, and the API
  // answers the moment anything in this chat changes (or after 25 seconds with nothing),
  // then it's asked again. An API without it (no live mark), or one that can't be
  // reached: every POLL_MS instead. Not while the page is in the background.
  function watch(me) {
    if (open !== me) { return; }
    if (document.hidden) { pollTimer = setTimeout(function () { watch(me); }, 2000); return; }
    var mark = me.page && me.page.live;
    load(me, true, mark).then(function (ok) {
      if (open !== me) { return; }
      pollTimer = setTimeout(function () { watch(me); }, ok && mark ? 250 : POLL_MS);
    });
  }

  // the newest page, waiting for a change first when there's a mark: a request of
  // its own, so it's stopped when the chat is left (a browser keeps few open at once)
  function newest(path, mark) {
    if (!mark || !window.AbortController) { return NCAN.get(path); }
    if (waiting) { waiting.abort(); }
    var ctl = waiting = new AbortController();
    return fetch(NCANApiBase.API + path + (path.indexOf('?') < 0 ? '?' : '&') + 'wait=' + encodeURIComponent(mark),
                 { credentials: 'include', cache: 'no-store', signal: ctl.signal }).then(function (res) {
      if (waiting === ctl) { waiting = null; }
      if (!res.ok) { var e = new Error('The messages couldn’t be loaded.'); e.status = res.status; throw e; }
      return res.json();
    });
  }

  // Asked again each time (above): the newest page, so reactions, votes, pins, removals and
  // comment counts on the latest messages show without a reload, as well as new messages.
  // A full page of only new ones may have more before it: those come with ?after=.
  function load(me, newer, mark) {
    var path = me.conv.messages;
    return newest(path, newer ? mark : null).then(function (doc) {
      var got = doc.messages || [];
      if (!newer || !me.last || got.length < 50 || got[0].id <= me.last) { return doc; }
      return NCAN.get(path + '?after=' + me.last).then(function (more) {
        return Object.assign({}, doc, { messages: more.messages || [] });
      });
    }).then(function (doc) {
      if (open !== me) { return; }
      var got = doc.messages || [];
      me.page = doc;
      var fresh = got;
      if (!newer) {
        me.messages = got;
        me.done = got.length < 50;
      } else {
        fresh = got.filter(function (m) { return m.id > me.last; });
        var changedPins = changed(me, got.filter(function (m) { return m.id <= me.last; }));
        me.messages = me.messages.concat(fresh);
        if (changedPins) { drawPins(me); }
      }
      var atEnd = me.scroller.scrollHeight - me.scroller.scrollTop - me.scroller.clientHeight < 80;
      if (!newer || fresh.length) { drawMessages(me); }
      if (me.messages.length) {
        me.last = me.messages[me.messages.length - 1].id;
        me.first = me.messages[0].id;
      }
      if (!newer && me.route.msg) { focusMessage(me, 0); }
      else if (!newer || atEnd) { me.scroller.scrollTop = me.scroller.scrollHeight; }
      if (!newer || !me.composer) { drawFoot(me); }
      drawNotice(me);
      if (!newer) { drawOriginal(me, doc.announcement); drawPins(me); }
      markRead(me);
      return true;
    }, function (err) {
      if (open !== me) { return false; }
      if (!newer) {
        me.list.textContent = '';
        me.list.appendChild(el('li', 'chat-messages__empty',
          err.status === 404 ? 'This chat isn’t there any more, or isn’t one you’re in.' : (err.message || 'The messages couldn’t be loaded.')));
      }
      return false;
    });
  }

  // opened at a message (#/.../m/41): load earlier pages until it's there, then
  // scroll to it and mark it for a moment
  var FOCUS_PAGES = 20;
  function focusMessage(me, tries) {
    var id = me.route.msg;
    var li = document.getElementById('m' + id);
    if (li && me.list.contains(li)) {
      li.classList.add('chat-msg--focus');
      li.setAttribute('tabindex', '-1');
      li.scrollIntoView({ block: 'center' });
      li.focus({ preventScroll: true });
      setTimeout(function () { li.classList.remove('chat-msg--focus'); }, 6000);
      return;
    }
    var older = me.first && id < me.first;
    if (!older || me.done || tries >= FOCUS_PAGES) {
      me.scroller.scrollTop = me.scroller.scrollHeight;
      said(me.status, 'That message isn’t here any more: it may have been removed, or the chat closed.');
      return;
    }
    NCAN.get(me.conv.messages + '?before=' + me.first).then(function (doc) {
      if (open !== me) { return; }
      var got = doc.messages || [];
      me.messages = got.concat(me.messages);
      me.done = got.length < 50;
      if (got.length) { me.first = got[0].id; }
      drawMessages(me);
      focusMessage(me, tries + 1);
    });
  }

  function loadOlder(me) {
    if (!me.first) { return; }
    me.older.disabled = true;
    var height = me.scroller.scrollHeight;
    NCAN.get(me.conv.messages + '?before=' + me.first).then(function (doc) {
      var got = doc.messages || [];
      me.messages = got.concat(me.messages);
      me.done = got.length < 50;
      if (got.length) { me.first = got[0].id; }
      drawMessages(me);
      me.scroller.scrollTop = me.scroller.scrollHeight - height;
      me.older.disabled = false;
    }, function () { me.older.disabled = false; });
  }

  // Read up to the newest message that has been on screen, not the newest there is: a
  // chat opened at an older message (from a notification) keeps the ones below it
  // unread until they're scrolled to. Asked again as the chat scrolls.
  function seenUpto(me) {
    var bottom = me.scroller.getBoundingClientRect().bottom, upto = 0;
    if (me.scroller.scrollHeight - me.scroller.scrollTop - me.scroller.clientHeight < 80) { return me.last; }
    me.messages.forEach(function (m) {
      var li = document.getElementById('m' + m.id);
      if (li && m.id > upto && li.getBoundingClientRect().top < bottom - 20) { upto = m.id; }
    });
    return upto;
  }

  function markRead(me) {
    if (!me.conv.read || !me.last || document.hidden) { return; }
    var upto = seenUpto(me);
    if (!upto || upto <= (me.readUpto || 0)) { return; }
    me.readUpto = upto;
    NCAN.send(me.conv.read, { upto: upto }).then(function () {
      if (upto >= me.last) { zero(me.route); renderList(); }    // nought without asking the API again
      else { loadList().catch(function () {}); }                 // some still unread: the API counts them
    }, function () {                                             // nobody pressed anything: sent again at the next look
      if (me.readUpto === upto) { me.readUpto = 0; }
    });
  }

  function zero(r) {
    if (r.kind === 'club') { club.unread = 0; return; }
    if (r.kind === 'concern') { concerns.forEach(function (c) { if (c.id === r.id) { c.unread = 0; } }); return; }
    if (r.kind === 'sub') {
      guestSubs.concat.apply(guestSubs, teams.map(function (t) { return t.subs || []; }))
        .forEach(function (s) { if (s.id === r.id) { s.unread = 0; } });
      return;
    }
    var t = teamById(r.team);
    if (!t) { return; }
    if (r.kind === 'family') { (t.family || []).forEach(function (f) { if (f.id === r.id) { f.unread = 0; } }); return; }
    (t.channels || []).forEach(function (c) { if (c.channel === r.kind) { c.unread = 0; } });
  }

  // the announcement a comments page is about: who, when and what, then a link back
  function drawOriginal(me, a) {
    var box = me.original;
    if (!box) { return; }
    box.textContent = '';
    box.hidden = !a;
    if (!a) { return; }
    var head = el('p', 'chat-original__head');
    head.appendChild(el('span', 'chat-original__label', 'Announcement'));
    head.appendChild(el('strong', null, a.mine ? 'You' : a.author));
    var t = el('time', null, U.sentLabel(a.sent));
    t.dateTime = String(a.sent || '').replace(' ', 'T');
    head.appendChild(t);
    box.appendChild(head);
    if (a.removed) {
      box.appendChild(el('p', 'chat-msg__text chat-msg__text--removed', 'Announcement removed'));
    } else {
      if (a.text) {
        var text = messageText(a);
        text.classList.add('chat-original__text');
        box.appendChild(text);
      }
      if ((a.files || []).length) { box.appendChild(messageFiles(a)); }
    }
  }

  function drawNotice(me) {
    var text = me.page && me.page.notice;
    me.notice.textContent = '';
    me.notice.hidden = !text;
    if (text) { me.notice.appendChild(el('p', null, text)); }
  }

  function drawMessages(me) {
    var list = me.list;
    list.textContent = '';
    me.older.hidden = me.done || !me.messages.length;
    if (!me.messages.length) {
      list.appendChild(el('li', 'chat-messages__empty', me.route.kind === 'comments' ? 'No comments yet.' : 'No messages yet.'));
      return;
    }
    var day = null;
    me.messages.forEach(function (m) {
      var d = String(m.sent || '').slice(0, 10);
      if (d !== day) {
        day = d;
        list.appendChild(el('li', 'chat-day', d ? U.longDate(d) : ''));
      }
      list.appendChild(messageItem(me, m));
    });
  }

  function messageItem(me, m) {
    var li = el('li', 'chat-msg' + (m.mine ? ' chat-msg--mine' : '') + (m.removed ? ' chat-msg--removed' : '') +
      (m.urgent ? ' chat-msg--urgent' : '') + (m.mentions_me || m.everyone && !m.mine ? ' chat-msg--mention' : ''));
    li.id = 'm' + m.id;
    if (!m.mine && m.role !== 'club') { li.appendChild(avatar(m.author, m.photo, 32)); }
    var bubble = el('div', 'chat-msg__bubble');
    var head = el('p', 'chat-msg__who');
    head.appendChild(el('strong', null, m.mine ? 'You' : m.author));
    if (m.role && !m.mine) { head.appendChild(el('span', 'chat-msg__role', U.ROLE_NAME[m.role] || m.role)); }
    if (m.urgent) { head.appendChild(el('span', 'chat-tag chat-tag--warn', 'Urgent')); }
    if (m.mentions_me) { head.appendChild(el('span', 'chat-tag chat-tag--mention', 'Mentions you')); }
    if (m.pinned && !m.removed) { head.appendChild(el('span', 'chat-tag', 'Pinned')); }
    bubble.appendChild(head);
    if (m.removed) {
      bubble.appendChild(el('p', 'chat-msg__text chat-msg__text--removed', 'Message removed'));
    } else {
      if (m.text) { bubble.appendChild(messageText(m)); }
      if ((m.files || []).length) { bubble.appendChild(messageFiles(m)); }
      if (m.poll) { bubble.appendChild(pollBox(me, m)); }
    }
    var foot = el('p', 'chat-msg__foot');
    var time = el('time', null, U.sentLabel(m.sent));
    time.dateTime = String(m.sent || '').replace(' ', 'T');
    foot.appendChild(time);
    if (m.seen && m.seen.of && !m.removed) { foot.appendChild(seenBadge(m.seen, function () { showSeen(m); })); }
    if (me.conv.announcements && !m.removed) {
      var cr = { kind: 'comments', team: me.route.kind === 'club' ? null : me.route.team, id: m.id };
      var label = m.comments_off ? (m.comments ? plural(m.comments, 'comment') + ' · off' : 'Comments off')
        : m.comments ? plural(m.comments, 'comment') : 'Comment';
      foot.appendChild(link(label, U.address(cr), 'chat-msg__comments'));
    }
    var acts = actions(me, m);
    if (acts) { foot.appendChild(acts); }
    bubble.appendChild(foot);
    if (!m.removed && (m.reactions || []).length) {
      bubble.classList.add('chat-msg__bubble--reacted');
      bubble.appendChild(reactionsRow(me, m));
    }
    li.appendChild(bubble);
    return li;
  }

  // a message the API sent back changed (a reaction, a vote, a pin): put it in place
  // messages already on screen, as the API has them now: those that differ are drawn again
  // (one at a time, so the scroll and anything typed stay put). True when a pin came or went.
  function changed(me, got) {
    var by = {}, pins = false;
    me.messages.forEach(function (m) { by[m.id] = m; });
    got.forEach(function (m) {
      var was = by[m.id];
      if (!was || JSON.stringify(was) === JSON.stringify(m)) { return; }
      if (!!was.pinned !== !!m.pinned || (was.pinned && m.removed && !was.removed)) { pins = true; }
      replaceMessage(me, m);
    });
    return pins;
  }

  function replaceMessage(me, m) {
    if (!m || !m.id || open !== me) { return; }
    for (var i = 0; i < me.messages.length; i++) {
      if (me.messages[i].id === m.id) { me.messages[i] = m; }
    }
    var li = document.getElementById('m' + m.id);
    if (li && me.list.contains(li)) { li.replaceWith(messageItem(me, m)); }
  }

  function react(me, m, emoji, on) {
    NCANUI.sending(null, bad(me.status), NCAN.send('/messages/' + m.id + '/react', { emoji: emoji, on: on }), function (r) {
      if (r.status !== 200) { return said(me.status, errorText(r), true); }
      said(me.status, '');
      replaceMessage(me, r.body && r.body.message ? r.body.message : r.body);
    });
  }

  // a message's reactions: its emoji, close together on the bubble's bottom edge; tapping
  // them unfolds upwards each one with its count and who gave it (tap one there to give or
  // take back yours)
  function reactionsRow(me, m) {
    var wrap = el('span', 'chat-report chat-reactions');
    var total = m.reactions.reduce(function (n, x) { return n + x.count; }, 0);
    var button = btn('', 'chat-reactions__btn');
    m.reactions.forEach(function (x) { button.appendChild(el('span', 'chat-reactions__emoji' + (x.mine ? ' chat-reactions__emoji--mine' : ''), x.emoji)); });
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-label', plural(total, 'reaction') + ': ' + m.reactions.map(function (x) { return x.emoji + ' ' + x.count; }).join(', '));
    var menu = el('ul', 'chat-report__menu chat-reactions__menu');
    menu.setAttribute('role', 'menu');
    m.reactions.forEach(function (x) {
      var li = el('li');
      li.setAttribute('role', 'none');
      var b = btn('', 'chat-reactions__item' + (x.mine ? ' chat-reactions__item--mine' : ''), function () {
        closeMenu();
        react(me, m, x.emoji, !x.mine);
      });
      b.setAttribute('role', 'menuitem');
      b.setAttribute('aria-label', x.emoji + ' ' + x.count + (x.mine ? ', yours: take it off' : ', add yours'));
      b.appendChild(el('span', 'chat-reactions__big', x.emoji));
      b.appendChild(el('span', 'chat-reactions__count', String(x.count)));
      var names = (x.who || []).join(', ');
      if (names) {
        b.appendChild(el('span', 'chat-reactions__who', names));
        b.setAttribute('aria-label', x.emoji + ' ' + x.count + ': ' + names + (x.mine ? '. Yours: take it off' : '. Add yours'));
      }
      li.appendChild(b);
      menu.appendChild(li);
    });
    return popup(wrap, button, menu);
  }

  // icons for a message's buttons (24px, drawn with the text colour)
  var ICONS = {
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01" stroke-width="2.4"/>',
    more: '<circle cx="12" cy="5.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18.5" r="1.6"/>',
    plus: '<path d="M12 5v14M5 12h14" stroke-width="2.2"/>',
    chevron: '<path d="M6 9l6 6 6-6" stroke-width="2.2" stroke-linejoin="round"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>'
  };
  function iconBtn(name, label, cls) {
    var b = btn('', 'chat-icon-btn' + (cls ? ' ' + cls : ''));
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="' + (name === 'more' ? 'currentColor' : 'none') +
      '" stroke="' + (name === 'more' ? 'none' : 'currentColor') + '" stroke-width="1.8" stroke-linecap="round">' + ICONS[name] + '</svg>';
    b.setAttribute('aria-label', label);
    b.title = label;
    return b;
  }

  // a pop-up beside a message's button: opens and closes with it, opens upwards when there's
  // no room below in the chat, and one is open at a time
  function popup(wrap, button, menu) {
    button.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
    button.addEventListener('click', function () {
      var was = openMenu && openMenu.menu === menu;
      closeMenu();
      if (was) { return; }
      menu.hidden = false;
      placeMenu(wrap, menu);
      button.setAttribute('aria-expanded', 'true');
      openMenu = { wrap: wrap, menu: menu, button: button };
      var first = menu.querySelector('button');
      if (first) { first.focus(); }
    });
    wrap.appendChild(button);
    wrap.appendChild(menu);
    return wrap;
  }
  // keep an open pop-up inside the chat: upwards when there's no room below, and moved
  // sideways when it would go past either edge
  function placeMenu(wrap, menu) {
    menu.classList.remove('chat-report__menu--up');
    menu.style.transform = '';
    var box = wrap.closest('.chat-scroll');
    if (!box) { return; }
    var area = box.getBoundingClientRect(), got = menu.getBoundingClientRect(), at = wrap.getBoundingClientRect();
    if (got.bottom > area.bottom && got.height < at.top - area.top) { menu.classList.add('chat-report__menu--up'); }
    var shift = got.left < area.left + 8 ? area.left + 8 - got.left : got.right > area.right - 8 ? area.right - 8 - got.right : 0;
    if (shift) { menu.style.transform = 'translateX(' + Math.round(shift) + 'px)'; }
  }

  // the smiley on a message: the seven usual reactions, then any emoji (by group, or typed or
  // pasted, so the phone's or computer's own emoji keyboard works too)
  function reactPicker(me, m) {
    var wrap = el('span', 'chat-report chat-react');
    var button = iconBtn('smile', 'React', 'chat-react__btn');
    button.setAttribute('aria-haspopup', 'dialog');
    var menu = el('div', 'chat-report__menu chat-react__menu');
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'React with an emoji');
    var mine = {};
    (m.reactions || []).forEach(function (x) { if (x.mine) { mine[x.emoji] = true; } });
    function pick(e) {
      closeMenu();
      react(me, m, e, !mine[e]);
    }
    function item(e) {
      var b = btn(e, 'chat-react__item' + (mine[e] ? ' chat-reaction--mine' : ''), function () { pick(e); });
      b.setAttribute('aria-label', (mine[e] ? 'Take off ' : 'React with ') + e);
      return b;
    }
    var quick = el('div', 'chat-react__quick');
    U.REACTIONS.forEach(function (e) { quick.appendChild(item(e)); });
    var more = btn('+', 'chat-react__item chat-react__more');
    more.setAttribute('aria-label', 'More emoji');
    more.setAttribute('aria-expanded', 'false');
    quick.appendChild(more);
    menu.appendChild(quick);
    var all = el('div', 'chat-react__all');
    all.hidden = true;
    var typed = el('form', 'chat-react__type');
    var input = el('input');
    input.type = 'text';
    input.id = 'react-any-' + m.id;
    input.autocomplete = 'off';
    input.maxLength = 16;
    var label = el('label', null, 'Or type any emoji');
    label.htmlFor = input.id;
    var go = btn('React', 'btn btn--sm');
    go.type = 'submit';
    typed.appendChild(label);
    typed.appendChild(input);
    typed.appendChild(go);
    typed.addEventListener('submit', function (e) {
      e.preventDefault();
      var got = U.firstEmoji(input.value);
      if (!got) { input.setCustomValidity('That isn’t an emoji'); input.reportValidity(); return; }
      pick(got);
    });
    input.addEventListener('input', function () { input.setCustomValidity(''); });
    all.appendChild(typed);
    var drawn = false;
    more.addEventListener('click', function () {
      all.hidden = !all.hidden;
      more.setAttribute('aria-expanded', all.hidden ? 'false' : 'true');
      if (!drawn) {    // only drawn the first time it's wanted
        drawn = true;
        var groups = el('div', 'chat-react__groups');
        U.EMOJI_GROUPS.forEach(function (g) {
          groups.appendChild(el('p', 'chat-react__group', g.name));
          var grid = el('div', 'chat-react__grid');
          g.emoji.forEach(function (e) { grid.appendChild(item(e)); });
          groups.appendChild(grid);
        });
        all.appendChild(groups);
      }
      placeMenu(wrap, menu);
      if (!all.hidden) { all.querySelector('.chat-react__grid button').focus(); }
    });
    menu.appendChild(all);
    return popup(wrap, button, menu);
  }

  // a poll: choose (one, or several), see the votes, and (its author, managers) close it
  function pollBox(me, m) {
    var poll = m.poll;
    var box = el('div', 'chat-poll' + (poll.closed ? ' chat-poll--closed' : ''));
    var v = U.pollVotes(poll);
    var chosen = poll.options.filter(function (o) { return o.mine; }).map(function (o) { return o.id; });
    box.appendChild(el('p', 'chat-poll__head', (poll.closed ? 'Poll closed' : poll.multiple ? 'Poll: choose any' : 'Poll: choose one') +
      ' · ' + plural(v.total, 'vote')));
    var ul = el('ul', 'chat-poll__options');
    poll.options.forEach(function (o, i) {
      var li = el('li');
      var b = btn('', 'chat-poll__option' + (o.mine ? ' chat-poll__option--mine' : ''), function () {
        var next;
        if (poll.multiple) {
          next = o.mine ? chosen.filter(function (id) { return id !== o.id; }) : chosen.concat([o.id]);
        } else {
          next = o.mine ? [] : [o.id];
        }
        NCANUI.sending(b, bad(me.status), NCAN.send('/messages/' + m.id + '/vote', { options: next }), function (r) {
          if (r.status !== 200) { return said(me.status, errorText(r), true); }
          said(me.status, '');
          replaceMessage(me, r.body && r.body.message ? r.body.message : r.body);
        });
      });
      b.disabled = !!poll.closed;
      b.setAttribute('aria-pressed', o.mine ? 'true' : 'false');
      b.style.setProperty('--share', v.shares[i] + '%');
      b.appendChild(el('span', 'chat-poll__label', (o.mine ? '✓ ' : '') + o.label));
      b.appendChild(el('span', 'chat-poll__votes', String(o.votes || 0)));
      li.appendChild(b);
      if ((o.voters || []).length) { li.appendChild(el('span', 'chat-poll__voters', o.voters.join(', '))); }
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (!poll.closed && (m.mine || (me.team && managing(me.team)))) {
      box.appendChild(btn('Close the poll', 'chat-link-btn', function (b) {
        NCANUI.sending(b, bad(me.status), NCAN.send('/messages/' + m.id + '/close-poll', {}), function (r) {
          if (r.status !== 200) { return said(me.status, errorText(r), true); }
          said(me.status, '');
          if (r.body && r.body.id) { replaceMessage(me, r.body); } else { load(me, false); }
        });
      }));
    }
    return box;
  }

  // the chat's pinned messages, above it
  function drawPins(me) {
    var path = U.pinnedPath(me.route);
    if (!path || !me.pins) { return; }
    NCAN.get(path).then(function (doc) {
      if (open !== me) { return; }
      var list = (doc.messages || []).filter(function (m) { return !m.removed; });
      me.pins.textContent = '';
      me.pins.hidden = !list.length;
      if (!list.length) { return; }
      me.pins.appendChild(el('p', 'chat-pins__head', list.length === 1 ? 'Pinned' : plural(list.length, 'pinned message')));
      var ul = el('ul');
      list.forEach(function (m) {
        var li = el('li');
        var at = plain(me.route);
        at.msg = m.id;
        var text = String(m.text || (m.poll ? 'A poll' : (m.files || []).length ? 'Files' : '')).replace(/\s+/g, ' ');
        li.appendChild(link((m.mine ? 'You' : m.author) + ': ' + (text.length > 120 ? text.slice(0, 119) + '…' : text),
          U.address(at)));
        ul.appendChild(li);
      });
      me.pins.appendChild(ul);
    }, function () { me.pins.hidden = true; });
  }

  // who has seen a message (or an event): the API gives its author a count, and the
  // conversation's managers the names too. Seen is having opened the chat since it came.
  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/>' +
    '<circle cx="12" cy="12" r="3"/></svg>';
  function seenBadge(s, pick) {
    var all = s.n >= s.of;
    var label = all ? 'Seen by all ' + s.of : 'Seen by ' + s.n + ' of ' + s.of;
    var b = btn('', 'chat-seen' + (all ? ' chat-seen--all' : ''), pick);
    b.innerHTML = EYE;
    b.appendChild(el('span', null, all ? 'All ' + s.of : s.n + '/' + s.of));
    b.setAttribute('aria-label', label);
    b.title = label;
    return b;
  }
  function seenDialog(title, seen, notSeen) {
    var box = NCANUI.dialog({ title: title, cls: 'chat-seen-dialog' });
    var body = el('div', 'chat-seen-list');
    [['Not yet', notSeen], ['Seen', seen]].forEach(function (g) {
      if (!g[1].length) { return; }
      body.appendChild(el('h3', 'chat-seen-list__head', g[0] + ' (' + g[1].length + ')'));
      var ul = el('ul', 'chat-seen-list__people');
      g[1].forEach(function (n) {
        var li = el('li');
        li.appendChild(avatar(n, null, 28));
        li.appendChild(el('span', null, n));
        ul.appendChild(li);
      });
      body.appendChild(ul);
    });
    box.form.insertBefore(body, box.acts);
    var close = el('button', 'btn btn--sm', 'Close');
    close.type = 'submit';
    box.acts.appendChild(close);
    box.show(close);
  }
  function showSeen(m) {
    NCAN.get('/messages/' + m.id + '/seen').then(function (d) {
      if (typeof d.seen === 'number') {
        return tell(d.of != null ? 'Seen by ' + d.seen + ' of ' + d.of : 'Seen by',
          d.of != null ? 'The team’s managers can see who has and hasn’t seen it.'
            : plural(d.seen, 'person', 'people') + ' so far.');
      }
      seenDialog('Seen by ' + d.seen.length + ' of ' + d.of, d.seen, d.not_seen);
    }, function (err) { tell('Couldn’t see who has read it', err.message); });
  }

  // a recap's, a shared chart's or a training plan's link (/r/<id>, /s/<id>,
  // /junior-athletics/plan/<date>) shows as its share image, linking to it; a message
  // that's only such links shows just the images. The API says which of a sent message's
  // links they are (U.cardsOf); this is for one still being typed. Only the club's own: a
  // picture from anywhere else would tell that site who is reading (U.isCard)
  function isCard(url) { return U.isCard(url, NCANApiBase.API); }
  function cardLink(url) {
    var a = link('', url, 'chat-card-link');
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    var img = el('img');
    img.alt = 'Open the shared page';
    img.loading = 'lazy';
    img.src = url + '.jpg';
    img.addEventListener('error', function () {   // the card is a .png instead, or gone
      if (img.src.slice(-4) === '.jpg' && !/\/plan\//.test(url)) { img.src = url + '.png'; } else { a.replaceWith(link(url, url)); }
    });
    var label = U.cardLabel(url);
    var pic = el('span', 'chat-card-link__pic');
    pic.appendChild(img);
    var mark = el('span', 'chat-card-link__mark');
    mark.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">' + ICONS.link + '</svg>';
    pic.appendChild(mark);
    a.appendChild(pic);
    var cap = el('span', 'chat-card-link__caption');
    if (label.site) { cap.appendChild(el('span', 'chat-card-link__site', label.site)); }
    cap.appendChild(el('span', 'chat-card-link__title', label.title));
    cap.appendChild(el('span', 'chat-card-link__go', '↗'));
    a.appendChild(cap);
    img.alt = label.title;
    a.setAttribute('aria-label', label.title + (label.site ? ' on ' + label.site : '') + ' (opens in a new tab)');
    return a;
  }
  function messageText(m) {
    var p = el('p', 'chat-msg__text');
    var cards = [], words = false, own = U.cardsOf(m, NCANApiBase.API);
    U.parts(m).forEach(function (part) {
      if (part.link && own.indexOf(part.link) !== -1) {
        cards.push(cardLink(part.link));
      } else if (part.link) {
        var a = link(part.link, part.link);
        a.target = '_blank';
        a.rel = 'noopener noreferrer nofollow';
        p.appendChild(a);
        words = true;
      } else if (part.mention) {
        p.appendChild(el('strong', 'chat-mention', part.mention));
        words = true;
      } else {
        p.appendChild(document.createTextNode(part.text));
        if (/\S/.test(part.text)) { words = true; }
      }
    });
    if (!cards.length) { return p; }
    var box = el('div', 'chat-msg__cards');
    if (words) { box.appendChild(p); }
    cards.forEach(function (c) { box.appendChild(c); });
    return box;
  }

  function fileUrl(f) { return NCAN.api + '/files/' + encodeURIComponent(f.key); }

  function messageFiles(m) {
    var box = el('div', 'chat-files');
    m.files.forEach(function (f) {
      if (/^image\//.test(f.type)) {
        var a = link('', fileUrl(f), 'chat-file chat-file--image');
        a.target = '_blank';
        a.rel = 'noopener';
        var img = el('img');
        img.src = fileUrl(f);
        img.alt = f.name;
        img.loading = 'lazy';
        a.appendChild(img);
        box.appendChild(a);
      } else if (/^video\//.test(f.type)) {
        var v = el('video', 'chat-file chat-file--video');
        v.controls = true;
        v.preload = 'metadata';
        v.src = fileUrl(f);
        v.setAttribute('aria-label', f.name);
        box.appendChild(v);
      } else {
        var d = link(f.name + ' (' + U.sizeLabel(f.size) + ')', fileUrl(f), 'chat-file chat-file--doc');
        d.target = '_blank';
        d.rel = 'noopener';
        box.appendChild(d);
      }
    });
    return box;
  }

  function actions(me, m) {
    if (m.removed || m.role === 'club') { return null; }
    var concern = me.route.kind === 'concern';
    var manager = me.team && managing(me.team);
    var clubStaff = me.route.kind === 'club' && NCAN.atLeast(who, 'committee');
    var wrap = el('span', 'chat-msg__acts');
    if (!concern) { wrap.appendChild(reactPicker(me, m)); }
    if (clubStaff) {             // a team's messages show who has seen them in their footer (seenBadge)
      wrap.appendChild(btn('Seen by', 'chat-link-btn', function () { showSeen(m); }));
    }
    if (me.conv.announcements && (m.mine || manager || clubStaff)) {
      wrap.appendChild(btn(m.comments_off ? 'Turn comments on' : 'Turn comments off', 'chat-link-btn', function (b) {
        NCANUI.sending(b, null, NCAN.send('/messages/' + m.id + '/comments/off', { off: !m.comments_off }), function (r) {
          if (r.status >= 300) { return tell('Couldn’t change that', errorText(r)); }
          load(me, false);
        });
      }));
    }
    var options = [];
    if (U.pinnedPath(me.route) && (manager || clubStaff)) {
      options.push({ text: m.pinned ? 'Unpin' : 'Pin', sub: m.pinned ? 'Take it off the top of the chat' : 'Keep it at the top of the chat',
        pick: function () {
          NCANUI.sending(null, null, NCAN.send('/messages/' + m.id + '/pin', { on: !m.pinned }), function (r) {
            if (r.status >= 300) { return tell('Couldn’t change that', errorText(r)); }
            if (r.body && r.body.id) { replaceMessage(me, r.body); } else { load(me, false); }
            drawPins(me);
          });
        } });
    }
    if (!concern && (m.mine || manager)) {
      options.push({ text: 'Remove', sub: 'Hide it for everyone', danger: true, pick: function () {
        ask({ title: 'Remove this message?', text: 'It’s hidden for everyone. The club keeps it for its safeguarding records.',
              ok: 'Remove', danger: true }).then(function (yes) {
          if (!yes) { return; }
          NCANUI.sending(null, null, NCAN.send('/messages/' + m.id + '/remove', {}), function (r) {
            if (r.status >= 300) { return tell('Couldn’t remove it', errorText(r)); }
            load(me, false);
          });
        });
      } });
    }
    if (!concern && !m.mine) {
      options.push({ text: 'Safeguarding concern', sub: 'To the club’s safeguarding contacts', line: !!options.length,
        pick: function () { reportSafeguarding(m); } });
    }
    if (!concern) {
      options.push({ text: 'Report an issue', sub: 'Something wrong or not working', line: !!options.length && m.mine,
        pick: function () { reportIssue(me, m); } });
    }
    if (options.length) { wrap.appendChild(moreMenu(options)); }
    return wrap.childNodes.length ? wrap : null;
  }

  // the menu (⋮) on a message: pin, remove, and report it (to the safeguarding contacts, or as
  // another issue), as each person may
  var openMenu = null;
  function closeMenu() {
    if (!openMenu) { return; }
    openMenu.menu.hidden = true;
    openMenu.button.setAttribute('aria-expanded', 'false');
    openMenu = null;
  }
  document.addEventListener('click', function (e) {
    if (openMenu && !openMenu.wrap.contains(e.target)) { closeMenu(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openMenu) { var b = openMenu.button; closeMenu(); b.focus(); }
  });

  function moreMenu(options, icon, label, cls) {
    var wrap = el('span', 'chat-report' + (cls ? ' ' + cls : ''));
    var button = iconBtn(icon || 'more', label || 'More options for this message', 'chat-report__btn');
    button.setAttribute('aria-haspopup', 'menu');
    var menu = el('ul', 'chat-report__menu');
    menu.setAttribute('role', 'menu');
    options.forEach(function (o) {
      var li = el('li', o.line ? 'chat-report__line' : null);
      li.setAttribute('role', 'none');
      var b = btn('', 'chat-report__item' + (o.danger ? ' chat-report__item--danger' : ''), function () { closeMenu(); o.pick(); });
      b.setAttribute('role', 'menuitem');
      o.title = el('strong', null, o.text);
      b.appendChild(o.title);
      if (o.sub) { b.appendChild(el('span', null, o.sub)); }
      li.appendChild(b);
      menu.appendChild(li);
    });
    menu.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') { return; }
      e.preventDefault();
      var items = [].slice.call(menu.querySelectorAll('button'));
      var i = items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      items[(i + items.length) % items.length].focus();
    });
    return popup(wrap, button, menu);
  }

  // `again`: the words typed before, when the club couldn't be reached
  function reportSafeguarding(m, again) {
    ask({ title: again === undefined ? 'Report a safeguarding concern about this message' : 'Your report may not have been sent',
          input: 'Why (optional)', multiline: true, max: 600, value: again,
          text: again !== undefined ? U.UNSENT + ' ' + U.HELP_NOW : 'The club’s safeguarding contacts (the committee and administrators) see it, with who wrote it. They’re told by email that there’s a report, never what it says.',
          ok: 'Report' }).then(function (why) {
      if (why === null) { return; }
      NCAN.send('/messages/' + m.id + '/report', { why: why || 'Reported from the website' }).then(function (r) {
        if (r.status === 409) { return tell('Already reported', errorText(r, 'You’ve reported this message already.')); }
        if (r.status >= 300) { return tell('Couldn’t report it', errorText(r)); }
        tell('Reported', 'The club’s safeguarding contacts have it. Thank you.');
      }, function () { reportSafeguarding(m, why); });
    });
  }

  function reportIssue(me, m, again) {
    ask({ title: again === undefined ? 'Report an issue with this message' : 'Your report may not have been sent',
          input: 'What’s wrong?', multiline: true, max: 600, value: again,
          text: again !== undefined ? U.UNSENT : 'It goes to the club’s administrators, with a copy of the message and where it was. For anything about someone’s safety, choose Safeguarding concern instead.',
          ok: 'Report' }).then(function (what) {
      if (what === null) { return; }
      var at = plain(me.route);
      at.msg = m.id;
      NCAN.send('/issues', { text: U.issueAbout(what, m, convTitle(me.route), U.link(at, location.origin)) }).then(function (r) {
        if (r.status >= 300) { return tell('Couldn’t report it', errorText(r)); }
        tell('Reported', 'The club’s administrators have it, and you’ll get an email to say so. Thank you.');
      }, function () { reportIssue(me, m, what); });
    });
  }

  /* Writing a message ----------------------------------------------------------- */
  // which chat a draft is for: its whole address, whichever message it's opened at
  function draftPlace(r) { return U.address(plain(r)); }

  function drawFoot(me) {
    var foot = me.foot;
    foot.textContent = '';
    me.composer = null;
    var page = me.page || {};
    if (!page.can_post) {
      if (page.why_not) { foot.appendChild(el('p', 'chat-why-not', page.why_not)); }
      return;
    }
    me.composer = composer(me);
    foot.appendChild(me.composer);
  }

  function composer(me) {
    var r = me.route, conv = me.conv;
    var form = el('form', 'chat-compose');
    form.noValidate = true;
    var family = r.kind === 'family';
    if (family && me.page && me.page.notice) {
      form.appendChild(el('p', 'chat-compose__family', 'Your message goes to the whole family chat: everyone listed above reads it.'));
    }
    var files = [], picked = [], everyone = false, people = null;
    var place = draftPlace(r);
    var ready = false;                       // the kept draft is back in the box
    function inBox() {
      return window.ChatDrafts.of({ text: ta.value, files: files, picked: picked, everyone: everyone,
        urgent: urgent && urgent.checked, comments: !comments || comments.checked,
        poll: pollOn ? { choices: pollRows, several: several.checked } : null });
    }
    // after every change; not from a box that has been left (an upload finishing, say)
    function keep() {
      if (ready && open === me && me.composer === form) { drafts.set(place, inBox(), r.kind === 'concern'); }
    }
    var chips = el('ul', 'chat-chips');
    var preview = el('div', 'chat-compose__preview');
    preview.hidden = true;
    var offersBox = el('ul', 'chat-offers');
    offersBox.setAttribute('role', 'listbox');
    offersBox.id = 'chat-offers';
    offersBox.hidden = true;
    var row = el('div', 'chat-compose__row');
    var ta = el('textarea', 'chat-compose__text');
    ta.maxLength = 2000;
    ta.rows = 2;
    ta.placeholder = family ? 'Write to the family (their parents and guardians read everything)'
      : r.kind === 'comments' ? 'Write a comment' : 'Write a message';
    ta.setAttribute('aria-label', ta.placeholder);
    ta.setAttribute('aria-controls', 'chat-offers');
    ta.setAttribute('aria-autocomplete', 'list');
    var picker = null;
    if (conv.upload) {
      picker = el('input');
      picker.type = 'file';
      picker.multiple = true;
      picker.accept = 'image/*,video/mp4,video/quicktime,video/webm,application/pdf';
      picker.hidden = true;
      row.appendChild(picker);
    }
    var addOptions = [];
    if (picker) {
      addOptions.push({ text: 'File', pick: function () { picker.click(); } });
    }
    var addSlot = el('span', 'chat-compose__add');
    row.appendChild(addSlot);
    row.appendChild(ta);
    // Send: a paper plane, with the word kept for screen readers (styles.css hides it)
    var send = el('button', 'btn btn--sm chat-send');
    send.innerHTML = '<svg class="chat-send__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4 18-7Z"/></svg>' +
      '<span class="chat-send__word">Send</span>';
    send.title = 'Send';
    send.type = 'submit';
    row.appendChild(send);
    var extras = el('p', 'chat-compose__extras');
    var urgent = null, comments = null;
    if (r.kind === 'announcements' || r.kind === 'club') {
      urgent = el('input');
      urgent.type = 'checkbox';
      var ul = el('label', 'chat-check');
      ul.appendChild(urgent);
      ul.appendChild(document.createTextNode(' Urgent: comes through quiet hours (9 pm to 7 am)'));
      extras.appendChild(ul);
      comments = el('input');
      comments.type = 'checkbox';
      comments.checked = true;
      var cl = el('label', 'chat-check');
      cl.appendChild(comments);
      cl.appendChild(document.createTextNode(' Allow comments'));
      extras.appendChild(cl);
      urgent.addEventListener('change', keep);
      comments.addEventListener('change', keep);
    }
    // the /commands (typing / or /? lists them): /file and /poll where the + menu has them;
    // /recap, /share and /training, which put a link in the message box; and /remind and
    // /calendar for a team's managers in its chat and announcements
    var commands = [];
    var calendarOn = me.team && managing(me.team) && (r.kind === 'chat' || r.kind === 'announcements');
    function runCommand(name) {
      ta.value = '';
      drawOffers();
      keep();
      if (name === 'file') { picker.click(); return; }
      if (name === 'poll') {
        if (!pollOn) { setPoll(true); }
        var first = pollEdit.querySelector('input');
        if (first) { first.focus(); }
        return;
      }
      if (['recap', 'share', 'training', 'remind'].indexOf(name) >= 0) {
        EV.commandPick(name, me.team).then(function (x) {
          if (x) {
            ta.value = U.commandText(name, x, location.origin);
            ta.dispatchEvent(new Event('input'));
          }
          ta.focus();
        });
        return;
      }
      if (name !== 'calendar') { return; }
      EV.calendarPick(me.team).then(function (ev) {
        if (ev && ev.id) {
          said(status, '');
          status.appendChild(document.createTextNode(ev.title ? ev.title + ' is on the team’s events. ' : 'It’s on the team’s events. '));
          status.appendChild(link('Open it (who’s going, the roster)', U.address({ kind: 'event', team: me.team, id: ev.id })));
          if (r.kind === 'announcements') { load(me, true); }
        }
        ta.focus();
      });
    }

    // a poll: the message is the question, with two to ten choices
    var pollOn = false, pollRows = ['', ''], pollEdit = null, several = null;
    if (r.kind !== 'comments' && r.kind !== 'concern') {
      pollEdit = el('div', 'chat-poll-edit');
      pollEdit.hidden = true;
      several = el('input');
      several.type = 'checkbox';
      several.addEventListener('change', keep);
      addOptions.push({ text: 'Poll', pick: function () {
        setPoll(!pollOn);
        if (pollOn) { var first = pollEdit.querySelector('input'); if (first) { first.focus(); } }
      } });
    }
    var pollOption = pollEdit ? addOptions[addOptions.length - 1] : null;
    function setPoll(on) {
      pollOn = on;
      pollEdit.hidden = !on;
      if (on) { drawPoll(); }
      pollOption.title.textContent = on ? 'No poll' : 'Poll';
      keep();
    }
    if (picker) { commands.push({ name: 'file', text: 'Attach a picture, video or PDF' }); }
    if (pollEdit) { commands.push({ name: 'poll', text: 'Add a poll' }); }
    if (r.kind !== 'concern') {
      commands.push({ name: 'recap', text: 'Post a meeting recap' });
      if (who) { commands.push({ name: 'share', text: 'Post a chart or card you’ve shared' }); }
      commands.push({ name: 'training', text: 'Post a training plan' });
    }
    if (calendarOn) {
      commands.push({ name: 'remind', text: 'Remind the team to answer for an event' });
      commands.push({ name: 'calendar', text: 'Add an event from the club calendar' });
      addOptions.push({ text: 'Event', pick: function () { runCommand('calendar'); } });
    }
    if (addOptions.length) { addSlot.appendChild(moreMenu(addOptions, 'plus', 'Add a file, a poll or an event', 'chat-add')); }
    function drawPoll() {
      pollEdit.textContent = '';
      pollEdit.appendChild(el('p', 'note', 'Write the question as the message, and the choices here.'));
      pollRows.forEach(function (v, i) {
        var line = el('p', 'chat-poll-edit__row');
        var input = el('input');
        input.maxLength = 80;
        input.value = v;
        input.placeholder = 'Choice ' + (i + 1);
        input.setAttribute('aria-label', 'Choice ' + (i + 1));
        input.addEventListener('input', function () { pollRows[i] = input.value; keep(); });
        line.appendChild(input);
        if (pollRows.length > 2) {
          var x = btn('×', 'chat-chip__x', function () { pollRows.splice(i, 1); drawPoll(); keep(); });
          x.setAttribute('aria-label', 'Take off choice ' + (i + 1));
          line.appendChild(x);
        }
        pollEdit.appendChild(line);
      });
      var more = el('p', 'chat-actions');
      if (pollRows.length < 10) {
        more.appendChild(btn('Add a choice', 'btn btn--ghost btn--sm', function () { pollRows.push(''); drawPoll(); keep(); }));
      }
      var sl = el('label', 'chat-check');
      sl.appendChild(several);
      sl.appendChild(document.createTextNode(' People can choose more than one'));
      more.appendChild(sl);
      pollEdit.appendChild(more);
    }

    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');

    form.appendChild(offersBox);
    form.appendChild(chips);
    form.appendChild(preview);
    if (pollEdit) { form.appendChild(pollEdit); }
    form.appendChild(row);
    if (extras.childNodes.length) { form.appendChild(extras); }
    form.appendChild(status);

    if (conv.mention) {
      var q = (me.team ? 'team=' + me.team + '&' : '') + 'channel=' + encodeURIComponent(conv.mention);
      NCAN.get('/mentionable?' + q).then(function (d) { people = d; }, function () { people = null; });
    }

    function drawChips() {
      chips.textContent = '';
      files.forEach(function (f, i) {
        var li = el('li', 'chat-chip');
        li.appendChild(el('span', null, f.name + (f.size ? ' · ' + U.sizeLabel(f.size) : '')));
        if (f.busy) {
          li.appendChild(el('span', 'chat-chip__busy', 'Uploading…'));
        } else {
          var x = btn('×', 'chat-chip__x');
          x.setAttribute('aria-label', 'Don’t send ' + f.name);
          x.addEventListener('click', function () { files.splice(i, 1); drawChips(); });
          li.appendChild(x);
        }
        chips.appendChild(li);
      });
      keep();
    }

    if (picker) {
      picker.addEventListener('change', function () {
        var list = Array.prototype.slice.call(picker.files || []);
        picker.value = '';
        list.forEach(function (file) {
          if (files.length >= 10) { said(status, 'Up to 10 files in one message.', true); return; }
          if (file.size > U.FILE_MAX) {
            said(status, file.name + ' is bigger than 20 MB, so it can’t be sent.', true);
            return;
          }
          var entry = { name: file.name, size: file.size, busy: true };
          files.push(entry);
          drawChips();
          var up = conv.upload;
          var path = '/files?' + (up.team ? 'team=' + up.team + '&' : '') + 'channel=' + encodeURIComponent(up.channel) +
            '&name=' + encodeURIComponent(file.name.slice(0, 80));
          NCAN.sendFile(path, file).then(function (res) {
            if (res.status !== 201) {
              files.splice(files.indexOf(entry), 1);
              said(status, file.name + ': ' + errorText(res, 'it couldn’t be uploaded.'), true);
            } else {
              entry.busy = false;
              entry.id = res.body.id;
              entry.name = res.body.name;
            }
            drawChips();
          }, function (e) {
            files.splice(files.indexOf(entry), 1);
            said(status, e.message, true);
            drawChips();
          });
        });
      });
    }

    // @mentions: typing @ and some letters offers the people in this chat
    var current = [], chosen = 0;
    function drawOffers() {
      var t = U.typingMention(ta.value, ta.selectionStart);
      current = t && people ? U.offers(people.people, people.everyone, t.query) : [];
      var cmds = U.commandOffers(ta.value, commands);
      if (cmds.length) { current = cmds.map(function (c) { return { command: c.name, name: c.name, text: c.text }; }); }
      offersBox.textContent = '';
      offersBox.hidden = !current.length;
      ta.setAttribute('aria-expanded', current.length ? 'true' : 'false');
      if (chosen >= current.length) { chosen = 0; }
      current.forEach(function (x, i) {
        var li = el('li', 'chat-offer');
        li.setAttribute('role', 'option');
        li.id = 'chat-offer-' + i;
        li.setAttribute('aria-selected', i === chosen ? 'true' : 'false');
        if (x.command) {
          li.appendChild(el('strong', null, '/' + x.name));
          li.appendChild(el('span', null, ' ' + x.text));
        } else {
          if (x.id !== -1) { li.appendChild(avatar(x.name, x.photo, 24)); }
          li.appendChild(el('strong', null, '@' + x.name));
          li.appendChild(el('span', null, x.id === -1 ? ' tells everyone here' : ' ' + (U.ROLE_NAME[x.role] || x.role || '')));
        }
        li.addEventListener('mousedown', function (e) { e.preventDefault(); pick(x); });
        offersBox.appendChild(li);
      });
      if (current.length) { ta.setAttribute('aria-activedescendant', 'chat-offer-' + chosen); }
      else { ta.removeAttribute('aria-activedescendant'); }
    }
    function pick(x) {
      if (x.command) { runCommand(x.command); return; }
      var t = U.typingMention(ta.value, ta.selectionStart);
      if (!t) { return; }
      var before = ta.value.slice(0, t.start), after = ta.value.slice(ta.selectionStart);
      var put = '@' + x.name + ' ';
      ta.value = before + put + after;
      ta.selectionStart = ta.selectionEnd = before.length + put.length;
      if (x.id === -1) { everyone = true; } else { picked.push(x); }
      drawOffers();
      keep();
      ta.focus();
    }
    ta.addEventListener('input', drawOffers);
    ta.addEventListener('input', keep);
    // a recap's or training plan's link shows how it'll look before it's sent
    var previewKey = '';
    function drawPreview() {
      var urls = (ta.value.match(/https?:\/\/\S+/g) || []).filter(isCard);
      var key = urls.join(' ');
      if (key === previewKey) { return; }
      previewKey = key;
      preview.textContent = '';
      preview.hidden = !urls.length;
      if (!urls.length) { return; }
      preview.appendChild(el('p', 'chat-compose__preview-note', urls.length > 1 ? 'These links show in the chat as their pictures:' : 'This link shows in the chat as its picture:'));
      urls.forEach(function (u) { preview.appendChild(cardLink(u)); });
    }
    ta.addEventListener('input', drawPreview);
    ta.addEventListener('click', drawOffers);
    ta.addEventListener('blur', function () { setTimeout(function () { offersBox.hidden = true; }, 150); });
    ta.addEventListener('keydown', function (e) {
      if (current.length && !offersBox.hidden) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          chosen = (chosen + (e.key === 'ArrowDown' ? 1 : current.length - 1)) % current.length;
          drawOffers();
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(current[chosen]); return; }
        if (e.key === 'Escape') { offersBox.hidden = true; current = []; return; }
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = ta.value.trim();
      var typed = commands.filter(function (c) { return U.isCommand(text, c.name); })[0];
      if (typed) { runCommand(typed.name); return; }
      if (files.some(function (f) { return f.busy; })) { said(status, 'Wait for the files to finish uploading.', true); return; }
      var choices = pollOn ? pollRows.map(function (x) { return x.trim(); }).filter(Boolean) : [];
      if (pollOn && (!text || choices.length < 2)) {
        said(status, !text ? 'Write the poll’s question as the message.' : 'A poll needs at least two choices.', true);
        return;
      }
      if (!text && !files.length) { return; }
      var body = { text: text };
      if (pollOn) { body.poll = { options: choices, multiple: several.checked }; }
      if (files.length) { body.files = files.map(function (f) { return f.id; }); }
      var ids = U.mentionIds(text, picked);
      if (ids.length) { body.mentions = ids; }
      if (everyone && text.indexOf('@everyone') >= 0) { body.everyone = true; }
      if (urgent && urgent.checked) { body.urgent = true; }
      if (comments && !comments.checked) { body.comments = false; }
      send.disabled = true;
      said(status, '');
      var sent = JSON.stringify(inBox());
      NCAN.send(conv.messages, body).then(function (res) {
        send.disabled = false;
        if (res.status !== 201) { said(status, 'Not sent: ' + errorText(res), true); return; }
        if (open !== me) {
          // sent after its chat was left: its draft goes, and from the box if it's been opened again
          if (JSON.stringify(drafts.get(place)) === sent) {
            drafts.set(place, null);
            if (open && open.composer && draftPlace(open.route) === place) { drawFoot(open); }
          }
          return;
        }
        ta.value = '';
        files = []; picked = []; everyone = false;
        if (urgent) { urgent.checked = false; }
        if (comments) { comments.checked = true; }
        if (pollOn) {
          pollRows = ['', ''];
          several.checked = false;
          setPoll(false);
        }
        drawChips();
        drawOffers();
        drawPreview();
        load(me, true).then(function () { me.scroller.scrollTop = me.scroller.scrollHeight; });
        ta.focus();
      }, function (err) { send.disabled = false; said(status, 'Not sent: ' + err.message, true); });
    });

    // what was typed here and not sent
    var kept = drafts.get(place);
    if (kept) {
      ta.value = kept.text;
      files = kept.files.slice();
      picked = kept.picked.slice();
      everyone = kept.everyone;
      if (urgent) { urgent.checked = kept.urgent; }
      if (comments) { comments.checked = kept.comments; }
      if (kept.poll && pollEdit) {
        pollRows = kept.poll.choices.slice();
        several.checked = kept.poll.several;
        setPoll(true);
      }
      drawChips();
      drawPreview();
      if (kept.lost.length) {
        said(status, kept.lost.join(', ') + (kept.lost.length > 1 ? ' were' : ' was') +
          ' still uploading when you left this chat. Add ' + (kept.lost.length > 1 ? 'them' : 'it') + ' again to send ' +
          (kept.lost.length > 1 ? 'them.' : 'it.'), true);
        drafts.set(place, inBox(), r.kind === 'concern');      // said once
      }
    }
    ready = true;
    return form;
  }

  /* A team: its chats, athletes, people, end date ------------------------------- */
  function extendBanner(t) {
    var left = closing(t);
    if (left === null) { return null; }
    var box = el('div', 'chat-banner');
    box.appendChild(el('p', 'chat-banner__head', t.name + ' closes on ' + U.longDate(t.archive_on) +
      (left <= 0 ? ' (today)' : left === 1 ? ' (tomorrow)' : ' (in ' + left + ' days)') + '.'));
    box.appendChild(el('p', null, 'After that it’s gone for everyone except the club’s committee, who keep a read-only copy.'));
    if (t.roles && t.roles.indexOf('manager') >= 0) {
      var status = el('p', 'chat-said');
      status.setAttribute('role', 'status');
      var acts = el('p', 'chat-actions');
      acts.appendChild(el('span', null, 'Still going? '));
      [1, 2].forEach(function (years) {
        acts.appendChild(btn(years === 1 ? 'Keep it one more year' : 'Keep it two more years',
          years === 1 ? 'btn btn--sm' : 'btn btn--ghost btn--sm', function (b) {
          var day = U.addYears(t.archive_on, years);
          NCANUI.sending(b, bad(status), NCAN.send('/teams/' + t.id, { archive_on: day }), function (r) {
            if (r.status !== 200) { said(status, errorText(r), true); return; }
            t.archive_on = (r.body && r.body.archive_on) || day;
            said(status, t.name + ' now closes on ' + U.longDate(t.archive_on) + '.');
            acts.remove();
            box.querySelector('.chat-banner__head').textContent = t.name + ' now closes on ' + U.longDate(t.archive_on) + '.';
            renderList();
          });
        }));
      });
      box.appendChild(acts);
      box.appendChild(status);
    }
    return box;
  }

  function showTeam(id) {
    var p = pane();
    var t = teamById(id);
    if (!t) {
      paneHead(p, 'Team');
      p.appendChild(el('p', 'chat-pane__body', 'This team isn’t one you’re on, or it has closed.'));
      return;
    }
    var tools = paneHead(p, t.name, t.builtin ? 'The club’s own team' : t.season);
    var teamMute = btn(t.muted ? 'Unmute team' : 'Mute team', 'btn btn--ghost btn--sm');
    teamMute.title = 'Notifications from this whole team, on your phone and in this browser';
    teamMute.setAttribute('aria-pressed', t.muted ? 'true' : 'false');
    teamMute.addEventListener('click', function () {
      NCANUI.sending(teamMute, null, NCAN.send('/teams/' + t.id + '/mute', { muted: !t.muted }), function (r) {
        if (r.status !== 200) { return tell('Couldn’t change that', errorText(r)); }
        t.muted = r.body.muted;
        teamMute.textContent = t.muted ? 'Unmute team' : 'Mute team';
        teamMute.setAttribute('aria-pressed', t.muted ? 'true' : 'false');
        renderList();
      });
    });
    tools.appendChild(teamMute);
    var body = el('div', 'chat-pane__body');
    p.appendChild(body);
    var banner = extendBanner(t);
    if (banner) { body.appendChild(banner); }
    if (t.muted) { body.appendChild(el('p', 'note', 'This team is muted: no notifications from it on your phone or here, except when someone mentions you.')); }
    var manage = t.roles.indexOf('manager') >= 0;

    body.appendChild(eventsCard(t, manage));
    var chatsBox = el('div', 'chat-card');
    chatsBox.appendChild(el('h3', null, 'Chats'));
    var ul = el('ul', 'chat-rows');
    (t.channels || []).forEach(function (c) {
      var li = el('li');
      li.appendChild(link(c.channel === 'chat' ? 'Team chat' : 'Announcements', U.address({ kind: c.channel, team: t.id })));
      if (c.unread) { li.appendChild(el('span', 'chat-badge', String(c.unread))); }
      ul.appendChild(li);
    });
    chatsBox.appendChild(ul);
    body.appendChild(chatsBox);

    var subs = t.subs || [];
    if (subs.length || (manage && !t.builtin)) {
      var sb = el('div', 'chat-card');
      sb.appendChild(el('h3', null, 'Sub chats'));
      var sul = el('ul', 'chat-rows');
      subs.forEach(function (s) {
        var li = el('li');
        li.appendChild(link(s.name, U.address(s['in'] === false ? { kind: 'sub', id: s.id, view: 'people' } : { kind: 'sub', id: s.id })));
        li.appendChild(el('span', 'chat-rows__sub', (s.everyone ? 'Whole team' : plural(s.people || 0, 'person', 'people')) +
          (s['in'] === false ? ' · you’re not in it' : '')));
        li.appendChild(link('People', U.address({ kind: 'sub', id: s.id, view: 'people' }), 'chat-rows__more'));
        if (s.unread) { li.appendChild(el('span', 'chat-badge', String(s.unread))); }
        sul.appendChild(li);
      });
      sb.appendChild(sul);
      if (manage && !t.builtin) { sb.appendChild(link('Start a sub chat', U.address({ kind: 'new-sub', team: t.id }), 'btn btn--ghost btn--sm')); }
      body.appendChild(sb);
    }

    if ((t.family || []).length) {
      var fb = el('div', 'chat-card');
      fb.appendChild(el('h3', null, 'Family chats'));
      var ful = el('ul', 'chat-rows');
      t.family.forEach(function (f) {
        var li = el('li');
        li.appendChild(link((f.name || 'Athlete') + '’s family', U.address({ kind: 'family', team: t.id, id: f.id })));
        li.appendChild(el('span', 'chat-rows__sub', (f.people || []).map(function (x) { return x.name; }).join(', ')));
        if (f.unread) { li.appendChild(el('span', 'chat-badge', String(f.unread))); }
        ful.appendChild(li);
      });
      fb.appendChild(ful);
      body.appendChild(fb);
    }

    var peopleBox = el('div', 'chat-card');
    peopleBox.appendChild(el('p', 'chat-said', 'Loading who’s on the team…'));
    body.appendChild(peopleBox);
    NCAN.get('/teams/' + t.id).then(function (d) {
      peopleBox.textContent = '';
      // athletes apart from their parents and guardians, each showing their family
      // when pointed at or tapped (team-people.js)
      peopleBox.appendChild(window.NCANTeamPeople.render(document, d, {
        avatar: avatar,
        note: manage && !d.archived ? 'A message for an athlete goes to a family chat with their parents and guardians, who read and answer everything in it.' : null,
        athlete: function (li, a) {
          li.appendChild(a.slug ? link(a.name, '/athlete/#/' + a.slug) : el('span', null, a.name));
          if (manage && !d.archived) {
            li.appendChild(btn('Message family', 'btn btn--ghost btn--sm', function (b) { messageFamily(t, a, b); }));
          }
        }
      }));
      if ((d.people || []).length) {
        peopleBox.appendChild(el('h3', 'team-people__staff', d.builtin ? 'People' : 'Managers and supporters'));
        var pul = el('ul', 'chat-rows');
        d.people.forEach(function (x) {
          var li = el('li');
          li.appendChild(avatar(x.name, x.photo, 32));
          li.appendChild(el('span', null, x.name));
          li.appendChild(el('span', 'chat-rows__sub', U.ROLE_NAME[x.role] || x.role));
          pul.appendChild(li);
        });
        peopleBox.appendChild(pul);
      }
      if (manage && !d.archived && d.results_to !== undefined) { body.appendChild(resultsCard(t, d)); }
      // someone with no name of their own shows as "Name not set yet": say so, with the fix
      if (who && !who.name && !who.acting) {
        var fix = el('p', 'note chat-name-nudge');
        fix.appendChild(document.createTextNode('You haven’t set your name yet, so others see you as “Name not set yet”. '));
        var go = el('a', null, 'Add your name');
        go.href = '/my/profile/#profile-name-box';
        fix.appendChild(go);
        peopleBox.appendChild(fix);
      }
    }, function (err) { peopleBox.textContent = err.message || 'Who’s on the team couldn’t be loaded.'; });
    focusHead();
  }

  // above a team's chat and announcements: its next event, answering for me and my
  // children right there, and a link to them all
  function nextEventStrip(t) {
    var list = U.upcoming(t.events);
    if (!list.length) { return null; }
    var ev = list[0];
    var hideKey = 'ncan-chat-next-hidden-' + t.id;   // dismissed, until the next event is another one
    try { if (localStorage.getItem(hideKey) === String(ev.id)) { return null; } } catch (e) { /* private mode */ }
    var box = el('div', 'chat-next-event');
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Next event');
    // folded to its one line, until the next event is another one (kept in this browser)
    var foldKey = 'ncan-chat-next-folded-' + t.id;
    function folded() { try { return localStorage.getItem(foldKey) === String(ev.id); } catch (e) { return false; } }
    function fold(on) {
      try { if (on) { localStorage.setItem(foldKey, String(ev.id)); } else { localStorage.removeItem(foldKey); } } catch (e) { /* private mode */ }
      draw();
    }
    function draw() {
      box.textContent = '';
      var shut = folded();
      box.classList.toggle('chat-next-event--folded', shut);
      var head = el('p', 'chat-next-event__head');
      head.appendChild(el('span', 'chat-next-event__label', 'Next event'));
      head.appendChild(link(ev.title, U.address({ kind: 'event', team: t.id, id: ev.id }), 'chat-next-event__title'));
      head.appendChild(el('span', 'chat-rows__sub', [ev.when, ev.place, ev.going + ' going'].filter(Boolean).join(' · ')));
      if (list.length > 1 && !shut) {
        head.appendChild(link('All ' + list.length + ' events', U.address({ kind: 'events', team: t.id }), 'chat-next-event__all'));
      }
      var toggle = iconBtn('chevron', shut ? 'Show the next event' : 'Fold the next event away', 'chat-next-event__fold');
      toggle.setAttribute('aria-expanded', shut ? 'false' : 'true');
      toggle.addEventListener('click', function () {
        fold(!shut);
        var again = box.querySelector('.chat-next-event__fold');
        if (again) { again.focus(); }
      });
      head.appendChild(toggle);
      var shoo = btn('×', 'chat-icon-btn chat-next-event__hide', function () {
        try { localStorage.setItem(hideKey, String(ev.id)); } catch (e) { /* private mode */ }
        box.remove();
      });
      shoo.setAttribute('aria-label', 'Hide the next event (until there’s a new one)');
      shoo.title = 'Hide until there’s a new next event';
      head.appendChild(shoo);
      box.appendChild(head);
      if ((ev.mine || []).length && !shut) {
        var row = el('p', 'chat-next-event__answers');
        ev.mine.forEach(function (m) {
          var who = el('span', 'chat-next-event__who');
          who.appendChild(el('span', null, m.name + ':'));
          ['yes', 'no'].forEach(function (a) {
            var b = btn(a === 'yes' ? 'Going' : 'Can’t', 'btn btn--sm chat-choice__btn' + (m.answer === a ? ' chat-choice__btn--on' : ' btn--ghost'),
              function () {
                NCANUI.sending(b, null, NCAN.send('/events/' + ev.id + '/answer', { 'for': m['for'], answer: m.answer === a ? null : a }), function (r) {
                  if (r.status !== 200) { return tell('Couldn’t save that', errorText(r)); }
                  ev = r.body;
                  t.events = t.events.map(function (x) { return x.id === ev.id ? ev : x; });
                  list = U.upcoming(t.events);
                  draw();
                  renderList();
                });
              });
            b.setAttribute('aria-pressed', m.answer === a ? 'true' : 'false');
            b.setAttribute('aria-label', m.name + ': ' + (a === 'yes' ? 'going' : 'can’t make it'));
            who.appendChild(b);
          });
          row.appendChild(who);
        });
        box.appendChild(row);
      }
    }
    draw();
    return box;
  }

  // the team's next events on its page, with a link to them all (and, for managers, adding one)
  function eventsCard(t, manage) {
    var c = el('div', 'chat-card');
    c.appendChild(el('h3', null, 'Events'));
    var box = el('div');
    box.appendChild(el('p', 'chat-said', 'Loading…'));
    c.appendChild(box);
    NCAN.get('/teams/' + t.id + '/events').then(function (doc) {
      box.textContent = '';
      var today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
      var next = (doc.events || []).filter(function (e) { return String(e.starts).slice(0, 10) >= today; }).slice(0, 3);
      if (!next.length) { box.appendChild(el('p', 'chat-said', 'Nothing coming up.')); }
      else {
        var ul = el('ul', 'chat-rows');
        next.forEach(function (e) {
          var li = el('li');
          li.appendChild(link(e.title, U.address({ kind: 'event', team: t.id, id: e.id })));
          li.appendChild(el('span', 'chat-rows__sub', [e.when, e.cancelled ? 'Cancelled' : e.going + ' going'].join(' · ')));
          if (!e.cancelled && (e.mine || []).some(function (m) { return !m.answer; })) {
            li.appendChild(el('span', 'chat-tag chat-tag--mention', 'Answer'));
          }
          ul.appendChild(li);
        });
        box.appendChild(ul);
      }
      var acts = el('p', 'chat-actions');
      acts.appendChild(link('All events', U.address({ kind: 'events', team: t.id }), 'btn btn--ghost btn--sm'));
      if (doc.can_add) {
        acts.appendChild(btn('From the club calendar', 'btn btn--ghost btn--sm', function () {
          EV.calendarPick(t.id).then(function (ev) { EV.goEvent(t.id, ev); });
        }));
      }
      box.appendChild(acts);
    }, function () { c.hidden = true; });
    return c;
  }

  // where the team's results go after each meeting (GameDay's, collected hourly)
  function resultsCard(t, d) {
    var c = el('div', 'chat-card');
    c.appendChild(el('h3', null, 'Results after each meeting'));
    c.appendChild(el('p', 'note', 'The team’s results are posted after each meeting. Choose where, or turn it off.'));
    var sel = el('select');
    sel.id = 'chat-results-to';
    var lab = el('label', null, 'Post them in ');
    lab.htmlFor = sel.id;
    [['chat', 'Team chat']].concat((t.subs || []).map(function (s) { return ['sub:' + s.id, s.name + ' (sub chat)']; }))
      .concat([['off', 'Nowhere (off)']]).forEach(function (o) {
        var op = el('option', null, o[1]);
        op.value = o[0];
        sel.appendChild(op);
      });
    sel.value = d.results_to || 'chat';
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    var saved = sel.value;      // shown again when a choice isn't saved, so it can be chosen again
    sel.addEventListener('change', function () {
      var to = sel.value;
      NCANUI.sending(sel, function (words) { sel.value = saved; bad(status)(words); }, NCAN.send('/teams/' + t.id, { results_to: to }), function (r) {
        if (r.status !== 200) { sel.value = saved; said(status, errorText(r), true); return; }
        saved = to;
        said(status, 'Saved.');
      });
    });
    var row = el('p', 'field');
    row.appendChild(lab);
    row.appendChild(sel);
    c.appendChild(row);
    c.appendChild(status);
    return c;
  }

  function messageFamily(t, a, b) {
    ask({ title: 'Message ' + a.name + '’s family',
          text: 'Messages for ' + a.name + ' go to a small chat with their parents and guardians, who read and answer everything in it' +
            ' (and ' + a.name + ', once their own account counts on the team). Nobody else on the team sees it.',
          ok: 'Open family chat' }).then(function (yes) {
      if (!yes) { return; }
      NCANUI.sending(b, null, NCAN.send('/teams/' + t.id + '/family', { athlete: a.athlete }), function (r) {
        if (r.status !== 201 && r.status !== 200) { return tell('Couldn’t start the chat', errorText(r)); }
        var openIt = function () { location.hash = U.address({ kind: 'family', team: t.id, id: r.body.id }); };
        loadList().then(openIt, openIt);
      });
    });
  }

  /* Sub chats: starting one, and who's in it ------------------------------------- */
  function showNewSub(teamId) {
    var p = pane();
    var t = teamById(teamId);
    paneHead(p, 'Start a sub chat', t ? t.name : null, t ? ['Back to the team', U.address({ kind: 'team', team: teamId })] : null);
    var form = el('form', 'chat-pane__body chat-form');
    form.noValidate = true;
    form.appendChild(el('p', null, 'A sub chat is for one topic, like a relay squad or carpooling. You’re in it; the team’s other managers look after it, and join only if they choose to.'));
    var f1 = el('p', 'field');
    var lab = el('label', null, 'Name');
    lab.htmlFor = 'sub-name';
    var name = el('input');
    name.id = 'sub-name';
    name.maxLength = 80;
    name.placeholder = 'such as Relay squad';
    f1.appendChild(lab);
    f1.appendChild(name);
    form.appendChild(f1);
    var ev = el('input');
    ev.type = 'checkbox';
    var el2 = el('label', 'chat-check');
    el2.appendChild(ev);
    el2.appendChild(document.createTextNode(' The whole team. Otherwise you choose athletes (their parents and guardians come with them), people, and guests.'));
    form.appendChild(el('p', null)).appendChild(el2);
    var go = el('button', 'btn btn--sm', 'Start sub chat');
    go.type = 'submit';
    form.appendChild(el('p', null)).appendChild(go);
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    form.appendChild(status);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!name.value.trim()) { name.focus(); return; }
      NCANUI.sending(go, bad(status), NCAN.send('/teams/' + teamId + '/subchats', { name: name.value.trim(), everyone: ev.checked }), function (r) {
        if (r.status !== 201) { said(status, errorText(r), true); return; }
        var openIt = function () {
          location.hash = U.address(ev.checked ? { kind: 'sub', id: r.body.id } : { kind: 'sub', id: r.body.id, view: 'people' });
        };
        loadList().then(openIt, openIt);
      }, NCANUI.UNSURE);
    });
    p.appendChild(form);
    name.focus();
  }

  function showSubPeople(id) {
    var p = pane();
    var s0 = subById(id);
    paneHead(p, s0 ? s0.name : 'Sub chat', 'Who’s in it');
    var body = el('div', 'chat-pane__body');
    body.appendChild(el('p', 'chat-said', 'Loading…'));
    p.appendChild(body);
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');

    function change(b, path, data) {
      return NCANUI.sending(b, bad(status), NCAN.send('/subchats/' + id + path, data), function (r) {
        if (r.status !== 200 && r.status !== 201) { said(status, errorText(r), true); return null; }
        said(status, '');
        loadList().catch(function () {});
        draw(r.body);
        return r.body;
      });
    }

    function draw(sub) {
      body.textContent = '';
      if (sub['in'] === false) {
        var j = el('div', 'chat-card');
        j.appendChild(el('p', null, 'You look after this sub chat as a team manager, but you’re not in it, so you can’t read it. If you join, everyone in it sees you listed.'));
        j.appendChild(btn('Join this sub chat', 'btn btn--sm', function (b) { change(b, '/members', { me: true }); }));
        body.appendChild(j);
      } else {
        body.appendChild(el('p', null)).appendChild(link('Open the chat', U.address({ kind: 'sub', id: id }), 'btn btn--sm'));
      }
      if (sub.reported) { body.appendChild(el('p', 'note', 'A message here was reported, so the team’s managers are in it.')); }
      var inBox = el('div', 'chat-card');
      inBox.appendChild(el('h3', null, 'In it (' + (sub.members || []).length + ')'));
      var ul = el('ul', 'chat-rows');
      (sub.members || []).forEach(function (m) {
        var li = el('li');
        li.appendChild(avatar(m.name, m.photo, 32));
        li.appendChild(el('span', null, m.name));
        li.appendChild(el('span', 'chat-rows__sub', U.ROLE_NAME[m.role] || m.role));
        ul.appendChild(li);
      });
      inBox.appendChild(ul);
      body.appendChild(inBox);
      if (sub.can_manage && !sub.everyone) {
        if ((sub.listed || []).length) {
          var lb = el('div', 'chat-card');
          lb.appendChild(el('h3', null, 'Added'));
          var lul = el('ul', 'chat-rows');
          sub.listed.forEach(function (x) {
            var me = x.kind === 'member' && x.member === sub.my_member;
            var li = el('li');
            li.appendChild(el('span', null, me ? 'You' : x.name));
            li.appendChild(el('span', 'chat-rows__sub', x.kind === 'athlete' ? 'and family' : x.kind === 'guest' ? 'guest' : 'team'));
            li.appendChild(btn(me ? 'Leave' : 'Take off', 'btn btn--ghost btn--sm', function (b) { change(b, '/members/remove', { id: x.id }); }));
            lul.appendChild(li);
          });
          lb.appendChild(lul);
          body.appendChild(lb);
        }
        var addBox = el('div', 'chat-card');
        addBox.appendChild(el('h3', null, 'Add from the team'));
        addBox.appendChild(el('p', 'note', 'An athlete brings their parents and guardians with them, so a child is never in a sub chat without their family.'));
        var aul = el('ul', 'chat-rows');
        addBox.appendChild(aul);
        body.appendChild(addBox);
        NCAN.get('/teams/' + sub.team.id).then(function (team) {
          var listedA = {}, listedM = {};
          (sub.listed || []).forEach(function (x) {
            if (x.kind === 'athlete') { listedA[x.athlete] = true; }
            if (x.kind === 'member') { listedM[x.member] = true; }
          });
          (team.athletes || []).filter(function (a) { return !listedA[a.athlete]; }).forEach(function (a) {
            var li = el('li');
            li.appendChild(el('span', null, a.name));
            li.appendChild(el('span', 'chat-rows__sub', 'Athlete'));
            li.appendChild(btn('Add', 'btn btn--ghost btn--sm', function (b) { change(b, '/members', { athlete: a.athlete }); }));
            aul.appendChild(li);
          });
          (team.people || []).filter(function (x) { return x.member !== null && x.member !== sub.my_member && !listedM[x.member]; })
            .forEach(function (x) {
              var li = el('li');
              li.appendChild(el('span', null, x.name));
              li.appendChild(el('span', 'chat-rows__sub', U.ROLE_NAME[x.role] || x.role));
              li.appendChild(btn('Add', 'btn btn--ghost btn--sm', function (b) { change(b, '/members', { member: x.member }); }));
              aul.appendChild(li);
            });
          if (!aul.childNodes.length) { aul.appendChild(el('li', null, 'Everyone on the team is in it.')); }
        });
        var gBox = el('form', 'chat-card chat-form');
        gBox.noValidate = true;
        gBox.appendChild(el('h3', null, 'Invite a guest'));
        gBox.appendChild(el('p', 'note', 'An adult from outside the team, like a visiting coach. They’re emailed, and see this sub chat only.'));
        var gp = el('p', 'field');
        var gl = el('label', null, 'Their email');
        gl.htmlFor = 'guest-email';
        var gi = el('input');
        gi.type = 'email';
        gi.id = 'guest-email';
        gi.autocomplete = 'off';
        gp.appendChild(gl);
        gp.appendChild(gi);
        gBox.appendChild(gp);
        var gs = el('button', 'btn btn--ghost btn--sm', 'Invite');
        gs.type = 'submit';
        gBox.appendChild(gs);
        gBox.addEventListener('submit', function (e) {
          e.preventDefault();
          if (gi.value.indexOf('@') < 0) { gi.focus(); return; }
          change(gs, '/members', { guest: gi.value.trim() }).then(function (ok) { if (ok) { said(status, 'Invited.'); } });
        });
        body.appendChild(gBox);
      }
      if (sub.can_manage) {
        var arch = btn('Archive this sub chat', 'btn btn--danger-ghost btn--sm', function () {
          ask({ title: 'Archive this sub chat?', text: 'It’s gone for everyone in it. This can’t be undone.', ok: 'Archive', danger: true })
            .then(function (yes) {
              if (!yes) { return; }
              change(arch, '', { archived: true }).then(function (ok) {
                if (ok) { location.hash = U.address({ kind: 'team', team: sub.team.id }); }
              });
            });
        });
        body.appendChild(el('p', 'chat-actions')).appendChild(arch);
      }
      body.appendChild(status);
    }

    NCAN.get('/subchats/' + id).then(draw, function (err) {
      body.textContent = err.status === 404 ? 'This sub chat isn’t there any more, or isn’t one you look after.' : err.message;
    });
    focusHead();
  }

  /* Telling the club: safeguarding concerns and issues --------------------------- */
  function fileField(channel, files, status) {
    var wrap = el('div', 'chat-attach-row');
    var picker = el('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = 'image/*,video/mp4,video/quicktime,video/webm,application/pdf';
    picker.hidden = true;
    var chips = el('ul', 'chat-chips');
    var b = btn('Attach a picture, video or PDF', 'btn btn--ghost btn--sm', function () { picker.click(); });
    function draw() {
      chips.textContent = '';
      files.forEach(function (f, i) {
        var li = el('li', 'chat-chip', f.name + (f.busy ? ' · uploading…' : ''));
        if (!f.busy) {
          var x = btn('×', 'chat-chip__x');
          x.setAttribute('aria-label', 'Don’t send ' + f.name);
          x.addEventListener('click', function () { files.splice(i, 1); draw(); });
          li.appendChild(x);
        }
        chips.appendChild(li);
      });
    }
    picker.addEventListener('change', function () {
      Array.prototype.slice.call(picker.files || []).forEach(function (file) {
        if (file.size > U.FILE_MAX) { said(status, file.name + ' is bigger than 20 MB.', true); return; }
        var entry = { name: file.name, busy: true };
        files.push(entry);
        draw();
        NCAN.sendFile('/files?channel=' + channel + '&name=' + encodeURIComponent(file.name.slice(0, 80)), file).then(function (r) {
          if (r.status !== 201) { files.splice(files.indexOf(entry), 1); said(status, errorText(r), true); }
          else { entry.busy = false; entry.id = r.body.id; entry.name = r.body.name; }
          draw();
        }, function () {
          files.splice(files.indexOf(entry), 1);
          said(status, file.name + ' couldn’t be uploaded: the club couldn’t be reached. Add it again, or send without it.', true);
          draw();
        });
      });
      picker.value = '';
    });
    wrap.appendChild(picker);
    wrap.appendChild(chips);
    wrap.appendChild(b);
    return wrap;
  }

  function showSafeguarding() {
    var p = pane();
    paneHead(p, 'Safeguarding', 'Tell the club’s safeguarding team');
    var body = el('div', 'chat-pane__body');
    p.appendChild(body);
    body.appendChild(el('p', null, 'If something worries you about a child’s or anyone’s safety, tell the club’s safeguarding team: the committee and administrators. You choose who sees it, and nobody else can, so a concern can be about one of them.'));
    body.appendChild(el('p', 'chat-urgent', 'If someone is in danger right now, call 111.'));

    if (concerns.length) {
      var lb = el('div', 'chat-card');
      lb.appendChild(el('h3', null, 'Concerns'));
      var ul = el('ul', 'chat-rows');
      concerns.forEach(function (c) {
        var li = el('li');
        li.appendChild(link((c.mine ? 'You raised' : (c.raiser || 'Someone') + ' raised') + ' · ' + String(c.raised || '').slice(0, 10),
          U.address({ kind: 'concern', id: c.id })));
        li.appendChild(el('span', 'chat-rows__sub', 'With ' + (c.people || []).join(', ')));
        if (c.unread) { li.appendChild(el('span', 'chat-badge', String(c.unread))); }
        ul.appendChild(li);
      });
      lb.appendChild(ul);
      body.appendChild(lb);
    }
    if (concernsLost) {
      body.appendChild(el('p', 'note', 'Concerns you’re part of couldn’t be loaded just now, so any shown may be out of date. They haven’t gone: reload the page to try again.'));
    }

    var form = el('form', 'chat-card chat-form');
    form.noValidate = true;
    form.appendChild(el('h3', null, 'Raise a concern'));
    var fs = el('fieldset', 'chat-contacts');
    fs.appendChild(el('legend', null, 'Who should see it?'));
    var allBox = el('input');
    allBox.type = 'checkbox';
    var allLab = el('label', 'chat-check');
    allLab.appendChild(allBox);
    allLab.appendChild(document.createTextNode(' All of the safeguarding team'));
    fs.appendChild(allLab);
    var boxes = [];
    form.appendChild(fs);
    // the names, one tick box each. Without them "All" can still be sent, with a note
    // that it leaves nobody out: a concern can be about one of the team
    var names = el('div', 'chat-contacts__state');
    names.setAttribute('role', 'status');
    fs.appendChild(names);
    function loadContacts() {
      names.textContent = 'Loading the names…';
      NCAN.get('/safeguarding/contacts').then(gotContacts, function () {
        names.textContent = '';
        names.appendChild(el('p', 'chat-said chat-said--bad', 'The names couldn’t be loaded. “All” includes every committee member and administrator. To leave someone out, load the names first.'));
        names.appendChild(btn('Try again', 'btn btn--ghost btn--sm', loadContacts));
        var help = el('p', 'note', 'Or speak to a coach or committee member you trust, or see ');
        help.appendChild(link('other ways to raise a concern', '/safeguarding/#concerns'));
        help.appendChild(document.createTextNode('.'));
        names.appendChild(help);
      });
    }
    function gotContacts(d) {
      names.textContent = '';
      (d.contacts || []).forEach(function (c) {
        var b = el('input');
        b.type = 'checkbox';
        b.value = c.id;
        b.checked = allBox.checked;
        var lab = el('label', 'chat-check');
        lab.appendChild(b);
        lab.appendChild(document.createTextNode(' ' + c.name + ' · ' + (c.label || U.ROLE_NAME[c.role] || c.role)));
        fs.appendChild(lab);
        boxes.push(b);
        b.addEventListener('change', function () { allBox.checked = boxes.every(function (x) { return x.checked; }); });
      });
    }
    loadContacts();
    allBox.addEventListener('change', function () { boxes.forEach(function (b) { b.checked = allBox.checked; }); });
    var tp = el('p', 'field');
    var tl = el('label', null, 'What happened, who was involved, and when');
    tl.htmlFor = 'concern-text';
    var ta = el('textarea', 'chat-form__text');
    ta.id = 'concern-text';
    ta.maxLength = 2000;
    ta.rows = 6;
    tp.appendChild(tl);
    tp.appendChild(ta);
    form.appendChild(tp);
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    var files = [];
    form.appendChild(fileField('concern:new', files, status));
    form.appendChild(el('p', 'note', 'Only the people you choose can see this. You can add to it afterwards. Nothing in it can be removed.'));
    var go = el('button', 'btn btn--sm', 'Send to the safeguarding team');
    go.type = 'submit';
    form.appendChild(el('p', null)).appendChild(go);
    form.appendChild(status);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var chosen = boxes.filter(function (b) { return b.checked; }).map(function (b) { return Number(b.value); });
      if (!allBox.checked && !chosen.length) { said(status, 'Choose who should see it.', true); return; }
      if (!ta.value.trim()) { ta.focus(); said(status, 'Say what happened.', true); return; }
      if (files.some(function (f) { return f.busy; })) { said(status, 'Wait for the files to finish uploading.', true); return; }
      go.disabled = true;
      said(status, 'Sending…');
      var data = { text: ta.value.trim(), contacts: allBox.checked ? 'all' : chosen };
      if (files.length) { data.files = files.map(function (f) { return f.id; }); }
      NCAN.send('/safeguarding/concerns', data).then(function (r) {
        go.disabled = false;
        if (r.status !== 201) { said(status, 'Not sent: ' + errorText(r), true); return; }
        said(status, '');
        ta.value = '';                  // it's sent: nothing left here to send twice
        files.length = 0;
        tell('Your concern reached the club', 'Only ' + (r.body.people || []).join(', ') + ' can see it. Thank you for raising it.');
        var openIt = function () { location.hash = U.address({ kind: 'concern', id: r.body.id }); };
        loadList().then(openIt, openIt);
      }, function () {
        go.disabled = false;
        said(status, U.UNSENT + ' ' + U.HELP_NOW, true);
      });
    });
    body.appendChild(form);
    focusHead();
  }

  // the messages reported to the safeguarding contacts (the committee and administrators),
  // each with a link that opens it in its chat, for those who can read that chat
  function channelLabel(m) {
    var ch = String(m.channel || '');
    if (m.club && ch === 'announcements') { return 'Club announcements'; }
    if (/^family:/.test(ch)) { return m.team + ' · Family chat'; }
    if (/^sub:/.test(ch)) { return m.team + ' · Sub chat'; }
    if (/^comment:/.test(ch)) { return (m.club ? 'Club announcements' : m.team) + ' · Comments'; }
    return m.team + ' · ' + (ch === 'announcements' ? 'Announcements' : 'Team chat');
  }

  function showReports(closed) {
    var p = pane();
    var tools = paneHead(p, 'Reported messages', 'Reported to the club’s safeguarding contacts: the committee and administrators.');
    tools.appendChild(btn(closed ? 'Open reports' : 'Closed too', 'btn btn--ghost btn--sm', function () { showReports(!closed); }));
    var body = el('div', 'chat-pane__body');
    var status = el('p', 'chat-said', 'Loading…');
    body.appendChild(status);
    p.appendChild(body);
    NCAN.get('/admin/reports' + (closed ? '?closed=1' : '')).then(function (doc) {
      said(status, '');
      var found = doc.reports || [];
      if (!found.length) { said(status, closed ? 'No reports yet.' : 'No open reports. Thank you.'); return; }
      var ul = el('ul', 'chat-reports');
      found.forEach(function (r) {
        var m = r.message || {};
        var li = el('li', 'chat-card chat-report-card' + (r.closed ? ' chat-report-card--closed' : ''));
        var head = el('p', 'chat-report-card__head');
        head.appendChild(el('strong', null, m.author || 'Someone'));
        if (m.role) { head.appendChild(el('span', 'chat-msg__role', U.ROLE_NAME[m.role] || m.role)); }
        head.appendChild(el('span', 'chat-rows__sub', channelLabel(m) + (m.sent ? ', ' + U.sentLabel(m.sent) : '')));
        li.appendChild(head);
        var q = el('blockquote', 'chat-report-card__text', m.text || '(files only)');
        li.appendChild(q);
        if (m.removed) { li.appendChild(el('p', 'note', 'Since removed from the chat. Only you, the other safeguarding contacts and the club’s records keep this copy.')); }
        li.appendChild(el('p', null, 'Reported by ' + (r.reporter || 'someone') + (r.reported ? ', ' + U.sentLabel(r.reported) : '') +
          (r.why ? ': “' + r.why + '”' : '')));
        var acts = el('p', 'chat-actions');
        if (!m.removed) {
          acts.appendChild(link('Open it in the chat', U.address(U.routeOfMessage(m)), 'btn btn--ghost btn--sm'));
        }
        if (r.closed) {
          li.appendChild(el('p', 'note', 'Closed ' + U.sentLabel(r.closed) + (r.note ? ': ' + r.note : '')));
        } else {
          var closeIt = function (again) {
            ask({ title: again === undefined ? 'Close this report' : 'The report may not have been closed',
                  text: again === undefined ? '' : U.UNSENT, value: again,
                  input: 'What was done (the other contacts see it)', multiline: true, max: 600,
                  ok: 'Close it' }).then(function (note) {
              if (note === null) { return; }
              if (!note.trim()) { return tell('Add a note', 'Say what was done, so the other contacts know.'); }
              NCAN.send('/admin/reports/' + r.id + '/close', { note: note }).then(function (res) {
                if (res.status >= 300) { return tell('Couldn’t close it', errorText(res)); }
                showReports(closed);
              }, function () { closeIt(note); });
            });
          };
          acts.appendChild(btn('Close the report', 'btn btn--sm', function () { closeIt(); }));
        }
        if (acts.childNodes.length) { li.appendChild(acts); }
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }, function (err) {
      said(status, err.status === 403 ? 'Only the committee and administrators see reported messages.' : (err.message || 'The reports couldn’t be loaded.'), true);
    });
    focusHead();
  }

  function showIssue() {
    var p = pane();
    paneHead(p, 'Report an issue', 'Something wrong or not working? Tell the club’s administrators.');
    var form = el('form', 'chat-pane__body chat-form');
    form.noValidate = true;
    var tp = el('p', 'field');
    var tl = el('label', null, 'What’s wrong, and where');
    tl.htmlFor = 'issue-text';
    var ta = el('textarea', 'chat-form__text');
    ta.id = 'issue-text';
    ta.maxLength = 2000;
    ta.rows = 6;
    tp.appendChild(tl);
    tp.appendChild(ta);
    form.appendChild(tp);
    var status = el('p', 'chat-said');
    status.setAttribute('role', 'status');
    var files = [];
    form.appendChild(fileField('issue:new', files, status));
    form.appendChild(el('p', 'note', 'For a worry about someone’s safety, use Safeguarding instead.'));
    var go = el('button', 'btn btn--sm', 'Send');
    go.type = 'submit';
    form.appendChild(el('p', null)).appendChild(go);
    form.appendChild(status);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!ta.value.trim()) { ta.focus(); return; }
      if (files.some(function (f) { return f.busy; })) { said(status, 'Wait for the files to finish uploading.', true); return; }
      said(status, 'Sending…');
      var data = { text: ta.value.trim() };
      if (files.length) { data.files = files.map(function (f) { return f.id; }); }
      NCANUI.sending(go, bad(status), NCAN.send('/issues', data), function (r) {
        if (r.status !== 201) { said(status, 'Not sent: ' + errorText(r), true); return; }
        ta.value = '';
        files.length = 0;
        said(status, 'Thank you. Your issue reached the club’s administrators, and you’ll get an email to say so.');
      }, U.UNSENT);
    });
    p.appendChild(form);
    focusHead();
  }

  /* Notifications and teens' accounts -------------------------------------------- */
  function showSettings() {
    var p = pane();
    paneHead(p, 'Notifications and settings');
    var body = el('div', 'chat-pane__body');
    p.appendChild(body);
    body.appendChild(notifyBox());
    body.appendChild(quietBox());

    var mutes = el('div', 'chat-card');
    mutes.appendChild(el('h3', null, 'Muted'));
    var mutedTeams = teams.filter(function (t) { return t.muted; });
    var list = el('ul', 'chat-rows');
    mutedTeams.forEach(function (t) {
      var li = el('li');
      li.appendChild(link(t.name, U.address({ kind: 'team', team: t.id })));
      li.appendChild(el('span', 'chat-rows__sub', 'Whole team, phone and browser'));
      list.appendChild(li);
    });
    (web.muted || []).forEach(function (place) {
      var r = place === 'club' ? { kind: 'club' } : U.routeOf(placeData(place));
      var li = el('li');
      li.appendChild(link(convTitle(r).join(' · '), U.address(r)));
      li.appendChild(el('span', 'chat-rows__sub', 'This chat, on the website'));
      list.appendChild(li);
    });
    if (!list.childNodes.length) { list.appendChild(el('li', null, 'Nothing is muted.')); }
    mutes.appendChild(list);
    mutes.appendChild(el('p', 'note', 'Mute one chat with Mute at its top, or a whole team on its page. You’re still told when someone mentions you.'));
    body.appendChild(mutes);

    var teen = el('div', 'chat-card');
    teen.hidden = true;
    body.appendChild(teen);
    Promise.all([NCAN.get('/me/teen').catch(function () { return null; }),
                 NCAN.get('/me/teen/requests').catch(function () { return { requests: [] }; })]).then(function (r) {
      drawTeen(teen, r[0], r[1].requests || []);
    });
  }

  function placeData(place) {
    var m = /^team:(\d+):(chat|announcements)$/.exec(place);
    if (m) { return { team: Number(m[1]), channel: m[2] }; }
    m = /^family:(\d+)$/.exec(place);
    if (m) {
      var team = null;
      teams.forEach(function (t) { (t.family || []).forEach(function (f) { if (f.id === Number(m[1])) { team = t.id; } }); });
      return { team: team, family: Number(m[1]) };
    }
    m = /^sub:(\d+)$/.exec(place);
    return m ? { subchat: Number(m[1]) } : {};
  }

  function drawTeen(box, teen, requests) {
    box.textContent = '';
    var show = false;
    if (teen && teen.athlete && (teen.status || teen.can_ask)) {
      show = true;
      box.appendChild(el('h3', null, 'Your own account'));
      if (teen.status === 'approved') {
        box.appendChild(el('p', null, 'A parent or guardian approved your account: you’re on your teams yourself.' +
          (teen.guardians_can_read ? ' Until you turn 16, your parents and guardians can read your teams’ chat too.' : '')));
      } else if (teen.status === 'pending') {
        box.appendChild(el('p', null, 'Waiting for a parent or guardian to approve your account.'));
      } else {
        box.appendChild(el('p', null, (teen.status === 'declined' ? 'Your request was declined. You can ask again. ' : '') +
          'From 13 you can read your teams’ announcements and post in team chat yourself, once a parent or guardian approves it.'));
        box.appendChild(btn('Ask my parents', 'btn btn--sm', function (b) {
          NCANUI.sending(b, null, NCAN.send('/me/teen/request', {}), function (r) {
            if (r.status !== 201) { return tell('Couldn’t ask', errorText(r)); }
            tell('Asked', 'Your parents or guardians have an email asking them to approve your account.');
            drawTeen(box, r.body, requests);
          });
        }));
      }
    }
    if (requests.length) {
      show = true;
      box.appendChild(el('h3', null, 'Your teens’ accounts'));
      var ul = el('ul', 'chat-rows');
      requests.forEach(function (q) {
        var li = el('li');
        li.appendChild(el('span', null, (q.name || 'Your teen') + (q.age !== null && q.age !== undefined ? ' (' + q.age + ')' : '')));
        li.appendChild(el('span', 'chat-rows__sub', q.status === 'approved' ? 'Approved' : 'Asking for their own account'));
        if (q.status === 'pending') {
          li.appendChild(btn('Approve', 'btn btn--sm', function (b) { decide(q, 'approve', b); }));
        }
        li.appendChild(btn(q.status === 'approved' ? 'Withdraw approval' : 'Decline', 'btn btn--ghost btn--sm', function (b) {
          decide(q, 'decline', b);
        }));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    box.hidden = !show;
  }

  function decide(q, what, b) {
    var go = function () {
      NCANUI.sending(b, null, NCAN.send('/me/teen/requests/' + q.id + '/' + what, {}), function (r) {
        if (r.status !== 200) { return tell('Couldn’t save that', errorText(r)); }
        showSettings();
      });
    };
    if (what !== 'approve') { return go(); }
    ask({ title: 'Approve ' + (q.name || 'your teen') + '’s account?',
          text: 'They’ll read their teams’ announcements and post in team chat. They never get private messages, and until they turn 16 you can read everything in their teams’ chat. You can withdraw this at any time.',
          ok: 'Approve' }).then(function (yes) { if (yes) { go(); } });
  }

  /* Starting ----------------------------------------------------------------- */
  function refreshAll() {
    loadList().then(function () {
      if (open) { load(open, true); }
    }, function () {});
  }

  function listen() {
    window.addEventListener('hashchange', show);
    window.addEventListener('storage', drafts.sentElsewhere);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        refreshAll();
        if (open) { markRead(open); }
      }
    });
    setInterval(function () { if (!document.hidden) { loadList().catch(function () {}); } }, LIST_MS);
    listening = true;
    // a notification clicked while the page was still starting: open there
    if (opening) { history.replaceState(null, '', opening); opening = null; }
  }

  // sw.js: a push came (fetch it now), or a notification was clicked (open its chat
  // there, at its message). Listened for from the start, so a click while the page
  // is still loading isn't lost.
  var listening = false, opening = null;
  function fromWorker(e) {
    var d = e.data || {};
    if (d.type === 'ncan-chat-push' && listening) { refreshAll(); }
    if (d.type === 'ncan-chat-open' && typeof d.where === 'string' && /^#\//.test(d.where)) {
      if (!listening) { opening = d.where; }
      else if (location.hash === d.where) { show(); }      // already there: show it again, at the message
      else { location.hash = d.where; }
    }
  }

  function start() {
    if ('serviceWorker' in navigator) { navigator.serviceWorker.addEventListener('message', fromWorker); }
    NCAN.me().then(function (me) {
      who = me;
      NCAN.account($('account'), me);
      if (!me) {
        $('chat-status').textContent = '';
        $('chat-signin').hidden = false;
        NCAN.signIn($('chat-signin'), 'Sign in to read and write in your teams’ chats.');
        return null;
      }
      drafts = window.ChatDrafts(window, me);
      return NCAN.get('/web-chat').then(function (w) {
        web = w;
        web.muted = web.muted || [];
        if (!w.on) {
          $('chat-status').textContent = w.why_not || 'The team chat isn’t switched on for you yet.';
          $('chat-status').appendChild(document.createTextNode(' '));
          $('chat-status').appendChild(link('Back to My NCAN', '/me/'));
          return null;
        }
        return loadList().then(function () {
          $('chat-status').hidden = true;
          $('chat').hidden = false;
          listen();
          show();
          // notifications already allowed here: make sure the API has this browser
          if (pushSupported() && Notification.permission === 'granted') { subscribe().catch(function () {}); }
        });
      });
    }).catch(function (err) {
      $('chat-status').textContent = err && err.status === 404
        ? 'The team chat isn’t switched on yet.'
        : (err && err.message) || 'The club’s service could not be reached.';
    });
  }

  start();
}());
