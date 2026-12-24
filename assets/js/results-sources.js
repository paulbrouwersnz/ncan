// /results-sources/: every meeting collected, newest first
(function () {
  'use strict';

  /* Results sources -----------------------------------------------------
     Reads every meeting collected, newest first, from the club's API
     (GET /v1/meetings; see assets/js/ncan-account.js). For club
     administrators, coaches and the committee, signed in: the API refuses
     anyone else (401/403), and the page shows them only a sign-in form or
     why there's nothing here. The filters, the list and "Add a meeting"
     stay hidden until NCAN.me() says this is staff. */

  // Relay results has its own page now (/admin/relay-results/): an old link goes on there
  if (/^#\/?relays$/.test(location.hash)) { location.replace('/admin/relay-results/'); return; }

  var STAFF = ['admin', 'coach', 'committee'];

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var $ = function (id) { return document.getElementById(id); };
  var all = [];

  function text(tag, cls, value) {
    var el = document.createElement(tag);
    if (cls) { el.className = cls; }
    if (value !== undefined && value !== null) { el.textContent = value; }
    return el;
  }
  function longDate(iso) {
    var p = iso.split('-');
    return +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
  }
  function dates(m) {
    if (!m.first) { return 'No results read'; }
    if (m.first === m.last) { return longDate(m.first); }
    var a = m.first.split('-'), b = m.last.split('-');
    if (a[0] === b[0] && a[1] === b[1]) { return +a[2] + '–' + longDate(m.last); }
    return longDate(m.first) + ' – ' + longDate(m.last);
  }
  var n = function (v) { return v.toLocaleString('en-NZ'); };

  function filters() {
    return {
      season: $('src-season').value, type: $('src-type').value, from: $('src-from').value,
      ours: $('src-ours').checked, noplace: $('src-noplace').checked,
      needle: $('src-text').value.replace(/\s+/g, ' ').trim().toLowerCase()
    };
  }

  function matches(m, f) {
    if (f.season && m.season !== f.season) { return false; }
    if (f.type && m.type !== f.type) { return false; }
    if (f.from && m.from !== f.from) { return false; }
    if (f.ours && !m.results) { return false; }
    // meetings with results on our athletes' pages (so share cards) but no location saved
    if (f.noplace && (!m.results || m.location || m.city)) { return false; }
    if (f.needle) {
      var hay = (m.name + ' ' + (m.athletes || []).map(function (a) { return a.name; }).join(' ')).toLowerCase();
      if (hay.indexOf(f.needle) === -1) { return false; }
    }
    return true;
  }

  function renderStats(ms) {
    var dl = $('src-stats');
    dl.textContent = '';
    var results = 0, ours = 0, live = 0, hand = 0;
    ms.forEach(function (m) {
      results += m.results;
      if (m.results) { ours++; }
      if (m.from === 'AthleticLIVE') { live++; } else { hand++; }
    });
    [[n(ms.length), 'Meetings'], [n(ours), 'With our athletes'], [n(results), 'Results added'],
     [n(live), 'From AthleticLIVE'], hand ? [n(hand), 'Manually entered'] : null]
      .filter(Boolean).forEach(function (x) {
        var div = text('div', 'stat');
        div.appendChild(text('dt', null, x[0]));
        div.appendChild(text('dd', null, x[1]));
        dl.appendChild(div);
      });
    dl.hidden = !ms.length;
  }

  function athleteCount(m) {
    return m.athletes ? m.athletes.length : (m.athlete_count || 0);
  }

  function meeting(m) {
    var block = text('details', 'champs-day src-meeting');
    var head = text('summary', 'champs-day__head');
    var title = text('h4', 'champs-day__title src-meeting__title', m.name);
    if (m.from !== 'AthleticLIVE') {
      // entered manually from the published results, not from AthleticLIVE
      var hand = text('span', 'ath-manual', '✍️');
      hand.title = 'Entered manually from the published results';
      hand.setAttribute('role', 'img');
      hand.setAttribute('aria-label', 'Entered manually');
      title.appendChild(hand);
    }
    head.appendChild(title);
    head.appendChild(text('span', 'champs-day__count', dates(m) + (m.type ? ' · ' + m.type : '')));
    head.appendChild(text('span', 'champs-tag ath-badge' + (m.results ? ' champs-tag--next' : ''),
      m.results ? n(m.results) + ' result' + (m.results === 1 ? '' : 's') : 'None of ours'));
    block.appendChild(head);

    var body = text('div', 'champs-day__body src-meeting__body');
    var address = ADDR ? meetingAddress(m) : '';
    if (address) {
      block.dataset.address = address;
      block.dataset.day = m.first;
      var cp = text('button', 'btn btn--ghost btn--sm src-copy', 'Copy link');
      cp.type = 'button';
      cp.setAttribute('aria-label', 'Copy a link to ' + m.name);
      cp.addEventListener('click', function () { copyLink(address, cp); });
      var cpRow = text('p', 'src-copy-row');
      cpRow.appendChild(cp);
      var qrb = window.NCANLinkQR && NCANLinkQR.button(function () { return location.origin + location.pathname + address; },
                                                       m.name, 'btn btn--ghost btn--sm');
      if (qrb) { qrb.textContent = 'QR code'; cpRow.appendChild(document.createTextNode(' ')); cpRow.appendChild(qrb); }
      body.appendChild(cpRow);
    }
    var facts = text('dl', 'src-facts');
    // the meeting's results: on AthleticLIVE, or each published file (kids' and adults', say)
    var files = (m.links && m.links.length) ? m.links
      : [{ link: m.link, label: m.from === 'AthleticLIVE' ? 'Meeting on AthleticLIVE' : 'Published results' }];
    var link = text('span', 'src-links');
    files.forEach(function (f, i) {
      if (i) { link.appendChild(document.createTextNode(' · ')); }
      var a = text('a', 'records-source', f.label);
      a.href = f.link; a.target = '_blank'; a.rel = 'noopener';
      link.appendChild(a);
    });
    [[files.length > 1 ? 'Sources' : 'Source', link],
     ['Dates', dates(m)],
     m.competitors ? ['Competitors', n(m.competitors) + ' across all clubs and schools'] : null,
     ['Our athletes', athleteCount(m) ? n(athleteCount(m)) : 'None'],
     m.events.length ? ['Events', m.events.join(', ')] : null].filter(Boolean).forEach(function (f) {
      facts.appendChild(text('dt', null, f[0]));
      var dd = text('dd');
      if (typeof f[1] === 'string') { dd.textContent = f[1]; } else { dd.appendChild(f[1]); }
      facts.appendChild(dd);
    });
    // extra links, for people to follow only (never collected)
    var otherDt = text('dt', null, 'Other links'), otherDd = text('dd');
    var showOther = function () {
      otherDd.textContent = '';
      (m.extra_links || []).forEach(function (l, i) {
        if (i) { otherDd.appendChild(document.createTextNode(' · ')); }
        var a = text('a', 'records-source', l.label);
        a.href = l.url; a.target = '_blank'; a.rel = 'noopener';
        otherDd.appendChild(a);
      });
      otherDt.hidden = otherDd.hidden = !(m.extra_links || []).length;
    };
    showOther();
    if (facts.children.length > 2) { facts.insertBefore(otherDd, facts.children[2]); facts.insertBefore(otherDt, otherDd); }
    else { facts.appendChild(otherDt); facts.appendChild(otherDd); }
    body.appendChild(facts);
    // anyone on staff can share a meeting with our athletes in it as a public recap
    if (m.results) {
      var share = text('div', 'src-manage src-recap');
      share.appendChild(recapControl(m));
      body.appendChild(share);
    }
    // anyone on staff can have an AthleticLIVE meeting read again (a corrected result)
    if (REFRESH && m.from === 'AthleticLIVE' && meetNumber(m)) {
      var again = text('div', 'src-manage');
      again.appendChild(refreshControl(m));
      body.appendChild(again);
    }
    // a club administrator can change an AthleticLIVE meeting's type, or take it off the list
    if (CAN_REMOVE && m.from === 'AthleticLIVE') {
      // one box, so it can be shaded and locked as a whole while a change is sent or collected
      var manage = text('div', 'src-manage');
      manage.appendChild(nameForm(m));
      manage.appendChild(typeForm(m));
      manage.appendChild(placeForm(m));
      manage.appendChild(linksForm(m, showOther));
      manage.appendChild(removeControl(m));
      body.appendChild(manage);
    } else if (CAN_REMOVE) {
      // a meeting typed in by hand: only where it was can be set here (its results are in the file)
      var handBox = text('div', 'src-manage');
      handBox.appendChild(placeForm(m));
      body.appendChild(handBox);
    }
    // the athletes' names (the API sends a count instead to anyone not allowed every athlete)
    if (m.athletes && m.athletes.length) {
      var ul = text('ul', 'src-athletes');
      m.athletes.forEach(function (a) {
        var li = text('li');
        var al = text('a', null, a.name);
        al.href = '/athlete/#/' + (a.slug || a.id);
        li.appendChild(al);
        li.appendChild(text('span', 'src-athletes__n', ' ' + a.results));
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }
    block.appendChild(body);
    return block;
  }

  /* The address ---------------------------------------------------------
     The filters: /results-sources/#/2025-26/interclub/athleticlive/ours/no-location/search/colgate
     (any of them, in that order; assets/js/filter-address.js). One meeting:
     /results-sources/#/2025-11-07/colgate-games, its first day and name: it's
     opened, scrolled to and marked, and each meeting has a Copy link button.
     Written as the filters change, without a new step in the history. */
  var ADDR = window.NCANFilterAddress;
  var FROM_PART = { 'AthleticLIVE': 'athleticlive', 'By hand': 'manual' };
  function optionPart(id) {
    var v = $(id).value;
    if (!v) { return ''; }
    return id === 'src-from' ? FROM_PART[v] || ADDR.slug(v) : ADDR.slug(v);
  }
  function filterAddress() {
    if (!ADDR) { return ''; }
    var parts = [optionPart('src-season'), optionPart('src-type'), optionPart('src-from'),
                 $('src-ours').checked ? 'ours' : '', $('src-noplace').checked ? 'no-location' : ''];
    return ADDR.build(parts.filter(Boolean), $('src-text').value);
  }
  function meetingAddress(m) { return m.first ? ADDR.eventAddress(m.first, m.name) : ''; }
  // the filters from the address; false when it names none (or is one meeting's)
  function filtersFromAddress() {
    if (!ADDR || ADDR.parseEvent(location.hash)) { return false; }
    var a = ADDR.parse(location.hash);
    if (!a.parts.length && !a.search) { return false; }
    ['src-season', 'src-type', 'src-from'].forEach(function (id) {
      var pick = '';
      Array.prototype.forEach.call($(id).options, function (o) {
        var part = id === 'src-from' ? FROM_PART[o.value] || ADDR.slug(o.value) : ADDR.slug(o.value);
        if (o.value && !pick && a.parts.indexOf(part) !== -1) { pick = o.value; }
      });
      $(id).value = pick;
    });
    $('src-ours').checked = a.parts.indexOf('ours') !== -1;
    $('src-noplace').checked = a.parts.indexOf('no-location') !== -1;
    $('src-text').value = a.search;
    return true;
  }
  function clearFilters() {
    ['src-season', 'src-type', 'src-from', 'src-text'].forEach(function (id) { $(id).value = ''; });
    $('src-ours').checked = false;
    $('src-noplace').checked = false;
  }
  // one meeting's link: its season and itself opened, scrolled to and marked
  function markMeeting(scroll) {
    Array.prototype.forEach.call(document.querySelectorAll('#src-out .src-meeting.is-target'), function (b) { b.classList.remove('is-target'); });
    var t = ADDR && ADDR.parseEvent(location.hash);
    if (!t) { return; }
    var blocks = Array.prototype.slice.call(document.querySelectorAll('#src-out .src-meeting'));
    var want = '#/' + t.day + (t.name ? '/' + t.name : '');
    var hits = blocks.filter(function (b) { return b.dataset.address === want; });
    if (!hits.length) { hits = blocks.filter(function (b) { return b.dataset.day === t.day; }); }
    hits.forEach(function (b, i) {
      var season = b.closest('.src-season');
      if (season) { season.open = true; }
      if (i === 0 || hits.length === 1) { b.open = true; }
      b.classList.add('is-target');
    });
    if (scroll && hits.length && hits[0].scrollIntoView) { hits[0].scrollIntoView({ block: 'start' }); }
  }
  function copyLink(address, btn) {
    var url = location.origin + location.pathname + address;
    var done = function (words) { btn.textContent = words; setTimeout(function () { btn.textContent = 'Copy link'; }, 2000); };
    ADDR.write(address);
    markMeeting(false);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done('Link copied'); }, function () { done('Copy the address bar'); });
    } else { done('Copy the address bar'); }
  }

  function render() {
    var f = filters();
    $('src-clear').disabled = !(f.season || f.type || f.from || f.ours || f.noplace || f.needle);
    var ms = all.filter(function (m) { return matches(m, f); });
    renderStats(ms);
    $('src-status').textContent = ms.length === all.length
      ? all.length + ' meetings.' : 'Showing ' + ms.length + ' of ' + all.length + ' meetings.';
    var out = $('src-out');
    out.textContent = '';
    var seasons = [];
    ms.forEach(function (m) { var s = m.season || 'Not dated'; if (seasons.indexOf(s) === -1) { seasons.push(s); } });
    var filtered = !!(f.season || f.type || f.from || f.ours || f.noplace || f.needle);
    seasons.forEach(function (s, i) {
      var these = ms.filter(function (m) { return (m.season || 'Not dated') === s; });
      // each season folds away: the newest starts open, older ones folded, and one
      // opened or folded by hand stays that way. With a filter or search on, every
      // season with a match opens.
      var group = text('details', 'champs-day src-season');
      group.open = filtered || (s in seasonOpen ? seasonOpen[s] : i === 0);
      var head = text('summary', 'champs-day__head src-season__head');
      head.appendChild(text('h3', 'records-grade__head', s === 'Not dated' ? s : s + ' season'));
      var ours = these.filter(function (m) { return m.results; }).length;
      head.appendChild(text('span', 'champs-day__count',
        these.length + ' meeting' + (these.length === 1 ? '' : 's') + (ours ? ' · ' + ours + ' with our athletes' : '')));
      group.appendChild(head);
      if (!filtered) { group.addEventListener('toggle', function () { seasonOpen[s] = group.open; }); }
      var body = text('div', 'champs-day__body src-season__body');
      these.forEach(function (m) { body.appendChild(meeting(m)); });
      group.appendChild(body);
      out.appendChild(group);
    });
    $('src-folds').hidden = seasons.length < 2;
    renderUnmatched();
    if (collecting) { lockList(true); }
    markMeeting(false);
  }

  var seasonOpen = {};    // seasons opened or folded by hand, by season

  function foldAll(open) {
    Array.prototype.forEach.call(document.querySelectorAll('#src-out .src-season'), function (d) { d.open = open; });
  }

  /* Adding and removing meetings ----------------------------------------
     For club administrators, coaches and the committee, signed in: the API
     (POST /v1/sources) checks the address with AthleticLIVE, adds it to the
     list and collects the results in the background. Only administrators
     remove (POST /v1/sources/remove), rename (POST /v1/sources/name) or change a
     meeting's type (POST /v1/sources/type). */

  var CAN_REMOVE = false;
  var TYPES = [];         // the meeting types, from GET /v1/sources
  var checked = null;     // the meeting the Check button found
  var collecting = false; // results are being collected: everything that starts another collect is locked

  var COLLECT_NOW = 'Collecting results now. This takes 5–10 minutes; this page updates when it’s done.';
  // shade and lock every meeting's rename, type and remove controls (each in its .src-manage box)
  function lockList(on) {
    var boxes = $('src-out').querySelectorAll('.src-manage');
    for (var i = 0; i < boxes.length; i++) { FormLock.lock(boxes[i], on); }
  }

  // shade and lock one meeting's controls while its change is being sent
  function lockMeeting(el, on) { FormLock.lock(el.closest('.src-manage'), on); }

  // lock the Add a meeting form (shaded, with a spinner) while a request or a collect runs
  function busy(on) {
    FormLock.lock($('src-add'), on);
  }

  // a collect is running: lock the form and the list's controls until it's done.
  // The page reloads when it finishes (watchCollect), which unlocks everything.
  function startCollecting(words) {
    collecting = true;
    busy(true);
    lockList(true);
    $('collect-status').textContent = words || COLLECT_NOW;
    $('collect-status').classList.add('is-busy');
  }

  function collectWords(c) {
    if (!c || !c.state) { return ''; }
    var at = function (t) { return t ? longDate(t.slice(0, 10)) + ' at ' + t.slice(11, 16) : ''; };
    if (c.state === 'running') { return 'Collecting results now (started ' + c.started.slice(11, 16) + '). This takes 5–10 minutes; this page updates when it’s done.'; }
    if (c.state === 'done') { return 'Results last collected ' + at(c.finished) + ': ' + (c.message || '') ; }
    return 'The last collect, ' + at(c.finished || c.started) + ', didn’t finish: ' + (c.message || '') + ' Ask a club administrator.';
  }

  // after a change: show the collect's progress, and reload the list once it's done
  function watchCollect() {
    NCAN.get('/sources').then(function (info) {
      $('collect-status').textContent = collectWords(info.collect);
      if (FormLock.running(info.collect)) { setTimeout(watchCollect, 15000); }
      else { location.reload(); }
    }, function () { setTimeout(watchCollect, 30000); });
  }

  function setUpAdding() {
    // the form's buttons are wired up first, below: whatever comes back, Check
    // never does nothing. This promise is returned at the end.
    var ready = NCAN.get('/sources').then(function (info) {
      $('add-meeting').hidden = false;
      TYPES = info.types;
      info.types.forEach(function (t) { var o = text('option', null, t); o.value = t; $('add-type').appendChild(o); });
      $('collect-status').textContent = collectWords(info.collect);
      if (FormLock.running(info.collect)) {
        // opened (or reloaded) mid-collect: stay locked until it's done
        startCollecting(collectWords(info.collect));
        $('add-status').textContent = 'Results are being collected. You can add a meeting when that’s done.';
        setTimeout(watchCollect, 15000);
      }
      if (info.can_remove) { CAN_REMOVE = true; }
      if (info.refresh) { REFRESH = info.refresh; }
      if ((CAN_REMOVE || REFRESH) && all.length) { render(); }
    }, function (err) {
      // not staff after all: nothing to show. Otherwise say why the form isn't there.
      if (err && err.status === 403) { return; }
      $('add-meeting').hidden = false;
      $('collect-status').textContent = 'Adding meetings isn’t available just now: ' +
        ((err && err.message) || 'the results service didn’t answer').replace(/\.?$/, '.') + ' Please reload the page, or ask a club administrator.';
    });

    // something unexpected went wrong: say so, rather than leave the form spinning
    var oops = function (err) {
      busy(false);
      $('add-status').textContent = 'Sorry, something went wrong' + (err && err.message ? ' (' + err.message + ')' : '') +
        '. Please try again, or ask a club administrator.';
    };
    fillCity($('add-location'), $('add-city'));
    $('add-url').addEventListener('input', function () { checked = null; $('add-found').hidden = true; });
    $('add-check').addEventListener('click', function () {
      var url = $('add-url').value.trim();
      if (!url) { $('add-status').textContent = 'Paste the meeting’s address first.'; return; }
      $('add-status').textContent = 'Checking with AthleticLIVE…';
      $('add-found').hidden = true;
      busy(true);
      NCAN.send('/sources/check', { url: url }).then(function (r) {
        busy(false);
        if (r.status !== 200) { $('add-status').textContent = r.body.error || 'Sorry, that didn’t work.'; return; }
        var m = r.body;
        if (m.already) {
          $('add-status').textContent = 'That meeting is already listed, as “' + m.already.name + '”.';
          return;
        }
        checked = m;
        var when = m.dates.length ? ' on ' + m.dates.map(function (d) { return longDate(d); }).join(' and ') : '';
        $('add-about').textContent = 'AthleticLIVE meeting ' + m.meet + when + ': ' + m.results + ' result' + (m.results === 1 ? '' : 's') + ' for ' + m.team +
          (m.ours ? '' : ' (the whole meeting is read through this team)') + '.' +
          (m.recent ? ' This meeting is recent: if its results are still coming in, wait until they’re complete.' : '');
        $('add-found').hidden = false;
        $('add-status').textContent = 'Give it a name and type, then add it.';
        $('add-name').focus();
      }, function (err) { busy(false); $('add-status').textContent = err.message; })
        .catch(oops);
    });
    $('src-add').addEventListener('submit', function (e) {
      e.preventDefault();
      // Enter in the address box checks it
      if (!checked) { $('add-check').click(); return; }
      busy(true);
      $('add-status').textContent = 'Adding…';
      NCAN.send('/sources', { url: checked.url, name: $('add-name').value, type: $('add-type').value,
                              location: $('add-location').value, city: $('add-city').value }).then(function (r) {
        if (r.status !== 201) { busy(false); $('add-status').textContent = r.body.error || 'Sorry, that didn’t work.'; return; }
        remember({ location: tidy($('add-location').value), city: tidy($('add-city').value) });
        startCollecting();
        $('add-status').textContent = 'Added “' + r.body.meeting.name + '”. Its results are being collected now: this form unlocks when that’s done.';
        checked = null;
        setTimeout(watchCollect, 3000);
      }, function (err) { busy(false); $('add-status').textContent = err.message; })
        .catch(oops);
    });
    return ready;
  }

  // the meeting's name: renaming collects again, as each result keeps its own copy of the name
  function nameForm(m) {
    var form = text('form', 'src-type-form src-name-form');
    var id = 'src-name-' + (m.link || '').replace(/\D+/g, '-');
    var label = text('label', null, 'Meeting name');
    label.htmlFor = id;
    var box = text('input');
    box.id = id;
    box.type = 'text';
    box.maxLength = 120;
    box.autocomplete = 'off';
    box.value = m.name || '';
    var go = text('button', 'btn btn--ghost', 'Rename');
    go.type = 'submit';
    go.disabled = true;
    var said = text('span', 'src-type-form__said lock-keep');
    said.setAttribute('role', 'status');
    var tidy = function (s) { return s.replace(/\s+/g, ' ').trim(); };
    box.addEventListener('input', function () {
      go.disabled = !tidy(box.value) || tidy(box.value) === m.name;
      said.textContent = '';
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = tidy(box.value);
      if (!name || name === m.name) { return; }
      lockMeeting(form, true);
      said.textContent = 'Saving…';
      NCAN.send('/sources/name', { url: m.link, name: name }).then(function (r) {
        if (r.status !== 200) { lockMeeting(form, false); said.textContent = r.body.error || 'Sorry, that didn’t work.'; return; }
        said.textContent = 'Now “' + r.body.meeting.name + '”: updating the results…' +
          (r.body.warning ? ' ' + r.body.warning : '');
        startCollecting();
        setTimeout(watchCollect, 3000);
      }, function (err) { lockMeeting(form, false); said.textContent = err.message; });
    });
    var field = text('p', 'field');
    field.appendChild(label);
    field.appendChild(box);
    [field, go, said].forEach(function (x) { form.appendChild(x); });
    return form;
  }

  // the meeting's type: changing it collects again, as cross country and road are read differently
  function typeForm(m) {
    var form = text('form', 'src-type-form');
    var id = 'src-type-' + (m.link || '').replace(/\D+/g, '-');
    var label = text('label', null, 'Meeting type');
    label.htmlFor = id;
    var pick = text('select');
    pick.id = id;
    TYPES.forEach(function (t) { var o = text('option', null, t); o.value = t; pick.appendChild(o); });
    if (m.type && TYPES.indexOf(m.type) === -1) { var o = text('option', null, m.type); o.value = m.type; pick.appendChild(o); }
    pick.value = m.type || '';
    var go = text('button', 'btn btn--ghost', 'Change type');
    go.type = 'submit';
    go.disabled = true;
    var said = text('span', 'src-type-form__said lock-keep');
    said.setAttribute('role', 'status');
    pick.addEventListener('change', function () { go.disabled = pick.value === m.type; said.textContent = ''; });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (pick.value === m.type) { return; }
      lockMeeting(form, true);
      said.textContent = 'Saving…';
      NCAN.send('/sources/type', { url: m.link, type: pick.value }).then(function (r) {
        if (r.status !== 200) { lockMeeting(form, false); said.textContent = r.body.error || 'Sorry, that didn’t work.'; return; }
        said.textContent = 'Now ' + r.body.meeting.type + ': updating the results…';
        startCollecting();
        setTimeout(watchCollect, 3000);
      }, function (err) { lockMeeting(form, false); said.textContent = err.message; });
    });
    var field = text('p', 'field');
    field.appendChild(label);
    field.appendChild(pick);
    [field, go, said].forEach(function (x) { form.appendChild(x); });
    return form;
  }

  // where the meeting was, for share cards: never collected, so saving starts no
  // collect and shows straight away. Both boxes empty clears it.
  var tidy = function (s) { return (s || '').replace(/\s+/g, ' ').trim(); };
  // which meeting a location is saved for: an AthleticLIVE meeting by its address,
  // one typed in by hand by its name
  function placeTarget(m) { return m.from === 'AthleticLIVE' ? { url: m.link } : { meeting: m.name }; }

  // the locations already saved, offered in the boxes so the spelling stays the same
  var USED = [];
  function showUsed() {
    [['src-used-location', 'location'], ['src-used-city', 'city']].forEach(function (x) {
      var list = $(x[0]), seen = {};
      list.textContent = '';
      USED.forEach(function (p) {
        var v = p[x[1]];
        if (v && !seen[v]) { seen[v] = 1; var o = text('option'); o.value = v; list.appendChild(o); }
      });
    });
  }
  // a location picked from those already saved brings its city and country,
  // when the city box is still empty
  function fillCity(locationBox, cityBox, then) {
    locationBox.addEventListener('change', function () {
      var v = tidy(locationBox.value);
      var hit = USED.filter(function (p) { return p.location === v && p.city; });
      if (hit.length && !tidy(cityBox.value)) { cityBox.value = hit[0].city; if (then) { then(); } }
    });
  }
  function remember(place) {
    if (!place.location && !place.city) { return; }
    var same = USED.some(function (p) { return (p.location || '') === place.location && (p.city || '') === place.city; });
    if (!same) { USED.push({ location: place.location, city: place.city }); showUsed(); }
  }

  // a meeting that no longer matches the filters fades and folds away, and the counts
  // follow (the rest of the list, and what's open in it, stays as it is)
  function fadeOut(block) {
    if (!block) { return; }
    var season = block.closest('.src-season');
    var gone = function () {
      if (!block.parentNode) { return; }
      block.remove();
      var ms = all.filter(function (x) { return matches(x, filters()); });
      renderStats(ms);
      $('src-status').textContent = 'Showing ' + ms.length + ' of ' + all.length + ' meetings.';
      if (season) {
        var left = season.querySelectorAll('.src-meeting').length;
        if (!left) { season.remove(); return; }
        var count = season.querySelector('.champs-day__count');
        // only meetings with our athletes' results are left with No location yet on
        var many = left + ' meeting' + (left === 1 ? '' : 's');
        if (count) { count.textContent = many + ' · ' + left + ' with our athletes'; }
      }
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { gone(); return; }
    block.style.height = block.offsetHeight + 'px';
    block.classList.add('is-leaving');
    requestAnimationFrame(function () { requestAnimationFrame(function () { block.style.height = '0px'; }); });
    block.addEventListener('transitionend', function (e) { if (e.propertyName === 'height') { gone(); } });
    setTimeout(gone, 900);
  }

  function placeForm(m) {
    var form = text('form', 'src-type-form src-place-form');
    var key = (m.from === 'AthleticLIVE' ? m.link || '' : 'hand-' + m.name).replace(/\W+/g, '-');
    var now = { location: m.location || '', city: m.city || '' };
    var fields = [['location', 'Location', 'e.g. Ngā Puna Wai'],
                  ['city', 'City and country', 'e.g. Christchurch, New Zealand']].map(function (f) {
      var field = text('p', 'field');
      var label = text('label', null, f[1]);
      label.htmlFor = 'src-' + f[0] + '-' + key;
      var box = text('input');
      box.id = label.htmlFor;
      box.type = 'text';
      box.maxLength = 80;
      box.autocomplete = 'off';
      box.placeholder = f[2];
      box.value = now[f[0]];
      box.setAttribute('list', 'src-used-' + f[0]);   // the locations already saved
      field.appendChild(label);
      field.appendChild(box);
      form.appendChild(field);
      return box;
    });
    var go = text('button', 'btn btn--ghost', 'Save');
    go.type = 'submit';
    go.disabled = true;
    var said = text('span', 'src-type-form__said lock-keep');
    said.setAttribute('role', 'status');
    function changed() {
      return tidy(fields[0].value) !== now.location || tidy(fields[1].value) !== now.city;
    }
    if (!now.location && !now.city && m.suggest) {
      // the same meeting another year: filled in, so the admin only presses Save
      fields[0].value = m.suggest.location || '';
      fields[1].value = m.suggest.city || '';
      go.disabled = false;
      said.textContent = 'Suggested from ' + m.suggest.meeting + '. Press Save to use it.';
      form.classList.add('is-suggested');
    } else if (!now.location && !now.city) {
      said.textContent = 'Shown on share cards under the meeting name';
    }
    fields.forEach(function (box) {
      box.addEventListener('input', function () {
        go.disabled = !changed(); said.textContent = ''; form.classList.remove('is-suggested');
      });
    });
    fillCity(fields[0], fields[1], function () { go.disabled = !changed(); });
    // with "No location yet" on, Save & dismiss saves and lets the meeting fade out of
    // the list (Save keeps it open, for its links)
    var dismiss = null, leave = false;
    if ($('src-noplace').checked) {
      // the same size as Save beside it (green: the one that also closes the meeting)
      dismiss = text('button', 'btn', 'Save & dismiss');
      dismiss.type = 'submit';
      dismiss.disabled = go.disabled;
      dismiss.addEventListener('click', function () { leave = true; });
      go.addEventListener('click', function () { leave = false; });
      new MutationObserver(function () { dismiss.disabled = go.disabled; })
        .observe(go, { attributes: true, attributeFilter: ['disabled'] });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!changed()) { return; }
      if (e.submitter === dismiss) { leave = true; } else if (e.submitter) { leave = false; }
      lockMeeting(form, true);
      said.textContent = 'Saving…';
      var body = placeTarget(m);
      body.location = tidy(fields[0].value);
      body.city = tidy(fields[1].value);
      NCAN.send('/sources/place', body)
        .then(function (r) {
          lockMeeting(form, false);
          if (r.status !== 200) { said.textContent = r.body.error || 'Sorry, that didn’t work.'; return; }
          now = { location: r.body.meeting.location || '', city: r.body.meeting.city || '' };
          m.location = now.location; m.city = now.city;
          delete m.suggest;
          remember(now);
          fields[0].value = now.location; fields[1].value = now.city;
          go.disabled = true;
          form.classList.remove('is-suggested');
          said.textContent = now.location || now.city ? 'Saved' : 'Cleared';
          if (leave && !matches(m, filters())) { fadeOut(form.closest('.src-meeting')); }
        }, function (err) { lockMeeting(form, false); said.textContent = err.message; });
    });
    form.appendChild(go);
    if (dismiss) { form.appendChild(dismiss); }
    form.appendChild(said);
    return form;
  }

  // Other links: for people to follow (an organiser's PDF, a photo finish, a livestream).
  // Never collected, so saving them starts no collect: only this meeting's box is
  // locked while they're sent, and they show straight away.
  function linksForm(m, shown) {
    var L = window.NCANMeetingLinks;
    var form = text('form', 'src-type-form src-xlinks');
    var key = (m.link || '').replace(/\D+/g, '-');
    form.appendChild(text('h5', 'src-xlinks__head', 'Other links'));
    form.appendChild(text('p', 'src-xlinks__hint',
      'For people to follow, like the organiser’s PDF, a photo finish or a livestream. Results are never read from these. ' +
      'Leave a label empty to name it from the address.'));
    var rows = text('div', 'src-xlinks__rows');
    var add = text('button', 'btn btn--ghost btn--sm', 'Add a link');
    add.type = 'button';
    var go = text('button', 'btn btn--ghost', 'Save links');
    go.type = 'submit';
    var said = text('span', 'src-type-form__said lock-keep');
    said.setAttribute('role', 'status');
    var count = 0;

    function typed() {
      return Array.prototype.map.call(rows.children, function (r) {
        return { label: r.querySelector('.src-xlinks__label').value, url: r.querySelector('.src-xlinks__url').value };
      });
    }
    function check() {
      var t = L.tidy(typed());
      go.disabled = !!t.error || L.same(m.extra_links, t.links);
      add.hidden = rows.children.length >= L.MAX;
      return t;
    }
    function field(cls, words, value, type, max, holder) {
      var p = text('p', 'field ' + cls + '-field');
      var id = 'src-xl-' + key + '-' + (count) + cls.slice(-4);
      var lab = text('label', null, words);
      lab.htmlFor = id;
      var box = text('input', cls);
      box.id = id; box.type = type; box.maxLength = max; box.autocomplete = 'off';
      box.value = value || '';
      if (holder) { box.placeholder = holder; }
      box.addEventListener('input', function () { said.textContent = ''; check(); });
      // once a box is left, say what's wrong (Save stays off until it's fixed)
      box.addEventListener('change', function () { said.textContent = check().error; });
      p.appendChild(lab); p.appendChild(box);
      return p;
    }
    function row(l) {
      count++;
      var r = text('div', 'src-xlinks__row');
      r.appendChild(field('src-xlinks__label', 'Label', l && l.label, 'text', 60, 'optional'));
      r.appendChild(field('src-xlinks__url', 'Address', l && l.url, 'url', 400, 'https://'));
      var rm = text('button', 'btn btn--ghost btn--sm src-xlinks__rm', 'Remove');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Remove this link');
      rm.addEventListener('click', function () { r.remove(); said.textContent = ''; check(); add.focus(); });
      r.appendChild(rm);
      rows.appendChild(r);
      return r;
    }
    function fill() {
      rows.textContent = '';
      (m.extra_links || []).forEach(row);
      check();
    }
    add.addEventListener('click', function () {
      row().querySelector('.src-xlinks__url').focus();
      check();
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = check();
      if (t.error) { said.textContent = t.error; return; }
      if (go.disabled) { return; }
      lockMeeting(form, true);
      said.textContent = 'Saving…';
      NCAN.send('/sources/links', { url: m.link, links: t.links }).then(function (r) {
        lockMeeting(form, false);
        if (r.status !== 200) { said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.'; check(); return; }
        m.extra_links = r.body.meeting.extra_links || [];
        fill();
        shown();
        said.textContent = m.extra_links.length ? 'Saved. They show on the athlete pages now.' : 'Saved: no other links.';
      }, function (err) { lockMeeting(form, false); said.textContent = err.message; check(); });
    });
    form.appendChild(rows);
    var bar = text('div', 'src-xlinks__bar');
    [add, go].forEach(function (x) { bar.appendChild(x); });
    form.appendChild(bar);
    form.appendChild(said);
    fill();
    return form;
  }

  /* Meeting recaps (assets/js/recaps.js) -----------------------------------
     Share results starts a recap of the meeting: POST /v1/recaps {meet} (or
     {meeting: name} for one entered by hand) makes a draft, and the recap maker
     opens (/recaps/#/<id>/edit). A meeting that already has a draft or public
     recap (GET /v1/recaps, which gives staff the drafts too) shows it instead. */
  var RECAPS = [];
  var recapsReady = null;   // GET /v1/recaps, started with the meetings

  function loadRecaps() {
    return NCAN.get('/recaps').then(function (r) {
      RECAPS = (r && r.recaps) || [];
    }, function () { RECAPS = []; });   // the button still works without the list
  }

  function recapControl(m) {
    var R = window.NCANRecapData;
    var box = text('div', 'src-recap__row');
    var have = R.recapFor(RECAPS, m);
    if (have) {
      box.appendChild(text('span', 'champs-tag' + (have.state === 'public' ? ' champs-tag--next' : ''),
        'Recap: ' + R.stateLabel(have.state)));
      var open = text('a', 'btn btn--ghost btn--sm', 'Open recap');
      open.href = R.pageHref(have.id, have.state === 'draft');
      box.appendChild(open);
      return box;
    }
    var go = text('button', 'btn btn--ghost btn--sm', 'Share results');
    go.type = 'button';
    var said = text('span', 'src-type-form__said lock-keep');
    said.setAttribute('role', 'status');
    box.appendChild(go);
    box.appendChild(text('span', 'src-xlinks__hint', 'Make a public recap of our athletes’ results, to post on Facebook.'));
    box.appendChild(said);
    go.addEventListener('click', function () {
      lockMeeting(box, true);
      said.textContent = 'Starting a recap…';
      NCAN.send('/recaps', R.startBody(m)).then(function (r) {
        var b = r.body || {};
        // 201: the new draft ({recap: ...} as GET /v1/recaps/<id> gives it); 409: the one there already
        var id = r.status === 201 ? (b.recap && (b.recap.id || (b.recap.recap && b.recap.recap.id)))
          : r.status === 409 ? b.id : null;
        if (id) { location.href = R.pageHref(id, true); return; }
        lockMeeting(box, false);
        said.textContent = b.error || 'Sorry, that didn’t work (' + r.status + ').';
      }, function (err) { lockMeeting(box, false); said.textContent = err.message; });
    });
    return box;
  }

  /* Refreshing a meeting (POST /v1/sources/refresh) -----------------------
     A collect keeps what it downloads from AthleticLIVE, so a result corrected
     after the meeting isn't seen. Refreshing deletes this meeting's downloads and
     collects again, fetching the whole meeting: a load on AthleticLIVE, so
     coaches and the committee may refresh each meeting once a day, up to
     REFRESH.limit meetings a day (the server enforces it), and admins are asked
     to keep it for real corrections. Only AthleticLIVE meetings: the ones typed
     in by hand are read from their file at every collect anyway. */
  var REFRESH = null;     // {limit (null for an admin), mine: [meetings refreshed today], today, busy}

  function meetNumber(m) {
    var hit = /\/meets\/(\d+)/.exec(m.link || '');
    return hit ? Number(hit[1]) : null;
  }

  // why this person can't refresh this meeting now, or ''
  function refreshBlocked(meet) {
    if (!REFRESH || REFRESH.limit === null) { return ''; }
    if (REFRESH.mine.indexOf(meet) !== -1) {
      return 'You refreshed this meeting today. You can refresh it again tomorrow.';
    }
    if (REFRESH.mine.length >= REFRESH.limit) {
      return 'You have refreshed ' + REFRESH.limit + ' meetings today, the most for one day. ' +
        'Try again tomorrow, or ask a club administrator.';
    }
    return '';
  }

  function helpTip(id, label, words) {
    var tip = text('span', 'help-tip');
    var b = text('button', 'help-tip__btn', '?');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-controls', id);
    var t = text('span', 'help-tip__text', words);
    t.id = id;
    t.setAttribute('role', 'tooltip');
    // shown on hover and focus by the stylesheet; a tap or click keeps it open
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
      tip.classList.toggle('is-open', open);
    });
    b.addEventListener('blur', function () { b.setAttribute('aria-expanded', 'false'); tip.classList.remove('is-open'); });
    tip.appendChild(b); tip.appendChild(t);
    return tip;
  }

  function refreshControl(m) {
    var meet = meetNumber(m);
    var admin = REFRESH.limit === null;
    var box = text('div', 'src-refresh');
    var row = text('div', 'src-refresh__row');
    var go = text('button', 'btn btn--ghost', 'Refresh results');
    go.type = 'button';
    row.appendChild(go);
    row.appendChild(helpTip('src-refresh-tip-' + meet, 'About refreshing results',
      'Reads this meeting’s results from AthleticLIVE again: use it when a result has been corrected there ' +
      'since the meeting was collected. The whole meeting is downloaded again, which puts load on ' +
      'AthleticLIVE, and every meeting’s results are collected again (5–10 minutes). ' +
      (admin ? 'Administrators can refresh at any time, but please only when something has changed.'
             : 'You can refresh each meeting once a day, and up to ' + REFRESH.limit + ' meetings a day.')));
    box.appendChild(row);

    var ask = text('div', 'src-remove__ask');
    ask.hidden = true;
    var q = text('p', 'src-remove__q');
    var yes = text('button', 'btn btn--accent btn--sm', 'Yes, refresh it');
    var no = text('button', 'btn btn--ghost btn--sm', 'Not now');
    yes.type = no.type = 'button';
    ask.appendChild(q); ask.appendChild(yes); ask.appendChild(no);
    box.appendChild(ask);
    var said = text('p', 'src-remove__said lock-keep');
    said.setAttribute('role', 'status');
    box.appendChild(said);

    var blocked = refreshBlocked(meet);
    if (blocked) { go.disabled = true; said.textContent = blocked; }

    go.addEventListener('click', function () {
      var left = admin ? 0 : REFRESH.limit - REFRESH.mine.length;
      if (admin) {
        q.textContent = 'Refresh “' + m.name + '”? This downloads the whole meeting from AthleticLIVE again ' +
          'and collects every meeting’s results again. Refreshing often adds load to AthleticLIVE, which every ' +
          'club and meeting relies on, and could get the club’s downloads blocked, so only refresh when a ' +
          'result has been corrected.' +
          (REFRESH.today >= REFRESH.busy
            ? ' There have already been ' + REFRESH.today + ' refreshes today: please check this one is needed.' : '');
      } else {
        q.textContent = 'Refresh “' + m.name + '”? This downloads the whole meeting from AthleticLIVE again ' +
          'and collects every meeting’s results again, so only refresh when a result has been corrected. ' +
          'You can’t refresh this meeting again until tomorrow, and you can refresh ' +
          (left - 1 ? (left - 1) + ' more meeting' + (left - 1 === 1 ? '' : 's') : 'no more meetings') + ' today after this.';
      }
      q.classList.toggle('src-refresh__warn', admin && REFRESH.today >= REFRESH.busy);
      row.hidden = true; ask.hidden = false; said.textContent = ''; yes.focus();
    });
    no.addEventListener('click', function () { ask.hidden = true; row.hidden = false; go.focus(); });
    yes.addEventListener('click', function () {
      lockMeeting(box, true);
      said.textContent = 'Refreshing…';
      NCAN.send('/sources/refresh', { meet: meet }).then(function (r) {
        if (r.status !== 200) {
          lockMeeting(box, false);
          ask.hidden = true; row.hidden = false;
          if (r.status === 429) { go.disabled = true; }
          said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.';
          return;
        }
        REFRESH = r.body.refresh || REFRESH;
        ask.hidden = true; row.hidden = false; go.disabled = true;
        said.textContent = 'Refreshing: the results are being collected again. This page updates when that’s done.';
        startCollecting();
        setTimeout(watchCollect, 3000);
      }, function (err) { lockMeeting(box, false); ask.hidden = true; row.hidden = false; said.textContent = err.message; });
    });
    return box;
  }

  // "Remove this meeting", asked and answered on the page itself (a browser's
  // confirm box can be switched off, and then it says no without showing)
  function removeControl(m) {
    var box = text('div', 'src-remove');
    var rm = text('button', 'btn btn--ghost btn--sm', 'Remove this meeting');
    rm.type = 'button';
    var ask = text('div', 'src-remove__ask');
    ask.hidden = true;
    ask.appendChild(text('p', 'src-remove__q', 'Remove “' + m.name + '”? Its results come off the athlete pages ' +
      'when the results are collected again, which starts now. It can be added again later.'));
    var yes = text('button', 'btn btn--accent btn--sm', 'Yes, remove it');
    var no = text('button', 'btn btn--ghost btn--sm', 'Keep it');
    yes.type = no.type = 'button';
    ask.appendChild(yes); ask.appendChild(no);
    var said = text('p', 'src-remove__said lock-keep');
    said.setAttribute('role', 'status');
    rm.addEventListener('click', function () { rm.hidden = true; ask.hidden = false; said.textContent = ''; yes.focus(); });
    no.addEventListener('click', function () { ask.hidden = true; rm.hidden = false; rm.focus(); });
    yes.addEventListener('click', function () {
      lockMeeting(box, true);
      said.textContent = 'Removing…';
      NCAN.send('/sources/remove', { url: m.link }).then(function (r) {
        if (r.status !== 200) { lockMeeting(box, false); said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.'; return; }
        ask.hidden = true;
        said.textContent = 'Removed. The results are being collected again: this meeting goes from the list when that’s done.';
        startCollecting();
        setTimeout(watchCollect, 3000);
      }, function (err) { lockMeeting(box, false); said.textContent = err.message; });
    });
    box.appendChild(rm); box.appendChild(ask); box.appendChild(said);
    return box;
  }

  // locations saved for by-hand meetings whose names no meeting has any more (renamed
  // in extra-results.json): an admin moves each to the right meeting, or removes it
  var UNMATCHED = [];
  function renderUnmatched() {
    var box = $('src-unmatched');
    box.textContent = '';
    box.hidden = !(CAN_REMOVE && UNMATCHED.length);
    if (box.hidden) { return; }
    box.appendChild(text('h3', 'src-unmatched__head', 'Locations with no meeting'));
    box.appendChild(text('p', 'src-xlinks__hint',
      'Saved for a manually entered meeting that has since been renamed. Move each to the meeting it belongs to, or remove it.'));
    var hand = all.filter(function (m) { return m.from !== 'AthleticLIVE'; })
      .sort(function (a, b) { return (!!(a.location || a.city) - !!(b.location || b.city)) || (b.first || '').localeCompare(a.first || ''); });
    UNMATCHED.forEach(function (u, i) {
      var form = text('form', 'src-type-form src-manage src-unmatched__row');
      var what = text('p', 'src-unmatched__what');
      what.appendChild(text('strong', null, u.meeting));
      what.appendChild(document.createTextNode(': ' + [u.location, u.city].filter(Boolean).join(' · ')));
      form.appendChild(what);
      var field = text('p', 'field');
      var label = text('label', null, 'Move to');
      label.htmlFor = 'src-unmatched-' + i;
      var pick = text('select');
      pick.id = label.htmlFor;
      pick.appendChild(text('option', null, 'Choose a meeting…')).value = '';
      hand.forEach(function (m) {
        var o = text('option', null, m.name + (m.location || m.city ? ' (has a location)' : ''));
        o.value = m.name;
        pick.appendChild(o);
      });
      field.appendChild(label);
      field.appendChild(pick);
      form.appendChild(field);
      var go = text('button', 'btn btn--ghost', 'Move');
      go.type = 'submit';
      go.disabled = true;
      var rm = text('button', 'btn btn--ghost', 'Remove');
      rm.type = 'button';
      var said = text('span', 'src-type-form__said lock-keep');
      said.setAttribute('role', 'status');
      pick.addEventListener('change', function () { go.disabled = !pick.value; said.textContent = ''; });
      function send(body, done) {
        FormLock.lock(form, true);
        said.textContent = 'Saving…';
        NCAN.send('/sources/place', body).then(function (r) {
          FormLock.lock(form, false);
          if (r.status !== 200) { said.textContent = r.body.error || 'Sorry, that didn’t work.'; return; }
          UNMATCHED = UNMATCHED.filter(function (x) { return x !== u; });
          done(r.body.meeting);
          render();
        }, function (err) { FormLock.lock(form, false); said.textContent = err.message; });
      }
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!pick.value) { return; }
        send({ meeting: pick.value, location: u.location || '', city: u.city || '', move_from: u.meeting }, function (saved) {
          all.forEach(function (m) {
            if (m.from !== 'AthleticLIVE' && m.name === pick.value) {
              m.location = saved.location || ''; m.city = saved.city || ''; delete m.suggest;
            }
          });
        });
      });
      rm.addEventListener('click', function () {
        send({ meeting: u.meeting, location: '', city: '' }, function () {});
      });
      [go, rm, said].forEach(function (x) { form.appendChild(x); });
      box.appendChild(form);
    });
  }

  function loadMeetings() {
    return NCAN.get('/meetings').then(function (json) {
      all = json.meetings || [];
      USED = json.places_used || [];
      UNMATCHED = json.unmatched_places || [];
      showUsed();
      var names = all.some(function (m) { return m.athletes; });
      $('src-text').placeholder = names ? 'meeting or athlete' : 'meeting';
      var seasons = {}, types = {};
      all.forEach(function (m) { if (m.season) { seasons[m.season] = 1; } if (m.type) { types[m.type] = 1; } });
      Object.keys(seasons).sort().reverse().forEach(function (s) {
        var o = text('option', null, s); o.value = s; $('src-season').appendChild(o);
      });
      Object.keys(types).sort().forEach(function (t) {
        var o = text('option', null, t); o.value = t; $('src-type').appendChild(o);
      });
      // a filter changed by hand: drawn, and the address says so
      var changed = function () { render(); if (ADDR) { ADDR.write(filterAddress()); } };
      ['src-season', 'src-type', 'src-from', 'src-ours', 'src-noplace'].forEach(function (id) { $(id).addEventListener('change', changed); });
      $('src-text').addEventListener('input', changed);
      $('src-clear').addEventListener('click', function () { clearFilters(); changed(); });
      if (filtersFromAddress()) { ADDR.write(filterAddress()); }
      window.addEventListener('hashchange', function () {
        if (!ADDR || /^#[^/]/.test(location.hash)) { return; }      // an in-page anchor
        if (ADDR.parseEvent(location.hash)) { markMeeting(true); return; }
        if (filtersFromAddress()) { ADDR.write(filterAddress()); } else { clearFilters(); }
        render();
      });
      $('src-open-all').addEventListener('click', function () { foldAll(true); });
      $('src-fold-all').addEventListener('click', function () { foldAll(false); });
      if (json.updated) { $('src-updated').textContent = 'Last updated ' + longDate(json.updated) + '.'; }
      // drawn once the recaps are in too, so each meeting shows its recap
      return (recapsReady || Promise.resolve()).then(render);
    });
  }

  // Only staff see anything below the page head: not signed in, a sign-in
  // form; signed in as family, a line saying who the page is for.
  NCAN.me().then(function (who) {
    NCAN.account($('account'), who);
    if (!who) {
      $('src-gate').textContent = '';
      $('src-signin').hidden = false;
      NCAN.signIn($('src-signin'), 'This page is for club administrators, coaches and the committee. ' +
        'Sign in with your email address.');
      return;
    }
    if (STAFF.indexOf(who.role) === -1) {
      $('src-gate').textContent = 'This page is for club administrators, coaches and the committee only.';
      return;
    }
    recapsReady = loadRecaps();
    loadMeetings().then(function () {
      $('src-gate').hidden = true;
      $('src-jump').hidden = false;
      $('meetings').hidden = false;
      // a link to one meeting: shown once the list is, and again once the
      // Add a meeting form above it has opened and moved it down
      markMeeting(true);
      setUpAdding().then(function () { markMeeting(true); }, function () {});
    }, function (err) {
      $('src-gate').textContent = err.status === 403
        ? 'This page is for club administrators, coaches and the committee only.'
        : 'Sorry, the meetings could not be loaded. Please try again later.';
    });
  }, function () { $('src-gate').textContent = 'The club’s results service could not be reached.'; });
}());
