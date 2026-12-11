/*
  sw.js - the website's service worker, for the team chat's browser notifications
  (/chat/, assets/js/chat.js). It's at the site's root so it can open any page,
  but it does nothing else: it caches nothing, so every page still comes fresh
  from the site (but for NOTE, a note of where a click was going).

  A notification (Web Push, sent by ncan-api's webpush.py) says where, who and the
  start of the message: "New message in Children's Interclub", "Sam Lee: Training
  moved to 5pm" (only where, for anything about safeguarding). Its data is the API's, which
  chat-util.js turns into the chat's address, at the message. Clicking it opens
  (or brings forward) the chat there. An open chat page is told too, so it fetches the new
  message at once; when that page is in front and already showing that chat, no
  notification stays on screen (a silent one is closed at once, because Safari
  ends the subscription of a site whose pushes show nothing).

  A click opens the chat at that message: an open chat page (the one in front, if
  any) is told where to go; otherwise a new window opens there. An iPhone's Home
  Screen app opens at its start page whatever address it's given (WebKit bug
  263687), so the click also leaves a note of where it was going (Cache Storage,
  NOTE): chat-push.js, on every page, follows it there within a minute.

  It works the same whichever page of the site is open, or none, and shows one
  notification however many tabs are open. On an iPhone or iPad (iOS 16.4 and
  later) it works once ncan.nz is added to the Home Screen (site.webmanifest's
  "display": "standalone" makes it an app there).
*/
/* global self, clients, importScripts, ChatUtil */
'use strict';

importScripts('/assets/js/chat-util.js');

var local = /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname);
var API = local ? 'http://' + self.location.hostname + ':8765/v1' : 'https://api.ncan.nz/v1';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

function chatClients() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    return list.filter(function (c) { return new URL(c.url).pathname.indexOf('/chat/') === 0; });
  });
}

self.addEventListener('push', function (event) {
  var got = {};
  try { got = event.data ? event.data.json() : {}; } catch (e) { got = {}; }
  var data = got.data || {};
  var where = ChatUtil.address(ChatUtil.routeOfNote(data));   // at the message itself
  event.waitUntil(chatClients().then(function (open) {
    open.forEach(function (c) { c.postMessage({ type: 'ncan-chat-push', data: data }); });
    var showing = open.some(function (c) {
      return c.focused && c.visibilityState === 'visible' && ChatUtil.samePlace(new URL(c.url).hash, where);
    });
    if (showing) {
      // Safari (and so an iPhone's Home Screen app) ends a subscription whose pushes
      // show nothing: show a silent one and close it at once
      return self.registration.showNotification('New message', { tag: 'ncan-seen', silent: true }).then(function () {
        return self.registration.getNotifications({ tag: 'ncan-seen' });
      }).then(function (list) {
        (list || []).forEach(function (n) { n.close(); });
      }).catch(function () {});
    }
    if (self.navigator && self.navigator.setAppBadge && !open.length) {
      self.navigator.setAppBadge().catch(function () {});
    }
    return self.registration.showNotification(got.title || 'North Canterbury Athletic Club', {
      body: got.body || 'Open the chat to read it.',
      tag: got.tag || undefined,
      renotify: !!got.tag,
      icon: '/assets/img/icons/icon-192.png',
      badge: '/assets/img/icons/icon-192.png',
      data: { where: where }
    });
  }));
});

// Where the last click was going, for a page to follow (chat-push.js) when the
// browser opened the site somewhere else (an iPhone's Home Screen app)
var NOTE = { cache: 'ncan-note', key: '/__ncan/note-open' };

function leaveNote(where) {
  if (!self.caches) { return Promise.resolve(); }
  return self.caches.open(NOTE.cache).then(function (c) {
    return c.put(NOTE.key, new Response(JSON.stringify({ where: where, at: Date.now() }),
      { headers: { 'Content-Type': 'application/json' } }));
  }).catch(function () {});
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var where = (event.notification.data && event.notification.data.where) || '#/';
  var url = '/chat/' + where;
  event.waitUntil(chatClients().then(function (open) {
    if (open.length) {
      // the chat page in front, if one is: else the first
      var page = open.filter(function (c) { return c.focused; })[0] ||
        open.filter(function (c) { return c.visibilityState === 'visible'; })[0] || open[0];
      page.postMessage({ type: 'ncan-chat-open', where: where });
      return page.focus().catch(function () {});
    }
    return leaveNote(where).then(function () { return self.clients.openWindow(url); });
  }));
});

// The push service changed this browser's subscription: send the new one to the API.
self.addEventListener('pushsubscriptionchange', function (event) {
  var old = event.oldSubscription;
  var key = old && old.options && old.options.applicationServerKey;
  if (!key) { return; }
  event.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    .then(function (sub) {
      return fetch(API + '/web-chat/push', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() })
      });
    }).catch(function () { /* the chat page subscribes again when it's next opened */ }));
});
