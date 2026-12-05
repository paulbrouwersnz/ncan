/*
  admin-settings.js - Settings (/admin/settings/), for administrators: the club's
  settings that are managed on the website (GET/POST /v1/admin/settings, ncan-api's
  settings.py). Each is saved as soon as it's changed and applies straight away.

  A setting the server's .env file sets is shown, but can't be changed here: the
  page says so. The settings kept only in .env (the mail server, the site's
  addresses) are listed read-only, the mail password only as set or not. Every
  change is listed under Changes, newest first, with who made it.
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

  var PAGES = { 'junior-athletics': 'Junior Athletics training plans', calendar: 'Calendar', records: 'Club records' };

  function hourName(h) {
    h = Number(h);
    if (h === 0 || h === 24) { return 'midnight'; }
    if (h === 12) { return 'noon'; }
    return (h % 12) + (h < 12 ? ' am' : ' pm');
  }

  function shown(s, value) {
    if (s.kind === 'bool') { return value ? 'On' : 'Off'; }
    if (s.kind === 'pages') {
      return value && value.length ? value.map(function (p) { return PAGES[p] || p; }).join(', ') : 'None';
    }
    if (s.kind === 'quiet') {
      if (value === 'off') { return 'Off'; }
      var m = /^(\d+)-(\d+)$/.exec(value || '');
      return m ? hourName(m[1]) + ' to ' + hourName(m[2]) : String(value);
    }
    if (s.kind === 'number' && s.unit) { return value + ' ' + (Number(value) === 1 ? s.unit.replace(/s$/, '') : s.unit); }
    return String(value);
  }

  var keys = {};

  function lockedNote(s) {
    return 'Set on the server in .env (' + s.env + '), so it can’t be changed here. ' +
      'Whoever looks after the server can remove that line to manage it here.';
  }

  function switchBox(on, disabled, onChange) {
    var box = el('input');
    box.type = 'checkbox';
    box.checked = !!on;
    box.disabled = !!disabled;
    box.setAttribute('role', 'switch');
    box.addEventListener('change', function () { onChange(box); });
    return box;
  }

  function hourSelect(value, disabled) {
    var sel = el('select');
    for (var h = 0; h <= 23; h++) {
      var o = el('option', null, hourName(h));
      o.value = String(h);
      sel.appendChild(o);
    }
    sel.value = String(value);
    sel.disabled = !!disabled;
    return sel;
  }

  function row(s) {
    var li = el('li', 'settings-item');
    li.setAttribute('data-key', s.key);
    var head = el('div', 'settings-item__head');
    head.appendChild(el('strong', null, s.label));
    head.appendChild(el('span', 'access-how', shown(s, s.value) +
      (s.source === 'default' ? ' (the default)' : s.source === 'env' ? ' (set on the server)' : '')));
    li.appendChild(head);
    li.appendChild(el('p', 'settings-item__help', s.help));
    var ctl = el('div', 'settings-item__control');
    li.appendChild(ctl);
    var said = el('p', 'access-status');
    said.setAttribute('role', 'status');

    if (s.kind === 'bool') {
      var label = el('label', 'web-chat-role__label');
      label.appendChild(switchBox(s.value, s.locked, function (box) {
        save(s, box.checked, said, function () { box.checked = !box.checked; });
      }));
      label.appendChild(el('span', null, s.value ? 'On' : 'Off'));
      ctl.appendChild(label);
    } else if (s.kind === 'pages') {
      (s.choices || []).forEach(function (page) {
        var label = el('label', 'web-chat-role__label');
        var on = (s.value || []).indexOf(page) >= 0;
        label.appendChild(switchBox(on, s.locked, function (box) {
          var next = (s.value || []).filter(function (p) { return p !== page; });
          if (box.checked) { next.push(page); }
          save(s, next, said, function () { box.checked = !box.checked; });
        }));
        label.appendChild(el('span', null, PAGES[page] || page));
        ctl.appendChild(label);
      });
    } else if (s.kind === 'quiet') {
      var m = /^(\d+)-(\d+)$/.exec(s.value || '') || [null, '21', '7'];
      var off = s.value === 'off';
      var offLabel = el('label', 'web-chat-role__label');
      var start = hourSelect(m[1], s.locked || off);
      var end = hourSelect(m[2] % 24, s.locked || off);
      var offBox = switchBox(off, s.locked, function (box) {
        start.disabled = end.disabled = box.checked;
        save(s, box.checked ? 'off' : start.value + '-' + end.value, said, function () { box.checked = !box.checked; });
      });
      offLabel.appendChild(offBox);
      offLabel.appendChild(el('span', null, 'No quiet hours'));
      var hours = el('p', 'settings-hours');
      hours.appendChild(document.createTextNode('From '));
      hours.appendChild(start);
      hours.appendChild(document.createTextNode(' to '));
      hours.appendChild(end);
      var change = function () { save(s, start.value + '-' + end.value, said); };
      start.addEventListener('change', change);
      end.addEventListener('change', change);
      ctl.appendChild(hours);
      ctl.appendChild(offLabel);
    } else if (s.kind === 'number') {
      var wrap = el('p', 'settings-hours');
      var input = el('input');
      input.type = 'number';
      input.min = String(s.lowest);
      input.max = String(s.highest);
      input.step = '1';
      input.value = String(s.value);
      input.disabled = !!s.locked;
      input.className = 'settings-number';
      input.setAttribute('aria-label', s.label + ' (' + s.unit + ')');
      input.addEventListener('change', function () {
        var n = Number(input.value);
        if (!(n >= s.lowest && n <= s.highest && Math.floor(n) === n)) {
          said.textContent = 'A whole number of ' + s.unit + ' from ' + s.lowest + ' to ' + s.highest + ', please.';
          input.value = String(s.value);
          return;
        }
        save(s, n, said, function () { input.value = String(s.value); });
      });
      wrap.appendChild(input);
      wrap.appendChild(document.createTextNode(' ' + s.unit + ' (' + s.lowest + ' to ' + s.highest + ')'));
      ctl.appendChild(wrap);
    }
    if (s.locked) {
      li.classList.add('settings-item--locked');
      li.appendChild(el('p', 'note settings-item__locked', lockedNote(s)));
    } else if (s.warning) {
      li.appendChild(el('p', 'note', s.warning));
    }
    li.appendChild(said);
    return li;
  }

  function render(out) {
    keys = {};
    (out.settings || []).forEach(function (s) { keys[s.key] = s; });
    var warn = $('settings-warning');
    warn.hidden = !out.warning;
    warn.textContent = out.warning || '';

    var ul = $('settings-list');
    ul.textContent = '';
    (out.settings || []).forEach(function (s) { ul.appendChild(row(s)); });

    var server = $('settings-server');
    server.textContent = '';
    (out.server || []).forEach(function (v) {
      var li = el('li', 'settings-item settings-item--server');
      var head = el('div', 'settings-item__head');
      head.appendChild(el('strong', null, v.label));
      head.appendChild(el('code', 'settings-item__env', v.env));
      li.appendChild(head);
      li.appendChild(el('span', 'access-how', v.value));
      if (v.why) { li.appendChild(el('p', 'settings-item__help', v.why)); }
      server.appendChild(li);
    });

    var log = $('settings-log');
    log.textContent = '';
    (out.log || []).slice(0, 50).forEach(function (e) {
      var s = keys[e.setting] || { label: e.setting, kind: '' };
      var li = el('li');
      li.appendChild(el('strong', null, s.label));
      li.appendChild(el('span', 'access-how', shown(s, e.from) + ' → ' + shown(s, e.to) + ', by ' + e.by + ', ' + e.at));
      log.appendChild(li);
    });
    if (!log.childNodes.length) { log.appendChild(el('li', null, 'Nothing has been changed here yet.')); }
  }

  function save(s, value, said, undo) {
    var values = {};
    values[s.key] = value;
    said.textContent = 'Saving…';
    NCAN.send('/admin/settings', { values: values }).then(function (r) {
      if (r.status !== 200) {
        if (undo) { undo(); }
        said.textContent = (r.body && r.body.error) || 'Sorry, that wasn’t saved.';
        return;
      }
      render(r.body);
      var again = document.querySelector('#settings-list [data-key="' + s.key + '"] .access-status');
      if (again) { again.textContent = 'Saved: ' + shown(keys[s.key], keys[s.key].value) + '.'; }
    }, function (err) {
      if (undo) { undo(); }
      said.textContent = err.message;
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
    NCAN.get('/admin/settings').then(function (out) {
      $('admin-status').hidden = true;
      $('settings').hidden = false;
      render(out);
    }, function (err) {
      $('admin-status').textContent = err.message || 'Sorry, this page could not be loaded.';
    });
  }, function () { $('admin-status').textContent = 'The club’s results service could not be reached.'; });
}());
