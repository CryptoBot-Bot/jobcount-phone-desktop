# JobCount Phone, desktop

## Repo profile
main: D:\dev\jobcount-phone-desktop - every session works here; nothing runs from it by itself: a start takes what is on disk (`npm run show`), the shops' PCs take a release
checks: per turn `npm run check` (the real app on the demo shop, every part at once, half a minute, nothing appears on the screen) and a look at what changed; `npm run check:browser` when src/browserTab.js or the site's deskTabs.js changed (a Chrome window opens for ten seconds) · before a push also `npx electron-builder --win dir -c.directories.output=<a scratch folder>` and a start of what it made with `--user-data-dir=<another>`
show: the app's own window on the demo shop (http://127.0.0.1:4110) · `npm run show` (`-- --fresh` from nothing; run it again after a change, it closes the one before; Messages sign in through this PC's browser on the demo's sign-in page: Rita, Sam or Mike)
hot files: src/renderer/app.js, src/renderer/index.html, src/renderer/styles.css
release: Settings > Publish Update in `npm run dev` (bumps, commits, tags v*, pushes; GitHub Actions builds the installer; a PC takes it when somebody presses Settings > Check now, then Update) - only at Dmytro's word
people: Dmytro; Claude Code sessions and Svit

## What it is

Electron: the shop's phone (Twilio Voice SDK) and its Messages in one window. A reception works on it all day; a call
that drops or doesn't ring is the worst thing this app can do.

- `src/main.js`: the window, tray, menu, the device key (encrypted by Windows), updates.
- `src/renderer/app.js`: the phone. Calls, hold, transfer, group, reconnecting. `shell.js`: what stands around it
  (the tabs, where Messages lie, the bar of a call, notices of new texts, unread counts). `sound.js`: everything heard,
  the devices, the levels, the ring; read its head before changing it.
- Wide, the window is one: the phone at the left, the conversation in the middle, the people at the right, all on the
  Phone tab (Dmytro, 2026-12-23). The Messages tab is the narrow window's.
- `build/installer.nsh`: what the installer adds to electron-builder's own. The app lives in the person's own folder, so an
  update asks Windows for nothing; the copy that 1.1.0 put into Program Files is taken away once.
- `src/messages/`: Messages and the calendar, two web pages in views of their own. `controller.js` says what they may ask
  of the app, `signIn.js` how the person's browser signs them in; read their heads before changing either.
- `src/browserTab.js`: quotes, work orders and customers open in the browser, in the tab that has them already.
- `src/shared/look.css`, `look.js`: every colour and letter, for all three windows. A sheet names a variable, never a
  colour. It is the phone app's Eagle look (`jobcount-phone-mobile` `src/look.ts`).
- `src/group/`, `src/transcript/`: windows of their own, opened from a call.

## What bites

- **The JobCount Phone installed on this PC is a real shop's.** It shares its data folder and single-instance lock with
  `npm start` and `npm run dev`. To look at a change use `npm run show`: its own folder, the demo shop, pretended calls.
- **Messages is the web page** of `D:\dev\jobcount` `views/mechanic-manager/phone/console.ejs`, in its phone-app dress
  (`?app=1`). The app only adds styles (`src/messages/pageLook.js`) and answers what the page posts to
  `window.ReactNativeWebView`. A new kind of message there needs a `case` in `controller.js`, or the button does nothing.
- **The browser signs the app in** (Dmytro, 2026-12-23), never the device key alone: the server refuses that on purpose
  (`models/PhoneDevice.js` `mobileApp`, review 2026-11-14). The server's half is jobcount `utils/phoneBrowserLink.js`, and
  what such a session may open is `utils/phoneAppSession.js` (ALLOW, ALLOW_DESK): a page that calls a NEW address works in
  the browser and answers 403 here until that list has a line for it. The site's sign-in lasts 5 days, and so does this.
- **jobcount goes first.** A desktop release that needs something new on the server waits for the server's deploy: the shops'
  PCs talk to jobcount.org, not to this PC.
- jobcount.org is behind Cloudflare: a script's request (Node's fetch) is refused there, the app's own (Chromium) is not.
  So the app asks through `session.fetch`, not through Node.
- The Messages view lies OVER the window's page: nothing drawn in the page can stand on top of it. Words that must be
  seen while it is open go in the bar above it (`#messagesPane`).
- Nothing about sound may be waited for on the way to "Online": Windows can take seconds to list the devices
  (`npm run check` caught it, all the phones stayed offline). The ring is a file of the app and falls back to Windows' own
  speaker.
- Twilio's `speakerDevices.set([])` and, during a call, `unsetInputDevice()` are refused by the library: back to Windows'
  own device is `"default"`. The microphone's level goes through its `addProcessor`, never through the call's insides.
- `ipcMain` handlers go through `handle()` in main.js: they answer this app's own pages only. Keep it so: a web page
  lives in the app now.
- The menu's Ctrl+R reloads Messages. Electron's ready-made menu reloads the window, and that drops the call.
- The demo shop is `scripts/phoneAppSandbox.js` in jobcount, on :4110 here; the phone app's sessions keep theirs on :4100.
  Stop ours: `curl -X POST http://127.0.0.1:4110/__sandbox/stop`.
