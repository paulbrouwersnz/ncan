/*
  team-people.js - who's on a team (/chat/#/team/12), athletes apart from their
  parents and guardians, as in the app's team screen. Pointing at someone (or
  tapping, or Enter on a row) shows their family:

    an athlete            -> their parents and guardians, and their brothers and
                             sisters on the team (athletes who share a parent or
                             guardian with them)
    a parent or guardian  -> their athletes, and the other parents and guardians
                             of those athletes

  The rest of the list fades back, the linked rows are marked ("Parent or
  guardian", "Sibling", "Their athlete", "Same family"), and the row itself says
  who they are linked to, so it reads the same on a phone, where the other column
  is further down the page, and to a screen reader (the line is aria-live).
  A tap keeps it showing until another tap, Escape, or a tap outside the list;
  pointing with a mouse shows it while the mouse is there.

  It works only from GET /v1/teams/{id}: athletes [{athlete, name, ...}] and
  guardians [{name, of: [athlete ids]}], so a family is the family as this team
  sees it (a brother on another team isn't listed).

  NCANTeamPeople:
    links(d)                -> {athletes: [{guardians: [i], siblings: [i]}],
                                guardians: [{athletes: [i], partners: [i]}]}, by
                                index into d.athletes and d.guardians
    related(links, kind, i) -> {athletes: {i: 'self'|'sibling'|'theirs'},
                                guardians: {i: 'self'|'guardian'|'partner'}}: who
                                to mark when row i of 'athlete' or 'guardian' is shown
    summary(d, links, kind, i)
                            -> the words under the row: "Parents and guardians:
                               Polly Parent, Pat Parent. Sibling: Amy B."
    ofNames(d, g)           -> a guardian's athletes by name ("Sam B. and Amy B."),
                               not the ids the API sends
    render(doc, d, opts)    -> the card's lists. opts: avatar(name, photo, size),
                               athlete(li, a) (adds the name, its link and any
                               buttons to an athlete's row), note (a line under the
                               athletes' heading)

  The plain functions run in Node for tests/js/team-people.test.js.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANTeamPeople = api; }
}(this, function () {
  'use strict';

  var MARK = {
    sibling: 'Sibling', theirs: 'Their athlete', guardian: 'Parent or guardian', partner: 'Same family'
  };

  function links(d) {
    var athletes = (d.athletes || []).map(function () { return { guardians: [], siblings: [] }; });
    var guardians = (d.guardians || []).map(function () { return { athletes: [], partners: [] }; });
    var at = {};
    (d.athletes || []).forEach(function (a, i) { at[a.athlete] = i; });
    (d.guardians || []).forEach(function (g, gi) {
      [].concat(g.of || []).forEach(function (id) {
        var ai = at[id];
        if (ai === undefined) { return; }
        if (guardians[gi].athletes.indexOf(ai) < 0) { guardians[gi].athletes.push(ai); }
        if (athletes[ai].guardians.indexOf(gi) < 0) { athletes[ai].guardians.push(gi); }
      });
    });
    function add(list, x, self) { if (x !== self && list.indexOf(x) < 0) { list.push(x); } }
    athletes.forEach(function (a, ai) {
      a.guardians.forEach(function (gi) {
        guardians[gi].athletes.forEach(function (other) { add(a.siblings, other, ai); });
      });
      a.siblings.sort(function (x, y) { return x - y; });
    });
    guardians.forEach(function (g, gi) {
      g.athletes.forEach(function (ai) {
        athletes[ai].guardians.forEach(function (other) { add(g.partners, other, gi); });
      });
      g.athletes.sort(function (x, y) { return x - y; });
      g.partners.sort(function (x, y) { return x - y; });
    });
    athletes.forEach(function (a) { a.guardians.sort(function (x, y) { return x - y; }); });
    return { athletes: athletes, guardians: guardians };
  }

  function related(l, kind, i) {
    var out = { athletes: {}, guardians: {} };
    if (kind === 'athlete' && l.athletes[i]) {
      out.athletes[i] = 'self';
      l.athletes[i].siblings.forEach(function (x) { out.athletes[x] = 'sibling'; });
      l.athletes[i].guardians.forEach(function (x) { out.guardians[x] = 'guardian'; });
    } else if (kind === 'guardian' && l.guardians[i]) {
      out.guardians[i] = 'self';
      l.guardians[i].athletes.forEach(function (x) { out.athletes[x] = 'theirs'; });
      l.guardians[i].partners.forEach(function (x) { out.guardians[x] = 'partner'; });
    }
    return out;
  }

  function and(names) {
    if (names.length < 2) { return names.join(''); }
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  function stop(text) { return /[.!?]$/.test(text) ? text : text + '.'; }   // "Amy B." ends in one already
  function named(list, idx) { return idx.map(function (i) { return list[i].name; }); }

  function summary(d, l, kind, i) {
    var parts = [];
    if (kind === 'athlete') {
      var a = l.athletes[i];
      if (!a) { return ''; }
      if (!a.guardians.length) { return 'No parent or guardian on the team for them yet.'; }
      parts.push(stop((a.guardians.length > 1 ? 'Parents and guardians: ' : 'Parent or guardian: ') + and(named(d.guardians, a.guardians))));
      if (a.siblings.length) { parts.push(stop((a.siblings.length > 1 ? 'Siblings: ' : 'Sibling: ') + and(named(d.athletes, a.siblings)))); }
    } else {
      var g = l.guardians[i];
      if (!g) { return ''; }
      parts.push(stop((g.athletes.length > 1 ? 'Their athletes: ' : 'Their athlete: ') + and(named(d.athletes, g.athletes))));
      if (g.partners.length) {
        parts.push(stop((g.partners.length > 1 ? 'Other parents and guardians: ' : 'Other parent or guardian: ') +
          and(named(d.guardians, g.partners))));
      }
    }
    return parts.join(' ');
  }

  function ofNames(d, g) {
    var by = {};
    (d.athletes || []).forEach(function (a) { by[a.athlete] = a.name; });
    return and([].concat(g.of || []).map(function (id) { return by[id]; }).filter(Boolean));
  }

  /* The lists ------------------------------------------------------------- */

  function render(doc, d, opts) {
    opts = opts || {};
    var l = links(d);
    var athletes = d.athletes || [], guardians = d.guardians || [];
    var family = guardians.length > 0 && athletes.length > 0;
    function el(tag, cls, text) {
      var e = doc.createElement(tag);
      if (cls) { e.className = cls; }
      if (text !== undefined && text !== null) { e.textContent = text; }
      return e;
    }
    var box = el('div', 'team-people' + (family ? ' team-people--family' : ''));
    if (family) {
      box.appendChild(el('p', 'note team-people__hint',
        'Point at or tap an athlete to see their parents, guardians and siblings, or a parent or guardian to see their family.'));
    }
    var cols = el('div', 'team-people__cols');
    box.appendChild(cols);
    var rows = { athlete: [], guardian: [] };
    var said = [];          // each row's line of who they're linked to

    function row(kind, i, x, fill) {
      var li = el('li', 'team-people__row');
      li.dataset.kind = kind;
      li.dataset.i = String(i);
      fill(li);
      if (family) {
        li.tabIndex = 0;
        var mark = el('span', 'team-people__mark');
        mark.hidden = true;
        li.appendChild(mark);
        var line = el('p', 'team-people__links');
        line.id = 'team-people-' + kind + '-' + i;
        line.setAttribute('aria-live', 'polite');
        line.hidden = true;
        li.appendChild(line);
        li.setAttribute('aria-describedby', line.id);
        said.push(line);
      }
      rows[kind].push(li);
      return li;
    }

    if (athletes.length) {
      var ac = el('section', 'team-people__col');
      ac.appendChild(el('h3', null, 'Athletes (' + athletes.length + ')'));
      if (opts.note) { ac.appendChild(el('p', 'note', opts.note)); }
      var aul = el('ul', 'chat-rows team-people__list');
      athletes.forEach(function (a, i) {
        aul.appendChild(row('athlete', i, a, function (li) {
          if (opts.avatar) { li.appendChild(opts.avatar(a.name, a.photo, 36)); }
          if (opts.athlete) { opts.athlete(li, a); } else { li.appendChild(el('span', null, a.name)); }
          if (d.kind === 'children' && family && !l.athletes[i].guardians.length) {
            li.appendChild(el('span', 'chat-rows__sub', 'No parent or guardian on the team yet'));
          }
        }));
      });
      ac.appendChild(aul);
      cols.appendChild(ac);
    }
    if (guardians.length) {
      var gc = el('section', 'team-people__col');
      gc.appendChild(el('h3', null, 'Parents and guardians (' + guardians.length + ')'));
      var gul = el('ul', 'chat-rows team-people__list');
      guardians.forEach(function (g, i) {
        gul.appendChild(row('guardian', i, g, function (li) {
          if (opts.avatar) { li.appendChild(opts.avatar(g.name, g.photo, 32)); }
          li.appendChild(el('span', null, g.name));
          var of = ofNames(d, g);
          li.appendChild(el('span', 'chat-rows__sub', of ? 'of ' + of : 'Parent or guardian'));
        }));
      });
      gc.appendChild(gul);
      cols.appendChild(gc);
    }

    if (!family) { return box; }

    var pinned = null, hovered = null;
    function key(r) { return r ? r.dataset.kind + r.dataset.i : ''; }
    function show() {
      var on = hovered || pinned;
      box.classList.toggle('team-people--showing', !!on);
      var marks = on ? related(l, on.dataset.kind, Number(on.dataset.i)) : null;
      ['athlete', 'guardian'].forEach(function (kind) {
        var which = marks ? marks[kind === 'athlete' ? 'athletes' : 'guardians'] : {};
        rows[kind].forEach(function (li, i) {
          var m = which[i];
          li.classList.toggle('team-people__row--self', m === 'self');
          li.classList.toggle('team-people__row--linked', !!m && m !== 'self');
          li.classList.toggle('team-people__row--pinned', li === pinned);
          var tag = li.querySelector('.team-people__mark');
          tag.textContent = m && m !== 'self' ? MARK[m] : '';
          tag.hidden = !m || m === 'self';
          var line = li.querySelector('.team-people__links');
          var text = m === 'self' ? summary(d, l, kind, i) : '';
          if (line.textContent !== text) { line.textContent = text; }
          line.hidden = !text;
        });
      });
    }
    function rowOf(e) {
      var r = e.target && e.target.closest ? e.target.closest('.team-people__row') : null;
      return r && box.contains(r) ? r : null;
    }
    function interactive(e) {
      return e.target && e.target.closest && e.target.closest('a, button, input, select, textarea');
    }
    function pin(r) {
      pinned = r && key(r) !== key(pinned) ? r : null;
      show();
    }
    box.addEventListener('pointerover', function (e) {
      if (e.pointerType !== 'mouse') { return; }   // a tap pins instead (click below)
      var r = rowOf(e);
      if (r !== hovered) { hovered = r; show(); }
    });
    box.addEventListener('pointerleave', function (e) {
      if (e.pointerType !== 'mouse') { return; }
      hovered = null;
      show();
    });
    box.addEventListener('click', function (e) {
      var r = rowOf(e);
      if (!r || interactive(e)) { return; }
      pin(r);
    });
    box.addEventListener('keydown', function (e) {
      var r = rowOf(e);
      if (e.key === 'Escape' && (pinned || hovered)) { pinned = hovered = null; show(); return; }
      if (!r || e.target !== r || (e.key !== 'Enter' && e.key !== ' ')) { return; }
      e.preventDefault();
      pin(r);
    });
    box.addEventListener('focusout', function (e) {
      if (pinned && !box.contains(e.relatedTarget) && e.relatedTarget) { pinned = null; show(); }
    });
    doc.addEventListener('click', function outside(e) {
      if (!box.isConnected) { doc.removeEventListener('click', outside); return; }   // the team was left
      if (pinned && !box.contains(e.target)) { pinned = null; show(); }
    });
    return box;
  }

  return { links: links, related: related, summary: summary, ofNames: ofNames, render: render, MARK: MARK };
}));
