/*
  ncan-account.js - signing in, for the pages that read from the club's API
  (/sign-in/, /athletes/, /athlete/, /results-sources/, /admin/ and the
  staff tools pages).

  Athlete results are not part of this website: they come from the API at
  https://api.ncan.nz/v1/ (the private ncan-api project), and only to someone
  signed in. Families see their own children; coaches and administrators see
  everyone. Sign-in is by an emailed six-digit code or link, so there is no
  password; the API
  keeps a cookie for the signed-in person, which this page never sees.

  window.NCAN:
    get(path)              -> Promise of the JSON. A failed request rejects with
                              err.status (401 = not signed in, 403 = not allowed,
                              404 = not found, or not one you can see), and
                              err.body, the API's reply (its "error", and more).
    send(path, data)       -> Promise of {status, body}: a POST of JSON. When
                              the API refuses a change because the person has
                              made too many in a short time (429), a dialog in
                              the middle of the page says so and counts down to
                              when they can carry on, as well as the page's own
                              message.
    sendFile(path, blob)   -> the same, for a POST of a file's bytes (a photo),
                              sent with the blob's own type.
    me()                   -> Promise of {email, role, athletes, own, acting,
                              may_act}, or null (`role` is the role answered as:
                              an admin acting as a coach gets "coach"). Also
                              remembers on this device whether someone is signed
                              in, so the header's Sign in / My NCAN link
                              (account-link.js) only asks the API when it might
                              be "My NCAN".
    signIn(el, intro, next, head) -> fills el with a sign-in form: an email
                              address, then a box for the six-digit code from the
                              email. The code, or the email's link, comes back to
                              `next` (by default, this page as it is). Where the
                              browser can use passkeys, a "Sign in with a passkey"
                              button too, and the email box offers saved passkeys.
    passkey                -> passkeys (another way to sign in, added on Your
                              profile): supported(), signIn(next, mediation,
                              signal), creationOptions(json) and requestOptions(json)
                              (the API's options as the browser wants them),
                              toJSON(credential) (the browser's answer as the API
                              wants it), trouble(err) (what went wrong, in words).
    account(el, who)       -> fills el with "Signed in as ... Sign out".
    home(who)              -> where someone lands after signing in with nowhere
                              else to go: /me/ (My NCAN) for everyone, which
                              shows staff their club tools below their own
                              athletes.
    safeNext(value)        -> value as a path on this website ("/athlete/#/x"),
                              or null if it points anywhere else (or back to
                              /sign-in/ itself).
    nextFromHash(hash)     -> the page asked for in a /sign-in/ address,
                              "#/next/athlete/%23/sam-brown" ->
                              "/athlete/#/sam-brown" (a plain # works too),
                              checked with safeNext; null if none.
    signInLink(path)       -> "/sign-in/#/next/athlete/%23/sam-brown" for a page
                              of this site, or "/sign-in/" if it isn't one.

  On this computer (http://localhost:8123), pages call an API run locally on
  port 8765 (api-base.js; see the ncan-api project's docs/API.md).
*/
(function () {
  'use strict';

  var API = window.NCANApiBase.API;   // api-base.js, from the page's head

  function failure(status, text) {
    var err = new Error(text || 'HTTP ' + status);
    err.status = status;
    return err;
  }

  function get(path) {
    return fetch(API + path, { credentials: 'include', cache: 'no-store' })
      .catch(function () { throw failure(0, 'The results service could not be reached.'); })
      .then(function (res) {
        if (res.ok) { return res.json(); }
        // the API's own words about why (err.body), e.g. a training plan that was removed
        return res.json().catch(function () { return {}; }).then(function (body) {
          var err = failure(res.status, body && body.error);
          err.body = body || {};
          throw err;
        });
      });
  }

  function post(path, data) {
    return fetch(API + path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data || {})
    }).catch(function () { throw failure(0, 'The results service could not be reached.'); });
  }

  // Too many changes in a short time (429): a dialog in the middle of the page,
  // so it can't be missed, with the API's words and a countdown to when the
  // person can carry on (its "retry_after", in seconds). One at a time.
  var limitBox = null, limitTick = null;
  function clock(s) {
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  function tooMany(body) {
    if (!document.body || !body) { return; }
    if (!limitBox) {
      limitBox = document.createElement('dialog');
      limitBox.className = 'dialog limit-dialog';
      limitBox.setAttribute('role', 'alertdialog');
      limitBox.setAttribute('aria-labelledby', 'limit-dialog-head');
      limitBox.setAttribute('aria-describedby', 'limit-dialog-text');
      limitBox.innerHTML = '<div class="dialog-form"><div class="dialog-form__head">' +
        '<h2 id="limit-dialog-head">Too many changes for now</h2></div>' +
        '<p id="limit-dialog-text"></p><p class="limit-dialog__count" hidden></p>' +
        '<p class="limit-dialog__acts"><button type="button" class="btn btn--sm">OK</button></p></div>';
      limitBox.querySelector('button').addEventListener('click', function () { limitBox.close(); });
      limitBox.addEventListener('click', function (e) { if (e.target === limitBox) { limitBox.close(); } });
      limitBox.addEventListener('close', function () {
        clearInterval(limitTick);
        if (limitBox.from && limitBox.from.focus) { limitBox.from.focus(); }
      });
      document.body.appendChild(limitBox);
    }
    limitBox.querySelector('#limit-dialog-text').textContent =
      body.error || 'Nothing was saved: there have been too many changes in a short time. Please wait a few minutes.';
    var count = limitBox.querySelector('.limit-dialog__count');
    clearInterval(limitTick);
    var secs = Number(body.retry_after) || 0;
    count.hidden = !secs;
    if (secs) {
      var until = Date.now() + secs * 1000;
      var show = function () {
        var left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        count.textContent = left ? 'Time left: ' + clock(left) : 'You can carry on now.';
        if (!left) { clearInterval(limitTick); }
      };
      show();
      limitTick = setInterval(show, 1000);
    }
    if (!limitBox.open) {
      limitBox.from = document.activeElement;
      if (limitBox.showModal) { limitBox.showModal(); } else { limitBox.setAttribute('open', ''); }
    }
    limitBox.querySelector('button').focus();
  }
  function answer(res) {
    return res.json().catch(function () { return {}; }).then(function (body) {
      if (res.status === 429) { tooMany(body); }
      return { status: res.status, body: body };
    });
  }

  // A change (e.g. adding a meeting): resolves to {status, body} whatever the
  // status, so the page can show the API's own error message.
  function send(path, data) {
    return post(path, data).then(answer);
  }

  // A file's bytes (an athlete's photo): {status, body} as for send().
  function sendFile(path, blob) {
    return fetch(API + path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      body: blob
    }).catch(function () { throw failure(0, 'The results service could not be reached.'); })
      .then(answer);
  }

  // "Someone signed in here recently", for the header link (account-link.js).
  // Only a hint: the API's cookie decides, and this is cleared on a 401.
  var HINT = 'ncan-signed-in';
  // Whether this browser has a passkey for the site: set when one is added or
  // used, cleared when Your profile lists none. Only a hint, for where the
  // sign-in box puts its passkey button.
  var PK_HINT = 'ncan-passkey';
  function passkeyHint(on) {
    try {
      if (on === undefined) { return localStorage.getItem(PK_HINT) === '1'; }
      if (on) { localStorage.setItem(PK_HINT, '1'); } else { localStorage.removeItem(PK_HINT); }
    } catch (e) { /* storage blocked: the quiet passkey line shows */ }
    return !!on;
  }
  function remember(who) {
    if (!who && window.NCANActing) { NCANActing.forgetDrafts(window); }     // account-link.js: unsent chat messages
    try {
      // newly signed in: chat-push.js saves this browser's notifications for them on the next page
      if (who && localStorage.getItem(HINT) !== '1') { localStorage.removeItem('ncan-chat-push-check'); }
      if (who) { localStorage.setItem(HINT, '1'); } else { localStorage.removeItem(HINT); }
    } catch (e) { /* storage blocked: the header link just says Sign in */ }
  }

  function me() {
    return get('/auth/me').then(function (who) {
      remember(who);
      return who;
    }, function (err) {
      if (err.status === 401) { remember(null); return null; }
      throw err;
    });
  }

  // Roles, lowest first: each can do everything the ones before it can (the API
  // decides; this only picks what to show). Check with atLeast(who, 'coach'),
  // never by listing role names. Staff keep their own family links: who.own.
  var RANK = ['family', 'coach', 'committee', 'admin'];
  function atLeast(who, lowest) {
    var role = who && typeof who === 'object' ? who.role : who;
    return RANK.indexOf(role) >= 0 && RANK.indexOf(role) >= RANK.indexOf(lowest);
  }

  // Training plans and the club champs review: the committee can change them,
  // but coaches usually do. A note above them, for the committee only.
  function coachesNote(before, who) {
    if (!before || !who || who.role !== 'committee') { return null; }
    var note = el('p', 'note committee-note',
      'Coaches usually make changes here. Please check with the coaching team before editing.');
    before.parentNode.insertBefore(note, before);
    return note;
  }

  function home() {
    return '/me/';
  }

  /* A page for staff only (the admin pages): shows who is signed in (#account),
     the sign-in box (#admin-signin) to someone signed out, or "This page is for
     ..." and a link to their own page (#admin-status) to someone whose role
     doesn't reach it. Resolves to who is signed in when they may use the page,
     and to null otherwise. opts: {status, signin} element ids, and signInWords
     for a sign-in box that says more than the usual words. */
  var STAFF_WORDS = { coach: 'club staff: coaches, the committee and administrators',
    committee: 'the club committee and administrators', admin: 'club administrators' };
  function staffOnly(lowest, opts) {
    opts = opts || {};
    var status = document.getElementById(opts.status || 'admin-status');
    var signin = document.getElementById(opts.signin || 'admin-signin');
    var words = STAFF_WORDS[lowest] || STAFF_WORDS.admin;
    return me().then(function (who) {
      account(document.getElementById('account'), who);
      if (!who) {
        status.textContent = '';
        signin.hidden = false;
        signIn(signin, opts.signInWords || 'This page is for ' + words + '. Sign in with your email address.');
        return null;
      }
      if (!atLeast(who, lowest)) {
        status.textContent = 'This page is for ' + words + '. ';
        var mine = el('a', null, 'Go to your own page');
        mine.href = home(who);
        status.appendChild(mine);
        status.appendChild(document.createTextNode('.'));
        return null;
      }
      return who;
    }, function () {
      status.textContent = 'The club’s results service could not be reached.';
      return null;
    });
  }

  // Only ever send people on to a page of this website: a path ("/athletes/",
  // "/athlete/#/sam-brown") or a full address on this site. Anything else, or
  // /sign-in/ itself (a loop), is null.
  function safeNext(value) {
    if (typeof value !== 'string') { return null; }
    value = value.trim();
    if (!value || value.length > 500 || /[\\\s]/.test(value)) { return null; }
    var here = location.protocol + '//' + location.host;
    if (value.indexOf(here + '/') === 0) { value = value.slice(here.length); }
    if (value.charAt(0) !== '/' || value.charAt(1) === '/') { return null; }
    if (/^\/sign-in\/?([?#].*)?$/.test(value) || /^\/sign-in\/index\.html/.test(value)) { return null; }
    return value;
  }

  // The page to go on to is kept after the # (#/next/...), like the site's other
  // #/ addresses, so it never reaches a server or its logs. The page's own # is
  // written %23; a plain # typed by hand is read the same way.
  function nextFromHash(hash) {
    var m = /^#\/next(\/.*)$/.exec(typeof hash === 'string' ? hash : '');
    if (!m) { return null; }
    var path;
    try { path = decodeURIComponent(m[1]); } catch (e) { return null; }
    return safeNext(path);
  }

  function signInLink(path) {
    var next = safeNext(path);
    return next ? '/sign-in/#/next' + next.replace(/%/g, '%25').replace(/#/g, '%23') : '/sign-in/';
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text) { e.textContent = text; }
    return e;
  }

  var CONTACT = 'hello@ncan.nz';

  // ------------------------------------------------------------ passkeys
  // A passkey is kept by the person's phone, computer or password manager, which
  // signs in once they unlock it (fingerprint, face or PIN). The API checks it
  // (ncan-api: ncan/passkeys.py); this only passes the API's options to the
  // browser, and the browser's answer back. The emailed code always works too.

  function b64ToBuf(s) {
    s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) { s += '='; }
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i); }
    return out.buffer;
  }

  function bufToB64(buf) {
    if (!buf) { return null; }
    var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer || buf, buf.byteOffset || 0,
      buf.byteLength);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) { bin += String.fromCharCode(bytes[i]); }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function passkeysSupported() {
    var P = window.PublicKeyCredential;
    var c = window.navigator && window.navigator.credentials;
    return !!(P && c && typeof c.get === 'function' && typeof c.create === 'function');
  }

  function ids(list) {
    return (list || []).map(function (c) {
      var d = { type: c.type || 'public-key', id: b64ToBuf(c.id) };
      if (c.transports) { d.transports = c.transports; }
      return d;
    });
  }

  // the API's options (JSON, binary parts as base64url) as the browser wants them
  function creationOptions(o) {
    var P = window.PublicKeyCredential;
    if (P && typeof P.parseCreationOptionsFromJSON === 'function') { return P.parseCreationOptionsFromJSON(o); }
    var pk = JSON.parse(JSON.stringify(o));
    pk.challenge = b64ToBuf(o.challenge);
    pk.user.id = b64ToBuf(o.user.id);
    pk.excludeCredentials = ids(o.excludeCredentials);
    return pk;
  }

  function requestOptions(o) {
    var P = window.PublicKeyCredential;
    if (P && typeof P.parseRequestOptionsFromJSON === 'function') { return P.parseRequestOptionsFromJSON(o); }
    var pk = JSON.parse(JSON.stringify(o));
    pk.challenge = b64ToBuf(o.challenge);
    pk.allowCredentials = ids(o.allowCredentials);
    return pk;
  }

  // the browser's answer as JSON, for the API
  function credentialJSON(c) {
    if (typeof c.toJSON === 'function') {
      try { return c.toJSON(); } catch (e) { /* written out below instead */ }
    }
    var r = c.response;
    var out = {
      id: c.id, rawId: bufToB64(c.rawId), type: c.type,
      authenticatorAttachment: c.authenticatorAttachment || null,
      clientExtensionResults: typeof c.getClientExtensionResults === 'function' ? c.getClientExtensionResults() : {},
      response: { clientDataJSON: bufToB64(r.clientDataJSON) }
    };
    if (r.attestationObject) {
      out.response.attestationObject = bufToB64(r.attestationObject);
      out.response.transports = typeof r.getTransports === 'function' ? r.getTransports() : [];
    }
    if (r.authenticatorData) {
      out.response.authenticatorData = bufToB64(r.authenticatorData);
      out.response.signature = bufToB64(r.signature);
      out.response.userHandle = r.userHandle ? bufToB64(r.userHandle) : null;
    }
    return out;
  }

  // What went wrong with a passkey, in words. Cancelling isn't an error to dwell on.
  function passkeyTrouble(err) {
    var name = err && err.name;
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return 'No passkey was used. Try again, or get a code by email.';
    }
    if (name === 'InvalidStateError') { return 'This device already has a passkey for you.'; }
    if (name === 'SecurityError') { return 'Passkeys don’t work on this web address.'; }
    if (name === 'NotSupportedError') { return 'This device can’t use passkeys.'; }
    return (err && err.message) || 'Sorry, that didn’t work. Please try again.';
  }

  function replyOf(res) {
    return res.json().catch(function () { return {}; }).then(function (body) {
      return { status: res.status, body: body || {} };
    });
  }

  // Sign in with a passkey: the API's challenge, the browser asks for a passkey
  // and its unlocking, and the API checks the answer. Resolves to where to go
  // next; rejects with an Error saying what happened (err.cancelled when the
  // person chose none). mediation 'conditional': wait for them to pick one from
  // the email box's suggestions, rather than asking at once.
  function passkeySignIn(next, mediation, signal) {
    return post('/auth/passkey/options').then(replyOf).then(function (r) {
      if (r.status !== 200 || !r.body.options) {
        throw failure(r.status, r.status === 429 ? 'Too many tries. Please try again in 15 minutes.'
          : r.body.error || 'Passkeys aren’t available just now. Get a code by email instead.');
      }
      var ask = { publicKey: requestOptions(r.body.options) };
      if (mediation) { ask.mediation = mediation; }
      if (signal) { ask.signal = signal; }
      return window.navigator.credentials.get(ask).then(function (cred) {
        if (!cred) { throw { name: 'NotAllowedError' }; }
        return post('/auth/passkey/sign-in', { ticket: r.body.ticket, credential: credentialJSON(cred),
          next: next || location.href }).then(replyOf);
      }, function (err) {
        var e = failure(0, passkeyTrouble(err));
        e.cancelled = !!err && (err.name === 'NotAllowedError' || err.name === 'AbortError');
        throw e;
      });
    }).then(function (r) {
      if (r.status === 200 && r.body.ok) {
        remember(true);
        return r.body.next || location.href;
      }
      throw failure(r.status, r.status === 429 ? 'Too many tries. Please try again in 15 minutes.'
        : r.body.error || 'That passkey didn’t sign you in. Get a code by email instead.');
    });
  }

  // The six-digit sign-in code as six boxes, one digit each, in the same
  // monospaced font as the code in the email. Typing a digit moves on to the
  // next box; Backspace in an empty box goes back one; the arrow keys move.
  // Pasting the code, or a phone filling it in from the email or a text, spreads
  // it across the boxes. `id` goes on the first box, for its <label>. `whenFull`
  // runs as the last digit goes in (typed, pasted or filled in).
  function codeCells(id, label, whenFull) {
    var wrap = el('div', 'code-cells');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label || 'Sign-in code');
    var cells = [];
    function focusAt(i) {
      var c = cells[Math.max(0, Math.min(cells.length - 1, i))];
      if (c.focus) { c.focus(); }
      if (c.select) { c.select(); }
    }
    // several digits at once (a paste, or the phone's autofill): from the first
    // box if it's the whole code, otherwise from the box they went into
    function spread(at, digits) {
      var from = digits.length >= cells.length ? 0 : at;
      var i = from;
      for (var k = 0; k < digits.length && i < cells.length; k += 1, i += 1) { cells[i].value = digits.charAt(k); }
      focusAt(i < cells.length ? i : cells.length - 1);
      if (i >= cells.length) { done(); }
    }
    function done() {
      if (whenFull && cells.every(function (c) { return /^\d$/.test(c.value); })) { whenFull(); }
    }
    function add(i) {
      var c = el('input', 'code-cells__cell');
      c.id = i === 0 ? id : id + '-' + (i + 1);
      c.setAttribute('inputmode', 'numeric');
      c.setAttribute('pattern', '[0-9]*');
      c.setAttribute('autocomplete', i === 0 ? 'one-time-code' : 'off');
      c.setAttribute('aria-label', 'Digit ' + (i + 1) + ' of 6');
      c.addEventListener('focus', function () { if (c.select) { c.select(); } });
      c.addEventListener('input', function () {
        var digits = String(c.value).replace(/\D/g, '');
        if (digits.length <= 1) {
          c.value = digits;
          if (digits && i < cells.length - 1) { focusAt(i + 1); }
          else if (digits) { done(); }
          return;
        }
        spread(i, digits);
      });
      c.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !c.value && i > 0) {
          e.preventDefault();
          cells[i - 1].value = '';
          focusAt(i - 1);
        } else if (e.key === 'ArrowLeft' && i > 0) {
          e.preventDefault();
          focusAt(i - 1);
        } else if (e.key === 'ArrowRight' && i < cells.length - 1) {
          e.preventDefault();
          focusAt(i + 1);
        }
      });
      c.addEventListener('paste', function (e) {
        var data = e.clipboardData || window.clipboardData;
        var digits = data && data.getData ? String(data.getData('text')).replace(/\D/g, '') : '';
        if (!digits) { return; }
        e.preventDefault();
        spread(i, digits);
      });
      cells.push(c);
      wrap.appendChild(c);
    }
    for (var n = 0; n < 6; n += 1) { add(n); }
    return {
      el: wrap,
      cells: cells,
      value: function () { return cells.map(function (c) { return c.value; }).join(''); },
      full: function () { return cells.every(function (c) { return /^\d$/.test(c.value); }); },
      clear: function () { cells.forEach(function (c) { c.value = ''; }); },
      // the first empty box, or the first if they're all filled
      focus: function () {
        for (var i = 0; i < cells.length; i += 1) { if (!cells[i].value) { focusAt(i); return; } }
        focusAt(0);
      },
    };
  }

  // A sign-in box: email address -> the API emails a six-digit code and a link. The
  // code is typed in here; the link (from another device, say) brings them back.
  function signIn(box, intro, next, head) {
    box.textContent = '';
    box.hidden = false;
    box.classList.add('signin');
    box.appendChild(el('h3', 'signin__head', head || 'Sign in to see results'));
    box.appendChild(el('p', null, intro ||
      'Athlete results are for club families, coaches, the committee and club administrators. ' +
      'Enter the email address the club has for you, and we’ll email you a six-digit code ' +
      'to type in here, and a link: either one signs you in. There is no password.'));
    // A passkey only works once it's been added on Your profile, after signing
    // in with a code. So the email comes first; the passkey button leads only in
    // a browser that has used or added one here before, and otherwise is a quiet
    // line under the email box that says where passkeys come from.
    var withPasskey = passkeysSupported();
    var pkKnown = withPasskey && passkeyHint();
    var pkButton = null;
    var pkLater = null;
    if (withPasskey) {
      if (pkKnown) {
        var pkRow = el('p', 'signin__passkey');
        pkButton = el('button', 'btn btn--ghost', 'Sign in with a passkey');
        pkRow.appendChild(pkButton);
        pkRow.appendChild(el('span', 'signin__or', 'Or get a code by email:'));
        box.appendChild(pkRow);
      } else {
        pkLater = el('p', 'signin__passkey signin__passkey--later');
        pkLater.appendChild(document.createTextNode('Added a passkey on Your profile? '));
        pkButton = el('button', 'signin__link', 'Sign in with a passkey');
        pkLater.appendChild(pkButton);
      }
      pkButton.type = 'button';
    }
    var form = el('form', 'signin__form');
    form.noValidate = false;
    var field = el('p', 'field field--grow');
    var label = el('label', null, 'Email address');
    label.htmlFor = 'signin-email';
    var input = el('input');
    input.type = 'email';
    input.id = 'signin-email';
    input.autocomplete = 'email';
    input.required = true;
    field.appendChild(label);
    field.appendChild(input);
    var button = el('button', 'btn btn--accent', 'Email me a sign-in code');
    button.type = 'submit';
    form.appendChild(field);
    form.appendChild(button);
    box.appendChild(form);

    // after a send: the six digits from the email
    var codeForm = el('form', 'signin__form signin__code');
    codeForm.hidden = true;
    var codeField = el('p', 'field');
    var codeLabel = el('label', null, 'Sign-in code');
    codeLabel.htmlFor = 'signin-code';
    // the last digit in: on to Sign in, and send it
    var code = codeCells('signin-code', 'Sign-in code', function () {
      if (codeButton.focus) { codeButton.focus(); }
      sendCode();
    });
    codeField.appendChild(codeLabel);
    codeField.appendChild(code.el);
    var codeButton = el('button', 'btn btn--accent', 'Sign in');
    codeButton.type = 'submit';
    codeForm.appendChild(codeField);
    codeForm.appendChild(codeButton);
    box.appendChild(codeForm);
    if (pkLater) { box.appendChild(pkLater); }

    var said = el('p', 'signin__status');
    said.setAttribute('role', 'status');
    box.appendChild(said);
    // the API never says whether it knows an address, so say what to do if no email comes
    var help = el('p', 'signin__help', 'No email after a few minutes? Check your spam folder. ' +
      'The club may have a different address for you: email ');
    var mailto = el('a', null, CONTACT);
    mailto.href = 'mailto:' + CONTACT;
    help.appendChild(mailto);
    help.appendChild(document.createTextNode('.'));
    box.appendChild(help);
    // what the email is used for (Privacy Act IPP 3): sign-in codes and links, nothing else
    var note = el('p', 'signin__privacy', 'We use your email address only to send sign-in codes and links. ');
    var more = el('a', null, 'How the club handles your information');
    more.href = '/privacy/';
    note.appendChild(more);
    note.appendChild(document.createTextNode('.'));
    box.appendChild(note);

    // The API gives the same reply for addresses it doesn't know (so it never says
    // who is a member), so after a send the button stays off only until the address
    // is changed: a mistyped address can be corrected and sent again.
    var sent = null;
    input.addEventListener('input', function () {
      if (sent !== null && input.value.trim() !== sent) {
        sent = null;
        stopWait();
        button.disabled = false;
        said.textContent = '';
        codeForm.hidden = true;                 // a code is for the address it was sent to
        code.clear();
      }
    });

    // Signed in: on to `next` as the API has it (the page the code was asked for
    // from). The same page with only its # changed doesn't load again by itself.
    function goOn(to) {
      var here = String(location.href).split('#')[0];
      location.href = to;
      if (String(to).split('#')[0] === here && location.reload) { location.reload(); }
    }

    // Waiting to be approved: the email's link, opened on another device (a phone,
    // say), can sign this browser in instead ("Sign in the device that asked").
    // Checks every 3 seconds until the link would run out, the code or a passkey
    // signs in, or the address is changed or sent again.
    var waitFor = null, waitTimer = null;
    function stopWait() {
      waitFor = null;
      if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
    }
    function startWait(secret, minutes) {
      stopWait();
      if (!secret || typeof setTimeout !== 'function') { return; }
      var mine = { until: Date.now() + (minutes || 30) * 60000 };
      waitFor = mine;
      var again = function (ms) { if (waitFor === mine) { waitTimer = setTimeout(check, ms); } };
      var check = function () {
        waitTimer = null;
        if (waitFor !== mine) { return; }
        if (Date.now() > mine.until) { waitFor = null; return; }
        post('/auth/wait', { wait: secret }).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (waitFor !== mine) { return; }
            if (res.status === 200 && data.ok) {
              waitFor = null;
              remember(true);
              said.textContent = 'Approved from your email. You’re signed in. Taking you on…';
              goOn(data.next || location.href);
              return;
            }
            if (res.status === 429) { waitFor = null; return; }     // the code and link still work
            again(3000);
          });
        }, function () { again(6000); });                          // offline for a moment: try again
      };
      again(3000);
    }

    // Passkeys: the button asks at once. Where the browser can, the email box also
    // offers the person's saved passkeys as they tap it (a waiting request, renewed
    // before its challenge runs out, a few times at most).
    if (withPasskey) {
      var waiting = null, rounds = 0;
      var stopWaiting = function () {
        if (waiting) { var w = waiting; waiting = null; w.abort(); }
      };
      var suggest = function () {
        if (!window.AbortController || rounds >= 3) { return; }
        rounds += 1;
        var mine = new window.AbortController();
        waiting = mine;
        var renew = setTimeout(function () {
          if (waiting === mine) { stopWaiting(); suggest(); }
        }, 270000);
        passkeySignIn(next, 'conditional', mine.signal).then(function (to) {
          clearTimeout(renew);
          stopWait();
          passkeyHint(true);
          said.textContent = 'You’re signed in. Taking you on…';
          goOn(to);
        }, function (err) {
          clearTimeout(renew);
          if (waiting === mine) {
            waiting = null;
            if (!err.cancelled) { said.textContent = err.message; }
          }
        });
      };
      var P = window.PublicKeyCredential;
      if (typeof P.isConditionalMediationAvailable === 'function') {
        P.isConditionalMediationAvailable().then(function (yes) {
          if (!yes) { return; }
          input.autocomplete = 'email webauthn';
          input.setAttribute('autocomplete', 'email webauthn');
          suggest();
        }, function () { /* no suggestions: the button still works */ });
      }
      pkButton.addEventListener('click', function () {
        stopWaiting();
        rounds = 3;                       // no more waiting requests: one at a time
        pkButton.disabled = true;
        said.textContent = 'Use your passkey when your device asks…';
        passkeySignIn(next).then(function (to) {
          stopWait();
          passkeyHint(true);
          said.textContent = 'You’re signed in. Taking you on…';
          goOn(to);
        }, function (err) {
          pkButton.disabled = false;
          said.textContent = err.message;
        });
      });
    }

    codeForm.addEventListener('submit', function (e) {
      e.preventDefault();
      sendCode();
    });
    function sendCode() {
      if (sent === null || codeButton.disabled) { return; }
      // Enter in any box sends the code, once all six digits are in
      if (!code.full()) {
        said.textContent = 'Enter all six digits of the code from the email.';
        code.focus();
        return;
      }
      codeButton.disabled = true;
      said.textContent = 'Checking…';
      post('/auth/verify-code', { email: sent, code: code.value() })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (res.status === 200 && data.ok) {
              stopWait();
              remember(true);
              said.textContent = 'You’re signed in. Taking you on…';
              goOn(data.next || location.href);
              return;
            }
            if (res.status === 429) { said.textContent = 'Too many tries. Please try again in 15 minutes.'; }
            else { said.textContent = data.error || 'That code didn’t work. Ask for a new code, or use the link in the email.'; }
            codeButton.disabled = false;
            code.clear();
            code.focus();
          });
        })
        .catch(function (err) {
          said.textContent = err.message;
          codeButton.disabled = false;
        });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      button.disabled = true;
      said.textContent = 'Sending…';
      var email = input.value.trim();
      post('/auth/request-link', { email: email, next: next || location.href })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (res.status === 202) {
              sent = email;
              said.textContent = (data.message || 'Check your email for a sign-in code.') +
                ' Type the code in below, or use the link in the email.' +
                (data.wait ? ' Opened on another device, such as your phone, the link can sign in this one instead.' : '') +
                ' Wrong address? Change it above and send again.';
              startWait(data.wait, data.minutes);
              codeForm.hidden = false;
              codeButton.disabled = false;
              code.clear();
              code.focus();
              return;
            }
            if (res.status === 429) { said.textContent = 'Too many requests. Please try again in 15 minutes.'; }
            else if (res.status === 400) { said.textContent = 'That doesn’t look like an email address.'; }
            else { said.textContent = 'Sorry, that didn’t work. Please try again later.'; }
            button.disabled = false;
          });
        })
        .catch(function (err) {
          said.textContent = err.message;
          button.disabled = false;
        });
    });
  }

  var ROLES = { admin: 'club administrator', coach: 'coach', committee: 'committee', family: 'family' };
  var ACTING = { coach: 'a coach', committee: 'the committee', family: 'a family' };

  // "Signed in as paul@example.nz (coach). Sign out"; an admin acting as another
  // role: "Signed in as paul@example.nz (club administrator), acting as a coach."
  function account(box, who) {
    box.textContent = '';
    if (!who) { box.hidden = true; return; }
    box.hidden = false;
    box.classList.add('account-line');
    var acting = who.acting && ACTING[who.acting.role];
    box.appendChild(document.createTextNode('Signed in as ' + who.email + (acting
      ? ' (club administrator), acting as ' + acting + '. '
      : (ROLES[who.role] ? ' (' + ROLES[who.role] + ')' : '') + '. ')));
    // staff: My NCAN, one step away, with their club tools (and their own athletes, if any)
    if (atLeast(who, 'coach') && !/^\/me\/?(index\.html)?$/.test(location.pathname)) {
      var mine = el('a', 'account-line__own', 'My NCAN');
      mine.href = '/me/';
      box.appendChild(mine);
      box.appendChild(document.createTextNode(' · '));
    }
    var out = el('button', 'account-line__out', 'Sign out');
    out.type = 'button';
    out.addEventListener('click', function () {
      out.disabled = true;
      remember(null);
      // this browser's chat notifications stop too (chat-push.js), before the cookie goes
      var stop = window.NCANPush ? NCANPush.forget(true, window) : Promise.resolve();
      var waited = new Promise(function (done) { setTimeout(done, 2000); });
      Promise.race([stop, waited]).then(function () { return post('/auth/sign-out'); })
        .then(function () { location.reload(); }, function () { location.reload(); });
    });
    box.appendChild(out);
  }

  window.NCAN = { api: API, get: get, send: send, sendFile: sendFile, me: me, signIn: signIn, account: account,
    staffOnly: staffOnly,
    home: home, safeNext: safeNext, nextFromHash: nextFromHash, signInLink: signInLink,
    RANK: RANK, atLeast: atLeast, coachesNote: coachesNote, codeCells: codeCells,
    passkey: { supported: passkeysSupported, signIn: passkeySignIn, creationOptions: creationOptions,
      requestOptions: requestOptions, toJSON: credentialJSON, trouble: passkeyTrouble, hint: passkeyHint } };
}());
