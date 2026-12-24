/* Club calendar -------------------------------------------------------------
   Reads every iCalendar (.ics) file in a folder and renders one merged
   agenda. No dependencies.

   The calendars are edited on /admin/calendars/ and kept by the club's API,
   so the page reads them from there first (GET /v1/calendars and each
   calendar's .ics), and an edit shows here within a minute. If the API doesn't
   answer in time, it falls back to the published copies in this folder,
   which the Publish site workflow refreshes from the API every half hour
   (tools/fetch-calendars.py): assets/calendar/calendars.json if it exists,
   otherwise the folder's directory listing - which works on a dev server but
   not on most static hosts, so ship the manifest. Either way the addresses
   shown for subscribing are this site's, which phones already use.

   A manifest entry may also carry a "url" for a calendar published elsewhere.
   The local mirror is tried first because it always works; the url is only
   used if there is no mirror, and then only if that host sends CORS headers.
   Most providers do not - Google Calendar included - which is why
   build-calendar-list.py --fetch mirrors them here instead.

   Reading the .ics text, expanding repeating events and New Zealand time
   live in calendar-dates.js, which the page loads first. Every time is
   shown as New Zealand wall-clock time, whatever the visitor's own time
   zone: a 5 pm club night reads 5 pm in Sydney or London too, with a small
   "NZ time" label beside it there.
--------------------------------------------------------------------------- */
(function () {
  'use strict';

  var root = document.getElementById('agenda-list');
  if (!root) { return; }

  var DIR = root.getAttribute('data-ics-dir') || '/assets/calendar/';
  if (DIR.charAt(DIR.length - 1) !== '/') { DIR += '/'; }
  var MONTHS_AHEAD = parseInt(root.getAttribute('data-months'), 10) || 12;
  var MONTHS_BACK = parseInt(root.getAttribute('data-months-past'), 10) || 0;

  // the calendars edited on /admin/calendars/; on this computer, the API run
  // locally (as in ncan-account.js)
  var API = NCANApiBase.API + '/calendars';
  var API_WAIT = 2500;   // ms before giving up on the API and using the published files

  // used only when the manifest does not name a colour for a calendar
  var PALETTE = ['#12684D', '#B4531A', '#2A5DA8', '#7A3E9D', '#A8123F', '#4B6157'];

  // the date and parsing helpers live in calendar-dates.js
  var D = window.CalendarDates;
  var DAY_MS = D.DAY_MS;
  var nzWallFromInstant = D.nzWallFromInstant;
  var nzToday = D.nzToday;
  var visitorOnNzTime = D.visitorOnNzTime;
  var calendarName = D.calendarName;
  var parseEvents = D.parseEvents;
  var addMonths = D.addMonths;
  var occurrences = D.occurrences;
  var clockTime = D.clockTime;
  var isoDate = D.isoDate;
  var buildIcs = D.buildIcs;
  var fileNameFor = D.fileNameFor;
  var isOver = D.isOver;

  /* --------------------------------------------------------------- rendering */

  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                     'August', 'September', 'October', 'November', 'December'];
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function saveEvent(item) {
    var blob = new Blob([buildIcs(item)], { type: 'text/calendar;charset=utf-8' });
    var href = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = href;
    link.download = fileNameFor(item);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(href); }, 1000);
  }

  var SAVE_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M12 3v11m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>' +
    '</svg>';
  var LINK_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>' +
    '</svg>';

  /* One event's own address, by its day and name: /calendar/#/2026-12-13/colgate-games
     (assets/js/filter-address.js). Opened, the agenda unfolds the part holding it,
     scrolls to it and marks it; an event since renamed falls back to that day's events.
     Each event has a Copy link button for its address. */
  var ADDR = window.NCANFilterAddress;
  function markTarget(scroll) {
    if (!ADDR || !root) { return; }
    Array.prototype.forEach.call(root.querySelectorAll('.agenda__item.is-target'), function (r) { r.classList.remove('is-target'); });
    var t = ADDR.parseEvent(location.hash);
    if (!t) { return; }
    var rows = Array.prototype.slice.call(root.querySelectorAll('.agenda__item'));
    var want = '#/' + t.day + (t.name ? '/' + t.name : '');
    var hits = rows.filter(function (r) { return r.dataset.address === want; });
    if (!hits.length) { hits = rows.filter(function (r) { return r.dataset.day === t.day; }); }
    hits.forEach(function (r) {
      for (var up = r.parentNode; up && up !== root; up = up.parentNode) {
        if (up.tagName === 'DETAILS') { up.open = true; }
      }
      r.classList.add('is-target');
    });
    if (scroll && hits.length && hits[0].scrollIntoView) { hits[0].scrollIntoView({ block: 'center' }); }
  }
  /* The link Copy link gives: the API's sharing page (https://api.ncan.nz/calendar/2026-12-13/
     colgate-games), which link previews read and which sends a browser on here, while the
     API says it's on (share_base); otherwise this page's own address. Only for an event,
     a day or a month: any other address is this page's own. */
  var shareBase = null;
  function shareLink(address) {
    if (shareBase && /^#\/\d{4}-\d{2}(?:-\d{2}(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?)?$/.test(address)) {
      return shareBase + address.slice(2);
    }
    return location.origin + location.pathname + address;
  }
  function copyText(words, button) { return NCANUI.copy(words, button, !button); }   // ui.js
  // a phone or the installed app: the device's share sheet; a computer: copy (ui.js)
  var SHARING = !!(window.NCANUI && NCANUI.canShare && NCANUI.canShare());
  var SHARE_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/>' +
    '<path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>' +
    '</svg>';


  /* A shared event -----------------------------------------------------------
     A link to one event opens with it in a card above the agenda ("Shared with
     you"), found among every event loaded, so a calendar this device switched off,
     a search left on, or a month not opened yet doesn't hide it. Below the card:
     Add to my calendar, Share, and See it in the full calendar (when the agenda
     shows it). A day with no matching name shows that day's events; an event no
     longer on the calendar says so. Close goes back to the plain page. */
  function sharedMatches(t) {
    var want = '#/' + t.day + (t.name ? '/' + t.name : '');
    var named = allItems.filter(function (item) {
      return ADDR.eventAddress(isoDate(item.start), item.summary || 'Club event') === want;
    });
    if (named.length) { return named; }
    // renamed since, or a link to a whole day: that day's events, multi-day ones too
    return allItems.filter(function (item) {
      var span = D.daySpan(item);
      return span[0] <= t.day && span[1] >= t.day;
    });
  }
  function hideShared() {
    var box = document.getElementById('calendar-shared');
    if (box) { box.hidden = true; }
  }
  // true when the card shows the event
  function showShared() {
    var box = document.getElementById('calendar-shared');
    var t = ADDR && ADDR.parseEvent(location.hash);
    if (!box || !t) { hideShared(); return false; }
    var list = document.getElementById('calendar-shared-list');
    var gone = document.getElementById('calendar-shared-gone');
    var acts = document.getElementById('calendar-shared-acts');
    var heading = document.getElementById('calendar-shared-heading');
    list.textContent = '';
    acts.textContent = '';
    var hits = sharedMatches(t);
    var p = t.day.split('-').map(Number);
    var dayDate = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    var dayWords = DAY_NAMES[dayDate.getUTCDay()] + ' ' + p[2] + ' ' + MONTH_NAMES[p[1] - 1] + ' ' + p[0];
    if (!hits.length) {
      heading.textContent = 'Shared with you';
      gone.textContent = 'That event isn\u2019t on the club calendar any more: it may have been ' +
        'moved or cancelled. Here\u2019s everything else that\u2019s on.';
      gone.hidden = false;
      box.hidden = false;
      return false;
    }
    gone.hidden = true;
    heading.textContent = hits.length > 1 ? 'Shared with you: ' + dayWords : 'Shared with you';
    hits.forEach(function (item) { list.appendChild(buildRow(item, true)); });

    if (hits.length === 1) {
      var item = hits[0];
      var add = el('button', 'btn btn--accent btn--sm', 'Add to my calendar');
      add.type = 'button';
      add.addEventListener('click', function () { saveEvent(item); });
      acts.appendChild(add);
      var share = el('button', 'btn btn--ghost btn--sm', SHARING ? 'Share' : 'Copy link');
      share.type = 'button';
      share.addEventListener('click', function () {
        NCANUI.share({ url: shareLink(location.hash), title: item.summary || 'Club event' }, share).catch(function () {});
      });
      acts.appendChild(share);
    }
    // to its place in the agenda, when the agenda shows it (its calendar on here)
    var inAgenda = Array.prototype.some.call(root.querySelectorAll('.agenda__item.is-target'), function () { return true; });
    var see = el('a', 'btn btn--ghost btn--sm', inAgenda ? 'See it in the full calendar \u2193' : 'Full calendar \u2193');
    see.href = '#agenda';
    see.addEventListener('click', function (e) {
      e.preventDefault();
      var row = root.querySelector('.agenda__item.is-target');
      var to = row || document.getElementById('agenda');
      if (to.scrollIntoView) { to.scrollIntoView({ block: row ? 'center' : 'start' }); }
    });
    acts.appendChild(see);
    box.hidden = false;
    return true;
  }
  (function () {
    var close = document.getElementById('calendar-shared-close');
    if (!close) { return; }
    close.addEventListener('click', function () {
      hideShared();
      Array.prototype.forEach.call(root.querySelectorAll('.agenda__item.is-target'), function (r) { r.classList.remove('is-target'); });
      try { history.replaceState(null, '', location.pathname); } catch (e) { /* the card is closed anyway */ }
    });
  }());

  /* Staff (coaches and up) get an Edit button on each event, a link to it in the
     calendar editor: /admin/calendars/#/<calendar>/<event id>, where the event id is
     the .ics UID (the API's events keep it). Only asked of the API when this device
     has signed in before (the hint ncan-account.js keeps), so most visitors cost it
     nothing; the editor itself still checks who is signed in. */
  var EDIT_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>' +
    '</svg>';
  var staff = false;
  function editHref(item) {
    var first = item.sources && item.sources[0];
    var slug = first && first.file ? first.file.replace(/\.ics$/, '') : '';
    if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug) || !item.uid) { return null; }
    return '/admin/calendars/#/' + slug + '/' + encodeURIComponent(item.uid);
  }
  function editLink(item) {
    if (!staff) { return null; }
    var href = editHref(item);
    if (!href) { return null; }
    var a = el('a', 'agenda__save agenda__edit');
    a.href = href;
    a.title = 'Edit this event';
    a.setAttribute('aria-label', 'Edit \u201c' + (item.summary || 'Club event') + '\u201d in the calendar editor');
    a.innerHTML = EDIT_ICON;
    return a;
  }
  function checkStaff(then) {
    var hinted = false;
    try { hinted = localStorage.getItem('ncan-signed-in') === '1'; } catch (e) { /* blocked */ }
    if (!hinted || !window.NCAN || !NCAN.me) { return; }
    NCAN.me().then(function (who) {
      if (NCAN.atLeast(who, 'coach')) { staff = true; then(); }
    }).catch(function () { /* not signed in, or the API is away: no Edit buttons */ });
  }


  /* The calendars shown and the search, in the address: /calendar/#/search/relays,
     /calendar/#/other-meetings/search/relays (only that calendar), or, when most are
     on, the ones switched off: /calendar/#/without/race-walks-training. Written as
     people change them, so the address bar can be copied; a link's calendars are shown
     for that visit and don't change the ones this device keeps switched off until a
     chip is pressed. The plain /calendar/ shows everything, as before. */
  var CALS = [];              // the calendars' names, in the chips' order
  /* A stretch of dates: /calendar/#/2026-12 (one month), #/this-week, #/next-week,
     #/this-month or #/next-month (counted from today in New Zealand when opened). */
  var period = '';
  var PERIODS = ['this-week', 'next-week', 'this-month', 'next-month'];
  function isPeriod(part) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(part) || PERIODS.indexOf(part) !== -1; }
  // [from, to): the period's first day and the day after its last, as 'YYYY-MM-DD'
  function periodRange(p) {
    if (!p || !todayStart) { return null; }
    var day = function (d) { return d.toISOString().slice(0, 10); };
    var t = new Date(todayStart.getTime());
    var monthOf = function (y, m) { return [day(new Date(Date.UTC(y, m, 1))), day(new Date(Date.UTC(y, m + 1, 1)))]; };
    if (/^\d{4}-\d{2}$/.test(p)) { return monthOf(+p.slice(0, 4), +p.slice(5, 7) - 1); }
    if (p === 'this-month') { return monthOf(t.getUTCFullYear(), t.getUTCMonth()); }
    if (p === 'next-month') { return monthOf(t.getUTCFullYear(), t.getUTCMonth() + 1); }
    // weeks run Monday to Sunday
    var monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000);
    if (p === 'next-week') { monday = new Date(monday.getTime() + 7 * 86400000); }
    return [day(monday), day(new Date(monday.getTime() + 7 * 86400000))];
  }
  function inPeriod(item) {
    var r = periodRange(period);
    if (!r) { return true; }
    // any day of it in the period: a weekend meeting that began on Sunday is in next week too
    var span = D.daySpan(item);
    return span[0] < r[1] && span[1] >= r[0];
  }
  var repaintChips = function () {};
  function calSlug(name) { return ADDR.slug(String(name).replace(/['\u2019]/g, '')); }
  function filterAddress() {
    if (!ADDR) { return ''; }
    var shown = CALS.filter(function (name) { return !hiddenNames[name]; });
    var off = CALS.filter(function (name) { return hiddenNames[name]; });
    var parts = [];
    if (shown.length && off.length) {
      parts = shown.length <= off.length ? shown.map(calSlug) : ['without'].concat(off.map(calSlug));
    }
    return ADDR.build((period ? [period] : []).concat(parts), searchText);
  }
  function writeFilters() { if (ADDR) { ADDR.write(filterAddress()); } }
  // true when the address said anything about the calendars or the search
  function filtersFromAddress() {
    if (!ADDR || ADDR.parseEvent(location.hash)) { return false; }
    var a = ADDR.parse(location.hash), cut = a.parts.indexOf('without');
    var listed = function (from, to) {
      var bits = a.parts.slice(from, to);
      return CALS.filter(function (name) { return bits.indexOf(calSlug(name)) !== -1; });
    };
    var only = listed(0, cut === -1 ? a.parts.length : cut);
    var off = cut === -1 ? [] : listed(cut + 1);
    var when = a.parts.filter(isPeriod)[0] || '';
    if (!only.length && !off.length && !a.search && !when) { return false; }
    period = when;
    if (only.length || off.length) {
      hiddenNames = {};
      CALS.forEach(function (name) {
        if (only.length ? only.indexOf(name) === -1 : off.indexOf(name) !== -1) { hiddenNames[name] = true; }
      });
    }
    searchText = a.search;
    if (searchInput) { searchInput.value = a.search; }
    if (searchClear) { searchClear.hidden = !a.search; }
    return true;
  }

  // http(s) links and bare email addresses. Nothing else is turned into a
  // link, so an address from a feed cannot become javascript: or data:.
  // http(s) links and bare email addresses. Nothing else becomes a link,
  // so an address out of a feed can never be javascript: or data:.
  var LINK_PATTERN = /https?:\/\/[^\s<>"']+|[\w.+-]+@[\w-]+\.[\w.-]+/g;

  function linkify(text) {
    var fragment = document.createDocumentFragment();
    var index = 0;

    String(text).replace(LINK_PATTERN, function (match, offset) {
      // a full stop or bracket after a link is sentence punctuation, not part
      // of the address
      var address = match.replace(/[.,;:!?)\]]+$/, '');
      var trailing = match.slice(address.length);
      var isEmail = address.indexOf('@') > -1 && address.indexOf('://') < 0;

      // "Entry details: https://..." is a link called Entry details
      var own = !isEmail && window.NCANLinkName ? NCANLinkName.own(text.slice(index, offset), !index) : null;
      var upTo = own ? index + own.start : offset;
      if (upTo > index) {
        fragment.appendChild(document.createTextNode(text.slice(index, upTo)));
      }

      var link = document.createElement('a');
      link.href = isEmail ? 'mailto:' + address : address;
      // a readable name here only: the .ics files keep the whole address, as plain text
      link.textContent = isEmail || !window.NCANLinkName ? address : own ? own.label : NCANLinkName.name(address);
      if (!isEmail) {
        link.target = '_blank';
        link.rel = 'noopener';
      }
      fragment.appendChild(link);

      if (trailing) { fragment.appendChild(document.createTextNode(trailing)); }
      index = offset + match.length;
      return match;
    });

    if (index < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(index)));
    }
    return fragment;
  }

  function el(tag, cls, text) { return NCANUI.el(tag, cls, text); }   // ui.js

  function disclosure(labelText, metaText) {
    var box = el('details', 'agenda-past');
    var summary = document.createElement('summary');
    summary.appendChild(el('span', 'agenda-past__label', labelText));
    summary.appendChild(el('span', 'agenda-past__meta', metaText));
    var chev = el('span', 'agenda-past__chev');
    chev.setAttribute('aria-hidden', 'true');
    summary.appendChild(chev);
    box.appendChild(summary);
    var body = el('div', 'agenda-past__body');
    box.appendChild(body);
    return { box: box, body: body };
  }

  function render(items, showSource, startOfToday) {
    root.innerHTML = '';
    root.setAttribute('aria-busy', 'false');

    if (!items.length) {
      root.appendChild(el('p', 'agenda__state',
        'Nothing on the calendar just yet. Check our Facebook pages for the latest.'));
      return;
    }

    // a multi-day event stays with the upcoming ones until its last day is over
    var past = items.filter(function (i) { return isOver(i, startOfToday); });
    var upcoming = items.filter(function (i) { return !isOver(i, startOfToday); });

    var totals = countByMonth(items);

    // A search or a stretch of dates counts matches wherever they fall: the
    // upcoming ones are all shown, and the ones already held fold into one block.
    var searching = !!searchText || !!period;
    if (searching) { renderAll(past, upcoming, showSource, totals); return; }

    /* Otherwise the agenda opens on this month and next. Beyond them, one button
       names the next month that has events and how many ("Show February 2027 ·
       14 events"); pressed, it shows that month and moves on to the next month
       with any, so empty months are skipped. The past is the mirror: a button
       above the agenda names the latest month with events already held, and steps
       back a month at a time. How far someone has stepped is kept while they
       change the calendars shown. */
    var cut = monthStart(addMonths(startOfToday, 2));      // the first day after next month
    var near = upcoming.filter(function (i) { return i.start < cut; });
    var aheadMonths = byMonth(upcoming.filter(function (i) { return i.start >= cut; }));
    var backMonths = byMonth(past).reverse();               // latest first
    // what the open agenda shows - the yardstick for a split month's label
    var shownCounts = countByMonth(near);
    // a link to one event in a month not yet open: open the months up to it
    var target = ADDR && ADDR.parseEvent(location.hash);
    if (target) {
      var want = target.day.slice(0, 7);
      var reach = function (months) {
        for (var i = 0; i < months.length; i++) {
          if (isoDate(months[i].first).slice(0, 7) === want) { return i + 1; }
        }
        return 0;
      };
      monthsAhead = Math.max(monthsAhead, reach(aheadMonths));
      monthsBack = Math.max(monthsBack, reach(backMonths));
    }

    if (backMonths.length) {
      var held = el('div', 'agenda-held');
      var heldMonths = el('div', 'agenda-held__months');
      var backBtn = stepButton();
      held.appendChild(backBtn);
      held.appendChild(heldMonths);
      var shownBack = 0;
      var stepBack = function () {
        var m = backMonths[shownBack++];
        var box = el('div', 'agenda-held__month');
        appendMonths(box, m.items, showSource, totals, shownCounts, 'past');
        heldMonths.insertBefore(box, heldMonths.firstChild);   // older above newer
        paintStep(backBtn, backMonths[shownBack], 'already held');
      };
      paintStep(backBtn, backMonths[0], 'already held');
      backBtn.addEventListener('click', function () {
        // the earlier month opens above where the reader is: keep what they were
        // looking at (the month opened last, or the agenda) still on screen, so they
        // scroll up into it themselves rather than being taken to its top
        var anchor = heldMonths.firstChild || held.nextSibling;
        var before = anchor ? anchor.getBoundingClientRect().top : 0;
        // done by hand, the same in every browser: Chrome's own scroll anchoring
        // would otherwise move it twice, and Safari's may not move it at all
        var page = document.documentElement;
        page.style.overflowAnchor = 'none';
        stepBack();
        monthsBack = shownBack;
        // instant: the page scrolls smoothly (styles.css), which would show the jump
        if (anchor) { window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'instant' }); }
        setTimeout(function () { page.style.overflowAnchor = ''; }, 0);
      });
      while (shownBack < Math.min(monthsBack, backMonths.length)) { stepBack(); }
      root.appendChild(held);
    }

    if (!upcoming.length) {
      root.appendChild(el('p', 'agenda__state',
        'Nothing further on the calendar just yet. Check our Facebook pages for the latest.'));
      return;
    }

    if (near.length) {
      appendMonths(root, near, showSource, totals, shownCounts, 'shown');
    } else {
      root.appendChild(el('p', 'agenda__state', 'Nothing on this month or next.'));
    }

    if (aheadMonths.length) {
      var later = el('div', 'agenda-ahead');
      var aheadBtn = stepButton();
      root.appendChild(later);
      root.appendChild(aheadBtn);
      var shownAhead = 0;
      var stepAhead = function () {
        var m = aheadMonths[shownAhead++];
        appendMonths(later, m.items, showSource, totals, shownCounts, 'shown');
        paintStep(aheadBtn, aheadMonths[shownAhead], 'ahead');
      };
      paintStep(aheadBtn, aheadMonths[0], 'ahead');
      aheadBtn.addEventListener('click', function () {
        stepAhead();
        monthsAhead = shownAhead;
      });
      while (shownAhead < Math.min(monthsAhead, aheadMonths.length)) { stepAhead(); }
    }
  }

  // how many months beyond next, and back into the past, this visit has opened
  var monthsAhead = 0;
  var monthsBack = 0;

  function monthStart(d) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); }

  // items grouped by the month they start in, in date order: [{first, items}]
  function byMonth(items) {
    var out = [], key = null;
    items.forEach(function (item) {
      var k = monthKey(item.start);
      if (k !== key) { out.push({ first: item.start, items: [] }); key = k; }
      out[out.length - 1].items.push(item);
    });
    return out;
  }

  function stepButton() {
    var b = el('button', 'agenda-step');
    b.type = 'button';
    b.appendChild(el('span', 'agenda-step__label'));
    b.appendChild(el('span', 'agenda-step__meta'));
    var chev = el('span', 'agenda-past__chev');
    chev.setAttribute('aria-hidden', 'true');
    b.appendChild(chev);
    return b;
  }
  // the button names the month it will show, or goes once there is none left
  function paintStep(b, month, kind) {
    if (!month) { b.hidden = true; return; }
    var name = MONTH_NAMES[month.first.getUTCMonth()] + ' ' + month.first.getUTCFullYear();
    var n = month.items.length;
    b.firstChild.textContent = 'Show ' + name;
    b.childNodes[1].textContent = kind === 'ahead' ? plural(n)
      : n + ' event' + (n === 1 ? '' : 's') + ' already held';
    b.setAttribute('aria-label', 'Show ' + name + ', ' + b.childNodes[1].textContent);
  }

  // a search or a stretch of dates: every upcoming match, and the held ones folded
  function renderAll(past, upcoming, showSource, totals) {
    var shownCounts = countByMonth(upcoming);
    if (past.length) {
      var earlier = disclosure('Matches already held', plural(past.length) + ' already held');
      appendMonths(earlier.body, past, showSource, totals, shownCounts, 'past');
      // Only fall back to the past when the search turns up nothing ahead:
      // what someone searches for is almost always still to come.
      if (!upcoming.length) { earlier.box.open = true; }
      root.appendChild(earlier.box);
    }
    if (!upcoming.length) {
      root.appendChild(el('p', 'agenda__state', 'Nothing further on the calendar just yet.'));
      return;
    }
    appendMonths(root, upcoming, showSource, totals, shownCounts, 'shown');
  }

  function sameEventKey(summary, start) {
    // title and start time identify a fixture across calendars; UIDs do not,
    // because each publisher mints its own
    return String(summary || '').toLowerCase().replace(/\s+/g, ' ').trim() +
           '@' + start.getTime();
  }

  function monthKey(date) {
    return date.getUTCFullYear() + '-' + date.getUTCMonth();
  }

  function countByMonth(items) {
    var counts = {};
    items.forEach(function (item) {
      var key = monthKey(item.start);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }

  function plural(n) { return n + ' event' + (n === 1 ? '' : 's'); }

  function appendMonths(container, items, showSource, totals, shownCounts, mode) {
    // group by month first, so each heading can state its own count
    var months = [];
    var byKey = {};
    items.forEach(function (item) {
      var key = monthKey(item.start);
      if (!byKey[key]) {
        byKey[key] = { key: key, first: item.start, items: [] };
        months.push(byKey[key]);
      }
      byKey[key].items.push(item);
    });

    months.forEach(function (month) {
      var heading = el('h3', 'agenda__month');
      heading.appendChild(el('span', 'agenda__month-name',
        MONTH_NAMES[month.first.getUTCMonth()] + ' ' + month.first.getUTCFullYear()));
      // A folded block counts only what it holds - saying "17 events, 11
      // displayed" above six past events describes the agenda, not the block
      // the reader has just opened. The open agenda is the one place where
      // mentioning the hidden remainder is useful.
      var here = month.items.length;
      var label;
      if (mode === 'past') {
        label = here + ' past event' + (here === 1 ? '' : 's');
      } else if (mode === 'later') {
        label = here + ' future event' + (here === 1 ? '' : 's');
      } else {
        var total = totals ? totals[month.key] : here;
        label = plural(total);
        if (total !== here) {
          label += ', ' + ((shownCounts && shownCounts[month.key]) || 0) + ' displayed';
        }
      }
      heading.appendChild(el('span', 'agenda__month-count', label));
      // the month's own address (/calendar/#/2026-12), copied by its link button
      if (ADDR) {
        var mPart = isoDate(month.first).slice(0, 7);
        var mBtn = el('button', 'heading-link agenda__month-link');
        mBtn.type = 'button';
        var mName = MONTH_NAMES[month.first.getUTCMonth()] + ' ' + month.first.getUTCFullYear();
        mBtn.title = SHARING ? 'Share this month' : 'Copy a link to this month';
        mBtn.setAttribute('aria-label', (SHARING ? 'Share ' : 'Copy a link to ') + mName);
        mBtn.innerHTML = SHARING ? SHARE_ICON : LINK_ICON;
        mBtn.addEventListener('click', function () {
          period = mPart;
          writeFilters();
          refresh();
          var url = shareLink(location.hash);
          if (SHARING) { NCANUI.share({ url: url, title: 'NCAN club calendar: ' + mName }).catch(function () {}); }
          else { copyText(url).catch(function () {}); }
        });
        heading.appendChild(mBtn);
      }
      container.appendChild(heading);

      var list = el('ol', 'agenda__list');
      container.appendChild(list);
      month.items.forEach(function (item) { list.appendChild(buildRow(item, showSource)); });
    });
  }

  function buildRow(item, showSource) {
      var row = el('li', 'agenda__item');
      var first = item.sources && item.sources[0];
      if (first && first.colour) { row.style.setProperty('--cal-colour', first.colour); }

      var when = el('div', 'agenda__when');
      var time = el('time', 'agenda__date');
      time.setAttribute('datetime', isoDate(item.start));
      time.appendChild(el('span', 'agenda__weekday', DAY_NAMES[item.start.getUTCDay()].slice(0, 3)));
      time.appendChild(el('span', 'agenda__day', item.start.getUTCDate()));
      when.appendChild(time);
      row.appendChild(when);

      var body = el('div', 'agenda__body');
      var title = el('h4', 'agenda__title');
      if (item.url) {
        var link = el('a', null, item.summary || 'Club event');
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener';
        title.appendChild(link);
      } else {
        title.textContent = item.summary || 'Club event';
      }
      body.appendChild(title);

      var facts = [];
      if (item.allDay) {
        var days = Math.round(item.duration / DAY_MS);
        if (days > 1) {
          // the last day too, so an event that began days ago still reads as on
          var last = new Date(item.start.getTime() + item.duration - DAY_MS);
          facts.push(days + ' days, to ' + DAY_NAMES[last.getUTCDay()].slice(0, 3) + ' ' +
                     last.getUTCDate() + ' ' + MONTH_NAMES[last.getUTCMonth()].slice(0, 3));
        } else {
          facts.push('All day');
        }
      } else {
        var finish = new Date(item.start.getTime() + item.duration);
        facts.push(clockTime(item.start) +
                   (item.duration ? '\u2013' + clockTime(finish) : ''));
      }
      if (item.location) { facts.push(item.location); }
      var meta = el('p', 'agenda__meta');
      facts.forEach(function (fact, i) {
        if (i) { meta.appendChild(document.createTextNode(' \u00b7 ')); }
        meta.appendChild(document.createTextNode(fact));
        // outside New Zealand, say whose clock the time is on
        if (i === 0 && !item.allDay && !onNzTime) {
          meta.appendChild(document.createTextNode(' '));
          meta.appendChild(el('span', 'agenda__tz', 'NZ time'));
        }
      });
      body.appendChild(meta);

      if (showSource && item.sources) {
        item.sources.forEach(function (src) {
          var badge = el('span', 'agenda__source', src.name);
          // each badge wears its own calendar's colour, so a shared fixture
          // shows at a glance which calendars carry it
          if (src.colour) { badge.style.setProperty('--cal-colour', src.colour); }
          body.appendChild(badge);
        });
      }

      if (item.description) {
        var note = el('p', 'agenda__note');
        note.appendChild(linkify(item.description));
        body.appendChild(note);
      }

      row.appendChild(body);

      // the row's buttons, in one group: beside the event on a wide screen, in a
      // line under it on a phone (so the words get the card's full width)
      var acts = el('div', 'agenda__actions');
      row.appendChild(acts);

      if (ADDR) {
        var address = ADDR.eventAddress(isoDate(item.start), item.summary || 'Club event');
        row.dataset.address = address;
        row.dataset.day = isoDate(item.start);
        var copy = el('button', 'agenda__save agenda__copy');
        copy.type = 'button';
        var name = item.summary || 'Club event';
        copy.title = SHARING ? 'Share this event' : 'Copy a link to this event';
        copy.setAttribute('aria-label', (SHARING ? 'Share \u201c' : 'Copy a link to \u201c') + name + '\u201d');
        copy.innerHTML = SHARING ? SHARE_ICON : LINK_ICON;
        copy.addEventListener('click', function () {
          var url = shareLink(address);
          ADDR.write(address);
          markTarget(false);
          NCANUI.share({ url: url, title: name }, copy).catch(function () {});
        });
        // and a QR code of it, for a poster or a newsletter (link-qr.js)
        var qrBtn = window.NCANLinkQR && NCANLinkQR.button(function () {
          return location.origin + location.pathname + address;
        }, item.summary || 'Club event', 'agenda__save agenda__qr');
        acts.appendChild(copy);
        if (qrBtn) { acts.appendChild(qrBtn); }
      }

      var save = el('button', 'agenda__save');
      save.type = 'button';
      save.title = 'Download this event as a calendar file';
      save.setAttribute('aria-label',
        'Download “' + (item.summary || 'Club event') + '” as a calendar file');
      save.innerHTML = SAVE_ICON;
      save.addEventListener('click', function () { saveEvent(item); });
      acts.insertBefore(save, acts.firstChild);

      // staff: straight to this event in the calendar editor
      var edit = editLink(item);
      if (edit) { acts.appendChild(edit); }

      return row;
  }

  // calendars, when known, are listed under "Our calendars" so the reader
  // can still subscribe; the folder itself cannot be browsed on the live site
  function fail(message, detail, calendars) {
    root.setAttribute('aria-busy', 'false');
    root.innerHTML = '';
    var p = el('p', 'agenda__state', message);
    if (calendars && calendars.length) {
      listCalendars(calendars);
      p.appendChild(document.createTextNode(' You can still open '));
      var a = el('a', null, 'our calendars');
      a.href = '#calendar-files';
      p.appendChild(a);
      p.appendChild(document.createTextNode(' in your own calendar app.'));
    } else {
      p.appendChild(document.createTextNode(' Please try again later.'));
    }
    root.appendChild(p);
    if (detail) { console.warn('calendar:', detail); }
  }

  /* --------------------------------------------------------------- discovery */

  // the API's list of calendars, or null if it doesn't answer in time
  function fromApi() {
    var live = fetch(API, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var base = data && data.share_base;
        if (typeof base === 'string' && /^https?:\/\/[^\s"'<>]+\/calendar\/$/.test(base)) { shareBase = base; }
        return D.fromApiList(data, API);
      })
      .catch(function () { return null; });
    var late = new Promise(function (done) { setTimeout(function () { done(null); }, API_WAIT); });
    return Promise.race([live, late]);
  }

  function fromManifest() {
    return fetch(DIR + 'calendars.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.calendars || !data.calendars.length) { return null; }
        return data.calendars
          .filter(function (c) { return c && (c.file || c.url); })
          .filter(function (c) { return c.file || c.url; })
          .map(function (c) {
            return {
              file: c.file,
              url: c.url,
              name: c.name || c.file || c.url,
              colour: c.colour || c.color
            };
          });
      })
      .catch(function () { return null; });
  }

  function fromDirectoryListing() {
    // a dev server or a host with autoindex on returns a page of links
    return fetch(DIR, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) {
        var found = [];
        var seen = {};
        var re = /href="([^"?#]+\.ics)"/gi;
        var m;
        while ((m = re.exec(html)) !== null) {
          var file = decodeURIComponent(m[1].split('/').pop());
          if (file && !seen[file]) { seen[file] = true; found.push({ file: file, name: file }); }
        }
        found.sort(function (a, b) { return a.file.localeCompare(b.file); });
        return found;
      })
      .catch(function () { return []; });
  }

  function discover() {
    return fromApi().then(function (list) {
      return list || fromManifest();
    }).then(function (list) {
      return list && list.length ? list : fromDirectoryListing();
    }).then(function (list) {
      // a calendar without a colour of its own takes the next palette slot
      list.forEach(function (cal, i) {
        if (!cal.colour) { cal.colour = PALETTE[i % PALETTE.length]; }
      });
      return list;
    });
  }

  function listCalendars(calendars) {
    var box = document.getElementById('calendar-files');
    if (!box) { return; }
    box.innerHTML = '';
    calendars.forEach(function (cal) {
      // a published url is the better thing to subscribe to: it updates at the
      // source, where the mirror only updates when the site is rebuilt
      var address = cal.url || new URL(DIR + cal.file, window.location.href).href;
      var li = el('li', 'doc');
      if (cal.colour) { li.style.setProperty('--cal-colour', cal.colour); }
      var body = el('div', 'doc__body');
      var title = el('h4', 'doc__title');
      var link = el('a', null, cal.name);
      link.href = cal.file ? DIR + cal.file : cal.url;
      title.appendChild(link);
      body.appendChild(title);
      var meta = el('p', 'doc__meta');
      var code = el('code', null, address);
      meta.appendChild(code);
      body.appendChild(meta);
      li.appendChild(body);
      li.appendChild(el('span', 'doc__type', 'ICS'));
      box.appendChild(li);
    });
  }

  /* ----------------------------------------------------------- filtering */

  var STORAGE_KEY = 'ncan-calendar-filter';
  var allItems = [];          // everything in the window, before filtering
  var hiddenNames = {};       // calendar name -> true when switched off
  var showSources = false;
  var todayStart = null;
  var calendarCount = 0;
  var searchText = '';        // lower-cased; '' means no search
  var onNzTime = visitorOnNzTime();
  var TIME_NOTE = onNzTime ? ' Times shown in New Zealand time.'
                           : ' Times shown in New Zealand time, not your local time.';

  function loadHidden() {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) { hiddenNames = JSON.parse(saved) || {}; }
    } catch (err) {
      hiddenNames = {};       // private browsing, or storage disabled
    }
  }

  function saveHidden() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(hiddenNames));
    } catch (err) {
      /* nothing to do - the filter still works for this visit */
    }
  }

  /* Everything a reader might reasonably type: what it is called, where
     it is, what the entry says, and the calendar it came from. */
  function haystack(item) {
    if (item._hay === undefined) {
      item._hay = [
        item.summary || '',
        item.location || '',
        item.description || '',
        (item.sources || []).map(function (s) { return s.name; }).join(' ')
      ].join(' ').toLowerCase();
    }
    return item._hay;
  }

  function matchesSearch(item) {
    if (!searchText) { return true; }
    // every word must appear somewhere, so "walk rangiora" narrows rather
    // than widens
    var hay = haystack(item);
    return searchText.split(/\s+/).every(function (word) {
      return !word || hay.indexOf(word) !== -1;
    });
  }

  function visibleItems() {
    return allItems.filter(function (item) {
      // a shared fixture stays while any of its calendars is still on
      var onCalendar = (item.sources || []).some(function (src) {
        return !hiddenNames[src.name];
      });
      return onCalendar && matchesSearch(item) && inPeriod(item);
    });
  }

  function updateMeta(items) {
    var meta = document.getElementById('agenda-meta');
    if (!meta) { return; }
    var ahead = items.filter(function (i) { return !isOver(i, todayStart); }).length;
    var on = calendarCount - Object.keys(hiddenNames).filter(function (n) {
      return hiddenNames[n];
    }).length;
    if (!items.length) {
      meta.textContent = searchText
        ? 'No events match that search.'
        : period ? 'No events then.'
        : 'No events to show - every calendar is switched off.';
    } else if (searchText) {
      meta.textContent = plural(ahead) + ' matching \u201c'
        + searchInput.value.trim() + '\u201d, from ' + on + ' calendar'
        + (on === 1 ? '' : 's') + '.' + TIME_NOTE;
    } else {
      meta.textContent = plural(ahead) + ' from ' + on + ' calendar'
        + (on === 1 ? '' : 's') + ' over the next ' + MONTHS_AHEAD
        + ' months.' + TIME_NOTE;
    }
    if (period) {
      var r = periodRange(period);
      meta.appendChild(document.createTextNode(' Showing ' + periodWords(period, r) + ' only. '));
      var every = el('button', 'link-button', 'Show every date');
      every.type = 'button';
      every.addEventListener('click', function () { period = ''; writeFilters(); refresh(); });
      meta.appendChild(every);
    }
    meta.hidden = false;
  }
  function periodWords(p, r) {
    if (p === 'this-week') { return 'this week'; }
    if (p === 'next-week') { return 'next week'; }
    var y = +r[0].slice(0, 4), m = +r[0].slice(5, 7);
    return MONTH_NAMES[m - 1] + ' ' + y;
  }

  function refresh() {
    var items = visibleItems();
    if (!items.length) {
      root.innerHTML = '';
      root.setAttribute('aria-busy', 'false');
      // say which control is hiding everything, rather than a generic blank
      root.appendChild(el('p', 'agenda__state', searchText
        ? 'Nothing matches \u201c' + searchInput.value.trim() + '\u201d. '
          + 'Try fewer words, or clear the search.'
        : period ? 'Nothing on the calendar for ' + periodWords(period, periodRange(period)) + '.'
        : 'Nothing to show. Switch a calendar back on above.'));
    } else {
      render(items, showSources, todayStart);
      markTarget(false);
    }
    updateMeta(items);
  }

  var searchInput = document.getElementById('calendar-search-input');
  var searchClear = document.getElementById('calendar-search-clear');

  function applySearch() {
    searchText = searchInput.value.trim().toLowerCase();
    searchClear.hidden = !searchText;
    refresh();
    writeFilters();
  }

  function buildSearch() {
    var box = document.getElementById('calendar-search');
    if (!box || !searchInput) { return; }
    box.hidden = false;

    searchInput.addEventListener('input', applySearch);
    // Esc clears, which is what a search field is expected to do
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && searchInput.value) {
        event.preventDefault();
        searchInput.value = '';
        applySearch();
      }
    });
    searchClear.addEventListener('click', function () {
      searchInput.value = '';
      applySearch();
      searchInput.focus();
    });
  }

  function buildFilter(calendars) {
    var box = document.getElementById('calendar-filter');
    if (!box || calendars.length < 2) { return; }
    var chips = box.querySelector('.cal-filter__chips');
    chips.innerHTML = '';
    var painters = [];
    // the phone's fold: says how many are on, and opens the chips
    var fold = document.getElementById('calendar-filter-fold');
    var foldCount = fold && fold.querySelector('.cal-filter__fold-count');
    if (fold && !fold.ncanWired) {
      fold.ncanWired = true;
      fold.addEventListener('click', function () {
        var open = fold.getAttribute('aria-expanded') !== 'true';
        fold.setAttribute('aria-expanded', open ? 'true' : 'false');
        box.classList.toggle('is-open', open);
      });
    }

    calendars.forEach(function (cal) {
      var counted = allItems.filter(function (item) {
        return (item.sources || []).some(function (src) { return src.name === cal.name; });
      }).length;

      var chip = el('button', 'cal-filter__chip');
      chip.type = 'button';
      if (cal.colour) { chip.style.setProperty('--cal-colour', cal.colour); }
      chip.appendChild(el('span', 'cal-filter__dot'));
      chip.lastChild.setAttribute('aria-hidden', 'true');
      chip.appendChild(el('span', 'cal-filter__name', cal.name));
      chip.appendChild(el('span', 'cal-filter__count', counted));

      function paint() {
        var on = !hiddenNames[cal.name];
        chip.setAttribute('aria-pressed', on ? 'true' : 'false');
        chip.title = (on ? 'Hide ' : 'Show ') + cal.name;
      }
      painters.push(paint);
      paint();

      chip.addEventListener('click', function () {
        if (hiddenNames[cal.name]) { delete hiddenNames[cal.name]; }
        else { hiddenNames[cal.name] = true; }
        paint();
        saveHidden();
        paintBulk();
        refresh();
        writeFilters();
      });

      chips.appendChild(chip);
    });

    function hiddenCount() {
      return calendars.filter(function (cal) { return hiddenNames[cal.name]; }).length;
    }

    function applyAll(hide) {
      hiddenNames = {};
      if (hide) {
        calendars.forEach(function (cal) { hiddenNames[cal.name] = true; });
      }
      saveHidden();
      painters.forEach(function (repaint) { repaint(); });
      paintBulk();
      refresh();
      writeFilters();
    }

    var showAll = el('button', 'cal-filter__reset', 'Show all');
    showAll.type = 'button';
    showAll.addEventListener('click', function () { applyAll(false); });

    var hideAll = el('button', 'cal-filter__reset', 'Hide all');
    hideAll.type = 'button';
    hideAll.addEventListener('click', function () { applyAll(true); });

    // a button that would change nothing is disabled, so the current state of
    // the whole set is readable without counting chips
    function paintBulk() {
      var hidden = hiddenCount();
      showAll.disabled = hidden === 0;
      hideAll.disabled = hidden === calendars.length;
      if (foldCount) {
        foldCount.textContent = hidden ? (calendars.length - hidden) + ' of ' + calendars.length + ' shown'
                                       : 'all ' + calendars.length + ' shown';
      }
    }
    paintBulk();
    repaintChips = function () { painters.forEach(function (repaint) { repaint(); }); paintBulk(); };

    chips.appendChild(showAll);
    chips.appendChild(hideAll);

    box.hidden = false;
  }

  /* ------------------------------------------------------------------- load */

  discover().then(function (calendars) {
    if (!calendars.length) {
      fail('No calendar files were found.');
      return;
    }

    return Promise.all(calendars.map(function (cal) {
      // the API's copy first, then the published file; a remote url last, as it
      // only works if that host sends CORS
      var addresses = [];
      if (cal.api) { addresses.push(cal.api); }
      if (cal.file) { addresses.push(DIR + cal.file); }
      if (cal.url) { addresses.push(cal.url); }

      function attempt(i) {
        if (i >= addresses.length) {
          throw new Error((cal.name || 'calendar') + ': no source could be read');
        }
        return fetch(addresses[i], { cache: 'no-cache' })
          .then(function (r) {
            if (!r.ok) { throw new Error('HTTP ' + r.status); }
            return r.text();
          })
          .catch(function (err) {
            if (i + 1 < addresses.length) {
              console.warn('calendar: ' + addresses[i] + ' failed (' + err.message +
                           '), trying the next source');
              return attempt(i + 1);
            }
            throw new Error(addresses[i] + ': ' + err.message);
          });
      }

      return attempt(0)
        .then(function (text) { return { cal: cal, text: text }; })
        .catch(function (err) { console.warn('calendar:', err.message); return null; });
    })).then(function (loaded) {
      loaded = loaded.filter(Boolean);
      if (!loaded.length) { fail('The calendars could not be loaded.', null, calendars); return; }

      // "today" is today in New Zealand, wherever the visitor is
      var now = new Date();
      var windowEnd = addMonths(nzWallFromInstant(now), MONTHS_AHEAD);
      var startOfToday = nzToday(now);
      var windowStart = MONTHS_BACK ? addMonths(startOfToday, -MONTHS_BACK) : startOfToday;

      var items = [];
      var byKey = {};
      var sources = [];

      loaded.forEach(function (entry) {
        var name = calendarName(entry.text, entry.cal.name);
        entry.cal.name = name;
        if (sources.indexOf(name) < 0) { sources.push(name); }

        parseEvents(entry.text).forEach(function (ev) {
          occurrences(ev, windowEnd).forEach(function (o) {
            if (o.start > windowEnd || isOver(o, windowStart)) { return; }

            var key = sameEventKey(ev.summary, o.start);
            var already = byKey[key];
            if (already) {
              // one card, badged with every calendar that carries it
              var listed = already.sources.some(function (src) { return src.name === name; });
              if (!listed) {
                already.sources.push({ name: name, colour: entry.cal.colour, file: entry.cal.file });
              }
              // a thinner copy should not lose detail the other one had
              if (!already.location && ev.location) { already.location = ev.location; }
              if (!already.description && ev.description) { already.description = ev.description; }
              if (!already.url && ev.url) { already.url = ev.url; }
              return;
            }

            var item = {
              start: o.start,
              duration: o.duration,
              allDay: ev.start.allDay,
              summary: ev.summary,
              location: ev.location,
              description: ev.description,
              url: ev.url,
              uid: ev.uid,
              sources: [{ name: name, colour: entry.cal.colour, file: entry.cal.file }]
            };
            byKey[key] = item;
            items.push(item);
          });
        });
      });

      items.sort(function (a, b) { return a.start - b.start; });

      allItems = items;
      showSources = sources.length > 1;
      todayStart = startOfToday;
      calendarCount = loaded.length;

      loadHidden();
      // a calendar that has gone away should not stay switched off for ever
      Object.keys(hiddenNames).forEach(function (name) {
        if (!sources.some(function (s) { return s === name; })) { delete hiddenNames[name]; }
      });

      CALS = sources.slice();
      var linked = filtersFromAddress();
      buildFilter(loaded.map(function (entry) { return entry.cal; }));
      buildSearch();
      refresh();
      if (linked) { writeFilters(); }       // tidied: a calendar no longer here is dropped
      listCalendars(calendars);
      // a link to one event: shown and marked (and again on Back or Forward)
      // a link to one event: it in a card at the top, and marked in the agenda below
      // (scrolled to there only when the card can't show it)
      markTarget(false);
      if (!showShared()) { markTarget(true); }
      // signed-in staff: draw it again with an Edit button on each event
      checkStaff(function () { refresh(); markTarget(false); showShared(); });
      window.addEventListener('hashchange', function () {
        if (!ADDR) { return; }
        if (ADDR.parseEvent(location.hash)) {             // its month opened if need be
          refresh();
          markTarget(false);
          if (showShared()) { window.scrollTo(0, 0); } else { markTarget(true); }
          return;
        }
        hideShared();
        if (/^#[^/]/.test(location.hash)) { return; }      // an in-page anchor
        if (filtersFromAddress()) { writeFilters(); }
        else {                                               // back to the plain page
          loadHidden(); searchText = ''; period = '';
          if (searchInput) { searchInput.value = ''; }
          if (searchClear) { searchClear.hidden = true; }
        }
        repaintChips();
        refresh();
      });
    });
  }).catch(function (err) {
    fail('The calendar could not be loaded.', err && err.message);
  });

}());
