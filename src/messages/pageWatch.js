// src/messages/pageWatch.js
//
// Put into the Messages page before its own code runs (src/messages/preload.js). The page is the shop's own web
// Messages; this gives it the two things it cannot know by itself inside an app, the same two the phone app gives it
// (jobcount-phone-mobile src/screens/MessagesScreen.tsx PAGE_WATCH):
//
//   - "is someone looking at me?" The page stamps a customer's text READ only while it has the focus. Here the focus
//     may be in the keypad beside it, or the window behind another one; the app knows the real answer
//     (controller.js looking()) and the page is told that.
//   - what became of its own requests. When its sign-in is gone, every request is answered with the sign-in page
//     instead of data; the app is told "signedOut" and shows the sign-in instead of a list that never loads.
//     Addresses only, never what was sent or received.
"use strict";

const PAGE_WATCH = `(function () {
  if (window.__jcWatch || !window.ReactNativeWebView) return;
  window.__jcWatch = true;
  var looking = __LOOKING__;
  window.__jcSetLooking = function (on) { looking = !!on; };
  try { document.hasFocus = function () { return looking; }; } catch (e) {}
  if (!window.fetch) return;
  var say = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var plain = function (u) { try { return new URL(u, location.href).pathname.replace(/[0-9a-f]{24}/gi, ':id'); } catch (e) { return ''; } };
  var real = window.fetch;
  window.fetch = function (input) {
    var asked = plain(typeof input === 'string' ? input : (input && input.url) || '');
    var p = real.apply(this, arguments);
    p.then(function (res) {
      try {
        var at = new URL(res.url, location.href);
        if (at.origin !== location.origin) return;
        var kind = (res.headers.get('content-type') || '').split(';')[0];
        var signedOut = /^\\/login\\/?$/.test(at.pathname) && !/^\\/login/.test(asked);
        if (signedOut || res.status >= 400) say({ type: 'http', path: asked, status: res.status, kind: kind, signedOut: signedOut });
      } catch (e) {}
    }, function (err) {
      say({ type: 'http', path: asked, status: 0, kind: String((err && err.message) || err).slice(0, 80), signedOut: false });
    });
    return p;
  };
})();`;

const pageWatch = (looking) => PAGE_WATCH.replace("__LOOKING__", looking ? "true" : "false");

module.exports = { pageWatch };
