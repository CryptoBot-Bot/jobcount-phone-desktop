// src/messages/controller.js
//
// Messages inside the app: the shop's own web Messages (jobcount views/mechanic-manager/phone/console.ejs), shown in
// a view of its own beside the phone. So the app has everything the browser's Messages has the day the browser gets
// it: texts, Yelp, Instagram, the customer and car cards, call cards, bookings, quotes, Alex's replies. The phone app
// does the same (jobcount-phone-mobile src/screens/MessagesScreen.tsx).
//
// The shop's calendar is the second page, in a view of its own (the Calendar tab); both stay loaded, one shows.
//
// HOW IT SIGNS IN. Through the person's own browser on this PC (signIn.js; owner, 2026-12-23): the app has no password
// field. The texts sent here carry that person's name, and when the browser's sign-in ends, this ends. NOT with this
// PC's device key alone: the server refuses that on purpose (review of 2026-11-14, jobcount models/PhoneDevice.js
// `mobileApp`: the key lies in a file on a shared PC). The session is kept in a browser profile of its own
// ("persist:messages"), apart from the phone's; it opens Messages and the calendar of this shop and nothing else.
//
// WHAT THE PAGES MAY DO here: say what is unread and which conversation is open, ask to call a number, copy a text,
// save a photo or a file where the person says, lead from one to the other. Every other address, a quote, a work
// order, a customer, opens in the person's browser, in the tab that has it already (src/browserTab.js).
//
// The states the window shows (src/renderer/shell.js):
//   off       not paired: there is no server yet
//   opening   the page is on its way (never for good: OPENING_LIMIT_MS ends it)
//   signin    nobody is signed in: the window asks for the browser. `waiting`: it is open, and we wait for it
//   ready     Messages are showing
//   failed    they did not open; `reason` says why
"use strict";

const fs = require("fs");
const path = require("path");
const { WebContentsView, Menu, app, clipboard, dialog, ipcMain, session, shell } = require("electron");
const { openInBrowser } = require("../browserTab");
const { createSignIn } = require("./signIn");
const { pageWatch } = require("./pageWatch");
const { messagesLook, calendarLook } = require("./pageLook");

const PARTITION = "persist:messages";
const OPENING_LIMIT_MS = 30000;
const AGAIN_AFTER_S = [5, 15, 30, 60]; // the server didn't answer: tried again by itself, the last pause over and over
const READY_WAIT_MS = 3500; // the page is up and has not said "ready" (a server without the app's part): show it anyway

const STILL_IN_MS = 60000; // how soon the app hears that the browser signed out, when nobody touches it
const CALENDAR_STALE_MS = 45000; // shown again after this long, the calendar asks for its bookings anew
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
 * @param {(person: string) => void} o.remember     who signed in, for the next start
 * @param {(key: string, value: any) => void} o.keep  a setting of the window (config.prefs)
 * @param {(event: object) => void} o.tellShell   what the window's own page should know
 */
function createMessages({ getWindow, getConfig, remember, keep, tellShell }) {
  let view = null;
  let calendar = null; // { view, phase, hiddenAt }
  let home = null; // { origin, page, calendar } of the shop this PC is paired with
  let state = { phase: "off", reason: "", waiting: false, person: "", calendar: "off", calendarReason: "", unread: 0, thread: null };
  let area = { x: 0, y: 0, width: 0, height: 0, visible: false, view: "messages" };
  let wanted = ""; // a conversation asked for before the page was up
  let tried = ""; // the conversation the page is being opened on; asked for again if a sign-in or a silent server came first
  let unsent = ""; // a text typed before an update and not sent: put back into its conversation
  let limit = null;
  let again = null;
  let misses = 0; // tries in a row the server didn't answer
  let wasLooking = false;
  let crashes = [];

  const profile = () => session.fromPartition(PARTITION);
  // Asks the server with this PC's device key, in the profile the pages live in: a cookie it answers with stays there.
  async function ask(where, body = {}) {
    const cfg = getConfig();
    const r = await profile().fetch(new URL(where, cfg.serverUrl).href, {
      method: "POST", headers: { Authorization: `Bearer ${cfg.deviceToken}`, "Content-Type": "application/json", Accept: "application/json", "ngrok-skip-browser-warning": "1" }, body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json().catch(() => null) };
  }
  const signIn = createSignIn({ ask, openBrowser: (url) => shell.openExternal(url).catch(() => {}) });

  const wc = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);
  const run = (js) => wc()?.executeJavaScript(`try{${js}}catch(e){};0`).catch(() => {});

  function set(next) {
    if (tried && next.phase && next.phase !== "opening") {
      if (next.phase !== "ready") wanted = wanted || tried;
      tried = "";
    }
    state = { ...state, ...next };
    if (state.phase !== "opening") clearTimeout(limit);
    clearTimeout(again);
    if (state.phase === "ready" || state.phase === "signin") misses = 0;
    if (state.phase !== "signin") state = { ...state, waiting: false };
    if (state.phase !== "ready") state = { ...state, unread: 0, thread: null };
    place();
    tellShell({ type: "state", ...state });
  }
  const fail = (reason) => set({ phase: "failed", reason });
  // Nobody is signed in (any more): the window asks for the browser. What the pages show is nobody's now.
  function needBrowser(reason) {
    if (state.phase === "signin") return;
    closeCalendar();
    set({ phase: "signin", reason: reason ?? (getConfig().messagesPerson ? "The sign-in in the browser has ended." : ""), waiting: signIn.waiting() });
  }
  const noWayIn = () => needBrowser(`This account doesn't open the messages of ${getConfig().shopName || "this shop"}. In the browser, sign in with the account of the front desk or the owner.`);
  // The PC started before its internet did, the server is starting anew: nobody should have to press "Try again".
  function failForNow(reason) {
    fail(reason);
    again = setTimeout(() => load(), AGAIN_AFTER_S[Math.min(misses++, AGAIN_AFTER_S.length - 1)] * 1000);
  }

  // ── is someone looking at Messages right now ──
  // They are on the screen and this window is the one in front. The page marks texts read only while this is true.
  function looking() {
    const win = getWindow();
    return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused() && area.visible && area.view === "messages" && state.phase === "ready");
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
    const lay = (v, show) => {
      v.setBounds({ x: area.x, y: area.y, width: Math.max(1, area.width), height: Math.max(1, area.height) });
      v.setVisible(show);
    };
    const open = area.visible && state.phase === "ready";
    if (view) lay(view, open && area.view === "messages");
    if (calendar) {
      const show = open && area.view === "calendar" && calendar.phase === "ready";
      lay(calendar.view, show);
      if (!show) calendar.hiddenAt = calendar.hiddenAt || Date.now();
      else if (calendar.hiddenAt) {
        // Its bookings may have changed meanwhile. The open tab pressed again asks for them and keeps the month; with a
        // booking's window open nothing is touched.
        if (Date.now() - calendar.hiddenAt > CALENDAR_STALE_MS) calendar.view.webContents.executeJavaScript("(function(){if(document.querySelector('.bk-modal-backdrop:not([hidden]),.tdp-backdrop:not([hidden])'))return;var t=document.querySelector('.bk-tab.is-active');if(t)t.click()})();0").catch(() => {});
        calendar.hiddenAt = 0;
      }
    }
    look();
  }

  // ── the view ──
  function onServer(url) {
    const u = parse(url);
    return !!(u && home && u.origin === home.origin);
  }

  // A link the person pressed, on either page: to the other one, to the phone, or to their browser.
  function follow(url) {
    const u = parse(url);
    if (/^tel:/i.test(url)) {
      let written = url.slice(4);
      try {
        written = decodeURIComponent(written);
      } catch {
        // as it came
      }
      const phone = dialable(written);
      if (phone) tellShell({ type: "call", phone, name: "" });
    } else if (!u || !onServer(url)) openOutside(url);
    else if (u.pathname === home.page && (!u.hash || CONVERSATION.test(u.hash))) {
      tellShell({ type: "show", view: "messages" });
      go(u.hash || "#messages");
    } else if (u.pathname === home.calendar) {
      openCalendar(u.search);
      tellShell({ type: "show", view: "calendar" });
    } else openInBrowser(u.href);
  }

  function makeView() {
    const ses = profile();
    // The microphone (a text said aloud), the camera (a video for a customer, 2026-12-27; the page turns it on when its
    // button is pressed), the clipboard, a video at full size: for the shop's own server only.
    ses.setPermissionRequestHandler((contents, permission, done, details) => {
      done(onServer(details.requestingUrl || contents.getURL()) && ["media", "clipboard-sanitized-write", "fullscreen"].includes(permission));
    });
    // A development tunnel (ngrok's free plan) shows a warning page of its own first; this header skips it.
    ses.webRequest.onBeforeSendHeaders({ urls: ["https://*.ngrok-free.dev/*", "https://*.ngrok-free.app/*", "https://*.ngrok.io/*"] }, (d, done) =>
      done({ requestHeaders: { ...d.requestHeaders, "ngrok-skip-browser-warning": "1" } })
    );
    const v = new WebContentsView({
      webPreferences: { partition: PARTITION, preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
    });
    v.setBackgroundColor("#EFEAF2");
    v.setVisible(false);
    getWindow().contentView.addChildView(v);
    v.webContents.setWindowOpenHandler(({ url }) => {
      follow(url);
      return { action: "deny" };
    });
    // The right button of the mouse, as in a browser. (On a customer's text the page has a menu of its own.)
    v.webContents.on("context-menu", (_e, p) => textMenu(v.webContents, p));
    return v;
  }

  // Where a page may take itself: nowhere but its own address. `own` is that address's path.
  function guard(contents, own, onLost) {
    contents.on("will-navigate", (e) => {
      if (!e.isMainFrame || (onServer(e.url) && parse(e.url).pathname === own())) return;
      e.preventDefault();
      follow(e.url);
    });
    contents.on("will-redirect", (e) => {
      if (!e.isMainFrame) return;
      const u = parse(e.url);
      if (!onServer(e.url)) {
        e.preventDefault();
        return fail(`The server answers at ${u ? u.origin : "another address"}, not ${home.origin}. Unpair this PC and pair it again with that address.`);
      }
      if (u.pathname === own()) return;
      // The sign-in page, or any other the site sends a stranger to: the browser's, not ours.
      e.preventDefault();
      onLost(/^\/login\/?$/i.test(u.pathname));
    });
  }

  function build() {
    view = makeView();
    const contents = view.webContents;
    guard(contents, () => home.page, (signedOut) => (signedOut ? needBrowser() : noWayIn()));

    contents.on("did-navigate", (_e, url, code) => {
      const u = parse(url);
      if (!u || !onServer(url)) return;
      contents.setZoomFactor(Number((getConfig().prefs || {}).zoom) || 1);
      if (code === 401 || code === 403) return needBrowser();
      if (code === 404 || u.pathname !== home.page) return noWayIn();
      if (code >= 400) return failForNow(`The server answered ${code}. Trying again by itself.`);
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
  }

  // ── the calendar ──
  function closeCalendar() {
    if (!calendar) return;
    getWindow()?.contentView.removeChildView(calendar.view);
    calendar.view.webContents.close();
    calendar = null;
    state = { ...state, calendar: "off", calendarReason: "" };
  }
  function calendarIs(phase, reason = "") {
    if (!calendar) return;
    calendar.phase = phase;
    clearTimeout(calendar.limit);
    set({ calendar: phase, calendarReason: reason });
  }
  // `search`: a booking to open, a day, a customer to book for (the page's own address parts).
  function openCalendar(search = "") {
    if (state.phase !== "ready") return;
    if (calendar && calendar.phase !== "failed" && !search) return place();
    if (!calendar) {
      const v = makeView(), contents = v.webContents;
      calendar = { view: v, phase: "opening", hiddenAt: 0, limit: null };
      guard(contents, () => home.calendar, () => stillIn());
      contents.on("dom-ready", () => {
        if (parse(contents.getURL())?.pathname !== home?.calendar) return;
        contents.setZoomFactor(Number((getConfig().prefs || {}).zoom) || 1);
        if (calendar?.phase === "opening") calendarIs("ready");
      });
      contents.on("did-navigate", (_e, _url, code) => {
        if (code === 401 || code === 403) stillIn();
        if (code >= 400) calendarIs("failed", code === 403 ? "The server doesn't open its calendar to the app yet: it needs its own update." : `The server answered ${code}. Try again in a moment.`);
      });
      contents.on("did-fail-load", (_e, code, text, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) calendarIs("failed", `The calendar didn't load. Check the internet on this PC. (${text || code})`);
      });
      contents.on("render-process-gone", (_e, d) => d.reason !== "clean-exit" && calendarIs("failed", "The calendar stopped. Press Try again."));
    }
    calendarIs("opening");
    calendar.limit = setTimeout(() => calendar?.phase === "opening" && calendarIs("failed", "The calendar took too long to open. Try again."), OPENING_LIMIT_MS);
    calendar.view.webContents.loadURL(`${home.origin}${home.calendar}${search}`).catch(() => {});
  }

  // ── is the browser still signed in ──
  let asking = false;
  async function stillIn() {
    if (asking || state.phase !== "ready") return;
    asking = true;
    try {
      const r = await profile().fetch(`${home.origin}/phone-device/browser/still`, { headers: { Accept: "application/json" } });
      const d = r.ok ? await r.json() : null;
      if (d && d.ok && !d.signedIn) needBrowser();
    } catch {
      // no answer is not an answer: the pages say so themselves
    }
    asking = false;
  }
  setInterval(stillIn, STILL_IN_MS).unref?.();

  // The button of the window: the browser, and on to Messages when it has signed us in.
  async function throughBrowser() {
    if (!home) return;
    const { origin } = home;
    const going = signIn.start(origin);
    set({ phase: "signin", waiting: true, reason: "" });
    try {
      const { name } = await going;
      remember(name);
      profile().cookies.flushStore().catch(() => {}); // on the disk now: the next start is signed in
      state = { ...state, person: name };
      load();
      const win = getWindow(); // they were sent away from this window: bring them back to it
      if (win && !win.isDestroyed()) win.focus();
    } catch (e) {
      if (!e.stopped && state.phase === "signin") set({ phase: "signin", waiting: false, reason: e.message });
    }
  }

  function load(hash = "") {
    const cfg = getConfig();
    const base = parse(cfg.serverUrl || "");
    if (!base || !/^[a-f0-9]{24}$/i.test(cfg.shopId || "")) return set({ phase: "off", reason: "" });
    home = { origin: base.origin, page: `/mechanic-manager/shops/${cfg.shopId}/phone`, calendar: `/mechanic-manager/shops/${cfg.shopId}/bookings` };
    if (!view) build();
    const at = CONVERSATION.test(hash) ? hash : wanted || "#messages";
    wanted = "";
    tried = at === "#messages" ? "" : at;
    set({ phase: "opening", reason: "", person: cfg.messagesPerson || "" });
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
    if (calendar && e.sender === calendar.view.webContents) return void (e.returnValue = pageWatch(true) + calendarLook);
    if (!wc() || e.sender !== wc()) return void (e.returnValue = "");
    wasLooking = looking();
    e.returnValue = pageWatch(wasLooking) + messagesLook(Number((getConfig().prefs || {}).listShare) || 0);
  });

  ipcMain.on("messages:page", (e, raw) => {
    const fromCalendar = !!calendar && e.sender === calendar.view.webContents;
    if ((!fromCalendar && (!wc() || e.sender !== wc())) || !onServer(e.senderFrame?.url || "")) return;
    let m = null;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m.type !== "string" || (fromCalendar && m.type !== "http")) return;
    switch (m.type) {
      case "ready":
        set({ phase: "ready", reason: "" });
        // The page may load itself again (a newer one on the site): a conversation asked for in that moment is asked for again.
        if (wanted) go(wanted);
        else if (Date.now() - sent.at < 5000) go(sent.hash);
        break;
      case "unread":
        state.unread = Math.max(0, Math.min(9999, Number(m.count) || 0));
        tellShell({ type: "unread", count: state.unread });
        break;
      case "thread":
        state.thread = m.open ? { phone: dialable(m.phone), name: String(m.name || "").slice(0, 80) } : null;
        tellShell({ type: "thread", thread: state.thread });
        if (unsent && state.thread) {
          const text = JSON.stringify(unsent);
          unsent = "";
          setTimeout(() => run(`var i=document.getElementById('smsInput');if(i&&!i.value){i.value=${text};i.dispatchEvent(new Event('input',{bubbles:true}))}`), 700);
        }
        break;
      case "call": {
        const phone = dialable(m.phone);
        if (phone) tellShell({ type: "call", phone, name: String(m.name || "").slice(0, 80) });
        break;
      }
      case "open":
        follow(String(m.url || ""));
        break;
      case "list": // the edge of the list was dragged
        keep("listShare", m.share >= 0.1 && m.share <= 0.6 ? Math.round(m.share * 1000) / 1000 : 0);
        break;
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
      case "http":
        console.warn(`[${fromCalendar ? "calendar" : "messages"} page] ${Number(m.status) || "no answer"} ${String(m.path || "").slice(0, 120)}${m.signedOut ? " -> sent to the sign-in page" : ""}`);
        // Refused, or answered with the sign-in page: the browser may have signed out.
        if (m.signedOut || m.status === 401 || m.status === 403) stillIn();
        break;
    }
  });

  let sent = { hash: "", at: 0 }; // the last conversation the page was asked to open
  function go(hash) {
    if (!CONVERSATION.test(hash)) return;
    if (state.phase !== "ready") {
      wanted = hash;
      if (state.phase === "failed") load();
      return;
    }
    wanted = "";
    sent = { hash, at: Date.now() };
    run(`window.JCPhoneApp&&window.JCPhoneApp.go(${JSON.stringify(hash)})`);
  }

  // The app's own session ends; the browser's stays as it is.
  async function signOut() {
    signIn.stop();
    if (home) await profile().fetch(`${home.origin}/phone-device/browser/leave`, { method: "POST" }).catch(() => {});
    closeCalendar();
    if (view) {
      getWindow()?.contentView.removeChildView(view);
      view.webContents.close();
      view = null;
    }
    wanted = tried = unsent = "";
    remember("");
    await profile().clearStorageData().catch((e) => console.warn("[messages] sign-out:", e.message));
  }

  return {
    state: () => state,
    look,
    go,
    /** Before an update: the open conversation and what is typed there. resume() after it opens them again. */
    async where() {
      await profile().cookies.flushStore().catch(() => {});
      if (state.phase !== "ready" || !state.thread) return {};
      const at = parse(wc().getURL())?.hash || "";
      const digits = state.thread.phone.replace(/\D/g, "").slice(-10);
      const typed = await wc().executeJavaScript("(document.getElementById('smsInput')||{}).value||''").catch(() => "");
      return { hash: at !== "#messages" && CONVERSATION.test(at) ? at : digits ? `#messages/p/${digits}` : "", unsent: String(typed).slice(0, 4000) };
    },
    resume({ hash, unsent: text }) {
      if (!hash || !CONVERSATION.test(hash)) return;
      wanted = hash;
      unsent = String(text || "");
    },
    /** Open Messages if they are not open yet (the window's page starts, and starts again after its nightly reload). */
    start() {
      if (state.phase === "off" || !view) load();
      else {
        tellShell({ type: "state", ...state });
        place();
      }
    },
    /** Ctrl+R and "Try again": what is in front, anew. */
    reload() {
      if (area.view === "calendar" && calendar && state.phase === "ready") {
        calendarIs("opening");
        calendar.view.webContents.reload();
      } else if (state.phase !== "signin") load();
    },
    setArea(a, zoom = 1) {
      const n = (v) => Math.max(0, Math.round((Number(v) || 0) * zoom));
      area = { x: n(a.x), y: n(a.y), width: n(a.width), height: n(a.height), visible: !!a.visible, view: a.view === "calendar" ? "calendar" : "messages" };
      if (area.view === "calendar" && area.visible) openCalendar();
      place();
    },
    throughBrowser,
    askFirst,
    setZoom(z) {
      wc()?.setZoomFactor(z);
      calendar?.view.webContents.setZoomFactor(z);
    },
    async signOut() {
      await signOut();
      set({ phase: "signin", reason: "", person: "", waiting: false });
    },
    /** The PC was unpaired: nothing of the shop's messages stays on it. */
    async forget() {
      await signOut();
      home = null;
      set({ phase: "off", reason: "", person: "" });
    },
    openDevTools: () => (area.view === "calendar" && calendar ? calendar.view.webContents : wc())?.openDevTools({ mode: "detach" }),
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
