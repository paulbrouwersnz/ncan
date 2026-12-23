/* Page photos ----------------------------------------------------------------
   A photo behind a page's green heading band (.page-head--photo in
   styles.css), chosen from assets/data/page-photos.json. Loaded on every page
   from partials/head.html; see tools/README.md ("Header photos").

   The file holds pools of approved photos and which pages use them:

     "pools": {
       "sprints": ["https://photos.ncan.nz/.../a.webp", ...],
       "junior":  { "include": ["sprints", "jumps"], "photos": [...],
                    "exclude": ["https://photos.ncan.nz/.../b.webp"] }
     },
     "pages": {
       "/junior-athletics/":                  { "pool": "junior" },
       "/junior-athletics/#/plan/*":          { "pool": "junior" },
       "/junior-athletics/#/plan/2026-11-24": { "photos": [...], "focus": "50% 30%" }
     }

   A photo is an address, or { "src": jpg, "webp": webp, "tags": [...],
   "focus": "x% y%" }. A pool can include other pools; its photos are merged
   (each once), and "exclude" is applied last. "pick": "by-pool" picks a pool
   first, then a photo from it, so a small pool is not drowned out.

   Which entry wins for an address, first match used:
     1. the exact address with its #/... part ("#plan-2026-11-24", the
        planner's list link, counts as "#/plan/2026-11-24");
     2. a pattern ending in * ("#/plan/*"), the longest that matches;
     3. the page itself.
   An entry gives "pool", "photos", or "photo": "none" for the plain band.

   Admins change the settings on the Club admin header photos page (/admin/header-photos/);
   the club's API keeps them (GET /v1/page-photos), laid over the file's: a
   pool or page entry there replaces the file's of the same name (overlay()).
   This script reads them from the API as the page loads, so a change shows
   within minutes; if the API can't be reached it uses the copy the Publish
   site workflow put in the file as its "api" part (tools/fetch-page-photos.py).

   tools/make-head-photo.py writes each page's first photo into the page, so
   it shows with no flash, and marks a page data-page-photos when this script
   has more to do (a pool to pick from, or #/... entries). A marked page also
   gets a small script after the band's opening tag (tools/head-photo-pick.js)
   that picks this visit's photo before the page is first drawn. This script
   then keeps whatever photo is showing while the settings still allow it for
   the address (and tags), so it doesn't jump; otherwise it preloads the new
   photo and fades it in over the old (.page-head--fade in styles.css; no fade
   for people who ask for reduced motion). Unmarked pages are
   left as written and the file is never fetched for them, so a page that
   had no photo before gets one at the next publish (every half hour when the
   settings have changed).

   A page can show a photo of its own instead (the athlete page, an athlete's
   own photo): NCAN.pageHead.photo({ photo: {src, webp}, focus }) shows it and
   keeps it, whatever the settings say, until NCAN.pageHead.photo({ release:
   true }) goes back to them.

   The helpers are pure, so the same file runs in Node for the tests in
   tests/js/page-photos.test.js. tools/page_photos.py resolves pools the same
   way, for the pre-rendered photo and the checks.
--------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var DATA_URL = '/assets/data/page-photos.json';
  // the settings changed on the Club admin page, from the club's API (api-base.js)
  var API_URL = (global.NCANApiBase || require('./api-base.js')).API + '/page-photos';
  var API_WAIT = 2500;   // ms before giving up on the API and using the file's copy
  var PRELOAD_WAIT = 4000;   // ms to wait for a new photo before showing it anyway
  var FADE_MS = 400;         // the fade's length, as in styles.css (.page-head--fade)
  var MAX_DEPTH = 4;
  var STORE_KEY = 'ncan-page-photo:';
  // older link spellings that mean the same #/... address
  var ALIASES = [[/^#plan-(\d{4}-\d{2}-\d{2})$/, '#/plan/$1']];

  /* ------------------------------------------------------------ the data */

  function photoOf(p, pool) {
    if (typeof p === 'string') { return { src: p, webp: p, tags: [], focus: '', pool: pool }; }
    return {
      src: p.src,
      webp: p.webp || p.src,
      tags: p.tags || [],
      focus: p.focus || '',
      pool: pool
    };
  }

  function poolSpec(data, name) {
    var spec = (data.pools || {})[name];
    if (spec === undefined) { throw new Error('no pool "' + name + '"'); }
    return Array.isArray(spec) ? { photos: spec } : spec;
  }

  // [[photo, ...], ...]: one group per included pool (flattened) and one for
  // the pool's own photos, in the order written; each photo once, the first
  // time it appears, excluded photos dropped
  function poolGroups(data, name, depth, stack) {
    depth = depth || 1;
    stack = stack || [];
    if (stack.indexOf(name) >= 0) { throw new Error('pool "' + name + '" includes itself'); }
    if (depth > MAX_DEPTH) { throw new Error('pools nested more than ' + MAX_DEPTH + ' deep at "' + name + '"'); }
    var spec = poolSpec(data, name);
    var groups = [];
    (spec.include || []).forEach(function (child) {
      var flat = [];
      poolGroups(data, child, depth + 1, stack.concat(name)).forEach(function (g) { flat = flat.concat(g); });
      groups.push(flat);
    });
    groups.push((spec.photos || []).map(function (p) { return photoOf(p, name); }));
    var seen = {};
    var gone = {};
    (spec.exclude || []).forEach(function (src) { gone[src] = true; });
    return groups.map(function (g) {
      return g.filter(function (p) {
        if (seen[p.src] || gone[p.src]) { return false; }
        seen[p.src] = true;
        return true;
      });
    }).filter(function (g) { return g.length; });
  }

  function poolPhotos(data, name) {
    var all = [];
    poolGroups(data, name).forEach(function (g) { all = all.concat(g); });
    return all;
  }

  // the groups an entry picks from: [] for "photo": "none"
  function entryGroups(data, entry) {
    if (entry.photo === 'none') { return []; }
    if (entry.pool) {
      var groups = poolGroups(data, entry.pool);
      if (poolSpec(data, entry.pool).pick === 'by-pool') { return groups; }
      var all = [];
      groups.forEach(function (g) { all = all.concat(g); });
      return all.length ? [all] : [];
    }
    var own = (entry.photos || []).map(function (p) { return photoOf(p, ''); });
    return own.length ? [own] : [];
  }

  // base's settings with layer's laid over them: a pool or page entry in
  // layer replaces base's of the same name. The same as overlay() in
  // tools/page_photos.py.
  function overlay(base, layer) {
    var out = { pools: {}, pages: {} };
    ['pools', 'pages'].forEach(function (part) {
      [base[part] || {}, (layer && layer[part]) || {}].forEach(function (from) {
        Object.keys(from).forEach(function (k) { out[part][k] = from[k]; });
      });
    });
    return out;
  }

  // the settings to use: the file's, with the API's laid over them, or the
  // file's copy of the API's ("api") when the API couldn't be reached
  function settings(file, live) {
    return overlay(file, live || file.api || {});
  }

  /* ------------------------------------------------------- which entry */

  function normalHash(hash) {
    hash = hash || '';
    for (var i = 0; i < ALIASES.length; i++) {
      if (ALIASES[i][0].test(hash)) { return hash.replace(ALIASES[i][0], ALIASES[i][1]); }
    }
    return hash;
  }

  function normalPath(path) {
    path = path || '/';
    path = path.replace(/index\.html$/, '');
    return path.charAt(path.length - 1) === '/' ? path : path + '/';
  }

  // { key, entry } for a page address and its #... part, or null. Only a
  // #/... part looks for an entry of its own; an in-page anchor (#contact)
  // is the page itself.
  function findEntry(data, path, hash) {
    var pages = data.pages || {};
    path = normalPath(path);
    hash = normalHash(hash);
    if (hash.indexOf('#/') === 0) {
      var exact = path + hash;
      if (pages[exact]) { return { key: exact, entry: pages[exact] }; }
      var best = null;
      Object.keys(pages).forEach(function (key) {
        if (key.charAt(key.length - 1) !== '*') { return; }
        var prefix = key.slice(0, -1);
        if (exact.indexOf(prefix) === 0 && (!best || key.length > best.length)) { best = key; }
      });
      if (best) { return { key: best, entry: pages[best] }; }
    }
    return pages[path] ? { key: path, entry: pages[path] } : null;
  }

  /* ---------------------------------------------------------- the pick */

  // the groups to choose from: only photos carrying one of the tags, when
  // any do
  function candidates(groups, tags) {
    tags = tags || [];
    if (!tags.length) { return groups; }
    var tagged = groups.map(function (g) {
      return g.filter(function (p) { return p.tags.some(function (t) { return tags.indexOf(t) >= 0; }); });
    }).filter(function (g) { return g.length; });
    return tagged.length ? tagged : groups;
  }

  // the photo with address src among those the groups (and tags) would pick
  // from, or null: a photo already showing is kept when it is one of them
  function allowed(groups, tags, src) {
    var found = null;
    if (!src) { return null; }
    candidates(groups, tags).forEach(function (g) {
      g.forEach(function (p) { if (!found && p.src === src) { found = p; } });
    });
    return found;
  }

  // one photo from the groups: a random group, then a random photo in it,
  // preferring photos carrying one of the tags, and not the one shown last
  // time when there is another
  function pick(groups, opts) {
    opts = opts || {};
    var random = opts.random || Math.random;
    if (!groups.length) { return null; }
    groups = candidates(groups, opts.tags);
    var group = groups[Math.floor(random() * groups.length)];
    var choices = group;
    if (opts.last && group.length > 1) {
      choices = group.filter(function (p) { return p.src !== opts.last; });
    }
    return choices[Math.floor(random() * choices.length)];
  }

  /* ---------------------------------------------------------- the page */

  function cssUrl(u) { return "url('" + String(u).replace(/'/g, '%27') + "')"; }

  // the phone-sized copy of a gallery photo: its thumbnail on the photo host (500
  // pixels across, WebP; tools/gallery-photos.py makes one for every photo), or ''
  // for a photo that has none (an athlete's own). As small_url() in tools/page_photos.py.
  function smallOf(src) {
    var m = /^(https:\/\/photos\.ncan\.nz\/)(?:gallery|thumbs)\/(.+)\.(?:jpe?g|webp)$/i.exec(src || '');
    return m ? m[1] + 'thumbs/' + m[2] + '.webp' : '';
  }

  // whether styles.css shows the phone-sized copy here (.page-head--photo)
  function phone() {
    return !!(global.matchMedia && global.matchMedia('(max-width: 700px)').matches);
  }

  function show(head, photo, focus) {
    if (!photo) {
      head.classList.remove('page-head--photo');
      ['--photo', '--photo-webp', '--photo-small', '--photo-focus'].forEach(function (n) { head.style.removeProperty(n); });
      return;
    }
    head.classList.add('page-head--photo');
    head.style.setProperty('--photo', cssUrl(photo.src));
    head.style.setProperty('--photo-webp', cssUrl(photo.webp));
    var small = smallOf(photo.src);
    if (small) { head.style.setProperty('--photo-small', cssUrl(small)); } else { head.style.removeProperty('--photo-small'); }
    focus = focus || photo.focus;
    if (focus) { head.style.setProperty('--photo-focus', focus); } else { head.style.removeProperty('--photo-focus'); }
  }

  // the address of the photo showing in the band, or null
  function showing(head) {
    if (!head.classList.contains('page-head--photo')) { return null; }
    var m = /url\('([^']*)'\)/.exec(head.style.getPropertyValue('--photo') || '');
    return m ? m[1].replace(/%27/g, "'") : null;
  }

  function reducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  // resolves once the photo has loaded (and decoded), or failed, or after
  // PRELOAD_WAIT, so the band never waits long on a slow photo
  function preload(photo) {
    return new Promise(function (done) {
      if (typeof global.Image !== 'function') { done(); return; }
      var img = new global.Image();
      var timer = global.setTimeout(done, PRELOAD_WAIT);
      var end = function () { global.clearTimeout(timer); done(); };
      img.onload = function () { if (img.decode) { img.decode().then(end, end); } else { end(); } };
      img.onerror = end;
      img.src = (phone() && smallOf(photo.src)) || photo.webp || photo.src;
    });
  }

  var OLD_VARS = ['--photo-old', '--photo-old-webp', '--photo-old-small', '--photo-old-focus'];
  var swaps = 0;

  // show a new photo: preloaded, then faded in over the one showing (or the
  // plain band). A later swap overtakes one still loading.
  function swap(head, photo, focus) {
    var n = ++swaps;
    if (!photo) { show(head, null); return Promise.resolve(); }
    return preload(photo).then(function () {
      if (n !== swaps) { return; }
      var style = head.style;
      var fade = !reducedMotion() && typeof global.getComputedStyle === 'function';
      if (fade) {
        head.classList.remove('page-head--faded', 'page-head--fade-plain');
        OLD_VARS.forEach(function (v) { style.removeProperty(v); });
        if (head.classList.contains('page-head--photo')) {
          style.setProperty('--photo-old', style.getPropertyValue('--photo'));
          style.setProperty('--photo-old-webp', style.getPropertyValue('--photo-webp'));
          var wasSmall = style.getPropertyValue('--photo-small');
          if (wasSmall) { style.setProperty('--photo-old-small', wasSmall); }
          var was = style.getPropertyValue('--photo-focus');
          if (was) { style.setProperty('--photo-old-focus', was); }
        } else {
          head.classList.add('page-head--fade-plain');
        }
        head.classList.add('page-head--fade');
      }
      show(head, photo, focus);
      if (!fade) { return; }
      // read the old photo's opacity, so the fade starts from it
      void global.getComputedStyle(head, '::before').opacity;
      head.classList.add('page-head--faded');
      global.setTimeout(function () {
        if (n !== swaps) { return; }
        head.classList.remove('page-head--fade', 'page-head--faded', 'page-head--fade-plain');
        OLD_VARS.forEach(function (v) { style.removeProperty(v); });
      }, FADE_MS + 100);
    });
  }

  function remember(key, src) {
    try {
      if (src === undefined) { return global.localStorage.getItem(STORE_KEY + key); }
      global.localStorage.setItem(STORE_KEY + key, src);
    } catch (e) { /* storage off: repeats are allowed */ }
    return null;
  }

  var dataPromise = null;
  var lastKey = null;
  var lastTags = '';
  var pinned = false;

  function fetchJson(url) {
    return global.fetch(url).then(function (r) {
      if (!r.ok) { throw new Error('page photos: ' + r.status); }
      return r.json();
    });
  }

  // the API's settings, or null if they don't come in time
  function fetchLive() {
    var live = fetchJson(API_URL).catch(function () { return null; });
    var late = new Promise(function (done) { global.setTimeout(function () { done(null); }, API_WAIT); });
    return Promise.race([live, late]);
  }

  function loadData() {
    if (!dataPromise) {
      dataPromise = Promise.all([fetchJson(DATA_URL), fetchLive()]).then(function (r) {
        return settings(r[0], r[1]);
      });
    }
    return dataPromise;
  }

  // the photo the page was written with, to go back to after a page's own
  function written(head) {
    if (!head.hasAttribute('data-photo-first')) {
      var src = /url\('([^']*)'\)/.exec(head.style.getPropertyValue('--photo') || '');
      var webp = /url\('([^']*)'\)/.exec(head.style.getPropertyValue('--photo-webp') || '');
      head.setAttribute('data-photo-first', src ? JSON.stringify({
        src: src[1], webp: webp ? webp[1] : src[1],
        focus: head.style.getPropertyValue('--photo-focus').trim()
      }) : '');
    }
    var first = head.getAttribute('data-photo-first');
    return first ? JSON.parse(first) : null;
  }

  // choose and show the photo for the current address. opts.tags prefers
  // photos with those tags (a training plan's events, say); opts.photo shows
  // that photo outright and keeps it (an athlete's own photo, a coach's choice
  // saved with the plan) until opts.release goes back to the settings.
  function apply(opts) {
    opts = opts || {};
    var doc = global.document;
    var head = doc.querySelector('.page-head');
    if (!head) { return Promise.resolve(null); }
    if (opts.photo) {
      written(head);
      pinned = true;
      lastKey = null;
      return swap(head, photoOf(opts.photo, ''), opts.focus).then(function () { return opts.photo; });
    }
    if (opts.release) {
      pinned = false;
      lastKey = null;
      if (!head.hasAttribute('data-page-photos')) {
        var first = written(head);
        return swap(head, first ? photoOf(first, '') : null, first && first.focus)
          .then(function () { return null; });
      }
    }
    if (pinned || !head.hasAttribute('data-page-photos')) { return Promise.resolve(null); }
    written(head);
    return loadData().then(function (data) {
      if (pinned) { return null; }
      var found = findEntry(data, global.location.pathname, global.location.hash);
      var tagKey = (opts.tags || []).join(',');
      if (!found) { swaps++; show(head, null); lastKey = null; return null; }
      // the same entry as last time: leave the photo alone
      if (found.key === lastKey && tagKey === lastTags) { return null; }
      lastKey = found.key;
      lastTags = tagKey;
      var groups = entryGroups(data, found.entry);
      // the photo showing (picked as the page was read, or for the last
      // address) is kept while it's one this address may show
      var kept = allowed(groups, opts.tags, showing(head));
      if (kept) {
        swaps++;
        var focus = found.entry.focus || kept.focus;
        if (focus) { head.style.setProperty('--photo-focus', focus); } else { head.style.removeProperty('--photo-focus'); }
        return kept;
      }
      var photo = pick(groups, { tags: opts.tags, last: remember(found.key) });
      if (photo) { remember(found.key, photo.src); }
      return swap(head, photo, found.entry.focus).then(function () { return photo; });
    }).catch(function () { return null; /* keep the photo the page was written with */ });
  }

  var api = {
    overlay: overlay,
    settings: settings,
    poolGroups: poolGroups,
    poolPhotos: poolPhotos,
    entryGroups: entryGroups,
    findEntry: findEntry,
    normalHash: normalHash,
    normalPath: normalPath,
    candidates: candidates,
    allowed: allowed,
    smallOf: smallOf,
    pick: pick,
    apply: apply
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }

  global.PagePhotos = api;
  // NCAN.pageHead.photo(opts): ncan-account.js sets window.NCAN on the pages
  // that sign in; this script is deferred, so it runs after that
  global.NCAN = global.NCAN || {};
  global.NCAN.pageHead = { photo: apply };

  function start() {
    apply();
    global.addEventListener('hashchange', function () { apply(); });
  }
  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
