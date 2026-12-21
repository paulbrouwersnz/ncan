/*
  athlete-settings.js - an athlete's Page settings (/athlete/settings/#/sam-brown).

  The settings that used to sit under the athlete page's results, on a page of their
  own, reached by the Page settings button on the athlete page:

  - Preferred name (athlete-name.js), for the athlete, the family members who manage
    the page, and admins;
  - Who can see this page (athlete-access.js), for the athlete's contacts and admins;
  - Profile and header photo (athlete-photo.js), for them, and coaches to remove one;
  - Shared links (shared-charts.js), for the people who may share for the athlete;
  - parkrun results (parkrun.js): the parkrun ID, and getting the results, for the
    athlete's contacts and admins;
  - Manage this athlete (athlete-manage.js), for club administrators only.

  Each of those asks the club's API itself and stays hidden for anyone it doesn't
  answer. This file loads the athlete (GET /v1/athletes/<address>, as the athlete
  page does) for the heading, the way back, and the photo and shared links
  (the ncan:athlete event, NCAN.athlete), and says when there's nothing here for
  the person signed in, or asks them to sign in.
*/
(function () {
  'use strict';

  var $ = function (x) { return document.getElementById(x); };
  var route = /^#\/([a-z0-9]+(?:-[a-z0-9]+)*)/.exec(location.hash);
  var id = route ? route[1] : '';

  function say(words) { $('set-status').textContent = words || ''; }

  if (!id) {
    say('No athlete given. Open their page from the athletes page, then Page settings.');
    return;
  }

  var whoNow = NCAN.me();
  whoNow.then(function (who) { NCAN.account($('account'), who); }, function () { /* signed out: below */ });

  NCAN.get('/athletes/' + id).then(function (json) {
    // an address that has moved (a corrected name, two numbers joined) or an old number
    if (json.same_as) {
      location.replace('/athlete/settings/#/' + (json.slug || json.same_as));
      location.reload();
      return;
    }
    var slug = json.slug || id;
    if (slug !== id && window.history && history.replaceState) {
      history.replaceState(null, '', '#/' + slug);
    }
    var name = json.name, first = name.split(' ')[0];
    var page = '/athlete/#/' + slug;
    document.title = name + ': page settings — North Canterbury Athletic Club';
    $('page-heading').textContent = name;
    $('crumb-athlete').textContent = name;
    $('crumb-athlete').href = page;
    // the breadcrumb's parent: My NCAN for the athlete's family, Athletes for staff (app-nav.js)
    whoNow.then(function (who) {
      if (!who || !window.NCANAppNav) { return; }
      var parent = NCANAppNav.crumbParent(who, slug);
      $('crumb-parent').textContent = parent.text;
      $('crumb-parent').href = parent.href;
    }, function () { /* signed out */ });
    $('set-back').href = page;
    $('set-back').textContent = 'Back to ' + first + '’s page';
    $('set-lede').textContent = 'Who can see ' + first + '’s page, the photo behind its heading, and its shared links.';
    NCAN.athlete = { slug: slug, name: name, photo: json.photo || null,
      can_change_photo: !!json.can_change_photo, can_remove_photo: !!json.can_remove_photo,
      can_share: !!json.can_share, share_usage: json.share_usage || null };
    document.dispatchEvent(new CustomEvent('ncan:athlete', { detail: NCAN.athlete }));
    // parkrun: for the athlete's contacts and admins, the people who may change the photo
    if (json.can_change_photo && window.NCANParkrun) { NCANParkrun.settings(slug, name); }
    if (json.can_change_photo || json.can_remove_photo) {
      $('set-state').hidden = true;
    } else {
      say('Checking what you can change…');
    }
    // the preferred name (athlete-name.js): the athlete, the family who manage the page, and
    // admins (can_change_name), which can include people who can't change the photo
    var naming = json.can_change_name && window.NCANAthleteName ? NCANAthleteName.settings(slug, name)
      : Promise.resolve(false);
    naming.then(function (shown) {
      if (json.can_change_photo || json.can_remove_photo) { return; }
      if (shown) {
        $('set-state').hidden = true;
      } else {
        say('There’s nothing here for you to change. ' + first + '’s contacts in the club’s membership ' +
            'system, and club administrators, can change who sees the page and its photo.');
      }
    });
  }).catch(function (err) {
    if (err.status === 401) {
      say('');
      $('set-signin').hidden = false;
      NCAN.signIn($('set-signin'));
    } else if (err.status === 404) {
      say('There is no page for this athlete that you can see.');
    } else {
      say('Sorry, this page could not be loaded. Please try again later.');
    }
  });
}());
