// src/renderer/shell.js
//
// What stands around the phone (app.js): which tab is open, Messages beside it, the calendar, the bar of a live call
// when the phone's half is put away, the unread count, the notice of a new text. The calls themselves are app.js alone.
//
// The pages of Messages and the calendar are not in this document: the main process lays them over #messagesHere
// (src/messages/controller.js). This file tells it where that is and which of the two shows, and has words there while
// a page is on its way, did not open, or nobody is signed in.
//
//   window.Shell      what app.js calls
//   window.PhoneApp   what this file calls (set by app.js): show(tab), dial(number, name), toast(...), call()
"use strict";

window.Shell = (function () {
  const bridge = window.jobcountPhone?.messages;
  const $ = (id) => document.getElementById(id);
  const wide = window.matchMedia ? window.matchMedia("(min-width: 980px)") : { matches: true, addEventListener() {} };
  const TITLES = { keypad: "Phone", recents: "Recents", contacts: "Contacts", team: "Team", group: "Group", settings: "Settings", messages: "Messages", calendar: "Calendar" };
  const OVER = ["messages", "calendar"]; // the tabs that put the phone's half away (Messages: in a narrow window only)

  let view = "keypad";
  let lastPhoneView = "keypad";
  let beforeCalendar = "keypad";
  let started = false;
  let messages = { phase: "off", calendar: "off", unread: 0, thread: null };
  let call = { state: "idle" };
  let notices = true;

  // ── where Messages stand ──
  let asked = 0;
  function place() {
    if (!bridge) return;
    cancelAnimationFrame(asked);
    asked = requestAnimationFrame(() => {
      const r = $("messagesHere").getBoundingClientRect();
      const visible = !$("shell").hidden && r.width > 0 && r.height > 0;
      bridge.area({ x: r.left, y: r.top, width: r.width, height: r.height, visible, view: view === "calendar" ? "calendar" : "messages" });
    });
  }

  function viewChanged(name) {
    if (name === "calendar" && view !== name) beforeCalendar = view;
    view = name;
    if (!OVER.includes(name)) lastPhoneView = name;
    document.body.dataset.view = name;
    $("paneTitle").textContent = TITLES[name] || "";
    // The words about what happened stand in the half that is showing.
    (OVER.includes(name) ? $("messagesPane") : $("phonePane")).prepend($("toastStack"));
    drawMessages();
    drawBar();
    place();
  }

  // The phone was paired (or the window's page started again after its nightly reload).
  function start() {
    started = true;
    bridge?.start();
    place();
  }
  function stop() {
    started = false;
    place();
  }

  // ── a conversation ──
  // The page's own links: a customer, a number, a Yelp request, an Instagram conversation.
  function hashOf(t) {
    if (t?.customerId && /^[a-f0-9]{24}$/i.test(String(t.customerId))) return `#messages/c/${t.customerId}`;
    const digits = String(t?.phone || "").replace(/\D/g, "").slice(-10);
    if (digits.length === 10) return `#messages/p/${digits}`;
    if (t?.yelpLeadId && /^[A-Za-z0-9_-]{1,64}$/.test(t.yelpLeadId)) return `#messages/y/${t.yelpLeadId}`;
    if (t?.igPeerId && /^\d{5,30}$/.test(t.igPeerId)) return `#messages/i/${t.igPeerId}`;
    return "#messages";
  }
  function openMessages(target) {
    bridge?.go(hashOf(target));
    showPage("messages");
  }
  // Messages are beside the phone already in a wide window, unless the calendar stands there: then back to what stood
  // before it.
  function tabFor(name) {
    if (name !== "messages" || !wide.matches) return name;
    if (view !== "calendar") return OVER.includes(view) ? lastPhoneView : view;
    return OVER.includes(beforeCalendar) ? lastPhoneView : beforeCalendar;
  }
  function showPage(name) {
    if (tabFor(name) !== view) window.PhoneApp?.show(name);
  }

  // ── a customer wrote ──
  // The server says so to every paired phone (jobcount utils/realtimeBus.js "sms:inbound"); `ding` marks the ones
  // that are a person writing, the same ones the phone app is notified of (services/mobilePush.js describe()).
  function textIn(p, nameOf) {
    if (!notices || !p || p.ding !== true) return;
    const name = nameOf(p.from || "");
    const where = p.channel === "yelp" ? "Yelp" : p.channel === "instagram" ? (p.platform === "messenger" ? "Facebook" : "Instagram") : "";
    if (p.channel && !where) return;
    bridge?.notice({
      title: name.name || name.phone || (where ? `New message on ${where}` : "New text"),
      body: where ? `Wrote on ${where}` : String(p.body || "").trim() || (p.hasMedia ? "Sent a photo" : "New message"),
      phone: p.from || "",
      hash: hashOf({ customerId: p.customerId, phone: p.from, yelpLeadId: p.yelpLeadId, igPeerId: p.igPeerId }),
    });
  }

  // ── what is unread ──
  function badge(el, n) {
    el.hidden = !n;
    el.textContent = n > 99 ? "99+" : String(n);
  }
  function drawUnread(n) {
    badge($("badgeMessages"), n);
    badge($("badgePhone"), n);
    if (!n) return void bridge?.badge({});
    // The number on the taskbar button: Windows takes a small picture.
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d");
    g.fillStyle = "#E0315A";
    g.beginPath();
    g.arc(16, 16, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff";
    g.font = `700 ${n > 9 ? 19 : 24}px "Barlow", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(n > 99 ? "99" : String(n), 16, 17.5);
    bridge?.badge({ picture: c.toDataURL("image/png"), words: `${n} unread` });
  }
  const linesChanged = (waiting, held) => badge($("badgeLines"), waiting + held);

  // ── the bar of a live call, while the phone's half is away ──
  function drawBar() {
    const on = call.state !== "idle" && OVER.includes(view);
    $("callBar").hidden = !on;
    if (!on) return;
    const ringing = call.state === "ringing";
    $("callBarState").textContent = ringing ? "Incoming" : call.state === "dialing" ? $("callLabel").textContent : "On the line";
    $("callBarName").textContent = $("callTitle").textContent;
    $("callBarTime").textContent = call.state === "in-call" ? $("callTimer").textContent : "";
    $("callBarAnswer").hidden = $("callBarDecline").hidden = !ringing;
    $("callBarMute").hidden = $("callBarEnd").hidden = ringing;
    $("callBarMute").textContent = $("muteLabel").textContent;
  }
  function callChanged(state) {
    const was = call.state;
    call = { state };
    document.body.classList.toggle("on-call", state === "in-call" || state === "dialing");
    if (was === "idle" || state === "idle") $("dtmfSent").textContent = "";
    drawBar();
  }

  function drawMessages() {
    const m = messages, cal = view === "calendar";
    const phase = m.phase === "ready" && cal ? m.calendar : m.phase;
    $("coverTitle").textContent = cal ? "Calendar" : "Messages";
    $("messagesOpening").hidden = phase === "failed" || phase === "signin";
    $("messagesOpeningWords").textContent = cal ? "Opening the calendar…" : "Opening Messages…";
    $("messagesFailed").hidden = phase !== "failed";
    $("messagesFailedTitle").textContent = cal && m.phase === "ready" ? "The calendar didn't open" : "Messages didn't open";
    $("messagesReason").textContent = (m.phase === "ready" ? m.calendarReason : m.reason) || "";
    $("messagesSignIn").hidden = phase !== "signin";
    $("signInReason").hidden = !m.reason;
    $("signInReason").textContent = m.reason || "";
    $("signInWords").textContent = m.waiting
      ? "The browser is open. Sign in there as you always do; this window goes on by itself."
      : "Messages and the calendar use the sign-in of the browser on this PC. If you are signed in to JobCount there, it takes one press.";
    $("btnSignIn").textContent = m.waiting ? "Open it again" : "Open the browser";
    $("settingsMessages").textContent = m.phase === "ready" ? (m.person ? `Signed in as ${m.person}` : "Signed in") : { opening: "Opening…", failed: "Did not open" }[m.phase] || "Not signed in";
    $("btnMessagesAccount").hidden = m.phase !== "ready";
  }

  function wire() {
    for (const [id, target] of [["callBarAnswer", "btnAnswer"], ["callBarDecline", "btnReject"], ["callBarMute", "btnMute"], ["callBarEnd", "btnHangup"]]) {
      $(id).addEventListener("click", () => { $(target).click(); drawBar(); });
    }
    $("callBarOpen").addEventListener("click", () => window.PhoneApp?.show(lastPhoneView));
    setInterval(() => { if (!$("callBar").hidden) drawBar(); }, 500);

    $("btnMessagesRetry").addEventListener("click", () => bridge?.reload());
    $("btnSignIn").addEventListener("click", () => bridge?.signIn());
    $("btnMessagesAccount").addEventListener("click", () => {
      if (confirm("Sign out of Messages and the calendar in this app? Calls go on as before, and the browser stays signed in.")) bridge?.signOut();
    });
    $("checkNotices").addEventListener("change", (e) => {
      notices = e.target.checked;
      window.jobcountPhone.savePrefs({ textNotices: notices });
    });
    $("btnPhoneOnly").addEventListener("click", () => window.jobcountPhone.setPhoneOnly(wide.matches));

    const widthChanged = () => {
      if (view === "messages" && wide.matches) window.PhoneApp?.show("messages"); // they stand beside the phone now
      $("btnPhoneOnly").title = wide.matches ? "Phone only: a small window, Messages in their own tab" : "Phone and Messages side by side";
      place();
    };
    wide.addEventListener("change", widthChanged);
    widthChanged();
    new ResizeObserver(place).observe($("messagesHere"));
    window.addEventListener("resize", place);

    bridge?.onEvent((e) => {
      if (e.type === "state") {
        const { type, ...now } = e;
        messages = now;
        drawMessages();
        drawUnread(now.unread || 0);
        place();
      } else if (e.type === "unread") drawUnread(e.count);
      else if (e.type === "thread") messages.thread = e.thread;
      else if (e.type === "call") window.PhoneApp?.dial(e.phone, e.name);
      else if (e.type === "note") window.PhoneApp?.toast(e.text, e.kind, e.kind === "error" ? 5000 : 1500);
      else if (e.type === "show") showPage(e.view);
    });
    $("checkAskFirst").addEventListener("change", (e) => window.jobcountPhone.savePrefs({ askFirst: e.target.checked }));
    window.jobcountPhone.getPrefs().then((p) => {
      $("checkAskFirst").checked = p?.askFirst === true;
      notices = p?.textNotices !== false;
      $("checkNotices").checked = notices;
    }).catch(() => {});
    drawMessages();
  }
  try {
    wire();
  } catch (e) {
    console.error("[shell]", e);
  }

  return { start, stop, viewChanged, tabFor, openMessages, textIn, callChanged, linesChanged, isStarted: () => started };
})();
