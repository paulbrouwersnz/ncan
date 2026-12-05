/*
  avatar.js - someone's round picture, the same everywhere on the site: My NCAN's
  cards and Your account circle (/me/, /my/profile/, me.js) and the team chat
  (/chat/, chat.js). It's their photo, or their initials in NCAN green on white
  with a green ring, as in the app's Avatar.

  NCANAvatar:
    initials(name)               -> "Sam Brown" -> "SB": the first letters of the
                                    first two words ("Aroha Te Whare-Smith" -> "AT");
                                    one word, or an email address, gives one letter
    focusOf(photo)               -> a photo's focus ("30% 20%") as a CSS
                                    object-position, or 'center'
    make(doc, letters, photo, size)
                                 -> a <span class="avatar"> with the letters, and
                                    the photo over them once it loads; size in px
                                    (default: the stylesheet's, 32px)
    setPhoto(doc, box, photo)    -> put a photo ({url, focus}) into an avatar made
                                    by make(), e.g. once it has been fetched

  A photo is centred on its focus point as the photo editor shows it, using
  anchor-grid.js (NCANAnchor) when the page has it, and the plain focus if not.
  A photo that fails to load leaves the letters.

  Plain functions; tests/js/avatar.test.js checks them.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  else { root.NCANAvatar = api; }
}(this, function () {
  'use strict';

  var NOT_SET = 'Name not set yet';   // the API's placeholder for someone with no name

  function initials(name) {
    var s = String(name || '').trim();
    if (!s || s === NOT_SET) { return '?'; }
    var email = s.indexOf('@') !== -1;
    // a nickname in brackets ("Zoë (Zed) Ōtautahi") isn't one of the names
    var words = s.replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
    if (!words.length) { return '?'; }
    var second = words.length > 1 && !email ? words[1].charAt(0) : '';
    return (words[0].charAt(0) + second).toUpperCase();
  }

  function focusOf(photo) {
    var m = /^(\d{1,3})% (\d{1,3})%$/.exec((photo && photo.focus) || '');
    return m ? m[1] + '% ' + m[2] + '%' : 'center';
  }

  function make(doc, letters, photo, size) {
    var box = doc.createElement('span');
    box.className = 'avatar';
    box.setAttribute('aria-hidden', 'true');
    if (size) { box.style.setProperty('--size', size + 'px'); }
    var text = doc.createElement('span');
    text.className = 'avatar__text';
    text.textContent = letters || '?';
    box.appendChild(text);
    if (photo) { setPhoto(doc, box, photo); }
    return box;
  }

  function setPhoto(doc, box, photo) {
    if (!box || !photo || !photo.url) { return; }
    var old = box.querySelector('.avatar__img');
    if (old) { old.remove(); }
    box.classList.remove('avatar--photo');
    var img = doc.createElement('img');
    img.className = 'avatar__img';
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.style.objectPosition = focusOf(photo);
    img.addEventListener('load', function () {
      var A = doc.defaultView && doc.defaultView.NCANAnchor;
      if (A && photo.focus && img.naturalWidth && img.naturalHeight) {
        img.style.objectPosition = A.centred(photo.focus, img.naturalWidth / img.naturalHeight, 1);
      }
      box.classList.add('avatar--photo');
    });
    img.addEventListener('error', function () { img.remove(); box.classList.remove('avatar--photo'); });
    img.src = photo.url;
    box.appendChild(img);
  }

  return { initials: initials, focusOf: focusOf, make: make, setPhoto: setPhoto };
}));
