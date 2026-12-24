#!/usr/bin/env node
// scripts/draw-ringtones.js
//
//   npm run draw-ringtones      writes assets/ringtones/*.wav, the phone's rings
//
// The rings are written here as notes and played by small instruments of our own, so they belong to nobody else and lie
// in the app (the tunes among them are folk songs and old masters, free for everybody; a Soviet film song is not): a ring that had to be fetched from the server (up to 1.1.0) could be late, or silent when the internet was.
// Each file is one round, made to be played in a loop: what still sounds at its end goes on at its beginning. All of
// them are brought to one loudness, so the volume in Settings means the same for each (src/renderer/sound.js plays them).
"use strict";
const fs = require("fs");
const path = require("path");

const RATE = 44100;
const OUT = path.join(__dirname, "..", "assets", "ringtones");
const LOUD_DB = -15; // the loudest 400 ms of every ring
const PEAK = 0.89;

const NAMES = { C: 0, "C#": 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, Ab: 8, A: 9, Bb: 10, B: 11 };
const hz = (n) => { const m = /^([A-G][b#]?)(\d)$/.exec(n); return 440 * 2 ** ((NAMES[m[1]] + (Number(m[2]) - 4) * 12 - 9) / 12); };
const sin = (f, t) => Math.sin(2 * Math.PI * f * t);
const fall = (t, s) => Math.exp(-t / s);

// An instrument: how a note of `f` hertz moves the air `t` seconds after it was struck.
const marimba = (f) => { const long = 0.42 * Math.sqrt(440 / f); return (t) => sin(f, t) * fall(t, long) + 0.26 * sin(f * 3.98, t) * fall(t, 0.09) + 0.07 * sin(f * 9.4, t) * fall(t, 0.03); };
const crystal = (f) => (t) => 0.5 * (sin(f, t) + sin(f * 1.002, t)) * fall(t, 0.95) + 0.3 * sin(f * 2, t) * fall(t, 0.55) + 0.12 * sin(f * 3.01, t) * fall(t, 0.28) + 0.05 * sin(f * 5.4, t) * fall(t, 0.1);
const harp = (f) => { const parts = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => [k, Math.abs(Math.sin(Math.PI * k * 0.29)) / k ** 1.25, 0.95 / k ** 0.7]); return (t) => parts.reduce((s, [k, a, d]) => s + a * sin(f * k, t) * fall(t, d), 0); };
const keys = (f) => (t) => (Math.sin(2 * Math.PI * f * t + (0.25 + 1.1 * fall(t, 0.35)) * sin(f, t)) * fall(t, 1.0) + 0.1 * sin(f * 6, t) * fall(t, 0.05)) * (1 + 0.1 * sin(5.2, t));
const desk = (f) => (t) => sin(f, t) + 0.22 * sin(f * 2, t) + 0.09 * sin(f * 3, t);

// A brass cup inside an old telephone, struck by the hammer; a music box's comb; the beeper of the first mobiles.
const cup = (f) => (t) => sin(f, t) * fall(t, 0.4) + 0.5 * sin(f * 2.76, t) * fall(t, 0.17) + 0.2 * sin(f * 5.4, t) * fall(t, 0.06);
const comb = (f) => (t) => sin(f, t) * fall(t, 0.8) + 0.3 * sin(f * 2, t) * fall(t, 0.4) + 0.2 * sin(f * 6.27, t) * fall(t, 0.05);
const beeper = (f) => (t) => sin(f, t) + 0.22 * sin(f * 3, t) + 0.08 * sin(f * 5, t);

class Round {
  constructor(seconds) { this.air = new Float64Array(Math.round(seconds * RATE)); }
  /** Strikes a note; `len`: held that long and let go, else it dies away by itself. */
  play(instrument, note, at, loud = 1, len = 0) {
    const sound = instrument(typeof note === "string" ? hz(note) : note), n = Math.round((len || 4) * RATE), start = Math.round(at * RATE);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const edge = Math.min(1, t / 0.003) * (len ? Math.min(1, (len - t) / 0.02) : Math.min(1, (4 - t) / 0.2));
      this.air[(start + i) % this.air.length] += loud * edge * sound(t);
    }
    return this;
  }
  /** A tune: [note, how many beats] one after another; "-" is a rest. */
  tune(instrument, beat, notes, loud = 0.85, from = 0) {
    let at = from;
    for (const [note, beats] of notes) { if (note !== "-") this.play(instrument, note, at, loud * (Math.round(at / beat) % 2 ? 0.88 : 1)); at += beats * beat; }
    return this;
  }
  /** The hammer of an old telephone between its two cups. */
  bell(low, high, perSecond, from, seconds) {
    for (let i = 0; i < seconds * perSecond; i++) this.play(cup, i % 2 ? high : low, from + i / perSecond, 0.8 + 0.12 * Math.sin(i * 2.4));
    return this;
  }
  /** A small room: four echoes and two smears (Schroeder). Gone round twice, so the end runs into the beginning. */
  room(wet) {
    const n = this.air.length, back = new Float64Array(n);
    const echo = [1557, 1617, 1491, 1422].map((d) => ({ line: new Float64Array(d), i: 0, low: 0 }));
    const smear = [225, 556].map((d) => ({ line: new Float64Array(d), i: 0 }));
    for (let i = 0; i < n * 2; i++) {
      const x = this.air[i % n];
      let y = 0;
      for (const e of echo) { const o = e.line[e.i]; e.low = o * 0.7 + e.low * 0.3; e.line[e.i] = x + e.low * 0.78; e.i = (e.i + 1) % e.line.length; y += o / 4; }
      for (const s of smear) { const o = s.line[s.i]; s.line[s.i] = y + o * 0.5; y = o - y * 0.5; s.i = (s.i + 1) % s.line.length; }
      if (i >= n) back[i - n] = y;
    }
    for (let i = 0; i < n; i++) this.air[i] += wet * back[i];
    return this;
  }
  finish() {
    const win = Math.round(0.4 * RATE), n = this.air.length;
    let sum = 0, top = 0;
    for (let i = 0; i < n + win; i++) { sum += this.air[i % n] ** 2 - (i >= win ? this.air[i - win] ** 2 : 0); top = Math.max(top, sum / win); }
    const up = 10 ** (LOUD_DB / 20) / Math.sqrt(top), knee = 0.6, rest = PEAK - knee;
    return this.air.map((v) => { const x = v * up, a = Math.abs(x); return Math.sign(x) * (a <= knee ? a : knee + rest * Math.tanh((a - knee) / rest)); });
  }
}

const RINGS = {
  // Wood, a light step, G major: quick enough to be heard over a shop.
  marimba() {
    const s = 0.118, r = new Round(4.4);
    const tune = [[0, "G4"], [2, "D5"], [3, "B4"], [5, "D5"], [6, "G5"], [8, "E5"], [10, "D5"], [11, "B4"], [13, "D5"], [16, "C5"], [18, "E5"], [19, "G5"], [21, "E5"], [22, "A5"], [24, "G5"], [26, "E5"], [27, "D5"]];
    for (const [i, note] of tune) { r.play(marimba, note, i * s, i % 8 === 0 ? 1 : 0.82); r.play(marimba, hz(note) * 2, i * s, 0.2); }
    for (const [i, note] of [[0, "G3"], [6, "G3"], [16, "C4"], [22, "C4"]]) r.play(marimba, note, i * s, 0.7);
    return r.room(0.16);
  },
  // Glass bells that open upwards, twice.
  crystal() {
    const r = new Round(4.6);
    ["D5", "F#5", "A5", "C#6", "E6"].forEach((n, i) => r.play(crystal, n, i * 0.15, 0.8 + i * 0.05));
    ["C#6", "A5"].forEach((n, i) => r.play(crystal, n, 0.95 + i * 0.2, 0.7));
    ["G5", "B5", "D6", "F#6", "A6"].forEach((n, i) => r.play(crystal, n, 1.7 + i * 0.15, 0.75 + i * 0.03));
    r.play(crystal, "E6", 2.65, 0.6);
    return r.room(0.3);
  },
  // A hand drawn over the strings and back.
  harp() {
    const r = new Round(4.5);
    ["Eb4", "Bb4", "Eb5", "G5", "Bb5", "D6", "Eb6"].forEach((n, i) => r.play(harp, n, i * 0.095, 0.75 + i * 0.05));
    ["D6", "Bb5", "G5"].forEach((n, i) => r.play(harp, n, 0.92 + i * 0.16, 0.8));
    ["Ab4", "Eb5", "Ab5", "C6", "Eb6", "G6"].forEach((n, i) => r.play(harp, n, 1.75 + i * 0.095, 0.75 + i * 0.05));
    ["Eb6", "C6", "Bb5"].forEach((n, i) => r.play(harp, n, 2.55 + i * 0.16, 0.8));
    return r.room(0.24);
  },
  // An electric piano: two soft chords and a short answer over each.
  evening() {
    const r = new Round(4.8);
    ["F3", "C4", "E4", "G4", "A4"].forEach((n, i) => r.play(keys, n, i * 0.012, 0.42));
    [["G5", 0], ["A5", 0.3], ["C6", 0.6], ["A5", 1.05]].forEach(([n, t]) => r.play(keys, n, t, 0.8));
    ["D3", "A3", "C4", "F4", "E4"].forEach((n, i) => r.play(keys, n, 1.5 + i * 0.012, 0.42));
    [["A5", 1.5], ["G5", 1.8], ["E5", 2.1], ["G5", 2.55]].forEach(([n, t]) => r.play(keys, n, t, 0.8));
    return r.room(0.2);
  },
  // The dial telephone on the hall shelf of every Soviet flat: two brass cups and a quick hammer, one long ring.
  soviet() {
    return new Round(4).bell(1090, 1370, 23, 0, 1.15).room(0.12);
  },
  // An older, heavier one, in a wooden box: lower cups, a slower hand, ring and ring.
  rotary() {
    return new Round(4.2).bell(760, 960, 17, 0, 0.8).bell(760, 960, 17, 1.15, 0.8).room(0.22);
  },
  // "Коробейники", a folk song of 1861 (the whole world knows it from Tetris), on the marimba.
  korobeiniki() {
    const q = 0.3, r = new Round(5.7);
    const song = [["E5", 1], ["B4", 0.5], ["C5", 0.5], ["D5", 1], ["C5", 0.5], ["B4", 0.5], ["A4", 1], ["A4", 0.5], ["C5", 0.5], ["E5", 1], ["D5", 0.5], ["C5", 0.5], ["B4", 1.5], ["C5", 0.5], ["D5", 1], ["E5", 1], ["C5", 1], ["A4", 1], ["A4", 1]];
    r.tune(marimba, q, song, 0.95).tune(marimba, q, song.map(([n, b]) => [n.replace(/\d/, (d) => String(Number(d) + 1)), b]), 0.2);
    r.tune(marimba, q, [["E3", 1], ["E4", 1], ["E3", 1], ["E4", 1], ["A3", 1], ["A4", 1], ["A3", 1], ["A4", 1], ["E3", 1], ["E4", 1], ["E3", 1], ["E4", 1], ["A3", 1], ["E4", 1], ["A3", 1]], 0.4);
    return r.room(0.16);
  },
  // "Во поле берёза стояла", a folk song, on a music box.
  birch() {
    const e = 0.2, r = new Round(5.7);
    r.tune(comb, e, [["E5", 1], ["E5", 1], ["E5", 1], ["E5", 1], ["D5", 2], ["C5", 1], ["C5", 1], ["B4", 2], ["A4", 2], ["E5", 1], ["E5", 1], ["G5", 1], ["E5", 1], ["D5", 1], ["D5", 1], ["C5", 1], ["C5", 1], ["B4", 2], ["A4", 2]], 0.9);
    r.tune(comb, e, [["A3", 4], ["E4", 4], ["E4", 2], ["A3", 2], ["A3", 4], ["E4", 4], ["E4", 2], ["A3", 2]], 0.4);
    return r.room(0.26);
  },
  // "Щедрик" (Mykola Leontovych, 1916, after a folk carol), on glass bells.
  shchedryk() {
    const q = 0.28, r = new Round(5.2);
    for (let bar = 0; bar < 4; bar++) r.tune(crystal, q, [["G5", 1], ["F#5", 0.5], ["G5", 0.5], ["E5", 1]], 0.85, bar * 3 * q);
    ["E4", "D4", "C4", "B3"].forEach((n, i) => r.play(crystal, n, i * 3 * q, 0.45));
    r.tune(crystal, q, [["G5", 1], ["F#5", 0.5], ["G5", 0.5], ["E5", 1]], 0.6, 12 * q);
    return r.room(0.28);
  },
  // Beethoven's "Für Elise", on a music box.
  elise() {
    const s = 0.185, r = new Round(5.1);
    r.tune(comb, s, [["E5", 1], ["D#5", 1], ["E5", 1], ["D#5", 1], ["E5", 1], ["B4", 1], ["D5", 1], ["C5", 1], ["A4", 3], ["C4", 1], ["E4", 1], ["A4", 1], ["B4", 3], ["E4", 1], ["G#4", 1], ["B4", 1], ["C5", 3]], 0.9);
    r.tune(comb, s, [["A3", 1], ["E4", 1], ["A4", 1]], 0.35, 8 * s).tune(comb, s, [["E3", 1], ["E4", 1], ["G#4", 1]], 0.35, 14 * s).tune(comb, s, [["A3", 1], ["E4", 1], ["A4", 1]], 0.35, 20 * s);
    return r.room(0.26);
  },
  // The first mobiles: one thin voice in a hurry. A tune of our own.
  mobile() {
    const r = new Round(3.4), run = (notes, from) => notes.forEach((n, i) => r.play(beeper, n, from + i * 0.098, 0.7, 0.09));
    run(["G5", "C6", "E6", "G6", "E6", "C6", "D6", "G5"], 0);
    run(["A5", "D6", "F6", "A6", "F6", "D6", "E6", "C6"], 0.98);
    return r.room(0.06);
  },
  // The desk phone everybody knows, with the edges taken off: ring-ring, and a breath.
  desk() {
    const r = new Round(3.6);
    for (const from of [0, 0.95]) for (let i = 0; i < 10; i++) r.play(desk, i % 2 ? "C#6" : "A5", from + i * 0.066, 0.8, 0.062);
    return r.room(0.14);
  },
};

function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return b;
}

fs.mkdirSync(OUT, { recursive: true });
for (const [name, make] of Object.entries(RINGS)) {
  const s = make().finish();
  fs.writeFileSync(path.join(OUT, `${name}.wav`), wav(s));
  const rms = Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);
  console.log(`${name.padEnd(8)} ${(s.length / RATE).toFixed(1)} s   peak ${(20 * Math.log10(s.reduce((a, v) => Math.max(a, Math.abs(v)), 0))).toFixed(1)} dB   whole round ${(20 * Math.log10(rms)).toFixed(1)} dB   seam ${Math.abs(s[0] - s[s.length - 1]).toFixed(3)}`);
}
