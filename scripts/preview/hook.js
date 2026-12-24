// scripts/preview/hook.js
//
// Loaded before src/main.js in the preview (scripts/preview/show.js, `electron -r`). The app that runs is the real
// one; this puts it on the demo shop (jobcount scripts/phoneAppSandbox.js: made-up customers, nothing is sent or
// called) and keeps it away from the JobCount Phone installed on the same PC:
//
//   - its own data folder, so the installed app's pairing, window and single-instance lock are not touched
//   - pairs itself with the demo shop
//   - links open in this PC's browser, as in the installed app: Messages are signed in there (made-up people)
//   - calls are pretended (fakeTwilio.js); a "Demo" menu makes a customer call or text
//
//   PREVIEW_DATA    the data folder      PREVIEW_SERVER   the demo shop's address
//   PREVIEW_QUIET=1        for scripts/checkApp.js: the windows are really there but not seen and never take the
//                          keyboard, notices are written down instead of shown, the volume keys stay the PC's own.
//                          `console.log("[front] 0")` in the phone's page plays "another window is in front".
//                          The person's browser is played too: every link opens a hidden window of a profile of its
//                          own, and is written down. The app's button is pressed and the demo's owner signs in there by
//                          itself; PREVIEW_SIGNED_OUT=1 leaves both to the script.
"use strict";
const path = require("path");
if (process.env.PREVIEW_QUIET) quiet();
const { app, session, Menu, BrowserWindow, net } = require("electron");

const SERVER = process.env.PREVIEW_SERVER || "http://127.0.0.1:4110";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(SERVER)) throw new Error("The preview talks to a demo shop on this PC only.");
if (!process.env.PREVIEW_DATA) throw new Error("PREVIEW_DATA is not set.");
app.setPath("userData", process.env.PREVIEW_DATA);

const post = (p) => net.fetch(SERVER + p, { method: "POST" }).then((r) => r.json());
const phone = () => BrowserWindow.getAllWindows().find((w) => /renderer\/index\.html/.test(w.webContents.getURL()));
const inPhone = (js) => phone()?.webContents.executeJavaScript(js).catch((e) => console.error("[preview]", e.message));

async function pair(win) {
  const { code } = await post("/__sandbox/pair-code");
  await win.webContents.executeJavaScript(`(function(){
    if (document.body.dataset.screen !== "pairing") return;
    const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("input")); };
    set("pairPayload", ${JSON.stringify(JSON.stringify({ code: "CODE", serverUrl: SERVER, shopName: "Demo shop" }))}.replace("CODE", "${code}"));
    set("pairLabel", "Front desk (demo)");
    document.getElementById("btnSubmitPair").click();
  })()`);
}

app.on("browser-window-created", (_e, win) => {
  win.webContents.on("did-finish-load", () => setTimeout(async () => {
    const screen = await win.webContents.executeJavaScript("document.body.dataset.screen").catch(() => "");
    if (screen === "pairing" && !process.env.PREVIEW_UNPAIRED) pair(win).catch((e) => console.error("[preview] pairing:", e.message));
  }, 900));
});

app.whenReady().then(async () => {
  session.defaultSession.setPreloads([path.join(__dirname, "fakeTwilio.js")]);
  if (process.env.PREVIEW_QUIET && !process.env.PREVIEW_SIGNED_OUT) {
    const press = setInterval(async () => {
      if (await inPhone('(() => { const b = document.getElementById("btnSignIn"); if (!b || !b.offsetParent) return false; b.click(); return true })()')) clearInterval(press);
    }, 200);
  }
  const ring = (o) => inPhone(`window.__preview.ring(${JSON.stringify(o)})`);
  const text = (who, body) => post(`/__sandbox/text-in?who=${who}&body=${encodeURIComponent(body)}`).catch(() => {});
  setTimeout(() => {
    const menu = Menu.getApplicationMenu();
    const demo = Menu.buildFromTemplate([{
      label: "Demo",
      submenu: [
        { label: "Maria calls", click: () => ring({ from: "+19195550111" }) },
        { label: "Devon calls the shop's main line", click: () => ring({ from: "+19195550122", shopForwarded: true }) },
        { label: "An unknown number calls", click: () => ring({ from: "+19195550199" }) },
        { label: "Bay 2 calls (intercom)", click: () => ring({ from: "client:bay2", intercomFrom: "Bay 2 tablet" }) },
        { type: "separator" },
        { label: "Maria writes", click: () => text(0, "I'm five minutes away!") },
        { label: "Priya writes", click: () => text(2, "Is Friday morning still ok?") },
        { label: "Cam writes on Yelp", click: () => post("/__sandbox/yelp-in?who=cam&body=" + encodeURIComponent("Can I come at one instead?")).catch(() => {}) },
        { label: "Cam writes by text", click: () => text(5, "One more thing: do you do alignments?") },
        { label: "Fill the shop: 90 more conversations", click: () => post("/__sandbox/busy") },
      ],
    }]);
    menu.append(demo.items[0]);
    Menu.setApplicationMenu(menu);
    for (const w of BrowserWindow.getAllWindows()) { w.setAutoHideMenuBar(false); w.setMenuBarVisibility(true); w.setTitle("JobCount Phone (demo shop)"); }
  }, 1500);
});

function quiet() {
  const Module = require("module");
  const real = require("electron");
  let front = true;
  const say = (what) => process.stderr.write(what + "\n"); // stdout of a Windows program goes nowhere
  class QuietWindow extends real.BrowserWindow {
    constructor(o) {
      super({ ...o, show: false, skipTaskbar: true });
      this.setOpacity(0);
      this.setIgnoreMouseEvents(true);
      super.showInactive();
      // A question of the page ("Kick this participant?") is a real window of Windows: here it is answered yes, unseen.
      this.webContents.on("dom-ready", () => this.webContents.executeJavaScript("window.confirm = () => true; window.alert = () => {}; 0").catch(() => {}));
      this.webContents.on("console-message", (_e, _level, text) => {
        const m = /^\[front\] ([01])$/.exec(text);
        if (m) { front = m[1] === "1"; this.emit(front ? "focus" : "blur"); }
      });
    }
    show() { super.showInactive(); }
    focus() {}
    isFocused() { return front; }
  }
  Object.defineProperty(QuietWindow, "name", { value: "BrowserWindow" }); // getAllWindows() knows a window by it
  // Not a child of the real one: Electron hands back its own object for that, and it would show.
  class QuietNotice {
    constructor(o) { this.o = o; }
    static isSupported() { return true; }
    on() {}
    show() { say(`[notice] ${this.o.title} | ${this.o.body}`); }
  }
  const instead = {
    BrowserWindow: QuietWindow,
    Notification: QuietNotice,
    shell: new Proxy(real.shell, { get: (t, k) => (k === "openExternal" ? async (url) => {
      say("[opened] " + decodeURIComponent(url));
      if (!url.startsWith("http://127.0.0.1:")) return;
      const tab = new real.BrowserWindow({ show: false, webPreferences: { partition: "demo-browser", backgroundThrottling: false } });
      if (!process.env.PREVIEW_SIGNED_OUT) tab.webContents.on("did-finish-load", () => {
        if (new URL(tab.webContents.getURL()).pathname === "/login") tab.webContents.executeJavaScript("document.querySelector('form[action$=\"/sam\"]').submit()").catch(() => {});
      });
      tab.loadURL(url).catch(() => {});
    } : t[k]) }),
    globalShortcut: { register: () => true, unregister() {}, unregisterAll() {} },
  };
  const electron = new Proxy(real, { get: (t, k) => instead[k] || t[k] });
  const load = Module._load;
  Module._load = function (name, ...rest) { return name === "electron" ? electron : load.call(this, name, ...rest); };
}
