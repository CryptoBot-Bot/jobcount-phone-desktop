#!/usr/bin/env node
// scripts/draw-icon.js
//
// Draws the app's mark: a white handset and a message bubble (calls and Messages) on JobCount's facets, the
// low-poly mesh its eagle and bear are made of. The same drawing as the phone app's (jobcount-phone-mobile
// tools/make-facets.mjs: same mesh, same seed), so the desktop and the phone carry one mark.
//
//   node scripts/draw-icon.js      writes assets/icon.svg        (48 px and up)
//                                         assets/icon-small.svg  (16 to 40 px: fewer, bigger facets, a bigger mark, no dots)
//                                         assets/icon-mono.svg   (white on nothing)
//
// Then scripts/build-icons.js turns them into the .ico and .png files. The mesh is the same every time.
"use strict";
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "..", "assets");

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// The logo's colours, from the chest to the back of the eagle.
const STOPS = [["#30396D", 0], ["#5B2E9E", 0.24], ["#704A8B", 0.42], ["#AA56A4", 0.6], ["#4E8F98", 0.82], ["#8FD8CC", 1]].map(([h, t]) => [rgb(h), t]);
const along = (t) => {
  const u = Math.max(0, Math.min(1, t));
  const i = Math.max(1, STOPS.findIndex(([, at]) => at >= u));
  const [a, ta] = STOPS[i - 1], [b, tb] = STOPS[i];
  return mix(a, b, (u - ta) / (tb - ta));
};
const lit = (c, s) => (s > 0 ? mix(c, [255, 255, 255], s) : mix(c, [12, 9, 34], -s));

// A grid of points shaken off its places, each cell cut into two triangles.
function mesh(size, step, colour) {
  const n = Math.ceil(size / step) + 1;
  const at = Array.from({ length: n + 1 }, (_, y) => Array.from({ length: n + 1 }, (_, x) => [(x - 0.5 + (rnd() - 0.5) * 0.72) * step, (y - 0.5 + (rnd() - 0.5) * 0.72) * step]));
  const out = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const [a, b, c, d] = [at[y][x], at[y][x + 1], at[y + 1][x + 1], at[y + 1][x]];
      for (const t of rnd() > 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) {
        const cx = (t[0][0] + t[1][0] + t[2][0]) / 3 / size, cy = (t[0][1] + t[1][1] + t[2][1]) / 3 / size;
        const f = "#" + colour(cx, cy).map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
        out.push(`<path d="M${t.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}Z" fill="${f}" stroke="${f}"/>`);
      }
    }
  return out.join("");
}

// The handset: Bootstrap Icons "telephone-fill" (MIT), a 16 x 16 drawing.
const HANDSET = "M1.885.511a1.745 1.745 0 0 1 2.61.163L6.29 2.98c.329.423.445.974.315 1.494l-.547 2.19a.68.68 0 0 0 .178.643l2.457 2.457a.68.68 0 0 0 .644.178l2.189-.547a1.75 1.75 0 0 1 1.494.315l2.306 1.794c.829.645.905 1.87.163 2.611l-1.034 1.034c-.74.74-1.846 1.065-2.877.702a18.6 18.6 0 0 1-7.01-4.42 18.6 18.6 0 0 1-4.42-7.009c-.362-1.03-.037-2.137.703-2.877z";
const DOTS = [617, 697, 777].map((x) => `<circle cx="${x}" cy="318" r="27"/>`).join("");
const bubble = '<rect x="530" y="202" width="334" height="232" rx="82" stroke="none"/><path d="M590 400L590 492L690 415Z" stroke-width="30"/>';
const handset = `<g transform="translate(152 322) scale(35)"><path d="${HANDSET}"/></g>`;
const svg = (defs, inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${defs ? `<defs>${defs}</defs>` : ""}${inside}</svg>\n`;
const write = (name, text) => {
  fs.writeFileSync(path.join(OUT, name), text);
  console.log("   assets/" + name + "  " + Math.round(text.length / 1024) + " KB");
};

const shadow = '<filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#160f3a" flood-opacity=".5"/></filter>';
const edge = '<linearGradient id="e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#0c0922" stop-opacity=".35"/></linearGradient>';
const tile = (r) => `<clipPath id="t"><rect width="1024" height="1024" rx="${r}"/></clipPath>`;

seed = 23;
const big = mesh(1024, 190, (x, y) => lit(along(0.1 + x * 0.42 + (1 - y) * 0.36), (rnd() - 0.62) * 0.34));
write("icon.svg", svg(shadow + edge + tile(230),
  `<g clip-path="url(#t)">${big}</g><rect x="7" y="7" width="1010" height="1010" rx="224" fill="none" stroke="url(#e)" stroke-width="14"/>` +
  `<g filter="url(#s)" fill="#fff">${handset}</g><g filter="url(#s)" fill="#fff" stroke="#fff" stroke-linejoin="round">${bubble}</g><g fill="#5B21B6">${DOTS}</g>`));

// Small: at 16 px a facet is a smudge and a dot is nothing. Big facets, deeper colours, the mark up to the edges.
seed = 11;
const few = mesh(1024, 420, (x, y) => lit(along(0.12 + x * 0.36 + (1 - y) * 0.3), (rnd() - 0.8) * 0.3));
write("icon-small.svg", svg(tile(200),
  `<g clip-path="url(#t)">${few}</g><g fill="#fff" stroke="#fff" stroke-linejoin="round" transform="translate(512 512) scale(1.17) translate(-510 -540)">${handset}${bubble}</g>`));

write("icon-mono.svg", svg(`<mask id="d"><rect width="1024" height="1024" fill="#fff"/><g fill="#000">${DOTS}</g></mask>`,
  `<g fill="#fff" stroke="none">${handset}</g><g mask="url(#d)" fill="#fff" stroke="#fff" stroke-linejoin="round">${bubble}</g>`));
