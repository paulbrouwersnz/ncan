/*
  chat-util.js - the team chat page's helpers that don't touch the page
  (/chat/, assets/js/chat.js), so they can be tested with Node
  (tests/js/chat-util.test.js).

  The chat's addresses, after /chat/#/ (tools/README.md, Readable addresses):
    club                          the club's announcements
    club/comments/345             one club announcement's comments
    team/12                       a team: its chats, athletes, people, end date
    team/12/chat                  a team's chat
    team/12/announcements         a team's announcements
    team/12/comments/345          one of its announcements' comments
    team/12/family/3              a family chat on that team
    sub/7                         a sub chat (a guest's too)
    sub/7/people                  who's in it, and (managers) changing that
    team/12/new-sub               a manager starting a sub chat
    team/12/events                a team's events (training, meetings, trips)
    team/12/event/5               one event: who's going, answering for me and my children
    team/12/event/5/roster        its volunteer roster, and saying whether I can help
    jobs                          my volunteer jobs, and the events I can help at
    training                      training blocks: paying for one, and (coaches) setting them up
    concern/3                     a safeguarding concern
    safeguarding                  raising a concern, and the concerns I'm in
    issue                         reporting an issue
    settings                      notifications, and teens' own accounts
    reports                       reported messages (the safeguarding contacts)
  A chat's address can end in /m/41 to open it at message 41 (team/12/chat/m/41,
  club/m/41, sub/7/m/41, team/12/comments/345/m/41, ...).

  ChatUtil:
    parse(hash)        -> a route {kind, team, id, view} or {kind: 'home'}
    address(route)     -> '#/team/12/chat'
    conversation(route)-> where its messages are in the API (as the app's
                          lib/conversations.ts): {messages, read, mention, upload,
                          place, title, announcements}; null if it isn't one
    routeOf(data)      -> the route a notification opens (its data, as the API
                          sends it to phones and browsers)
    routeOfMessage(m)  -> the route to a reported message ({channel, team_id, club, id})
    link(route, origin)-> the chat page's full link for a route
    sentLabel(sent, today), sizeLabel(bytes), daysUntil(day, today),
    addYears(day, n), longDate(day)
    parts(message)     -> its text in pieces: {text}, {link}, {mention}
    typingMention(text, caret) -> {start, query} while an @name is being typed
    offers(people, everyoneOk, query) -> the people to offer for it
    mentionIds(text, picked) -> the ids still named in the text
    unread(list)       -> the unread count over the chats, leaving out muted ones
    pinnedPath(route)  -> GET /messages/pinned's address for a chat, or null
    commandOffers(text, commands) -> the /commands to offer while one is typed
    isCommand(text, name) -> whether the text is that /command
    answerLabel(answer), whoAnswered(event) -> its people grouped going / can’t / not answered, dollars(cents), pollVotes(poll), tidyJobs(rows),
    calendarDays(items) -> the club calendar's events grouped by day
    upcoming(events, today) -> a team's events from today on, soonest first, cancelled left out
    toAnswer(events, today) -> how many of those still wait for my answer (for me or a child)
    REACTIONS, EMOJI_GROUPS -> the reaction picker's quick seven, and its emoji by group
    commandText(kind, picked, origin) -> what /recap, /share, /training or /remind writes
    isCard(url, api) -> is it a share link of the club's own API's, shown as a picture
    cardsOf(message, api) -> its links that show as pictures, as the API says (`cards`)
    firstEmoji(text) -> the first emoji in typed or pasted text (one reaction), or null
    ROLE_NAME, FILE_MAX
*/
(function (root) {
  'use strict';

  var FILE_MAX = 20 * 1024 * 1024;   // the API's upload limit
  var REMIND_DAYS = 28;              // the API reminds managers four weeks before a team closes

  var ROLE_NAME = {
    manager: 'Manager', supporter: 'Supporter', guardian: 'Parent or guardian', athlete: 'Athlete',
    coach: 'Coach', club: 'Club', guest: 'Guest', raiser: 'Raised it', contact: 'Safeguarding team',
    committee: 'Committee', admin: 'Administrator', archive: 'Club archive'
  };

  function num(x) { return /^\d{1,12}$/.test(x || '') ? Number(x) : null; }

  var AT_MESSAGE = { club: 1, chat: 1, announcements: 1, comments: 1, family: 1, sub: 1, concern: 1 };

  // a chat's route, opened at message `msg` when the address ends in /m/41
  function parse(hash) {
    var p = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
    var msg = null;
    if (p.length > 2 && p[p.length - 2] === 'm' && num(p[p.length - 1])) {
      msg = num(p[p.length - 1]);
      p = p.slice(0, -2);
    }
    var r = parsePlain(p);
    if (msg && AT_MESSAGE[r.kind] && !r.view) { r.msg = msg; }
    return r;
  }

  function parsePlain(p) {
    var home = { kind: 'home' };
    if (!p.length) { return home; }
    if (p[0] === 'club') {
      if (p[1] === 'comments' && num(p[2])) { return { kind: 'comments', team: null, id: num(p[2]) }; }
      return { kind: 'club' };
    }
    if (p[0] === 'team' && num(p[1])) {
      var team = num(p[1]);
      if (!p[2]) { return { kind: 'team', team: team }; }
      if (p[2] === 'chat' || p[2] === 'announcements') { return { kind: p[2], team: team }; }
      if (p[2] === 'comments' && num(p[3])) { return { kind: 'comments', team: team, id: num(p[3]) }; }
      if (p[2] === 'family' && num(p[3])) { return { kind: 'family', team: team, id: num(p[3]) }; }
      if (p[2] === 'new-sub') { return { kind: 'new-sub', team: team }; }
      if (p[2] === 'events') { return { kind: 'events', team: team }; }
      if (p[2] === 'event' && num(p[3])) {
        return { kind: p[4] === 'roster' ? 'roster' : 'event', team: team, id: num(p[3]) };
      }
      return { kind: 'team', team: team };
    }
    if (p[0] === 'sub' && num(p[1])) {
      return { kind: 'sub', id: num(p[1]), view: p[2] === 'people' ? 'people' : null };
    }
    if (p[0] === 'concern' && num(p[1])) { return { kind: 'concern', id: num(p[1]) }; }
    if (p[0] === 'safeguarding' || p[0] === 'issue' || p[0] === 'settings' || p[0] === 'reports' ||
        p[0] === 'jobs' || p[0] === 'training') { return { kind: p[0] }; }
    return home;
  }

  function address(r) {
    var a = addressPlain(r);
    return r && r.msg && AT_MESSAGE[r.kind] && !r.view ? a + '/m/' + r.msg : a;
  }

  function addressPlain(r) {
    switch (r && r.kind) {
      case 'club': return '#/club';
      case 'comments': return r.team ? '#/team/' + r.team + '/comments/' + r.id : '#/club/comments/' + r.id;
      case 'team': return '#/team/' + r.team;
      case 'chat': case 'announcements': return '#/team/' + r.team + '/' + r.kind;
      case 'family': return '#/team/' + r.team + '/family/' + r.id;
      case 'new-sub': return '#/team/' + r.team + '/new-sub';
      case 'events': return '#/team/' + r.team + '/events';
      case 'event': return '#/team/' + r.team + '/event/' + r.id;
      case 'roster': return '#/team/' + r.team + '/event/' + r.id + '/roster';
      case 'sub': return '#/sub/' + r.id + (r.view === 'people' ? '/people' : '');
      case 'concern': return '#/concern/' + r.id;
      case 'safeguarding': case 'issue': case 'settings': case 'reports': case 'jobs': case 'training':
        return '#/' + r.kind;
      default: return '#/';
    }
  }

  // Where a conversation's messages are. `team` is left out of an upload where the
  // channel says which team (a sub chat, a comment, a concern, the club's).
  function conversation(r) {
    if (!r) { return null; }
    switch (r.kind) {
      case 'club':
        return { messages: '/club/announcements', read: '/club/read', mention: null,
                 upload: { channel: 'announcements' }, place: 'club', title: 'Club announcements',
                 announcements: true };
      case 'chat': case 'announcements':
        return { messages: '/teams/' + r.team + '/' + r.kind + '/messages', read: '/teams/' + r.team + '/' + r.kind + '/read',
                 mention: r.kind, upload: { team: r.team, channel: r.kind }, place: 'team:' + r.team + ':' + r.kind,
                 title: r.kind === 'chat' ? 'Team chat' : 'Announcements', announcements: r.kind === 'announcements' };
      case 'family':
        return { messages: '/teams/' + r.team + '/family/' + r.id + '/messages',
                 read: '/teams/' + r.team + '/family/' + r.id + '/read', mention: 'family:' + r.id,
                 upload: { team: r.team, channel: 'family:' + r.id }, place: 'family:' + r.id, title: 'Family chat',
                 announcements: false };
      case 'sub':
        if (r.view) { return null; }
        return { messages: '/subchats/' + r.id + '/messages', read: '/subchats/' + r.id + '/read', mention: 'sub:' + r.id,
                 upload: { channel: 'sub:' + r.id }, place: 'sub:' + r.id, title: 'Sub chat', announcements: false };
      case 'comments':
        return { messages: '/messages/' + r.id + '/comments', read: null, mention: r.team ? 'comment:' + r.id : null,
                 upload: { channel: 'comment:' + r.id }, place: null, title: 'Comments', announcements: false };
      case 'concern':
        return { messages: '/safeguarding/concerns/' + r.id + '/messages', read: '/safeguarding/concerns/' + r.id + '/read',
                 mention: null, upload: { channel: 'concern:' + r.id }, place: null, title: 'Safeguarding concern',
                 announcements: false };
      default:
        return null;
    }
  }

  // The chat a notification is about (the API's `data`: {team, channel}, {team,
  // family}, {team, subchat}, {club}, {announcement}, {concern}, {team, extend}).
  function routeOf(data) {
    data = data || {};
    if (data.event && data.team) {
      return { kind: data.roster ? 'roster' : 'event', team: Number(data.team), id: Number(data.event) };
    }
    if (data.block) { return { kind: 'training' }; }
    if (data.concern) { return { kind: 'concern', id: Number(data.concern) }; }
    if (data.announcement) {
      return { kind: 'comments', team: data.club ? null : (data.team ? Number(data.team) : null), id: Number(data.announcement) };
    }
    if (data.club) { return { kind: 'club' }; }
    if (data.family && data.team) { return { kind: 'family', team: Number(data.team), id: Number(data.family) }; }
    if (data.subchat) { return { kind: 'sub', id: Number(data.subchat) }; }
    var ch = String(data.channel || '');
    var m = /^(family|sub|comment):(\d+)$/.exec(ch);
    if (m && m[1] === 'sub') { return { kind: 'sub', id: Number(m[2]) }; }
    if (m && m[1] === 'family' && data.team) { return { kind: 'family', team: Number(data.team), id: Number(m[2]) }; }
    if (m && m[1] === 'comment') { return { kind: 'comments', team: data.team ? Number(data.team) : null, id: Number(m[2]) }; }
    if (data.team && (ch === 'chat' || ch === 'announcements')) { return { kind: ch, team: Number(data.team) }; }
    if (data.team) { return { kind: 'team', team: Number(data.team) }; }
    return { kind: 'home' };
  }

  // Where a notification opens: its route (routeOf), at the message it's about when
  // the API says which (`message`) and that chat opens at a message
  function routeOfNote(data) {
    var r = routeOf(data);
    var id = Number((data || {}).message) || null;
    if (id && AT_MESSAGE[r.kind] && !r.view) { r.msg = id; }
    return r;
  }

  // The same place, whichever message it's opened at: '#/sub/9/m/12' -> '#/sub/9'
  function samePlace(a, b) {
    var strip = function (h) { return String(h || '').replace(/\/m\/\d+$/, ''); };
    return strip(a) === strip(b);
  }

  // A message's own chat, opened at it: m is {id, channel, team_id, club} (a report's
  // message, as GET /v1/admin/reports sends it; club: it's the club's own team)
  function routeOfMessage(m) {
    m = m || {};
    var ch = String(m.channel || ''), team = m.team_id ? Number(m.team_id) : null, id = Number(m.id) || null;
    var x = /^(family|sub|comment|concern):(\d+)$/.exec(ch), r;
    if (x && x[1] === 'sub') { r = { kind: 'sub', id: Number(x[2]) }; }
    else if (x && x[1] === 'family' && team) { r = { kind: 'family', team: team, id: Number(x[2]) }; }
    else if (x && x[1] === 'comment') { r = { kind: 'comments', team: m.club ? null : team, id: Number(x[2]) }; }
    else if (x && x[1] === 'concern') { r = { kind: 'concern', id: Number(x[2]) }; }
    else if (m.club) { r = { kind: 'club' }; }
    else if (team && (ch === 'chat' || ch === 'announcements')) { r = { kind: ch, team: team }; }
    else { return team ? { kind: 'team', team: team } : { kind: 'home' }; }
    if (id) { r.msg = id; }
    return r;
  }

  // the chat page's whole link for a route, for pasting into an issue or a report
  function link(r, origin) {
    return String(origin || 'https://ncan.nz').replace(/\/$/, '') + '/chat/' + address(r);
  }

  function nzToday() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
  }

  function clock(h, m) {
    return ((h + 11) % 12 + 1) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'am' : 'pm');
  }

  // A message's time (the API's "2026-12-04 16:05", New Zealand time): today's as
  // 4:05 pm, older ones with the date.
  function sentLabel(sent, today) {
    var bits = String(sent || '').split(' ');
    var t = (bits[1] || '00:00').split(':');
    var c = clock(Number(t[0]) || 0, Number(t[1]) || 0);
    if (bits[0] === (today || nzToday())) { return c; }
    var d = new Date(bits[0] + 'T00:00:00Z');
    if (isNaN(d)) { return c; }
    return d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ', ' + c;
  }

  function sizeLabel(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function daysUntil(day, today) {
    return Math.round((new Date(day + 'T00:00:00Z') - new Date((today || nzToday()) + 'T00:00:00Z')) / 86400000);
  }

  // the same day a year or two on (29 February becomes 28 February)
  function addYears(day, years) {
    var p = day.split('-').map(Number);
    var d = new Date(Date.UTC(p[0] + years, p[1] - 1, p[1] === 2 && p[2] === 29 ? 28 : p[2]));
    return d.toISOString().slice(0, 10);
  }

  function longDate(day) {
    return new Date(day + 'T00:00:00Z').toLocaleDateString('en-NZ', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // A message's text in pieces, its web links (the API's `links`) and @mentions
  // (its `mentions` names and @everyone) marked, everything else plain text.
  function parts(m) {
    var text = (m && m.text) || '';
    var links = (m && m.links) || [];
    var names = ((m && m.mentions) || []).map(function (n) { return '@' + n; });
    if (m && m.everyone) { names.push('@everyone'); }
    var marks = links.concat(names).filter(Boolean).sort(function (a, b) { return b.length - a.length; });
    if (!marks.length) { return text ? [{ text: text }] : []; }
    var re = new RegExp('(' + marks.map(escapeRe).join('|') + ')', 'g');
    return text.split(re).filter(function (s) { return s !== ''; }).map(function (s) {
      if (links.indexOf(s) >= 0) { return { link: s }; }
      if (names.indexOf(s) >= 0) { return { mention: s }; }
      return { text: s };
    });
  }

  // "@am" being typed just before the caret: {start (of the @), query: 'am'}
  function typingMention(text, caret) {
    var before = String(text || '').slice(0, caret === undefined ? String(text || '').length : caret);
    var m = /(^|\s)@([^\s@]{0,30})$/.exec(before);
    return m ? { start: before.length - m[2].length - 1, query: m[2] } : null;
  }

  function offers(people, everyoneOk, query) {
    var q = String(query || '').toLowerCase();
    var found = (people || []).filter(function (x) {
      var n = x.name.toLowerCase();
      return n.indexOf(q) === 0 || n.split(' ').some(function (w) { return w.indexOf(q) === 0; });
    }).slice(0, 8);
    return everyoneOk && 'everyone'.indexOf(q) === 0 ? [{ id: -1, name: 'everyone', role: '' }].concat(found) : found;
  }

  function mentionIds(text, picked) {
    var seen = {};
    return (picked || []).filter(function (x) {
      if (x.id < 0 || seen[x.id] || String(text).indexOf('@' + x.name) < 0) { return false; }
      seen[x.id] = true;
      return true;
    }).map(function (x) { return x.id; });
  }

  // the chats' unread counts added up: [{unread, place}], muted places left out
  function unread(list, muted) {
    var off = {};
    (muted || []).forEach(function (p) { off[p] = true; });
    return (list || []).reduce(function (n, c) { return n + (c.place && off[c.place] ? 0 : (c.unread || 0)); }, 0);
  }

  // the text of an issue reported from a message: what's wrong, then which message and where
  // (title: [name, subtitle] of the chat), quoting at most QUOTE_MAX characters of it
  var QUOTE_MAX = 300;
  function issueAbout(what, m, title, url) {
    var where = (title || []).filter(Boolean).join(' · ') || 'a chat';
    var quote = String(m.text || '').replace(/\s+/g, ' ').trim();
    if (quote.length > QUOTE_MAX) { quote = quote.slice(0, QUOTE_MAX - 1).trim() + '…'; }
    var about = 'About a message from ' + (m.mine ? 'me' : m.author || 'someone') + ' in ' + where +
      (m.sent ? ', ' + sentLabel(m.sent) : '') + ' (message ' + m.id + ')' +
      (quote ? ': “' + quote + '”' : (m.files || []).length ? ' (files only)' : '');
    what = String(what || '').trim();
    return (what || 'Reported from a message on the website.') + '\n\n' + about + (url ? '\nOpen it: ' + url : '');
  }

  // Where a chat's pinned messages are (GET /v1/messages/pinned); null for comments,
  // concerns and anything that isn't a chat
  function pinnedPath(r) {
    var c = conversation(r);
    if (!c || !c.upload || r.kind === 'comments' || r.kind === 'concern') { return null; }
    return '/messages/pinned?' + (c.upload.team ? 'team=' + c.upload.team + '&' : '') +
      'channel=' + encodeURIComponent(c.upload.channel);
  }

  // The chat's /commands ([{name, text}]) to offer while the text is just "/" and
  // some letters of one
  function commandOffers(text, commands) {
    var t = String(text || '');
    if (/^\/\?$/.test(t)) { return (commands || []).slice(); }    // "/?": every command
    var m = /^\/([a-z]{0,20})$/.exec(t);
    if (!m) { return []; }
    return (commands || []).filter(function (c) { return c.name.indexOf(m[1]) === 0; });
  }

  // "/calendar" (with nothing after it but spaces) is the calendar command
  function isCommand(text, name) {
    return new RegExp('^\\s*/' + escapeRe(name) + '\\s*$', 'i').test(String(text || ''));
  }

  function answerLabel(a) { return a === 'yes' ? 'Going' : a === 'no' ? 'Can’t make it' : 'Not answered'; }

  // an event's athletes and people grouped by their answer: {yes, no, none}, each a list
  // of {name, sub} (sub: the person's role, or "Athlete" when the team has both), and the
  // card's heading, e.g. "3 going, 1 can’t make it, 2 haven’t answered"
  function whoAnswered(ev) {
    var athletes = (ev && ev.athletes) || [], people = (ev && ev.people) || [];
    var out = { yes: [], no: [], none: [] };
    athletes.forEach(function (x) {
      out[x.answer === 'yes' || x.answer === 'no' ? x.answer : 'none'].push(
        { name: x.name, sub: people.length ? 'Athlete' : '' });
    });
    people.forEach(function (x) {
      out[x.answer === 'yes' || x.answer === 'no' ? x.answer : 'none'].push(
        { name: x.name, sub: x.role ? ROLE_NAME[x.role] || x.role : '' });
    });
    var listed = athletes.length + people.length;
    var going = listed ? out.yes.length : (ev && ev.going) || 0;
    var not = listed ? out.no.length : (ev && ev.not_going) || 0;
    out.heading = going + ' going' + (not ? ', ' + not + ' can’t make it' : '') +
      (out.none.length ? ', ' + out.none.length + (out.none.length === 1 ? ' hasn’t' : ' haven’t') + ' answered' : '');
    out.listed = listed;
    return out;
  }

  // a training block's price, in cents, as "$45" or "$45.50"
  function dollars(cents) {
    var n = Number(cents) || 0;
    return '$' + (n % 100 ? (n / 100).toFixed(2) : String(n / 100));
  }

  // a poll's votes in all, and each option's share of them (0 to 100)
  function pollVotes(poll) {
    var opts = (poll && poll.options) || [];
    var total = opts.reduce(function (n, o) { return n + (o.votes || 0); }, 0);
    return { total: total, shares: opts.map(function (o) { return total ? Math.round(100 * (o.votes || 0) / total) : 0; }) };
  }

  // The job editor's rows as the API takes them: blank names left out, places 1 to 20
  function tidyJobs(rows) {
    return (rows || []).filter(function (j) { return String(j.name || '').trim(); }).map(function (j) {
      var out = { name: String(j.name).trim().slice(0, 60) };
      if (j.id) { out.id = j.id; }
      if (j.at) { out.at = j.at; }
      var n = Math.round(Number(j.places) || 1);
      out.places = Math.min(20, Math.max(1, n));
      return out;
    });
  }

  // GET /v1/teams/{id}/calendar's events in days: [{day, items}], in order
  function calendarDays(items) {
    var out = [], at = {};
    (items || []).slice().sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); })
      .forEach(function (x) {
        var d = String(x.start || '').slice(0, 10);
        if (!at[d]) { at[d] = { day: d, items: [] }; out.push(at[d]); }
        at[d].items.push(x);
      });
    return out;
  }

  function upcoming(events, today) {
    var d = today || nzToday();
    return (events || []).filter(function (e) { return !e.cancelled && String(e.starts || '').slice(0, 10) >= d; })
      .sort(function (a, b) { return String(a.starts).localeCompare(String(b.starts)); });
  }

  function toAnswer(events, today) {
    return upcoming(events, today).filter(function (e) {
      return (e.mine || []).some(function (m) { return !m.answer; });
    }).length;
  }

  // the text a /command puts in the message box, from what was picked: a recap, a shared
  // chart or card, a training plan, or a team event to remind people about. origin: the
  // website's own (for links that come back as paths)
  function commandText(kind, x, origin) {
    var full = function (u) { return u && u.charAt(0) === '/' ? (origin || '') + u : u || ''; };
    if (kind === 'recap') { return full(x.share_url || x.url); }     // the chat shows its share image
    if (kind === 'share') { return full(x.url); }
    if (kind === 'training') {    // its share link shows as the plan's card; without one, say which
      return x.share_url ? full(x.share_url) : 'Training plan for ' + longDate(x.date) + ': ' + full('/junior-athletics/#/plan/' + x.date);
    }
    if (kind === 'remind') {
      return 'Reminder: please say whether you’re going to ' + x.title + (x.when ? ' (' + x.when + ')' : '') + '. ' +
        full('/chat/' + address({ kind: 'event', team: x.team, id: x.id }));
    }
    return '';
  }

  var REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '🙏', '🏃'];

  // the reaction picker's emoji, by group (any other emoji can be typed or pasted in it too)
  var EMOJI_GROUPS = [
    ['Smileys', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 😵‍💫 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾'],
    ['Hands and people', '👍 👎 👏 🙌 👐 🤲 🤝 🙏 ✌️ 🤞 🤟 🤘 🤙 👌 🤌 🤏 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 💪 🦵 🦶 👀 👁️ 🧠 🫶 🫡 🫠 🙋 🙆 🙅 🤷 🤦 💁 🙇 🧍 🚶 🏃 💃 🕺 👯 🧘 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 👪 🧑‍🏫 🧑‍⚕️ 🦸 🧙'],
    ['Sport', '🏃 🏃‍♀️ 🏃‍♂️ 🚶 🏅 🥇 🥈 🥉 🏆 🎖️ 🏁 ⏱️ ⏲️ 👟 🎽 🩳 🤸 🤾 🏋️ 🚴 🏊 🤽 ⛹️ 🤺 🧗 🏇 ⛷️ 🏂 🏌️ 🏄 🚣 ⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🏏 🏑 🏒 🥍 🏓 🏸 🥊 🥋 ⛳ 🎯 🛹 🛼 🥅 📣 🎫 🗓️ 📏 💯'],
    ['Hearts and symbols', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ❤️‍🔥 ✨ ⭐ 🌟 💫 🔥 💥 💢 💦 💨 🎉 🎊 🎈 🎁 🎂 🍰 ✅ ☑️ ✔️ ❌ ❎ ❗ ❓ ‼️ ⁉️ ⚠️ 🚫 ⛔ 💤 💬 💭 🗯️ 🆗 🆒 🆕 🆙 🔝 🔜 ➕ ➖ 👑 💎 🔔 📌 📍 🎵 🎶 1️⃣ 2️⃣ 3️⃣'],
    ['Nature and weather', '☀️ 🌤️ ⛅ 🌥️ ☁️ 🌦️ 🌧️ ⛈️ 🌩️ 🌨️ ❄️ ☃️ ⛄ 🌬️ 🌪️ 🌫️ 🌈 ☔ ⚡ 🌊 💧 🌙 🌍 🌏 🌋 🏔️ ⛰️ 🏕️ 🏖️ 🌳 🌲 🌴 🌵 🌱 🌿 🍀 🍁 🍂 🍃 🌸 🌼 🌻 🌺 🌹 🌷 🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦅 🦉 🐴 🦄 🐝 🦋 🐌 🐢 🐍 🐙 🐬 🐳 🦈 🦘 🦖 🐑 🥝'],
    ['Food and drink', '🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🥕 🌽 🥔 🍞 🥐 🥯 🥨 🧀 🥚 🥞 🧇 🥓 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥗 🍝 🍜 🍣 🍱 🍦 🍩 🍪 🎂 🍫 🍬 🍭 🍯 🥛 ☕ 🍵 🧃 🥤 🧋 🍺 🍻 🥂 🍷 🧊 🍽️'],
    ['Travel and things', '🚗 🚕 🚙 🚌 🚐 🚑 🚒 🚓 🚲 🛴 🛵 🏍️ 🚂 🚆 🚇 🚊 ✈️ 🚀 🚁 ⛵ 🚤 🛳️ 🚦 🚧 ⛽ 🗺️ 🏠 🏡 🏫 🏟️ 🏥 ⛪ ⛺ 🎡 🎢 ⌚ 📱 💻 ⌨️ 🖨️ 📷 📸 📹 🎥 📞 📺 📻 ⏰ ⌛ 🔋 🔌 💡 🔦 🕯️ 💰 💳 🧾 ✉️ 📧 📦 📝 📅 📆 📋 📎 ✂️ 🔒 🔑 🔨 🧰 🧲 🧪 💊 🩹 🎒 👕 🧢 🧦 🧤 🧣 🎓 🎤 🎧 🎸 🎹 🥁 🎨 🎬 🎮 🎲 🧩'],
    ['Flags', '🇳🇿 🇦🇺 🇬🇧 🇺🇸 🇨🇦 🇮🇪 🇿🇦 🇫🇯 🇼🇸 🇹🇴 🇨🇰 🇳🇺 🇮🇳 🇨🇳 🇯🇵 🇰🇷 🇵🇭 🇫🇷 🇩🇪 🇮🇹 🇪🇸 🇳🇱 🇧🇷 🇰🇪 🇪🇹 🏴󠁧󠁢󠁥󠁮󠁧󠁿 🏴󠁧󠁢󠁳󠁣󠁴󠁿 🏴󠁧󠁢󠁷󠁬󠁳󠁿 🏳️ 🏴 🏁 🚩 🏳️‍🌈 🏳️‍⚧️']
  ].map(function (g) { return { name: g[0], emoji: g[1].split(' ') }; });

  // the first emoji in some typed or pasted text, as one reaction (with its skin tone, joined
  // people, flag or keycap), or null when there's none
  // the caption under a link's share image: the site's name and what the page is
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function cardLabel(url) {
    var m = /^https?:\/\/([^/\s]+)\/(.*)$/.exec(url || '');
    if (!m) { return { site: '', title: 'Open link' }; }
    var site = m[1].toLowerCase().replace(/^(www|api)\./, '');
    var plan = /^junior-athletics\/plan\/(\d{4})-(\d\d)-(\d\d)$/.exec(m[2]);
    var title = /^r\//.test(m[2]) ? 'Meet recap' : /^s\//.test(m[2]) ? 'Shared result' :
      plan ? 'Training plan, ' + Number(plan[3]) + ' ' + MONTHS[Number(plan[2]) - 1] : 'Open link';
    return { site: site, title: title };
  }

  // one of the club's own share links (a recap /r/<id>, a shared chart /s/<id> or a training
  // plan), which the chat shows as a picture. Only at the API's own address: a picture is
  // fetched without a tap, so any other site would learn who opened the chat.
  function isCard(url, api) {
    var origin = String(api || '').replace(/\/v1\/?$/, '') + '/';
    return origin.length > 1 && String(url || '').indexOf(origin) === 0 &&
      /^((r|s)\/[A-Za-z0-9]{16}|junior-athletics\/plan\/\d{4}-\d\d-\d\d)$/.test(url.slice(origin.length));
  }

  // a message's links that show as pictures: the API says which (`cards`); from an API
  // without it, the same rule here
  function cardsOf(m, api) {
    return m.cards || (m.links || []).filter(function (u) { return isCard(u, api); });
  }

  // when no answer came back: it may or may not have arrived, so never "sent", nor "not sent"
  var UNSENT = 'The club couldn’t be reached, so this may not have been sent. Your words are still here: check your connection and send it again.';
  var HELP_NOW = 'If someone is in danger right now, call 111. You can also email hello@ncan.nz or speak to a committee member.';

  function firstEmoji(text) {
    var s = String(text || '').trim();
    if (!s) { return null; }
    var pictures = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
    var parts;
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      parts = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), function (x) { return x.segment; });
    } else {
      parts = s.match(/(\p{Regional_Indicator}{2}|[#*0-9]\ufe0f?\u20e3|\p{Extended_Pictographic}(\p{Emoji_Modifier}|\ufe0f|[\u{E0020}-\u{E007F}])*(\u200d\p{Extended_Pictographic}(\p{Emoji_Modifier}|\ufe0f)*)*|.)/gu) || [];
    }
    for (var i = 0; i < parts.length; i++) {
      if (pictures.test(parts[i]) && Array.from(parts[i]).length <= 16) { return parts[i]; }
    }
    return null;
  }

  var api = {
    parse: parse, address: address, conversation: conversation, routeOf: routeOf, routeOfNote: routeOfNote, samePlace: samePlace, routeOfMessage: routeOfMessage,
    link: link, sentLabel: sentLabel,
    sizeLabel: sizeLabel, daysUntil: daysUntil, addYears: addYears, longDate: longDate, parts: parts,
    typingMention: typingMention, offers: offers, mentionIds: mentionIds, unread: unread,
    issueAbout: issueAbout,
    pinnedPath: pinnedPath, commandOffers: commandOffers, isCommand: isCommand, answerLabel: answerLabel, whoAnswered: whoAnswered,
    dollars: dollars, pollVotes: pollVotes, tidyJobs: tidyJobs, calendarDays: calendarDays, upcoming: upcoming, toAnswer: toAnswer, REACTIONS: REACTIONS,
    EMOJI_GROUPS: EMOJI_GROUPS, firstEmoji: firstEmoji, commandText: commandText, cardLabel: cardLabel, isCard: isCard, cardsOf: cardsOf,
    UNSENT: UNSENT, HELP_NOW: HELP_NOW,
    ROLE_NAME: ROLE_NAME, FILE_MAX: FILE_MAX, REMIND_DAYS: REMIND_DAYS
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.ChatUtil = api; }
})(this);
