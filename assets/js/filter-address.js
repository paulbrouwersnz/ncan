/*
  Readable addresses for a page's filters and for one item on a page, in the same
  style as the athlete page's (assets/js/athlete-address.js): lowercase words joined
  by dashes, one filter per part, the defaults left out.

    /athletes/#/grade-12/girls/long-jump        Athletes: age group, girls or boys, event
                                                (women, female, f, w, men, male, m... read too)
    /athletes/#/youth/by-results/search/sam     ...a sort other than First name, and a search
    /records/#/grade-12/girls/search/javelin    Records: grade, girls or boys, a search
    /calendar/#/2026-12-13/colgate-games        Calendar: one event, by its day and name

  Each page says what its parts mean; this file only reads and writes them. A search
  comes last, after the word "search", its words joined by dashes. The plain page
  address (no #) still shows everything, as it always has.

  Kept apart from the pages so the Node tests can check it (tests/js/filter-address.test.js).
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANFilterAddress = api; }
}(this, function () {
  'use strict';

  var WORD = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  // "Grade 12" -> "grade-12", "100m Hurdles" -> "100m-hurdles", "Colgate Games!" -> "colgate-games"
  function slug(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  // { parts: ['grade-12', 'girls'], search: 'sam brown' } from '#/grade-12/girls/search/sam-brown'
  function parse(hash) {
    var out = { parts: [], search: '' };
    var m = /^#\/(.*?)\/?$/.exec(String(hash || ''));
    if (!m) { return out; }
    var bits = m[1].split('/');
    for (var i = 0; i < bits.length; i++) {
      var b = decodeURIComponentSafe(bits[i]).toLowerCase();
      if (b === 'search') {
        out.search = slug(bits.slice(i + 1).map(decodeURIComponentSafe).join(' ')).replace(/-/g, ' ');
        break;
      }
      if (WORD.test(b)) { out.parts.push(b); }
    }
    return out;
  }
  function decodeURIComponentSafe(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  // '#/grade-12/girls/search/sam-brown'; '' when there is nothing to say
  function build(parts, search) {
    var bits = (parts || []).filter(function (p) { return p && WORD.test(p); });
    var words = slug(search);
    if (words) { bits.push('search', words); }
    return bits.length ? '#/' + bits.join('/') : '';
  }

  // the address bar shows this hash ('' for the plain page), without a new step in the history
  function write(hash, win) {
    win = win || (typeof window !== 'undefined' ? window : null);
    if (!win || !win.history || !win.history.replaceState) { return; }
    var now = win.location.hash || '';
    if (now === (hash || '') || (!hash && now === '#')) { return; }
    win.history.replaceState(null, '', win.location.pathname + win.location.search + (hash || ''));
  }

  // girls or boys, by any of the usual words: women, female, f, w, ladies... and men,
  // male, m, b... ('' for none of them). Written, always 'girls' or 'boys'.
  var GENDERS = {
    girls: 'girls', girl: 'girls', g: 'girls', women: 'girls', woman: 'girls', w: 'girls', female: 'girls',
    females: 'girls', f: 'girls', ladies: 'girls', lady: 'girls', wahine: 'girls',
    boys: 'boys', boy: 'boys', b: 'boys', men: 'boys', man: 'boys', m: 'boys', male: 'boys',
    males: 'boys', gents: 'boys', tane: 'boys'
  };
  function gender(part) { return GENDERS.hasOwnProperty(part) ? GENDERS[part] : ''; }

  // one calendar event: '#/2026-12-13/colgate-games' <-> { day, name }
  function eventAddress(day, summary) { return '#/' + day + (slug(summary) ? '/' + slug(summary) : ''); }
  function parseEvent(hash) {
    var m = /^#\/(\d{4}-\d{2}-\d{2})(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?\/?$/.exec(String(hash || ''));
    return m ? { day: m[1], name: m[2] || '' } : null;
  }

  return { slug: slug, parse: parse, build: build, write: write, gender: gender, eventAddress: eventAddress, parseEvent: parseEvent };
}));
