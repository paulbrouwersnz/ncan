/*
  date-field.js - admin date boxes that read dd/mm/yyyy, whatever the browser's language.

  A native <input type="date"> takes its order from the browser's own language, so an
  admin whose Chrome is in US English saw 12/18/2026. Each date input on the page (and
  any added later) gets a text box beside it that shows and takes dd/mm/yyyy, and a
  calendar button that opens the browser's own picker. The native input stays in the
  page, hidden, and keeps its id, value (yyyy-mm-dd), events and required/disabled, so
  page scripts carry on reading and setting it exactly as before.

  Typing: 18/12/2026, 18-12-26, 18.12.2026 and 18122026 all mean 18 December 2026.
  Labels point at the text box. Opt one input out with data-native-date.
*/
(function (root) {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // yyyy-mm-dd -> dd/mm/yyyy ('' for anything else)
  function show(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  // what was typed -> yyyy-mm-dd, '' for nothing typed, null for not a date
  function parse(text) {
    var s = String(text || '').trim();
    if (!s) { return ''; }
    var d, m, y, p;
    if ((p = /^(\d{1,2})\D+(\d{1,2})\D+(\d{2}|\d{4})$/.exec(s))) {
      d = +p[1]; m = +p[2]; y = p[3];
    } else if ((p = /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(s))) {
      d = +p[1]; m = +p[2]; y = p[3];
    } else { return null; }
    y = y.length === 2 ? 2000 + +y : +y;
    var t = new Date(Date.UTC(y, m - 1, d));
    if (y < 1000 || t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) { return null; }
    return y + '-' + pad(m) + '-' + pad(d);
  }

  var api = { show: show, parse: parse };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof document === 'undefined') { return; }
  root.NCANDateField = api;

  var proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  var calIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
    '<rect x="3.5" y="5" width="17" height="15.5" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function enhance(native) {
    if (native.dataset.dateField || native.hasAttribute('data-native-date') || !native.parentNode) { return; }
    native.dataset.dateField = '1';
    var doc = native.ownerDocument;
    var box = doc.createElement('span');
    box.className = 'date-field';
    var text = doc.createElement('input');
    text.type = 'text';
    text.className = 'date-field__text';
    text.inputMode = 'numeric';
    text.autocomplete = 'off';
    text.placeholder = 'dd/mm/yyyy';
    text.maxLength = 10;
    text.size = 8;
    text.spellcheck = false;
    if (native.id) { text.id = native.id + '-text'; }
    ['aria-describedby', 'aria-label', 'title'].forEach(function (a) {
      if (native.hasAttribute(a)) { text.setAttribute(a, native.getAttribute(a)); }
    });
    var pick = doc.createElement('span');
    pick.className = 'date-field__pick';
    pick.innerHTML = calIcon;

    native.parentNode.insertBefore(box, native);
    box.appendChild(text);
    box.appendChild(pick);
    pick.appendChild(native);       // laid over the icon: a tap on it is a tap on the date box
    native.classList.add('date-field__native');
    native.tabIndex = -1;
    native.setAttribute('aria-hidden', 'true');

    // labels go to the text box
    if (native.id && text.id) {
      Array.prototype.forEach.call(doc.querySelectorAll('label[for="' + native.id + '"]'), function (l) {
        l.htmlFor = text.id;
      });
    }

    function sync() {
      var v = proto.get.call(native);
      if (parse(text.value) !== v) { text.value = show(v); }
      text.removeAttribute('aria-invalid');
      text.setCustomValidity('');
    }
    function mirror() {
      text.disabled = native.disabled;
      text.required = native.required;
      text.readOnly = native.readOnly;
      box.classList.toggle('is-disabled', native.disabled);
    }
    // page scripts set .value: show it
    Object.defineProperty(native, 'value', {
      configurable: true,
      get: function () { return proto.get.call(native); },
      set: function (v) { proto.set.call(native, v); sync(); }
    });
    function fire(type) {
      native.dispatchEvent(new Event(type, { bubbles: true }));
    }
    function take(final) {
      var v = parse(text.value);
      if (v === null) {
        if (final) {
          text.setAttribute('aria-invalid', 'true');
          text.setCustomValidity('Use dd/mm/yyyy, e.g. 18/12/2026');
        }
        return;
      }
      text.removeAttribute('aria-invalid');
      text.setCustomValidity('');
      if (v !== proto.get.call(native)) {
        proto.set.call(native, v);
        fire('input');
        fire('change');
      }
      if (final && v) { text.value = show(v); }
    }
    text.addEventListener('input', function () { take(false); });
    text.addEventListener('change', function () { take(true); });
    text.addEventListener('blur', function () { take(true); });
    text.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { take(true); }
      if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); open(); }
    });
    native.addEventListener('input', sync);
    native.addEventListener('change', sync);
    native.addEventListener('focus', function () { if (doc.activeElement === native) { text.focus(); } });
    function open() {
      if (native.disabled || native.readOnly) { return; }
      try { native.showPicker(); } catch (err) { native.focus(); }
    }
    // Chrome opens its picker only from the icon or showPicker; Safari and Firefox
    // open it on a click anywhere on the box
    native.addEventListener('click', function (e) {
      if (typeof native.showPicker === 'function') { e.preventDefault(); open(); }
    });
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(mirror).observe(native, { attributes: true, attributeFilter: ['disabled', 'required', 'readonly'] });
    }
    mirror();
    sync();
  }

  function scan(node) {
    if (!node || node.nodeType !== 1) { return; }
    if (node.matches('input[type="date"]')) { enhance(node); }
    Array.prototype.forEach.call(node.querySelectorAll('input[type="date"]'), enhance);
  }

  function start() {
    scan(document.body);
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(function (list) {
        list.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, scan); });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start); } else { start(); }
})(this);
