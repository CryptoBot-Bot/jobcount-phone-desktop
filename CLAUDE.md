# JobCount Phone, desktop

## Repo profile
main: D:\dev\jobcount-phone-desktop - every session works here; nothing runs from it by itself: a start takes what is on disk (`npm run show`), the shops' PCs take a release
checks: per turn `npm run check` (the real app on the demo shop, every part at once, half a minute, nothing appears on the screen) and a look at what changed · before a push also `npx electron-builder --win dir -c.directories.output=<a scratch folder>` and a start of what it made with `--user-data-dir=<another>`
show: the app's own window on the demo shop (http://127.0.0.1:4110) · `npm run show` (`-- --fresh` from nothing; a change shows after closing it and starting again)
hot files: src/renderer/app.js, src/renderer/index.html, src/renderer/styles.css
release: Settings > Publish Update in `npm run dev` (bumps, commits, tags v*, pushes; GitHub Actions builds the installer; a PC takes it when somebody presses Check now, then Install & Restart) - only at Dmytro's word
people: Dmytro; Claude Code sessions and Svit

## What it is

Electron: the shop's phone (Twilio Voice SDK) and its Messages in one window. A reception works on it all day; a call
that drops or doesn't ring is the worst thing this app can do.

- `src/main.js`: the window, tray, menu, the device key (encrypted by Windows), updates.
- `src/renderer/app.js`: the phone. Calls, hold, transfer, group, sound, reconnecting. `shell.js`: what stands around it
  (the tabs, where Messages lie, the bar of a call, notices of new texts, unread counts).
- `src/messages/`: Messages. `controller.js` says how it signs in and what the page may ask of the app; read its head
  before changing either.
- `src/shared/look.css`, `look.js`: every colour and letter, for all three windows. A sheet names a variable, never a
  colour. It is the phone app's Eagle look (`jobcount-phone-mobile` `src/look.ts`).
- `src/group/`, `src/transcript/`: windows of their own, opened from a call.

## What bites

- **The JobCount Phone installed on this PC is a real shop's.** It shares its data folder and single-instance lock with
  `npm start` and `npm run dev`. To look at a change use `npm run show`: its own folder, the demo shop, pretended calls.
- **Messages is the web page** of `D:\dev\jobcount` `views/mechanic-manager/phone/console.ejs`, in its phone-app dress
  (`?app=1`). The app only adds styles (`src/messages/pageLook.js`) and answers what the page posts to
  `window.ReactNativeWebView`. A new kind of message there needs a `case` in `controller.js`, or the button does nothing.
- **Messages sign in with a person's account, not with the device key.** The server refuses the key for computers on
  purpose (`models/PhoneDevice.js` `mobileApp`, review 2026-11-14). The site's sign-in lasts 5 days.
- The Messages view lies OVER the window's page: nothing drawn in the page can stand on top of it. Words that must be
  seen while it is open go in the bar above it (`#messagesPane`).
- `ipcMain` handlers go through `handle()` in main.js: they answer this app's own pages only. Keep it so: a web page
  lives in the app now.
- The menu's Ctrl+R reloads Messages. Electron's ready-made menu reloads the window, and that drops the call.
- The demo shop is `scripts/phoneAppSandbox.js` in jobcount, on :4110 here; the phone app's sessions keep theirs on :4100.
  Stop ours: `curl -X POST http://127.0.0.1:4110/__sandbox/stop`.
