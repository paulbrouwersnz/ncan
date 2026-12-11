/*
  me-chat.js - Team chat at the top of My NCAN (/me/), for the people an
  administrator switched the website's team chat on for (GET /v1/web-chat says
  `on`; the chat itself is /chat/, assets/js/chat.js).

  A panel above My athletes: how many messages are new across their chats, an
  "Open team chat" button, and their most recent chats (unread ones first), each
  with its team, which chat it is, the latest message (who, what, when) and its
  unread count, linking straight to that chat (chat-util.js's addresses).

  From the API, as the chat page's list: GET /v1/teams, then each team's
  /channels, /family and /subchats, GET /v1/me/subchats (a guest's), and GET
  /v1/club/announcements. Each chat's `last` (message numbers run across every
  chat) orders them; only the ones shown fetch their latest message
  (<messages>?after=last-1). Muted chats keep their count, in a quiet badge, and
  are left out of the total, as on /chat/. Safeguarding concerns stay on /chat/.

  The helpers that don't touch the page are tested with Node
  (tests/js/me-chat.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANMeChat = api;
  if (root.document) { root.document.addEventListener('DOMContentLoaded', function () { api.start(root); }); }
}(this, function () {
  'use strict';

  var SHOW = 4;            // chats listed on My NCAN; the rest are on /chat/
  var PREVIEW_MAX = 140;   // characters of the latest message

  var CHANNEL = { chat: 'Team chat', announcements: 'Announcements' };

  function num(x) { return typeof x === 'number' && isFinite(x) ? x : 0; }

  // every chat this person reads, as {route, team, what, unread, last, place, muted}
  // teams: GET /v1/teams's, each with .channels, .muted, .family, .subs added;
  // guestSubs: sub chats on teams they're not on; club: {unread, last}; muted: GET /v1/web-chat's places
  function conversations(teams, guestSubs, club, muted) {
    var off = {};
    (muted || []).forEach(function (p) { off[p] = true; });
    var out = [];
    function add(c) {
      c.unread = num(c.unread);
      c.last = num(c.last);
      c.muted = !!(c.muted || off[c.place]);
      out.push(c);
    }
    if (club) {
      add({ route: { kind: 'club' }, team: 'Club announcements', what: 'From the club', unread: club.unread,
            last: club.last, place: 'club' });
    }
    (teams || []).forEach(function (t) {
      (t.channels || []).forEach(function (c) {
        add({ route: { kind: c.channel, team: t.id }, team: t.name, what: CHANNEL[c.channel] || c.channel,
              unread: c.unread, last: c.last, place: 'team:' + t.id + ':' + c.channel, muted: t.muted });
      });
      (t.family || []).forEach(function (f) {
        add({ route: { kind: 'family', team: t.id, id: f.id }, team: t.name,
              what: 'Family chat' + (f.name ? ' · ' + f.name : ''), unread: f.unread, last: f.last,
              place: 'family:' + f.id });
      });
      (t.subs || []).forEach(function (s) {
        if (s['in'] === false) { return; }
        add({ route: { kind: 'sub', id: s.id }, team: t.name, what: s.name, unread: s.unread, last: s.last,
              place: 'sub:' + s.id });
      });
    });
    (guestSubs || []).forEach(function (s) {
      add({ route: { kind: 'sub', id: s.id }, team: (s.team && s.team.name) || 'Sub chat', what: s.name,
            unread: s.unread, last: s.last, place: 'sub:' + s.id });
    });
    return out;
  }

  // the chats to show: those with something new first, then the latest; none never written in
  function pick(list, n) {
    return (list || []).filter(function (c) { return c.last > 0; }).sort(function (a, b) {
      var an = a.unread && !a.muted ? 1 : 0, bn = b.unread && !b.muted ? 1 : 0;
      return (bn - an) || (b.last - a.last);
    }).slice(0, n === undefined ? SHOW : n);
  }

  // new messages over every chat, muted ones left out
  function total(list) {
    return (list || []).reduce(function (n, c) { return n + (c.muted ? 0 : c.unread); }, 0);
  }

  // the latest message in a line: "Kim Lee: Is anyone ...", "You: ...", or what it was
  function preview(m) {
    if (!m) { return ''; }
    var who = m.mine ? 'You' : (m.author || 'Someone');
    var text;
    if (m.removed) { text = 'Message removed'; }
    else {
      text = String(m.text || '').replace(/\s+/g, ' ').trim();
      if (!text && m.poll) { text = 'Poll: ' + (m.poll.question || ''); }
      if (!text && m.files && m.files.length) { text = m.files.length === 1 ? 'Sent a file' : 'Sent ' + m.files.length + ' files'; }
      if (!text) { text = 'Sent a message'; }
    }
    if (text.length > PREVIEW_MAX) { text = text.slice(0, PREVIEW_MAX - 1).trim() + '…'; }
    return who + ': ' + text;
  }

  // the club's announcements as one chat: {unread, last}
  function clubSummary(doc) {
    if (!doc || !Array.isArray(doc.messages)) { return null; }
    var upto = doc.read_upto || 0, last = 0, unread = 0;
    doc.messages.forEach(function (m) {
      last = Math.max(last, m.id || 0);
      if (m.id > upto && !m.mine) { unread += 1; }
    });
    return { unread: unread, last: last, latest: doc.messages[doc.messages.length - 1] || null };
  }

  /* The page ------------------------------------------------------------------ */
  function start(win) {
    var doc = win.document;
    var box = doc.getElementById('me-chat-box');
    var N = win.NCAN, U = win.ChatUtil, UI = win.NCANUI, Av = win.NCANAvatar;
    if (!box || !N || !U || !UI) { return; }
    var listEl = doc.getElementById('me-chat-list');
    var totalEl = doc.getElementById('me-chat-total');
    var moreEl = doc.getElementById('me-chat-more');
    var el = UI.el;
    var safe = function (p, fallback) { return p.catch(function () { return fallback; }); };

    N.get('/web-chat').then(function (web) {
      if (!web || !web.on) { return; }
      return N.get('/teams').then(function (d) {
        var teams = d.teams || [];
        return Promise.all(teams.map(function (t) {
          return Promise.all([
            safe(N.get('/teams/' + t.id + '/channels'), { channels: [], muted: false }),
            safe(N.get('/teams/' + t.id + '/family'), { chats: [] }),
            safe(N.get('/teams/' + t.id + '/subchats'), { subchats: [] })
          ]).then(function (r) {
            t.channels = r[0].channels || [];
            t.muted = !!r[0].muted;
            t.family = r[1].chats || [];
            t.subs = r[2].subchats || [];
            return t;
          });
        })).then(function (full) {
          var mine = {};
          full.forEach(function (t) { mine[t.id] = true; });
          return Promise.all([
            safe(N.get('/me/subchats'), { subchats: [] }),
            safe(N.get('/club/announcements'), null)
          ]).then(function (r) {
            var guests = (r[0].subchats || []).filter(function (s) { return !(s.team && mine[s.team.id]); });
            var club = clubSummary(r[1]);
            var all = conversations(full, guests, club, web.muted);
            draw(all, club);
          });
        });
      });
    }).catch(function () { /* not signed in, or the chat is off: no panel */ });

    function draw(all, club) {
      var shown = pick(all);
      var n = total(all);
      box.hidden = false;
      totalEl.hidden = !n;
      totalEl.textContent = n ? UI.plural(n, 'new message') : '';
      listEl.textContent = '';
      if (!shown.length) {
        listEl.appendChild(el('li', 'me-chat__none', 'No messages yet. Your teams’ chats and announcements show here.'));
      }
      shown.forEach(function (c) {
        var li = el('li', 'me-chat__item');
        var a = el('a', 'me-chat__row' + (c.unread && !c.muted ? ' me-chat__row--new' : ''));
        a.href = '/chat/' + U.address(c.route);
        var pic = el('span', 'me-chat__pic');
        a.appendChild(pic);
        var main = el('span', 'me-chat__main');
        var top = el('span', 'me-chat__top');
        top.appendChild(el('span', 'me-chat__team', c.team));
        top.appendChild(el('span', 'me-chat__what', c.what));
        main.appendChild(top);
        var line = el('span', 'me-chat__preview', '');
        main.appendChild(line);
        a.appendChild(main);
        var side = el('span', 'me-chat__side');
        var when = el('span', 'me-chat__when', '');
        side.appendChild(when);
        if (c.unread) {
          var b = el('span', 'chat-badge' + (c.muted ? ' chat-badge--quiet' : ''), String(c.unread));
          b.setAttribute('aria-label', UI.plural(c.unread, 'new message') + (c.muted ? ', muted' : ''));
          side.appendChild(b);
        }
        a.appendChild(side);
        li.appendChild(a);
        listEl.appendChild(li);

        var put = function (m) {
          line.textContent = preview(m);
          when.textContent = m && m.sent ? U.sentLabel(m.sent) : '';
          if (Av) {
            pic.appendChild(Av.make(doc, m ? Av.initials(m.author) : '…', m && m.photo, 40));
          }
        };
        if (c.route.kind === 'club' && club && club.latest) { put(club.latest); return; }
        var conv = U.conversation(c.route);
        if (!conv) { put(null); return; }
        N.get(conv.messages + '?after=' + (c.last - 1)).then(function (d) {
          var ms = (d && d.messages) || [];
          put(ms[ms.length - 1] || null);
        }, function () { put(null); });
      });
      var rest = all.filter(function (c) { return c.last > 0; }).length - shown.length;
      moreEl.hidden = rest <= 0;
      moreEl.textContent = '';
      if (rest > 0) {
        var more = el('a', '', UI.plural(rest, 'more chat') + ' in team chat');
        more.href = '/chat/';
        moreEl.appendChild(more);
      }
    }
  }

  return { conversations: conversations, pick: pick, total: total, preview: preview, clubSummary: clubSummary,
           start: start, SHOW: SHOW };
}));
