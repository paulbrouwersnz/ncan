/*
  api-base.js - the one place that says where the club's API is: https://api.ncan.nz/v1
  on the site, and an API run locally on port 8765 on this computer
  (http://localhost:8123; see the ncan-api project's docs/API.md).

  Loaded on every page from partials/head.html (and on 404.html), before the
  scripts that use it: ncan-account.js (NCAN.api), account-link.js,
  page-photos.js, calendar.js, records.js and moved.js.

  NCANApiBase:
    base(hostname)   -> "https://api.ncan.nz/v1", or "http://localhost:8765/v1"
                        for localhost or 127.0.0.1
    API              -> base() for this page
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.NCANApiBase = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function base(hostname) {
    return /^(localhost|127\.0\.0\.1)$/.test(hostname || '')
      ? 'http://' + hostname + ':8765/v1'
      : 'https://api.ncan.nz/v1';
  }

  return { base: base, API: base(typeof location !== 'undefined' ? location.hostname : '') };
}));
