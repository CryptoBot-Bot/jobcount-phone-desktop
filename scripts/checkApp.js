#!/usr/bin/env node
// scripts/checkApp.js
//
//   npm run check                    every part, at the same time (about half a minute)
//   node scripts/checkApp.js calls   one part: calls | messages | calendar | signin | window | update | sound | channels | team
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
      await p.run('PhoneApp.show("calendar")');
      await p.until(seen("callBar"), "the call's bar");
      ok((await p.run(text("callBarName"))) === "Maria Lopez" && (await p.run(seen("callBarEnd"))) && !(await p.run(seen("callBarAnswer"))), "the calendar over the whole window: the call stays in a bar on top");
      ok(/on the line/.test((await p.run("jobcountPhone.installUpdateNow({})")).error || ""), "an update is refused while somebody is on the line");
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
      const plays = (n) => `Sound.nowPlaying() === ${JSON.stringify(n)}`, label = text("callLabel");
      ok((await p.run(label)) === "Connecting" && (await p.until(plays("connecting"), "the connecting sound", 1000)), "at once it says Connecting, and is heard");
      await p.until(`${label} === "Ringing"`, "ringing");
      ok((await p.run(plays(""))) && (await p.run('document.getElementById("callTimer").hidden && document.getElementById("btnHold").disabled')), "their phone rings: our sound gives way to the ringing, no clock yet, nothing to hold");
      await p.until(`${label} === "They picked up"`, "picked up");
      ok((await p.until(plays("notice"), "the notice", 2000)) && /hearing/.test(await p.run(text("callMeta"))), "they picked up: we hear the notice they hear, and read so");
      const t0 = Date.now();
      await p.until(`${state} === "in-call"`, "answered");
      ok(Date.now() - t0 > 2000 && (await p.run(plays(""))) && /^0?0:0[01]$/.test(await p.run(text("callTimer"))), "the notice over: on the line, and the clock starts", `${Date.now() - t0} ms, ${await p.run(text("callTimer"))}`);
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

      await p.run('PhoneApp.dial("+19195550111"); document.getElementById("btnHangup").click()');
      await wait(400);
      ok((await p.run(state)) === "idle" && (await p.run("Sound.nowPlaying()")) === "" && (await p.run(`${last}.done.includes("disconnect")`)), "Hang up before Twilio took the call: silence, and nobody is called");
      await p.run('__preview.untold = true; PhoneApp.dial("+19195550111")');
      await p.until(`${state} === "in-call"`, "an older server", 20000);
      ok((await p.run("Sound.nowPlaying()")) === "", "a server that tells nothing: the call still gets to On the line, and our sound stops");
      await p.run(press("btnHangup"));
      ok(!p.errors.length, "no errors in the phone's page", p.errors.slice(0, 3).join("\n        "));
    } finally { await app.stop(); }
  },

  async messages(port) {
    const app = await launch({ port, args: ["--use-fake-device-for-media-stream"] });
    const p = app.phone;
    try {
      await p.until(online, "online", 15000);
      await p.until(messagesAre("Signed in"), "Messages");
      const m = await app.messages();
      await m.until("document.querySelectorAll('.conv-row').length >= 4", "the list of chats");
      ok(await m.run("typeof window.jobcountPhone === 'undefined' && typeof window.require === 'undefined' && Object.keys(window.ReactNativeWebView).join() === 'postMessage'"), "the page has one function of the app, and nothing else");
      const camera = await m.run("navigator.mediaDevices.getUserMedia({ audio: true, video: true }).then((s) => { const k = s.getTracks().map((t) => t.kind).sort().join(); s.getTracks().forEach((t) => t.stop()); return k }, (e) => e.name)");
      ok(camera === "audio,video", "a video for a customer: the shop's page may use the camera with the microphone (Chromium's pretended ones here)", camera);
      ok((await m.run("getComputedStyle(document.querySelector('.conv-row .conv-name')).fontFamily")).includes("Barlow Condensed"), "the page wears the app's look");
      const unread = () => p.run(`+(${text("badgePhone")} || 0)`);
      await p.until(`${text("badgePhone")} !== "" && ${seen("badgePhone")}`, "the unread count");
      ok((await p.run('[...document.querySelectorAll(".tab-btn")].filter((b) => b.offsetParent).map((b) => b.dataset.tab).join()')) === "keypad,calendar,recents,contacts,team,group,settings" && (await p.run(text("paneTitle"))) === "Phone", "one tab for the phone and Messages: Phone");
      const before = await unread();
      ok(before === (await m.run("+document.getElementById('messagesUnreadBadge').textContent")), "unread on the tab = unread on the page: " + before);

      await p.run('PhoneApp.show("contacts")');
      await p.until('document.querySelectorAll("#contactsList .row").length >= 4', "contacts");
      await p.run('[...document.querySelectorAll("#contactsList .row")].find((r) => /Walter/.test(r.textContent)).querySelector("[data-do=text]").click()');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Walter')", "Walter's chat");
      ok(true, "the message button beside a customer opens their conversation");
      const side = await m.run("(() => { const w = document.querySelector('.fleet-win[data-channel=sms]').getBoundingClientRect(), l = document.querySelector('.sb-msg-side').getBoundingClientRect(); return { list: l.left, chat: w.right, left: w.left, right: innerWidth - l.right, top: w.top, bottom: innerHeight - w.bottom } })()");
      ok(Math.abs(side.list - side.chat) <= 1 && [side.left, side.right, side.top, side.bottom].every((v) => Math.abs(v) < 1), "the conversation in the middle, the people at the right, edge to edge", JSON.stringify(side));

      const rows = await m.run("(() => [...document.querySelectorAll('.conv-row :is(.conv-yelp-pill,.conv-ai-pill)')].map((s) => { const i = s.querySelector('.bi'), r = s.getBoundingClientRect(); return { is: s.title.slice(0, 24), seen: i ? getComputedStyle(i, '::before').content !== 'none' && i.getBoundingClientRect().width > 6 : parseFloat(getComputedStyle(s).fontSize) > 8, w: r.width } }))()");
      ok(rows.length >= 4 && rows.every((r) => r.seen) && rows.some((r) => /No customer/.test(r.is)) && rows.some((r) => /Yelp/.test(r.is)), "the small signs beside a name: Yelp, no profile, Instagram: none is an empty square", JSON.stringify(rows));
      const { SERVER } = require("./preview/drive");
      // Unread with a to-do: the to-do once pushed the count to another line, where it was looked for by eye.
      await fetch(`${SERVER}/__sandbox/text-in?who=5&body=${encodeURIComponent("Unread " + port)}`, { method: "POST" });
      await m.until("!!document.querySelector('.conv-row[data-customer-id].unread[data-name^=Cam]')", "Cam unread", 12000);
      await fetch(`${SERVER}/__sandbox/todo?who=5&late=1`, { method: "POST" });
      await m.until("!!document.querySelector('.conv-row.unread.has-todos[data-name^=Cam] .conv-todos')", "Cam's to-do in the list", 20000);
      const bubbles = await m.run("[...document.querySelectorAll('.conv-row.unread')].filter((r) => r.offsetParent).map((r) => { const q = (s) => r.querySelector(s) && r.querySelector(s).getBoundingClientRect(), b = q('.conv-unread-badge'), a = q('.conv-avatar'), t = q('.conv-todos'), p = q('.conv-preview'), n = q('.conv-name'); return { who: r.dataset.name, dx: Math.round(b.right - a.right), dy: Math.round(b.top - a.top), clear: b.right <= n.left, words: Math.round(p.width), below: !t || t.top >= p.bottom - 1, todo: !!t, red: getComputedStyle(r.querySelector('.conv-unread-badge')).backgroundColor } })");
      ok(bubbles.length >= 2 && bubbles.some((b) => b.todo) && bubbles.some((b) => !b.todo) && bubbles.every((b) => b.dx > 0 && b.dx <= 14 && b.dy < 0 && b.dy >= -14 && b.clear && b.below && b.words > 80 && b.red === "rgb(227, 18, 45)"), "unread: a red bubble on the corner of the picture in every row, a to-do on its own line under the words", JSON.stringify(bubbles));
      if (process.env.CHECK_PICTURE) await app.picture(process.env.CHECK_PICTURE);
      const list = () => m.run("document.querySelector('.sb-msg-side').getBoundingClientRect().width");
      const whole = await p.run("innerWidth"), quarter = await list();
      ok(Math.abs(quarter - Math.max(300, whole / 4)) < 6, `the people take a quarter of the window: ${Math.round(quarter)} of ${whole}`);
      const edge = await m.run("(() => { const r = document.getElementById('jcEdge').getBoundingClientRect(); return { x: r.x + r.width / 2, y: 300 } })()");
      const mouse = (type, x) => m.send("Input.dispatchMouseEvent", { type, x, y: edge.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
      await mouse("mousePressed", edge.x); await mouse("mouseMoved", edge.x - 25); await mouse("mouseMoved", edge.x - 50); await mouse("mouseReleased", edge.x - 50);
      const wider = await list();
      await wait(200);
      ok(wider - quarter > 35 && (await p.run("jobcountPhone.getPrefs().then((x) => x.listShare)")) > 0.25, `its edge dragged: ${Math.round(wider)}, and it is kept`);
      ok((await m.run("(() => { const c = document.querySelector('.fleet-win[data-channel=sms]').getBoundingClientRect(), l = document.querySelector('.sb-msg-side').getBoundingClientRect(); return Math.abs(c.right - l.left) })()")) < 1.5, "…the conversation gives it the room");
      await m.run("document.getElementById('jcEdge').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
      ok(Math.abs((await list()) - quarter) < 1, "pressed twice: as it was");

      await p.run('console.log("[front] 0")');
      await wait(200);
      ok((await m.run("document.hasFocus()")) === false, "another window in front: nobody is looking, texts stay unread");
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
      await wait(1500); // the setting is written and handed to the page; ten apps at once are slow
      await m.run("document.getElementById('smsInput').focus()");
      await m.send("Input.insertText", { text: "Not yet." });
      await m.run("document.getElementById('btnSmsSend').click()");
      await wait(400);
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
      // A long conversation once squeezed the customer's panel to a strip nobody could read or scroll.
      await m.run("(() => { const l = document.getElementById('smsMessageList'), d = document.createElement('div'); d.id = 'longChat'; d.style.cssText = 'flex:0 0 auto;height:9000px'; l.append(d) })()");
      const card = await m.run("(() => { const c = document.getElementById('convCards'), r = (s) => document.querySelector(s).getBoundingClientRect(); return { panel: c.clientHeight, whole: c.scrollHeight, chat: r('#smsMessageList').height, box: innerHeight - r('#smsInput').bottom } })()");
      ok(card.panel >= Math.min(card.whole, 180) && card.chat >= 60 && card.box >= 0, "a long conversation leaves the customer and their cars their height, and the typing box its place", JSON.stringify(card));
      await m.run("document.getElementById('longChat').remove()");
      const head = await m.run("(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { fromName: r('.fw-call').left - r('.fleet-win-titlewrap').right, toZoom: r('.fleet-win-zoom').left - r('.fw-call').right, says: getComputedStyle(document.querySelector('.fw-call'), '::after').content, robot: document.querySelector('#aiRobot') ? r('#aiRobot').bottom : 0 } })()");
      ok(head.fromName < 30 && head.toZoom >= 14 && head.says.includes("Call") && head.robot < 79, "Call stands beside the name, in words, away from the zoom", JSON.stringify(head));
      await m.run("[...document.querySelectorAll('#convCards button')].find((b) => /Quote/.test(b.textContent)).click()");
      await m.until("!!document.getElementById('nqConcern')", "the new quote");
      await wait(900); // its buttons are wired when their cars have come: a hand is slower than that
      await m.run("document.getElementById('nqConcern').value = 'Rear brake pads'; document.querySelector('[data-nq=\"go\"]').click()");
      for (let i = 0; i < 100 && !app.said(/open#to=\/mechanic-manager\/shops\/\w+\/quick-estimate\/[0-9a-f]{24}/); i++) await wait(100);
      ok(app.said(/open#to=\/mechanic-manager\/shops\/\w+\/quick-estimate\/[0-9a-f]{24}/) && !(await m.run("!!document.getElementById('nqConcern')")), "+ Quote: made from the chat, it opens in the browser at once", await m.run("(document.querySelector('[data-nq=\"msg\"]') || {}).textContent || 'the window is closed'"));
      await p.run('Shell.openMessages({ phone: "+19195550166" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Alexander') && !!document.querySelector('.jcp-pills:not([hidden])')", "a regular's chat");
      const foot = await m.run("(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { bar: innerHeight - r('.jcp-pills').top, box: innerHeight - r('#smsInput').bottom, list: r('#smsMessageList').height, name: r('.conv-row.is-active .conv-name').width } })()");
      // 140 up to 2026-12-27; since then "Translate to / Send in English" has a line of its own there (jobcount b66df08e)
      ok(foot.bar < 190 && foot.box >= 0 && foot.list > 300 && foot.name > 100, "31 cars, closed channels, a person answering: one line over the typing box, the chat keeps its room", JSON.stringify(foot));
      // The same chat with the site's own rule for it taken out: the app holds the typing box by itself.
      const held = await m.run("(() => { for (const c of document.styleSheets) { let r; try { r = c.cssRules } catch { continue } for (let i = r.length - 1; i >= 0; i--) if (/jc-phone-app:not\\(.jc-phone-hand\\).*border-top/.test(r[i].selectorText || '')) c.deleteRule(i) } const l = document.getElementById('smsMessageList'), d = document.createElement('div'); d.style.cssText = 'flex:0 0 auto;height:9000px'; l.append(d); const box = innerHeight - document.getElementById('smsInput').getBoundingClientRect().bottom; d.remove(); return box })()");
      ok(held >= 0, "a long chat with a line of buttons over the typing box: the box stays in the window", String(held));
      // AI polish and "Write it for me" in a long chat: a strip was left of them (owner, 2026-12-26). The assistant's answer is played.
      await m.run("(() => { const l = document.getElementById('smsMessageList'), d = document.createElement('div'); d.id = 'longChat'; d.style.cssText = 'flex:0 0 auto;height:9000px'; l.append(d); const f = window.fetch; window.fetch = function (u) { return /polish-text/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ ok: true, polished: 'The polished words. '.repeat(18).trim() }), { headers: { 'Content-Type': 'application/json' } })) : f.apply(this, arguments) }; setComposerText('the words as typed '.repeat(18).trim()); document.getElementById('btnSmsPolish').click() })()");
      await m.until("/polished words/.test(document.getElementById('voicePolishPolished').textContent)", "the polished words");
      const two = await m.run("(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), o = document.querySelector('.voice-polish-options'); return { words: r('#voicePolishPolished').height, seen: o.clientHeight, whole: o.scrollHeight, use: innerHeight - r('#voicePolishUsePolished').bottom, raw: innerHeight - r('#voicePolishUseRaw').bottom } })()");
      ok(two.words > 40 && two.seen >= Math.min(two.whole - 1, 180) && two.use >= 0 && two.raw >= 0, "AI polish in a long chat: both versions can be read, their buttons are in sight", JSON.stringify(two));
      await m.run("document.getElementById('voicePolishUsePolished').click()");
      ok(await m.run("/^The polished words/.test(document.getElementById('smsInput').value) && document.getElementById('smsInput').clientHeight > 40 && !document.getElementById('voicePolishPreview').offsetParent"), "Use polished: the words are in the typing box, the panel is gone");
      await m.run("setComposerText(''); document.getElementById('btnSmsAiWrite').click()");
      const told = await m.run("(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), w = document.getElementById('aiWritePanel'); return { box: r('#aiWriteSaid').height, cut: w.scrollHeight - w.clientHeight, go: r('#smsInput').top - r('#aiWriteGo').bottom, foot: innerHeight - r('#smsInput').bottom } })()");
      ok(told.box >= 80 && told.cut <= 1 && told.go >= 0 && told.foot >= 0, "Write it for me in a long chat: whole, with room to write", JSON.stringify(told));
      await m.run("document.getElementById('aiWriteClose').click(); document.getElementById('longChat').remove(); setComposerText('Once more.'); document.getElementById('btnSmsPolish').click()");
      await p.run('Shell.openMessages({ phone: "+19195550144" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Walter')", "back to Walter");
      ok(!(await m.run("!!document.getElementById('voicePolishPreview').offsetParent")), "another conversation: the versions written for the one before are not offered");

      // The site has a newer page: the app takes it by itself, on the same conversation, but never over words being typed.
      await m.run("(() => { const f = window.fetch, n = Date.now; window.fetch = function (u) { return /page-version/.test(String(u)) ? Promise.resolve(new Response('{\"ok\":true,\"version\":\"newer\"}')) : f.apply(this, arguments) }; Date.now = () => n() + 4e5; window.__oldPage = true; document.getElementById('smsInput').value = 'Being typed' })()");
      await m.run("JCPhoneApp.freshen()");
      await wait(600);
      ok(await m.run("window.__oldPage === true && document.getElementById('smsInput').value === 'Being typed'"), "a newer page on the site: not while something is typed");
      await m.run("document.getElementById('smsInput').value = ''; JCPhoneApp.freshen(); 0").catch(() => {});
      await m.until("!window.__oldPage && window.JCPhoneApp && document.getElementById('smsHeaderName').textContent.includes('Walter') && document.querySelector('.conv-row')", "the page loaded again", 15000);
      ok(true, "…then it is taken by itself, and the conversation stays open");
      await wait(5200);
      await m.run("window.JCPhoneApp.go = () => {}; window.__oldPage = true; 0"); // the page is on its way out: it hears nothing
      await p.run('Shell.openMessages({ phone: "+19195550122" })');
      await m.run("location.reload()").catch(() => {});
      await m.until("!window.__oldPage && document.getElementById('smsHeaderName').textContent.includes('Devon')", "Devon's chat after the page loaded again", 15000);
      ok(true, "a conversation asked for while the page loads again opens after it");
      await p.run('Shell.openMessages({ phone: "+19195550144" })');
      await m.until("document.getElementById('smsHeaderName').textContent.includes('Walter')", "Walter again");

      await m.run("document.getElementById('smsInput').value = 'Half a sentence'");
      await p.run("jobcountPhone.installUpdateNow({ view: 'recents' })"); // nothing is downloaded: it only writes down where we are
      const left = JSON.parse(fs.readFileSync(path.join(app.data, "phone-config.json"), "utf8")).resume || {};
      ok(left.view === "recents" && /9195550144|\/c\/[a-f0-9]{24}$/.test(left.hash) && left.unsent === "Half a sentence", "before an update the app writes down its tab, the conversation and what is typed there", JSON.stringify(left));
      await m.run("document.getElementById('smsInput').value = ''");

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
      // The cards of 2026-12-27: what stands on a booking and under a name in the list, and their small windows. (A demo
      // shop started before them has none: stop it, and the check starts a new one.)
      if (await c.run("fetch(location.pathname.replace(/bookings$/, 'messages/jobs.json')).then((r) => r.ok)")) {
        const box = "(() => { const b = document.querySelector('.ba'); if (!b || b.querySelector('.ba-wait')) return null; const r = b.getBoundingClientRect(); return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, words: b.innerText } })()";
        await c.run("document.querySelector('.bc [data-bk-act=status]').click()");
        const onCard = await c.until(box, "the small window of a card");
        ok(onCard.inside && /Cancel booking/.test(onCard.words), "a card of the calendar: its small window opens whole", JSON.stringify(onCard));
        await c.run("JcBookAct.close()");
        await p.run('Shell.openMessages({ phone: "+19195550133" })');
        await m.until("document.querySelector('.conv-jobs a.is-q') && document.querySelector('.conv-jobs [data-bk-act=status]')", "the booking and the quote under the names", 15000);
        const wide = await m.run("[...document.querySelectorAll('.conv-row')].filter((r) => r.querySelector('.conv-jobs') && r.scrollWidth > r.clientWidth).length");
        ok(wide === 0, "the list: the booking, the quote and the work order stand under the name, inside the row");
        const before = await m.run("document.getElementById('smsHeaderName').textContent");
        await m.run("document.querySelector('.conv-jobs a.is-q').click()");
        await wait(600);
        ok(app.said(/\[opened\] \S*quick-estimate/) && before === (await m.run("document.getElementById('smsHeaderName').textContent")), "a quote pressed there opens in the browser, the open chat stays");
      }
      // Left open overnight (Dmytro, 2026-12-27: it stayed on yesterday until the app was started again): the page's clock
      // goes 40 days forward, and the calendar follows at the next look. A booking left open goes first, a chat may stay.
      await p.run('PhoneApp.show("calendar")');
      await c.run("document.querySelector('[data-convo-embed]').click()");
      await c.until("document.querySelector('.cx-chat:not([hidden])')", "a chat over the calendar");
      await c.run("document.getElementById('bkModalBackdrop').dispatchEvent(new MouseEvent('click'))");
      const on = await c.run(`(() => {
        const R = Date, off = 40 * 864e5;
        window.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + off); } static now() { return R.now() + off; } };
        window.dispatchEvent(new Event("focus"));
        const d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      })()`);
      await c.until(`document.querySelector('.bk-cell.is-today:not(.is-other-month)')?.dataset.day === "${on}"`, "the calendar on the new day");
      ok(true, "left open into another day, the calendar moves to it by itself");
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
      await m.until("innerWidth < 500 && document.visibilityState === 'visible' && document.getElementById('smsHeaderName').textContent.includes('Maria')", "her chat over the small window", 20000); // ten apps start at once: its page may still be loading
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
      await p.run('PhoneApp.show("messages")');
      await p.run("jobcountPhone.setPhoneOnly(false)");
      await p.until("innerWidth > 980", "wide again");
      await p.until(`document.body.dataset.view === "keypad" && ${seen("phonePane")} && ${seen("messagesPane")}`, "both halves");
      ok(true, "made wide on the Messages tab: the phone and Messages side by side, on the Phone tab");
      await wait(700);
      ok(saved().windowBounds.width > 980, "wide again, and remembered");
      ok(!p.errors.length, "no errors in the phone's page", p.errors.slice(0, 3).join("\n        "));
    } finally { await app.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  },
};

// The start after an update, played: the older version wrote down where it was left.
PARTS.update = async (port) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "jobcount-phone-check-"));
  const file = path.join(data, "phone-config.json");
  let app = await launch({ port, data });
  try {
    await app.phone.until(messagesAre("Signed in"), "Messages", 15000);
    await app.stop();
    const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify({ ...cfg, resume: { at: Date.now(), from: "1.0.0", view: "contacts", hash: "#messages/p/9195550133", unsent: "Friday at nine works" } }));
    app = await launch({ port: port + 100, data });
    const p = app.phone;
    await p.until('document.body.dataset.view === "contacts" && document.body.dataset.screen === "phone"', "the tab that was open", 15000);
    ok(/^Updated to \d/.test(await p.until('(document.getElementById("toastStack").textContent.match(/Updated to [\\d.]+/) || [])[0]', "the words")), "after an update: the tab that was open, and it says which version this is");
    const m = await app.messages();
    await m.until("window.JCPhoneApp && document.getElementById('smsHeaderName').textContent.includes('Priya')", "her conversation", 12000);
    await m.until("document.getElementById('smsInput').value === 'Friday at nine works'", "the unsent text");
    ok(true, "…the conversation that was open, with the text that was not sent yet");
    ok(!JSON.parse(fs.readFileSync(file, "utf8")).resume, "…and it is forgotten: the next start is an ordinary one");
    ok(!p.errors.length && !m.errors.length, "no errors in either page", [...p.errors, ...m.errors].slice(0, 3).join("\n        "));
  } finally { await app.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
};

// Sound, with Chromium's own pretended microphones and speakers: nothing is heard, no real microphone is opened. The
// voice is a file of known loudness; what Twilio's own library would send is measured behind it.
PARTS.sound = async (port) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jobcount-phone-sound-")), file = path.join(dir, "voice.wav");
  fs.writeFileSync(file, voice(-20));
  const app = await launch({ port, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=" + file.replace(/\\/g, "/")] });
  const p = app.phone;
  const pick = (id, i) => p.run(`(() => { const s = document.getElementById("${id}"); s.selectedIndex = ${i}; s.dispatchEvent(new Event("change")); return s.value })()`);
  const slide = (id, v) => p.run(`(() => { const s = document.getElementById("${id}"); s.value = ${v}; s.dispatchEvent(new Event("input")) })()`);
  const prefs = () => p.run("jobcountPhone.getPrefs()");
  try {
    await p.until(online, "online", 15000);
    await p.run('PhoneApp.show("settings")');
    const rows = await p.run('["selectSpeaker","selectMicrophone","selectRinger"].map((i) => [...document.getElementById(i).options].map((o) => o.text))');
    ok(rows.every((r) => r.length >= 3 && /^As Windows/.test(r[0]) && !r.some((t) => /^(Default|Communications) - /.test(t))), "speaker, microphone and ringer: each has its list, every device once", JSON.stringify(rows));

    // Twilio's real library beside the pretended calls: its microphone, its speakers.
    await p.run(`(async () => {
      const code = await (await fetch("../../node_modules/@twilio/voice-sdk/dist/twilio.min.js")).text().catch(() => "");
      const box = {}; new Function("self", "window", "module", "exports", "define", code + ";return this").call(box, box, new Proxy(window, { get: (t, k) => { const v = k === "Twilio" ? box.Twilio : t[k]; return typeof v === "function" && !v.prototype ? v.bind(t) : v }, set: (t, k, v) => { box[k] = v; return true } }));
      window.__real = box.Twilio;
    })()`).catch(() => {});
    if (!(await p.run("!!(window.__real && window.__real.Device)"))) await p.run(`(() => { const s = document.createElement("iframe"); s.id = "twilio"; s.srcdoc = "<script src='" + new URL("../../node_modules/@twilio/voice-sdk/dist/twilio.min.js", location.href) + "'></" + "script>"; document.body.append(s); return new Promise((r) => { s.onload = () => { window.__real = s.contentWindow.Twilio; r() } }) })()`);
    await p.until("!!(window.__real && window.__real.Device)", "Twilio's library");
    await p.run(`(async () => {
      const part = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
      window.__line = new __real.Device(part({ typ: "JWT", alg: "none" }) + "." + part({ grants: { identity: "check", voice: { incoming: { allow: true } } }, exp: 4e9, iss: "SK0", sub: "AC0" }) + ".x", { logLevel: 5 });
      await Sound.attach(__line);
    })()`);
    const mic = await pick("selectMicrophone", 1);
    await p.until("__line.audio.inputDevice && __line.audio.inputDevice.deviceId === " + JSON.stringify(mic), "the chosen microphone");
    ok((await prefs()).micDeviceId === mic && (await p.run("__line.audio.inputStream !== __line.audio._selectedInputDeviceStream")), "the chosen microphone goes to Twilio through our level");
    // What goes in and what leaves this PC, over the same moments of the voice (its pauses left out), in decibels.
    const levels = (ms = 1600) => p.run(`(async () => {
      const c = window.__ear || (window.__ear = new AudioContext());
      const ear = (s) => { const a = c.createAnalyser(); a.fftSize = 4096; c.createMediaStreamSource(s).connect(a); return { a, w: new Float32Array(4096), sum: 0, n: 0, l: [] } };
      const all = [ear(__line.audio._selectedInputDeviceStream), ear(__line.audio.inputStream)];
      for (let i = 0; i < ${ms} / 40; i++) { await new Promise((r) => setTimeout(r, 40)); for (const e of all) { e.a.getFloatTimeDomainData(e.w); e.l.push(e.w.reduce((s, v) => s + v * v, 0) / 4096); } }
      const top = Math.max(...all[0].l), when = all[0].l.map((v) => v > top / 30);
      const mean = (l) => { const on = l.filter((_, i) => when[i]); return 10 * Math.log10(on.reduce((s, v) => s + v, 0) / on.length) };
      return { in: mean(all[0].l), out: mean(all[1].l) };
    })()`);
    const out = async () => (await levels()).out;
    const louder = async (v) => { await slide("micGainSlider", v); await wait(200); const l = await levels(); return l.out - l.in; };
    const by = [await louder(0.5), await louder(1), await louder(1.5)];
    ok(Math.abs(by[0] + 6) < 1 && Math.abs(by[1]) < 1 && by[2] > 1.5 && by[2] < 4, `the microphone's slider: 50% changes the voice by ${by[0].toFixed(1)} dB, 100% by ${by[1].toFixed(1)}, 150% by ${by[2].toFixed(1)}`);
    await slide("micGainSlider", 0.5);
    const other = await pick("selectMicrophone", 2);
    await p.until("__line.audio.inputDevice && __line.audio.inputDevice.deviceId === " + JSON.stringify(other), "the other microphone");
    const after = await louder(0.5);
    ok(Math.abs(after + 6) < 1, `another microphone, also in the middle of a call: the slider still holds (${after.toFixed(1)} dB at 50%)`);

    await p.until('getComputedStyle(document.getElementById("micMeter")).getPropertyValue("--level") > 0.2', "the bar", 6000);
    ok(true, "the bar in Settings shows the voice");
    await p.run(press("btnCheckMic"));
    await p.until('/^Set to \\d+%/.test(document.getElementById("micSays").textContent)', "Check and set", 20000);
    await wait(400);
    const set = await out();
    ok(Math.abs(set + 20) < 3.5, `Check and set: the voice leaves this PC at ${set.toFixed(1)} dB (aimed at -20), level ${await p.run(text("micGainValue"))}`);

    const spk = await pick("selectSpeaker", 2);
    await p.until("[...__line.audio.speakerDevices.get()].map((d) => d.deviceId).join() === " + JSON.stringify(spk), "the chosen speaker");
    await pick("selectSpeaker", 0);
    await p.until("[...__line.audio.speakerDevices.get()].map((d) => d.deviceId).join() === 'default'", "Windows' own speaker");
    ok((await prefs()).speakerDeviceId === "", "the customer's voice: the chosen speaker, and back to Windows' own");
    // a player as Twilio makes them: not in the page, its stream from a call
    await p.run('window.__theirs = new Audio(); __theirs.srcObject = __line.audio.inputStream; __theirs.play(); 0');
    await slide("speakerVolSliderInline", 0.4);
    ok((await p.run("__theirs.volume")) === 0.4 && (await p.run(text("speakerVolumeValue"))) === "40%", "their voice: the slider on the call and the one in Settings are one, and it is heard");
    await p.run('__theirs2 = new Audio(); __theirs2.srcObject = __line.audio.inputStream; __theirs2.play(); 0');
    ok((await p.run("__theirs2.volume")) === 0.4, "another headset during a call: the new player starts as loud as the last");

    ok((await p.run('[...document.querySelectorAll("#ringtoneList .tone")].map((t) => t.dataset.name).join()')) .startsWith("Desk phone,Marimba,Soviet telephone,Old rotary phone,Korobeiniki"), "the rings to choose from, the ones he likes first");
    ok(await p.run("Promise.all([...document.querySelectorAll('#ringtoneList .tone')].map((t) => new Promise((r) => { const a = new Audio('../../assets/ringtones/' + t.dataset.tone + '.wav'); a.oncanplaythrough = () => r(a.duration > 3 && a.duration < 6.5); a.onerror = () => r(false); }))).then((l) => l.length === 12 && l.every(Boolean))"), "…every one of them is there and can be played");
    await p.run("window.__bells = []; { const was = HTMLAudioElement.prototype.setSinkId; HTMLAudioElement.prototype.setSinkId = function (id) { __bells.push([this, id]); return was.call(this, id) } }");
    const ringer = await pick("selectRinger", 2);
    await slide("ringerVolumeSlider", 0.7);
    await p.run('document.querySelector(\'[data-tone="harp"] input\').click()');
    await p.until("__bells.length && !__bells[0][0].paused", "the ring to listen to");
    const bell = "__bells[0][0]";
    ok((await p.run(`${bell}.sinkId`)) === ringer && (await p.run(`${bell}.volume`)) === 0.7 && (await p.run(`${bell}.src.endsWith("harp.wav")`)), "choosing a ring plays it, in the ringer's speaker, as loud as it will ring");
    await p.run('__preview.ring({ from: "+19195550111" })');
    await p.run('PhoneApp.show("keypad")');
    await wait(9500);
    ok(await p.run(`!${bell}.paused && ${bell}.currentTime > 0 && ${bell}.loop`), "a call while listening: it rings on, past the end of the listening and on another tab");
    await p.run(press("btnAnswer"));
    ok(await p.run(`${bell}.paused`), "answered: silence at once");
    await p.until(`${state} === "in-call"`, "on the line");
    ok((await p.run(seen("speakerVolSliderInline"))) && (await p.run(seen("micGainSliderInline"))) && (await p.run(seen("btnCallSound"))), "on the call: two sliders, their voice and yours, and the way to the devices");
    await p.run(press("btnHangup"));

    await p.run('jobcountPhone.savePrefs({ ringerDeviceId: "gone", ringerDeviceLabel: "Old speakers", micDeviceId: "gone", micDeviceLabel: "Old headset", ringtoneId: "old-phone" })');
    await p.run("location.reload()");
    await p.until(online, "again", 15000);
    ok((await p.run('document.getElementById("selectMicrophone").selectedOptions[0].text')) === "Old headset (not connected)", "a headset that is unplugged stays chosen, and it is said");
    await p.run("window.__bells = []; { const was = HTMLAudioElement.prototype.play; HTMLAudioElement.prototype.play = function () { __bells.push(this); return was.call(this) } }");
    await p.run('__preview.ring({ from: "+19195550111" })');
    await p.until("__bells.some((b) => !b.paused && b.currentTime > 0)", "the ring");
    ok(await p.run('__bells.some((b) => !b.paused && b.src.endsWith("desk.wav") && b.sinkId === "")'), "the ringer's speaker is gone: it rings in Windows' own; a ring of the older version became the nearest new one");
    await p.run(press("btnReject"));
    ok(!p.errors.length, "no errors in the phone's page", p.errors.slice(0, 3).join("\n        "));
  } finally { await app.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
};
// Eight seconds that a microphone takes for speech: a buzz through three resonances, in syllables, with pauses.
function voice(db) {
  const rate = 48000, n = rate * 8, s = new Float64Array(n);
  for (const [f, w] of [[520, 90], [1450, 130], [2500, 180]]) {
    const r = Math.exp(-Math.PI * w / rate), b1 = 2 * r * Math.cos(2 * Math.PI * f / rate), b2 = -r * r;
    let y1 = 0, y2 = 0, ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate, pitch = 125 + 18 * Math.sin(2 * Math.PI * 0.6 * t) + 6 * Math.sin(2 * Math.PI * 3.1 * t);
      ph += pitch / rate;
      const push = ph >= 1 ? ((ph -= 1), 1) : 0, y = push + (Math.random() - 0.5) * 0.01 + b1 * y1 + b2 * y2;
      y2 = y1; y1 = y;
      const syllable = Math.max(0, Math.sin(2 * Math.PI * 2.1 * t + 0.7 * Math.sin(2 * Math.PI * 0.37 * t))) ** 0.6, pause = t % 2.7 < 2.1 ? 1 : 0;
      s[i] += y * syllable * pause * (1 - r);
    }
  }
  const on = s.filter((v) => Math.abs(v) > 1e-4), up = 10 ** (db / 20) / Math.sqrt(on.reduce((a, v) => a + v * v, 0) / on.length);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  s.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * up)) * 32000), 44 + i * 2));
  return b;
}

// By which way the next message goes: the way the conversation went last (Dmytro, 2026-12-23).
PARTS.channels = async (port) => {
  const { SERVER } = require("./preview/drive");
  const app = await launch({ port });
  const p = app.phone;
  const post = (where) => fetch(SERVER + where, { method: "POST" });
  try {
    await p.until(messagesAre("Signed in"), "Messages", 15000);
    const m = await app.messages();
    await m.until("window.JCPhoneApp && document.querySelector('.conv-row')", "the chats");
    const open = async (phone, name) => { await p.run(`Shell.openMessages({ phone: "${phone}" })`); await m.until(`document.getElementById('smsHeaderName').textContent.includes('${name}') && document.querySelector('.jcp-pills:not([hidden]) [data-jcp-pill=channel]')`, name + "'s chat"); await wait(300); };
    const now = () => m.run("(() => { const b = document.querySelector('[data-jcp-pill=channel]'), s = document.getElementById('btnSmsSend'); return { by: __jcChat.sendInfo().channel, says: b.textContent.trim(), warn: b.classList.contains('is-warn'), send: s.title, red: s.classList.contains('is-yelp') } })()");
    const by = (c) => `__jcChat.sendInfo().channel === '${c}'`;
    const type = async (words) => { await m.run("document.getElementById('smsInput').focus()"); await m.send("Input.insertText", { text: words }); };
    const mark = Date.now().toString(36) + port;

    await open("+19195550188", "Cam");
    let n = await now();
    // the demo shop remembers earlier runs: Cam starts from a text of hers
    await post(`/__sandbox/text-in?who=5&body=${encodeURIComponent("Text " + mark)}`);
    await m.until(`document.body.textContent.includes('Text ${mark}') && ${by("sms")}`, "her text", 12000);
    n = await now();
    ok(n.by === "sms" && n.says === "Text" && !n.red, "wrote on Yelp, gave a number, the last words are texts: the box writes a text", JSON.stringify(n));
    const looks = await m.run("(() => { const c = (s) => { const e = document.querySelector(s); return e && getComputedStyle(e).backgroundImage + getComputedStyle(e).backgroundColor }; return { yelpMe: c('.chat-bubble-me.is-yelp'), textMe: c('.chat-bubble-me:not(.is-yelp)'), yelpThem: c('.chat-bubble-them.is-yelp:not(.is-request)'), textThem: c('.chat-bubble-them:not(.is-yelp)'), tags: [...document.querySelectorAll('.chat-bubble')].filter((b) => !b.querySelector('.chat-yelp-tag')).length } })()");
    ok(looks.yelpMe !== looks.textMe && looks.yelpThem !== looks.textThem && looks.yelpMe && looks.textMe && looks.tags === 0, "in the conversation Yelp and texts differ in colour, and every message says which it is", JSON.stringify(looks));

    await post(`/__sandbox/yelp-in?who=cam&body=${encodeURIComponent("Yelp " + mark)}`);
    await m.until(by("yelp"), "Yelp", 12000);
    n = await now();
    ok(n.says === "Yelp" && n.red && n.send === "Send on Yelp", "she writes on Yelp again: the open box moves to Yelp by itself, and Send is red", JSON.stringify(n));
    await type("On Yelp " + mark);
    await m.run("document.getElementById('btnSmsSend').click()");
    await m.until(`[...document.querySelectorAll('.chat-bubble-me.is-yelp')].some((b) => b.textContent.includes('On Yelp ${mark}'))`, "the answer on Yelp", 12000);
    ok((await now()).by === "yelp", "the answer goes to Yelp, and the box stays there");

    await type("Half a sent");
    await post(`/__sandbox/text-in?who=5&body=${encodeURIComponent("Again " + mark)}`);
    await m.until(`document.body.textContent.includes('Again ${mark}') && /new on/.test(document.querySelector('[data-jcp-pill=channel]').textContent)`, "the news", 12000);
    n = await now();
    ok(n.by === "yelp" && n.warn, "a text comes while something is being written for Yelp: nothing moves under the words, and it says so: " + n.says, JSON.stringify(n));
    await m.run("(() => { const i = document.getElementById('smsInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })) })()");
    await m.until(by("sms"), "text once the box is empty", 12000);
    ok(true, "the box empty again: it follows her to texts");

    await m.run("document.querySelector('#yelpChannelBar [data-ych=yelp]').click()");
    await wait(5000); // over a poll of the page
    ok((await now()).by === "yelp", "picked by hand: it holds until the next message");
    await post(`/__sandbox/text-in?who=5&body=${encodeURIComponent("Third " + mark)}`);
    await m.until(`document.body.textContent.includes('Third ${mark}') && ${by("sms")}`, "her next text", 12000);
    ok(true, "…and lets go with it");

    await post(`/__sandbox/yelp-in?who=jim&body=${encodeURIComponent("Jim " + mark)}`);
    await open("+19195550189", "Jim");
    await m.until(by("yelp"), "Jim on Yelp", 12000);
    ok((await now()).red, "a number and texting on, but his last words are on Yelp: the box opens on Yelp");
    ok(!p.errors.length && !m.errors.length, "no errors in either page", [...p.errors, ...m.errors].slice(0, 3).join("\n        "));
  } finally { await app.stop(); }
};

// The shop among itself: a call from one device to another, the mechanics in Contacts, a group call.
PARTS.team = async (port) => {
  const { SERVER } = require("./preview/drive");
  const app = await launch({ port });
  const p = app.phone;
  try {
    await p.until(online, "online", 15000);
    const me = await p.run("jobcountPhone.getConfig().then((c) => c.deviceId)");
    await fetch(`${SERVER}/__sandbox/team-call?to=${me}&seconds=42`, { method: "POST" });
    await fetch(`${SERVER}/__sandbox/team-call?to=${me}`, { method: "POST" });
    await p.run('PhoneApp.show("recents")');
    const rows = 'document.querySelectorAll("#recentsList .row[data-device]")';
    await p.until(`${rows}.length >= 2`, "the calls between devices");
    const said = await p.run(`[...${rows}].slice(0, 2).map((r) => r.querySelector(".row-name").textContent + " | " + r.querySelector(".row-sub").textContent.trim())`);
    ok(said[0] === "Bay 2 tablet | Team · Missed" && /^Bay 2 tablet \| Team · Incoming · 0?:?42/.test(said[1]) && !(await p.run('/Unknown/.test(document.getElementById("recentsList").textContent)')), "Recents: a call from another device of the shop has its name, and nobody is Unknown", said.join(" / "));
    await p.run(`${rows}[0].querySelector("[data-do=call]").click()`);
    await p.until(`${state} === "dialing"`, "calling back");
    ok(/^client:device_[0-9a-f]{24}$/.test(await p.run(`${last}.parameters.To`)) && (await p.run(text("callTitle"))) === "Bay 2 tablet", "…and is called back as a device");
    await p.run(press("btnHangup"));

    await p.run('PhoneApp.show("contacts")');
    await p.until(seen("btnContactsMechanics"), "the Mechanics tab");
    await p.run(press("btnContactsMechanics"));
    const people = '[...document.querySelectorAll("#contactsList .row-name")].map((r) => r.textContent).join()';
    ok((await p.run(people)) === "Lena Torque,Mike Wrench", "Contacts: the mechanics in a tab of their own", await p.run(people));
    await p.run('(() => { const s = document.getElementById("contactsSearch"); s.value = "mike"; s.dispatchEvent(new Event("input")) })()');
    await p.until(`${people} === "Mike Wrench"`, "the search among them");
    await p.run('document.querySelector("#contactsList [data-do=call]").click()');
    await p.until(`${state} === "dialing"`, "calling Mike");
    ok((await p.run(`${last}.parameters.To`)).endsWith("9195550301") && (await p.run(text("callTitle"))) === "Mike Wrench", "one press calls him, under his name");
    await p.run(press("btnHangup"));
    await p.run('(() => { const s = document.getElementById("contactsSearch"); s.value = ""; s.dispatchEvent(new Event("input")) })()');
    await p.run(press("btnContactsCustomers"));
    ok((await p.run('document.querySelectorAll("#contactsList .row").length')) >= 5, "Customers: back to them");

    await p.run('PhoneApp.show("group")');
    await p.until('document.querySelectorAll("#groupInitDevices .gis-item").length >= 2', "the devices to choose from");
    await p.run('document.querySelector("#groupInitDevices .gis-item").classList.remove("offline"); document.querySelector("#groupInitDevices .gis-item").click()');
    await p.run('(() => { const s = document.getElementById("groupInitContactSearch"); s.value = "wrench"; s.dispatchEvent(new Event("input")) })()');
    await p.until('document.querySelectorAll("#groupInitContactList .gis-contact-row").length === 1', "Mike in the search");
    await p.run('document.querySelector("#groupInitContactList .gis-contact-row").click()');
    for (const n of ["9195550199"]) await p.run(`(() => { document.getElementById("groupInitNumInput").value = "${n}"; document.getElementById("btnGroupInitAddNum").click() })()`);
    ok(await p.run('!document.getElementById("btnStartGroup").disabled'), "a group: a device and two numbers chosen");
    await p.run(press("btnStartGroup"));
    const g = await app.find((u) => /group\/index\.html/.test(u));
    const line = (who) => `(() => { const r = [...document.querySelectorAll(".participant-row")].find((x) => x.textContent.replace(/\\D/g, "").includes("${who}") || x.textContent.includes("${who}")); return r ? r.className + "|" + [...r.querySelectorAll("button")].map((b) => b.textContent).join() : "" })()`;
    await g.until(`/state-ringing/.test(${line("Mike Wrench")})`, "the number rings");
    ok(true, "the group's window opens, Mike is being called, under his name");
    await g.until(`/state-connected/.test(${line("(you)")}) && /state-connected/.test(${line("Mike Wrench")})`, "both on the line", 9000);
    ok(true, "they pick up: green, with Mute and Kick");
    await g.until(`/state-hungup/.test(${line("9195550199")}) && /Redial/.test(${line("9195550199")})`, "the one who doesn't answer", 9000);
    ok(true, "the number that doesn't answer: red, with Redial, not \"Calling…\" for good");
    await g.run(`[...document.querySelectorAll(".participant-row")].find((x) => x.textContent.includes("Mike Wrench")).querySelector("[data-action=mute]").click()`);
    await g.until(`/state-muted/.test(${line("Mike Wrench")})`, "muted");
    await g.run(`[...document.querySelectorAll(".participant-row")].find((x) => x.textContent.includes("Mike Wrench")).querySelector("[data-action=kick]").click()`);
    await g.until(`${line("Mike Wrench")} === "" || /state-hungup/.test(${line("Mike Wrench")})`, "out");
    ok(true, "Mute mutes, Kick takes them out");
    ok(!p.errors.length && !g.errors.length, "no errors in either window", [...p.errors, ...g.errors].slice(0, 3).join("\n        "));
  } finally { await app.stop(); }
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
