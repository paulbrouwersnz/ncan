/*
  admin-web-chat.js - Team chat on the website (/admin/web-chat/), for administrators:
  who sees the team chat at /chat/ while it's tried out. One switch each for
  administrators, the committee, coaches, and athletes and families, saved as soon
  as it's changed (GET/POST /v1/admin/web-chat, ncan-api's webchat.py).
*/
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined) { e.textContent = text; }
    return e;
  }

  var ORDER = ['admin', 'committee', 'coach', 'family'];
  var WHO = {
    admin: 'Administrators',
    committee: 'Committee',
    coach: 'Coaches',
    family: 'Athletes and families'
  };

  function render(s) {
    var ul = $('web-chat-roles');
    ul.textContent = '';
    ORDER.forEach(function (g) {
      var li = el('li', 'web-chat-role');
      var label = el('label', 'web-chat-role__label');
      var box = el('input');
      box.type = 'checkbox';
      box.checked = !!s.roles[g];
      box.setAttribute('role', 'switch');
      box.addEventListener('change', function () { save(g, box); });
      label.appendChild(box);
      label.appendChild(el('strong', null, (s.groups && s.groups[g]) || WHO[g]));
      li.appendChild(label);
      li.appendChild(el('span', 'access-how', box.checked ? 'Sees the chat' : 'Doesn’t see it'));
      ul.appendChild(li);
    });
    var said = s.by ? 'Last changed by ' + s.by + ', ' + s.at + '.' : 'Administrators only, to begin with.';
    $('web-chat-said').textContent = said;
  }

  function save(group, box) {
    var roles = {};
    roles[group] = box.checked;
    box.disabled = true;
    NCAN.send('/admin/web-chat', { roles: roles }).then(function (r) {
      if (r.status !== 200) {
        box.checked = !box.checked;
        box.disabled = false;
        $('web-chat-said').textContent = (r.body && r.body.error) || 'Sorry, that wasn’t saved.';
        return;
      }
      render(r.body);
      $('web-chat-said').textContent = WHO[group] + (roles[group] ? ' now see the team chat.' : ' no longer see the team chat.');
    }, function (err) {
      box.checked = !box.checked;
      box.disabled = false;
      $('web-chat-said').textContent = err.message;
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
    NCAN.get('/admin/web-chat').then(function (s) {
      $('admin-status').hidden = true;
      $('web-chat').hidden = false;
      render(s);
    }, function (err) {
      $('admin-status').textContent = err.message || 'Sorry, this page could not be loaded.';
    });
  }, function () { $('admin-status').textContent = 'The club’s results service could not be reached.'; });
}());
