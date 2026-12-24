#!/usr/bin/env node
// scripts/preview/show.js
//
//   npm run show            the app as it is on disk, on the demo shop, open in front of you
//   npm run show -- --fresh the same from nothing: a new pairing, the window's first size
//
// Starts the demo shop (jobcount scripts/phoneAppSandbox.js on :4110) if it is not running, then the app with
// hook.js: the real program, made-up customers, pretended calls. The JobCount Phone installed on this PC is not
// touched. The menu "Demo" makes a customer call or text. Messages are signed in through this PC's own browser, on the
// demo shop's sign-in page: Rita, Sam or Mike, no passwords. A code change shows after running this again. Stop the demo shop: curl -X POST http://127.0.0.1:4110/__sandbox/stop
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const JOBCOUNT = process.env.JOBCOUNT_DIR || path.join(ROOT, "..", "jobcount");
const PORT = Number(process.env.PREVIEW_PORT) || 4110;
const SERVER = `http://127.0.0.1:${PORT}`;
const up = () => fetch(SERVER + "/login", { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

// True when it had to be started: a new shop, so nothing paired with the last one is worth keeping.
async function demoShop() {
  if (await up()) return false;
  const script = path.join(JOBCOUNT, "scripts", "phoneAppSandbox.js");
  if (!fs.existsSync(script)) throw new Error(`No demo shop: ${script} is not there (set JOBCOUNT_DIR).`);
  const log = fs.openSync(path.join(os.tmpdir(), "jobcount-phone-demo-shop.log"), "w");
  spawn(process.execPath, [script, String(PORT)], { cwd: JOBCOUNT, detached: true, stdio: ["ignore", log, log], windowsHide: true }).unref();
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await up()) return true;
  }
  throw new Error("The demo shop did not start. Its words: " + path.join(os.tmpdir(), "jobcount-phone-demo-shop.log"));
}

/** Starts the app on the demo shop; resolves with its process. */
async function start({ data, server = SERVER, args = [], env = {}, stdio = "ignore", detached = true } = {}) {
  if (await demoShop()) fs.rmSync(data, { recursive: true, force: true });
  if (!fs.existsSync(path.join(ROOT, "assets", "icon.ico")) || !fs.existsSync(path.join(ROOT, "assets", "tray.png"))) execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-icons.js")]);
  const electron = require("electron"); // the path of the program
  return spawn(electron, ["-r", path.join(__dirname, "hook.js"), ...args, ROOT], {
    cwd: ROOT, detached, stdio,
    env: { ...process.env, PREVIEW_SERVER: server, PREVIEW_DATA: data, ELECTRON_RUN_AS_NODE: undefined, ...env },
  });
}

module.exports = { start, demoShop, SERVER, ROOT };

// The one shown before makes room: it runs the code as it was, and two of them can't share a data folder.
function closeShown(note) {
  const pid = fs.existsSync(note) ? Number(fs.readFileSync(note, "utf8")) : 0;
  if (!pid) return;
  try {
    // Only if that number is still our Electron: Windows gives numbers out again.
    if (/electron\.exe/i.test(execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8" }))) execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  } catch {
    // gone already
  }
  fs.rmSync(note, { force: true });
}

if (require.main === module) {
  const data = path.join(os.tmpdir(), "jobcount-phone-show"), note = data + ".pid";
  closeShown(note);
  if (process.argv.includes("--fresh")) fs.rmSync(data, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  start({ data }).then((p) => {
    fs.writeFileSync(note, String(p.pid));
    p.unref();
    console.log(`JobCount Phone is open on the demo shop (${SERVER}). The menu "Demo" makes a customer call or text.`);
  }).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
