/*
  photo-on-teams.js - "Show this photo in the club's app": the switch that lets a
  photo appear beside a name in teams and chats in the club's app. Nothing shows
  there until someone ticks it.

  - Your profile (/my/profile/, #me-photo): an adult shows their own photo
    (GET/POST /v1/me/photo/teams). Not offered to anyone under 18.
  - An athlete's Page settings (/athlete/settings/, #ath-photo): the athlete's
    contacts from GameDay (and admins) show the page's photo on the athlete's
    teams (GET/POST /v1/athletes/<address>/photo/teams). It's also the athlete's
    own picture when they chat.

  Hidden until the API answers: while the club's app (teams) is switched off the
  API answers 404 and nothing is shown. The same choice can be made in the app.
*/
(function () {
  'use strict';

  var section = document.getElementById('me-photo') || document.getElementById('ath-photo');
  if (!section) { return; }
  var own = section.id === 'me-photo';
  var box = null;

  function path(slug) { return own ? '/me/photo/teams' : '/athletes/' + slug + '/photo/teams'; }

  function render(state, slug, name) {
    var canChange = own ? state.can_show : state.can_change;
    if (!canChange) { if (box) { box.hidden = true; } return; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'photo-teams';
      box.innerHTML = '<p class="records-field ath-check"><input type="checkbox" id="photo-teams-show"> ' +
        '<label for="photo-teams-show" id="photo-teams-label"></label></p>' +
        '<p class="mem-help" id="photo-teams-help"></p>' +
        '<p class="access-status" id="photo-teams-status" role="status"></p>';
      var status = document.getElementById('photo-status');      // after the photo's own controls
      if (status && section.contains(status)) { status.parentNode.insertBefore(box, status.nextSibling); }
      else { section.appendChild(box); }
      document.getElementById('photo-teams-show').addEventListener('change', function () {
        var input = this;
        var say = document.getElementById('photo-teams-status');
        input.disabled = true;
        say.textContent = 'Saving…';
        NCAN.send(path(slug), { show: input.checked }).then(function (r) {
          input.disabled = false;
          if (r.status === 200) {
            input.checked = !!r.body.show;
            say.textContent = r.body.show ? 'Shown in the club’s app.' : 'No longer shown in the club’s app.';
          } else {
            input.checked = !input.checked;
            say.textContent = (r.body && r.body.error) || 'Sorry, that didn’t save.';
          }
        }, function (err) {
          input.disabled = false;
          input.checked = !input.checked;
          say.textContent = err.message;
        });
      });
    }
    box.hidden = false;
    var first = (name || 'the athlete').split(' ')[0];
    document.getElementById('photo-teams-show').checked = !!state.show;
    document.getElementById('photo-teams-label').textContent = own
      ? 'Show my photo beside my name in the club’s app'
      : 'Show ' + first + '’s photo on their teams in the club’s app';
    document.getElementById('photo-teams-help').textContent = (own
      ? 'Club members in your teams and chats see it. Guests from outside the club never do.'
      : 'Beside ' + first + '’s name in their teams’ lists and chats, for the people on those teams.') +
      (state.has_photo ? '' : ' Add a photo above first.') + ' You can change this in the app too.';
  }

  function load(slug, name) {
    if (!window.NCAN || !NCAN.get) { return; }
    NCAN.get(path(slug)).then(function (state) { render(state, slug, name); }, function () { /* off, or not theirs */ });
  }

  if (own) {
    document.addEventListener('ncan:me', function () { load(); });
    return;
  }
  if (window.NCAN && NCAN.athlete) { load(NCAN.athlete.slug, NCAN.athlete.name); }
  document.addEventListener('ncan:athlete', function (e) { load(e.detail.slug, e.detail.name); });
}());
