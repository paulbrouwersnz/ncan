/*
  chat-events.js - a team's events, who's going, the volunteer roster, my
  volunteer jobs and training blocks, in the team chat on the website (/chat/),
  as in the club's app. From the club's API (ncan-api's docs/API.md: "A team's
  events and who's going", "From the club calendar", "Volunteer roster",
  "Training blocks"). The API decides who may do what; this only shows what it's
  given, and hides what the API doesn't have yet (a 404).

  chat.js calls ChatEvents(kit) once, with its own helpers (el, btn, ask, ...),
  and shows these pages for their addresses (chat-util.js):
    team/12/events            the team's events; managers add one, or one from the club calendar
    team/12/event/5           one event: answering for me and my children, who's going;
                              managers change or cancel it
    team/12/event/5/roster    its volunteer roster: saying whether I can help, taking and
                              giving back a job, swaps; managers set the jobs, assign,
                              fill fairly, publish, ask the team, check in, undo
    jobs                      my volunteer jobs, the events I can help at, and a calendar feed
    training                  training blocks: paying for one (Stripe's page), and coaches
                              setting them up
  It also gives chat.js calendarPick(teamId), for the chat's /calendar, and commandPick(kind,
  teamId), for /recap, /share, /training and /remind.
*/
(function (root) {
  'use strict';

  root.ChatEvents = function (kit) {
    var U = kit.U, el = kit.el, btn = kit.btn, link = kit.link, avatar = kit.avatar, ask = kit.ask,
      tell = kit.tell, said = kit.said, bad = kit.bad, sending = NCANUI.sending, errorText = kit.errorText, plural = kit.plural;
    var seenBadge = kit.seenBadge, seenDialog = kit.seenDialog;

    /* Dialogs: a form, and choosing one of a list ------------------------------ */
    function dialog(title, text) {
      // the same look as the site's own dialog (ui.js, NCANUI.ask)
      var d = el('dialog', 'dialog ui-dialog');
      d.setAttribute('aria-labelledby', 'chat-dialog-head');
      var form = el('form', 'dialog-form');
      form.method = 'dialog';
      var head = el('div', 'dialog-form__head');
      head.appendChild(el('h2', null, title)).id = 'chat-dialog-head';
      form.appendChild(head);
      if (text) { form.appendChild(el('p', 'ui-dialog__text', text)); }
      d.appendChild(form);
      return { d: d, form: form };
    }

    // fields: [{name, label, type, value, required, max, multiline, min, step, options: [[value, label]]}]
    // resolves to {name: value} or null
    function formDialog(opts) {
      return new Promise(function (resolve) {
        var x = dialog(opts.title, opts.text);
        var inputs = {};
        opts.fields.forEach(function (f, i) {
          var p = el('p', 'field');
          var id = 'chat-form-' + i;
          var lab = el('label', null, f.label);
          lab.htmlFor = id;
          var input;
          if (f.options) {
            input = el('select');
            f.options.forEach(function (o) {
              var op = el('option', null, o[1]);
              op.value = o[0];
              input.appendChild(op);
            });
          } else if (f.type === 'checkbox') {
            input = el('input');
            input.type = 'checkbox';
            input.checked = !!f.value;
            p.className = 'field chat-check';
          } else {
            input = el(f.multiline ? 'textarea' : 'input');
            if (!f.multiline) { input.type = f.type || 'text'; }
            input.maxLength = f.max || 200;
            if (f.min !== undefined) { input.min = f.min; }
            if (f.step !== undefined) { input.step = f.step; }
          }
          input.id = id;
          if (f.type !== 'checkbox' && f.value !== undefined && f.value !== null) { input.value = f.value; }
          if (f.required) { input.required = true; }
          inputs[f.name] = input;
          if (f.type === 'checkbox') { lab.insertBefore(input, lab.firstChild); p.appendChild(lab); }
          else { p.appendChild(lab); p.appendChild(input); }
          if (f.hint) { p.appendChild(el('span', 'field__hint', f.hint)); }
          x.form.appendChild(p);
        });
        var acts = el('p', 'ui-dialog__acts');
        var no = btn('Cancel', 'btn btn--ghost btn--sm');
        var yes = el('button', 'btn btn--sm', opts.ok || 'Save');
        yes.type = 'submit';
        acts.appendChild(no);
        acts.appendChild(yes);
        x.form.appendChild(acts);
        document.body.appendChild(x.d);
        var answer = null;
        no.addEventListener('click', function () { x.d.close(); });
        x.form.addEventListener('submit', function (e) {
          e.preventDefault();
          var out = {};
          for (var i = 0; i < opts.fields.length; i++) {
            var f = opts.fields[i], input = inputs[f.name];
            var v = f.type === 'checkbox' ? input.checked : String(input.value).trim();
            if (f.required && !v) { input.focus(); return; }
            out[f.name] = v;
          }
          answer = out;
          x.d.close();
        });
        x.d.addEventListener('close', function () { x.d.remove(); resolve(answer); });
        x.d.showModal();
        var first = x.form.querySelector('input, select, textarea');
        (first || yes).focus();
      });
    }

    // the same fields, filled in with what was typed before (v), for a form shown again
    var STILL_HERE = ' What you typed is still here.';
    function refill(fields, v) {
      if (v) { fields.forEach(function (f) { if (v[f.name] !== undefined) { f.value = v[f.name]; } }); }
      return fields;
    }

    // options: [{value, label, sub, mark}]; resolves to the value chosen, or null
    function choose(opts) {
      return new Promise(function (resolve) {
        var x = dialog(opts.title, opts.text);
        var ul = el('ul', 'chat-choose');
        var answer = null;
        if (!opts.options.length) { ul.appendChild(el('li', 'chat-said', opts.empty || 'Nothing to choose from.')); }
        opts.options.forEach(function (o) {
          var li = el('li');
          var b = btn('', 'chat-choose__item', function () { answer = o.value; x.d.close(); });
          if (o.mark) { b.appendChild(el('span', 'chat-choose__mark chat-choose__mark--' + o.mark.kind, o.mark.text)); }
          b.appendChild(el('strong', null, o.label));
          if (o.sub) { b.appendChild(el('span', null, o.sub)); }
          li.appendChild(b);
          ul.appendChild(li);
        });
        x.form.appendChild(ul);
        var acts = el('p', 'ui-dialog__acts');
        var no = btn('Cancel', 'btn btn--ghost btn--sm', function () { x.d.close(); });
        acts.appendChild(no);
        x.form.appendChild(acts);
        document.body.appendChild(x.d);
        x.d.addEventListener('close', function () { x.d.remove(); resolve(answer); });
        x.d.showModal();
        (ul.querySelector('button') || no).focus();
      });
    }

    function card(title) {
      var c = el('div', 'chat-card');
      if (title) { c.appendChild(el('h3', null, title)); }
      return c;
    }

    function loading(box, text) {
      box.textContent = '';
      box.appendChild(el('p', 'chat-said', text || 'Loading…'));
    }

    function failed(box, err, notThere) {
      box.textContent = '';
      box.appendChild(el('p', 'chat-said', err && err.status === 404 ? notThere : (err && err.message) || 'It couldn’t be loaded.'));
    }

    // a group of buttons that act as one choice (aria-pressed on the chosen one)
    function choice(values, current, onPick) {
      var g = el('span', 'chat-choice');
      g.setAttribute('role', 'group');
      values.forEach(function (v) {
        var b = btn(v.label, 'btn btn--sm chat-choice__btn' + (v.value === current ? ' chat-choice__btn--on' : ' btn--ghost'),
          function () { onPick(v.value === current ? null : v.value, b); });
        b.setAttribute('aria-pressed', v.value === current ? 'true' : 'false');
        g.appendChild(b);
      });
      return g;
    }

    function startsOf(day, time) { return time ? day + 'T' + time : day; }

    function eventFields(ev, linked) {
      var starts = String((ev && ev.starts) || '');
      var f = [];
      if (!linked) {
        f.push({ name: 'title', label: 'What', required: true, max: 80, value: ev && ev.title,
                 hint: 'A meeting, a training, a trip' });
        f.push({ name: 'day', label: 'Day', type: 'date', required: true, value: starts.slice(0, 10) || null });
        f.push({ name: 'time', label: 'Time (optional)', type: 'time', value: starts.slice(11, 16) || null });
        f.push({ name: 'place', label: 'Where (optional)', max: 120, value: ev && ev.place });
      }
      f.push({ name: 'notes', label: 'Notes (optional)', multiline: true, max: 1000, value: ev && ev.notes });
      return f;
    }

    /* The club calendar, for /calendar and the events page --------------------- */
    // resolves to the team's event made (or already there), or null
    // what the chat's /recap, /share, /training and /remind offer to choose from; resolves to
    // the one chosen (for chat-util.js commandText) or null
    function commandPick(kind, teamId) {
      var failed = function (what) {
        return function (err) { tell(what + ' couldn’t be loaded', err.status === 404 ? 'This isn’t available yet.' : err.message); return null; };
      };
      if (kind === 'recap') {
        return NCAN.get('/recaps').then(function (doc) {
          var options = (doc.recaps || []).filter(function (x) { return x.state === 'public'; }).slice(0, 30).map(function (x) {
            var m = x.meeting || {};
            return { value: x, label: x.title, sub: [m.last || m.first ? U.longDate(m.last || m.first) : '', m.location].filter(Boolean).join(' · ') };
          });
          return choose({ title: 'Post a meeting recap', options: options, empty: 'There are no published recaps yet.' });
        }, failed('The recaps'));
      }
      if (kind === 'share') {
        return NCAN.get('/me/shares').then(function (doc) {
          var options = (doc.shares || []).filter(function (x) { return x.url && !x.removed; }).slice(0, 40).map(function (x) {
            return { value: x, label: x.title || 'Shared results', sub: [x.athlete, x.at ? U.longDate(String(x.at).slice(0, 10)) : ''].filter(Boolean).join(' · ') };
          });
          return choose({ title: 'Post a shared chart or card', options: options,
                          empty: 'Nothing shared yet. Share a chart or PB card from an athlete’s page first.' });
        }, failed('Your shared charts'));
      }
      if (kind === 'training') {
        return NCAN.get('/training').then(function (doc) {
          var options = [].concat(doc.upcoming || [], doc.past || []).filter(function (x) {
            return x.status === 'released' || x.status === 'cancelled';
          }).map(function (x) {
            return { value: x, label: U.longDate(x.date), sub: x.status === 'cancelled' ? 'Cancelled' : '' };
          });
          return choose({ title: 'Post a training plan', options: options, empty: 'No training plans are out yet.' });
        }, failed('The training plans'));
      }
      if (kind === 'remind') {
        return NCAN.get('/teams/' + teamId + '/events').then(function (doc) {
          var today = new Date().toISOString().slice(0, 10);
          var options = (doc.events || []).filter(function (x) { return !x.cancelled && String(x.starts).slice(0, 10) >= today; })
            .map(function (x) {
              return { value: Object.assign({}, x, { team: teamId }), label: x.title,
                       sub: [x.when, (x.going || 0) + ' going', (x.not_going || 0) + ' can’t make it'].filter(Boolean).join(' · ') };
            });
          return choose({ title: 'Remind the team to answer', text: 'Puts a reminder in the message box, with a link to the event.',
                          options: options, empty: 'No events coming up.' });
        }, failed('The team’s events'));
      }
      return Promise.resolve(null);
    }

    function calendarPick(teamId) {
      return NCAN.get('/teams/' + teamId + '/calendar').then(function (doc) {
        var options = [];
        U.calendarDays(doc.events).forEach(function (d) {
          d.items.forEach(function (x) {
            options.push({
              value: x, label: x.title,
              sub: [x.when || U.longDate(d.day), x.location].filter(Boolean).join(' · '),
              mark: x.linked ? { kind: 'done', text: 'Added' } : null
            });
          });
        });
        return choose({ title: 'Add an event from the club calendar',
                        text: 'The next 120 days. It’s announced to the team, and follows the calendar if it changes.',
                        options: options, empty: 'Nothing on the club calendar in the next 120 days.' });
      }, function (err) {
        tell('The club calendar couldn’t be loaded', err.status === 404 ? 'This isn’t available yet.' : err.message);
        return null;
      }).then(function (x) {
        if (!x) { return null; }
        if (x.linked) { return { id: x.linked }; }
        return calendarAdd(teamId, x);
      });
    }

    // the notes for a calendar event, then adding it. Safe to send again: the API answers with
    // the one already there. `words` and `again`: why it's asked again, and the notes typed before
    function calendarAdd(teamId, x, words, again) {
      return ask({ title: x.title, text: words || (x.when || '') + (x.location ? ' · ' + x.location : ''), value: again,
                   input: 'Notes for the team (optional)', multiline: true, max: 1000, ok: 'Add to the team' })
        .then(function (notes) {
          if (notes === null) { return null; }
          var body = { calendar: { id: x.id, start: x.start } };
          if (notes) { body.notes = notes; }
          return sending(null, function (w) { return calendarAdd(teamId, x, w, notes); }, NCAN.send('/teams/' + teamId + '/events', body), function (r) {
            if (r.status === 201 || (r.status === 409 && r.body && r.body.id)) { return r.body; }
            tell('Couldn’t add it', errorText(r));
            return null;
          });
        });
    }

    function goEvent(teamId, ev) {
      if (ev && ev.id) { location.hash = U.address({ kind: 'event', team: teamId, id: ev.id }); }
    }

    /* A team's events -------------------------------------------------------- */
    function showEvents(teamId) {
      var p = kit.pane();
      var t = kit.teamById(teamId);
      kit.paneHead(p, t ? t.name : 'Team', 'Events', ['Team', U.address({ kind: 'team', team: teamId })]);
      var body = el('div', 'chat-pane__body');
      p.appendChild(body);
      var acts = el('p', 'chat-actions');
      var box = el('div', 'chat-events');
      body.appendChild(acts);
      body.appendChild(box);
      loading(box);
      function draw() {
        NCAN.get('/teams/' + teamId + '/events').then(function (doc) {
          acts.textContent = '';
          if (doc.can_add) {
            acts.appendChild(btn('Add an event', 'btn btn--sm', function () { addEvent(teamId, draw); }));
            acts.appendChild(btn('From the club calendar', 'btn btn--ghost btn--sm', function () {
              calendarPick(teamId).then(function (ev) { goEvent(teamId, ev); });
            }));
          }
          box.textContent = '';
          var list = doc.events || [];
          if (!list.length) {
            box.appendChild(el('p', 'chat-said', doc.can_add ? 'No events yet. Add one, and the team is told in its announcements.'
              : 'No events yet. The team’s managers add them.'));
            return;
          }
          var ul = el('ul', 'chat-rows chat-event-rows');
          list.forEach(function (ev) { ul.appendChild(eventRow(teamId, ev)); });
          box.appendChild(ul);
        }, function (err) { failed(box, err, 'This team isn’t one you’re on, or it has closed.'); });
      }
      draw();
      kit.focusHead();
    }

    function eventRow(teamId, ev) {
      var li = el('li', ev.cancelled ? 'chat-event--cancelled' : null);
      var main = el('span', 'chat-event-row');
      main.appendChild(link(ev.title, U.address({ kind: 'event', team: teamId, id: ev.id })));
      main.appendChild(el('span', 'chat-rows__sub', [ev.when, ev.place].filter(Boolean).join(' · ')));
      li.appendChild(main);
      if (ev.cancelled) { li.appendChild(el('span', 'chat-tag chat-tag--warn', 'Cancelled')); }
      else {
        var counts = li.appendChild(el('span', 'chat-rows__sub', ev.going + ' going' + (ev.not_going ? ' · ' + ev.not_going + ' can’t' : '')));
        if (ev.seen && ev.seen.of) {       // managers: how many have opened (or answered) it
          counts.appendChild(document.createTextNode(' · '));
          counts.appendChild(seenBadge(ev.seen, function () { goEvent(teamId, ev); }));
        }
        var waiting = (ev.mine || []).filter(function (m) { return !m.answer; }).length;
        if (waiting) { li.appendChild(el('span', 'chat-tag chat-tag--mention', 'Answer')); }
      }
      return li;
    }

    // `words`: the club couldn't be reached last time. What was typed is kept, by team, so
    // the form can be closed to check the list (drawn again by `redraw`) and opened again
    var unsent = {};
    function addEvent(teamId, redraw, words) {
      formDialog({ title: words ? 'The event may not have been added' : 'Add an event',
                   text: words ? words + STILL_HERE : 'The team is told in its announcements, and can say who’s going.',
                   fields: refill(eventFields(null, false), unsent[teamId]), ok: 'Add' }).then(function (v) {
        if (!v) { if (words) { redraw(); } return; }
        var body = { title: v.title, starts: startsOf(v.day, v.time) };
        if (v.place) { body.place = v.place; }
        if (v.notes) { body.notes = v.notes; }
        sending(null, function (w) { unsent[teamId] = v; addEvent(teamId, redraw, w); }, NCAN.send('/teams/' + teamId + '/events', body), function (r) {
          if (r.status !== 201) { return tell('Couldn’t add it', errorText(r)); }
          delete unsent[teamId];
          goEvent(teamId, r.body);
        }, NCANUI.UNSURE);
      });
    }

    /* One event --------------------------------------------------------------- */
    function showEvent(teamId, id) {
      var p = kit.pane();
      var t = kit.teamById(teamId);
      var tools = kit.paneHead(p, 'Event', t ? t.name : null, ['All events', U.address({ kind: 'events', team: teamId })]);
      var body = el('div', 'chat-pane__body');
      p.appendChild(body);
      var status = el('p', 'chat-said');
      status.setAttribute('role', 'status');
      var box = el('div', 'chat-event');
      body.appendChild(status);
      body.appendChild(box);
      loading(box);
      var seen = { open: false };     // the who's-going card stays open across redraws
      function draw(ev) {
        var title = p.querySelector('.chat-pane__title');
        if (title) { title.textContent = ev.title; }
        box.textContent = '';
        var info = card();
        var whenP = el('p', 'chat-event__when');
        whenP.appendChild(el('strong', null, ev.when || ''));
        if (ev.place) { whenP.appendChild(document.createTextNode(' · ' + ev.place)); }
        info.appendChild(whenP);
        if (ev.cancelled) { info.appendChild(el('p', 'chat-tag chat-tag--warn', 'Cancelled')); }
        if (ev.from_calendar) {
          info.appendChild(el('p', 'note', ev.calendar_gone
            ? 'This was on the club calendar, but the calendar doesn’t have it any more. Check with the club before going.'
            : 'From the club calendar: its time and place follow the calendar.'));
        }
        if (ev.notes) { info.appendChild(el('p', 'chat-event__notes', ev.notes)); }
        if (ev.seen && ev.seen.of) {       // managers: who has opened or answered it
          var sp = info.appendChild(el('p', 'chat-event__seen'));
          sp.appendChild(seenBadge(ev.seen, function () {
            seenDialog('Seen by ' + ev.seen.n + ' of ' + ev.seen.of, ev.seen.names || [], ev.seen.not_seen || []);
          }));
          sp.appendChild(el('span', null, ' opened or answered it'));
        }
        if (ev.can_manage && !ev.cancelled) {
          var ma = el('p', 'chat-actions');
          var change = function (words, again) {
            formDialog({ title: ev.from_calendar ? 'Change the notes' : 'Change the event', text: words,
                         fields: refill(eventFields(ev, ev.from_calendar), again) }).then(function (v) {
              if (!v) { return; }
              var data = { notes: v.notes };
              if (!ev.from_calendar) {
                data.title = v.title;
                data.starts = startsOf(v.day, v.time);
                data.place = v.place;
              }
              sending(null, function (w) { change(w + STILL_HERE, v); }, NCAN.send('/events/' + ev.id, data), function (r) {
                if (r.status !== 200) { return tell('Couldn’t change it', errorText(r)); }
                draw(r.body);
                said(status, 'Saved.');
              });
            });
          };
          ma.appendChild(btn(ev.from_calendar ? 'Change the notes' : 'Change', 'btn btn--ghost btn--sm', function () { change(); }));
          ma.appendChild(btn('Cancel the event', 'btn btn--danger-ghost btn--sm', function (b) {
            ask({ title: 'Cancel ' + ev.title + '?', text: 'The team is told in its announcements. It can’t be undone.',
                  ok: 'Cancel the event', cancel: 'Keep it', danger: true }).then(function (yes) {
              if (!yes) { return; }
              sending(b, null, NCAN.send('/events/' + ev.id, { cancelled: true }), function (r) {
                if (r.status !== 200) { return tell('Couldn’t cancel it', errorText(r)); }
                draw(r.body);
              });
            });
          }));
          info.appendChild(ma);
        }
        box.appendChild(info);

        if ((ev.mine || []).length && !ev.cancelled) {
          var mc = card('Who’s going?');
          var ul = el('ul', 'chat-rows');
          ev.mine.forEach(function (m) {
            var li = el('li');
            li.appendChild(el('span', null, m.name));
            li.appendChild(choice([{ value: 'yes', label: 'Going' }, { value: 'no', label: 'Can’t make it' }], m.answer,
              function (answer, b) {
                sending(b, bad(status), NCAN.send('/events/' + ev.id + '/answer', { 'for': m['for'], answer: answer }), function (r) {
                  if (r.status !== 200) { return said(status, errorText(r), true); }
                  draw(r.body);
                  said(status, m.name + ': ' + U.answerLabel(answer) + '.');
                });
              }));
            ul.appendChild(li);
          });
          mc.appendChild(ul);
          box.appendChild(mc);
        }

        box.appendChild(rosterCard(teamId, ev));

        box.appendChild(whoCard(ev, seen));
      }
      NCAN.get('/events/' + id).then(draw, function (err) {
        failed(box, err, 'This event isn’t there any more, or isn’t on a team you’re on.');
      });
      kit.focusHead();
      return tools;
    }

    // who's going, who can't, and who hasn't answered yet: a card that opens to the names
    function whoCard(ev, seen) {
      var w = U.whoAnswered(ev);
      if (!w.listed) { return card(w.heading); }
      var c = el('details', 'chat-card chat-who');
      var sum = el('summary', 'chat-who__summary');
      sum.appendChild(el('h3', null, w.heading));
      var more = el('span', 'chat-who__more', seen.open ? 'Hide' : 'See who');
      sum.appendChild(more);
      c.appendChild(sum);
      c.open = seen.open;
      c.addEventListener('toggle', function () {
        seen.open = c.open;
        more.textContent = c.open ? 'Hide' : 'See who';
      });
      [['yes', 'Going'], ['no', 'Can’t make it'], ['none', 'Not answered yet']].forEach(function (g) {
        var list = w[g[0]];
        if (!list.length) { return; }
        c.appendChild(el('h4', 'chat-event__part chat-who__head--' + g[0], g[1] + ' (' + list.length + ')'));
        var ul = el('ul', 'chat-rows');
        list.forEach(function (x) {
          var li = el('li');
          li.appendChild(el('span', null, x.name));
          if (x.sub) { li.appendChild(el('span', 'chat-rows__sub', x.sub)); }
          ul.appendChild(li);
        });
        c.appendChild(ul);
      });
      return c;
    }

    // the event's volunteer roster: a summary and a link, once there's one to see
    function rosterCard(teamId, ev) {
      var c = card('Volunteer roster');
      c.hidden = true;
      NCAN.get('/events/' + ev.id + '/roster').then(function (r) {
        var to = U.address({ kind: 'roster', team: teamId, id: ev.id });
        var open = (r.jobs || []).reduce(function (n, j) { return n + Math.max(0, j.open); }, 0);
        var mine = (r.jobs || []).filter(function (j) { return j.people.some(function (x) { return x.me; }); });
        var line;
        if (!r.jobs.length) {
          if (!r.can_manage && !r.can_take) { return; }
          line = r.can_manage ? 'No jobs yet. List the jobs, then draft who does which.' : 'No jobs yet. Say whether you can help.';
        } else if (!r.published) {
          line = 'A draft: only the managers see it until it’s published.';
        } else {
          line = (mine.length ? 'You’re on: ' + mine.map(function (j) { return j.name; }).join(', ') + '. ' : '') +
            (open ? plural(open, 'place') + ' still open.' : 'Every place is taken.');
        }
        c.appendChild(el('p', null, line));
        c.appendChild(link(r.can_manage ? 'Open the roster' : 'See the roster', to, 'btn btn--sm'));
        c.hidden = false;
      }, function () {});
      return c;
    }

    /* The volunteer roster ------------------------------------------------------- */
    function showRoster(teamId, id) {
      var p = kit.pane();
      var t = kit.teamById(teamId);
      kit.paneHead(p, 'Volunteer roster', t ? t.name : null, ['Event', U.address({ kind: 'event', team: teamId, id: id })]);
      var body = el('div', 'chat-pane__body');
      p.appendChild(body);
      var status = el('p', 'chat-said');
      status.setAttribute('role', 'status');
      var box = el('div', 'chat-roster');
      body.appendChild(status);
      body.appendChild(box);
      loading(box);
      var path = '/events/' + id + '/roster';

      function reload() { return NCAN.get(path).then(draw, function (err) { failed(box, err, 'There’s no roster for this event, or it isn’t one you can see.'); }); }
      // send a change; the API answers with the roster, or with why not. lost(words): in place
      // of the status line, when the club can't be reached
      function act(url, payload, done, lost) {
        said(status, '');
        return sending(null, lost || bad(status), NCAN.send(url, payload || {}), function (r) {
          if (r.status >= 300) { said(status, errorText(r), true); return reload(); }
          if (r.body && r.body.jobs) { draw(r.body); } else { reload(); }
          if (done) { said(status, done); }
        });
      }

      function draw(r) {
        box.textContent = '';
        var sub = p.querySelector('.chat-pane__sub');
        if (sub && r.event) { sub.textContent = r.event.title + ' · ' + (r.event.when || ''); }
        if (r.event && r.event.cancelled) { box.appendChild(el('p', 'chat-tag chat-tag--warn', 'This event is cancelled.')); }

        // can I help?
        if (r.my_available !== undefined && r.can_take) {
          var av = card('Can you help at this event?');
          av.appendChild(el('p', 'note', 'The managers see this when they draft the roster.'));
          av.appendChild(choice([{ value: true, label: 'I can help' }, { value: false, label: 'I can’t' }], r.my_available,
            function (v) { act('/events/' + id + '/availability', { available: v }, v === null ? 'Cleared.' : 'Thanks, the managers can see that.'); }));
          box.appendChild(av);
        }

        // swaps asked of me, and my own asks
        if ((r.asked_me || []).length || (r.my_asks || []).length) {
          var sc = card('Swaps');
          var sul = el('ul', 'chat-rows');
          (r.asked_me || []).forEach(function (s) {
            var li = el('li');
            li.appendChild(el('span', null, s.from + ' asks you to ' + (s.their_job ? 'swap ' + s.their_job.name + ' for ' + s.job.name : 'take ' + s.job.name)));
            li.appendChild(btn('Accept', 'btn btn--sm', function () { act('/roster/swaps/' + s.id + '/accept', {}, 'Accepted.'); }));
            li.appendChild(btn('Decline', 'btn btn--ghost btn--sm', function () { act('/roster/swaps/' + s.id + '/decline', {}, 'Declined.'); }));
            sul.appendChild(li);
          });
          (r.my_asks || []).forEach(function (s) {
            var li = el('li');
            li.appendChild(el('span', null, 'You asked ' + s.to + ' to ' + (s.their_job ? 'swap for ' + s.their_job.name : 'take ' + s.job.name)));
            li.appendChild(el('span', 'chat-rows__sub', s.status === 'waiting' ? 'Waiting for a manager' : 'Waiting for them'));
            li.appendChild(btn('Cancel', 'btn btn--ghost btn--sm', function () { act('/roster/swaps/' + s.id + '/cancel', {}, 'Cancelled.'); }));
            sul.appendChild(li);
          });
          sc.appendChild(sul);
          box.appendChild(sc);
        }

        if (r.can_manage) { box.appendChild(managerTools(r)); }

        // the jobs
        var jc = card('Jobs');
        if (!r.jobs.length) {
          jc.appendChild(el('p', 'chat-said', r.can_manage ? 'No jobs yet: list them above.' : 'No jobs yet.'));
        } else if (!r.published && !r.can_manage) {
          jc.appendChild(el('p', 'chat-said', 'The managers haven’t published it yet.'));
        }
        var jul = el('ul', 'chat-jobs');
        r.jobs.forEach(function (j) { jul.appendChild(jobItem(r, j)); });
        jc.appendChild(jul);
        box.appendChild(jc);

        if (r.can_manage && (r.log || []).length) {
          var lc = card('Changes');
          var lul = el('ul', 'chat-rows chat-roster-log');
          r.log.forEach(function (x) {
            var li = el('li');
            li.appendChild(el('span', null, x.what));
            li.appendChild(el('span', 'chat-rows__sub', x.by + ' · ' + U.sentLabel(x.at)));
            if (x.can_undo) { li.appendChild(btn('Undo', 'btn btn--ghost btn--sm', function () { act(path, { undo: x.id }, 'Undone.'); })); }
            lul.appendChild(li);
          });
          lc.appendChild(lul);
          box.appendChild(lc);
        }
      }

      function jobItem(r, j) {
        var li = el('li', 'chat-job');
        var head = el('p', 'chat-job__head');
        head.appendChild(el('strong', null, j.name));
        if (j.at) { head.appendChild(el('span', 'chat-rows__sub', j.at)); }
        head.appendChild(el('span', 'chat-job__open' + (j.open > 0 ? ' chat-job__open--gap' : ''),
          j.open > 0 ? plural(j.open, 'place') + ' open' : 'Full'));
        li.appendChild(head);
        var people = el('ul', 'chat-job__people');
        var meOn = false;
        j.people.forEach(function (x) {
          if (x.me) { meOn = true; }
          var pi = el('li');
          pi.appendChild(avatar(x.name, x.photo, 24));
          pi.appendChild(el('span', null, x.me ? 'You' : x.name));
          if (r.can_manage) {
            var here = el('input');
            here.type = 'checkbox';
            here.checked = !!x.here;
            here.title = 'Here on the day';
            here.setAttribute('aria-label', x.name + ' is here');
            here.addEventListener('change', function () { act(path, { check_in: { job: j.id, who: x.who, here: here.checked } }); });
            var hl = el('label', 'chat-job__here');
            hl.appendChild(here);
            hl.appendChild(document.createTextNode(' Here'));
            pi.appendChild(hl);
            var off = btn('×', 'chat-chip__x', function () { act(path, { unassign: { job: j.id, who: x.who } }); });
            off.setAttribute('aria-label', 'Take ' + x.name + ' off ' + j.name);
            pi.appendChild(off);
          }
          people.appendChild(pi);
        });
        li.appendChild(people);
        var acts = el('p', 'chat-actions');
        if (meOn) {
          acts.appendChild(btn('Give it back', 'btn btn--ghost btn--sm', function () {
            ask({ title: 'Give back ' + j.name + '?', text: 'Your place opens for someone else, and the managers are told.', ok: 'Give it back' })
              .then(function (yes) { if (yes) { act('/roster/jobs/' + j.id + '/release', {}, 'Given back.'); } });
          }));
          if ((r.swap_with || []).length) {
            acts.appendChild(btn('Ask someone to swap', 'btn btn--ghost btn--sm', function () { askSwap(r, j); }));
          }
        } else if (r.can_take && r.published && j.open > 0) {
          acts.appendChild(btn('I’ll take it', 'btn btn--sm', function () { act('/roster/jobs/' + j.id + '/take', {}, 'It’s yours. Thank you!'); }));
        }
        if (r.can_manage && j.open > 0) {
          acts.appendChild(btn('Assign', 'btn btn--ghost btn--sm', function () { assign(r, j); }));
        }
        if (acts.childNodes.length) { li.appendChild(acts); }
        return li;
      }

      function askSwap(r, j) {
        choose({ title: 'Who would you like to take ' + j.name + '?',
                 options: r.swap_with.map(function (x) { return { value: x, label: x.name }; }) }).then(function (x) {
          if (!x) { return; }
          var theirs = r.jobs.filter(function (o) { return o.id !== j.id && o.people.some(function (y) { return y.who === x.who; }); });
          var pick = theirs.length ? choose({ title: 'Swap for one of ' + x.name + '’s jobs?',
            options: [{ value: { none: true }, label: 'No, just ask them to take mine' }].concat(theirs.map(function (o) {
              return { value: o, label: 'Swap for ' + o.name, sub: o.at || null };
            })) }) : Promise.resolve({ none: true });
          pick.then(function (o) {
            if (!o) { return; }
            var payload = { job: j.id, 'with': x.who };
            if (!o.none) { payload.their_job = o.id; }
            act('/roster/swaps', payload, 'Asked ' + x.name + '. You’ll hear when they answer.');
          });
        });
      }

      function assign(r, j) {
        var mark = { 'true': { kind: 'yes', text: '✓ Can help' }, 'false': { kind: 'no', text: '✗ Can’t' } };
        var on = {};
        j.people.forEach(function (x) { on[x.who] = true; });
        choose({ title: 'Who does ' + j.name + '?', text: 'Those who can help first, then those who haven’t said, then those who can’t.',
                 options: (r.people || []).filter(function (x) { return !on[x.who]; }).map(function (x) {
                   return { value: x, label: x.name, sub: x.done ? plural(x.done, 'job') + ' this season' : 'No jobs yet this season',
                            mark: mark[String(x.available)] || null };
                 }) }).then(function (x) {
          if (!x) { return; }
          var go = x.available === false
            ? ask({ title: x.name + ' said they can’t help', text: 'Put them on ' + j.name + ' anyway?', ok: 'Assign anyway' })
            : Promise.resolve(true);
          go.then(function (yes) { if (yes) { act(path, { assign: { job: j.id, who: x.who } }); } });
        });
      }

      function managerTools(r) {
        var c = card('For the managers');
        if (r.available) {
          var a = r.available;
          c.appendChild(el('p', null, a.yes + ' can help · ' + a.no + ' can’t · ' + a.not_said + ' haven’t said'));
        }
        var acts = el('p', 'chat-actions');
        if (r.available && !r.asked) {
          acts.appendChild(btn('Ask the team', 'btn btn--ghost btn--sm', function () {
            ask({ title: 'Ask the team who can help?', text: 'A note goes in the team chat asking people to say whether they can help. Once per event.', ok: 'Ask' })
              .then(function (yes) { if (yes) { act(path, { ask_availability: true }, 'Asked in the team chat.'); } });
          }));
        } else if (r.asked) {
          acts.appendChild(el('span', 'chat-rows__sub', 'The team has been asked.'));
        }
        acts.appendChild(btn(r.jobs.length ? 'Change the jobs' : 'List the jobs', 'btn btn--ghost btn--sm', function () { editJobs(r); }));
        if (!r.jobs.length && (r.template || []).length) {
          acts.appendChild(btn('Use last event’s jobs', 'btn btn--ghost btn--sm', function () { act(path, { use_template: true }); }));
        }
        if (r.jobs.some(function (j) { return j.open > 0; })) {
          acts.appendChild(btn('Fill fairly', 'btn btn--ghost btn--sm', function () {
            ask({ title: 'Fill the open places?', text: 'Each open place goes to whoever has done fewest jobs this season, starting with those who can help, then those who haven’t said. Never anyone who can’t.', ok: 'Fill' })
              .then(function (yes) { if (yes) { act(path, { fill: true }, 'Filled. You can still change anyone.'); } });
          }));
        }
        if (r.jobs.length && !r.published) {
          acts.appendChild(btn('Publish', 'btn btn--sm', function () {
            ask({ title: 'Publish the roster?', text: 'Everyone on it is told, and the team can see it and take open places.', ok: 'Publish' })
              .then(function (yes) { if (yes) { act(path, { publish: true }, 'Published.'); } });
          }));
        }
        c.appendChild(acts);
        var sw = el('input');
        sw.type = 'checkbox';
        sw.checked = !!r.approve_swaps;
        sw.addEventListener('change', function () {
          act(path, { approve_swaps: sw.checked }, null, function (words) { sw.checked = !sw.checked; bad(status)(words); });
        });
        var sl = el('label', 'chat-check');
        sl.appendChild(sw);
        sl.appendChild(document.createTextNode(' Swaps need a manager’s OK'));
        c.appendChild(sl);
        if ((r.waiting || []).length) {
          c.appendChild(el('h4', 'chat-event__part', 'Swaps waiting for you'));
          var ul = el('ul', 'chat-rows');
          r.waiting.forEach(function (s) {
            var li = el('li');
            li.appendChild(el('span', null, s.from + ' → ' + s.to + ': ' + s.job.name + (s.their_job ? ' for ' + s.their_job.name : '')));
            li.appendChild(btn('Approve', 'btn btn--sm', function () { act(path, { swap: { id: s.id, ok: true } }); }));
            li.appendChild(btn('Decline', 'btn btn--ghost btn--sm', function () { act(path, { swap: { id: s.id, ok: false } }); }));
            ul.appendChild(li);
          });
          c.appendChild(ul);
        }
        return c;
      }

      // the job list, in order: a row each (name, time, places), added and taken away here
      // (`words` and `again`: why it's shown again, and the rows as they were typed)
      function editJobs(r, words, again) {
        var rows = again || (r.jobs.length ? r.jobs.map(function (j) { return { id: j.id, name: j.name, at: j.at, places: j.places }; })
          : (r.template || []).map(function (j) { return { name: j.name, at: j.at, places: j.places }; }));
        if (!rows.length) { rows.push({ name: '', at: '', places: 1 }); }
        var x = dialog('The jobs', words || 'Each job, its time (optional) and how many people. A job taken off the list takes its people off too.');
        var table = el('div', 'chat-jobs-edit');
        function drawRows() {
          table.textContent = '';
          rows.forEach(function (row, i) {
            var line = el('p', 'chat-jobs-edit__row');
            var name = el('input');
            name.maxLength = 60;
            name.value = row.name || '';
            name.placeholder = 'Timekeeper';
            name.setAttribute('aria-label', 'Job ' + (i + 1));
            name.addEventListener('input', function () { row.name = name.value; });
            var at = el('input');
            at.type = 'time';
            at.value = row.at || '';
            at.setAttribute('aria-label', 'Time of job ' + (i + 1));
            at.addEventListener('input', function () { row.at = at.value; });
            var n = el('input');
            n.type = 'number';
            n.min = 1;
            n.max = 20;
            n.value = row.places || 1;
            n.setAttribute('aria-label', 'People for job ' + (i + 1));
            n.addEventListener('input', function () { row.places = n.value; });
            var del = btn('×', 'chat-chip__x', function () { rows.splice(i, 1); drawRows(); });
            del.setAttribute('aria-label', 'Take job ' + (i + 1) + ' off');
            line.appendChild(name);
            line.appendChild(at);
            line.appendChild(n);
            line.appendChild(del);
            table.appendChild(line);
          });
        }
        drawRows();
        x.form.appendChild(table);
        x.form.appendChild(btn('Add a job', 'btn btn--ghost btn--sm', function () {
          rows.push({ name: '', at: '', places: 1 });
          drawRows();
          var last = table.querySelector('.chat-jobs-edit__row:last-child input');
          if (last) { last.focus(); }
        }));
        var acts = el('p', 'ui-dialog__acts');
        var no = btn('Cancel', 'btn btn--ghost btn--sm', function () { x.d.close(); });
        var yes = el('button', 'btn btn--sm', 'Save');
        yes.type = 'submit';
        acts.appendChild(no);
        acts.appendChild(yes);
        x.form.appendChild(acts);
        x.form.addEventListener('submit', function (e) {
          e.preventDefault();
          x.d.close();
          act(path, { jobs: U.tidyJobs(rows) }, 'Saved.', function (w) { editJobs(r, w + STILL_HERE, rows); });
        });
        document.body.appendChild(x.d);
        x.d.addEventListener('close', function () { x.d.remove(); });
        x.d.showModal();
        var first = table.querySelector('input');
        if (first) { first.focus(); }
      }

      reload();
      kit.focusHead();
    }

    /* My volunteer jobs, and when I can help ------------------------------------- */
    function showJobs() {
      var p = kit.pane();
      kit.paneHead(p, 'My volunteer jobs', 'On your teams’ published rosters, and the events you could help at');
      var body = el('div', 'chat-pane__body');
      p.appendChild(body);
      var jobs = card('Your jobs');
      var avail = card('When can you help?');
      var feed = card('In your calendar');
      body.appendChild(jobs);
      body.appendChild(avail);
      body.appendChild(feed);
      loading(jobs);
      NCAN.get('/me/jobs').then(function (doc) {
        jobs.textContent = '';
        jobs.appendChild(el('h3', null, 'Your jobs'));
        var list = doc.jobs || [];
        if (!list.length) { jobs.appendChild(el('p', 'chat-said', 'No jobs coming up.')); return; }
        var ul = el('ul', 'chat-rows');
        list.forEach(function (it) {
          var li = el('li', it.event.cancelled ? 'chat-event--cancelled' : null);
          var main = el('span', 'chat-event-row');
          main.appendChild(link(it.job.name + (it.job.at ? ' at ' + it.job.at : ''),
            U.address({ kind: 'roster', team: it.event.team.id, id: it.event.id })));
          main.appendChild(el('span', 'chat-rows__sub', [it.event.title, it.event.when, it.event.team.name].filter(Boolean).join(' · ')));
          li.appendChild(main);
          if (it.event.cancelled) { li.appendChild(el('span', 'chat-tag chat-tag--warn', 'Cancelled')); }
          ul.appendChild(li);
        });
        jobs.appendChild(ul);
      }, function (err) { failed(jobs, err, 'Volunteer rosters aren’t available yet.'); });

      function drawAvail() {
        loading(avail);
        NCAN.get('/me/availability').then(function (doc) {
          avail.textContent = '';
          avail.appendChild(el('h3', null, 'When can you help?'));
          var list = doc.events || [];
          if (!list.length) { avail.appendChild(el('p', 'chat-said', 'No events in the next 60 days on teams you can help on.')); return; }
          avail.appendChild(el('p', 'note', 'The managers see this when they draft each roster.'));
          var ul = el('ul', 'chat-rows');
          list.forEach(function (it) {
            var li = el('li');
            var main = el('span', 'chat-event-row');
            main.appendChild(link(it.event.title, U.address({ kind: 'event', team: it.event.team.id, id: it.event.id })));
            main.appendChild(el('span', 'chat-rows__sub', [it.event.when, it.event.team.name].filter(Boolean).join(' · ') +
              (it.jobs.length ? ' · You’re on ' + it.jobs.join(', ') : '')));
            li.appendChild(main);
            li.appendChild(choice([{ value: true, label: 'I can help' }, { value: false, label: 'I can’t' }], it.available,
              function (v, b) {
                sending(b, null, NCAN.send('/events/' + it.event.id + '/availability', { available: v }), function (r) {
                  if (r.status >= 300) { return tell('Couldn’t save that', errorText(r)); }
                  drawAvail();
                });
              }));
            ul.appendChild(li);
          });
          avail.appendChild(ul);
        }, function (err) { if (err.status === 404) { avail.hidden = true; } else { failed(avail, err); } });
      }
      drawAvail();

      function drawFeed(url) {
        feed.textContent = '';
        feed.appendChild(el('h3', null, 'In your calendar'));
        feed.appendChild(el('p', null, 'Add this private link to Google Calendar, Apple Calendar or Outlook (“subscribe” or “from URL”) and your jobs show there.'));
        var input = el('input', 'chat-feed');
        input.readOnly = true;
        input.value = url;
        input.setAttribute('aria-label', 'Your jobs calendar link');
        feed.appendChild(input);
        var acts = el('p', 'chat-actions');
        acts.appendChild(btn('Copy', 'btn btn--sm', function (b) { NCANUI.copy(url, b); }));   // ui.js
        acts.appendChild(btn('Make a new link', 'btn btn--ghost btn--sm', function (b) {
          ask({ title: 'Make a new link?', text: 'The old link stops working, so anywhere you added it stops showing your jobs.', ok: 'New link' })
            .then(function (yes) {
              if (!yes) { return; }
              sending(b, null, NCAN.send('/me/jobs/feed', {}), function (r) {
                if (r.status !== 200) { return tell('Couldn’t make one', errorText(r)); }
                drawFeed(r.body.url);
              });
            });
        }));
        feed.appendChild(acts);
      }
      NCAN.get('/me/jobs/feed').then(function (d) { drawFeed(d.url); }, function () { feed.hidden = true; });
      kit.focusHead();
    }

    /* Training blocks ------------------------------------------------------------ */
    function showTraining() {
      var p = kit.pane();
      var who = kit.who();
      var staff = NCAN.atLeast(who, 'coach');
      var tools = kit.paneHead(p, 'Training blocks', 'Extra training, paid by card through the club’s Stripe account');
      var body = el('div', 'chat-pane__body');
      p.appendChild(body);
      var box = el('div');
      body.appendChild(box);
      if (staff) {
        tools.appendChild(btn('Set up a block', 'btn btn--sm', function () { editBlock(null); }));
      }
      function draw() {
        loading(box);
        NCAN.get('/blocks' + (staff ? '?all=1' : '')).then(function (doc) {
          box.textContent = '';
          var list = doc.blocks || [];
          if (!list.length) { box.appendChild(el('p', 'chat-said', 'No training blocks open at the moment.')); return; }
          list.forEach(function (b) { box.appendChild(blockCard(b)); });
        }, function (err) { failed(box, err, 'Training blocks aren’t open on the website yet.'); });
      }

      function blockCard(b) {
        var c = card(b.name);
        var line = U.longDate(b.starts) + ' to ' + U.longDate(b.ends) + ' · ' + U.dollars(b.price);
        c.appendChild(el('p', 'chat-event__when', line));
        var bits = [];
        if (b.places) { bits.push(b.places_left > 0 ? plural(b.places_left, 'place') + ' left' : 'Full'); }
        if (b.min_age || b.max_age) {
          bits.push(b.min_age && b.max_age ? 'Ages ' + b.min_age + ' to ' + b.max_age : b.min_age ? 'Ages ' + b.min_age + ' and up' : 'Up to age ' + b.max_age);
        }
        if (b.closed) { bits.push('Closed'); }
        if (staff && b.paid !== undefined) { bits.push(b.paid + ' paid'); }
        if (bits.length) { c.appendChild(el('p', 'chat-rows__sub', bits.join(' · '))); }
        if (b.notes) { c.appendChild(el('p', 'chat-event__notes', b.notes)); }
        var status = el('p', 'chat-said');
        status.setAttribute('role', 'status');
        if ((b['for'] || []).length) {
          var ul = el('ul', 'chat-rows');
          b['for'].forEach(function (a) {
            var li = el('li');
            li.appendChild(el('span', null, a.name));
            if (a.paid) { li.appendChild(el('span', 'chat-answer chat-answer--yes', 'Paid')); }
            else if (a.why_not) { li.appendChild(el('span', 'chat-rows__sub', a.why_not)); }
            else {
              li.appendChild(btn('Pay ' + U.dollars(b.price), 'btn btn--sm', function (x) {
                said(status, 'Opening Stripe’s payment page…');
                sending(x, bad(status), NCAN.send('/blocks/' + b.id + '/checkout', { athlete: a.athlete }), function (r) {
                  if (r.status !== 200 || !r.body.url) { return said(status, errorText(r), true); }
                  x.disabled = true;        // until Stripe's page opens
                  location.href = r.body.url;
                }, 'The payment page couldn’t be opened: the club couldn’t be reached. Nothing was paid. Check your connection and try again.');
              }));
            }
            ul.appendChild(li);
          });
          c.appendChild(ul);
        }
        c.appendChild(status);
        if (staff) {
          var acts = el('p', 'chat-actions');
          acts.appendChild(btn('Change', 'btn btn--ghost btn--sm', function () { editBlock(b); }));
          if (!b.closed) {
            acts.appendChild(btn('Stop payments', 'btn btn--ghost btn--sm', function (x) {
              ask({ title: 'Stop payments for ' + b.name + '?', text: 'Nobody else can pay for it. Those who have paid stay paid.', ok: 'Stop payments' })
                .then(function (yes) {
                  if (!yes) { return; }
                  sending(x, null, NCAN.send('/blocks/' + b.id, { closed: true }), function (r) {
                    if (r.status !== 200) { return tell('Couldn’t change it', errorText(r)); }
                    draw();
                  });
                });
            }));
          }
          if (NCAN.atLeast(who, 'committee')) {
            acts.appendChild(btn('Who has paid', 'btn btn--ghost btn--sm', function () { payments(b); }));
          }
          c.appendChild(acts);
        }
        return c;
      }

      function payments(b) {
        NCAN.get('/blocks/' + b.id + '/payments').then(function (doc) {
          var list = doc.payments || [];
          tell('Who has paid for ' + b.name, list.length ? list.map(function (x) {
            return x.athlete + ': ' + U.dollars(x.amount) + (x.status === 'refunded' ? ' refunded' : ' paid') +
              (x.paid ? ' (' + U.sentLabel(String(x.paid).replace('T', ' ').slice(0, 16)) + ')' : '') +
              (x.payer ? ' by ' + x.payer : '');
          }).join('\n') : 'Nobody yet.');
        }, function (err) { tell('Couldn’t load the payments', err.message); });
      }

      // `words`: the club couldn't be reached last time. A new block's words are kept, so the
      // form can be closed to check the list and opened again
      var unsent = null;
      function editBlock(b, words, again) {
        var teamOptions = [['', 'No team']].concat(kit.teams().map(function (t) { return [String(t.id), t.name]; }));
        formDialog({
          title: b ? 'Change ' + b.name : words ? 'The block may not have been set up' : 'Set up a training block',
          text: words ? words + STILL_HERE : b ? null : 'Families pay by card on Stripe’s page. Paying adds the athlete to the team, if you choose one.',
          fields: refill([
            { name: 'name', label: 'Name', required: true, max: 80, value: b && b.name, hint: 'Term 1 sprint squad' },
            { name: 'starts', label: 'First day', type: 'date', required: true, value: b && b.starts },
            { name: 'ends', label: 'Last day', type: 'date', required: true, value: b && b.ends },
            { name: 'price', label: 'Price (NZ$)', type: 'number', required: true, min: 0, step: '0.01',
              value: b ? (b.price / 100).toFixed(2) : null },
            { name: 'places', label: 'Places (optional)', type: 'number', min: 1, value: b && b.places },
            { name: 'min_age', label: 'Youngest age (optional)', type: 'number', min: 4, value: b && b.min_age },
            { name: 'max_age', label: 'Oldest age (optional)', type: 'number', min: 4, value: b && b.max_age },
            { name: 'team_id', label: 'Team they join', options: teamOptions, value: b && b.team ? String(b.team.id) : '' },
            { name: 'notes', label: 'Notes (optional)', multiline: true, max: 1000, value: b && b.notes }
          ], again || (b ? null : unsent))
        }).then(function (v) {
          if (!v) { if (words) { draw(); } return; }
          var body = { name: v.name, starts: v.starts, ends: v.ends, price: Math.round(Number(v.price) * 100), notes: v.notes };
          ['places', 'min_age', 'max_age', 'team_id'].forEach(function (k) { body[k] = v[k] ? Number(v[k]) : null; });
          sending(null, function (w) {
            if (!b) { unsent = v; }
            editBlock(b, w, v);
          }, NCAN.send(b ? '/blocks/' + b.id : '/blocks', body), function (r) {
            if (r.status >= 300) { return tell('Couldn’t save it', errorText(r)); }
            if (!b) { unsent = null; }
            draw();
          }, b ? NCANUI.NOT_SAVED : NCANUI.UNSURE);
        });
      }
      draw();
      kit.focusHead();
    }

    return { showEvents: showEvents, showEvent: showEvent, showRoster: showRoster, showJobs: showJobs,
             showTraining: showTraining, calendarPick: calendarPick, commandPick: commandPick, goEvent: goEvent };
  };
})(this);
