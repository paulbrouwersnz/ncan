/*
  heading-links.js - a link to each section of an information page.

  Each heading in the page's main part gets a readable address made from its words,
  /safeguarding/#raising-a-concern, and a small link button that copies it (and shows
  it in the address bar). Opened, the address scrolls to that section. The headings'
  own ids (#concerns-heading) keep working as before.

  Loaded by the information pages (Safeguarding, Committee, Privacy and so on), and by
  the home page, whose <main data-heading-links="sections"> keeps its sections' own
  short addresses (/#training, /#join), the ones its menu already uses.
*/
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/>' +
    '<path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>';

  function slug(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function copy(words) {
    if (navigator.clipboard && navigator.clipboard.writeText) { return navigator.clipboard.writeText(words); }
    return Promise.reject(new Error('no clipboard'));
  }

  function setUp() {
    var main = document.getElementById('main');
    if (!main) { return; }
    var heads = Array.prototype.filter.call(main.querySelectorAll('h2'), function (h) {
      return !h.classList.contains('visually-hidden') && !h.closest('[hidden], dialog');
    });
    var used = {}, bySection = main.getAttribute('data-heading-links') === 'sections';
    heads.forEach(function (h) {
      var words = h.textContent.replace(/\s+/g, ' ').trim();
      var section = h.closest('section[id]');
      var name = bySection && section ? section.id : slug(words);
      if (!name) { return; }
      // the section around the heading may already have this address (#coaching): kept.
      // Otherwise a name already used on the page gets a number.
      var own = document.getElementById(name), id = name;
      if (!(own && !used[name] && (own === h || own.contains(h)))) {
        var n = 1;
        while (used[id] || document.getElementById(id)) { n += 1; id = name + '-' + n; }
        // the heading keeps its own id (other parts of the page point at it): the readable
        // one is a marker just before it
        var mark = document.createElement('span');
        mark.className = 'heading-anchor';
        mark.id = id;
        h.parentNode.insertBefore(mark, h);
      }
      used[id] = true;

      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'heading-link';
      b.title = 'Copy a link to this section';
      b.setAttribute('aria-label', 'Copy a link to ' + words);
      b.innerHTML = ICON;
      b.addEventListener('click', function () {
        var url = location.origin + location.pathname + location.search + '#' + id;
        if (window.history && history.replaceState) { history.replaceState(null, '', '#' + id); }
        var said = function (t) {
          b.title = t; b.setAttribute('aria-label', t); b.classList.add('is-done');
          setTimeout(function () {
            b.title = 'Copy a link to this section'; b.setAttribute('aria-label', 'Copy a link to ' + words);
            b.classList.remove('is-done');
          }, 2000);
        };
        copy(url).then(function () { said('Link copied'); }, function () { said('Copy the address bar'); });
      });
      h.appendChild(document.createTextNode(' '));
      h.appendChild(b);
    });
    // opened with a section's readable address: the markers didn't exist when the
    // browser looked for it, so scroll there now
    var want = location.hash.slice(1);
    if (want && used[want]) {
      var at = document.getElementById(want);
      if (at) { at.scrollIntoView(); }
    }
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', setUp); }
  else { setUp(); }
}());
