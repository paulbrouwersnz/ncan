/*
  home.js - the home page's own script: labels on the training schedule for small
  screens, and the club's Facebook posts. The posts pass the allowlist first
  (post-clean.js, loaded before this). The menu and the rest are in site.js.
*/
(function () {
  'use strict';

  /* Schedule: label each cell so it can stack on small screens -------- */
  var schedule = document.querySelector('table.schedule');
  if (schedule) {
    var heads = [].map.call(schedule.querySelectorAll('thead th'), function (th) {
      return th.textContent.trim();
    }).slice(1);
    [].forEach.call(schedule.querySelectorAll('tbody tr'), function (tr) {
      [].forEach.call(tr.querySelectorAll('td'), function (td, i) {
        if (!td.getAttribute('data-label') && heads[i]) {
          td.setAttribute('data-label', heads[i]);
        }
      });
    });
  }

  /* Club posts: pull the pre-rendered Facebook posts into the page ---- */
  var postHost = document.getElementById('club-posts');

  var FB_PAGES = [
    ['NorthCanterburyChildrensAthletics', "North Canterbury Children's Athletics"],
    ['NorthCanterburyAthleticClub', 'North Canterbury Athletic Club']
  ];

  /* If the pre-rendered posts cannot be loaded, fall back to Facebook's own
     page plugin so the section still shows current posts. */
  function postsFailed() {
    var html = '<p class="posts__fallback">Straight from our two Facebook pages:</p>' +
               '<div class="feed__grid feed__grid--pair">';

    FB_PAGES.forEach(function (page) {
      var src = 'https://www.facebook.com/plugins/page.php?href=' +
                encodeURIComponent('https://www.facebook.com/' + page[0]) +
                '&tabs=timeline&width=500&height=800&small_header=false' +
                '&adapt_container_width=true&hide_cover=false&show_facepile=true';
      html += '<div class="feed">' +
              '<iframe class="feed__frame" title="Recent posts from the ' + page[1] +
              ' Facebook page" src="' + src + '" width="500" height="800" loading="lazy" ' +
              'scrolling="no" frameborder="0" allowfullscreen="true" ' +
              'allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share">' +
              '</iframe></div>';
    });

    postHost.innerHTML = html + '</div>';
    postHost.classList.add('is-fallback');
  }

  if (postHost && window.fetch) {
    fetch(postHost.getAttribute('data-src'), { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) { throw new Error('HTTP ' + res.status); }
        return res.text();
      })
      .then(function (html) {
        // Parse detached, keep only what the allowlist allows (assets/js/post-clean.js),
        // then adopt the nodes.
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var removed = window.ncanPostClean.clean(doc.body);
        if (removed.length && window.console) {
          console.warn('Club posts: took out ' + removed.length + ' thing(s) the allowlist does not allow:', removed);
        }

        var posts = doc.body.querySelectorAll('.post');
        if (!posts.length) { throw new Error('no posts found'); }

        postHost.innerHTML = '';
        [].forEach.call(posts, function (post) {
          postHost.appendChild(document.importNode(post, true));
        });
        postHost.classList.add('is-loaded');
      })
      .catch(function (err) {
        if (window.console) { console.warn('Could not load club posts:', err); }
        postsFailed();
      });
  } else if (postHost) {
    postsFailed();
  }
}());
