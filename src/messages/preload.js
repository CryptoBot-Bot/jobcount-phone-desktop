// src/messages/preload.js
//
// The only bridge between the Messages page (a web page of the shop's server) and this app. The page gets one
// function, the very one it already talks through on the phone app: window.ReactNativeWebView.postMessage(text).
// Nothing else of the app is reachable from it: no device key, no files, no calls of its own; what a message may
// ask for is decided in controller.js.
"use strict";
const { contextBridge, ipcRenderer, webFrame } = require("electron");

contextBridge.exposeInMainWorld("ReactNativeWebView", {
  // A long one carries a file to save (45 MB at most: jobcount public/js/phoneApp.js); longer than that is not ours.
  postMessage: (text) => {
    const m = String(text);
    if (m.length < 64 * 1024 * 1024) ipcRenderer.send("messages:page", m);
  },
});

// Runs in the page's own world, before its first script.
const script = ipcRenderer.sendSync("messages:page-script");
if (script) webFrame.executeJavaScript(script).catch(() => {});
