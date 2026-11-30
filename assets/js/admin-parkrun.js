/*
  admin-parkrun.js - /admin/parkrun/ (club administrators only): getting parkrun
  results for athlete pages (issue #340).

    GET  /v1/admin/parkrun   {user_agent, daily_limit, unlimited_until, by, at, problems, waiting}
    POST /v1/admin/parkrun   the same three to change them
    POST /v1/admin/parkrun/seen  {id} or {all: true}: problems marked seen

  Problems: getting a family's results failed on the club's side (parkrun refused the
  club, couldn't be reached, or its page changed so it can't be read), newest first,
  until an admin marks them seen. My NCAN counts the unseen ones (staff-counts.js).

  The User-Agent is the one parkrun asked the club to send; with none, the server
  fetches nothing. The daily limit is pulls per athlete per day (parkrun's
  permission: five). Until the testing date, pulls are unlimited.
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };
  function say(words) { $('parkrun-said').textContent = words || ''; }

  var KINDS = { changed: 'parkrun’s page has changed', refused: 'parkrun refused the club',
                unreachable: 'parkrun couldn’t be reached', other: 'Something else' };
  var WHAT_NEXT = {
    changed: 'Every family’s updates fail until the club’s reader is changed to match parkrun’s page.',
    refused: 'Check the User-Agent above is exactly what parkrun asked for, or ask parkrun.',
    unreachable: 'Usually passes: mark it seen if updates work again.',
    other: ''
  };
  function when(iso) { return String(iso || '').replace('T', ' ').slice(0, 16); }
  function problems(list, waiting) {
    var ul = $('parkrun-problems');
    ul.textContent = '';
    if (!list || !list.length) { ul.appendChild(el('li', null, 'No problems.')); }
    (list || []).forEach(function (p) {
      var li = el('li', 'parkrun-problem' + (p.seen_at ? ' is-seen' : ''));
      li.appendChild(el('strong', null, KINDS[p.kind] || KINDS.other));
      var bits = [p.words, (p.times > 1 ? p.times + ' times, ' : '') + 'last ' + when(p.last)];
      li.appendChild(el('span', 'access-how', bits.join(' · ')));
      if (p.address) {
        var a = el('a', null, 'the athlete’s page');
        a.href = '/athlete/#/' + encodeURIComponent(p.address) + '/parkrun';
        var span = el('span', 'access-how', 'Last seen on ');
        span.appendChild(a);
        li.appendChild(span);
      }
      if (!p.seen_at && WHAT_NEXT[p.kind]) { li.appendChild(el('span', 'access-how', WHAT_NEXT[p.kind])); }
      if (p.seen_at) {
        li.appendChild(el('span', 'access-how', 'Seen by ' + p.seen_by + ' on ' + when(p.seen_at)));
      } else {
        var b = el('button', 'btn btn--ghost btn--sm', 'Mark as seen');
        b.type = 'button';
        b.addEventListener('click', function () { seen({ id: p.id }, b); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    $('parkrun-seen-all').hidden = !(waiting > 1);
  }
  function seen(body, b) {
    if (b) { b.disabled = true; }
    NCAN.send('/admin/parkrun/seen', body).then(function (r) {
      if (r.status === 200) { problems(r.body.problems, r.body.waiting); $('parkrun-problems-said').textContent = ''; }
      else { $('parkrun-problems-said').textContent = (r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').'; }
    }, function (e) { $('parkrun-problems-said').textContent = e.message; })
      .then(function () { if (b) { b.disabled = false; } });
  }
  function el(tag, cls, words) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (words != null) { e.textContent = words; }
    return e;
  }

  function show(s) {
    if (s.problems) { problems(s.problems, s.waiting); }
    $('parkrun-ua').value = s.user_agent || '';
    $('parkrun-limit').value = s.daily_limit || 5;
    $('parkrun-until').value = s.unlimited_until || '';
    say(s.by ? 'Last changed by ' + s.by + ' on ' + String(s.at || '').slice(0, 10) + '.' : '');
  }

  function start() {
    NCAN.get('/admin/parkrun').then(function (s) {
      $('admin-status').hidden = true;
      $('parkrun-admin').hidden = false;
      show(s);
    }, function (err) { $('admin-status').textContent = err.message || 'Sorry, this page could not be loaded.'; });

    $('parkrun-seen-all').addEventListener('click', function () { seen({ all: true }, $('parkrun-seen-all')); });
    $('parkrun-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var limit = parseInt($('parkrun-limit').value, 10);
      say('Saving…');
      $('parkrun-save').disabled = true;
      NCAN.send('/admin/parkrun', {
        user_agent: $('parkrun-ua').value.trim(), daily_limit: limit, unlimited_until: $('parkrun-until').value || null
      }).then(function (r) {
        if (r.status === 200) { show(r.body); say('Saved.'); }
        else { say((r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').'); }
      }, function (err) { say(err.message); })
        .then(function () { $('parkrun-save').disabled = false; });
    });
  }

  NCAN.me().then(function (who) {
    NCAN.account($('account'), who);
    if (!who) {
      $('admin-status').textContent = '';
      $('admin-signin').hidden = false;
      NCAN.signIn($('admin-signin'), 'This page is for club administrators. Sign in with your email address.');
      return;
    }
    if (!NCAN.atLeast(who, 'admin')) {
      $('admin-status').textContent = 'This page is for club administrators.';
      return;
    }
    start();
  }, function () { $('admin-status').textContent = 'The club’s results service could not be reached.'; });
}());
