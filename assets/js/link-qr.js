/*
  link-qr.js - a QR code for a page's link, for posters at the track and printed
  newsletters: NCANLinkQR.show(url, title) opens a small window with the code (qr.js),
  the address in words, a Download button (a PNG) and Print.
  NCANLinkQR.button(getUrl, title, cls) makes the small QR button that opens it.

  Loads qr.js the first time a code is shown, if the page hasn't already. Without
  <dialog> the buttons aren't made.
*/
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2zM16 16h2v2h-2z"/></svg>';
  var dlg = null;

  function el(tag, cls, words) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (words) { e.textContent = words; }
    return e;
  }
  function usable() { return typeof HTMLDialogElement === 'function'; }
  // qr.js, once
  var loading = null;
  function needQr() {
    if (window.NCANQR) { return Promise.resolve(); }
    if (!loading) {
      loading = new Promise(function (ok, no) {
        var s = document.createElement('script');
        s.src = '/assets/js/qr.js';
        s.onload = ok; s.onerror = no;
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  function build() {
    if (dlg) { return dlg; }
    dlg = el('dialog', 'link-qr');
    dlg.setAttribute('aria-labelledby', 'link-qr-title');
    dlg.innerHTML =
      '<h2 class="link-qr__title" id="link-qr-title">QR code</h2>' +
      '<div class="link-qr__code" id="link-qr-code"></div>' +
      '<p class="link-qr__url" id="link-qr-url"></p>' +
      '<p class="link-qr__actions">' +
        '<button type="button" class="btn btn--sm" id="link-qr-download">Download</button> ' +
        '<button type="button" class="btn btn--ghost btn--sm" id="link-qr-print">Print</button> ' +
        '<button type="button" class="btn btn--ghost btn--sm" id="link-qr-close">Close</button>' +
      '</p>';
    document.body.appendChild(dlg);
    dlg.querySelector('#link-qr-close').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) { dlg.close(); } });
    dlg.querySelector('#link-qr-download').addEventListener('click', download);
    dlg.querySelector('#link-qr-print').addEventListener('click', print);
    return dlg;
  }

  var shown = { url: '', title: '' };
  function show(url, title) {
    if (!usable()) { return; }
    needQr().then(function () { draw(url, title); }, function () { /* no code: the link still copies */ });
  }
  function draw(url, title) {
    var d = build();
    shown = { url: url, title: title || document.title };
    d.querySelector('#link-qr-title').textContent = shown.title;
    var box = d.querySelector('#link-qr-code');
    box.textContent = '';
    try { box.appendChild(window.NCANQR.svg(url, { size: '220px' })); }
    catch (e) { box.appendChild(el('p', null, 'This address is too long for a QR code.')); }
    d.querySelector('#link-qr-url').textContent = url.replace(/^https?:\/\//, '');
    if (!d.open) { d.showModal(); }
  }

  // the code as a PNG: 1000 px square, with the quiet zone
  function download() {
    var svg = dlg.querySelector('#link-qr-code svg');
    if (!svg) { return; }
    var copy = svg.cloneNode(true);
    copy.setAttribute('width', '1000'); copy.setAttribute('height', '1000');
    copy.style.width = copy.style.height = '';
    var img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas');
      c.width = c.height = 1000;
      var g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0, 1000, 1000);
      c.toBlob(function (blob) {
        if (!blob) { return; }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'qr-' + (shown.title || 'ncan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) + '.png';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
      }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  }

  // a sheet with the code, what it is and the address: printed from a window of its own
  function print() {
    var svg = dlg.querySelector('#link-qr-code svg');
    if (!svg) { return; }
    var w = window.open('', '_blank', 'noopener=no,width=600,height=700');
    if (!w) { return; }
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var copy = svg.cloneNode(true);
    copy.style.width = copy.style.height = '90mm';
    w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(shown.title) + '</title>' +
      '<style>body{font-family:Inter,system-ui,sans-serif;text-align:center;margin:20mm 10mm}h1{font-size:20pt;margin:0 0 8mm}' +
      'p{font-size:12pt;word-break:break-all}</style></head><body><h1>' + esc(shown.title) + '</h1>' +
      new XMLSerializer().serializeToString(copy) + '<p>' + esc(shown.url.replace(/^https?:\/\//, '')) + '</p>' +
      '<p>North Canterbury Athletic Club</p></body></html>');
    w.document.close();
    w.focus();
    setTimeout(function () { w.print(); }, 200);
  }

  // the small button: getUrl() is asked when it's pressed, so it's always the link of now
  function button(getUrl, title, cls) {
    if (!usable()) { return null; }
    var b = el('button', cls || 'heading-link');
    b.type = 'button';
    b.title = 'QR code for this link';
    b.setAttribute('aria-label', 'QR code for ' + (title || 'this link'));
    b.innerHTML = ICON;
    b.addEventListener('click', function () { show(getUrl(), title); });
    return b;
  }

  window.NCANLinkQR = { show: show, button: button, ICON: ICON };
}());
