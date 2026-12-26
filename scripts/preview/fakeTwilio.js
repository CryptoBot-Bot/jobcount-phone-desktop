// scripts/preview/fakeTwilio.js
//
// Stands in for Twilio's Voice SDK in the preview (scripts/preview/hook.js): calls that ring, are answered, muted and
// hung up, with nobody at the other end and no line used. Loaded into the phone's page before its own scripts; never
// part of the app that is installed. It answers only to what app.js uses.
//
//   window.__preview.ring({ from, shopForwarded, transferFrom, intercomFrom })   a call comes in
//   window.__preview.calls                                                        every call so far, what was done to it
"use strict";
const { webFrame } = require("electron");

function inPage() {
  class Emitter {
    constructor() { this.h = {}; }
    on(ev, fn) { (this.h[ev] ||= []).push(fn); return this; }
    once(ev, fn) { const one = (...a) => { this.h[ev] = this.h[ev].filter((f) => f !== one); fn(...a); }; return this.on(ev, one); }
    emit(ev, ...a) { for (const fn of [...(this.h[ev] || [])]) fn(...a); }
  }
  let n = 0;
  const sid = () => "CA" + String(++n).padStart(32, "0");
  class Call extends Emitter {
    constructor(direction, params, custom) {
      super();
      this.direction = direction;
      this.parameters = params;
      this.customParameters = new Map(Object.entries(custom || {}));
      this.muted = false; this.digits = ""; this.done = [];
      this.open = true;
      window.__preview.calls.push(this);
    }
    accept() { if (!this.open) return; this.done.push("accept"); setTimeout(() => this.open && this.emit("accept", this), 250); }
    reject() { this.done.push("reject"); this.open = false; this.emit("reject"); }
    disconnect() { if (!this.open) return; this.done.push("disconnect"); this.open = false; this.emit("disconnect", this); }
    cancel() { if (!this.open) return; this.open = false; this.emit("cancel"); }
    mute(on) { this.muted = on; }
    isMuted() { return this.muted; }
    sendDigits(d) { this.digits += d; }
  }
  class Device extends Emitter {
    constructor() {
      super();
      this.state = "unregistered";
      this.audio = { incoming() {}, setInputDevice: async () => {}, unsetInputDevice: async () => {}, speakerDevices: { set: async () => {} } };
      window.__preview.device = this;
    }
    async register() { this.state = "registering"; await new Promise((r) => setTimeout(r, 250)); this.state = "registered"; this.emit("registered"); }
    updateToken() {}
    destroy() { this.state = "destroyed"; this.emit("unregistered"); }
    async connect({ params }) {
      const call = new Call("outgoing", { CallSid: sid(), To: params.To }, params);
      setTimeout(() => {
        if (!call.open) return;
        call.emit("accept", call);
        // A customer: the demo shop goes on as Twilio does (their phone rings, they pick up, the notice), and tells the app.
        if (!/^client:|^queue:/.test(params.To)) window.jobcountPhone.getConfig().then((c) => fetch(`${c.serverUrl}/__sandbox/customer-call?from=${c.deviceId}&to=${encodeURIComponent(params.To)}&sid=${call.parameters.CallSid}${window.__preview.untold ? "&told=0" : ""}`, { method: "POST", mode: "no-cors" })).catch(() => {});
      }, 1600);
      return call;
    }
  }
  window.__preview = {
    calls: [],
    device: null,
    ring({ from = "+19195550111", shopForwarded = false, transferFrom = "", intercomFrom = "" } = {}) {
      const s = sid();
      const call = new Call("incoming", { CallSid: s, From: from }, {
        customerCallSid: s, shopName: "", isShopForwarded: shopForwarded ? "1" : "", transferFromLabel: transferFrom,
        isIntercom: intercomFrom ? "1" : "", intercomFromLabel: intercomFrom,
      });
      this.device.emit("incoming", call);
      return s;
    },
  };
  // The SDK's file loads after this and finds its name taken.
  Object.defineProperty(window, "Twilio", { value: { Device }, writable: false, configurable: false });
}
if (/renderer\/index\.html/.test(location.href)) webFrame.executeJavaScript(`(${inPage})();0`).catch((e) => console.error("[preview]", e));
