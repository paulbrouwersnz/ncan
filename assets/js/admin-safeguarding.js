/*
  admin-safeguarding.js - /admin/safeguarding/ (the committee and admins): who the
  club's safeguarding contacts are, and the label shown beside each name in
  Safeguarding reporting (the app, and team chat on the website).

    GET  /v1/admin/safeguarding          {contacts: [{email, name, label, role, added, by}],
                                          candidates: [{email, name, role}], chosen,
                                          default_label, label_max}
    POST /v1/admin/safeguarding          {email, label}: add, or change a label
    POST /v1/admin/safeguarding/remove   {email}: never the last one

  Until the list is first changed it is every committee member and admin (chosen:
  false). Only people with a staff role count; roles are given on User management.
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };
  var NAMES = { admin: 'Admin', committee: 'Committee', coach: 'Coach' };
  var state = null;

  function el(tag, cls, words) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (words != null) { e.textContent = words; }
    return e;
  }
  function say(words) { $('sg-status').textContent = words || ''; }
  function why(r) { return (r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').'; }
  function busy(li, on) {
    Array.prototype.forEach.call(li.querySelectorAll('button, input'), function (b) { b.disabled = on; });
  }
  function slug(email) { return email.replace(/[^a-z0-9]/gi, '-'); }

  function send(path, body, li, done) {
    if (li) { busy(li, true); }
    say('Saving…');
    return NCAN.send(path, body).then(function (r) {
      if (r.status === 200 || r.status === 201) { show(r.body); say(done); }
      else { say(why(r)); if (li) { busy(li, false); } }
    }, function (e) { say(e.message); if (li) { busy(li, false); } });
  }

  function row(p) {
    var li = el('li', 'users-row sg-row');
    var who = el('div', 'users-who');
    var head = el('p', 'users-name');
    head.appendChild(el('strong', null, p.name || p.email));
    who.appendChild(head);
    var bits = [];
    if (p.name) { bits.push(p.email); }
    bits.push(p.role ? NAMES[p.role] : 'no role now, so not listed');
    who.appendChild(el('span', 'access-how', bits.join(' · ')));
    li.appendChild(who);

    var form = el('form', 'sg-label');
    form.noValidate = true;
    var label = el('label', 'visually-hidden', 'Label for ' + p.email);
    var input = el('input');
    input.type = 'text';
    input.maxLength = state.label_max || 40;
    input.id = 'sg-label-' + slug(p.email);
    input.value = p.label;
    label.htmlFor = input.id;
    var save = el('button', 'btn btn--ghost btn--sm', 'Save');
    save.type = 'submit';
    save.hidden = true;
    input.addEventListener('input', function () { save.hidden = input.value.trim() === p.label; });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      send('/admin/safeguarding', { email: p.email, label: input.value.trim() }, li,
        'Saved the label for ' + (p.name || p.email) + '.');
    });
    [label, input, save].forEach(function (x) { form.appendChild(x); });
    li.appendChild(form);

    var remove = el('button', 'btn btn--ghost btn--sm users-remove', 'Remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + p.email + ' as a safeguarding contact');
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
      send('/admin/safeguarding/remove', { email: p.email }, li,
        (p.name || p.email) + ' is no longer a safeguarding contact.');
    });
    li.appendChild(remove);
    return li;
  }

  function show(s) {
    state = s;
    $('sg-roles-note').hidden = !!s.chosen;
    var ul = $('sg-list');
    ul.textContent = '';
    if (!s.contacts.length) { ul.appendChild(el('li', null, 'Nobody yet.')); }
    s.contacts.forEach(function (p) { ul.appendChild(row(p)); });
    var pick = $('sg-who');
    pick.textContent = '';
    if (!s.candidates.length) {
      var none = el('option', null, 'Everyone with a role is a contact already');
      none.value = '';
      pick.appendChild(none);
    }
    s.candidates.forEach(function (c) {
      var o = el('option', null, (c.name ? c.name + ' (' + c.email + ')' : c.email) + ' · ' + NAMES[c.role]);
      o.value = c.email;
      pick.appendChild(o);
    });
    $('sg-give').disabled = !s.candidates.length;
  }

  function start() {
    NCAN.get('/admin/safeguarding').then(function (s) {
      $('admin-status').hidden = true;
      $('sg').hidden = false;
      $('sg-label').value = s.default_label || 'Committee member';
      show(s);
    }, function (err) { $('admin-status').textContent = err.message || 'Sorry, this page could not be loaded.'; });
    $('sg-add').addEventListener('submit', function (e) {
      e.preventDefault();
      var email = $('sg-who').value;
      if (!email) { return; }
      $('sg-give').disabled = true;
      send('/admin/safeguarding', { email: email, label: $('sg-label').value.trim() }, null,
        'Added ' + email + ' as a safeguarding contact.').then(function () {
        $('sg-label').value = (state && state.default_label) || 'Committee member';
      });
    });
  }

  NCAN.me().then(function (who) {
    NCAN.account($('account'), who);
    if (!who) {
      $('admin-status').textContent = '';
      $('admin-signin').hidden = false;
      NCAN.signIn($('admin-signin'), 'This page is for the club committee. Sign in with your email address.');
      return;
    }
    if (!NCAN.atLeast(who, 'committee')) {
      $('admin-status').textContent = 'This page is for the club committee and administrators.';
      return;
    }
    start();
  }, function () { $('admin-status').textContent = 'The club’s results service could not be reached.'; });
}());
