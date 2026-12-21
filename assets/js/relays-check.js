/* Relay results (/admin/relay-results/) -----------------------------------------------
   For club administrators, coaches and the committee, signed in. Each meeting's
   club relay teams, newest first, from GET /v1/relays: the result is public as
   the club's team result as soon as it's collected, and staff add the runners
   (often not known then) so each leg reaches the runner's page. Off-track relays
   can have any number of legs, and one runner can run more than one.

   POST /v1/relays/runners {team, legs, why}: legs are, in running order,
     {leg, page} | {leg, member: [name, born]} | {leg, guest: club, name} (+ split)
   POST /v1/relays/claim {team, why}: an Unattached team is the club's
   POST /v1/relays/undo {team}: put back what the team's last change replaced

   The helpers at the top have no DOM, for tests/js/relays-check.test.js. */
(function (root) {
  'use strict';

  var TRACK_LEGS = 4;

  function ordinal(n) {
    var s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  // "Boys 4x100m, Grade 11"; the division's own name when it isn't a grade
  function eventTitle(t) {
    var div = t.grade ? 'Grade ' + t.grade : (t.division || '');
    return [cap(t.gender), t.event].filter(Boolean).join(' ') + (div ? ', ' + div : '');
  }

  // "3rd of 8 · 1:00.22", or the mark alone (DNF, DQ) with no place
  function result(t) {
    var bits = [];
    if (t.place) { bits.push(ordinal(t.place) + (t.of ? ' of ' + t.of : '')); }
    if (t.mark) { bits.push(t.mark); }
    return bits.join(' · ');
  }

  // a runner's grade in the team's season (the season's first year, less the birth year)
  function gradeIn(born, season) {
    if (!born || !season) { return null; }
    return parseInt(season.slice(0, 4), 10) - born;
  }

  /* a runner's cross country and road grade (DATA.md, "Cross country, road and trail"):
     juniors in two-year grades by age on 31 December of the season's first year (under 10:
     U10; 10-11: U12 ... 18-19: U20), seniors 20-34, Masters in five-year grades (M35, M40 ...)
     by age on the day, here from the birth year alone */
  function oosGrade(born, season, date) {
    if (!born || !season) { return null; }
    var age = parseInt(season.slice(0, 4), 10) - born;
    if (age < 10) { return 'U10'; }
    if (age <= 19) { return 'U' + (age + 2 - age % 2); }
    var onDay = date ? parseInt(date.slice(0, 4), 10) - born : age;
    return onDay >= 35 ? 'M' + (Math.floor(onDay / 5) * 5) : 'Senior';
  }

  /* the grade shown beside a runner: {words, warn}. On the track the school grade, flagged
     when it isn't the race's; off the track the winter grade, never flagged (divisions
     there aren't grades) */
  function runnerGrade(born, t) {
    if (t.kind !== 'track') {
      var o = oosGrade(born, t.season, t.date);
      return o ? { pill: o, words: o, warn: false } : null;
    }
    var g = gradeIn(born, t.season);
    if (!g) { return null; }
    var off = !!(t.grade && g !== t.grade);
    return { pill: 'Gr ' + g, words: 'Grade ' + g + (off ? ': the team stays Grade ' + t.grade : ''), warn: off };
  }

  // what a member is called in the runner box, unique for the datalist
  function memberLabel(m) {
    return (m.page_name || m.name) + ', born ' + m.born;
  }

  // the members to choose from for a team: that season's, or everyone when none are
  function membersFor(members, season) {
    var those = members.filter(function (m) { return (m.seasons || []).indexOf(season) !== -1; });
    return (those.length ? those : members.slice()).sort(function (a, b) {
      return memberLabel(a).localeCompare(memberLabel(b));
    });
  }

  function findMember(value, members) {
    var v = (value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!v) { return null; }
    for (var i = 0; i < members.length; i++) {
      if (memberLabel(members[i]).toLowerCase() === v) { return members[i]; }
    }
    return null;
  }

  // how many leg boxes a team starts with: four on the track; off-track, the N of
  // "NxD", or the legs already entered when there are more
  function legCount(t) {
    var have = (t.legs || []).length;
    if (t.kind === 'track') { return TRACK_LEGS; }
    return Math.max(t.legs_expected || 0, have, 1);
  }

  // the editor's rows as the API's legs: [{kind: 'member', member} |
  // {kind: 'guest', club, name}, ...] (empty rows left out), each with its leg number
  function legsBody(rows) {
    var out = [];
    rows.forEach(function (r, i) {
      var leg = { leg: i + 1 };
      if (r.split) { leg.split = r.split; }
      if (r.kind === 'guest') {
        if (!r.club && !r.name) { return; }
        leg.guest = r.club || '';
        leg.name = r.name || '';
      } else if (r.member) {
        if (r.member.page) { leg.page = r.member.page; } else { leg.member = [r.member.name, r.member.born]; }
      } else {
        return;
      }
      out.push(leg);
    });
    return out;
  }

  // "5 club teams · 3 with runners unknown · 1 to check"
  /* Flags that only say how things stand, not that something needs checking: runners
     unknown (counted on their own), a club runner in another club's or a school's team, and a
     runner from another club in ours (each shown as a quiet pill) */
  var NOTED = { runners_unknown: 1, composite: 1, guest: 1 };
  function toCheck(t) {
    return (t.flags || []).some(function (f) { return !NOTED[f.code]; });
  }

  function meetingLine(m) {
    var ours = m.teams.filter(function (t) { return t.ours; }).length;
    var bits = [ours + ' club team' + (ours === 1 ? '' : 's')];
    var others = m.teams.length - ours;
    if (others) { bits.push(others + ' other team' + (others === 1 ? '' : 's') + ' with a club runner'); }
    if (m.unknown) { bits.push(m.unknown + ' with runners unknown'); }
    var check = m.teams.filter(function (t) {
      return toCheck(t);
    }).length;
    if (check) { bits.push(check + ' to check'); }
    return bits.join(' · ');
  }

  // the totals above the meetings: "4 meetings · 12 club teams · 3 to check"
  function foldWords(meetings) {
    var teams = 0, check = 0, unknown = 0;
    meetings.forEach(function (m) {
      teams += m.teams.filter(function (t) { return t.ours; }).length;
      unknown += m.unknown || 0;
      check += m.teams.filter(function (t) {
        return toCheck(t);
      }).length;
    });
    var bits = [meetings.length + ' meeting' + (meetings.length === 1 ? '' : 's'),
                teams + ' club team' + (teams === 1 ? '' : 's')];
    if (unknown) { bits.push(unknown + ' with runners unknown'); }
    if (check) { bits.push(check + ' to check'); }
    return bits.join(' · ');
  }

  var helpers = {
    foldWords: foldWords, toCheck: toCheck,
    ordinal: ordinal, eventTitle: eventTitle, result: result, gradeIn: gradeIn, oosGrade: oosGrade,
    runnerGrade: runnerGrade, meetingLine: meetingLine,
    memberLabel: memberLabel, membersFor: membersFor, findMember: findMember,
    legCount: legCount, legsBody: legsBody, meetingLine: meetingLine
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = helpers; return; }

  // ------------------------------------------------------------------ the page

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function shortDate(iso) {
    if (!iso) { return ''; }
    var p = iso.slice(0, 10).split('-');
    return +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
  }

  function el(tag, cls, value) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (value !== undefined && value !== null) { e.textContent = value; }
    return e;
  }
  function button(label, cls) {
    var b = el('button', 'btn btn--sm ' + (cls || 'btn--ghost'), label);
    b.type = 'button';
    return b;
  }

  var state = { meetings: [], members: [], box: null, lists: {} };
  var uid = 0;

  // one datalist per season, shared by every runner box of that season
  function datalistFor(season) {
    if (state.lists[season]) { return state.lists[season]; }
    var list = el('datalist');
    list.id = 'relay-members-' + (++uid);
    membersFor(state.members, season).forEach(function (m) {
      var o = el('option');
      o.value = memberLabel(m);
      list.appendChild(o);
    });
    state.box.appendChild(list);
    state.lists[season] = list.id;
    return list.id;
  }

  function pill(text, kind) {
    return el('span', 'relay-pill' + (kind ? ' relay-pill--' + kind : ''), text);
  }

  function flagKind(code) {
    if (code === 'runners_unknown') { return 'quiet'; }
    if (code === 'guest' || code === 'composite') { return 'quiet'; }
    return 'warn';
  }

  function legName(leg) {
    if (leg.guest) { return (leg.name || 'A runner') + ' (' + leg.guest + ')'; }
    return leg.name || 'A runner';
  }

  // the team's runners as read, with the grade beside each member
  function legList(t) {
    var ul = el('ul', 'relay-legs');
    var byPage = {};
    state.members.forEach(function (m) { if (m.page) { byPage[m.page] = m; } });
    (t.legs || []).forEach(function (leg) {
      var li = el('li');
      li.appendChild(el('span', 'relay-legs__n', 'Leg ' + leg.leg + (leg.leg_distance ? ' · ' + leg.leg_distance : '')));
      var who = el('span', 'relay-legs__who');
      if (leg.athlete) {
        var a = el('a', null, legName(leg));
        a.href = '/athlete/#/' + ((byPage[leg.athlete] || {}).slug || leg.athlete);
        who.appendChild(a);
      } else {
        who.appendChild(document.createTextNode(legName(leg)));
      }
      var m = byPage[leg.athlete] || null;
      var born = m ? m.born : (leg.member ? leg.member[1] : null);
      var g = runnerGrade(born, t);
      if (g) { who.appendChild(pill(g.pill, g.warn ? 'warn' : 'quiet')); }
      if (leg.guest) { who.appendChild(pill('guest', 'quiet')); }
      li.appendChild(who);
      li.appendChild(el('span', 'relay-legs__split', leg.split || ''));
      ul.appendChild(li);
    });
    return ul;
  }

  // the editor: one row per leg, each a member (typed, from the season's members)
  // or a runner from another club; a why; save
  function editor(t, done) {
    var form = el('form', 'relay-edit');
    var rows = el('div', 'relay-edit__rows');
    var list = datalistFor(t.season);
    var members = membersFor(state.members, t.season);
    var byPage = {};
    state.members.forEach(function (m) { if (m.page) { byPage[m.page] = m; } });

    function row(leg) {
      var li = el('li', 'relay-edit__row');
      var n = rows.children.length + 1;
      var name = el('input');
      name.type = 'text';
      name.setAttribute('list', list);
      name.autocomplete = 'off';
      name.placeholder = 'Choose a member';
      name.setAttribute('aria-label', 'Leg ' + n + ' runner');
      var other = el('label', 'relay-edit__other');
      var otherBox = el('input');
      otherBox.type = 'checkbox';
      other.appendChild(otherBox);
      other.appendChild(document.createTextNode(' From another club'));
      var club = el('input');
      club.type = 'text';
      club.placeholder = 'Their club';
      club.setAttribute('aria-label', 'Leg ' + n + ' runner’s club');
      club.hidden = true;
      var split = el('input', 'relay-edit__split');
      split.type = 'text';
      split.placeholder = 'Split (optional)';
      split.setAttribute('aria-label', 'Leg ' + n + ' split');
      split.hidden = t.kind === 'track';
      var said = el('span', 'relay-edit__grade');
      if (leg) {
        if (leg.guest) {
          otherBox.checked = true; club.hidden = false; club.value = leg.guest; name.value = leg.name || '';
        } else if (leg.athlete && byPage[leg.athlete]) {
          name.value = memberLabel(byPage[leg.athlete]);
        } else if (leg.member) {
          name.value = leg.member[0] + ', born ' + leg.member[1];
        }
        split.value = leg.split || '';
      }
      function check() {
        if (otherBox.checked) { said.textContent = ''; return; }
        var m = findMember(name.value, members) || findMember(name.value, state.members);
        var g = m && runnerGrade(m.born, t);
        said.textContent = !name.value ? '' : !m ? 'Not a member: choose from the list' : g ? g.words : '';
        said.className = 'relay-edit__grade' + (!m || (g && g.warn) ? ' is-warn' : '');
      }
      otherBox.addEventListener('change', function () {
        club.hidden = !otherBox.checked;
        name.placeholder = otherBox.checked ? 'Their name (optional)' : 'Choose a member';
        if (otherBox.checked) { name.removeAttribute('list'); } else { name.setAttribute('list', list); }
        check();
      });
      name.addEventListener('input', check);
      li.read = function () {
        if (otherBox.checked) { return { kind: 'guest', club: club.value.trim(), name: name.value.trim(), split: split.value.trim() }; }
        var m = findMember(name.value, members) || findMember(name.value, state.members);
        return { kind: 'member', member: m, typed: name.value.trim(), split: split.value.trim() };
      };
      var label = el('span', 'relay-edit__n', 'Leg ' + n + (t.kind === 'track' || !leg || !leg.leg_distance ? '' : ' · ' + leg.leg_distance));
      [label, name, club, other, split, said].forEach(function (x) { li.appendChild(x); });
      rows.appendChild(li);
      check();
    }

    var legs = (t.legs || []).slice().sort(function (a, b) { return a.leg - b.leg; });
    var count = legCount(t);
    for (var i = 0; i < count; i++) {
      row(legs.filter(function (l) { return l.leg === i + 1; })[0] || null);
    }
    form.appendChild(rows);
    var btns = el('div', 'relay-edit__btns');
    if (t.kind !== 'track') {
      var more = button('Add a leg');
      more.addEventListener('click', function () { row(null); });
      btns.appendChild(more);
    }
    var whyField = el('p', 'field field--grow');
    var whyLabel = el('label', null, 'Where the runners are from');
    var why = el('input');
    why.type = 'text';
    why.maxLength = 200;
    why.placeholder = 'e.g. from the team sheet';
    why.id = 'relay-why-' + (++uid);
    whyLabel.htmlFor = why.id;
    whyField.appendChild(whyLabel);
    whyField.appendChild(why);
    form.appendChild(whyField);
    var save = el('button', 'btn btn--sm btn--accent', 'Save runners');
    save.type = 'submit';
    var cancel = button('Cancel');
    var status = el('span', 'relay-edit__status');
    status.setAttribute('role', 'status');
    [save, cancel, status].forEach(function (x) { btns.appendChild(x); });
    form.appendChild(btns);
    cancel.addEventListener('click', function () { done(null); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var read = Array.prototype.map.call(rows.children, function (li) { return li.read(); });
      var bad = read.filter(function (r) { return r.kind === 'member' && r.typed && !r.member; })[0];
      if (bad) { status.textContent = bad.typed + ' is not on the members list: choose from the list.'; return; }
      var body = legsBody(read);
      if (!body.length) { status.textContent = 'Add at least one runner.'; return; }
      if (!why.value.trim()) { status.textContent = 'Say where the runners are from.'; why.focus(); return; }
      save.disabled = true;
      status.textContent = 'Saving…';
      NCAN.send('/relays/runners', { team: t.id, legs: body, why: why.value.trim() }).then(function (r) {
        save.disabled = false;
        if (r.status !== 200) { status.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.'; return; }
        done(r.body.team);
      }, function (err) { save.disabled = false; status.textContent = err.message; });
    });
    return form;
  }

  function teamCard(t, m) {
    var card = el('div', 'relay-team');
    function draw() {
      card.textContent = '';
      var top = el('div', 'relay-team__top');
      top.appendChild(el('span', 'relay-team__ev', eventTitle(t)));
      top.appendChild(pill(t.team_name || 'Team', t.ours ? 'team' : 'quiet'));
      top.appendChild(el('span', 'relay-team__res', result(t)));
      card.appendChild(top);
      if ((t.legs || []).length && t.status !== 'unknown') { card.appendChild(legList(t)); }
      var flags = el('div', 'relay-team__flags');
      if (t.status === 'confirmed' || t.status === 'changed') {
        flags.appendChild(pill('Runners added' + (t.confirmed_by ? ' · ' + t.confirmed_by.split('@')[0] : '') +
          (t.confirmed_at ? ', ' + shortDate(t.confirmed_at) : ''), 'ok'));
      } else if (t.status === 'listed') {
        flags.appendChild(pill('Runners from AthleticLIVE', 'quiet'));
      }
      if (t.claimed) { flags.appendChild(pill('Claimed: was Unattached', 'quiet')); }
      (t.flags || []).forEach(function (f) { flags.appendChild(pill(f.text, flagKind(f.code))); });
      if (flags.children.length) { card.appendChild(flags); }
      var btns = el('div', 'relay-team__btns');
      var edit = button(t.status === 'unknown' ? 'Add runners' : 'Change runners',
        t.status === 'unknown' ? 'btn--accent' : 'btn--ghost');
      edit.addEventListener('click', function () {
        btns.hidden = true;
        card.appendChild(editor(t, function (saved) {
          if (saved) { replace(m, saved); t = keep(t, saved); }
          draw();
        }));
      });
      btns.appendChild(edit);
      if (t.status === 'confirmed' || t.status === 'changed' || t.claimed) {
        var undo = button('Undo the last change');
        var said = el('span', 'relay-edit__status');
        said.setAttribute('role', 'status');
        undo.addEventListener('click', function () {
          undo.disabled = true;
          said.textContent = 'Undoing…';
          NCAN.send('/relays/undo', { team: t.id }).then(function (r) {
            undo.disabled = false;
            if (r.status !== 200) { said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.'; return; }
            t = keep(t, r.body.team);
            draw();
          }, function (err) { undo.disabled = false; said.textContent = err.message; });
        });
        btns.appendChild(undo);
        btns.appendChild(said);
      }
      card.appendChild(btns);
    }
    draw();
    return card;
  }

  // a saved team keeps what the review added (flags, legs expected) until the page reloads
  function keep(old, saved) {
    var t = Object.assign({}, old, saved);
    t.flags = (old.flags || []).filter(function (f) {
      return saved.status === 'unknown' ? f.code === 'runners_unknown' : f.code !== 'runners_unknown';
    });
    return t;
  }
  function replace(m, saved) {
    m.teams = m.teams.map(function (x) { return x.id === saved.id ? keep(x, saved) : x; });
  }

  // the other teams in the club's races: a club runner can be added to one (a
  // composite team), and an Unattached team claimed as the club's
  function othersBlock(m) {
    var unat = m.others.filter(function (t) { return t.composition === 'unattached'; });
    var box = el('details', 'relay-others');
    box.appendChild(el('summary', null, 'Other teams in these races (' + m.others.length + ')' +
      (unat.length ? ', ' + unat.length + ' Unattached' : '')));
    box.appendChild(el('p', 'src-xlinks__hint',
      'If a club runner ran in one of these, add them so their leg reaches their page (a team of ours ' +
      'and other clubs’ runners is not the club’s). An Unattached team whose runners were all ours can be claimed as the club’s.'));
    var ul = el('ul', 'relay-others__list');
    m.others.slice().sort(function (a, b) {
      return (b.composition === 'unattached') - (a.composition === 'unattached') ||
        eventTitle(a).localeCompare(eventTitle(b)) || (a.place || 99) - (b.place || 99);
    }).forEach(function (o) {
      var li = el('li', 'relay-others__row');
      li.appendChild(el('span', 'relay-others__what', eventTitle(o) + ': ' + (o.team_name || 'Unattached') +
        (result(o) ? ' · ' + result(o) : '')));
      var add = button('Add a club runner');
      var said = el('span', 'relay-edit__status');
      said.setAttribute('role', 'status');
      add.addEventListener('click', function () {
        var t = Object.assign({ legs: [], flags: [], season: m.season, legs_expected: o.kind === 'track' ? 4 : 0 }, o);
        li.appendChild(editor(t, function (saved) {
          if (saved) { moveIn(m, o, saved); } else { draw(m); }
        }));
        add.hidden = true;
      });
      li.appendChild(add);
      if (o.composition === 'unattached') {
        var claim = button('Claim as the club’s');
        claim.addEventListener('click', function () { claimForm(li, o, m, claim, said); });
        li.appendChild(claim);
      }
      li.appendChild(said);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  function claimForm(li, o, m, claim, said) {
    claim.hidden = true;
    var form = el('form', 'relay-claim');
    var why = el('input');
    why.type = 'text';
    why.maxLength = 200;
    why.placeholder = 'Why: e.g. all four are our members';
    why.setAttribute('aria-label', 'Why this team is the club’s');
    var go = el('button', 'btn btn--sm btn--accent', 'Claim');
    go.type = 'submit';
    var cancel = button('Cancel');
    cancel.addEventListener('click', function () { form.remove(); claim.hidden = false; said.textContent = ''; });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!why.value.trim()) { said.textContent = 'Say why, in a few words.'; why.focus(); return; }
      go.disabled = true;
      said.textContent = 'Claiming…';
      NCAN.send('/relays/claim', { team: o.id, why: why.value.trim() }).then(function (r) {
        go.disabled = false;
        if (r.status !== 200) { said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.'; return; }
        moveIn(m, o, r.body.team);
      }, function (err) { go.disabled = false; said.textContent = err.message; });
    });
    [why, go, cancel].forEach(function (x) { form.appendChild(x); });
    li.appendChild(form);
  }

  // a team from "other teams" now has a club runner, or is the club's: it joins the meeting's teams
  function moveIn(m, o, saved) {
    m.others = m.others.filter(function (x) { return x.id !== o.id; });
    var t = Object.assign({ flags: [] }, saved);
    if (t.status === 'unknown' && t.ours) { t.flags = [{ code: 'runners_unknown', text: 'Runners unknown' }]; }
    m.teams.push(t);
    draw(m);
  }

  var blocks = {};
  function draw(m) {
    var key = m.meeting + '|' + m.date;
    var sec = blocks[key];
    sec.textContent = '';
    var sum = el('summary', 'relay-meeting__sum');
    sec.appendChild(sum);
    var h = el('h3', 'relay-meeting__title');
    var a = el('a', null, m.meeting);
    a.href = m.link;
    a.rel = 'noopener';
    h.appendChild(a);
    h.appendChild(document.createTextNode(' · ' + shortDate(m.date)));
    sum.appendChild(h);
    sum.appendChild(el('p', 'relay-meeting__line', meetingLine(m)));
    m.teams.slice().sort(function (x, y) {
      return eventTitle(x).localeCompare(eventTitle(y)) || (x.team_name || '').localeCompare(y.team_name || '');
    }).forEach(function (t) { sec.appendChild(teamCard(t, m)); });
    if (m.others.length) { sec.appendChild(othersBlock(m)); }
  }

  // GET /v1/relays and draw, with the totals above (#relays-n), or a line saying there are none
  function start(section, out) {
    state.box = out;
    return NCAN.get('/relays').then(function (json) {
      state.meetings = json.meetings || [];
      state.members = json.members || [];
      out.textContent = '';
      state.lists = {};
      blocks = {};
      state.meetings.forEach(function (m) {
        var sec = el('details', 'relay-meeting');     // closed until opened
        blocks[m.meeting + '|' + m.date] = sec;
        out.appendChild(sec);
        draw(m);
      });
      section.hidden = false;
      var n = document.getElementById('relays-n');
      if (n) { n.textContent = state.meetings.length ? foldWords(state.meetings) : 'No club relay teams have been collected yet.'; }
      return state.meetings.length;
    });
  }

  root.RelaysCheck = { start: start };
})(this);
