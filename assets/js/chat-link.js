/*
  chat-link.js - on My NCAN (/me/): the Team chat link, shown only to the people
  an administrator has switched the website's team chat on for (GET /v1/web-chat
  says `on`; assets/js/chat.js is the chat itself, at /chat/).
*/
(function () {
  'use strict';
  var a = document.getElementById('me-chat');
  if (!a || !window.NCAN) { return; }
  NCAN.get('/web-chat').then(function (w) {
    a.hidden = !(w && w.on);
  }, function () { /* not signed in, or teams off: no link */ });
}());
