/*
  admin-users.js - /admin/users/ (club administrators only): User management.
  Giving, changing and taking away the coach, committee and admin roles.

    GET  /v1/admin/staff          {staff: [{email, role, added, name, family, blocked, saved_name, name_by, gameday_name}],
                                   history: [{email, role, was, by, at}], counts, me, teams}
    POST /v1/admin/staff          {email, role, tell}: give a role, or change theirs
    POST /v1/admin/staff/remove   {email}: take the role away (family links stay)
    POST /v1/admin/staff/name     {email, name, replace}: add or change their name (409 with
                                  own_name when they set it themselves, until replace: true)
    GET  /v1/admin/self-links     {links: [{email, athlete, name, age, why, saved_name, at}]}:
                                  "this is me" answers that look like a parent's email
    POST /v1/admin/self-links/clear {email, athlete}: forget one (and the athlete's name, if saved as theirs)

  The Committee and Coaches team, the safeguarding contacts and the Issues
  reported chat follow roles on the server by themselves. Nobody can change their
  own role (the API refuses it too). Athletes and families aren't added here: the
  page's "Athletes and families" section says where (members list, athlete Page
  settings, membership changes).
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };
  var ROLES = [['admin', 'Admins'], ['committee', 'Committee'], ['coach', 'Coaches']];
  var NAMES = { admin: 'Admin', committee: 'Committee', coach: 'Coach' };
  var me = '';

  function el(tag, cls, words) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (words != null) { e.textContent = words; }
    return e;
  }
  function say(words) { $('user-status').textContent = words || ''; }
  function why(r) { return (r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').'; }
  function an(role) { return role === 'admin' ? 'an admin' : role === 'committee' ? 'on the committee' : 'a coach'; }

  // a person's row: who they are (name, which an admin can add or change, and
  // the facts under it), then the role picker and Remove, in fixed columns so
  // the rows line up however long the email
  function row(p) {
    var li = el('li', 'users-row');
    var who = el('div', 'users-who');
    var head = el('p', 'users-name');
    head.appendChild(el('strong', null, p.name || p.email));
    var edit = el('button', 'users-edit', p.saved_name ? 'Edit name' : 'Add name');
    edit.type = 'button';
    edit.setAttribute('aria-label', (p.saved_name ? 'Edit name for ' : 'Add a name for ') + p.email);
    head.appendChild(edit);
    who.appendChild(head);
    var bits = [];
    if (p.name) { bits.push(p.email); }
    if (p.name && !p.saved_name) { bits.push('name from GameDay'); }
    if (p.name_by) { bits.push('name added by ' + p.name_by); }
    if (p.added) { bits.push('since ' + p.added); }
    if (p.family) { bits.push('also family to ' + p.family + (p.family === 1 ? ' athlete' : ' athletes')); }
    if (p.blocked) { bits.push('blocked from the site, but the role still signs them in'); }
    who.appendChild(el('span', 'access-how', bits.join(' · ')));
    edit.addEventListener('click', function () { nameForm(li, who, p); });
    li.appendChild(who);
    if (p.email === me) {
      li.appendChild(el('span', 'access-how users-you', 'You. Another admin can change your role.'));
      return li;
    }
    var label = el('label', 'visually-hidden', 'Role for ' + p.email);
    var pick = el('select', 'sc__select users-role');
    pick.id = 'role-' + p.email.replace(/[^a-z0-9]/gi, '-');
    label.htmlFor = pick.id;
    ['coach', 'committee', 'admin'].forEach(function (r) {
      var o = el('option', null, NAMES[r]);
      o.value = r;
      if (r === p.role) { o.selected = true; }
      pick.appendChild(o);
    });
    pick.addEventListener('change', function () {
      busy(li, true);
      say('Saving…');
      NCAN.send('/admin/staff', { email: p.email, role: pick.value }).then(function (r) {
        if (r.status === 200 || r.status === 201) {
          say((p.name || p.email) + ' is now ' + an(pick.value) + '.');
          load();
        } else { pick.value = p.role; say(why(r)); busy(li, false); }
      }, function (e) { pick.value = p.role; say(e.message); busy(li, false); });
    });
    li.appendChild(label);
    li.appendChild(pick);
    // two steps, so a slip doesn't take a role away
    var remove = el('button', 'btn btn--ghost btn--sm users-remove', 'Remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + p.email + '’s role');
    remove.addEventListener('click', function () {
      if (!remove.classList.contains('is-confirming')) {
        remove.classList.add('is-confirming');
        remove.textContent = 'Sure?';
        setTimeout(function () {
          if (remove.isConnected && remove.classList.contains('is-confirming')) {
            remove.classList.remove('is-confirming');
            remove.textContent = 'Remove';
          }
        }, 6000);
        return;
      }
      busy(li, true);
      say('Saving…');
      NCAN.send('/admin/staff/remove', { email: p.email }).then(function (r) {
        if (r.status === 200) {
          say((p.name || p.email) + ' no longer has a role. ' + (r.body.family
            ? 'They still see the athletes they’re family of.'
            : 'They have no family links, so they can no longer sign in to see athletes.'));
          load();
        } else { say(why(r)); busy(li, false); }
      }, function (e) { say(e.message); busy(li, false); });
    });
    li.appendChild(remove);
    return li;
  }

  // adding or changing a name, in place of the name; a name they gave themselves
  // (Your profile) is only replaced after a second press
  function nameForm(li, who, p) {
    var form = el('form', 'users-name-form');
    form.noValidate = true;
    var label = el('label', 'visually-hidden', 'Name for ' + p.email);
    var input = el('input');
    input.type = 'text';
    input.maxLength = 80;
    input.id = 'name-' + p.email.replace(/[^a-z0-9]/gi, '-');
    input.value = p.saved_name || p.gameday_name || '';
    input.placeholder = 'Their name';
    label.htmlFor = input.id;
    var save = el('button', 'btn btn--accent btn--sm', 'Save');
    save.type = 'submit';
    var cancel = el('button', 'btn btn--ghost btn--sm', 'Cancel');
    cancel.type = 'button';
    var note = el('span', 'access-how users-name-note',
      'Shown on their profile and in the club’s app. They can change it on Your profile.');
    [label, input, save, cancel, note].forEach(function (x) { form.appendChild(x); });
    var replace = false;
    cancel.addEventListener('click', function () { li.replaceChild(who, form); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      save.disabled = true;
      NCAN.send('/admin/staff/name', { email: p.email, name: input.value.trim(), replace: replace }).then(function (r) {
        if (r.status === 200) {
          say(r.body.unchanged ? 'No change.' : input.value.trim()
            ? 'Saved ' + p.email + '’s name.' : 'Cleared ' + p.email + '’s name.');
          load();
        } else if (r.status === 409 && r.body && r.body.own_name) {
          replace = true;
          note.textContent = 'They called themselves “' + r.body.own_name + '” on Your profile. Press again to replace it.';
          save.textContent = 'Replace their name';
          save.disabled = false;
        } else { note.textContent = why(r); save.disabled = false; }
      }, function (err) { note.textContent = err.message; save.disabled = false; });
    });
    li.replaceChild(form, who);
    input.focus();
  }

  function busy(li, on) {
    Array.prototype.forEach.call(li.querySelectorAll('button, select'), function (b) { b.disabled = on; });
  }

  function history(list) {
    var ul = $('users-history');
    ul.textContent = '';
    if (!list || !list.length) { ul.appendChild(el('li', null, 'No changes yet.')); return; }
    list.forEach(function (h) {
      var what = h.role && h.was ? NAMES[h.was] + ' → ' + NAMES[h.role]
        : h.role ? 'Given ' + NAMES[h.role].toLowerCase() : 'Removed ' + NAMES[h.was].toLowerCase();
      var li = el('li');
      li.appendChild(el('strong', null, h.email));
      li.appendChild(el('span', 'access-how', what + ' · by ' + h.by + ' · ' + h.at));
      ul.appendChild(li);
    });
  }

  function show(data) {
    me = data.me;
    var out = $('users-out');
    out.textContent = '';
    ROLES.forEach(function (r) {
      var people = data.staff.filter(function (p) { return p.role === r[0]; });
      out.appendChild(el('h3', null, r[1] + ' (' + people.length + ')'));
      var ul = el('ul', 'access-list');
      if (!people.length) { ul.appendChild(el('li', null, 'Nobody yet.')); }
      people.forEach(function (p) { ul.appendChild(row(p)); });
      out.appendChild(ul);
    });
    history(data.history);
  }

  // "This is me" answers that look like a parent's email, with a fix for each
  var WHY = {
    young: 'under 13, so never their own account',
    staff: 'under 18, and this email has a staff role',
    family: 'under 18, and this email is linked to other athletes too'
  };
  function selfLinks() {
    return NCAN.get('/admin/self-links').then(function (d) {
      var list = $('self-links-list');
      list.textContent = '';
      var links = (d && d.links) || [];
      $('self-links').hidden = !links.length;
      links.forEach(function (l) {
        var li = el('li', 'users-row');
        li.appendChild(el('strong', null, l.email));
        var bits = ['says they’re ' + (l.name || 'athlete ' + l.athlete) + (l.age != null ? ' (' + l.age + ')' : '')];
        if (WHY[l.why]) { bits.push(WHY[l.why]); }
        if (l.saved_name) { bits.push('their name: ' + l.saved_name); }
        li.appendChild(el('span', 'access-how', bits.join(' · ')));
        var b = el('button', 'btn btn--ghost btn--sm', 'Clear: they’re family');
        b.type = 'button';
        b.addEventListener('click', function () {
          b.disabled = true;
          $('self-links-status').textContent = 'Saving…';
          NCAN.send('/admin/self-links/clear', { email: l.email, athlete: l.athlete }).then(function (r) {
            if (r.status === 200) {
              $('self-links-status').textContent = l.email + ' is now family of ' + (l.name || 'that athlete') + '.' +
                (r.body && r.body.name_cleared ? ' Their saved name was the athlete’s, so it’s cleared: they’ll be asked for theirs.' : '');
              selfLinks();
              load();
            } else { $('self-links-status').textContent = why(r); b.disabled = false; }
          }, function (e) { $('self-links-status').textContent = e.message; b.disabled = false; });
        });
        li.appendChild(b);
        list.appendChild(li);
      });
    }, function () { $('self-links').hidden = true; });
  }

  function load() {
    return NCAN.get('/admin/staff').then(function (data) {
      $('admin-status').hidden = true;
      $('users').hidden = false;
      $('families').hidden = false;
      show(data);
    }, function (err) { $('admin-status').textContent = err.message || 'Sorry, this page could not be loaded.'; });
  }

  function start() {
    load();
    selfLinks();
    $('user-add').addEventListener('submit', function (e) {
      e.preventDefault();
      var email = $('user-email').value.trim();
      var role = $('user-role').value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say('Enter their email address.'); return; }
      $('user-give').disabled = true;
      say('Saving…');
      NCAN.send('/admin/staff', { email: email, role: role, tell: $('user-tell').checked }).then(function (r) {
        if (r.status === 200 || r.status === 201) {
          var b = r.body || {};
          say(b.unchanged ? email + ' is already ' + an(role) + '.'
            : email + ' is now ' + an(role) + (b.was ? ' (was ' + NAMES[b.was].toLowerCase() + ')' : '') + '.' +
              (b.told ? ' We’ve emailed them.' : ''));
          $('user-email').value = '';
          load();
        } else { say(why(r)); }
      }, function (err) { say(err.message); })
        .then(function () { $('user-give').disabled = false; });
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
