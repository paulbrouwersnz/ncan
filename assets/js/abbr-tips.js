/* Short pills that say what they stand for --------------------------------------
   A pill like "PB" or "SB" is a button: hovering over it (or tabbing to it) shows
   its words in a small bubble above it, and tapping it does the same on a phone,
   where there is no hover. A tap anywhere else, or Escape, closes it. A screen
   reader hears the words, not the letters.

   NCANAbbr.words('SB')        -> 'Season best' ('' for one it doesn't know)
   NCANAbbr.pill(abbr, cls)    -> the pill: <button class="cls abbr-tip" data-tip="Season best">SB</button>

   Used by the athlete page's Latest meeting (assets/js/athlete.js) and the meeting
   recaps' chips (assets/js/recaps.js); the bubble's look is .abbr-tip in styles.css.
   tests/js/abbr-tips.test.js checks the words without a browser. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANAbbr = api; }
}(this, function (root) {
  'use strict';

  var WORDS = {
    PB: 'Personal best',
    SB: 'Season best'
  };
  function words(abbr) { return WORDS[String(abbr || '').trim().toUpperCase()] || ''; }

  var open = null;
  function close() {
    if (open) { open.classList.remove('is-open'); open.setAttribute('aria-expanded', 'false'); open = null; }
  }
  function toggle(b) {
    var was = open === b;
    close();
    if (!was) { b.classList.add('is-open'); b.setAttribute('aria-expanded', 'true'); open = b; }
  }

  function pill(abbr, cls) {
    var doc = root.document;
    var b = doc.createElement('button');
    b.type = 'button';
    b.className = (cls ? cls + ' ' : '') + 'abbr-tip';
    b.textContent = abbr;
    var said = words(abbr);
    if (said) {
      b.setAttribute('data-tip', said);
      b.setAttribute('aria-label', said);
      b.setAttribute('aria-expanded', 'false');
    }
    b.addEventListener('click', function (e) { e.stopPropagation(); toggle(b); });
    return b;
  }

  if (root.document) {
    root.document.addEventListener('click', close);
    root.document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { close(); } });
  }

  return { WORDS: WORDS, words: words, pill: pill };
}));
