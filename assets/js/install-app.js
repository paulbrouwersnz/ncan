/*
  install-app.js - "Install ncan.nz as an app", in the footer of every page.

  Chrome and Edge (Windows, Mac, ChromeOS, Android) offer to install a site that
  has a web app manifest (site.webmanifest: name, icons, start_url, "display":
  "standalone"). They tell the page with a `beforeinstallprompt` event, which the
  page can keep and use from its own button. So the footer's button
  ([data-install-app], partials/footer.html) shows only when the browser says the
  site can be installed, and never once it is (opened as the app, or just
  installed: `appinstalled`). Pressing it shows the browser's own install box.
  Installed, the site gets its own window, a Start menu / Dock icon, and the
  team chat's notifications (chat-push.js, sw.js) under its name.

  iPhones and iPads have no install prompt: there the footer says how (Share,
  then Add to Home Screen), unless the site is already open from the Home Screen.

  Kept testable in Node (tests/js/install-app.test.js): which platform gets the hint.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.NCANInstall = api;
  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', function () { api.start(root); });
    } else {
      api.start(root);
    }
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // An iPhone or iPad (iPadOS says it's a Mac, but has a touch screen)
  function isIOS(ua, touchPoints) {
    return /iPhone|iPad|iPod/.test(ua || '') || (/Macintosh/.test(ua || '') && (touchPoints || 0) > 1);
  }

  function installed(win) {
    var mm = win.matchMedia && win.matchMedia('(display-mode: standalone)');
    return !!((mm && mm.matches) || win.navigator.standalone);
  }

  function start(win) {
    var doc = win.document;
    var box = doc.querySelector('[data-install-app]');
    if (!box || installed(win)) { return; }
    var button = box.querySelector('button');
    var hint = box.querySelector('[data-install-hint]');
    var kept = null;

    win.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();               // no mini-infobar: the footer's button instead
      kept = e;
      box.hidden = false;
      if (button) { button.hidden = false; }
      if (hint) { hint.hidden = true; }
    });
    win.addEventListener('appinstalled', function () { kept = null; box.hidden = true; });
    if (button) {
      button.addEventListener('click', function () {
        if (!kept) { return; }
        var ask = kept;
        kept = null;
        ask.prompt();
        ask.userChoice.then(function (c) { if (c && c.outcome === 'accepted') { box.hidden = true; } }, function () {});
      });
    }
    if (hint && isIOS(win.navigator.userAgent, win.navigator.maxTouchPoints)) {
      box.hidden = false;
      hint.hidden = false;
      if (button) { button.hidden = true; }
    }
  }

  return { isIOS: isIOS, start: start };
}));
