/*
  chat-push.js - the team chat's browser notifications (Web Push), from every page.

  Notifications come through the service worker (sw.js, at the site's root, so
  for the whole site), not through a page: whichever page is open, or none, a
  browser that allowed them shows one notification for each new message,
  mention or announcement, however many tabs are open. The push service sends
  each notification to the browser once; sw.js holds it back only when the chat
  it's for is already open in front.

  This file keeps that working from any page, for someone signed in, not just
  from the chat (/chat/):
  - notifications allowed here: makes sure this browser's subscription is
    saved with the API (POST /v1/web-chat/push) for the person signed in now,
    and made again if it's missing or was made with an older key of the API's;
  - not asked yet: a small bar under the header offers to turn them on ("Not
    now" hides it for 30 days on this browser);
  - signing out (ncan-account.js): forget() takes this browser's subscription
    off the API first, so the next person on this computer isn't told.

  - a notification clicked: an iPhone's Home Screen app opens at its start page,
    not at the chat it was given (WebKit bug 263687), so sw.js leaves a note of
    where it was going; a page opened as an app (display-mode standalone) in the
    next minute goes there (followNote). The chat page itself just drops it.

  The API is asked (GET /v1/web-chat: whether the chat is on for me, and the key)
  at most every 6 hours, and only on a device that has signed in (account-link.js's
  hint). The person's own settings still apply as it's sent (ncan-api's
  webpush.py): muted chats and teams, and quiet hours.

  Loaded on every page from partials/head.html, before chat.js, which uses
  NCANPush for its own "Browser notifications" box. Kept testable in Node
  (tests/js/chat-push.test.js): what to do on a page.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANPush = api;
  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', function () { api.start(root); });
    } else {
      api.start(root);
    }
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY_HINT = 'ncan-chat-push-key';      // the API key this browser subscribed with
  var CHECK = 'ncan-chat-push-check';        // {at, on, key}: GET /web-chat's answer, kept a while
  var LATER = 'ncan-chat-push-later';        // when "Not now" was pressed on the bar
  var CHECK_MS = 6 * 3600e3;
  var LATER_MS = 30 * 864e5;

  function store(win) {
    try { return win.localStorage; } catch (e) { return null; }
  }
  function read(win, key) {
    var s = store(win);
    try { return s ? s.getItem(key) : null; } catch (e) { return null; }
  }
  function write(win, key, value) {
    var s = store(win);
    try {
      if (!s) { return; }
      if (value === null) { s.removeItem(key); } else { s.setItem(key, value); }
    } catch (e) { /* storage blocked */ }
  }

  function supported(win) {
    return !!(win.navigator && 'serviceWorker' in win.navigator && 'PushManager' in win && 'Notification' in win);
  }

  function keyBytes(b64) {
    var s = atob((b64 + '==='.slice((b64.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) { out[i] = s.charCodeAt(i); }
    return out;
  }

  function api(win) { return win.NCANApiBase.base(win.location.hostname); }

  function post(win, path, body, keepalive) {
    return win.fetch(api(win) + path, {
      method: 'POST', credentials: 'include', keepalive: !!keepalive,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
  }

  function registration(win) {
    return win.navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function () {
      return win.navigator.serviceWorker.ready;
    });
  }

  // This browser's subscription, if it has one
  function current(win) {
    if (!supported(win)) { return Promise.resolve(null); }
    return win.navigator.serviceWorker.getRegistration('/').then(function (reg) {
      return reg ? reg.pushManager.getSubscription() : null;
    });
  }

  // Subscribe this browser (permission already given) with the API's key, or renew a
  // subscription made with an older key, and save it with the API for whoever is
  // signed in. Resolves with the subscription; rejects with the API's words.
  function subscribe(key, win) {
    win = win || self;
    return registration(win).then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) {
        var hint = read(win, KEY_HINT);
        if (sub && hint && hint !== key) {
          return sub.unsubscribe().then(function () { return null; });
        }
        return sub;
      }).then(function (sub) {
        return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      });
    }).then(function (sub) {
      return post(win, '/web-chat/push', { subscription: sub.toJSON() }).then(function (r) {
        if (r.status === 204) {
          write(win, KEY_HINT, key);
          return sub;
        }
        return r.json().catch(function () { return {}; }).then(function (b) {
          throw new Error((b && b.error) || 'The club’s service didn’t take this browser.');
        });
      });
    });
  }

  // Stop this browser's notifications: unsubscribe, and take it off the API (while
  // still signed in). Never rejects.
  function forget(keepalive, win) {
    win = win || self;
    write(win, CHECK, null);
    return current(win).then(function (sub) {
      if (!sub) { return null; }
      var endpoint = sub.endpoint;
      return sub.unsubscribe().catch(function () {}).then(function () {
        return post(win, '/web-chat/push/remove', { endpoint: endpoint }, keepalive).catch(function () {});
      });
    }).catch(function () { return null; });
  }

  // What to do on this page: 'sync' (make sure the API has this browser), 'offer'
  // (the bar), or null. `s`: {path, signedIn, supported, permission, on, key,
  // later (ms, or 0), now}
  function plan(s) {
    if (!s.signedIn || !s.supported || !s.on || !s.key) { return null; }
    if (/^\/(chat|sign-in)(\/|$)/.test(s.path || '')) { return null; }   // the chat looks after itself
    if (s.permission === 'granted') { return 'sync'; }
    if (s.permission === 'default' && !(s.later && s.now - s.later < LATER_MS)) { return 'offer'; }
    return null;
  }

  // GET /web-chat, or the answer kept from the last 6 hours: {on, key, fresh}
  function check(win, now) {
    var kept = null;
    try { kept = JSON.parse(read(win, CHECK) || 'null'); } catch (e) { kept = null; }
    if (kept && now - kept.at < CHECK_MS && now >= kept.at) {
      return Promise.resolve({ on: !!kept.on, key: kept.key || null, fresh: false });
    }
    return win.fetch(api(win) + '/web-chat', { credentials: 'include', cache: 'no-store' }).then(function (r) {
      if (r.status === 401 || (!r.ok && r.status !== 404)) { return null; }
      return (r.ok ? r.json() : Promise.resolve({ on: false })).then(function (w) {   // 404: teams aren't on
        var out = { on: !!(w && w.on), key: (w && w.push_key) || null, fresh: true };
        write(win, CHECK, JSON.stringify({ at: now, on: out.on, key: out.key }));
        return out;
      });
    });
  }

  function offerText() {
    return 'Get a notification on this device when there’s something new in your team chats, even when the chat isn’t open.';
  }

  function offer(win, key) {
    var doc = win.document;
    if (doc.querySelector('.push-offer')) { return; }
    var box = doc.createElement('div');
    box.className = 'push-offer';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Chat notifications');
    var wrap = doc.createElement('div');
    wrap.className = 'wrap push-offer__wrap';
    var p = doc.createElement('p');
    p.textContent = offerText();
    var on = doc.createElement('button');
    on.type = 'button';
    on.className = 'btn btn--sm';
    on.textContent = 'Turn on notifications';
    var later = doc.createElement('button');
    later.type = 'button';
    later.className = 'btn btn--ghost btn--sm';
    later.textContent = 'Not now';
    later.addEventListener('click', function () {
      write(win, LATER, String(Date.now()));
      box.remove();
    });
    on.addEventListener('click', function () {
      on.disabled = later.disabled = true;
      win.Notification.requestPermission().then(function (answer) {
        if (answer !== 'granted') {
          if (answer === 'default') { write(win, LATER, String(Date.now())); }
          box.remove();
          return null;
        }
        return subscribe(key, win).then(function () {
          p.textContent = 'Notifications are on for this browser. You can turn them off on the chat’s home page.';
          on.remove();
          later.textContent = 'Close';
          later.disabled = false;
          later.onclick = function () { box.remove(); };
        });
      }).catch(function (e) {
        p.textContent = (e && e.message) || 'Notifications couldn’t be turned on.';
        later.disabled = false;
      });
    });
    wrap.appendChild(p);
    wrap.appendChild(on);
    wrap.appendChild(later);
    box.appendChild(wrap);
    var header = doc.querySelector('.site-header');
    if (header && header.parentNode) { header.parentNode.insertBefore(box, header.nextSibling); }
    else if (doc.body) { doc.body.insertBefore(box, doc.body.firstChild); }
  }

  // The note sw.js leaves when a notification is clicked: {where: '#/sub/7/m/41', at}
  var NOTE = { cache: 'ncan-note', key: '/__ncan/note-open' };
  var NOTE_MS = 60e3;

  // what a page does with that note: 'go' there, 'drop' it, or null (leave it be)
  function noteAction(s) {
    var n = s.note;
    if (!n) { return null; }
    if (typeof n.where !== 'string' || !/^#\/[\w\/-]*$/.test(n.where)) { return 'drop'; }
    var age = s.now - Number(n.at);
    if (!(age >= 0 && age < NOTE_MS)) { return 'drop'; }
    if (/^\/chat(\/|$)/.test(s.path || '')) { return 'drop'; }   // the chat was opened, or is told where
    return s.standalone ? 'go' : null;      // a browser's tab: the new window it opened goes there itself
  }

  function standalone(win) {
    return !!(win.navigator && win.navigator.standalone) ||
      !!(win.matchMedia && win.matchMedia('(display-mode: standalone)').matches);
  }

  function followNote(win) {
    var c = win.caches;
    if (!c) { return Promise.resolve(null); }
    return c.has(NOTE.cache).then(function (has) {
      if (!has) { return null; }
      return c.open(NOTE.cache).then(function (box) {
        return box.match(NOTE.key).then(function (r) { return r ? r.json() : null; }).then(function (note) {
          var todo = noteAction({ note: note, now: Date.now(), path: win.location.pathname, standalone: standalone(win) });
          if (!todo) { return null; }
          return box.delete(NOTE.key).then(function () {
            if (todo === 'go') { win.location.assign('/chat/' + note.where); }
            return todo;
          });
        });
      });
    }).catch(function () { return null; });
  }

  function start(win) {
    if (supported(win)) {
      followNote(win);
      win.document.addEventListener('visibilitychange', function () {
        if (win.document.visibilityState === 'visible') { followNote(win); }
      });
    }
    if (!win.NCANApiBase || !supported(win)) { return; }
    if (read(win, 'ncan-signed-in') !== '1') { return; }     // account-link.js's hint
    var path = win.location.pathname;
    if (/^\/(chat|sign-in)(\/|$)/.test(path)) { return; }
    var permission = win.Notification.permission;
    if (permission === 'denied') { return; }
    var now = Date.now();
    check(win, now).then(function (w) {
      if (!w) { return null; }
      var todo = plan({ path: path, signedIn: true, supported: true, permission: permission, on: w.on, key: w.key,
        later: Number(read(win, LATER)) || 0, now: now });
      if (todo === 'offer') { offer(win, w.key); return null; }
      if (todo !== 'sync') { return null; }
      // asked the API just now: save this browser again, for whoever is signed in now;
      // otherwise only when it lost its subscription or the key changed
      return current(win).then(function (sub) {
        if (w.fresh || !sub || read(win, KEY_HINT) !== w.key) { return subscribe(w.key, win); }
        return null;
      });
    }).catch(function () { /* the next page tries again */ });
  }

  return { KEY_HINT: KEY_HINT, CHECK: CHECK, LATER: LATER, CHECK_MS: CHECK_MS, LATER_MS: LATER_MS,
    supported: supported, keyBytes: keyBytes, subscribe: subscribe, forget: forget, current: current,
    plan: plan, offerText: offerText, start: start, NOTE: NOTE, NOTE_MS: NOTE_MS, noteAction: noteAction,
    followNote: followNote };
}));
