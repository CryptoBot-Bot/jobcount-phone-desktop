// scripts/preview/signInShop.js
//
// The demo shop has no sign-in page. This stands in front of it and has one, so the way into Messages can be tried
// as a person goes through it (scripts/checkApp.js): the page itself is the real site's, borrowed from the JobCount
// running on this PC (or SIGN_IN_LOOK=https://…) when there is one (only looked at; what is typed never goes there), else a plain form.
//
//   sam / right       the owner: signed in, and sent to another page of the site first, as the real one does
//   guest / right     an account that doesn't open this shop's Messages (404, as the real one answers)
//   anything else     "Username or password is incorrect"
//   POST /__sign-out  every sign-in ends, as when it runs out
"use strict";
const http = require("http");
const net = require("net");

const PLAIN = '<!doctype html><title>Sign in</title><main class="container"><div class="login-card"><form action="/login" method="POST"><input class="form-control" id="username" name="username"><input class="form-control" id="password" name="password" type="password"><button class="login-submit">Sign in</button></form></div></main>';

const LOOK = process.env.SIGN_IN_LOOK || "http://localhost:4000"; // whose sign-in page to borrow

async function signInShop(behind, port) {
  const back = new URL(behind);
  const real = await fetch(LOOK + "/login", { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.text() : PLAIN), () => PLAIN);
  let ended = 0, guests = new Set();
  const cookieOf = (req) => (/(?:^|; )session=([^;]+)/.exec(req.headers.cookie || "") || [])[1] || "";
  const gone = new Set(), seen = new Set();

  const server = http.createServer((req, res) => {
    const path = req.url.split("?")[0];
    const c = cookieOf(req);
    if (c) seen.add(c);
    if (path === "/__sign-out") { for (const s of seen) gone.add(s); ended++; return res.end("ok"); }
    if (path === "/forgot") return fetch(LOOK + "/forgot").then((r) => r.text(), () => PLAIN).then((t) => res.writeHead(200, { "content-type": "text/html" }).end(t));
    if (path === "/login" && req.method === "GET") return res.writeHead(200, { "content-type": "text/html" }).end(real);
    if (path === "/login" && req.method === "POST") {
      let body = "";
      req.on("data", (b) => (body += b));
      return req.on("end", async () => {
        const f = new URLSearchParams(body);
        if (f.get("password") !== "right" || !/^(sam|guest)$/.test(f.get("username"))) return res.writeHead(401, { "content-type": "text/html" }).end(real.replace("</form>", '</form><p id="wrong">Username or password is incorrect</p>'));
        const r = await fetch(behind + "/__sandbox/sign-in", { redirect: "manual" });
        const set = r.headers.get("set-cookie");
        if (f.get("username") === "guest") guests.add(/session=([^;]+)/.exec(set)[1]);
        res.writeHead(302, { "set-cookie": set, location: "/automotive/first-page" }).end();
      });
    }
    if (path === "/automotive/first-page") return res.writeHead(200, { "content-type": "text/html" }).end("<h1>The site's own first page</h1>");
    if (gone.has(c) && path.startsWith("/mechanic-manager/")) return res.writeHead(302, { location: "/login" }).end();
    if (guests.has(c) && path.startsWith("/mechanic-manager/")) return res.writeHead(404, { "content-type": "text/html" }).end("Page Not Found");
    const on = http.request({ host: back.hostname, port: back.port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    on.on("error", () => res.writeHead(502).end());
    req.pipe(on);
  });
  server.on("upgrade", (req, socket, head) => {
    const to = net.connect(back.port, back.hostname, () => {
      to.write(`${req.method} ${req.url} HTTP/1.1\r\n` + req.rawHeaders.reduce((a, v, i) => a + (i % 2 ? v + "\r\n" : v + ": "), "") + "\r\n");
      to.write(head);
      socket.pipe(to).pipe(socket);
    });
    for (const s of [to, socket]) s.on("error", () => { to.destroy(); socket.destroy(); });
  });
  await new Promise((ok, no) => server.listen(port, "127.0.0.1", ok).on("error", no));
  return { url: `http://127.0.0.1:${port}`, real: real !== PLAIN, close: () => { server.closeAllConnections(); server.close(); }, open: () => new Promise((ok) => server.listen(port, "127.0.0.1", ok)) };
}

module.exports = { signInShop };
