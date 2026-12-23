#!/usr/bin/env node
// scripts/build-icons.js
//
// Turns the drawings of the mark (assets/icon*.svg, made by scripts/draw-icon.js) into what Windows, the tray and
// electron-builder need:
//
//   assets/icon.png          512 x 512 (Linux, macOS, and the window when there is no .ico)
//   assets/icon.ico          16 to 256; up to 40 px from icon-small.svg, which stays readable that small
//   assets/tray.png, @2x     the tray icon: 16 px, and 32 for a screen at 200%
//   assets/tray-unread.png   the same with a red mark: there are texts nobody has read
//
// Runs as a `prebuild`/`prerelease`/`prestart`/`predev` hook (see package.json). The SVGs are the source of truth;
// everything made here is in .gitignore.
//   node scripts/build-icons.js --sheet <file.png>    also one picture with every size, to look at
"use strict";

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const pngToIco = require("png-to-ico");

const ASSETS = path.resolve(__dirname, "..", "assets");
const at = (f) => path.join(ASSETS, f);
const SMALL_UP_TO = 40;

// Drawn large and made smaller: the small sizes keep clean edges.
async function draw(size, { badge = false } = {}) {
  const from = fs.readFileSync(at(size <= SMALL_UP_TO ? "icon-small.svg" : "icon.svg"));
  let img = sharp(await sharp(from).resize(1024, 1024).png().toBuffer());
  if (badge) {
    const dot = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><circle cx="770" cy="770" r="254" fill="#fff"/><circle cx="770" cy="770" r="200" fill="#E0315A"/></svg>');
    img = sharp(await img.composite([{ input: dot }]).png().toBuffer());
  }
  return img.resize(size, size, { kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer();
}

async function main() {
  for (const f of ["icon.svg", "icon-small.svg"]) {
    if (!fs.existsSync(at(f))) throw new Error(`missing assets/${f}: run node scripts/draw-icon.js`);
  }
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const pictures = await Promise.all(sizes.map((s) => draw(s)));
  fs.writeFileSync(at("icon.ico"), await pngToIco(pictures));
  fs.writeFileSync(at("icon.png"), await draw(512));
  fs.writeFileSync(at("tray.png"), await draw(16));
  fs.writeFileSync(at("tray@2x.png"), await draw(32));
  fs.writeFileSync(at("tray-unread.png"), await draw(16, { badge: true }));
  fs.writeFileSync(at("tray-unread@2x.png"), await draw(32, { badge: true }));
  console.log("[build-icons] icon.ico (" + sizes.join(", ") + "), icon.png, tray.png, tray-unread.png");

  const i = process.argv.indexOf("--sheet");
  if (i > 0 && process.argv[i + 1]) {
    const row = [256, 128, 64, 48, 40, 32, 24, 20, 16];
    const W = row.reduce((a, s) => a + s + 24, 24);
    const parts = [];
    let x = 24;
    for (const s of row) {
      const one = await draw(s);
      parts.push({ input: one, left: x, top: 24 }, { input: one, left: x, top: 24 + 256 + 24 });
      x += s + 24;
    }
    parts.unshift({ input: { create: { width: W, height: 304, channels: 3, background: "#1f1f1f" } }, left: 0, top: 292 });
    // The smallest ones three times as big, pixel for pixel: what the eye gets on the taskbar.
    let zx = 480;
    for (const s of [32, 24, 16]) {
      parts.push({ input: await sharp(await draw(s)).resize(s * 5, s * 5, { kernel: "nearest" }).png().toBuffer(), left: zx, top: 100 });
      parts.push({ input: await sharp(await draw(s, { badge: s !== 24 })).resize(s * 5, s * 5, { kernel: "nearest" }).png().toBuffer(), left: zx, top: 380 });
      zx += s * 5 + 16;
    }
    await sharp({ create: { width: Math.max(W, zx + 10), height: 596, channels: 3, background: "#e9e9ee" } }).composite(parts).png().toFile(process.argv[i + 1]);
  }
}

main().catch((e) => {
  console.error("[build-icons] failed:", e.message);
  process.exit(1);
});
