/*
  athlete-name.js - an athlete's preferred name (issue #287), on their Page settings
  (#ath-name): the name the site shows for them everywhere, in place of the name
  from the results ("Sam Brown" rather than "Samuel Brown", or a name they now go by).

  The club's API (GET/POST /v1/athletes/<address>/preferred-name) answers only the
  people who may change it: the athlete (linked to their page, having said "this is
  me" on Your profile), a family member who manages the page (a GameDay contact, or
  someone one added), and admins. Anyone else gets no answer, and the section stays
  hidden. A change shows once the club's results are next put together, which the
  change starts (a few minutes). The page's address follows the new name; old links
  still work.

  Admins also see who made each recent change, and can undo the latest.

  The words are kept apart from the page so the Node tests can check them
  (tests/js/athlete-name.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANAthleteName = api; }
}(this, function () {
  'use strict';

  var MAX = 60;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WHO = { athlete: 'the athlete', family: 'a family member', admin: 'a club administrator' };
  // letters (any language), spaces, hyphens, apostrophes and full stops, as the API takes
  var ALLOWED = /^[\p{L}\p{M}]+(?:[ '’.\-]+[\p{L}\p{M}]*)*$/u;

  // the name as typed, tidied ('' goes back to the results name), or an error to show
  function check(text) {
    var name = String(text || '').replace(/\s+/g, ' ').trim();
    if (!name) { return { name: '' }; }
    if (name.length > MAX) { return { error: 'A preferred name is up to ' + MAX + ' characters.' }; }
    if (!ALLOWED.test(name)) { return { error: 'A preferred name is letters, spaces, hyphens and apostrophes.' }; }
    return { name: name };
  }

  // '2026-12-03 14:05' -> '3 Dec 2026'
  function day(at) {
    var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(at || '');
    return m ? +m[3] + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }

  // "Changed by a family member on 3 Dec 2026." (an admin is told who, by email)
  function lastLine(last) {
    if (!last) { return ''; }
    var who = last.by ? last.by + ' (' + (WHO[last.as] || last.as) + ')' : (WHO[last.as] || 'someone');
    return 'Changed by ' + who + (last.at ? ' on ' + day(last.at) : '') + '.';
  }

  // what's shown now, and what will be, in words
  function state(d) {
    if (d.waiting) {
      var next = d.name || d.results_name;
      return 'Saved. The site will show ' + next + ' in place of ' + d.shown +
        ' in a few minutes, once the club’s results are next put together.';
    }
    return d.name ? 'The site shows ' + d.name + '.' : 'The site shows the name from the results.';
  }

  // one change in the admins' list: "3 Dec 2026 · Jo (a family member): Sammy Brown → Sam Brown"
  function changeLine(h) {
    var from = h.from || 'the results name', to = h.to || 'the results name';
    return day(h.at) + ' · ' + (h.by || '') + ' (' + (WHO[h.as] || h.as) + ')' + (h.undo ? ', undone' : '') +
      ': ' + from + ' → ' + to;
  }

  // ------------------------------------------------------------ the page

  function settings(slug, name) {
    var doc = typeof document === 'object' ? document : null;
    var box = doc && doc.getElementById('ath-name');
    if (!box || !window.NCAN) { return Promise.resolve(false); }
    var $ = function (x) { return doc.getElementById(x); };
    var el = function (tag, cls, text) {
      var e = doc.createElement(tag);
      if (cls) { e.className = cls; }
      if (text !== undefined) { e.textContent = text; }
      return e;
    };
    var base = '/athletes/' + encodeURIComponent(slug) + '/preferred-name';
    var said = function (w) { $('name-said').textContent = w || ''; };
    var why = function (r) { return (r.body && r.body.error) || 'Sorry, that didn’t work (' + r.status + ').'; };
    var input = $('name-input');
    var form = $('name-form');

    function busy(on) {
      Array.prototype.forEach.call(box.querySelectorAll('button, input'), function (b) { b.disabled = on; });
    }

    function draw(d) {
      box.hidden = false;
      input.maxLength = d.max_length || MAX;
      input.value = d.name || '';
      input.placeholder = d.results_name || name || '';
      var from = $('name-from');
      from.textContent = '';
      if (d.results_name) {
        from.appendChild(doc.createTextNode('From the results: '));
        from.appendChild(el('strong', null, d.results_name));
        from.appendChild(doc.createTextNode('. Only the athlete, the family members who manage this page and ' +
          'club administrators see this line.'));
      }
      $('name-now').textContent = state(d) + (d.last ? ' ' + lastLine(d.last) : '');
      var admin = $('name-admin');
      admin.textContent = '';
      admin.hidden = !d.history;
      if (d.history && d.history.length) {
        admin.appendChild(el('h3', 'ath-sub__title ath-sub__title--plain', 'Recent changes (for club administrators)'));
        var ul = el('ul', 'review-list');
        d.history.forEach(function (h) { ul.appendChild(el('li', 'review-item', changeLine(h))); });
        admin.appendChild(ul);
        var undo = el('button', 'btn btn--ghost btn--sm', 'Undo the latest change');
        undo.type = 'button';
        undo.addEventListener('click', function () {
          NCANUI.ask({ title: 'Undo the latest change to this athlete’s preferred name?', ok: 'Undo' }).then(function (ok) {
            if (!ok) { return; }
            busy(true);
            NCAN.send(base + '/undo', {}).then(function (r) {
              if (r.status === 200) { draw(r.body); said('Undone.'); } else { said(why(r)); }
            }, function (e) { said(e.message); }).then(function () { busy(false); });
          });
        });
        admin.appendChild(undo);
      }
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var c = check(input.value);
      if (c.error) { said(c.error); return; }
      busy(true);
      said('Saving…');
      NCAN.send(base, { name: c.name }).then(function (r) {
        if (r.status === 200) {
          draw(r.body);
          said(r.body.collect === null ? 'No change.' : '');
        } else { said(why(r)); }
      }, function (err) { said(err.message); }).then(function () { busy(false); });
    });

    return NCAN.get(base).then(function (d) { draw(d); return true; },
                               function () { box.hidden = true; return false; });
  }

  return { check: check, day: day, lastLine: lastLine, state: state, changeLine: changeLine, settings: settings, MAX: MAX };
}));
