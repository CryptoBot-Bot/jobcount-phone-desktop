// src/messages/controller.js
//
// Messages inside the app: the shop's own web Messages (jobcount views/mechanic-manager/phone/console.ejs), shown in
// a view of its own beside the phone. So the app has everything the browser's Messages has the day the browser gets
// it: texts, Yelp, Instagram, the customer and car cards, call cards, bookings, quotes, Alex's replies. The phone app
// does the same (jobcount-phone-mobile src/screens/MessagesScreen.tsx).
//
// HOW IT SIGNS IN. With a person's own JobCount account, once, on the site's own sign-in page, exactly as in a
// browser; the texts they send carry their name. NOT with this PC's device key: the server refuses that for computers
// on purpose (review of 2026-11-14, jobcount models/PhoneDevice.js `mobileApp`: the key lies in a file on a shared
// PC, and trading it for the owner's Messages would open them to whoever finds it). The sign-in is kept in a browser
// profile of its own ("persist:messages"), apart from the phone's, and ends with "Sign out" or an unpairing.
//
// WHAT THE PAGE MAY DO here: say what is unread and which conversation is open, ask to call a number, copy a text,
// save a photo or a file where the person says, open a link in the PC's browser. It may go to the Messages page and the sign-in pages of the shop's own server;
// every other address opens in the browser.
//
// The states the window shows (src/renderer/shell.js):
//   off       not paired: there is no server yet
//   opening   the page is on its way (never for good: OPENING_LIMIT_MS ends it)
//   signin    the site's sign-in page is showing
//   ready     Messages are showing
//   failed    they did not open; `reason` says why, `denied` = this account doesn't open them
"use strict";

const fs = require("fs");
const path = require("path");
const { WebContentsView, Menu, app, clipboard, dialog, ipcMain, session, shell } = require("electron");
const { pageWatch } = require("./pageWatch");
const { messagesLook, signInLook } = require("./pageLook");

const PARTITION = "persist:messages";
const OPENING_LIMIT_MS = 30000;
const AGAIN_AFTER_S = [5, 15, 30, 60]; // the server didn't answer: tried again by itself, the last pause over and over
const READY_WAIT_MS = 3500; // the page is up and has not said "ready" (a server without the app's part): show it anyway

// The site's pages a person may need between "not signed in" and "signed in".
const SIGN_IN_PAGES = /^\/(login|logout|forgot|reset|verify-email|email-confirmation|account-pending|privacy|terms|sms-consent)(\/|-|$)/i;
const CONVERSATION = /^#messages(\/(c\/[a-f0-9]{24}|p\/\d{10}|y\/[A-Za-z0-9_-]{1,64}|i\/\d{5,30}))?$/i;

// A number the page may ask this phone to dial: digits, as a phone number is written. Never "client:…" or "queue:…"
// (the app's own targets), whatever a page sends.
function dialable(raw) {
  const t = String(raw || "").trim();
  if (!/^\+?[0-9(][0-9 ().-]{5,20}$/.test(t)) return "";
  const d = t.replace(/[^0-9]/g, "");
  return d.length >= 7 && d.length <= 15 ? (t.startsWith("+") ? "+" : "") + d : "";
}

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

// Links leave through here only: a web page, a mail. Never a file or a program's own address.
function openOutside(url) {
  const u = parse(url);
  if (u && /^(https?|mailto):$/.test(u.protocol)) shell.openExternal(u.href).catch(() => {});
}

// "Share or save" on a photo or a file of a conversation. A phone has its share sheet; a PC has "Save as".
async function saveFile(win, { name, data }) {
  const plain = path.basename(String(name || "")).replace(/[<>:"/\\|?*\x00-\x1f]+/g, " ").trim().slice(0, 120) || "file";
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("downloads"), plain) });
  if (canceled || !filePath) return false;
  await fs.promises.writeFile(filePath, Buffer.from(data, "base64"));
  return true;
}

/**
 * @param {object} o
 * @param {() => Electron.BrowserWindow | null} o.getWindow
 * @param {() => { serverUrl?: string, shopId?: string, shopName?: string, prefs?: { zoom?: number } }} o.getConfig
 * @param {(event: object) => void} o.tellShell   what the window's own page should know
 */
function createMessages({ getWindow, getConfig, tellShell }) {
  let view = null;
  let home = null; // { origin, page } of the shop this PC is paired with
  let state = { phase: "off", reason: "", denied: false, unread: 0, thread: null };
  let area = { x: 0, y: 0, width: 0, height: 0, visible: false };
  let wanted = ""; // a conversation asked for before the page was up
  let limit = null;
  let again = null;
  let misses = 0; // tries in a row the server didn't answer
  let wasLooking = false;
  let crashes = [];
  let signOuts = [];

  const wc = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);
  const run = (js) => wc()?.executeJavaScript(`try{${js}}catch(e){};0`).catch(() => {});

  function set(next) {
    state = { ...state, ...next };
    if (state.phase !== "opening") clearTimeout(limit);
    clearTimeout(again);
    if (state.phase === "ready" || state.phase === "signin") misses = 0;
    if (state.phase !== "ready") state = { ...state, unread: 0, thread: null };
    place();
    tellShell({ type: "state", ...state });
  }
  const fail = (reason, denied = false) => set({ phase: "failed", reason, denied });
  // The PC started before its internet did, the server is starting anew: nobody should have to press "Try again".
  function failForNow(reason) {
    fail(reason);
    again = setTimeout(() => load(), AGAIN_AFTER_S[Math.min(misses++, AGAIN_AFTER_S.length - 1)] * 1000);
  }

  // ── is someone looking at Messages right now ──
  // They are on the screen and this window is the one in front. The page marks texts read only while this is true.
  function looking() {
    const win = getWindow();
    return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused() && area.visible && state.phase === "ready");
  }
  function look() {
    const now = looking();
    if (now === wasLooking) return;
    wasLooking = now;
    run(`window.__jcSetLooking&&window.__jcSetLooking(${now})`);
    // Looking again: what arrived meanwhile is read now, not at the page's next poll.
    if (now) run("window.JCPhoneApp&&window.JCPhoneApp.refresh()");
  }

  // On a phone a card asks before anything goes to a customer: a thumb slips. At a keyboard Send sends, as in the
  // browser, unless the person wants the question here too (Settings).
  const askFirst = () => run(`window.JCPhoneApp&&JCPhoneApp.askFirst&&JCPhoneApp.askFirst(${(getConfig().prefs || {}).askFirst === true})`);

  function place() {
    if (!view) return;
    const show = area.visible && (state.phase === "ready" || state.phase === "signin");
    view.setBounds({ x: area.x, y: area.y, width: Math.max(1, area.width), height: Math.max(1, area.height) });
    view.setVisible(show);
    look();
  }

  // ── the view ──
  function onServer(url) {
    const u = parse(url);
    return !!(u && home && u.origin === home.origin);
  }

  function build() {
    const ses = session.fromPartition(PARTITION);
    // The microphone (a text said aloud), the clipboard, a video at full size: for the shop's own server only.
    ses.setPermissionRequestHandler((contents, permission, done, details) => {
      const sound = permission === "media" && !(details.mediaTypes || []).includes("video");
      done(onServer(details.requestingUrl || contents.getURL()) && (sound || permission === "clipboard-sanitized-write" || permission === "fullscreen"));
    });
    // A development tunnel (ngrok's free plan) shows a warning page of its own first; this header skips it.
    ses.webRequest.onBeforeSendHeaders({ urls: ["https://*.ngrok-free.dev/*", "https://*.ngrok-free.app/*", "https://*.ngrok.io/*"] }, (d, done) =>
      done({ requestHeaders: { ...d.requestHeaders, "ngrok-skip-browser-warning": "1" } })
    );

    view = new WebContentsView({
      webPreferences: { partition: PARTITION, preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
    });
    view.setBackgroundColor("#EFEAF2");
    view.setVisible(false);
    getWindow().contentView.addChildView(view);
    const contents = view.webContents;

    contents.setWindowOpenHandler(({ url }) => {
      openOutside(url);
      return { action: "deny" };
    });

    // Where a press on the page may lead: Messages, and the sign-in pages while signing in. The rest is the browser's.
    contents.on("will-navigate", (e) => {
      if (!e.isMainFrame) return;
      const u = parse(e.url);
      if (u && onServer(e.url) && (u.pathname === home.page || SIGN_IN_PAGES.test(u.pathname) || state.phase === "signin")) return;
      e.preventDefault();
      openOutside(e.url);
    });

    contents.on("will-redirect", (e) => {
      if (!e.isMainFrame || onServer(e.url)) return;
      e.preventDefault();
      const u = parse(e.url);
      fail(`The server answers at ${u ? u.origin : "another address"}, not ${home.origin}. Unpair this PC and pair it again with that address.`);
    });

    contents.on("did-navigate", (_e, url, code) => {
      const u = parse(url);
      if (!u || !onServer(url)) return;
      contents.setZoomFactor(Number((getConfig().prefs || {}).zoom) || 1);
      if (u.pathname === home.page) {
        if (code === 403 || code === 404) return fail(`This account doesn't open the messages of ${getConfig().shopName || "this shop"}.`, true);
        if (code >= 400) return failForNow(`The server answered ${code}. Trying again by itself.`);
        if (u.searchParams.get("app") !== "1") return load(u.hash); // landed on the page as the site shows it
        return;
      }
      if (SIGN_IN_PAGES.test(u.pathname)) return set({ phase: "signin", reason: "", denied: false });
      // Signed in, and the site went to its own first page: on to Messages. Sent there INSTEAD of Messages:
      // this account has no way in.
      if (state.phase === "signin") return load();
      fail(`This account doesn't open the messages of ${getConfig().shopName || "this shop"}.`, true);
    });

    contents.on("did-finish-load", () => {
      const u = parse(contents.getURL());
      if (!u || u.pathname !== home?.page) return;
      askFirst();
      setTimeout(() => {
        if (state.phase === "opening" && wc() && parse(contents.getURL())?.pathname === home?.page) set({ phase: "ready", reason: "" });
      }, READY_WAIT_MS);
    });

    contents.on("did-fail-load", (_e, code, text, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3: replaced by the next page
      failForNow(`Couldn't reach ${home ? new URL(home.origin).host : "the server"}. Check the internet on this PC. Trying again by itself. (${text || code})`);
    });

    contents.on("render-process-gone", (_e, d) => {
      if (d.reason === "clean-exit") return;
      console.warn("[messages] the page's process ended:", d.reason);
      const now = Date.now();
      crashes = crashes.filter((t) => now - t < 5 * 60000);
      crashes.push(now);
      if (crashes.length > 3) fail("Messages stopped several times in a row. Press Try again.");
      else load();
    });

    // The right button of the mouse, as in a browser. (On a customer's text the page has a menu of its own.)
    contents.on("context-menu", (_e, p) => textMenu(contents, p));
  }

  function load(hash = "") {
    const cfg = getConfig();
    const base = parse(cfg.serverUrl || "");
    if (!base || !/^[a-f0-9]{24}$/i.test(cfg.shopId || "")) return set({ phase: "off", reason: "" });
    home = { origin: base.origin, page: `/mechanic-manager/shops/${cfg.shopId}/phone` };
    if (!view) build();
    const at = CONVERSATION.test(hash) ? hash : wanted || "#messages";
    wanted = "";
    set({ phase: "opening", reason: "", denied: false });
    clearTimeout(limit);
    limit = setTimeout(() => {
      if (state.phase === "opening") failForNow("Messages took too long to open. Check the internet on this PC. Trying again by itself.");
    }, OPENING_LIMIT_MS);
    const url = `${home.origin}${home.page}?app=1${at}`;
    const contents = wc();
    // The same address with another "#": Chromium would only move the mark, not load the page.
    if (contents.getURL().split("#")[0] === url.split("#")[0]) {
      contents.loadURL("about:blank").catch(() => {}).then(() => wc()?.loadURL(url).catch(() => {}));
    } else contents.loadURL(url).catch(() => {});
  }

  // ── what the page says ──
  ipcMain.on("messages:page-script", (e) => {
    const u = parse(e.senderFrame?.url || "");
    if (!wc() || e.sender !== wc()) return void (e.returnValue = "");
    wasLooking = looking();
    e.returnValue = u && SIGN_IN_PAGES.test(u.pathname) ? signInLook : pageWatch(wasLooking) + messagesLook;
  });

  ipcMain.on("messages:page", (e, raw) => {
    if (!wc() || e.sender !== wc() || !onServer(e.senderFrame?.url || "")) return;
    let m = null;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m.type !== "string") return;
    switch (m.type) {
      case "ready":
        set({ phase: "ready", reason: "" });
        if (wanted) go(wanted);
        break;
      case "unread":
        state.unread = Math.max(0, Math.min(9999, Number(m.count) || 0));
        tellShell({ type: "unread", count: state.unread });
        break;
      case "thread":
        state.thread = m.open ? { phone: dialable(m.phone), name: String(m.name || "").slice(0, 80) } : null;
        tellShell({ type: "thread", thread: state.thread });
        break;
      case "call": {
        const phone = dialable(m.phone);
        if (phone) tellShell({ type: "call", phone, name: String(m.name || "").slice(0, 80) });
        break;
      }
      case "open": {
        const url = String(m.url || "");
        if (/^tel:/i.test(url)) {
          let written = url.slice(4);
          try {
            written = decodeURIComponent(written);
          } catch {
            // as it came
          }
          const phone = dialable(written);
          if (phone) tellShell({ type: "call", phone, name: "" });
        } else openOutside(url);
        break;
      }
      case "copy":
        clipboard.writeText(String(m.text || "").slice(0, 20000));
        tellShell({ type: "note", text: "Copied", kind: "success" });
        break;
      case "share":
        // A public address (what the shop sent) downloads as in a browser; a customer's photo comes as the file itself.
        if (typeof m.data === "string") {
          saveFile(getWindow(), m).then(
            (saved) => saved && tellShell({ type: "note", text: "Saved", kind: "success" }),
            (err) => tellShell({ type: "note", text: `It could not be saved: ${err.message}`, kind: "error" })
          );
        } else if (/^https?:$/.test(parse(m.url)?.protocol || "")) wc().downloadURL(m.url);
        break;
      case "http": {
        const now = Date.now();
        console.warn(`[messages page] ${Number(m.status) || "no answer"} ${String(m.path || "").slice(0, 120)}${m.signedOut ? " -> sent to the sign-in page" : ""}`);
        if (!m.signedOut || state.phase !== "ready") break;
        // The sign-in ran out: the sign-in page, not a list that never loads. Twice in two minutes at most.
        signOuts = signOuts.filter((t) => now - t < 120000);
        if (signOuts.push(now) > 2) fail("Messages keep getting signed out on this PC. Press Try again and sign in.");
        else load();
        break;
      }
    }
  });

  function go(hash) {
    if (!CONVERSATION.test(hash)) return;
    if (state.phase !== "ready") {
      wanted = hash;
      if (state.phase === "failed" && !state.denied) load();
      return;
    }
    wanted = "";
    run(`window.JCPhoneApp&&window.JCPhoneApp.go(${JSON.stringify(hash)})`);
  }

  async function signOut() {
    if (view) {
      getWindow()?.contentView.removeChildView(view);
      view.webContents.close();
      view = null;
    }
    wanted = "";
    await session.fromPartition(PARTITION).clearStorageData().catch((e) => console.warn("[messages] sign-out:", e.message));
  }

  return {
    state: () => state,
    look,
    go,
    /** Open Messages if they are not open yet (the window's page starts, and starts again after its nightly reload). */
    start() {
      if (state.phase === "off" || !view) load();
      else {
        tellShell({ type: "state", ...state });
        place();
      }
    },
    reload: () => load(),
    setArea(a, zoom = 1) {
      const n = (v) => Math.max(0, Math.round((Number(v) || 0) * zoom));
      area = { x: n(a.x), y: n(a.y), width: n(a.width), height: n(a.height), visible: !!a.visible };
      place();
    },
    askFirst,
    setZoom: (z) => wc()?.setZoomFactor(z),
    /** Another person: the old sign-in goes, the sign-in page comes. */
    async switchAccount() {
      await signOut();
      load();
    },
    /** The PC was unpaired: nothing of the shop's messages stays on it. */
    async forget() {
      await signOut();
      home = null;
      set({ phase: "off", reason: "", denied: false });
    },
    openDevTools: () => wc()?.openDevTools({ mode: "detach" }),
  };
}

// Cut, copy, paste, and the words the spelling checker proposes.
function textMenu(contents, p) {
  const items = [];
  for (const word of p.dictionarySuggestions || []) items.push({ label: word, click: () => contents.replaceMisspelling(word) });
  if (p.misspelledWord) items.push({ label: "Add to the dictionary", click: () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: "separator" });
  if (p.isEditable) items.push({ role: "cut", enabled: p.editFlags.canCut }, { role: "copy", enabled: p.editFlags.canCopy }, { role: "paste", enabled: p.editFlags.canPaste }, { type: "separator" }, { role: "selectAll" });
  else if (p.selectionText.trim()) items.push({ role: "copy" });
  if (p.linkURL && /^https?:/i.test(p.linkURL)) items.push({ label: "Copy the link", click: () => clipboard.writeText(p.linkURL) });
  if (p.mediaType === "image") items.push({ label: "Copy the picture", click: () => contents.copyImageAt(p.x, p.y) });
  if (items.length) Menu.buildFromTemplate(items).popup();
}

module.exports = { createMessages, textMenu, openOutside };
