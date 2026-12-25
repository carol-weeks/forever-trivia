// SPDX-License-Identifier: AGPL-3.0-or-later
// Forever Trivia: a robot plays the board game and Quick Questions many times, with 1 to 4
// players, typed and multiple choice answers, and checks every screen, the points,
// the daily goals, the achievements and saving. Run: node tests/test_trivia.js
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const www = path.join(__dirname, "..", "www");
const c = { console, Math, Date, JSON, String, Number, Array, Object, RegExp, parseInt, parseFloat, isNaN, Error };
vm.createContext(c);
for (const f of ["questions.js", "forever.js"]) vm.runInContext(fs.readFileSync(path.join(www, f), "utf8"), c, { filename: f });
const G = vm.runInContext("({ CATEGORIES, QUESTIONS, ACHIEVEMENTS, GOALS, matches, normal, newRecord, fixRecord, applyEvent, dailyGoals, goalsText, Session, newGame, savedLine, spaceAt, spaceText, timeBonus, answerSeconds, makeRng, HELP_TEXT })", c);
let fails = 0, screens = 0;
function ok(v, m) { if (!v) { fails++; if (fails < 30) console.log("FAIL:", m); } }

// ---- the questions
let total = 0;
const seen = new Set();
for (const cat of G.CATEGORIES) {
  const qs = G.QUESTIONS[cat.id];
  ok(qs && qs.length >= 50, cat.name + " has 50 questions");
  for (const q of qs) {
    total++;
    ok(!seen.has(q[0]), "question only once: " + q[0]); seen.add(q[0]);
    ok(typeof q[1] === "string" && Array.isArray(q[2]) && q[2].length === 3, "answer and three wrong answers: " + q[0]);
    ok(new Set([q[1]].concat(q[2]).map(x => x.toLowerCase())).size === 4, "four different choices: " + q[0]);
    ok(G.matches(q[1], [q[1]].concat(q.slice(3))), "the answer matches itself: " + q[0]);
    for (const w of q[2]) ok(!G.matches(w, [q[1]].concat(q.slice(3))), "a wrong answer is not accepted: " + w + " for " + q[0]);
  }
}
ok(G.matches("what is paris", ["Paris"]) && G.matches("Jupitor", ["Jupiter"]) && !G.matches("13", ["12"]) && G.matches("26.2 miles", ["26.2 miles"]), "typed answers");
ok(G.timeBonus(3) === 100 && G.timeBonus(9) === 75 && G.timeBonus(15) === 50 && G.timeBonus(30) === 25 && G.timeBonus(60) === 0 && G.timeBonus(null) === 0, "time bonus steps");
ok(G.answerSeconds(10000, "x".repeat(70)) === 5, "reading time is taken off the clock");
ok(G.spaceAt(0).type === "star" && G.spaceAt(7).cat === "screen" && G.spaceAt(3).type === "again", "board spaces");
for (let i = 0; i < 42; i++) ok(!/undefined/.test(G.spaceText(i)), "space text " + i);

// ---- an answer key for the smart robot
const key = {};
for (const cat of G.CATEGORIES) for (const q of G.QUESTIONS[cat.id]) key[q[0]] = q[1];
function rightFor(s) { return s.question ? key[s.question] : null; }
function act(s, rng, smart) {
  screens++;
  ok(s.title && s.text && s.text.length > 5, "screen has words");
  ok(!/undefined|NaN|\[object|null/.test(s.text + s.title + s.choices.map(x => x.label).join("|")), "no broken words: " + s.text.slice(0, 150));
  ok(s.done || s.choices.length || s.input, "something to do: " + s.text.slice(0, 100));
  const ms = Math.floor(rng() * 40000);
  const right = rightFor(s);
  const knows = smart || rng() < 0.55;
  if (s.input && (smart || rng() < 0.8)) return { t: knows && right ? right : ["paris", "mars", "1945", "no idea"][Math.floor(rng() * 4)], ms };
  let idx = -1;
  if (knows && right) idx = s.choices.findIndex(x => x.label === right);
  if (idx < 0) {
    const real = s.choices.map((x, i) => i).filter(i => !/^Hear |^I don't know|^End the game|^No, keep/.test(s.choices[i].label));
    const pool = rng() < 0.01 || !real.length ? s.choices.map((x, i) => i) : real;
    idx = pool[Math.floor(rng() * pool.length)];
  }
  return { c: idx, ms };
}
const NAMES = ["Carol", "Josh", "Ann", "Grace"];
function playOnce(mode, settings, seed, smart, n) {
  const players = NAMES.slice(0, n).map(name => ({ name, rec: G.newRecord() })), rng = G.makeRng(seed);
  const game = G.newGame(mode, settings, players.map(p => ({ name: p.name })), seed * 13 + 5);
  const sess = new G.Session(game, players, () => {});
  let steps = 0, stopAt = 3 + Math.floor(rng() * 40);
  while (!sess.screen.done && steps++ < 4000) {
    const m = act(sess.screen, rng, smart);
    const next = m.t !== undefined ? sess.type(m.t, m.ms) : sess.choose(m.c, m.ms);
    if (steps === stopAt && !next.done) {
      const again = new G.Session(JSON.parse(JSON.stringify(game)), players.map(p => ({ name: p.name, rec: JSON.parse(JSON.stringify(p.rec)) })), () => {});
      // Goal and achievement messages are only said once, so compare the screen without them.
      ok(again.screen.title === next.title && JSON.stringify(again.screen.choices.map(x => x.label)) === JSON.stringify(next.choices.map(x => x.label)) && !!again.screen.input === !!next.input, mode + " continues exactly from a saved game (" + n + " players)");
    }
  }
  ok(sess.screen.done, mode + " finished (seed " + seed + ", " + n + " players, " + steps + " steps)");
  act(sess.screen, rng, smart);
  for (const p of players) {
    ok(p.rec.history.length === 1, mode + ": " + p.name + "'s game was saved");
    // In the board game a right answer rolls again, so a strong first player may win before others play.
    if (mode === "quick" || (p === players[0] && !/ends early/.test(sess.screen.text))) ok(p.rec.right + p.rec.wrong > 0 && p.rec.points >= 0, mode + ": " + p.name + " answered and has points");
  }
  if (n > 1) ok(players.every(p => sess.screen.text.indexOf(p.name) >= 0), mode + " standings name every player");
  return players;
}
let seed = 1, games = 0, wins = 0;
for (const mode of ["board", "quick"]) for (const n of [1, 2, 3, 4]) for (const answers of ["type", "choose"]) for (const length of ["Quick", "Full"]) for (let k = 0; k < 6; k++) {
  const ps = playOnce(mode, { answers, length }, seed++, k % 2 === 0, n);
  games++; if (ps.some(p => p.rec.wins)) wins++;
}
// A player who knows every answer and answers fast gets top points.
const fast = playOnce("quick", { answers: "type", length: "Full" }, 999, true, 1)[0].rec;
ok(fast.right === 10 && fast.wrong === 0 && fast.points >= 1000, "ten right in Quick Questions: " + fast.points + " points");
ok(fast.achievements.indexOf("quizperfect") >= 0 && fast.achievements.indexOf("first") >= 0, "achievements for a perfect round");
// Daily goals: three a day, the same for everyone, finished by playing.
const r = G.newRecord(), d = G.dailyGoals(r, "2026-12-25");
ok(d.goals.length === 3 && new Set(d.goals.map(g => g.id)).size === 3, "three different goals a day");
ok(JSON.stringify(G.dailyGoals(G.newRecord(), "2026-12-25").goals.map(g => g.id)) === JSON.stringify(d.goals.map(g => g.id)), "everyone gets the same goals that day");
let msgs = [];
for (let i = 0; i < 30; i++) msgs = msgs.concat(G.applyEvent(r, { type: "answer", ok: true, cat: d.goals.find(g => g.cat) ? d.goals.find(g => g.cat).cat : "places", sec: 2, star: true, streak: i + 1, points: 200 }, "2026-12-25"));
msgs = msgs.concat(G.applyEvent(r, { type: "quiz", right: 10, of: 10, players: 1, points: 2000 }, "2026-12-25"));
msgs = msgs.concat(G.applyEvent(r, { type: "game", won: true, full: true, perfect: true, players: 4, points: 3000 }, "2026-12-25"));
ok(r.daily.goals.every(g => g.done), "all goals done by playing: " + G.goalsText(r, "2026-12-25"));
ok(msgs.some(m => /All three daily goals/.test(m)) && r.goalStreak === 1, "goal streak starts");
G.applyEvent(r, { type: "quiz", right: 10, of: 10, players: 1, points: 0 }, "2026-12-26");
ok(r.daily.day === "2026-12-26" && r.daily.goals.length === 3, "new goals the next day");
ok(G.ACHIEVEMENTS.length >= 25 && r.achievements.length >= 10, "achievements earned: " + r.achievements.length + " of " + G.ACHIEVEMENTS.length);
ok(G.fixRecord({ points: "x" }).points === 0, "broken records are fixed");
ok(G.HELP_TEXT.length > 1000, "help text");
console.log(fails ? "FAILED " + fails : "OK: " + total + " questions checked; " + games + " games with 1 to 4 players (" + wins + " won), " + screens + " screens, goals, achievements and saving");
process.exit(fails ? 1 : 0);
