/*
  act-as.js - View as, an administrator's box in Club tools on My NCAN (/me/),
  under Sign-in and access (its markup is written from partials/staff-tools.json
  by tools/staff_tools.py, PANELS['act-as']).

  An admin chooses a coach, the committee or one family (found by email or an
  athlete's name, GET /v1/admin/families?q=). POST /v1/auth/act-as then has the
  API answer them as that role on every page, so they see and use the site
  exactly as that person does, without signing in as them, and every change is
  still recorded as the admin. They come back to /me/, which now shows what
  that role sees; a yellow banner on every page (account-link.js) says who
  they're acting as, with Back to admin. It ends when they go back, at sign-out,
  or after an hour.

  While acting as a coach or the committee, the API answers them as that role,
  so this box (for admins) is hidden like any other; the banner brings them back.
*/
(function (root) {
  'use strict';

  function start(win, who) {
    var doc = win.document, N = win.NCAN;
    var $ = function (id) { return doc.getElementById(id); };
    var view = $('act-as-role');
    if (!view || !N || !who || !who.may_act) { return false; }
    var said = $('act-as-status'), find = $('act-as-find'), q = $('act-as-q'), list = $('act-as-found');
    var timer = null;
    said.textContent = '';

    function go(role, email) {
      view.disabled = true;
      said.textContent = role ? 'Switching…' : 'Back to admin…';
      var sent = role ? N.send('/auth/act-as', { role: role, email: email || null }) : N.send('/auth/act-as/stop', {});
      sent.then(function (r) {
        if (r.status !== 200) {
          said.textContent = (r.body && r.body.error) || 'That didn’t work (' + r.status + ').';
          view.disabled = false;
          return;
        }
        // back to My NCAN, now as that role (or themselves)
        win.location.href = '/me/';
      }, function (err) {
        said.textContent = err.message;
        view.disabled = false;
      });
    }

    function findFamilies() {
      var words = q.value.trim();
      list.textContent = '';
      list.hidden = true;
      if (words.length < 2) { said.textContent = 'Type at least 2 letters of an email or an athlete’s name.'; return; }
      N.get('/admin/families?q=' + encodeURIComponent(words)).then(function (r) {
        if (q.value.trim() !== words) { return; }        // typed on since
        var found = r.families || [];
        said.textContent = found.length ? 'Choose the family to act as.' : 'No family contact matches that.';
        found.forEach(function (f) {
          var li = doc.createElement('li');
          var b = doc.createElement('button');
          b.type = 'button';
          b.className = 'act-as__pick';
          b.textContent = f.email + (f.athletes.length ? ' — ' + f.athletes.join(', ') : '');
          b.addEventListener('click', function () { go('family', f.email); });
          li.appendChild(b);
          list.appendChild(li);
        });
        list.hidden = !found.length;
      }, function (err) { said.textContent = err.message; });
    }

    view.value = who.acting ? who.acting.role : '';
    find.hidden = view.value !== 'family';
    if (who.acting && who.acting.role === 'family') { q.value = who.acting.email || ''; }
    view.addEventListener('change', function () {
      if (view.value === 'family') {
        find.hidden = false;
        q.focus();
        said.textContent = 'Find the family by email or an athlete’s name.';
        return;
      }
      find.hidden = true;
      list.hidden = true;
      go(view.value);
    });
    q.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(findFamilies, 250);
    });
    return true;
  }

  root.NCANActAs = { start: start };
}(this));
