# JobCount Phone

The shop's phone and its Messages in one window, on any PC (Windows / Mac /
Linux) of a JobCount Automotive shop. Run it on as many machines as you
want — front desk, service writer, bay tablet, manager's office — and every
inbound call rings them all in parallel.

**Messages** are the shop's own web Messages inside the app: texts, Yelp,
Instagram, bookings, quotes. A new text shows a notice in the corner of the
screen and a number on the taskbar; Call in a conversation calls from this
phone; the message button on a call or a contact opens their conversation.
**Calendar** is the shop's calendar, bookings and to-dos, in a tab of its own.

**Signing in** is the browser's. The app asks to open it; signed in to JobCount
there (the owner or the front desk), Messages and the calendar open here, under
that person's name. Sign out in the browser, and they close here too. The phone
itself works without it. Mechanics write from the browser.

A quote, a work order, a customer open in the browser. A page that is open there
already comes to the front instead of opening twice (Windows, Chrome or Edge).

**Sound** (Settings, and two sliders on every call): the speaker or headset the
customer is heard in and how loud; the microphone and how loud you are to them,
with a bar that moves as you speak and **Check and set**, which listens for four
seconds, sets the level and plays you back; where the phone rings, how loud and
with which of five ringtones. An unplugged headset stays chosen: Windows' own
device is used until it is back.

**Phone only / Phone and Messages**: the button at the top of the phone makes
the window small (one thing at a time, tabs at the bottom) or wide (both side
by side).

---

## TL;DR pairing

1. In JobCount's web UI, open the shop's **Phone** page.
2. On the **Paired Devices** panel, click **Pair**.
3. Click **Copy Pairing Info**.
4. In this app, paste the copied info into the "Pairing Info" box.
5. Click **Pair Device**.

No URL typing. No code typing. One click + one paste.

---

## Dev vs Production

The app doesn't care which server it's pairing with — the server URL lives
inside the pairing payload, so pairing against your dev ngrok URL lands
you on the dev server; pairing against prod lands you on prod. The same
binary works for both.

### Dev loop on your workstation

You need JobCount running locally (via `npm run dev:twilio` in the
`jobcount` repo, which also starts ngrok). Then, in this repo:

```powershell
npm install
npm run dev
```

That starts Electron with `JOBCOUNT_ENV=dev` so a yellow **DEV** ribbon
appears in the corner of the window — easy reminder you're pointing at
a staging tunnel.

Workflow:
1. Start ngrok + JobCount (`npm run dev:twilio` in the `jobcount` repo).
2. Start this app (`npm run dev`).
3. In the app, click **Unpair** if already paired against prod.
4. In your browser, open the dev JobCount → Phone page → Pair → Copy.
5. Paste into the desktop app. Done.

### Without a shop: the demo

```powershell
npm run show           # the app on a made-up shop, pretended calls (menu "Demo")
npm run check          # goes through the app by itself: calls, texts, calendar, sign-in, window
npm run check:browser  # one tab for one page, in a real Chrome (a window opens for ten seconds)
```

Needs the `jobcount` repo beside this one and a local MongoDB. Nothing is sent
or called, and the JobCount Phone installed on the same PC is not touched.

### Production deployment

```powershell
npm install
npm run build          # the Windows installer in dist/
```

Give the installer to any shop PC: one double click, no questions; it installs
for the person who runs it, in their own folder. They pair against your
production JobCount URL and calls start flowing.

**Updates**: Settings → Check now → Update. The phone closes, a small window shows
the progress, and the new version opens where the old one was: the window's place,
the tab, the conversation, a text not sent yet. It is refused while somebody is on
the line. A PC that still has 1.1.0 in Program Files is asked by Windows once, to
take that copy away.

### Switching a device between dev and prod

Open **Settings** → **Unpair this PC**.
Then pair again using the target environment's pairing info. Token is
cleared and a fresh one is minted against the new server.

---

## Architecture

```
┌──────────────────────────────┐           ┌────────────────────────┐
│  JobCount Phone (Electron)   │           │  JobCount server       │
│                              │           │                        │
│  main.js ─ safeStorage ───   │           │  /phone-pair/redeem    │
│     │                        │ HTTPS     │  /phone-device/*       │
│     └─► BrowserWindow ───────┼──────────►│  socket.io /phone-live │
│          (Twilio Voice SDK)  │           │                        │
│                              │           │  Twilio Voice webhooks │
└──────────────────────────────┘           └────────────────────────┘
                      ▲
                      │ Twilio WebRTC (audio)
                      ▼
                  Twilio Cloud
```

- **main.js** owns the device token (stored encrypted in OS keychain via
  `safeStorage`), the window, the menu and the system tray.
- **preload.js** exposes a tiny typed bridge (`window.jobcountPhone`).
- **renderer/app.js** is the softphone state machine. Twilio Voice SDK
  runs here alongside the call UI. **renderer/shell.js** is what stands
  around it: the tabs, Messages beside the phone, notices, unread counts.
  **renderer/sound.js** is everything heard: devices, levels, the ring.
- **messages/** shows the shop's web Messages and calendar in views of their
  own, with a browser profile of their own; `controller.js` says what the pages
  may do, `signIn.js` how the person's browser signs them in.
- **browserTab.js** opens a page of the site in the browser, in the tab that has
  it already.
- **shared/look.css** holds every colour and letter.

---

## Troubleshooting

### "Failed fetch" on pairing
Fixed in 0.1.1 — pairing requests now run from the main process so `file://`
CORS doesn't apply. If you see this, make sure you're running a recent
build of the app.

### Code is accepted but no Online badge
Check that JobCount's server is still reachable from this PC — open the
Server URL shown under Advanced in your browser. If ngrok restarted, its
URL may have changed; press **Sync** in JobCount's phone console, then
re-pair.

### USB phone / headset not heard
Open **Settings** → pick the right microphone and speaker
(**Listen** and **Check and set** try them). Yealink, Jabra, Plantronics USB phones all show up as
normal audio devices.

### Token expired / device revoked
The app will show "Offline" at the top. Open **Settings → Unpair this PC**
and pair again. (A manager may have revoked this device from the JobCount UI.)

---

## Packaging notes

- Windows binary signing: unsigned EXEs show a SmartScreen warning on
  first run. Grab a code-signing cert (~$100/yr) and add `certificateFile`
  + `certificatePassword` to the `win` block in `package.json`.
- App icon: drawn by `npm run draw-icon`; see `assets/README-ICONS.md`.
