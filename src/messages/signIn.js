// src/messages/signIn.js
//
// Messages and the calendar are signed in by the person's own browser on this PC (owner, 2026-12-23): the app shows no
// password field. It opens a page of JobCount in the browser; signed in there, that is all; not signed in, the person
// signs in as always, and the browser comes back here by itself. The server's half, and why it takes both this PC's
// device key and a signed-in browser: jobcount utils/phoneBrowserLink.js.
//
// The browser hands its one-minute code to 127.0.0.1, where only this PC can hear it, and the app proves with a secret
// it never sent (PKCE) that the code was asked for by it.
"use strict";
const http = require("http");
const { createHash, randomBytes, timingSafeEqual } = require("crypto");

const WAIT_MS = 15 * 60 * 1000; // a sign-in with a mailed code takes a while
const random = () => randomBytes(32).toString("base64url");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * @param {object} o
 * @param {(path: string, body?: object) => Promise<{ status: number, data: any }>} o.ask  asks the server with this
 *        PC's device key, through the browser profile Messages live in (the cookie it answers with stays there)
 * @param {(url: string) => void} o.openBrowser
 */
function createSignIn({ ask, openBrowser }) {
  let going = null; // { url, close, done }

  function stop() {
    if (going) going.close();
    going = null;
  }

  /** Resolves with { name } when the browser has signed the app in; rejects with words for the person. */
  async function start(origin) {
    if (going) {
      openBrowser(going.url); // pressed again: the same wait, the page once more
      return going.done;
    }
    const first = await ask("/phone-device/browser/start");
    if (first.status === 404) throw new Error("JobCount on the server doesn't know this sign-in yet: it needs its own update first.");
    if (first.status === 401) throw new Error("This PC is not paired with the shop any more. Unpair it in Settings and pair it again.");
    if (!first.data?.ok) throw new Error(first.data?.error || "The server didn't answer. Check the internet on this PC.");

    const secret = random(), state = random();
    const server = http.createServer();
    await new Promise((ok, no) => server.listen(0, "127.0.0.1", ok).once("error", no));
    const { port } = server.address();
    const url = `${origin}${first.data.path}?${new URLSearchParams({ d: first.data.deviceId, p: String(port), s: state, c: createHash("sha256").update(secret).digest("base64url") })}`;

    const mine = { url, close: () => {}, done: null };
    mine.done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(reject, new Error("Nobody signed in. Press the button to try again.")), WAIT_MS);
      let over = false;
      const finish = (how, what) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        server.close();
        server.closeIdleConnections();
        if (going === mine) going = null;
        how(what);
      };
      mine.close = () => finish(reject, Object.assign(new Error("Stopped"), { stopped: true }));
      server.on("request", async (req, res) => {
        const u = new URL(req.url, `http://127.0.0.1:${port}`);
        const answer = (status, words) => res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Connection: "close" }).end(`<!doctype html><meta charset="utf-8"><title>JobCount Phone</title><body style="font:500 17px/1.5 'Segoe UI',sans-serif;background:#EFEAF2;color:#25204A;padding:40px">${words}`);
        // Only the browser's own way back: this address, our state. Anything else on this PC that knocks gets nothing.
        if (over || req.method !== "GET" || u.pathname !== "/connected" || req.headers.host !== `127.0.0.1:${port}` || !same(u.searchParams.get("state") || "", state)) return answer(404, "Nothing here.");
        const got = await ask("/phone-device/browser/enter", { code: u.searchParams.get("code") || "", verifier: secret }).catch(() => ({ status: 0 }));
        if (got.data?.ok) {
          res.writeHead(302, { Location: `${origin}/phone-device/browser/done${u.searchParams.get("f") === "1" ? "?f=1" : ""}`, "Cache-Control": "no-store", Connection: "close" }).end();
          finish(resolve, { name: String(got.data.name || "").slice(0, 80) });
        } else {
          answer(200, "It didn't work. Go back to JobCount Phone and press the button again.");
          finish(reject, new Error(got.data?.error || "The server didn't answer. Try again."));
        }
      });
    });
    going = mine;
    openBrowser(url);
    return mine.done;
  }

  return { start, stop, waiting: () => !!going };
}

module.exports = { createSignIn };
