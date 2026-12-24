// =========================================================
// scripts/verifyStatusPill.js
// ---------------------------------------------------------
//   node scripts/verifyStatusPill.js
//
// Regression guard for the status pill getting stuck.
//
// The pill used to be purely event-driven. `registered` fires once per
// Twilio Device, so there was no path back to green: one transient
// `error` pinned it red "Error" for the rest of the session, and a
// destroyed Device's late events stomped the healthy Device that had
// replaced it. Reconnect had a matching trap — `_reconnecting` was cleared
// only by the `registered` event, so a `device.register()` that never
// settled stranded the app on "Reconnecting" with the escape-hatch button
// hidden and every future recovery attempt short-circuited.
//
// This loads the REAL src/renderer/app.js inside a DOM shim built from the
// REAL index.html, then drives it with a fake Twilio Device.
// =========================================================
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const APP_JS = path.join(ROOT, "src/renderer/app.js");
const INDEX_HTML = path.join(ROOT, "src/renderer/index.html");

let failures = 0;
function check(label, cond, detail) {
  if (cond) {
    console.log("  PASS  " + label);
  } else {
    failures++;
    console.log("  FAIL  " + label + (detail ? "\n        " + detail : ""));
  }
}

// ── Minimal DOM shim ───────────────────────────────────────────
// Every id in index.html becomes a stub element, so the renderer's
// getElementById calls all resolve and it can run start to finish.
function buildDom() {
  const html = fs.readFileSync(INDEX_HTML, "utf8");
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  const byId = new Map();

  const makeEl = (id) => {
    const el = {
      id,
      _cls: new Set(),
      style: {},
      dataset: {},
      textContent: "",
      value: "",
      hidden: false,
      disabled: false,
      children: [],
      parentElement: null,
      get className() { return [...el._cls].join(" "); },
      set className(v) { el._cls = new Set(String(v).split(/\s+/).filter(Boolean)); },
      classList: {
        add: (...c) => c.forEach((x) => el._cls.add(x)),
        remove: (...c) => c.forEach((x) => el._cls.delete(x)),
        toggle: (c, on) => (on ? el._cls.add(c) : el._cls.delete(c)),
        contains: (c) => el._cls.has(c),
      },
      addEventListener() {},
      removeEventListener() {},
      appendChild(child) { el.children.push(child); child.parentElement = el; return child; },
      removeChild(child) { el.children = el.children.filter((c) => c !== child); return child; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      insertAdjacentHTML() {},
      focus() {}, blur() {}, click() {}, remove() {},
      setAttribute() {}, getAttribute() { return null; },
      closest() { return null; },
      scrollIntoView() {},
    };
    return el;
  };

  ids.forEach((id) => byId.set(id, makeEl(id)));

  const document = {
    getElementById: (id) => {
      if (!byId.has(id)) byId.set(id, makeEl(id));
      return byId.get(id);
    },
    createElement: (tag) => makeEl("_created_" + tag),
    // app.js grabs the dot via a descendant selector, not an id.
    querySelector: (sel) => {
      if (sel === "#statusPill .dot") {
        if (!byId.has("__statusDot")) byId.set("__statusDot", makeEl("__statusDot"));
        return byId.get("__statusDot");
      }
      return null;
    },
    querySelectorAll: () => [],
    addEventListener() {},
    body: makeEl("body"),
    head: makeEl("head"),
    readyState: "complete",
  };
  return { document, byId };
}

// ── Fake Twilio Device ─────────────────────────────────────────
class FakeDevice {
  constructor() {
    this.state = "unregistered";
    this._h = new Map();
    this.audio = {
      incoming() {},
      setInputDevice: async () => {},
      unsetInputDevice: async () => {},
      speakerDevices: { set: async () => {} },
      availableInputDevices: new Map(),
      availableOutputDevices: new Map(),
    };
    FakeDevice.instances.push(this);
  }
  on(ev, fn) { if (!this._h.has(ev)) this._h.set(ev, []); this._h.get(ev).push(fn); }
  emit(ev, arg) { (this._h.get(ev) || []).forEach((fn) => fn(arg)); }
  async register() { this.state = "registered"; this.emit("registered"); }
  destroy() { this.state = "destroyed"; this.emit("unregistered"); }
}
FakeDevice.instances = [];

(async () => {
  const { document, byId } = buildDom();

  const sandbox = {
    console: {
      log() {},
      info() {},
      warn(...a) { if (process.env.VERBOSE) console.warn("[app]", ...a); },
      error(...a) { console.error("[app error]", ...a.map(String)); },
    },
    document,
    setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, JSON, Promise, Map, Set, Array, Object, String, Number, Boolean,
    Error, RegExp, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "" }),
    navigator: { mediaDevices: { enumerateDevices: async () => [], getUserMedia: async () => ({ getTracks: () => [] }) } },
    location: { reload() {} },
    addEventListener() {},
    AudioContext: function () { return { close() {}, createGain: () => ({ connect() {}, gain: {} }) }; },
    Twilio: { Device: FakeDevice },
    io: null,
    Sound: { init() {}, attach: async () => {}, ring() {}, stopRing() {}, callEnded() {}, settingsShown() {}, micId: () => "" },
    __testHooks: {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  // Preload bridge — enough for boot() to reach connectTwilioDevice().
  sandbox.jobcountPhone = {
    getConfig: async () => ({
      hasToken: true, shopId: "shop1", shopName: "Test Shop",
      deviceId: "dev1", label: "Test", serverUrl: "https://example.test",
    }),
    systemInfo: async () => ({ jobcountEnv: "prod" }),
    getUpdateState: async () => ({ version: "1.0.10", last: { state: "idle" } }),
    getVoiceToken: async () => ({ token: "faketoken" }),
    getDeviceToken: async () => "devtoken",
    getPrefs: async () => ({}),
    savePrefs: async () => {},
    setCallActive() {},
    onMainEvent() {},
    on() {},
  };
  sandbox.jobcountEnv = { jobcountEnv: "prod" };

  // Expose the internals we need to drive, without editing app.js.
  let code = fs.readFileSync(APP_JS, "utf8");
  // Reopen the IIFE, append hooks onto its closure, close it again.
  const closed = code.replace(/\}\)\(\);\s*$/, "");
  if (closed === code) throw new Error("app.js no longer ends in the expected IIFE close");
  code = closed +
    "\n;window.__testHooks.reconcileStatus = reconcileStatus;" +
    "\nwindow.__testHooks.reconnectDevice = reconnectDevice;" +
    "\nwindow.__testHooks.getDevice = () => device;" +
    "\nwindow.__testHooks.setDevice = (d) => { device = d; };" +
    "\nwindow.__testHooks.isReconnecting = () => _reconnecting;" +
    "\n})();";

  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: "app.js" });

  // Let boot()'s awaits settle.
  await new Promise((r) => setTimeout(r, 150));

  const pill = byId.get("statusText");
  const dot = byId.get("__statusDot");
  const H = sandbox.__testHooks;
  const dev = H.getDevice();
  const statusOf = () => ({ text: pill.textContent, dot: dot.className });

  console.log("\n[1] boots to green once the Device registers");
  check("device was created", !!dev, "no device");
  check("pill reads Online", pill.textContent === "Online", JSON.stringify(statusOf()));
  check("dot is green", dot.className.includes("dot-green"), JSON.stringify(statusOf()));

  console.log("\n[2] a transient error shows, then clears (the reported bug)");
  dev.emit("error", { code: 31009, message: "Transport error" });
  check("error is surfaced to the user", pill.textContent === "Error", JSON.stringify(statusOf()));
  check("dot goes red", dot.className.includes("dot-red"), JSON.stringify(statusOf()));
  H.reconcileStatus();
  check("still held immediately after (user gets to read it)",
    pill.textContent === "Error", JSON.stringify(statusOf()));
  sandbox.__advance = true;
  // Expire the hold window without waiting 10s of wall clock.
  const realNow = Date.now;
  Date.now = () => realNow() + 11000;
  H.reconcileStatus();
  Date.now = realNow;
  check("recovers to Online once the hold expires — NOT stuck red",
    pill.textContent === "Online", JSON.stringify(statusOf()));
  check("dot back to green", dot.className.includes("dot-green"), JSON.stringify(statusOf()));

  console.log("\n[3] a replaced Device cannot stomp the live one");
  // Go through the REAL reconnect path so a new generation is claimed the
  // way it is in production — that is what makes the old Device stale.
  const stale = H.getDevice();
  await H.reconnectDevice();
  const fresh = H.getDevice();
  check("reconnect built a new Device", fresh && fresh !== stale, "same instance came back");
  check("pill is green after the reconnect",
    pill.textContent === "Online" && dot.className.includes("dot-green"), JSON.stringify(statusOf()));

  // Now the dead Device coughs. This is the production sequence that left
  // the pill stuck red while calls kept working fine.
  stale.emit("error", { code: 31009, message: "late error from dead device" });
  check("late error from the replaced Device is ignored",
    pill.textContent === "Online", "became " + pill.textContent);
  stale.emit("unregistered");
  check("late unregistered from the replaced Device is ignored",
    pill.textContent === "Online", "became " + pill.textContent);
  stale.emit("registered");
  check("late registered from the replaced Device is ignored too",
    pill.textContent === "Online", "became " + pill.textContent);

  console.log("\n[4] a hung reconnect cannot deadlock recovery");
  // A Device whose register() never settles — the exact half-open-network case.
  const origDeviceCtor = sandbox.Twilio.Device;
  sandbox.Twilio.Device = class extends FakeDevice {
    async register() { return new Promise(() => {}); }
  };
  H.setDevice(new sandbox.Twilio.Device());
  const t0 = Date.now();
  let threw = false;
  await H.reconnectDevice().catch(() => { threw = true; });
  const elapsed = Date.now() - t0;
  sandbox.Twilio.Device = origDeviceCtor;
  check("the hung attempt actually ends", threw, "reconnectDevice resolved instead of timing out");
  check("it ends within the 30s bound", elapsed <= 32000, "took " + elapsed + "ms");
  check("_reconnecting latch is released — recovery still possible",
    H.isReconnecting() === false, "_reconnecting is still true (deadlocked)");

  console.log("\n[5] reconcile tracks the SDK, whatever events we saw");
  H.setDevice(Object.assign(new FakeDevice(), { state: "registered" }));
  H.reconcileStatus();
  check("registered -> green Online",
    pill.textContent === "Online" && dot.className.includes("dot-green"), JSON.stringify(statusOf()));
  H.setDevice(Object.assign(new FakeDevice(), { state: "registering" }));
  H.reconcileStatus();
  check("registering -> yellow Connecting",
    pill.textContent === "Connecting" && dot.className.includes("dot-yellow"), JSON.stringify(statusOf()));
  H.setDevice(Object.assign(new FakeDevice(), { state: "unregistered" }));
  H.reconcileStatus();
  check("unregistered -> red Offline",
    pill.textContent === "Offline" && dot.className.includes("dot-red"), JSON.stringify(statusOf()));
  H.setDevice(Object.assign(new FakeDevice(), { state: "destroyed" }));
  H.reconcileStatus();
  check("destroyed -> red Offline",
    pill.textContent === "Offline" && dot.className.includes("dot-red"), JSON.stringify(statusOf()));

  console.log(failures ? "\n" + failures + " FAILURE(S)\n" : "\nAll checks passed.\n");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
