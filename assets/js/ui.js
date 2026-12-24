/*
  ui.js - small pieces every page script was making for itself (NCANUI), so they
  look and behave the same everywhere. Load it before the page's own script.

    el(tag, cls, text)        -> a new element with a class and its words
    plural(n, one, many)      -> "1 result", "3 results" (many defaults to one + "s")
    ordinal(n)                -> "1st", "2nd", "11th", "23rd"
    copy(text, button, quiet) -> copies the words. The button says "Copied" for a
                                 moment (an icon button: its tooltip says "Link
                                 copied"). Where the browser won't copy, a small
                                 dialog shows the words selected, to copy by hand
                                 (quiet: no dialog, for a copy the page makes by
                                 itself). Resolves true when copied.
    ask(opts)                 -> a small dialog in place of the browser's confirm()
                                 and prompt(). opts: title, text, ok ("OK"),
                                 cancel ("Cancel"), danger (a red OK), input (a
                                 label: asks for words), value, multiline, type,
                                 max, required. Resolves true (or the words typed)
                                 for OK, null for Cancel or Escape.
    tell(title, text)         -> a dialog with one Close button, in place of alert()
    canShare()                -> true where share() opens the device's share sheet:
                                 a phone, a tablet or the installed app.
    share({url, title, text}, button) -> the share sheet there; elsewhere (or if
                                 sharing fails) copy(url, button). Resolves
                                 'shared', 'copied' or false.

    sending(button, say, sent, got, words) -> for a button that sends a change.
                                 `sent` is NCAN.send()'s promise. The button is off
                                 until it settles, then always on again. An answer
                                 (even a refusal) goes to got(r). No answer at all
                                 (no connection): say(words), or a dialog when say
                                 is null. words: NOT_SAVED unless given; UNSURE for
                                 a change that would happen twice if sent again.
                                 Resolves to what got, or say, returned.
                                 tests/js/no-answer.test.js fails if a send can
                                 go unanswered without a word.

    dialog(opts)              -> the same dialog, built but not shown, for a page
                                 that needs more in it than ask() gives (opts:
                                 title, text, cls). Returns {dialog, form, text,
                                 acts, show(focus)}.

  Loaded on every page from partials/head.html (deferred), and by some pages in
  their body as well, before their own script.

  The words-only helpers (plural, ordinal) run in Node for tests/js/ui.test.js.
*/
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else if (!root.NCANUI) { root.NCANUI = api; } // loaded twice on some pages: keep the first
}(this, function (root) {
  'use strict';

  function doc() { return root.document; }

  function el(tag, cls, text) {
    var e = doc().createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined && text !== null) { e.textContent = text; }
    return e;
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  function ordinal(n) {
    if (n % 100 >= 11 && n % 100 <= 13) { return n + 'th'; }
    return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  }

  /* dialog, ask and tell ---------------------------------------------------- */
  // The site's dialog, built but not shown: a heading, optional words, and a row
  // of buttons (acts). Put more in with form.insertBefore(x, acts). show(focus)
  // opens it over the page; on close it is taken away and focus goes back.
  var count = 0;
  function dialog(opts) {
    opts = opts || {};
    var id = 'ui-dialog-' + (count += 1);
    var d = el('dialog', 'dialog ui-dialog' + (opts.cls ? ' ' + opts.cls : ''));
    d.setAttribute('aria-labelledby', id + '-head');
    var form = el('form', 'dialog-form');
    form.method = 'dialog';
    var head = el('div', 'dialog-form__head');
    head.appendChild(el('h2', null, opts.title || 'Are you sure?')).id = id + '-head';
    form.appendChild(head);
    var text = opts.text ? form.appendChild(el('p', 'ui-dialog__text', opts.text)) : null;
    var acts = form.appendChild(el('p', 'ui-dialog__acts'));
    d.appendChild(form);
    function show(focus) {
      doc().body.appendChild(d);
      var from = doc().activeElement;
      d.addEventListener('close', function () {
        d.remove();
        if (from && from.focus && from.isConnected) { from.focus(); }
      });
      if (d.showModal) { d.showModal(); } else { d.setAttribute('open', ''); }
      if (focus) { focus.focus(); }
    }
    return { id: id, dialog: d, form: form, text: text, acts: acts, show: show };
  }

  function ask(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var box = dialog(opts), d = box.dialog, form = box.form, acts = box.acts, id = box.id;
      var input = null;
      if (opts.input) {
        var p = el('p', 'field');
        var lab = el('label', null, opts.input);
        lab.htmlFor = id + '-input';
        input = el(opts.multiline ? 'textarea' : 'input');
        input.id = id + '-input';
        if (opts.max) { input.maxLength = opts.max; }
        if (opts.type) { input.type = opts.type; }
        if (opts.value !== undefined && opts.value !== null) { input.value = opts.value; }
        if (opts.readOnly) { input.readOnly = true; }
        p.appendChild(lab);
        p.appendChild(input);
        form.insertBefore(p, acts);
      }
      var no = null;
      if (opts.cancel !== false) {
        no = el('button', 'btn btn--ghost btn--sm', opts.cancel || 'Cancel');
        no.type = 'button';
        acts.appendChild(no);
      }
      var yes = el('button', 'btn btn--sm' + (opts.danger ? ' btn--danger' : ''), opts.ok || 'OK');
      yes.type = 'submit';
      acts.appendChild(yes);
      var answer = null;
      if (no) { no.addEventListener('click', function () { d.close(); }); }
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (opts.required && input && !input.value.trim()) { input.focus(); return; }
        answer = input && !opts.readOnly ? input.value.trim() : true;
        d.close();
      });
      d.addEventListener('close', function () { resolve(answer); });
      box.show(input || yes);
      if (input && (opts.readOnly || opts.select)) { input.select(); }
    });
  }
  function tell(title, text) { return ask({ title: title, text: text, ok: 'Close', cancel: false }); }

  /* sending a change ---------------------------------------------------------- */
  var NOT_SAVED = 'Not saved: the club couldn’t be reached. Check your connection and try again.';
  var UNSURE = 'The club couldn’t be reached, so we couldn’t confirm that. It may have been saved: check before trying again.';
  function sending(button, say, sent, got, words) {
    if (button) { button.disabled = true; }
    return sent.then(function (r) {
      if (button) { button.disabled = false; }
      return got(r);
    }, function () {
      if (button) { button.disabled = false; }
      return say ? say(words || NOT_SAVED) : tell('No connection', words || NOT_SAVED);
    });
  }

  /* copy --------------------------------------------------------------------- */
  function copyOld(text) {
    var box = el('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    doc().body.appendChild(box);
    box.select();
    var ok = false;
    try { ok = doc().execCommand('copy'); } catch (e) { ok = false; }
    box.remove();
    return ok;
  }
  function done(button) {
    if (!button) { return; }
    var icon = !button.textContent.trim();
    if (icon) {
      var title = button.title, label = button.getAttribute('aria-label');
      button.title = 'Link copied';
      button.setAttribute('aria-label', 'Link copied');
      button.classList.add('is-done');
      setTimeout(function () {
        button.title = title;
        if (label === null) { button.removeAttribute('aria-label'); } else { button.setAttribute('aria-label', label); }
        button.classList.remove('is-done');
      }, 2000);
      return;
    }
    if (button.ncanWas === undefined) { button.ncanWas = button.textContent; }
    button.textContent = 'Copied';
    clearTimeout(button.ncanCopied);
    button.ncanCopied = setTimeout(function () { button.textContent = button.ncanWas; button.ncanWas = undefined; }, 2000);
  }
  function copy(text, button, quiet) {
    var clip = root.navigator && root.navigator.clipboard;
    var tried = clip && clip.writeText ? clip.writeText(text) : Promise.reject(new Error('no clipboard'));
    return tried.then(function () { done(button); return true; }, function () {
      if (copyOld(text)) { done(button); return true; }
      if (quiet) { return false; }
      return ask({ title: 'Copy this', text: 'Your browser didn’t let the page copy it. It’s selected below: press Ctrl+C (or ⌘C on a Mac) to copy it.',
        input: 'To copy', value: text, readOnly: true, ok: 'Done', cancel: false }).then(function () { return false; });
    });
  }

  /* share ---------------------------------------------------------------------
     A phone, a tablet or the installed My NCAN app (which has no address bar to
     copy from) gets the device's own share sheet: Messages, WhatsApp, Messenger,
     email, or Copy. A computer with a mouse copies the link, as before, since its
     share sheet (where it has one) is a detour from what people expect there. */
  function canShare(win) {
    win = win || root;
    var nav = win && win.navigator;
    if (!nav || typeof nav.share !== 'function') { return false; }
    var mq = function (q) { try { return !!(win.matchMedia && win.matchMedia(q).matches); } catch (e) { return false; } };
    return !!nav.standalone || mq('(display-mode: standalone)') || mq('(display-mode: minimal-ui)') ||
      mq('(pointer: coarse)') || /Mobi|Android|iPad|iPhone/i.test(nav.userAgent || '');
  }
  // data: {url, title, text}. Resolves 'shared', 'copied', or false (closed, or not copied).
  function share(data, button) {
    if (!canShare()) { return copy(data.url, button).then(function (ok) { return ok ? 'copied' : false; }); }
    var what = { url: data.url };
    if (data.title) { what.title = data.title; }
    if (data.text) { what.text = data.text; }
    return root.navigator.share(what).then(function () { return 'shared'; }, function (err) {
      // closed without sharing: nothing to do. Anything else (no permission): copy instead
      if (err && err.name === 'AbortError') { return false; }
      return copy(data.url, button).then(function (ok) { return ok ? 'copied' : false; });
    });
  }

  return { el: el, plural: plural, ordinal: ordinal, dialog: dialog, ask: ask, tell: tell, copy: copy,
           sending: sending, NOT_SAVED: NOT_SAVED, UNSURE: UNSURE, canShare: canShare, share: share };
}));
