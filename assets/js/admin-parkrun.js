/*
  admin-parkrun.js - /admin/parkrun/ (club administrators only): getting parkrun
  results for athlete pages (issue #340).

    GET  /v1/admin/parkrun   {user_agent, daily_limit, unlimited_until, by, at}
    POST /v1/admin/parkrun   the same three to change them

  The User-Agent is the one parkrun asked the club to send; with none, the server
  fetches nothing. The daily limit is pulls per athlete per day (parkrun's
  permission: five). Until the testing date, pulls are unlimited.
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };
  function say(words) { $('parkrun-said').textContent = words || ''; }

  function show(s) {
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
