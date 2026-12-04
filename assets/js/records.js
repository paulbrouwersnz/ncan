(function () {
  'use strict';

  /* The record book ---------------------------------------------------
     The records are kept on the club's server (the ncan-api project's
     ncan/records.py) and read from GET /v1/records: the current records,
     with holders named in the style the committee chooses. The committee
     ratifies new records there; nothing about them is kept on the website. */

  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var DATA_URL = (local ? 'http://' + location.hostname + ':8765/v1' : 'https://api.ncan.nz/v1') + '/records';
  var out = document.getElementById('records-out');
  var status = document.getElementById('records-status');
  var updated = document.getElementById('records-updated');
  var gradeSel = document.getElementById('filter-grade');
  var genderSel = document.getElementById('filter-gender');
  var textInput = document.getElementById('filter-text');
  var exportBtn = document.getElementById('export-csv');

  var all = [];
  var shown = [];

  /* Event order -------------------------------------------------------
     Events are grouped, and the groups run in a fixed sequence, so every
     grade reads the same way. Within a group, running events sort by
     distance and field events by discipline then implement weight -
     numerically, so 800m comes before 1500m and Shot Put 1 kg before
     1.5 kg, which alphabetical sorting gets wrong.

     To change the running order, reorder GROUPS. To change the order of
     disciplines inside Throws or Jumps, reorder SUB_ORDER. */
  var GROUPS = ['Sprints', 'Hurdles', 'Relays', 'Distance', 'Walks',
                'Throws', 'Jumps', 'Other'];

  var SUB_ORDER = {
    Throws: ['discus', 'shot put', 'javelin', 'hammer'],
    Jumps: ['long jump', 'high jump', 'triple jump', 'pole vault']
  };

  // the longest sprint; anything further is a distance event
  var SPRINT_LIMIT = 400;

  function groupOf(event) {
    var e = event.toLowerCase();
    // order matters: "1200m Walk" and "80m Hurdle" both start with a
    // distance, so they have to be claimed before the numeric test
    if (e.indexOf('relay') !== -1) { return 'Relays'; }
    if (e.indexOf('hurdle') !== -1) { return 'Hurdles'; }
    if (e.indexOf('walk') !== -1) { return 'Walks'; }
    if (e.indexOf('steeple') !== -1) { return 'Distance'; }
    if (/jump|vault/.test(e)) { return 'Jumps'; }
    if (/discus|shot put|javelin|hammer/.test(e)) { return 'Throws'; }
    var m = /^(\d+(?:\.\d+)?)\s*m\b/.exec(e);
    if (m) { return Number(m[1]) <= SPRINT_LIMIT ? 'Sprints' : 'Distance'; }
    return 'Other';
  }

  function distanceOf(event) {
    var m = /(\d+(?:\.\d+)?)\s*m\b/.exec(event.toLowerCase());
    return m ? Number(m[1]) : 0;
  }

  /* "Shot Put 1.5 kg" -> 1500, "Discus 500 g" -> 500, so the implements
     sort lightest first instead of by the text of the number. */
  function weightOf(event) {
    var m = /(\d+(?:\.\d+)?)\s*(kg|g)\b/i.exec(event);
    if (!m) { return 0; }
    return Number(m[1]) * (m[2].toLowerCase() === 'kg' ? 1000 : 1);
  }

  function subIndex(group, event) {
    var list = SUB_ORDER[group];
    if (!list) { return 0; }
    var e = event.toLowerCase();
    for (var i = 0; i < list.length; i += 1) {
      if (e.indexOf(list[i]) !== -1) { return i; }
    }
    return list.length;
  }

  function compareEvents(a, b) {
    var ga = groupOf(a), gb = groupOf(b);
    if (ga !== gb) { return GROUPS.indexOf(ga) - GROUPS.indexOf(gb); }
    var sa = subIndex(ga, a), sb = subIndex(gb, b);
    if (sa !== sb) { return sa - sb; }
    var da = distanceOf(a), db = distanceOf(b);
    if (da !== db) { return da - db; }
    var wa = weightOf(a), wb = weightOf(b);
    if (wa !== wb) { return wa - wb; }
    return a.localeCompare(b);
  }

  /* Two athletes sharing a record stay together, oldest mark first. */
  function compareRecords(a, b) {
    return compareEvents(a.event, b.event)
        || (a.date || '').localeCompare(b.date || '');
  }

  function text(tag, cls, value) {
    var el = document.createElement(tag);
    if (cls) { el.className = cls; }
    if (value !== undefined && value !== null) { el.textContent = value; }
    return el;
  }

  /* 2025-03-02 -> 2 March 2025. Built from the parts rather than parsed
     as a Date, so a browser cannot shift it by a timezone. */
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

  function prettyDate(iso) {
    if (!iso) { return ''; }
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) { return iso; }
    return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  }

  /* a relay: its team name, its runners, or "NCAN A: A One, B Two, C Three, D Four" */
  function athleteText(record) {
    var names = (record.athletes || []).join(', ');
    if (record.team) { return names ? record.team + ': ' + names : record.team; }
    return names;
  }

  function matches(record, grade, gender, needle) {
    if (grade && String(record.grade) !== grade) { return false; }
    if (eventPart && eventSlug(record.event) !== eventPart) { return false; }
    if (gender && record.gender !== gender) { return false; }
    if (!needle) { return true; }
    var hay = [record.event, athleteText(record), record.venue,
               record.performance, prettyDate(record.date)]
              .join(' ').toLowerCase();
    return hay.indexOf(needle) !== -1;
  }

  function weightText(w) {
    var m = /^([\d.]+)kg$/.exec(w || '');
    if (!m) { return w; }
    return Number(m[1]) < 1 ? Math.round(Number(m[1]) * 1000) + ' g' : Number(m[1]) + ' kg';
  }

  function buildRow(record) {
    var tr = document.createElement('tr');

    var th = text('th', 'records-event');
    th.setAttribute('scope', 'row');
    // the event links to this one record: its grade, girls or boys, and event
    if (ADDR) {
      var a = text('a', 'records-event__link', record.event);
      a.href = recordAddress(record);
      a.title = 'Link to this record';
      th.appendChild(a);
    } else { th.textContent = record.event; }
    tr.appendChild(th);

    var who = text('td', null, athleteText(record));
    who.setAttribute('data-label', 'Athlete');
    if ((record.athletes || []).length > 1 || record.team) { who.className = 'records-team'; }
    tr.appendChild(who);

    var perf = text('td', 'records-perf', record.performance);
    perf.setAttribute('data-label', 'Result');
    // ratified knowing the wind was over +2.0
    if (record.wind_aided) {
      perf.appendChild(text('span', 'records-perf__note', 'wind-aided, over the +2.0 limit.'));
    }
    if (record.weight_assumed) {
      perf.appendChild(text('span', 'records-perf__note', 'weight assumed: the usual ' + weightText(record.weight_assumed) +
        ' for grade ' + record.grade + '; not shown in the results'));
    }
    tr.appendChild(perf);

    // the date carries the link to the official results, when we have one
    var when = text('td', 'records-date');
    when.setAttribute('data-label', 'Date');
    if (record.source) {
      var a = document.createElement('a');
      a.className = 'records-source';
      a.href = record.source;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = prettyDate(record.date);
      // the club's own copy, when the records are served from it
      a.title = record.original && record.source !== record.original ?
        'The club’s copy of the official results for this record' : 'Official results for this record';
      when.appendChild(a);
    } else {
      when.textContent = prettyDate(record.date);
    }
    // the record's other evidence (another results page, a report), numbered
    (record.more_sources || []).forEach(function (u, i) {
      var m = document.createElement('a');
      m.className = 'records-source records-source--more';
      m.href = u;
      m.target = '_blank';
      m.rel = 'noopener';
      m.textContent = String(i + 2);
      m.title = 'More evidence for this record';
      m.setAttribute('aria-label', 'More evidence for this record (' + (i + 2) + ')');
      when.appendChild(document.createTextNode(' '));
      when.appendChild(m);
    });
    tr.appendChild(when);

    var where = text('td', null, record.venue);
    where.setAttribute('data-label', 'Meeting');
    tr.appendChild(where);

    return tr;
  }

  function buildTable(caption, rows) {
    var wrap = text('div', 'table-wrap');
    var table = text('table', 'schedule records-table');

    var cap = text('caption', null, caption);
    table.appendChild(cap);

    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    ['Event', 'Athlete', 'Result', 'Date', 'Meeting'].forEach(function (label) {
      var th = text('th', null, label);
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    var lastGroup = null;
    rows.forEach(function (r) {
      var group = groupOf(r.event);
      if (group !== lastGroup) {
        // reuses the banding the training table already uses
        var band = text('tr', 'schedule__band');
        var bth = text('th', null, group);
        bth.setAttribute('scope', 'colgroup');
        bth.colSpan = 5;
        band.appendChild(bth);
        tbody.appendChild(band);
        lastGroup = group;
      }
      tbody.appendChild(buildRow(r));
    });
    table.appendChild(tbody);

    wrap.appendChild(table);
    return wrap;
  }

  /* The button says what will come out, because the export follows the
     filter rather than always writing the whole book. */
  function updateExportLabel() {
    if (!shown.length) {
      exportBtn.textContent = 'Nothing to download';
      exportBtn.disabled = true;
      return;
    }
    exportBtn.disabled = false;
    exportBtn.textContent = shown.length === all.length
      ? 'Download all ' + all.length + ' records'
      : 'Download these ' + shown.length + ' records';
  }

  /* The address says the filters, so a list of records can be shared:
     /records/#/grade-12/girls/search/javelin (assets/js/filter-address.js).
     A part the page doesn't know is ignored. */
  var ADDR = window.NCANFilterAddress;
  // one record: /records/#/grade-12/girls/long-jump (the event in lowercase words)
  var eventPart = '';
  function eventSlug(event) { return ADDR ? ADDR.slug(event) : ''; }
  /* The API's sharing page for one record (https://api.ncan.nz/records/grade-12/girls/
     long-jump), which link previews read and which sends a browser on here, while the
     API says it's on (share_base); otherwise this page's own address. */
  var shareBase = null;
  function shareLink(address) {
    if (shareBase && /^#\/grade-\d{1,2}\/(?:girls|boys)\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(address)) {
      return shareBase + address.slice(2);
    }
    return location.origin + location.pathname + address;
  }
  function recordAddress(r) { return ADDR.build(['grade-' + r.grade, r.gender, eventSlug(r.event)], ''); }
  function address() {
    var parts = [];
    if (gradeSel.value) { parts.push('grade-' + gradeSel.value); }
    if (genderSel.value) { parts.push(genderSel.value); }
    if (eventPart) { parts.push(eventPart); }
    return ADDR.build(parts, textInput.value);
  }
  function fromAddress() {
    var a = ADDR.parse(location.hash), grade = '', gender = '', ev = '';
    a.parts.forEach(function (part) {
      var g = /^grade-(\d+)$/.exec(part);
      if (g && !grade && Array.prototype.some.call(gradeSel.options, function (o) { return o.value === g[1]; })) { grade = g[1]; }
      else if (!gender && ADDR.gender(part)) { gender = ADDR.gender(part); }
      else if (!ev && all.some(function (r) { return eventSlug(r.event) === part; })) { ev = part; }
    });
    gradeSel.value = grade; genderSel.value = gender; textInput.value = a.search; eventPart = ev;
  }

  function render() {
    if (ADDR) { ADDR.write(address()); }
    var grade = gradeSel.value;
    var gender = genderSel.value;
    var needle = textInput.value.trim().toLowerCase();

    shown = all.filter(function (r) { return matches(r, grade, gender, needle); });

    out.textContent = '';
    updateExportLabel();

    if (!shown.length) {
      status.textContent = 'No records match that. Try a different grade or search.';
      if (eventPart) {
        status.appendChild(document.createTextNode(' '));
        var all2 = text('button', 'link-button', 'Show every event');
        all2.type = 'button';
        all2.addEventListener('click', function () { eventPart = ''; render(); });
        status.appendChild(all2);
      }
      return;
    }

    var grades = [];
    shown.forEach(function (r) {
      if (grades.indexOf(r.grade) === -1) { grades.push(r.grade); }
    });
    grades.sort(function (a, b) { return a - b; });

    grades.forEach(function (g) {
      var block = text('div', 'records-grade');
      var heading = text('h3', 'records-grade__head', 'Grade ' + g);
      block.appendChild(heading);

      ['girls', 'boys'].forEach(function (gen) {
        var rows = shown.filter(function (r) {
          return r.grade === g && r.gender === gen;
        });
        if (!rows.length) { return; }
        rows.sort(compareRecords);
        var label = gen === 'girls' ? 'Girls' : 'Boys';
        block.appendChild(buildTable(label + ' — grade ' + g, rows));
      });

      out.appendChild(block);
    });

    status.textContent = shown.length === all.length
      ? 'Showing all ' + all.length + ' records.'
      : 'Showing ' + shown.length + ' of ' + all.length + ' records.';
    // a QR code for this list, for a newsletter or the clubrooms wall (link-qr.js)
    var qr = window.NCANLinkQR && NCANLinkQR.button(function () { return location.href; }, 'Club records', 'link-button');
    if (qr) { qr.textContent = 'QR code'; status.appendChild(document.createTextNode(' ')); status.appendChild(qr); }
    if (eventPart) {
      // one record: Copy link gives its sharing page while the API has it on, so a
      // link preview shows the record (shareLink)
      if (gradeSel.value && genderSel.value && navigator.clipboard && navigator.clipboard.writeText) {
        status.appendChild(document.createTextNode(' '));
        var copy = text('button', 'link-button', 'Copy link');
        copy.type = 'button';
        copy.addEventListener('click', function () {
          navigator.clipboard.writeText(shareLink(location.hash)).then(function () {
            copy.textContent = 'Link copied';
            setTimeout(function () { copy.textContent = 'Copy link'; }, 2000);
          }, function () { copy.textContent = 'Copy the address bar'; });
        });
        status.appendChild(copy);
      }
      status.appendChild(document.createTextNode(' '));
      var every = text('button', 'link-button', 'Show every event');
      every.type = 'button';
      every.addEventListener('click', function () { eventPart = ''; render(); });
      status.appendChild(every);
    }
  }

  /* Spreadsheet export ------------------------------------------------
     CSV rather than .xlsx: it opens in Excel, Numbers and Sheets alike,
     and needs no library. The leading BOM is what makes Excel read it as
     UTF-8 - without it, Ngā Puna Wai arrives mangled. */
  function csvCell(value) {
    var s = value === null || value === undefined ? '' : String(value);
    if (/[",\r\n]/.test(s)) { return '"' + s.replace(/"/g, '""') + '"'; }
    return s;
  }

  function exportCsv() {
    var rows = [['Grade', 'Girls/Boys', 'Group', 'Event', 'Athlete', 'Result',
                 'Date', 'Meeting', 'Results link']];

    // same order as the page, so the spreadsheet reads the same way
    shown.slice().sort(function (a, b) {
      return a.grade - b.grade
          || b.gender.localeCompare(a.gender)   // girls before boys
          || compareRecords(a, b);
    }).forEach(function (r) {
      rows.push([r.grade, r.gender === 'girls' ? 'Girls' : 'Boys',
                 groupOf(r.event), r.event,
                 athleteText(r), r.performance, r.date || '', r.venue || '',
                 r.source || '']);
    });

    var csv = rows.map(function (row) {
      return row.map(csvCell).join(',');
    }).join('\r\n');

    // The local date (toISOString gives UTC: yesterday before midday in NZ).
    var now = new Date();
    var stamp = now.getFullYear() + '-' +
                ('0' + (now.getMonth() + 1)).slice(-2) + '-' +
                ('0' + now.getDate()).slice(-2);
    var bits = ['ncan-childrens-records'];
    if (gradeSel.value) { bits.push('grade-' + gradeSel.value); }
    if (genderSel.value) { bits.push(genderSel.value); }
    var needle = textInput.value.trim().toLowerCase()
                   .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (needle) { bits.push(needle.slice(0, 24)); }
    bits.push(stamp);
    var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = bits.join('-') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  if (!window.fetch) {
    status.textContent = 'This browser cannot load the records. Please try another browser.';
    return;
  }

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) { throw new Error('HTTP ' + res.status); }
      return res.json();
    })
    .then(function (data) {
      all = data.records || [];
      if (typeof data.share_base === 'string' && /^https?:\/\/[^\s"'<>]+\/records\/$/.test(data.share_base)) {
        shareBase = data.share_base;
      }
      if (!all.length) { throw new Error('no records yet'); }

      (data.grades || []).forEach(function (g) {
        var opt = document.createElement('option');
        opt.value = String(g);
        opt.textContent = 'Grade ' + g;
        gradeSel.appendChild(opt);
      });

      if (data.updated) {
        updated.textContent = 'Records last updated ' + prettyDate(data.updated) + '.';
      }
      if (all.some(function (r) { return r.wind_aided; })) {
        updated.textContent += ' Wind-aided: a following wind over 2.0 metres a second helps too much for the result ' +
          'to be generally accepted as a record; the club committee chose to ratify it.';
      }

      [gradeSel, genderSel].forEach(function (el) {
        el.addEventListener('change', render);
      });
      textInput.addEventListener('input', render);
      exportBtn.addEventListener('click', exportCsv);

      // the filters a link gives (and Back or Forward, or an address typed in)
      if (ADDR) {
        fromAddress();
        window.addEventListener('hashchange', function () {
        if (/^#[^/]/.test(location.hash)) { return; }   // a link within the page (#main, #records)
        fromAddress(); render();
      });
      }
      render();
    })
    .catch(function (err) {
      status.textContent = 'Sorry, the records could not be loaded (' + err.message
        + '). Please try again, or contact the club.';
      exportBtn.disabled = true;
    });
}());
