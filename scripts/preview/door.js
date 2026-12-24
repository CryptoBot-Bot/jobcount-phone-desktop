// scripts/preview/door.js
//
// A door in front of the demo shop that can be shut and opened again: the server that doesn't answer, the internet that
// went away (scripts/checkApp.js). Everything passes through it as it is, live connections too.
"use strict";
const http = require("http");
const net = require("net");

async function door(behind, port) {
  const back = new URL(behind);
  const live = new Set();
  const server = http.createServer((req, res) => {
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
    for (const s of [to, socket]) { live.add(s); s.on("close", () => live.delete(s)); s.on("error", () => { to.destroy(); socket.destroy(); }); }
  });
  const open = () => new Promise((ok, no) => server.listen(port, "127.0.0.1", ok).once("error", no));
  await open();
  return { url: `http://127.0.0.1:${port}`, open, shut() { for (const s of live) s.destroy(); server.closeAllConnections(); server.close(); } };
}

module.exports = { door };
