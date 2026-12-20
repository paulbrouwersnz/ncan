/* New record events (admin/records): for the committee and club administrators.
   GET /v1/records/new-events: events a club athlete or club relay team has a
   wind-legal result in that the record book doesn't list for that grade and
   gender, and those the committee declined. POST .../accept {key},
   .../decline {key, why}, .../reopen {key}. The section stays hidden for anyone
   else (the API answers 403). The helpers have no DOM, for tests/js. */
(function (root) {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function shortDate(iso) {
    if (!iso) { return ''; }
    var p = String(iso).slice(0, 10).split('-');
    return +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  // "Grade 11 girls: 300m Hurdles"
  function slotTitle(s) { return 'Grade ' + s.grade + ' ' + s.gender + ': ' + s.event; }

  // "Best 51.50, Amy Able, 10 Nov 2024 (Interclub) · run 2 times · new to the book"
  function slotLine(s) {
    var bits = [];
    if (s.best) {
      bits.push('Best ' + s.best.mark + ', ' + s.best.who + ', ' + shortDate(s.best.date) +
        (s.best.meeting ? ' (' + s.best.meeting + ')' : ''));
    } else {
      bits.push('No result on file now');
    }
    if (s.results) { bits.push('run ' + s.results + (s.results === 1 ? ' time' : ' times')); }
    if (s.new) { bits.push('new to the book'); }
    return bits.join(' · ');
  }

  function declinedLine(d) {
    if (!d) { return ''; }
    return 'Declined by ' + String(d.by || '').split('@')[0] + ', ' + shortDate(d.at) + ': ' + d.why;
  }

  var helpers = { slotTitle: slotTitle, slotLine: slotLine, declinedLine: declinedLine, shortDate: shortDate };
  if (typeof module !== 'undefined' && module.exports) { module.exports = helpers; return; }

  var doc = root.document;
  function el(tag, cls, value) {
    var e = doc.createElement(tag);
    if (cls) { e.className = cls; }
    if (value !== undefined && value !== null) { e.textContent = value; }
    return e;
  }
  function button(label, cls) {
    var b = el('button', 'btn btn--sm ' + (cls || 'btn--ghost'), label);
    b.type = 'button';
    return b;
  }

  var section = doc.getElementById('rec-new-events');
  var out = doc.getElementById('rec-new-events-out');
  var status = doc.getElementById('rec-new-events-status');
  if (!section || !root.NCAN) { return; }

  function send(action, body, said) {
    said.textContent = 'Saving…';
    return root.NCAN.send('/records/new-events/' + action, body).then(function (r) {
      if (r.status !== 200) { said.textContent = (r.body && r.body.error) || 'Sorry, that didn’t work.'; return; }
      draw(r.body);
      status.textContent = action === 'accept' ? 'Added to the book: its best result is proposed after the next collect.'
        : action === 'decline' ? 'Declined: kept on the declined list below.' : 'Reopened: suggested again.';
    }, function (err) { said.textContent = err.message; });
  }

  function row(s, declined) {
    var li = el('li', 'rec-new-event');
    var head = el('p', 'rec-new-event__title');
    head.appendChild(el('strong', null, cap(slotTitle(s))));
    li.appendChild(head);
    var line = el('p', 'rec-new-event__line', slotLine(s));
    if (s.best && s.best.source) {
      line.appendChild(doc.createTextNode(' · '));
      var a = el('a', null, 'Result');
      a.href = s.best.source; a.target = '_blank'; a.rel = 'noopener';
      line.appendChild(a);
    }
    li.appendChild(line);
    if (declined) { li.appendChild(el('p', 'rec-new-event__line', declinedLine(s.declined))); }
    var btns = el('div', 'rec-new-event__btns');
    var said = el('span', 'access-status');
    said.setAttribute('role', 'status');
    if (declined) {
      var re = button('Reopen');
      re.addEventListener('click', function () { re.disabled = true; send('reopen', { key: s.key }, said); });
      btns.appendChild(re);
    } else {
      var add = button('Add to the book', 'btn--accent');
      add.addEventListener('click', function () { add.disabled = true; send('accept', { key: s.key }, said); });
      var no = button('Decline');
      no.addEventListener('click', function () {
        no.hidden = true;
        var why = el('input');
        why.type = 'text'; why.maxLength = 300; why.placeholder = 'Why (kept with it)';
        why.setAttribute('aria-label', 'Why decline ' + slotTitle(s));
        var go = button('Decline');
        go.addEventListener('click', function () {
          if (!why.value.trim()) { said.textContent = 'Say why, in a few words.'; why.focus(); return; }
          go.disabled = true;
          send('decline', { key: s.key, why: why.value.trim() }, said);
        });
        btns.insertBefore(why, said);
        btns.insertBefore(go, said);
        why.focus();
      });
      btns.appendChild(add);
      btns.appendChild(no);
    }
    btns.appendChild(said);
    li.appendChild(btns);
    return li;
  }

  function draw(data) {
    out.textContent = '';
    var sug = data.suggested || [], dec = data.declined || [];
    if (!sug.length) { out.appendChild(el('p', 'mem-help', 'Nothing to suggest: every result is in an event the book lists.')); }
    if (sug.length) {
      var ul = el('ul', 'rec-new-events');
      sug.forEach(function (s) { ul.appendChild(row(s, false)); });
      out.appendChild(ul);
    }
    if (dec.length) {
      var box = el('details', 'rec-new-events__declined');
      box.appendChild(el('summary', null, 'Declined record events (' + dec.length + ')'));
      var dl = el('ul', 'rec-new-events');
      dec.forEach(function (s) { dl.appendChild(row(s, true)); });
      box.appendChild(dl);
      out.appendChild(box);
    }
  }

  root.NCAN.get('/records/new-events').then(function (data) {
    section.hidden = false;
    draw(data);
  }, function () { /* not the committee, or not signed in: the section stays hidden */ });
})(this);
