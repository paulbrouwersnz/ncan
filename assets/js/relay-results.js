// /admin/relay-results/: starts the relays check (relays-check.js)
(function () {
  'use strict';
  // for coaches, the committee and administrators: the API refuses anyone else
  NCAN.staffOnly('coach').then(function (who) {
    if (!who) { return; }
    RelaysCheck.start(document.getElementById('relays'), document.getElementById('relays-out')).then(function () {
      document.getElementById('admin-status').hidden = true;
    }, function () {
      document.getElementById('admin-status').textContent = 'Sorry, the relays could not be loaded. Please try again later.';
    });
  });
}());
