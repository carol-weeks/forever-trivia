// SPDX-License-Identifier: AGPL-3.0-or-later
// Forever Trivia: every sound is made here, by a small
// synthesizer, at 48,000 samples a second in stereo. The Linux app saves them
// as 24-bit WAV files; the phone, Windows and web app plays them with Web Audio.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
"use strict";
function SonaSoundKit() {
var SOUND_RATE = 48000;
function sbuf(sec) { var n = Math.max(1, Math.ceil(sec * SOUND_RATE)); return { l: new Float32Array(n), r: new Float32Array(n) }; }
function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
var WAVES = {
  square: function (x) { return x < 0.5 ? 0.55 : -0.55; },
  pulse: function (x) { return x < 0.25 ? 0.55 : -0.55; },
  tri: function (x) { return 4 * Math.abs(x - 0.5) - 1; },
  saw: function (x) { return 2 * x - 1; },
  sine: function (x) { return Math.sin(6.2832 * x); }
};
function tone(b, t0, dur, f0, f1, kind, vol, pan, env, vib) {
  var R = SOUND_RATE, s0 = Math.floor(t0 * R), n = Math.min(Math.floor(dur * R), b.l.length - s0);
  if (n <= 0) return;
  var w = WAVES[kind] || WAVES.sine, L = b.l, Rr = b.r;
  var gl = vol * Math.min(1, 1 - (pan || 0)), gr = vol * Math.min(1, 1 + (pan || 0));
  var full = Math.floor(dur * R);
  var att = env === "pad" ? Math.min(0.25, dur / 3) * R : 0.004 * R, rel = Math.min(0.06, dur / 4) * R;
  var decay = env === "pluck" ? Math.exp(-5 / full) : 1, df = (f1 - f0) / full / R;
  var ph = 0, e2 = 1, f = f0 / R, vm = 1;
  for (var i = 0; i < n; i++) {
    if (vib && (i & 31) === 0) vm = 1 + vib * Math.sin(2 * Math.PI * 5.5 * i / R);
    ph += f * vm; if (ph >= 1) ph -= 1;
    f += df;
    var e = e2; e2 *= decay;
    if (i < att) e *= i / att;
    if (i > full - rel) e *= (full - i) / rel;
    var v = w(ph) * e, k = s0 + i;
    L[k] += v * gl; Rr[k] += v * gr;
  }
}
function noise(b, t0, dur, vol, pan, bright, decay) {
  var R = SOUND_RATE, s0 = Math.floor(t0 * R), n = Math.floor(dur * R);
  var last = 0, seed = 12345 + s0;
  var gl = vol * Math.min(1, 1 - (pan || 0)), gr = vol * Math.min(1, 1 + (pan || 0));
  for (var i = 0; i < n; i++) {
    var k = s0 + i; if (k >= b.l.length) break;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    var w = seed / 0x3fffffff - 1;
    var v = bright ? w - last * 0.9 : last * 0.9 + w * 0.1 * 3;
    last = w;
    var e = Math.exp(-(decay || 8) * i / R) * (i < 48 ? i / 48 : 1) * (i > n - 200 ? (n - i) / 200 : 1);
    b.l[k] += v * e * gl; b.r[k] += v * e * gr;
  }
}
function arp(b, t0, notes, step, kind, vol, pan, len) { notes.forEach(function (m, i) { tone(b, t0 + i * step, len || step * 1.6, mtof(m), mtof(m), kind, vol, pan, "pluck"); }); }

// ---- Sound effects (all made here; the tunes are our own) ----------------------------------
var SOUND_GUIDE = {
  click: "a soft tick when you press a button", hello: "a doorbell chime when you sign in", right: "a bright chime for a right answer",
  wrong: "a low boing for a wrong answer", reveal: "a ding as a question appears", dice: "the die rattling and landing", move: "footsteps as your token moves",
  star: "a sparkling chime when you win a star or reach a star space", fanfare: "trumpets for the start of a game and for a win", applause: "applause",
  badge: "a pop and chimes for an achievement", goal: "a rising chime for a daily goal", levelup: "a rising scale for the final question"
};
var SOUNDS = {
  click: function (b) { tone(b, 0, 0.04, 1400, 1200, "sine", 0.25, 0, "pluck"); },
  hello: function (b) { tone(b, 0, 0.6, mtof(76), mtof(76), "sine", 0.3, -0.3, "pluck"); tone(b, 0.3, 0.9, mtof(72), mtof(72), "sine", 0.3, 0.3, "pluck"); },
  right: function (b) { arp(b, 0, [72, 76, 79, 84], 0.07, "tri", 0.35, 0.2); tone(b, 0.28, 0.35, mtof(88), mtof(88), "sine", 0.18, -0.2, "pluck"); },
  wrong: function (b) { tone(b, 0, 0.3, 330, 180, "tri", 0.35, 0, "pluck", 0.03); tone(b, 0.05, 0.3, 335, 185, "tri", 0.2, 0.3, "pluck", 0.03); },
  reveal: function (b) { tone(b, 0, 0.5, mtof(88), mtof(88), "sine", 0.3, 0, "pluck"); tone(b, 0, 0.5, mtof(100), mtof(100), "sine", 0.08, 0.3, "pluck"); },
  dice: function (b) { for (var i = 0; i < 9; i++) { var t = i * 0.045 + (i % 3) * 0.01; noise(b, t, 0.03, 0.35, (i % 2 ? 0.5 : -0.5), true, 90); tone(b, t, 0.03, 900 + i * 40, 700, "sine", 0.1, 0, "pluck"); } noise(b, 0.5, 0.05, 0.5, 0, false, 50); tone(b, 0.5, 0.08, 220, 140, "sine", 0.4, 0, "pluck"); },
  move: function (b) { for (var i = 0; i < 4; i++) { noise(b, i * 0.11, 0.05, 0.3, (i % 2 ? 0.4 : -0.4), false, 50); tone(b, i * 0.11, 0.05, 180, 120, "sine", 0.25, 0, "pluck"); } },
  star: function (b) { for (var i = 0; i < 7; i++) tone(b, i * 0.05, 0.5, mtof(84 + [0, 4, 7, 12, 16, 19, 24][i]), mtof(84 + [0, 4, 7, 12, 16, 19, 24][i]), "sine", 0.16, -0.8 + i * 0.27, "pluck"); noise(b, 0, 0.6, 0.05, 0, true, 5); },
  fanfare: function (b) {
    var m = [[64, 0, 0.12], [67, 0.12, 0.12], [72, 0.24, 0.24], [71, 0.48, 0.12], [72, 0.6, 0.12], [76, 0.72, 0.7]];
    m.forEach(function (x) { tone(b, x[1], x[2], mtof(x[0]), mtof(x[0]), "saw", 0.15, -0.3, "", 0.006); tone(b, x[1], x[2], mtof(x[0] - 12), mtof(x[0] - 12), "square", 0.09, 0.3); });
    kick(b, 0, 0.6); snare(b, 0.24, 0.25); kick(b, 0.48, 0.6); snare(b, 0.72, 0.3); noise(b, 0.72, 0.9, 0.12, 0, true, 3);
  },
  applause: function (b) { for (var i = 0; i < 70; i++) { var t = (i * 0.0277) % 1.6 + (i % 7) * 0.005; noise(b, t, 0.05, 0.12, ((i * 37) % 20) / 10 - 1, true, 60); } },
  badge: function (b) { tone(b, 0, 0.08, 300, 900, "sine", 0.4, 0, "pluck"); arp(b, 0.08, [84, 88, 91, 96], 0.06, "tri", 0.22, 0.3); },
  goal: function (b) { arp(b, 0, [67, 72, 76, 79, 84], 0.08, "sine", 0.28, 0); tone(b, 0.4, 0.6, mtof(88), mtof(88), "tri", 0.15, 0, "pluck"); },
  levelup: function (b) { for (var i = 0; i < 12; i++) tone(b, i * 0.06, 0.12, mtof(60 + i * 2), mtof(60 + i * 2), "square", 0.12, -0.8 + i * 0.15, "pluck"); tone(b, 0.72, 0.6, mtof(84), mtof(84), "saw", 0.12, 0, "", 0.01); }
};
var SOUND_LEN = { fanfare: 1.8, applause: 1.8, levelup: 1.4, hello: 1.3, dice: 0.7, move: 0.5, star: 0.9, goal: 1.1, right: 0.7, wrong: 0.4, reveal: 0.6, badge: 0.5 };
var SOUND_NAMES = Object.keys(SOUNDS);
function finish(b) { for (var c = 0; c < 2; c++) { var ch = c ? b.r : b.l; for (var i = 0; i < ch.length; i++) ch[i] = Math.tanh(ch[i] * 1.1) * 0.92; } return b; }
function makeSound(name) { var b = sbuf(SOUND_LEN[name] || 0.6); if (SOUNDS[name]) SOUNDS[name](b); return finish(b); }

function kick(b, t, v) { tone(b, t, 0.18, 120, 40, "sine", v || 0.7, 0, "pluck"); }
function snare(b, t, v, p) { noise(b, t, 0.14, v || 0.25, p || 0, true, 22); tone(b, t, 0.08, 220, 180, "tri", (v || 0.25) * 0.6, 0, "pluck"); }

// 24-bit PCM WAV, 48,000 Hz, two channels.
function wavBytes(b) {
  var n = b.l.length, data = n * 6, out = new Uint8Array(44 + data), v = new DataView(out.buffer);
  var str = function (o, s) { for (var i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, "RIFF"); v.setUint32(4, 36 + data, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, SOUND_RATE, true); v.setUint32(28, SOUND_RATE * 6, true); v.setUint16(32, 6, true); v.setUint16(34, 24, true);
  str(36, "data"); v.setUint32(40, data, true);
  var o = 44;
  for (var i = 0; i < n; i++) for (var c = 0; c < 2; c++) {
    var ch = c ? b.r : b.l;
    var s = Math.round(Math.max(-1, Math.min(1, ch[i])) * 8388607); if (s < 0) s += 16777216;
    out[o++] = s & 255; out[o++] = (s >> 8) & 255; out[o++] = (s >> 16) & 255;
  }
  return out;
}
return { SOUND_RATE: SOUND_RATE, SOUND_GUIDE: SOUND_GUIDE, SOUND_NAMES: SOUND_NAMES, makeSound: makeSound, wavBytes: wavBytes };
}
var SK = SonaSoundKit();
