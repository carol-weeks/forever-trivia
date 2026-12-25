// SPDX-License-Identifier: AGPL-3.0-or-later
// Forever Trivia for phones (Android), Windows and web browsers (iPhone too).
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
// The game, questions and sounds are the same files the Linux app uses.
"use strict";
const NAME = APP_NAME;
const $ = id => document.getElementById(id);
const native = window.AppNative || null;
const KEY = "forevertrivia";
function load() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.users) return v; } catch (e) { /* none yet */ } return { last: null, users: {} }; }
const P = load();
function persist() { try { localStorage.setItem(KEY, JSON.stringify(P)); return true; } catch (e) { say("Could not save. The storage for this app may be full.", true); return false; } }
const READER = !!(native && native.isScreenReaderOn && native.isScreenReaderOn());
const DEFAULTS = { speech: true, rate: 1, sounds: true, effectsVolume: 80, length: "Quick", answers: "type", timer: true, big: false, contrast: false };
function fillSettings(s) { s = s || {}; for (const k in DEFAULTS) if (!(k in s)) s[k] = DEFAULTS[k]; for (const k of Object.keys(s)) if (!(k in DEFAULTS)) delete s[k]; return s; }
let user = null, signedIn = false, S = fillSettings({}), guest = newRecord();
const rng = makeRng((Date.now() ^ 0x5eed) >>> 0);
function rec() { const u = user ? P.users[user] : null; if (!u) { guest = fixRecord(guest); return guest; } u.record = fixRecord(u.record); return u.record; }
async function hashPin(pin, salt) {
  const text = salt + ":" + pin;
  if (window.crypto && crypto.subtle) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
  let h = 2166136261; for (const c of text) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return "f" + h.toString(16);
}

// ---- Speech: the host's voice (the device's voice) reads every screen, unless turned off.
let lastText = "", alt = false;
function speak(text, urgent) {
  if (!S.speech || !text) return;
  if (native && native.speak) native.speak(text, S.rate, !!urgent);
  else if (window.speechSynthesis) { if (urgent) speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = S.rate; u.lang = "en-US"; speechSynthesis.speak(u); }
}
function say(text, urgent, spoken) {
  if (!text) return;
  lastText = spoken || text; alt = !alt;
  $("status").textContent = text + (alt ? "" : " ");
  if (spoken) { const was = S.speech; S.speech = true; speak(spoken, urgent); S.speech = was; } else speak(text, urgent);
}
function hush() { if (native && native.stop) native.stop(); else if (window.speechSynthesis) speechSynthesis.cancel(); }

// ---- Sound: every effect is made by the app (48,000 Hz stereo).
let ac = null; const buffers = {};
function audio() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SK.SOUND_RATE }); } catch (e) { try { ac = new AudioContext(); } catch (e2) { ac = null; } } }
  if (ac && ac.state === "suspended") ac.resume();
  return ac;
}
function play(name, vol) {
  if (!S.sounds || !audio()) return;
  if (!buffers[name]) { const b = SK.makeSound(name), buf = ac.createBuffer(2, b.l.length, SK.SOUND_RATE); buf.copyToChannel(b.l, 0); buf.copyToChannel(b.r, 1); buffers[name] = buf; }
  const src = ac.createBufferSource(); src.buffer = buffers[name]; const g = ac.createGain(); g.gain.value = (vol === undefined ? 1 : vol) * S.effectsVolume / 100; src.connect(g).connect(ac.destination); src.start();
}
function applyLooks() { document.body.classList.toggle("contrast", !!S.contrast); document.body.classList.toggle("big", !!S.big); }

// ---- Building pages -----------------------------------------------------------------------
const TABS = [["play", "Play"], ["goals", "Daily Goals"], ["awards", "Achievements"], ["account", "Sign In"], ["settings", "Settings"], ["about", "About"]];
let backFn = null, pageId = "", keyFn = null, timers = [];
function clearTimers() { timers.forEach(t => clearTimeout(t)); timers = []; }
function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
function el(tag, props, kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) { if (k === "text") e.textContent = props[k]; else if (k === "cls") e.className = props[k]; else e.setAttribute(k, props[k]); }
  for (const kid of kids || []) if (kid) e.appendChild(kid);
  return e;
}
function btn(label, fn, desc, aria) {
  const b = el("button", { type: "button", text: label });
  if (aria || desc) b.setAttribute("aria-label", (aria || label) + (desc ? ". " + desc : ""));
  b.addEventListener("click", () => { audio(); play("click", 0.5); fn(); });
  return b;
}
const p_ = (text, cls) => el("p", { text: text, cls: cls || "" });
const reading = (text, label) => el("div", { cls: "reading", tabindex: "-1", role: "region", "aria-label": label || "Text", text: text });
function nav(current) {
  const n = el("nav", { "aria-label": "Tabs" });
  TABS.forEach(([id, label]) => { const b = btn(label, () => openTab(id)); if (id === current) { b.setAttribute("aria-current", "page"); b.className = "current"; } n.appendChild(b); });
  return n;
}
function page(id, title, kids, focus, back, tab) {
  clearTimers(); keyFn = null;
  pageId = id; backFn = back || null;
  const m = $("main"); m.innerHTML = "";
  if (tab !== null && signedIn) m.appendChild(nav(tab || ""));
  const h = el("h1", { text: title, tabindex: "-1" }); m.appendChild(h);
  for (const k of kids) if (k) m.appendChild(k);
  document.title = title + " - " + NAME; (focus || h).focus(); window.scrollTo(0, 0);
}
function openTab(id) { if (!signedIn) return; ({ play: () => playPage(), goals: () => goalsPage(), awards: () => awardsPage(), account: () => accountPage(), settings: () => settingsPage(), about: () => helpPage(() => playPage()) })[id](); }

// ---- Sign in ------------------------------------------------------------------------------------
function signInPage(first) {
  user = null; signedIn = false;
  const names = Object.keys(P.users).sort((a, b) => (b === P.last) - (a === P.last) || a.localeCompare(b));
  const people = names.map(n => btn(n, () => signIn(n), (P.users[n].salt ? "Has a password. " : "") + commas(fixRecord(P.users[n].record).points) + " points", "Sign in as " + n));
  const fresh = btn("New profile", () => newProfilePage(), "Make a profile so your progress is saved");
  page("signin", "Welcome to " + NAME, [p_(names.length ? "Who is playing today? Choose your name. Your points, goals, achievements and settings are saved for you." : "Make a profile to save your progress, or play as a guest."),
    ...people, fresh, btn("Play as a guest", () => useProfile(null), "Nothing is saved"), btn("Help", () => helpPage(() => signInPage()))], people[0] || fresh, null, null);
  play("hello");
  say((first ? "Welcome to " + NAME + "! " : "") + "Who is playing today? Choose your name, make a new profile, or play as a guest.", true);
}
function signIn(n) {
  const u = P.users[n]; if (!u.salt) { useProfile(n); return; }
  const inp = el("input", { type: "password", id: "pw", autocomplete: "current-password" });
  const go = async () => { if (await hashPin(inp.value, u.salt) === u.hash) useProfile(n); else { play("wrong"); say("That password is not right. Try again.", true); inp.value = ""; inp.focus(); } };
  inp.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  page("password", "Password for " + n, [el("label", { for: "pw", text: "Password" }), inp, btn("Sign in", go), btn("Back", () => signInPage())], inp, () => signInPage(), null);
  say("Type the password for " + n + ", then press Sign in.", true);
}
function newProfilePage(keepGuest, made) {
  const name = el("input", { type: "text", id: "nm", maxlength: "30", autocomplete: "off" }), pw = el("input", { type: "password", id: "p1" }), pw2 = el("input", { type: "password", id: "p2" });
  const back = () => (made ? playPage() : signedIn ? accountPage() : signInPage());
  const make = btn("Make my profile", async () => {
    const n = name.value.trim(); let err = "";
    if (!n) err = "Type your name first."; else if (Object.keys(P.users).some(k => k.toLowerCase() === n.toLowerCase())) err = "There is already a profile called " + n + "."; else if (pw.value !== pw2.value) err = "The two passwords are not the same.";
    if (err) { play("wrong"); say(err, true); return; }
    const salt = pw.value ? Math.random().toString(36).slice(2) + Date.now().toString(36) : "";
    P.users[n] = { salt: salt, hash: salt ? await hashPin(pw.value, salt) : "", settings: fillSettings({}), record: keepGuest && !user ? guest : newRecord() };
    if (made) { persist(); play("hello"); made(n); return; }
    user = n; persist(); useProfile(n, true);
  });
  page("newprofile", "New profile", [el("label", { for: "nm", text: "Your name" }), name, el("label", { for: "p1", text: "Password (you can leave it empty)" }), pw, el("label", { for: "p2", text: "Type the password again" }), pw2, make, btn("Back", back)], name, back, null);
  say("Make a new profile. Type your name. A password is only needed if you want one. Then press Make my profile.", true);
}
function useProfile(n, fresh) {
  user = n; signedIn = true;
  if (n) { const u = P.users[n]; u.settings = fillSettings(u.settings); u.record = fixRecord(u.record); S = u.settings; P.last = n; persist(); }
  else { S = fillSettings({}); guest = newRecord(); }
  applyLooks(); play("hello");
  playPage(n ? (fresh ? "Welcome, " + n + "!" : "Welcome back, " + n + "!") : "Hi, guest! Your progress will not be saved. Choose Sign In to make a profile.");
}

// ---- Play: continue a saved game, or start a board game or Quick Questions --------------------------
function savedGames() { const u = user ? P.users[user] : null; if (!u) return {}; if (!u.saved || typeof u.saved !== "object") u.saved = {}; return u.saved; }
function playPage(greet) {
  const r = rec(), d = dailyGoals(r, today());
  const saved = user ? Object.keys(savedGames()).map(k => btn(savedLine(savedGames()[k]), () => resume(k))) : [];
  const modes = MODES.map((m, i) => btn((i + 1) + ". " + m.title, () => answerPage(m.id), m.about));
  const left = d.goals.filter(g => !g.done).length;
  page("play", "Play Forever Trivia", [...saved, p_("You have " + commas(r.points) + " points. " + (left ? left + " of today's 3 daily goals left." : "All of today's daily goals are done!")), ...modes], saved[0] || modes[0], null, "play");
  keyFn = e => { const n = parseInt(e.key, 10); if (n >= 1 && n <= MODES.length) { answerPage(MODES[n - 1].id); return true; } return false; };
  say((greet ? greet + " " : "") + "Play. " + (saved.length ? saved.length + " saved game" + (saved.length > 1 ? "s are" : " is") + " waiting at the top. " : "") + "Press 1 for the board game, or 2 for Quick Questions.", true);
}
// Typed answers, or multiple choice: asked before every game.
function answerPage(mode) {
  current = mode;
  const typed = btn("1. Type my answers", () => { S.answers = "type"; persist(); startPage(mode); }, "A box to type each answer in"),
    multi = btn("2. Multiple choice", () => { S.answers = "choose"; persist(); startPage(mode); }, "Choose one of four answers");
  const len = btn("3. Game length: " + (S.length === "Quick" ? "Quick, three stars and five questions each" : "Full, six stars and ten questions each") + ". Press to change", () => { S.length = S.length === "Quick" ? "Full" : "Quick"; persist(); answerPage(mode); });
  page("answers", modeTitle(mode), [p_("How do you want to answer? Last time you chose " + (S.answers === "type" ? "to type your answers." : "multiple choice.")), typed, multi, len, btn("Back", () => playPage())], S.answers === "type" ? typed : multi, () => playPage(), "play");
  keyFn = e => { if (e.key === "1") { typed.click(); return true; } if (e.key === "2") { multi.click(); return true; } if (e.key === "3") { len.click(); return true; } return false; };
  say(modeTitle(mode) + ". How do you want to answer? Press 1 to type your answers, or 2 for multiple choice. Press 3 to change the game length; it is " + S.length + ".", true);
}
// ---- Players: 1 to 4 people take turns on this device ---------------------------------------------
function startPage(mode) {
  current = mode;
  const title = modeTitle(mode), me = user || "Guest";
  const bs = [1, 2, 3, 4].map(n => btn(n + (n === 1 ? " player, just " + me : " players"), () => n === 1 ? startGame(mode, [{ name: me, guest: !user }]) : choosePlayer(mode, [{ name: me, guest: !user }], n)));
  const kids = [p_("How many players? Up to four people can take turns on this device. Each player signs in, or plays as a guest.")].concat(bs);
  if (user && savedGames()[mode]) kids.unshift(p_("You already have a saved " + title + ". Starting a new one replaces it."));
  kids.push(btn("Back", () => answerPage(mode)));
  page("players", title, kids, bs[0], () => answerPage(mode), "play");
  keyFn = e => { const n = parseInt(e.key, 10); if (n >= 1 && n <= 4) { bs[n - 1].click(); return true; } return false; };
  say(title + ". How many players? Press 1, 2, 3 or 4.", true);
}
function choosePlayer(mode, chosen, total) {
  const k = chosen.length + 1, title = modeTitle(mode);
  if (k > total) return startGame(mode, chosen);
  const taken = chosen.map(c => c.name.toLowerCase());
  const add = entry => choosePlayer(mode, chosen.concat([entry]), total);
  const names = Object.keys(P.users).filter(n => taken.indexOf(n.toLowerCase()) < 0).sort((a, b) => a.localeCompare(b));
  const people = names.map(n => btn(n, () => {
    const u = P.users[n]; if (!u.salt) { add({ name: n }); return; }
    const inp = el("input", { type: "password", id: "pw" });
    const go = async () => { if (await hashPin(inp.value, u.salt) === u.hash) add({ name: n }); else { play("wrong"); say("That password is not right. Try again.", true); inp.value = ""; inp.focus(); } };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    page("password", "Password for " + n, [el("label", { for: "pw", text: "Password for " + n }), inp, btn("Sign in", go), btn("Back", () => choosePlayer(mode, chosen, total))], inp, () => choosePlayer(mode, chosen, total), null);
    say(n + ", type your password, then press Sign in.", true);
  }, P.users[n].salt ? "Has a password" : ""));
  let guestName = "Player " + k; while (taken.indexOf(guestName.toLowerCase()) >= 0) guestName += " B";
  const guest = btn("Play as a guest, " + guestName, () => add({ name: guestName, guest: true }), "Progress is not saved");
  const fresh = btn("Make a new profile", () => newProfilePage(false, n => add({ name: n })));
  page("pick", title + ": player " + k, [p_("Who is player " + k + " of " + total + "? Choose a profile, play as a guest, or make a new profile.")].concat(people, [guest, fresh, btn("Back", () => startPage(mode))]), people[0] || guest, () => startPage(mode), null);
  say("Who is player " + k + "? " + (names.length ? "Choose a name, " : "") + "play as a guest, or make a new profile.", true);
}
function playersFor(entries) {
  return entries.map((e, i) => {
    if (!e.guest && P.users[e.name]) { const u = P.users[e.name]; u.record = fixRecord(u.record); return { name: e.name, rec: u.record }; }
    return { name: e.name, rec: i === 0 ? rec() : newRecord() };
  });
}
// ---- Playing ------------------------------------------------------------------------------------------
let current = null, shown = null, sess = null, qStart = 0, clock = null;
const now = () => (window.performance && performance.now ? performance.now() : Date.now());
function startGame(mode, entries) {
  current = mode;
  const game = newGame(mode, S, entries, (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0);
  run(() => new Session(game, playersFor(entries), persist));
}
function resume(mode) {
  const game = savedGames()[mode];
  current = mode;
  run(() => new Session(JSON.parse(JSON.stringify(game)), playersFor(game.names), persist), () => { delete savedGames()[mode]; persist(); say("Sorry, that saved game could not be continued, so it was removed.", true); playPage(); });
}
function run(make, failed) {
  try { sess = make(); } catch (e) { if (failed) failed(); else say("Something went wrong: " + e.message, true); return; }
  keep(); showScreen(sess.screen);
}
// The game is saved after every move, for the signed-in player. A finished game is removed.
function keep() {
  if (!user || !sess || sess.game.names[0].guest) return;
  if (sess.screen.done) delete savedGames()[sess.game.mode]; else savedGames()[sess.game.mode] = sess.game;
  persist();
}
function act(move) {
  const ms = shown && shown.timed ? Math.round(now() - qStart) : undefined;
  try { if (move.t !== undefined) sess.type(move.t, ms); else sess.choose(move.c, ms); } catch (e) { say("Something went wrong: " + e.message, true); return; }
  keep(); showScreen(sess.screen);
}
function showScreen(scr) {
  shown = scr;
  if (clock) { clearInterval(clock); clock = null; }
  const kids = [reading(scr.text, "The host says")];
  let focus = null;
  if (scr.timed) {
    if (!scr.keepTime) qStart = now();
    if (S.timer) {
      const t = el("p", { cls: "timer", "aria-hidden": "true", text: "Time: 0 seconds" });
      kids.push(t);
      clock = setInterval(() => { t.textContent = "Time: " + Math.floor((now() - qStart) / 1000) + " seconds"; }, 500);
    }
  }
  if (scr.input) {
    const inp = el("input", { type: "text", id: "answer", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    const send = () => { if (!inp.value.trim()) { play("wrong"); say("Type your answer first, or choose I don't know.", true); inp.focus(); return; } act({ t: inp.value }); };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); send(); } });
    kids.push(el("label", { for: "answer", text: scr.input.label }), inp, btn("Enter my answer", send));
    focus = inp;
  }
  const bs = scr.choices.map((c, i) => btn((i < 9 ? (i + 1) + ". " : "") + c.label, () => act({ c: i })));
  kids.push(...bs);
  kids.push(btn("Hear it again", () => say(scr.text, true), "Key R"));
  const canSave = user && !sess.game.names[0].guest;
  if (scr.done) {
    const again = btn("Play again with the same players", () => startGame(sess.game.mode, sess.game.names));
    kids.push(again, btn("Daily goals", () => goalsPage()), btn("Back to Play", () => playPage()));
    if (!bs.length) focus = again;
  } else {
    if (canSave) kids.push(btn("Save and leave", () => { hush(); keep(); playPage(); say("Saved. Find it under Continue on the Play page.", true); }, "Continue later from the Play page"));
    kids.push(btn(canSave ? "Leave and delete this game" : "Leave the game", () => { hush(); if (canSave) { delete savedGames()[sess.game.mode]; persist(); } playPage(); }));
  }
  page("game", scr.title, kids, focus || bs[0], () => playPage(), "play");
  if (clock) timers.push(clock);
  keyFn = e => {
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= Math.min(9, scr.choices.length)) { play("click", 0.5); act({ c: n - 1 }); return true; }
    if (e.key === "r" || e.key === "R") { say(scr.text, true); return true; }
    return false;
  };
  const msgs = /Achievement|Daily goal done|All three daily goals/.test(scr.text);
  if (scr.sound) play(scr.sound);
  (scr.sounds || []).forEach(([ms, n]) => { if (ms) later(ms, () => play(n)); else play(n); });
  if (msgs) later(1200, () => play(/Achievement/.test(scr.text) ? "badge" : "goal"));
  say(scr.text, true);
}
// ---- Daily goals and achievements ------------------------------------------------------------------------
function goalsPage() {
  const r = rec(), day = today(), d = dailyGoals(r, day);
  const lines = ["Today's daily goals, " + day + ":", goalsText(r, day), "", "Each goal done earns " + GOAL_BONUS + " bonus points. Finish all three, day after day, to build a goal streak.",
    "Your goal streak: " + r.goalStreak + " day" + (r.goalStreak === 1 ? "" : "s") + ". Days with all three goals done: " + r.fullDays + ".", "",
    "Your totals: " + commas(r.points) + " points. " + r.right + " right and " + r.wrong + " wrong. Best game: " + commas(r.bestGame) + " points. Board games: " + r.games + " played, " + r.wins + " won. Quick Questions rounds: " + r.quizzes + ".",
    "Right answers by category: " + CATEGORIES.map(c => c.name + ", " + (r.catRight[c.id] || 0)).join("; ") + "."];
  if (r.history.length) { lines.push("", "Recent games, newest first:"); r.history.slice(0, 15).forEach(h => lines.push(h.date + ", " + (h.mode === "quick" ? "Quick Questions, " + h.right + " of " + h.of + " right" : "board game" + (h.won ? ", won" : "")) + ", " + commas(h.points) + " points" + (h.players > 1 ? ", " + h.players + " players" : "") + ".")); }
  const body = reading(lines.join("\n"), "Daily goals");
  page("goals", "Daily Goals", [body, btn("Play now", () => playPage())], body, () => playPage(), "goals");
  say("Daily goals. " + d.goals.map(g => g.text + (g.done ? ", done" : ", " + commas(Math.min(g.have, g.target)) + " of " + commas(g.target))).join(". ") + ". The details have focus.", true);
}
function awardsPage() {
  const r = rec(), lines = ["Achievements: " + r.achievements.length + " of " + ACHIEVEMENTS.length + "."];
  ACHIEVEMENTS.forEach(a => lines.push((r.achievements.indexOf(a[0]) >= 0 ? "Earned: " : "Not yet: ") + a[1] + ". " + a[2]));
  const body = reading(lines.join("\n"), "Achievements");
  const kids = [body];
  if (r.right + r.wrong) kids.push(btn("Start over: clear my points, goals and achievements", () => clearPage()));
  page("awards", "Achievements", kids, body, () => playPage(), "awards");
  say("Achievements. You have " + r.achievements.length + " of " + ACHIEVEMENTS.length + ". The list has focus.", true);
}
function clearPage() {
  const no = btn("No, keep it all", () => awardsPage());
  page("clear", "Start over?", [p_("This clears every point, goal, achievement and result for " + (user || "the guest") + ". It cannot be undone."), no, btn("Yes, start over", () => { const r = rec(), f = newRecord(); for (const k in f) r[k] = f[k]; persist(); awardsPage(); say("A fresh start!", true); })], no, () => awardsPage(), "awards");
  say("Start over? This cannot be undone. Choose No or Yes.", true);
}
// ---- Sign in tab, settings, help ----------------------------------------------------------------------
function accountPage() {
  const items = [];
  let text;
  if (user) {
    text = "You are signed in as " + user + ". Your progress saves by itself after every answer. You have " + commas(rec().points) + " points.";
    items.push(p_(text), btn("Save my progress now", () => { const okSaved = persist(); play(okSaved ? "badge" : "wrong"); if (okSaved) say("Saved! Your progress is safe.", true); }), btn("Change my password", () => passwordPage()), btn("Switch profile", () => signInPage()), btn("Make a new profile", () => newProfilePage()));
  } else {
    text = "You are a guest, so your progress is not saved yet. Make a profile to keep it.";
    items.push(p_(text), btn("Make a profile and keep my progress", () => newProfilePage(true)), btn("Sign in as someone else", () => signInPage()));
  }
  items.push(p_("Your progress is kept on this device only, in this app's own storage. Nothing is sent anywhere."));
  page("account", "Sign In", items, items[1], () => playPage(), "account");
  say("Sign In. " + text, true);
}
function passwordPage() {
  const u = P.users[user], old = el("input", { type: "password", id: "op" }), pw = el("input", { type: "password", id: "np" }), pw2 = el("input", { type: "password", id: "np2" });
  const ok = btn("Change password", async () => {
    if (u.salt && await hashPin(old.value, u.salt) !== u.hash) { play("wrong"); say("The old password is not right.", true); return; }
    if (pw.value !== pw2.value) { play("wrong"); say("The two new passwords are not the same.", true); return; }
    u.salt = pw.value ? Math.random().toString(36).slice(2) + Date.now().toString(36) : ""; u.hash = u.salt ? await hashPin(pw.value, u.salt) : "";
    persist(); accountPage(); say(u.salt ? "Your new password is saved." : "Your password is removed.", true);
  });
  page("password2", "Change my password", (u.salt ? [el("label", { for: "op", text: "Old password" }), old] : []).concat([el("label", { for: "np", text: "New password (empty for none)" }), pw, el("label", { for: "np2", text: "Type the new password again" }), pw2, ok, btn("Back", () => accountPage())]), u.salt ? old : pw, () => accountPage(), "account");
  say("Change your password.", true);
}
function settingsPage() {
  const check = (key, label, after) => { const c = el("input", { type: "checkbox", id: "s_" + key }); c.checked = !!S[key]; c.addEventListener("change", () => { S[key] = c.checked; persist(); if (after) after(); play("click"); }); return el("label", {}, [c, document.createTextNode(" " + label)]); };
  const range = (key, label, lo, hi, step) => { const r = el("input", { type: "range", id: "s_" + key, min: lo, max: hi, step: step }); r.value = S[key]; r.addEventListener("change", () => { S[key] = parseFloat(r.value); persist(); }); return el("label", {}, [document.createTextNode(label + " "), r]); };
  const pickOne = (key, label, opts) => {
    const s = el("select", { id: "s_" + key });
    opts.forEach(([v, t]) => { const o = el("option", { value: v, text: t }); if (S[key] === v) o.selected = true; s.appendChild(o); });
    s.addEventListener("change", () => { S[key] = s.value; persist(); play("click"); });
    return el("label", {}, [document.createTextNode(label + " "), s]);
  };
  const first = pickOne("answers", "How I answer:", [["type", "Type my answers"], ["choose", "Multiple choice"]]);
  page("settings", "Settings", [first, pickOne("length", "Game length:", [["Quick", "Quick: three stars, five Quick Questions each"], ["Full", "Full: six stars, ten Quick Questions each"]]),
    check("timer", "Show the answer timer on the screen"),
    check("speech", "Host voice (reads every screen)"), range("rate", "Voice speed", 0.5, 2.5, 0.1),
    check("sounds", "Sound effects"), range("effectsVolume", "Effects volume", 0, 100, 5),
    check("big", "Large text", applyLooks), check("contrast", "High contrast", applyLooks), p_(user ? "Settings are saved for " + user + "." : "You are a guest: settings are not saved."), btn("Help", () => helpPage(() => settingsPage()))], first.querySelector("select"), () => playPage(), "settings");
  say("Settings. How you answer, game length, timer, voice, sounds and looks.", true);
}
function helpPage(back) {
  const body = reading(HELP_TEXT + "\n\nSound effects:\n" + Object.keys(SK.SOUND_GUIDE).map(k => SK.SOUND_GUIDE[k]).join(".\n") + ".", "Help");
  page("help", "About and Help", [body, btn("Back", back)], body, back, signedIn ? "about" : null);
  say("About and Help. The help text has focus.", true);
}
// ---- Keys, Back button ------------------------------------------------------------------------------
document.addEventListener("keydown", e => {
  if (e.key === "Escape") { hush(); e.preventDefault(); if (backFn) backFn(); return; }
  if (e.key === "F1") { e.preventDefault(); if (pageId !== "help") helpPage(signedIn ? () => playPage() : () => signInPage()); return; }
  if (e.key === "F2") { e.preventDefault(); S.speech = !S.speech; persist(); if (!S.speech) hush(); else say("Voice on.", true); return; }
  if (e.key === "F3") { e.preventDefault(); S.sounds = !S.sounds; persist(); say(S.sounds ? "Sound effects on." : "Sound effects off.", true); return; }
  if (e.key === "F5" && lastText) { e.preventDefault(); say(lastText, true); return; }
  const typing = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (keyFn && !typing && !e.ctrlKey && !e.altKey && !e.metaKey && keyFn(e)) { e.preventDefault(); return; }
  if (native && e.ctrlKey && /^[1-6]$/.test(e.key) && signedIn) { e.preventDefault(); openTab(TABS[parseInt(e.key, 10) - 1][0]); }
});
window.appBack = () => { if (backFn) { backFn(); return true; } return false; };
window.appPause = () => { hush(); };
signInPage(true);
