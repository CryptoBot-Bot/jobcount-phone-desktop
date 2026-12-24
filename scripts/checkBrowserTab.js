#!/usr/bin/env node
// scripts/checkBrowserTab.js
//
//   npm run check:browser      about ten seconds; a Chrome window opens and closes by itself
//
// "A work order that is open already is brought to the front, not opened twice" (src/browserTab.js), in the real Chrome:
// a throwaway profile of its own against the demo shop. The person's own browser windows are not looked at. Not a part
// of `npm run check`, which shows nothing on the screen.
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const { demoShop, SERVER } = require("./preview/show");

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((f) => fs.existsSync(f));
const PORT = 9477;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (yes, what, detail = "") => { if (!yes) bad++; console.log(`  ${yes ? "PASS" : "FAIL"}  ${what}${!yes && detail ? "\n        " + detail : ""}`); };

(async () => {
  if (!CHROME) throw new Error("No Chrome or Edge on this PC.");
  await demoShop();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "jc-chrome-"));
  const args = [`--user-data-dir=${data}`, "--no-first-run", "--no-default-browser-check", "--window-position=40,40", "--window-size=900,600"];
  // What Windows does with an address: the running browser makes a tab of it.
  const hand = (url) => new Promise((r) => spawn(CHROME, [...args, url], { stdio: "ignore" }).on("spawn", () => setTimeout(r, 60)));
  const load = Module._load;
  Module._load = function (name, ...rest) { return name === "electron" ? { shell: { openExternal: hand } } : load.call(this, name, ...rest); };
  const { openInBrowser } = require("../src/browserTab");

  const browser = spawn(CHROME, [...args, `--remote-debugging-port=${PORT}`, SERVER + "/__sandbox/sign-in"], { stdio: "ignore" });
  process.env.JC_BROWSER_PIDS = String(browser.pid);
  const tabs = async () => (await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json(), () => [])).filter((t) => t.type === "page" && t.url.startsWith(SERVER));
  const run = async (tab, js) => {
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const v = await new Promise((r) => { ws.onmessage = (e) => r(JSON.parse(e.data).result?.result?.value); ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: js, awaitPromise: true, returnByValue: true } })); });
    ws.close();
    return v;
  };
  const until = async (fn, what, ms = 12000) => { for (const end = Date.now() + ms; ; await wait(150)) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("waited in vain: " + what); } };
  const having = async (p) => (await tabs()).filter((t) => new URL(t.url).pathname === p);
  try {
    const first = await until(async () => (await tabs()).find((t) => /\/phone/.test(t.url)), "the demo shop in the browser");
    const links = await until(() => run(first, `fetch(location.pathname.replace(/phone$/, "customers/search?q=Alexander"), { headers: { Accept: "application/json" } }).then((r) => r.json()).then((d) => { return d.customers[0]._id })`), "a customer");
    const page = new URL(first.url).pathname.replace(/phone$/, "customers/" + links);
    await openInBrowser(SERVER + page);
    await until(async () => (await having(page)).length === 1, "the page");
    ok(true, "a page nobody has open: one new tab becomes it");
    await wait(800);
    await run((await having(page))[0], "window.__typed = 'kept'; 0");
    await hand(SERVER + "/login");
    await until(async () => (await run((await having(page))[0], "document.visibilityState")) === "hidden", "another tab in front");
    const began = Date.now();
    const found = await openInBrowser(SERVER + page);
    const took = Date.now() - began;
    await until(async () => (await run((await having(page))[0], "document.visibilityState")) === "visible", "the page in front", 5000).catch(() => {});
    await wait(900);
    const now = await having(page);
    ok(found && now.length === 1 && (await run(now[0], "document.visibilityState")) === "visible", `the same page again: its own tab comes to the front (${took} ms)`, JSON.stringify((await tabs()).map((t) => t.url)));
    ok((await run(now[0], "window.__typed")) === "kept" && !/jc-/.test(await run(now[0], "document.title")), "…as it was left: not loaded again, its title its own");
    ok(!(await tabs()).some((t) => /browser\/open/.test(t.url)), "…and the tab that asked has closed itself");
  } finally {
    // Closed as a person closes it; whatever is left goes with its own process number.
    await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()).then((v) => new Promise((r) => { const ws = new WebSocket(v.webSocketDebuggerUrl); ws.onopen = () => ws.send('{"id":1,"method":"Browser.close"}'); ws.onclose = r; setTimeout(r, 3000); })).catch(() => {});
    await wait(1000);
    if (browser.exitCode === null) browser.kill();
    try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { console.log("  (its throwaway profile stays in " + data + ")"); }
  }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error("  FAIL  " + e.message); process.exit(1); });
