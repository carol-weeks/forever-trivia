// SPDX-License-Identifier: AGPL-3.0-or-later
// Forever Trivia: the game engine. It has no windows of its own; each step returns a "screen":
//   { title, text, choices: [{ label, go(ms) }], input: { label, go(text, ms) }, timed, keepTime, sound, sounds, done }
// ms is how long the player took to answer, measured by the app from when the question appeared.
// The Linux app (GTK) and the phone, Windows and web app show the screens and speak them.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
"use strict";
var APP_NAME = "Forever Trivia", VERSION = "1.0.0", HOST = "Sunny";

// ---- small helpers ---------------------------------------------------------------------------
function makeRng(seed) {
  var s = seed >>> 0;
  return function () { s = (s + 0x6d2b79f5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function ri(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
function pick(rng, a) { return a[Math.floor(rng() * a.length)]; }
function shuffle(rng, a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function commas(n) { var s = String(Math.round(Math.abs(n))); return (n < 0 ? "-" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function listAnd(a) { return a.length < 2 ? (a[0] || "") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
function choice(label, go) { return { label: label, go: go }; }
function screen(title, text, choices, extra) { var s = { title: title, text: text, choices: choices || [] }; for (var k in extra || {}) s[k] = extra[k]; return s; }
function today() { var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
function catById(id) { for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i]; return null; }
var CHEERS = ["Right!", "That's right!", "Correct!", "Well done!", "Yes, indeed!", "Brilliant!", "You got it!"];
var OOPS = ["Sorry, not quite.", "Oh, that's not it.", "Not this time.", "Close, but no."];

// ---- checking a typed answer: small spelling slips are forgiven ----------------------------------
function normal(s) {
  s = String(s || "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9. ]+/g, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^(what|who|where|when) (is|are|was|were) /, "").replace(/^(i think|is it|its|it is) /, "");
  s = s.replace(/^(the|a|an) /, "");
  return s.trim();
}
function lev(a, b) {
  if (a === b) return 0;
  var m = a.length, n = b.length, d = [], i, j;
  for (j = 0; j <= n; j++) d[j] = j;
  for (i = 1; i <= m; i++) { var prev = d[0]; d[0] = i; for (j = 1; j <= n; j++) { var t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
  return d[n];
}
// Each word is checked on its own: numbers and very short words must be exact, and longer
// words may have one small slip (two for words of 11 letters or more).
function wordsMatch(t, a) {
  var tw = t.split(" "), aw = a.split(" ");
  if (tw.length !== aw.length) return false;
  for (var i = 0; i < aw.length; i++) {
    var x = tw[i], y = aw[i];
    if (x === y || x.replace(/s$/, "") === y.replace(/s$/, "")) continue;
    if (/\d/.test(y) || y.length <= 4) return false;
    if (x.charAt(0) !== y.charAt(0) || lev(x, y) > (y.length >= 11 ? 2 : 1)) return false;
  }
  return true;
}
function matches(typed, accepted) {
  var t = normal(typed); if (!t) return false;
  for (var i = 0; i < accepted.length; i++) {
    var a = normal(accepted[i]); if (!a) continue;
    if (t === a || t.replace(/[, ]/g, "") === a.replace(/[, ]/g, "")) return true;
    if (wordsMatch(t, a)) return true;
  }
  return false;
}

// ---- points: 100 for a right answer, 200 for a star question, 500 for the final question,
// plus a time bonus. The clock gives everyone time to hear the question read first.
var BASE_POINTS = { normal: 100, star: 200, final: 500, quick: 100 };
function readingSeconds(question) { return question.length / 14; }
function answerSeconds(ms, question) { return typeof ms === "number" && ms >= 0 ? Math.max(0, ms / 1000 - readingSeconds(question)) : null; }
function timeBonus(sec) { return sec === null ? 0 : sec <= 5 ? 100 : sec <= 10 ? 75 : sec <= 20 ? 50 : sec <= 40 ? 25 : 0; }
function secondsText(sec) { var s = Math.round(sec); return s <= 0 ? "right away" : "in " + s + " second" + (s === 1 ? "" : "s"); }

// ---- the board: 42 spaces in a ring. Every seventh space is a star space for one category,
// spaces 3, 10, 17 and so on say Roll Again, and the rest ask a question in a category.
var RING = 42;
function spaceAt(i) {
  if (i % 7 === 0) return { type: "star", cat: CATEGORIES[i / 7].id };
  if (i % 7 === 3) return { type: "again" };
  return { type: "cat", cat: CATEGORIES[(i + 2 * Math.floor(i / 7)) % 6].id };
}
function spaceText(i) {
  var s = spaceAt(i);
  if (s.type === "again") return "space " + (i + 1) + ", Roll Again";
  return "space " + (i + 1) + ", " + catById(s.cat).name + (s.type === "star" ? " star space" : "");
}

// ---- daily goals and achievements -------------------------------------------------------------
var GOALS = [
  ["right10", "Answer 10 questions right", 10], ["fast3", "Answer 3 questions right within 10 seconds", 3], ["streak5", "Get 5 answers right in a row", 5],
  ["stars2", "Win 2 stars on the board", 2], ["game1", "Finish a board game or a Quick Questions round", 1], ["cat5", "Answer 5 questions right in one category", 5],
  ["points2000", "Score 2,000 points today", 2000], ["quiz1", "Finish a round of Quick Questions", 1]
];
var GOAL_BONUS = 250;
var ACHIEVEMENTS = [
  ["first", "First Right Answer", "Answer a question right."], ["ten", "Ten Right", "Answer 10 questions right."], ["hundred", "Century", "Answer 100 questions right."],
  ["fivehundred", "Forever Fan", "Answer 500 questions right."], ["lightning", "Lightning Answer", "Answer right within 3 seconds after the question is read."],
  ["speedy", "Speedy", "Answer 25 questions right within 10 seconds."], ["streak5", "On a Roll", "Get 5 right in a row in one game."], ["streak10", "Unstoppable", "Get 10 right in a row in one game."],
  ["firststar", "First Star", "Win a star on the board."], ["rainbow", "Every Color", "Win a star of every color, over all your games."], ["win", "Winner", "Win a board game."],
  ["win10", "Champion", "Win 10 board games."], ["fullwin", "All Six Stars", "Win a full game with six stars."], ["perfect", "Perfect Game", "Finish a board game with 5 or more right and none wrong."],
  ["party", "Full House", "Play a board game with 4 players."], ["quiz", "Quick Thinker", "Finish a round of Quick Questions."], ["quizperfect", "Flawless", "Get every question right in a round of 5 or 10 Quick Questions."],
  ["goal", "Goal Getter", "Finish a daily goal."], ["goals3", "Daily Hat Trick", "Finish all three daily goals in one day."], ["goalweek", "Week of Goals", "Finish all three daily goals 7 days in a row."],
  ["points10k", "Ten Thousand", "Earn 10,000 points in all."], ["points100k", "One Hundred Thousand", "Earn 100,000 points in all."]
].concat(CATEGORIES.map(function (c) { return ["master_" + c.id, "Master of " + c.name, "Answer 25 " + c.name + " questions right."]; }));
function achievementName(id) { for (var i = 0; i < ACHIEVEMENTS.length; i++) if (ACHIEVEMENTS[i][0] === id) return ACHIEVEMENTS[i][1]; return id; }
function newRecord() {
  return { points: 0, right: 0, wrong: 0, fast: 0, games: 0, wins: 0, quizzes: 0, bestGame: 0, catRight: {}, starsEver: [], achievements: [], daily: {},
    goalsDone: 0, fullDays: 0, goalStreak: 0, lastFullDay: "", history: [] };
}
function fixRecord(r) {
  r = r && typeof r === "object" ? r : {};
  var d = newRecord();
  for (var k in d) if (!(k in r) || typeof r[k] !== typeof d[k] || Array.isArray(d[k]) !== Array.isArray(r[k])) r[k] = d[k];
  return r;
}
function dayNumber(day) { var p = day.split("-"); return Math.floor(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000); }
// Three goals for the day, the same for everyone on that day.
function dailyGoals(rec, day) {
  if (rec.daily && rec.daily.day === day && Array.isArray(rec.daily.goals)) return rec.daily;
  var rng = makeRng(dayNumber(day) * 7919 + 17), ids = shuffle(rng, GOALS).slice(0, 3), cat = pick(rng, CATEGORIES);
  rec.daily = { day: day, streak: 0, points: 0, goals: ids.map(function (g) {
    return { id: g[0], text: g[0] === "cat5" ? "Answer 5 " + cat.name + " questions right" : g[1], target: g[2], have: 0, done: false, cat: g[0] === "cat5" ? cat.id : null };
  }) };
  return rec.daily;
}
function goalsText(rec, day) {
  var d = dailyGoals(rec, day);
  return d.goals.map(function (g, i) { return (i + 1) + ". " + g.text + ": " + (g.done ? "done!" : commas(Math.min(g.have, g.target)) + " of " + commas(g.target) + "."); }).join("\n");
}
// Something happened (an answer, the end of a game). Update the player's record, goals and
// achievements, and return what to tell them.
function applyEvent(rec, ev, day) {
  var said = [], d = dailyGoals(rec, day), got = [];
  if (ev.type === "answer") {
    if (ev.ok) {
      rec.right++; rec.catRight[ev.cat] = (rec.catRight[ev.cat] || 0) + 1; d.streak++;
      if (ev.sec !== null && ev.sec <= 10) rec.fast++;
      if (ev.star && rec.starsEver.indexOf(ev.cat) < 0) rec.starsEver.push(ev.cat);
    } else { rec.wrong++; d.streak = 0; }
    rec.points += ev.points || 0; d.points += ev.points || 0;
  }
  if (ev.type === "game") { rec.games++; if (ev.won) rec.wins++; rec.bestGame = Math.max(rec.bestGame, ev.points); rec.history.unshift({ date: day, mode: "board", points: ev.points, won: ev.won, players: ev.players }); }
  if (ev.type === "quiz") { rec.quizzes++; rec.bestGame = Math.max(rec.bestGame, ev.points); rec.history.unshift({ date: day, mode: "quick", points: ev.points, right: ev.right, of: ev.of, players: ev.players }); }
  if (rec.history.length > 100) rec.history.length = 100;
  d.goals.forEach(function (g) {
    if (g.done) return;
    var add = 0;
    if (ev.type === "answer" && ev.ok) {
      if (g.id === "right10") add = 1;
      if (g.id === "fast3" && ev.sec !== null && ev.sec <= 10) add = 1;
      if (g.id === "stars2" && ev.star) add = 1;
      if (g.id === "cat5" && ev.cat === g.cat) add = 1;
    }
    if (g.id === "streak5") g.have = Math.max(g.have, d.streak);
    if (g.id === "points2000") g.have = d.points;
    if (g.id === "game1" && (ev.type === "game" || ev.type === "quiz")) add = 1;
    if (g.id === "quiz1" && ev.type === "quiz") add = 1;
    g.have += add;
    if (g.have >= g.target) { g.done = true; rec.goalsDone++; rec.points += GOAL_BONUS; d.points += GOAL_BONUS; said.push("Daily goal done: " + g.text + "! " + GOAL_BONUS + " bonus points."); }
  });
  if (d.goals.every(function (g) { return g.done; }) && rec.lastFullDay !== day) {
    rec.goalStreak = rec.lastFullDay && dayNumber(day) - dayNumber(rec.lastFullDay) === 1 ? rec.goalStreak + 1 : 1;
    rec.lastFullDay = day; rec.fullDays++;
    said.push("All three daily goals are done! Your goal streak is " + rec.goalStreak + " day" + (rec.goalStreak > 1 ? "s" : "") + ".");
  }
  var tests = {
    first: rec.right >= 1, ten: rec.right >= 10, hundred: rec.right >= 100, fivehundred: rec.right >= 500,
    lightning: ev.type === "answer" && ev.ok && ev.sec !== null && ev.sec <= 3, speedy: rec.fast >= 25,
    streak5: ev.type === "answer" && ev.ok && ev.streak >= 5, streak10: ev.type === "answer" && ev.ok && ev.streak >= 10,
    firststar: rec.starsEver.length >= 1, rainbow: rec.starsEver.length >= CATEGORIES.length, win: rec.wins >= 1, win10: rec.wins >= 10,
    fullwin: ev.type === "game" && ev.won && ev.full, perfect: ev.type === "game" && ev.perfect, party: ev.type === "game" && ev.players === 4,
    quiz: rec.quizzes >= 1, quizperfect: ev.type === "quiz" && ev.of >= 5 && ev.right === ev.of,
    goal: rec.goalsDone >= 1, goals3: rec.fullDays >= 1, goalweek: rec.goalStreak >= 7, points10k: rec.points >= 10000, points100k: rec.points >= 100000
  };
  CATEGORIES.forEach(function (c) { tests["master_" + c.id] = (rec.catRight[c.id] || 0) >= 25; });
  ACHIEVEMENTS.forEach(function (a) { if (tests[a[0]] && rec.achievements.indexOf(a[0]) < 0) { rec.achievements.push(a[0]); got.push(a[1]); } });
  if (got.length) said.push("Achievement" + (got.length > 1 ? "s" : "") + " unlocked: " + listAnd(got) + "!");
  return said;
}

// ---- asking one question ---------------------------------------------------------------------------
// ctx.answers is "type" (a box to type in) or "choose" (multiple choice).
function askQuestion(ctx, title, lead, q, onDone, extra) {
  var opts = shuffle(ctx.rng, [q[1]].concat(q[2])), acc = [q[1]].concat(q.slice(3));
  var input = null, cs = [];
  if (ctx.answers === "choose") cs = opts.map(function (o) { return choice(o, function (ms) { return onDone(o === q[1], o, ms); }); });
  else input = { label: "Type your answer, then press Enter", go: function (t, ms) { return onDone(matches(t, acc), t, ms); } };
  function build(text, again) {
    var all = cs.concat([choice("Hear the question again", function () { return build(q[0] + (ctx.answers === "choose" ? " Choices: " + opts.map(function (o, i) { return (i + 1) + ", " + o; }).join("; ") + "." : ""), true); }),
      choice("I don't know", function (ms) { return onDone(false, "", ms); })]).concat(extra || []);
    return screen(title, text, all, { input: input, timed: true, keepTime: !!again, question: q[0], sound: again ? null : "reveal" });
  }
  return build(lead + q[0] + (ctx.answers === "choose" ? " Choices: " + opts.map(function (o, i) { return (i + 1) + ", " + o; }).join("; ") + "." : " Type your answer."), false);
}
function makeDecks(rng) { var d = {}; CATEGORIES.forEach(function (c) { d[c.id] = shuffle(rng, QUESTIONS[c.id]); }); return d; }
function drawFrom(ctx, decks, cat) { if (!decks[cat].length) decks[cat] = shuffle(ctx.rng, QUESTIONS[cat]); return decks[cat].pop(); }
function solo(ctx) { return ctx.players.length < 2; }
function tell(ctx, p, ev) { var m = ctx.event ? ctx.event(p, ev) : []; return m.length ? " " + m.join(" ") : ""; }
// Score one answer for a player in a game.
function scoreAnswer(ctx, p, kind, q, cat, ok, ms) {
  var sec = answerSeconds(ms, q[0]), pts = 0, t = "";
  if (ok) {
    var bonus = timeBonus(sec); pts = BASE_POINTS[kind] + bonus;
    p.points += pts; p.right++; p.streak++; p.best = Math.max(p.best, p.streak);
    t = pick(ctx.rng, CHEERS) + " " + cap(q[1]) + " is right. " + (sec !== null ? (solo(ctx) ? "You" : p.name) + " answered " + secondsText(sec) + ", " : "") + "for " + pts + " points" + (bonus ? ", with a time bonus of " + bonus : "") + ".";
  } else {
    p.wrong++; p.streak = 0;
    t = pick(ctx.rng, OOPS) + " The answer is " + q[1] + ".";
  }
  t += tell(ctx, p.ref, { type: "answer", ok: ok, cat: cat, sec: ok ? sec : null, star: ok && kind === "star", streak: p.streak, points: pts });
  return t;
}
function standings(ps, need) {
  return "Standings: " + ps.slice().sort(function (a, b) { return (b.stars ? b.stars.length : 0) - (a.stars ? a.stars.length : 0) || b.points - a.points; })
    .map(function (p, i) { return (i + 1) + ", " + p.name + ", " + (need ? p.stars.length + " of " + need + " stars, " : "") + commas(p.points) + " points, " + p.right + " right"; }).join("; ") + ".";
}

// =================================================================================================
// The board game
// =================================================================================================
function boardGame(ctx) {
  var title = "Forever Trivia", rng = ctx.rng, one = solo(ctx), need = ctx.length === "Quick" ? 3 : 6;
  var ps = ctx.players.map(function (p) { return { name: p.name, ref: p, pos: 0, stars: [], points: 0, right: 0, wrong: 0, streak: 0, best: 0, turns: 0 }; });
  var turn = 0, decks = makeDecks(rng);
  function me(p) { return one ? "you" : p.name; }
  function Me(p) { return cap(me(p)); }
  function is(p) { return one ? "you are" : p.name + " is"; }
  function starsText(p) { return p.stars.length ? listAnd(p.stars.map(function (c) { return catById(c).star; })) : "none yet"; }
  function scores() { return ps.map(function (p) { return (one ? "You have " : p.name + " has ") + p.stars.length + " of " + need + " stars, " + starsText(p) + ", and " + commas(p.points) + " points."; }).join(" "); }
  function turnScreen(p, text) {
    if (p.stars.length >= need) return finalPick(p, text);
    var t = (text ? text + " " : "") + (one ? "Your turn. You are" : p.name + ", your turn. You are") + " on " + spaceText(p.pos) + ". Stars: " + starsText(p) + ".";
    return screen(title, t, [choice("Roll the die", function () { return roll(p); }), choice("Hear the scores and stars", function () { return turnScreen(p, scores()); }),
      choice("End the game now", function () { return screen(title, "End the game now? The player with the most stars wins, and points break a tie.", [choice("Yes, end the game", function () { return endNow(); }), choice("No, keep playing", function () { return turnScreen(p, ""); })]); }),
      choice("Hear the stars I still need", function () { return turnScreen(p, "Still needed: " + listAnd(CATEGORIES.filter(function (c) { return p.stars.indexOf(c.id) < 0; }).map(function (c) { return c.name + ", the " + c.star + " star on space " + (CATEGORIES.indexOf(c) * 7 + 1); })) + "."); })]);
  }
  function startTurn(text) { var p = ps[turn]; p.turns++; return turnScreen(p, text); }
  function roll(p) {
    var r = ri(rng, 1, 6), a = (p.pos + r) % RING, b = (p.pos - r + RING) % RING;
    function mark(i) { var s = spaceAt(i); return s.type === "star" && p.stars.indexOf(s.cat) < 0 ? ", a star " + me(p) + (one ? " still need" : " still needs") : ""; }
    return screen(title, Me(p) + " rolled a " + r + "! Move clockwise to " + spaceText(a) + mark(a) + ", or counterclockwise to " + spaceText(b) + mark(b) + "?",
      [choice("Clockwise to " + spaceText(a) + mark(a), function () { return land(p, a); }), choice("Counterclockwise to " + spaceText(b) + mark(b), function () { return land(p, b); })], { sound: "dice" });
  }
  function land(p, i) {
    p.pos = i;
    var s = spaceAt(i);
    if (s.type === "again") return screen(title, Me(p) + (one ? " land" : " lands") + " on a Roll Again space!", [choice("Roll again", function () { return roll(p); })], { sound: "move" });
    var kind = s.type === "star" && p.stars.indexOf(s.cat) < 0 ? "star" : "normal", C = catById(s.cat);
    var lead = Me(p) + (one ? " move" : " moves") + " to " + spaceText(i) + ". " + (one ? "" : p.name + ", ") + (kind === "star" ? "a star question! Answer it to win the " + C.star + " star. " : "here is a question in " + C.name + ". ");
    return question(p, s.cat, kind, lead);
  }
  function question(p, cat, kind, lead) {
    var q = drawFrom(ctx, decks, cat);
    var s = askQuestion(ctx, title + ": " + catById(cat).name, lead, q, function (ok, said, ms) { return judged(p, cat, kind, q, ok, ms); });
    s.sounds = [[0, "move"], [500, kind === "normal" ? "reveal" : "star"]]; s.sound = null;
    return s;
  }
  function judged(p, cat, kind, q, ok, ms) {
    var t = scoreAnswer(ctx, p, kind, q, cat, ok, ms);
    if (ok && kind === "final") return win(p, t);
    if (ok && kind === "star") { p.stars.push(cat); t += " " + Me(p) + (one ? " win" : " wins") + " the " + catById(cat).star + " star! That's " + p.stars.length + " of " + need + "."; }
    if (ok) { var s = turnScreen(p, t + " Roll again!"); s.sound = kind === "star" ? "star" : "right"; return s; }
    if (!one) turn = (turn + 1) % ps.length;
    var n = startTurn(t);
    n.sound = "wrong";
    return n;
  }
  function finalPick(p, text) {
    var t = (text ? text + " " : "") + (one ? "You have" : p.name + " has") + " all " + need + " stars! Now the final question. Get it right to win.";
    if (one) {
      var weakest = pick(rng, CATEGORIES);
      return question(p, weakest.id, "final", t + " The category is picked at random: " + weakest.name + ". ");
    }
    var chooser = ps[(ps.indexOf(p) + 1) % ps.length];
    return screen(title, t + " " + chooser.name + ", you choose the category for " + p.name + "'s final question.", CATEGORIES.map(function (c) {
      return choice(c.name, function () { return question(p, c.id, "final", chooser.name + " picks " + c.name + ". " + p.name + ", here is your final question. "); });
    }), { sound: "levelup" });
  }
  function endNow() {
    var best = ps.slice().sort(function (a, b) { return b.stars.length - a.stars.length || b.points - a.points; })[0];
    var t = "The game ends early. " + (one ? "You finish" : best.name + " wins") + " with " + best.stars.length + " star" + (best.stars.length === 1 ? "" : "s") + " and " + commas(best.points) + " points. " + standings(ps, need);
    ps.forEach(function (x) { t += tell(ctx, x.ref, { type: "game", won: !one && x === best, full: false, perfect: x.wrong === 0 && x.right >= 5, players: ps.length, points: x.points }); });
    return screen(title + ": the end", t, [], { done: true, sounds: [[0, one ? "applause" : "fanfare"]] });
  }
  function win(p, text) {
    p.points += 1000;
    var t = text + " " + (one ? "You win Forever Trivia" : p.name + " wins Forever Trivia") + ", with all " + need + " stars! That's 1,000 bonus points. " + standings(ps, need);
    ps.forEach(function (x) {
      t += tell(ctx, x.ref, { type: "game", won: x === p, full: need === 6, perfect: x.wrong === 0 && x.right >= 5, players: ps.length, points: x.points });
    });
    return screen(title + ": the end", t, [], { done: true, sounds: [[0, "fanfare"], [2000, "applause"]] });
  }
  var who = one ? "You play alone, so every turn is yours. Try to win in as few turns as you can." : "Players: " + listAnd(ps.map(function (p) { return p.name; })) + ". A wrong answer passes the die to the next player.";
  return screen(title, "Welcome to Forever Trivia! I'm your host, " + HOST + ". The board is a ring of " + RING + " spaces. Roll the die, choose which way to move, and answer a question in the category you land on. Every seventh space is a star space: answer its question to win that category's star. A right answer lets you roll again. Win " + need + " stars, then answer a final question to win. " + who + " Every right answer earns points, with a bonus for answering quickly.",
    [choice("Start the game", function () { return startTurn(""); })], { sound: "fanfare" });
}

// =================================================================================================
// Quick Questions: no board; a set number of questions for each player
// =================================================================================================
function quickQuestions(ctx) {
  var title = "Forever Trivia: Quick Questions", rng = ctx.rng, one = solo(ctx), each = ctx.length === "Quick" ? 5 : 10;
  var ps = ctx.players.map(function (p) { return { name: p.name, ref: p, points: 0, right: 0, wrong: 0, streak: 0, best: 0, asked: 0 }; });
  var decks = makeDecks(rng);
  function go(cat) {
    var i = 0;
    function next(text) {
      if (ps.every(function (p) { return p.asked >= each; })) return finish(text);
      var p = ps[i % ps.length]; i++;
      if (p.asked >= each) return next(text);
      p.asked++;
      var c = cat || pick(rng, CATEGORIES).id;
      var lead = (text ? text + " " : "") + (one ? "" : p.name + ", ") + "question " + p.asked + " of " + each + ", in " + catById(c).name + ". ";
      var q = drawFrom(ctx, decks, c);
      return askQuestion(ctx, title, lead, q, function (ok, said, ms) {
        var t = scoreAnswer(ctx, p, "quick", q, c, ok, ms), s = next(t);
        s.sounds = [[0, ok ? "right" : "wrong"], [800, "reveal"]]; s.sound = null;
        return s;
      });
    }
    function finish(text) {
      var t = (text ? text + " " : "") + "That's the end of the round! " + standings(ps, 0);
      ps.forEach(function (p) { t += tell(ctx, p.ref, { type: "quiz", right: p.right, of: each, players: ps.length, points: p.points }); });
      return screen(title + ": the end", t, [], { done: true, sounds: [[0, "fanfare"]] });
    }
    return next("");
  }
  return screen(title, "Quick Questions! " + (one ? "You answer " : "Each player answers ") + each + " questions, with no board. Points for every right answer, plus a bonus for answering quickly. Choose a category, or mix them all.",
    [choice("Mix all the categories", function () { return go(null); })].concat(CATEGORIES.map(function (c) { return choice(c.name, function () { return go(c.id); }); })), { sound: "fanfare" });
}

// ---- saving and continuing a game: settings, seed and every move with its time ------------------------
var MODES = [
  { id: "board", title: "Board game", about: "Roll, move around the board and win a star in every category, then answer the final question." },
  { id: "quick", title: "Quick Questions", about: "A quick round of questions with no board, in one category or all of them mixed." }
];
function modeTitle(id) { return id === "quick" ? "Quick Questions" : "Board game"; }
function newGame(mode, settings, names, seed) { return { v: VERSION, mode: mode, seed: seed >>> 0, length: settings.length, answers: settings.answers, names: names, actions: [], date: today() }; }
// players: [{ name, rec }]. save(): keeps the records.
function Session(game, players, save) {
  var self = this;
  this.game = game;
  this.replaying = true;
  this.ctx = { rng: makeRng(game.seed), length: game.length, answers: game.answers, players: players, save: save,
    event: function (p, ev) { if (self.replaying) return []; var m = applyEvent(p.rec, ev, today()); if (save) save(); return m; } };
  this.screen = game.mode === "quick" ? quickQuestions(this.ctx) : boardGame(this.ctx);
  var moves = game.actions || [];
  game.actions = [];
  for (var i = 0; i < moves.length && !this.screen.done; i++) { if (typeof moves[i].t === "string") this.type(moves[i].t, moves[i].ms); else this.choose(moves[i].c, moves[i].ms); }
  this.replaying = false;
}
Session.prototype.choose = function (i, ms) {
  var c = this.screen.choices[i];
  if (!c) throw new Error("That choice is not on this screen.");
  var s = c.go(ms);
  this.game.actions.push(typeof ms === "number" ? { c: i, ms: Math.round(ms) } : { c: i });
  return (this.screen = s);
};
Session.prototype.type = function (text, ms) {
  if (!this.screen.input) throw new Error("There is no box to type in on this screen.");
  var s = this.screen.input.go(String(text), ms);
  this.game.actions.push(typeof ms === "number" ? { t: String(text), ms: Math.round(ms) } : { t: String(text) });
  return (this.screen = s);
};
function savedLine(game) {
  var who = game.names.map(function (n) { return n.name; });
  return "Continue your " + modeTitle(game.mode) + ", saved " + game.date + (who.length > 1 ? ", with " + listAnd(who) : "") + ", " + game.actions.length + " moves in";
}

var HELP_TEXT = [
  APP_NAME + ", version " + VERSION + ". A trivia board game for blind and sighted players, for 1 to 4 people. Copyright 2026 Carol and Josh (jhdrummer3). Free software under the GNU Affero General Public License, version 3 or later. All the questions were written for this app.",
  "The board game: the board is a ring of 42 spaces. Roll the die, choose clockwise or counterclockwise, and answer a question in the category of the space you land on. Every seventh space is a star space. Answer its question to win that category's star. A right answer lets you roll again; a wrong answer passes the die to the next player. Win every star, three in a Quick game or six in a Full game, then answer the final question. With more than one player, the next player picks its category.",
  "The six categories and their stars: Places and Planet, Ocean Blue. Stage, Screen and Song, Ruby Red. Days Gone By, Amber Gold. Books, Words and Art, Royal Violet. Science and Nature, Emerald Green. Sports and Pastimes, Silver.",
  "Quick Questions: no board, just 5 or 10 questions for each player, in one category or mixed.",
  "Answers: type your answer in the box and press Enter, or choose multiple choice and pick one of four answers. You choose before every game, and in Settings. Typed answers forgive small spelling slips. I don't know moves on.",
  "Points: 100 for a right answer, 200 for a star question, 500 for the final question, and 1,000 for winning. The time bonus adds 100 points for an answer within 5 seconds, 75 within 10, 50 within 20 and 25 within 40. The clock gives you time to hear the question first: about one second for every 14 letters of the question.",
  "Daily goals: three new goals every day, like answering 10 questions right or 3 within 10 seconds. Each goal done earns 250 bonus points. Finish all three days in a row to build a goal streak. Achievements: 28 of them, from your first right answer to mastering a category.",
  "Sign in and saving: each player signs in with a profile and an optional password, or plays as a guest. Points, goals and achievements are saved for each player. Your game is saved after every move; Save and leave keeps it, and Continue on the Play page brings it back.",
  "Keys: number keys choose. R or F5 hears it again. F1 help, F2 voice on or off, F3 sound effects on or off, Escape goes back. Control plus 1 to 6 open the tabs."
].join("\n\n");
