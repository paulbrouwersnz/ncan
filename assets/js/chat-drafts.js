/*
  chat-drafts.js - keeps what's typed in the team chat (/chat/, assets/js/chat.js)
  until it's sent, one draft for each chat. Tests: tests/js/chat-drafts.test.js.

  Each draft is kept in three places, and looked for in this order:
    1. in memory, while the page is open: another chat can be opened and come back from;
    2. in sessionStorage, so it's there after a reload. It goes when the tab closes;
    3. in localStorage, so it's there when the browser is opened again, for KEEP_DAYS.
  Messages can be about children and computers are shared, so:
    - a draft belongs to one person and one chat's whole address, and is never read
      back for anyone or anywhere else;
    - safeguarding concerns, and anything typed while an administrator acts as
      someone else, are never put in localStorage (`tabOnly`);
    - signing out, or being signed out, removes them all (account-link.js's
      forgetDrafts, which knows PREFIX too), and so does someone else signing in.

  ChatDrafts(win, who, now) -> for the signed-in person (/auth/me):
    get(place)                   -> the draft (a plain object), or null
    set(place, draft, tabOnly)   -> keeps it; null removes it
    clear()                      -> removes every draft
    sentElsewhere(event)         -> for the window's 'storage' event: a draft sent or
                                    dropped in another tab goes from this one too
  ChatDrafts.of(box)             -> what's worth keeping of a message box, or null if it's empty
*/
(function (root) {
  'use strict';

  var PREFIX = 'ncan-chat-draft:';
  var KEEP_DAYS = 7;

  function ChatDrafts(win, who, now) {
    now = now || Date.now;
    var memory = {};
    var email = who.email;
    var acting = who.acting ? who.acting.role + '/' + (who.acting.email || '') + ':' : '';

    // a browser can refuse storage altogether: then drafts are kept in memory only
    function store(name) { try { return win[name] || null; } catch (e) { return null; } }
    var tab = store('sessionStorage'), device = store('localStorage');

    function key(place) { return PREFIX + acting + place; }
    function drop(s, k) { try { s.removeItem(k); } catch (e) { /* blocked */ } }
    function read(s, k) {
      try {
        var kept = JSON.parse(s.getItem(k));
        return kept && kept.email === email && now() - kept.at < KEEP_DAYS * 864e5 ? kept.draft : null;
      } catch (e) { return null; }
    }
    // signed out in another tab: this one keeps nothing more on the device
    function signedOut() {
      try { return device.getItem('ncan-signed-in') !== '1'; } catch (e) { return false; }
    }
    function write(s, k, draft) {
      try { s.setItem(k, JSON.stringify({ email: email, at: now(), draft: draft })); }
      catch (e) { drop(s, k); }       // full or blocked: not an older draft instead
    }
    function each(s, fn) {
      try { Object.keys(s).forEach(function (k) { if (k.indexOf(PREFIX) === 0) { fn(k); } }); } catch (e) { /* blocked */ }
    }

    function get(place) {
      var k = key(place);
      return memory[k] || read(tab, k) || read(device, k);
    }
    function set(place, draft, tabOnly) {
      var k = key(place);
      if (!draft) {
        delete memory[k];
        drop(tab, k);
        drop(device, k);
        return;
      }
      memory[k] = draft;
      if (signedOut()) { return; }
      write(tab, k, draft);
      if (!tabOnly && !acting) { write(device, k, draft); }
    }
    function clear() {
      memory = {};
      [tab, device].forEach(function (s) { each(s, function (k) { drop(s, k); }); });
    }
    function sentElsewhere(e) {
      if (!e.key || e.key.indexOf(PREFIX) !== 0 || e.newValue || !e.oldValue) { return; }
      var was;
      try { was = JSON.stringify(JSON.parse(e.oldValue).draft); } catch (x) { return; }
      if (JSON.stringify(memory[e.key] || read(tab, e.key)) !== was) { return; }     // typed something else here
      delete memory[e.key];
      drop(tab, e.key);
    }

    // someone else's, and old ones, aren't left on the device
    [tab, device].forEach(function (s) { each(s, function (k) { if (!read(s, k)) { drop(s, k); } }); });

    return { get: get, set: set, clear: clear, sentElsewhere: sentElsewhere };
  }

  // box: {text, files, picked, everyone, urgent, comments, poll}. Files still uploading
  // can't be kept: their names are, so the page can say they need adding again.
  ChatDrafts.of = function (box) {
    var files = box.files || [];
    if (!box.text.trim() && !files.length && !box.poll) { return null; }
    return {
      text: box.text,
      files: files.filter(function (f) { return !f.busy; }).map(function (f) { return { id: f.id, name: f.name, size: f.size }; }),
      lost: files.filter(function (f) { return f.busy; }).map(function (f) { return f.name; }),
      picked: (box.picked || []).map(function (p) { return { id: p.id, name: p.name }; }),
      everyone: !!box.everyone,
      urgent: !!box.urgent,
      comments: box.comments !== false,
      poll: box.poll ? { choices: box.poll.choices.slice(), several: !!box.poll.several } : null
    };
  };
  ChatDrafts.PREFIX = PREFIX;

  if (typeof module !== 'undefined' && module.exports) { module.exports = ChatDrafts; }
  else { root.ChatDrafts = ChatDrafts; }
}(this));
