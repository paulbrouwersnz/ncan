/*
  my-passkeys.js - Passkeys on Your profile (/my/profile/#passkeys): add one,
  rename one, remove one (GET/POST /v1/me/passkeys in the API).

  A passkey is kept by the person's phone, computer or password manager, which
  signs them in once they unlock it (fingerprint, face or PIN). The club keeps
  only its public key, which can't sign anyone in. Passkeys only ever add a way
  in: the emailed code keeps working, so a lost phone locks nobody out. The
  browser's side of it (window.NCAN.passkey) is in ncan-account.js.

  The wording helpers are kept apart from the page so the Node tests can check
  them (tests/js/my-passkeys.test.js).
*/
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./dates.js') : root.NCANDates);
  if (node) { module.exports = api; return; }
  root.NCANPasskeys = api;
  if (root.document) { root.document.addEventListener('DOMContentLoaded', function () { api.start(root); }); }
}(this, function (Dates) {
  'use strict';


  // "2026-12-03T15:47:21" -> "3 December 2026" (dates.js); not a date: ''
  function dateText(iso) { return Dates.parts(iso) ? Dates.longDate(iso) : ''; }

  // The line under a passkey's name
  function describe(p) {
    var bits = [];
    if (p.added) { bits.push('Added ' + dateText(p.added)); }
    bits.push(p.last_used ? 'last used ' + dateText(p.last_used) : 'not used yet');
    var line = bits.join(', ') + '.';
    if (p.synced) { line += ' Kept by a password manager, so it works on your other devices too.'; }
    return line;
  }

  function removeText(p, count) {
    return 'Remove the passkey “' + p.name + '”?\n\n' +
      'It will stop signing you in straight away. ' +
      (count > 1 ? 'Your other passkeys and the emailed code still work.'
        : 'You can still sign in with the emailed code, and add a passkey again any time.') +
      '\n\nAlso delete it from the device or password manager that keeps it, so it isn’t offered again.';
  }

  function addedText(p) {
    return 'Added “' + p.name + '”. Next time, choose Sign in with a passkey. You can rename it below.';
  }

  // ------------------------------------------------------------ the page

  function el(doc, tagName, cls, text) {
    var e = doc.createElement(tagName);
    if (cls) { e.className = cls; }
    if (text != null) { e.textContent = text; }
    return e;
  }

  function start(win) {
    var doc = win.document;
    var N = win.NCAN;
    var $ = function (id) { return doc.getElementById(id); };
    var box = $('passkeys');
    if (!N || !box || !N.passkey) { return; }
    var list = $('passkey-list');
    var status = $('passkey-status');
    var addButton = $('passkey-add');
    var busy = false;
    var known = [];

    function show(items) {
      known = items || [];
      list.textContent = '';
      known.forEach(function (p) { list.appendChild(row(p)); });
      $('passkey-none').hidden = known.length > 0;
      // so this browser's sign-in box offers the passkey first next time, or stops
      if (N.passkey.hint) { N.passkey.hint(known.length > 0); }
    }

    function row(p) {
      var li = el(doc, 'li', 'profile-athlete passkey');
      var text = el(doc, 'div', 'passkey__text');
      text.appendChild(el(doc, 'p', 'profile-athlete__name', p.name));
      text.appendChild(el(doc, 'p', 'passkey__meta', describe(p)));
      li.appendChild(text);
      var acts = el(doc, 'div', 'profile-athlete__actions');
      var rename = el(doc, 'button', 'profile-athlete__btn', 'Rename');
      var remove = el(doc, 'button', 'profile-athlete__btn', 'Remove');
      rename.type = remove.type = 'button';
      rename.addEventListener('click', function () { renaming(li, p); });
      remove.addEventListener('click', function () {
        win.NCANUI.ask({ title: 'Remove the passkey “' + p.name + '”?', text: removeText(p, known.length).replace(/^[^\n]*\n\n/, ''),
          ok: 'Remove', danger: true }).then(function (ok) {
          if (ok) { change('/me/passkeys/remove', { id: p.id }, 'Removed “' + p.name + '”.'); }
        });
      });
      acts.appendChild(rename);
      acts.appendChild(remove);
      li.appendChild(acts);
      return li;
    }

    function renaming(li, p) {
      li.textContent = '';
      var form = el(doc, 'form', 'profile-name passkey__rename');
      var field = el(doc, 'p', 'records-field');
      var label = el(doc, 'label', null, 'Name');
      var input = el(doc, 'input');
      input.type = 'text';
      input.id = 'passkey-name-' + p.id.slice(0, 12);
      input.maxLength = 60;
      input.value = p.name;
      label.htmlFor = input.id;
      field.appendChild(label);
      field.appendChild(input);
      var save = el(doc, 'button', 'btn btn--accent btn--sm', 'Save');
      var cancel = el(doc, 'button', 'btn btn--ghost btn--sm', 'Cancel');
      save.type = 'submit';
      cancel.type = 'button';
      cancel.addEventListener('click', function () { show(known); });
      form.appendChild(field);
      form.appendChild(save);
      form.appendChild(cancel);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = input.value.replace(/\s+/g, ' ').trim();
        if (!name) { status.textContent = 'Give the passkey a name.'; return; }
        change('/me/passkeys/rename', { id: p.id, name: name }, 'Renamed to “' + name + '”.');
      });
      li.appendChild(form);
      if (input.focus) { input.focus(); }
    }

    function change(path, body, done) {
      if (busy) { return Promise.resolve(); }
      busy = true;
      status.textContent = 'Saving…';
      return N.send(path, body).then(function (r) {
        busy = false;
        if (r.status !== 200) {
          status.textContent = (r.body && r.body.error) || 'Sorry, that couldn’t be saved. Please try again.';
          return;
        }
        status.textContent = done;
        show(r.body.passkeys);
      }, function (err) {
        busy = false;
        status.textContent = err.message;
      });
    }

    // The API's options are fetched ahead, so the click asks the browser for a
    // passkey straight away: some browsers (Safari) refuse one asked for after a
    // wait on the network, as if the person had said no. A ticket lasts 5
    // minutes and works once, so a fresh one is fetched after each try and
    // when it's 4 minutes old.
    var READY_MS = 4 * 60 * 1000;
    var ready = null;           // { at, ticket, options }
    var fetching = null;
    function prepare() {
      ready = null;
      if (fetching) { return fetching; }
      fetching = N.send('/me/passkeys/options', {}).then(function (r) {
        fetching = null;
        if (r.status !== 200) { throw new Error((r.body && r.body.error) || 'Sorry, a passkey can’t be added just now.'); }
        ready = { at: Date.now(), ticket: r.body.ticket, options: r.body.options };
        return ready;
      }, function (err) { fetching = null; throw err; });
      return fetching;
    }
    function fresh() { return ready && Date.now() - ready.at < READY_MS ? ready : null; }

    // what went wrong, with the browser's own words when it gave any
    function trouble(err) {
      var text = N.passkey.trouble(err);
      var said = err && err.message && String(err.message).trim();
      return said && text.indexOf(said) < 0 ? text + ' (Your browser said: ' + said + ')' : text;
    }

    function add() {
      if (busy) { return; }
      busy = true;
      addButton.disabled = true;
      status.textContent = 'Follow what your device asks: it may want your fingerprint, face or PIN…';
      function stop(text) {
        busy = false;
        addButton.disabled = false;
        status.textContent = text;
        prepare().catch(function () { /* said when they next try */ });
      }
      function create(got) {
        var asked;
        try {
          asked = win.navigator.credentials.create({ publicKey: N.passkey.creationOptions(got.options) });
        } catch (err) { return stop(trouble(err)); }
        ready = null;                   // this ticket is spent
        return asked.then(function (cred) {
          if (!cred) { return stop(N.passkey.trouble({ name: 'NotAllowedError' })); }
          status.textContent = 'Checking…';
          return N.send('/me/passkeys/add', { ticket: got.ticket, credential: N.passkey.toJSON(cred) })
            .then(function (r2) {
              if (r2.status !== 200) { return stop((r2.body && r2.body.error) || 'Sorry, the passkey wasn’t added.'); }
              show(r2.body.passkeys);
              stop(addedText(r2.body.passkey));
            });
        }, function (err) { stop(trouble(err)); });
      }
      var got = fresh();
      if (got) { return create(got); }  // straight from the click
      prepare().then(create, function (err) { stop(err.message); });
    }

    addButton.addEventListener('click', add);

    N.me().then(function (who) {
      if (!who) { return; }
      box.hidden = false;
      if (!N.passkey.supported()) {
        addButton.hidden = true;
        $('passkey-unsupported').hidden = false;
      }
      if (who.acting) {
        addButton.hidden = true;
        $('passkey-acting').hidden = false;
      }
      return N.get('/me/passkeys').then(function (data) {
        if (!data.available) {
          addButton.hidden = true;
          status.textContent = 'Passkeys aren’t available yet. Sign in with the emailed code.';
        } else if (!addButton.hidden) {
          prepare().catch(function () { /* said when they press Add */ });
        }
        show(data.passkeys);
        if (who.acting) {          // their own passkeys stay theirs: shown, not changed, while acting
          Array.prototype.forEach.call(list.querySelectorAll('button'), function (b) { b.disabled = true; });
        }
      });
    }).catch(function (err) {
      box.hidden = false;
      addButton.hidden = true;
      status.textContent = err.status === 0 ? err.message
        : 'Sorry, your passkeys couldn’t be loaded. Please try again later.';
    });
  }

  return { dateText: dateText, describe: describe, removeText: removeText, addedText: addedText, start: start };
}));
