// scripts/preview/drive.js
//
// Drives the running preview from a script: reads the phone's page and the Messages page, presses things, takes
// pictures (scripts/checkApp.js uses it). Over Chromium's own debugging port, on this PC only.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { start, SERVER } = require("./show");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Page {
  static async open(target) {
    const p = new Page();
    p.url = target.url;
    p.ws = new WebSocket(target.webSocketDebuggerUrl);
    p.n = 0;
    p.waiting = new Map();
    p.errors = [];
    await new Promise((ok, no) => { p.ws.onopen = ok; p.ws.onerror = () => no(new Error("no answer from " + target.url)); });
    p.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && p.waiting.has(m.id)) { const { ok, no } = p.waiting.get(m.id); p.waiting.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
      if (m.method === "Runtime.exceptionThrown") p.errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") p.errors.push(m.params.args.map((a) => a.value || a.description).join(" "));
    };
    await p.send("Runtime.enable");
    await p.send("Page.enable");
    return p;
  }
  send(method, params = {}) {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, no) => this.waiting.set(id, { ok, no }));
  }
  async run(js) {
    const r = await this.send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async until(js, what, ms = 8000) {
    const end = Date.now() + ms;
    for (;;) {
      const v = await this.run(js).catch(() => false);
      if (v) return v;
      if (Date.now() > end) throw new Error("waited in vain: " + (what || js));
      await wait(80);
    }
  }
  picture = async () => Buffer.from((await this.send("Page.captureScreenshot", { format: "png" })).data, "base64");
}

/** The app on the demo shop, started for this script alone. `port`: one per app running at the same time. (Windows
    calls a window under another one hidden, and several of these lie on one spot: that is switched off here.) */
async function launch({ port, env = {}, data = "", server = SERVER, args = [] } = {}) {
  const own = data || fs.mkdtempSync(path.join(os.tmpdir(), "jobcount-phone-check-"));
  const proc = await start({ data: own, detached: false, server, args: [`--remote-debugging-port=${port}`, "--disable-features=CalculateNativeWinOcclusion", ...args], env: { PREVIEW_QUIET: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const words = [];
  for (const s of [proc.stdout, proc.stderr]) s.on("data", (b) => words.push(String(b)));
  const targets = () => fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
  const find = async (test, ms = 25000) => { // ten of them start at once, on a shop that has just started too
    const end = Date.now() + ms;
    for (;;) {
      const t = (await targets()).find((x) => x.type === "page" && test(x.url));
      if (t) return Page.open(t);
      if (Date.now() > end) throw new Error("no such page. The app said:\n" + words.join("").slice(-1500));
      await wait(150);
    }
  };
  const isMessages = (u) => u.startsWith(server) && /\/phone\?app=1/.test(u);
  const isCalendar = (u) => u.startsWith(server) && /\/shops\/\w+\/bookings/.test(u);
  const phone = await find((u) => /renderer\/index\.html/.test(u));
  return {
    phone, find, words, data: own,
    said: (re) => re.test(words.join("")),
    messages: (ms) => find(isMessages, ms),
    calendar: (ms) => find(isCalendar, ms),
    /** A page of the played browser (hook.js PREVIEW_QUIET), by a word of its address. */
    browser: (word, ms) => find((u) => u.startsWith(server) && !isMessages(u) && !isCalendar(u) && u.includes(word), ms),
    /** The window as a person sees it: the phone's page with the Messages view laid where it stands. */
    async picture(file) {
      const sharp = require("sharp");
      const base = await phone.picture();
      const scale = (await sharp(base).metadata()).width / (await phone.run("innerWidth"));
      const at = await phone.run('(() => { const r = document.getElementById("messagesHere").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })()');
      const over = (await phone.run("document.body.dataset.view")) === "calendar" ? isCalendar : isMessages;
      const t = (await targets()).find((x) => x.type === "page" && over(x.url));
      const parts = [];
      if (t && at.w > 0 && (await phone.run('!document.getElementById("shell").hidden'))) {
        const m = await Page.open(t);
        if ((await m.run("document.visibilityState")) === "visible") {
          const laid = await sharp(await m.picture()).resize(Math.round(at.w * scale), Math.round(at.h * scale), { fit: "fill" }).png().toBuffer();
          parts.push({ input: laid, left: Math.round(at.x * scale), top: Math.round(at.y * scale) });
        }
        m.ws.close();
      }
      await sharp(base).composite(parts).png().toFile(file);
    },
    async stop() {
      phone.run("window.jobcountPhone.quit()").catch(() => {});
      await Promise.race([new Promise((r) => proc.once("exit", r)), wait(4000)]);
      if (proc.exitCode === null) proc.kill();
      await wait(300);
      if (!data) fs.rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

module.exports = { launch, wait, SERVER };
