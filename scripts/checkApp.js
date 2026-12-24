#!/usr/bin/env node
// scripts/checkApp.js
//
//   npm run check                    every part, at the same time (about half a minute)
//   node scripts/checkApp.js calls   one part: calls | messages | calendar | signin | window
//
// Runs the real app on the demo shop (scripts/preview) and goes through it as the person at the desk does: a call
// rings, is answered, muted, put away; a customer writes; a booking is made and moved; someone signs in through the
// browser, or can't; the window is made small.
// Nothing is sent or called, and nothing appears on the screen of the person working at this PC.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { launch, wait } = require("./preview/drive");
const { door } = require("./preview/door");

let bad = 0;
const ok = (yes, what, detail = "") => {
  if (!yes) bad++;
  console.log(`  ${yes ? "PASS" : "FAIL"}  ${what}${!yes && detail ? "\n        " + detail : ""}`);
};
const online = 'document.body.dataset.screen === "phone" && document.getElementById("statusText").textContent === "Online"';
const text = (id) => `document.getElementById(${JSON.stringify(id)}).textContent.trim()`;
const press = (id) => `document.getElementById(${JSON.stringify(id)}).click()`;
const seen = (id) => `(() => { const e = document.getElementById(${JSON.stringify(id)}); return !!e && e.offsetParent !== null && e.getBoundingClientRect().height > 0 })()`;
const last = "__preview.calls[__preview.calls.length - 1]";
const state = 'document.getElementById("callHero").dataset.state';
const messagesAre = (s) => `${text("settingsMessages")}.startsWith(${JSON.stringify(s)})`;

const PARTS = {
  async calls(port) {
    const app = await launch({ port });
    const p = app.phone;
    try {
      await p.until(online, "online", 15000);
      const m = await app.messages();
      await m.until("window.JCPhoneApp && document.querySelector('.conv-row')", "the list of chats");
      await p.until('PhoneApp && document.getElementById("badgeLines").textContent === "2"', "the shop's lines");
      ok((await p.run(text("queueCount"))) === "1" && (await p.run(text("heldList"))).includes("Walter Nguyen"), "who waits and who is on hold are listed");
      ok(!(await p.run(seen("callHero"))), "no call: nothing stands above the keypad");

      await p.run('__preview.ring({ from: "+19195550111", shopForwarded: true })');
      ok((await p.run(state)) === "ringing" && (await p.run(text("callTitle"))) === "Maria Lopez", "a call rings with the customer's name");
      ok((await p.run(text("callMeta"))).includes("(919) 555-0111") && (await p.run(seen("btnAnswer"))) && !(await p.run(seen("btnHangup"))), "their number under it; Answer and Decline, nothing else");
      await p.run(press("btnAnswer"));
      await p.until(`${state} === "in-call"`, "on the line");
      ok((await p.run('["btnMute","btnHold","btnTransfer","btnGroup","btnTranscribe"].every((i) => !document.getElementById(i).disabled)')), "on the line: mute, hold, transfer, group, transcribe can be pressed");
      await p.run(press("btnMute"));
      ok((await p.run(`${last}.muted`)) === true && (await p.run(text("muteLabel"))) === "Muted", "Mute mutes");
      await p.run('[...document.querySelectorAll(".key")].filter((k) => /^[12]/.test(k.textContent)).forEach((k) => k.click())');
      ok((await p.run(`${last}.digits`)) === "12" && (await p.run(text("dtmfSent"))) === "12", "the keys send tones and show them");
      await p.run('PhoneApp.dial("+19195550122")');
      ok((await p.run("__preview.calls.length")) === 1, "a second call can't be started over the first");

      await p.run(press("btnCallMessages"));
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Maria')", "her conversation");
      ok(true, "Messages on the call opens her conversation");
      await p.run('PhoneApp.show("messages")');
      await p.until(seen("callBar"), "the call's bar");
      ok((await p.run(text("callBarName"))) === "Maria Lopez" && (await p.run(seen("callBarEnd"))) && !(await p.run(seen("callBarAnswer"))), "Messages over the whole window: the call stays in a bar on top");
      await p.run("jobcountPhone.messages.reload()");
      await wait(1500);
      ok((await p.run(state)) === "in-call", "Messages load again: the call goes on");
      await p.run(press("callBarEnd"));
      ok((await p.run(state)) === "idle" && !(await p.run(seen("callBar"))) && (await p.run(`${last}.done.includes("disconnect")`)), "End in the bar ends the call");

      await p.run('__preview.ring({ from: "+19195550122" })');
      await p.until(seen("callBarAnswer"), "ringing in the bar");
      await p.run(press("callBarDecline"));
      ok((await p.run(`${last}.done.join()`)) === "reject" && (await p.run(state)) === "idle", "it rings in the bar too, and Decline declines");

      await p.run('PhoneApp.show("keypad")');
      await p.run('[..."9195550111"].forEach((d) => [...document.querySelectorAll(".key")].find((k) => k.firstChild.textContent === d).click())');
      ok((await p.run('document.getElementById("dialInput").value')) === "(919) 555-0111" && (await p.run(text("dialKnown"))) === "Maria Lopez", "a number typed on the keys is spaced, and its owner named");
      await p.run(press("btnDial"));
      await p.until(`${state} === "dialing"`, "calling");
      ok((await p.run(`${last}.parameters.To`)) === "9195550111", "Call dials the digits alone");
      await p.until(`${state} === "in-call"`, "answered");
      await p.run(press("btnHangup"));
      ok((await p.run('document.getElementById("dialInput").value')) === "", "after the call the keypad is empty");
      await p.run(press("btnDial"));
      ok((await p.run('document.getElementById("dialInput").value')) === "(919) 555-0111" && (await p.run("__preview.calls.length")) === 3, "Call with nothing typed brings the last number back, and doesn't call yet");

      await p.run('__preview.ring({ from: "client:bay2", intercomFrom: "Bay 2 tablet" })');
      ok((await p.run(text("callTitle"))) === "Bay 2 tablet" && (await p.run('document.getElementById("btnCallMessages").disabled')), "an intercom call names the device, and has no conversation");
      await p.run(`${last}.cancel()`);
      ok((await p.run(state)) === "idle", "they hung up before the answer: back to the keypad");

      await m.until("window.JCPhoneApp && document.querySelector('.conv-row')", "the chats again");
      await p.run('Shell.openMessages({ phone: "+19195550122" })');
      await m.until("(() => { const b = document.querySelector('.fw-call'); return b && !b.hidden && document.getElementById('smsHeaderName').textContent.includes('Devon') })()", "his conversation");
      await m.run("document.querySelector('.fw-call').click()");
      await p.until(`${state} !== "idle"`, "the call from the conversation");
      ok((await p.run(text("callTitle"))) === "Devon Carter" && (await p.run(`${last}.parameters.To`)) === "+19195550122", "Call in a conversation calls that customer from here");
      await p.run(press("btnHangup"));
      await m.run("ReactNativeWebView.postMessage(JSON.stringify({ type: 'call', phone: 'client:device_1' })); ReactNativeWebView.postMessage(JSON.stringify({ type: 'open', url: 'tel:queue:1' }))");
      await wait(300);
      ok((await p.run("__preview.calls.length")) === 5, "a page can't make the phone dial anything but a phone number");
      ok(!p.errors.length, "no errors in the phone's page", p.errors.slice(0, 3).join("\n        "));
    } finally { await app.stop(); }
  },

  async messages(port) {
    const app = await launch({ port });
    const p = app.phone;
    try {
      await p.until(online, "online", 15000);
      await p.until(messagesAre("Signed in"), "Messages");
      const m = await app.messages();
      await m.until("document.querySelectorAll('.conv-row').length >= 4", "the list of chats");
      ok(await m.run("typeof window.jobcountPhone === 'undefined' && typeof window.require === 'undefined' && Object.keys(window.ReactNativeWebView).join() === 'postMessage'"), "the page has one function of the app, and nothing else");
      ok((await m.run("getComputedStyle(document.querySelector('.conv-row .conv-name')).fontFamily")).includes("Barlow Condensed"), "the page wears the app's look");
      const unread = () => p.run(`+(${text("badgeMessages")} || 0)`);
      await p.until(`${text("badgeMessages")} !== ""`, "the unread count");
      const before = await unread();
      ok(before === (await m.run("+document.getElementById('messagesUnreadBadge').textContent")), "unread on the tab = unread on the page: " + before);

      await p.run('PhoneApp.show("contacts")');
      await p.until('document.querySelectorAll("#contactsList .row").length >= 4', "contacts");
      await p.run('[...document.querySelectorAll("#contactsList .row")].find((r) => /Walter/.test(r.textContent)).querySelector("[data-do=text]").click()');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Walter')", "Walter's chat");
      ok(true, "the message button beside a customer opens their conversation");
      const side = await m.run("(() => { const w = document.querySelector('.fleet-win[data-channel=sms]').getBoundingClientRect(), l = document.querySelector('.sb-msg-side').getBoundingClientRect(); return { list: l.right, chat: w.left, right: innerWidth - w.right, top: w.top, bottom: innerHeight - w.bottom } })()");
      ok(Math.abs(side.list - side.chat) <= 1 && [side.right, side.top, side.bottom].every((v) => Math.abs(v) < 1), "the conversation stands beside the list, edge to edge", JSON.stringify(side));

      await p.run('console.log("[front] 0")');
      await wait(200);
      ok((await m.run("document.hasFocus()")) === false, "another window in front: nobody is looking, texts stay unread");
      const { SERVER } = require("./preview/drive");
      const said = "Check " + Date.now().toString(36) + port; // the demo shop remembers earlier runs
      await fetch(`${SERVER}/__sandbox/text-in?who=3&body=${encodeURIComponent(said)}`, { method: "POST" });
      await m.until(`document.body.textContent.includes(${JSON.stringify(said)})`, "the new text");
      const noticed = new RegExp("\\[notice\\] Walter Nguyen \\| " + said);
      for (let i = 0; i < 40 && !app.said(noticed); i++) await wait(100);
      ok(app.said(noticed), "a new text: a notice with the customer's name and words");
      ok((await unread()) >= 1, "and it counts as unread");
      await p.run('console.log("[front] 1")');
      await m.until("document.hasFocus()", "looking again");
      await fetch(`${SERVER}/__sandbox/text-in?who=3&body=${encodeURIComponent(said + " again")}`, { method: "POST" });
      await m.until(`document.body.textContent.includes(${JSON.stringify(said + " again")})`, "the second text");
      await wait(1500);
      ok(!app.said(new RegExp(said + " again")), "no notice for the conversation being read");

      await m.run("document.getElementById('smsInput').focus()");
      await m.send("Input.insertText", { text: "Yes, any time before six." });
      await m.run("document.getElementById('btnSmsSend').click()");
      await m.until("[...document.querySelectorAll('.chat-bubble-me')].some((b) => b.textContent.includes('any time before six'))", "the sent text");
      ok(true, "a text typed here is sent and shows in the conversation");
      await p.run('document.getElementById("checkAskFirst").click()');
      await wait(300);
      await m.run("document.getElementById('smsInput').focus()");
      await m.send("Input.insertText", { text: "Not yet." });
      await m.run("document.getElementById('btnSmsSend').click()");
      const asks = await m.run("!!document.querySelector('.jcp-sheet') || !(window.JCPhoneApp && JCPhoneApp.askFirst)");
      ok(asks && !(await m.run("[...document.querySelectorAll('.chat-bubble-me')].some((b) => b.textContent.includes('Not yet.'))")), "with \"Ask before\" switched on, Send asks first");
      await m.run("JCPhoneApp.closeCard && JCPhoneApp.closeCard(); 0");

      await m.run("(() => { const a = document.createElement('a'); a.href = '/mechanic-manager/shops/x/work-orders/1'; document.body.append(a); a.click() })()");
      await m.run("(() => { location.href = 'https://example.com/elsewhere' })()");
      await wait(700);
      ok(app.said(/\[opened\] \S+\/browser\/open#to=\/mechanic-manager\/shops\/x\/work-orders\/1&m=jc-/) && app.said(/\[opened\] https:\/\/example\.com\/elsewhere/) && (await m.run("!!window.JCPhoneApp")), "a work order opens in the browser, in its own tab; another site there too; Messages stay");

      await p.run('Shell.openMessages({ phone: "+19195550122" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Devon')", "Devon's chat");
      await m.until("/F-150/.test((document.querySelector('.jcp-car:not([hidden])') || {}).textContent)", "his car's line"); // the panel of the chat before is there for a moment
      await m.run("document.querySelector('.jcp-car').click()");
      await m.until("[...document.querySelectorAll('#convCards button')].some((b) => /Quote/.test(b.textContent))", "+ Quote");
      await m.run("[...document.querySelectorAll('#convCards button')].find((b) => /Quote/.test(b.textContent)).click()");
      await m.until("!!document.getElementById('nqConcern')", "the new quote");
      await wait(900); // its buttons are wired when their cars have come: a hand is slower than that
      await m.run("document.getElementById('nqConcern').value = 'Rear brake pads'; document.querySelector('[data-nq=\"go\"]').click()");
      for (let i = 0; i < 100 && !app.said(/open#to=\/mechanic-manager\/shops\/\w+\/quick-estimate\/[0-9a-f]{24}/); i++) await wait(100);
      ok(app.said(/open#to=\/mechanic-manager\/shops\/\w+\/quick-estimate\/[0-9a-f]{24}/) && !(await m.run("!!document.getElementById('nqConcern')")), "+ Quote: made from the chat, it opens in the browser at once", await m.run("(document.querySelector('[data-nq=\"msg\"]') || {}).textContent || 'the window is closed'"));
      await p.run('Shell.openMessages({ phone: "+19195550166" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Alexander') && !!document.querySelector('.jcp-pills:not([hidden])')", "a regular's chat");
      const foot = await m.run("(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { bar: innerHeight - r('.jcp-pills').top, box: innerHeight - r('#smsInput').bottom, list: r('#smsMessageList').height, name: r('.conv-row.is-active .conv-name').width } })()");
      ok(foot.bar < 140 && foot.box >= 0 && foot.list > 300 && foot.name > 100, "31 cars, closed channels, a person answering: one line over the typing box, the chat keeps its room", JSON.stringify(foot));
      await p.run('Shell.openMessages({ phone: "+19195550144" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Walter')", "back to Walter");

      await p.run("location.reload()");
      await p.until(online, "the phone's page again", 15000);
      await p.until(messagesAre("Signed in"), "Messages after it");
      ok((await m.run("document.getElementById('smsHeaderName').textContent")).includes("Walter"), "the phone's page starts again (it does at night): Messages stay as they were");
      for (const t of ["recents", "team", "group", "settings"]) await p.run(`PhoneApp.show("${t}")`);
      await p.until('document.querySelectorAll("#recentsList .row").length > 3 && document.querySelectorAll("#teamList .row").length > 1', "recents and the team");
      ok(true, "Recents, Team, Group, Settings open and fill");
      ok(!p.errors.length && !m.errors.length, "no errors in either page", [...p.errors, ...m.errors].slice(0, 3).join("\n        "));
    } finally { await app.stop(); }
  },

  async calendar(port) {
    const app = await launch({ port });
    const p = app.phone;
    try {
      await p.until(online, "online", 15000);
      await p.until(messagesAre("Signed in"), "Messages", 15000);
      await p.run('PhoneApp.show("calendar")');
      const c = await app.calendar();
      await c.until("document.visibilityState === 'visible' && document.querySelector('[data-booking-id]')", "the month with its booking", 12000);
      const fits = await c.run("({ w: document.documentElement.scrollWidth - innerWidth, nav: !!document.querySelector('nav.navbar') && getComputedStyle(document.querySelector('nav.navbar')).display, week: document.querySelector('.bk-cell').getBoundingClientRect().height })");
      ok(fits.w <= 0 && fits.nav === "none", "the Calendar tab: the shop's calendar, without the site around it, nothing sticks out", JSON.stringify(fits));

      await c.run("document.querySelector('[data-booking-id]').click()");
      await c.until("(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Confirmed'); return b && b.offsetParent })()", "the booking");
      await c.run("[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Confirmed' && x.offsetParent).click()");
      await c.until("fetch(location.pathname + '.json?from=2026-01-01&to=2027-12-31').then((r) => r.json()).then((d) => JSON.stringify(d).includes('confirmed'))", "the server has it");
      ok(true, "a booking opens, and Confirmed is kept");
      await c.run("document.querySelector('[data-convo-embed]').click()");
      await c.until("(() => { const f = document.querySelector('.cx-chat iframe'); return f && f.contentDocument && /Priya/.test(f.contentDocument.body.textContent) })()", "the conversation over it", 12000);
      ok(true, "Conversation on a booking opens the chat over the calendar");
      await c.run("document.querySelector('.cx-chat-x').click()");

      const made = await c.run("fetch(location.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ walkInFirstName: 'Wanda', walkInLastName: 'Walkin', walkInPhone: '919' + String(Date.now()).slice(-7), scheduledAt: new Date(Date.now() + 3 * 864e5).toISOString(), durationMinutes: 60, reason: 'Check ' + Date.now() }) }).then((r) => r.json())");
      const id = made && made.booking && made.booking._id;
      ok(!!made.ok && !!id, "a new booking is taken", JSON.stringify(made).slice(0, 200));
      ok(await c.run(`fetch(location.pathname + '/${id}', { method: 'DELETE', headers: { Accept: 'application/json' } }).then((r) => r.ok)`), "…and can be deleted, as on the computer");

      await p.run('__preview.ring({ from: "+19195550111" })');
      ok((await p.run(seen("callBarAnswer"))) && (await p.run(text("callBarName"))) === "Maria Lopez", "a call rings in a bar over the calendar");
      await p.run(press("callBarDecline"));

      await c.run("(() => { const a = document.createElement('a'); a.href = location.pathname.replace(/bookings$/, 'phone#messages/p/9195550122'); document.body.append(a); a.click() })()");
      const m = await app.messages();
      await p.until('document.body.dataset.view !== "calendar"', "away from the calendar");
      await m.until("document.visibilityState === 'visible' && document.getElementById('smsHeaderName').textContent.includes('Devon')", "Devon's chat");
      ok(true, "a link to a conversation leads to Messages, in the app");
      await p.run('Shell.openMessages({ phone: "+19195550133" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Priya') && [...document.querySelectorAll('a[href*=\"/bookings\"]')].some((a) => a.offsetParent)", "her booking in the chat");
      await m.run("[...document.querySelectorAll('a[href*=\"/bookings\"]')].find((a) => a.offsetParent).click()");
      await p.until('document.body.dataset.view === "calendar"', "the calendar from the chat");
      await c.until("document.visibilityState === 'visible'", "in front");
      ok(!app.said(/\[opened\] \S*bookings/), "the calendar button in a chat opens it in the app, not in the browser");
      ok(!p.errors.length && !c.errors.length, "no errors in either page", [...p.errors, ...c.errors].slice(0, 3).join("\n        "));
    } finally { await app.stop(); }
  },

  async signin(port) {
    const shop = await door(require("./preview/drive").SERVER, port + 1000);
    const app = await launch({ port, env: { PREVIEW_SIGNED_OUT: "1" }, server: shop.url });
    const p = app.phone;
    const opens = () => (app.words.join("").match(/\[opened\] \S+browser\/connect/g) || []).length;
    const as = async (page, who) => { await page.until(`!!document.querySelector('form[action$="/${who}"]')`, "the sign-in page"); await page.run(`document.querySelector('form[action$="/${who}"]').submit()`); };
    const asks = `${seen("btnSignIn")}`;
    try {
      await p.until(online, "online", 15000);
      await p.until(asks, "the question");
      ok(!(await p.run('!!document.querySelector("input[type=password]")')) && (await p.run(messagesAre("Not signed in"))), "nobody signed in: the window asks for the browser, and has no password field of its own");
      ok(await p.run('!document.getElementById("btnDial").disabled') && (await p.run(online)), "…the phone works all the same");
      await p.run(press("btnSignIn"));
      let tab = await app.browser("/login");
      ok((await p.run(text("btnSignIn"))) === "Open it again", "the browser opens on the ordinary sign-in; the window waits for it");

      await as(tab, "mike");
      await tab.until("/doesn.t open that shop/.test(document.body.textContent) && !document.getElementById('other').hidden", "the refusal");
      ok(await p.run(asks), "a mechanic: told in the browser that this account doesn't open it; the app stays shut");
      await tab.run("document.querySelector('#other button').click()");
      await as(tab, "rita");
      await p.until(messagesAre("Signed in as Rita"), "signed in", 12000);
      ok(true, "somebody else signs in there, the front desk: the app goes on by itself, under her name");
      await tab.until("location.pathname === '/' && /Signed in as/.test(document.body.textContent)", "JobCount in the tab");
      ok(true, "…and the browser is left on JobCount, signed in");
      const m = await app.messages();
      await m.until("window.JCPhoneApp && document.querySelector('.conv-row')", "the chats");
      ok((await m.run("fetch(location.pathname.replace(/phone$/, 'settings')).then((r) => r.status)")) === 403, "the app's sign-in opens Messages and the calendar, not the shop's other pages");

      shop.shut();
      await p.run("jobcountPhone.messages.reload()");
      await p.until(messagesAre("Did not open"), "no server");
      ok((await p.run(text("messagesReason"))).includes("Couldn't reach"), "no answer from the server: said in words");
      await shop.open();
      await p.until(messagesAre("Signed in as Rita"), "back by itself", 12000);
      ok(true, "the server is back: Messages open by themselves, still signed in");

      await tab.run("location.href = '/logout'");
      await tab.until("location.pathname === '/login'", "signed out there");
      await wait(10500); // the site remembers a sign-in for ten seconds
      await (await app.messages()).run("fetch(location.pathname.replace(/phone$/, 'phone/queue')).then(() => 0)").catch(() => {});
      await p.until(asks, "the question again", 8000);
      ok((await p.run(text("signInReason"))).includes("has ended"), "signed out in the browser: the app closes Messages and asks again");
      await as(tab, "rita");
      await tab.until("location.pathname === '/'", "signed in there again");
      const before = opens();
      await p.run(press("btnSignIn"));
      await p.until(messagesAre("Signed in as Rita"), "one press", 12000);
      ok(opens() === before + 1, "signed in there already: one press, and Messages are back");

      await p.run("window.confirm = () => true");
      await p.run(press("btnMessagesAccount"));
      await p.until(asks, "signed out here");
      ok(await tab.run("fetch('/').then((r) => r.text()).then((t) => /Signed in as/.test(t))"), "Sign out in the app: the browser stays signed in");

      await p.run(press("btnPhoneOnly")); // the window was moved: it has a place to keep
      await wait(900);
      await p.run(press("btnUnpair"));
      await p.until('document.body.dataset.screen === "pairing"', "unpaired");
      const cfg = JSON.parse(fs.readFileSync(path.join(app.data, "phone-config.json"), "utf8"));
      ok(!cfg.deviceTokenEncrypted && !cfg.shopId && !cfg.messagesPerson && !!cfg.windowBounds, "unpaired: the shop is gone from this PC, the window keeps its place", Object.keys(cfg).join());
      ok(!(await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).some((t) => /\/phone\?app=1/.test(t.url)), "and its Messages are closed");
      ok(!p.errors.length, "no errors in the phone's page", p.errors.slice(0, 3).join("\n        "));
    } finally { await app.stop(); shop.shut(); }
  },

  async window(port) {
    // A PC that comes from 1.1.0: only a position is saved, here on a monitor that is not there any more.
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "jobcount-phone-check-"));
    const file = path.join(data, "phone-config.json");
    const saved = () => JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify({ windowPos: { x: 9000, y: -4000 }, prefs: { ringerVolume: 0.35, ringtoneId: "marimba" } }));
    const app = await launch({ port, data });
    const p = app.phone;
    const size = () => p.run("({ w: innerWidth, h: innerHeight, x: screenX, y: screenY, W: outerWidth, sw: screen.availWidth, sh: screen.availHeight, left: screen.availLeft, top: screen.availTop })");
    try {
      await p.until(online, "online", 15000);
      const s = await size();
      ok(s.w > 980 && s.x >= s.left - 9 && s.y >= s.top - 1 && s.x + s.W <= s.left + s.sw + 9, "after the update the window opens wide, on a screen that is there", JSON.stringify(s));
      ok(saved().prefs.ringerVolume === 0.35 && saved().prefs.ringtoneId === "marimba", "the ringer's settings came along");
      ok((await p.run(seen("phonePane"))) && (await p.run(seen("messagesPane"))), "phone and Messages side by side");

      await p.run(press("btnPhoneOnly"));
      await p.until("innerWidth < 500", "the small window");
      ok((await p.run(seen("phonePane"))) && !(await p.run(seen("messagesPane"))) && (await p.run('document.getElementById("rail").getBoundingClientRect().top > innerHeight - 90')), "Phone only: a small window, the tabs at the bottom");
      ok(await p.run('[...document.querySelectorAll(".tab-btn")].every((b) => b.scrollWidth <= b.clientWidth + 1)'), "every tab's name fits");
      await p.run('Shell.openMessages({ phone: "+19195550111" })');
      await p.until('document.body.dataset.view === "messages"', "the Messages tab");
      const m = await app.messages();
      await m.until("innerWidth < 500 && document.visibilityState === 'visible' && document.getElementById('smsHeaderName').textContent.includes('Maria')", "her chat over the small window");
      ok(await m.run("(() => { const r = document.querySelector('.fleet-win[data-channel=sms]').getBoundingClientRect(); return r.left <= 0 && r.width >= innerWidth - 1 })()"), "a conversation takes the whole small window");
      await p.run('__preview.ring({ from: "+19195550122" })');
      ok((await p.run(seen("callBarAnswer"))) && (await p.run('document.getElementById("callBar").scrollWidth <= innerWidth')), "a call rings in a bar over it, both buttons in reach");
      await p.run(press("callBarOpen"));
      ok((await p.run('document.body.dataset.view')) === "keypad" && (await p.run(seen("btnAnswer"))), "a press on the name shows the phone");
      await p.run(press("btnAnswer"));
      await p.until(`${state} === "in-call"`, "on the line");
      const end = await p.run('(() => { const r = document.getElementById("btnHangup").getBoundingClientRect(); return { b: r.bottom, h: innerHeight } })()');
      ok(end.b <= end.h, "End call is on the screen without scrolling", JSON.stringify(end));
      await p.run(press("btnHangup"));
      await p.run(press("btnPhoneOnly"));
      await p.until("innerWidth > 980", "wide again");
      await wait(700);
      ok(saved().windowBounds.width > 980, "wide again, and remembered");
      ok(!p.errors.length, "no errors in the phone's page", p.errors.slice(0, 3).join("\n        "));
    } finally { await app.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  },
};

const only = process.argv[2];
(async () => {
  if (only) {
    if (!PARTS[only]) throw new Error("There is no part " + only + ". Parts: " + Object.keys(PARTS).join(", "));
    await PARTS[only](Number(process.argv[3]) || 9361 + Object.keys(PARTS).indexOf(only));
    process.exit(bad ? 1 : 0);
  }
  // The demo shop once, then every part in a process and an app of its own.
  const began = Date.now();
  await require("./preview/show").demoShop();
  const jobs = [...Object.keys(PARTS).map((n) => [n, ["scripts/checkApp.js", n]]), ["status pill", ["scripts/verifyStatusPill.js"]]];
  const done = await Promise.all(jobs.map(([name, args]) => new Promise((r) => {
    const c = spawn(process.execPath, args, { cwd: path.join(__dirname, "..") });
    let out = "";
    for (const s of [c.stdout, c.stderr]) s.on("data", (b) => (out += b));
    const t = setTimeout(() => { out += "\n  FAIL  took longer than 90 s"; c.kill(); }, 90000);
    c.on("exit", (code) => { clearTimeout(t); r({ name, code, out }); });
  })));
  let pass = 0, fail = 0;
  for (const d of done) {
    console.log(`\n── ${d.name} ──\n${d.out.trimEnd()}`);
    const f = (d.out.match(/^\s*FAIL /gm) || []).length;
    pass += (d.out.match(/^\s*PASS /gm) || []).length;
    fail += f || (d.code ? 1 : 0);
  }
  console.log(`\n${pass} passed, ${fail} failed, ${Math.round((Date.now() - began) / 1000)} s`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("  FAIL  " + e.message); process.exit(1); });
