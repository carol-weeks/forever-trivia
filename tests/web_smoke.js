// SPDX-License-Identifier: AGPL-3.0-or-later
// Tests the phone, Windows and web app on a hidden display: electron tests/web_smoke.js
// (FT_URL: test the page from a web address). Speech is a list; sound is muted.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), os = require("os"), path = require("path");
app.commandLine.appendSwitch("mute-audio");
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "ft-")));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 420, height: 860, show: false });
  const errors = [];
  win.webContents.on("console-message", (e, level, message) => { const m = e.message || message, l = e.level !== undefined ? e.level : level; if (l === "error" || l === 3 || l === "warning" || l === 2) errors.push(m); });
  let out;
  try {
    if (process.env.FT_URL) await win.loadURL(process.env.FT_URL); else await win.loadFile(path.join(__dirname, "..", "www", "index.html"));
    out = await win.webContents.executeJavaScript(`(async () => {
      const tick = ms => new Promise(r => setTimeout(r, ms));
      const btns = () => [...document.querySelectorAll("#main button")];
      const go = t => { const b = btns().find(b => b.textContent === t) || btns().find(b => b.textContent.startsWith(t)); if (!b) throw new Error("no button " + t + " on " + document.title + ": " + btns().map(b => b.textContent).join(" | ")); b.click(); };
      const key = k => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
      const ok = (c, m) => { if (!c) throw new Error(m); };
      const said = []; window.speechSynthesis.speak = u => said.push(u.text); window.speechSynthesis.cancel = () => {};
      const saved = () => JSON.parse(localStorage.getItem("forevertrivia"));
      const answerKey = {}; CATEGORIES.forEach(c => QUESTIONS[c.id].forEach(q => { answerKey[q[0]] = q[1]; }));
      go("New profile"); const ins = document.querySelectorAll("#main input"); ins[0].value = "Sam"; ins[1].value = ins[2].value = "pw1"; go("Make my profile"); await tick(300);
      ok(document.title.startsWith("Play Forever Trivia"), "signed in: " + document.title);
      go("Sign In"); go("Make a new profile"); { const i2 = document.querySelectorAll("#main input"); i2[0].value = "Lee"; i2[1].value = i2[2].value = "pw2"; go("Make my profile"); await tick(300); }
      go("Sign In"); go("Switch profile"); go("Sam"); document.querySelector("#main input").value = "pw1"; go("Sign in"); await tick(300);
      let screens = 0;
      const playOut = async (label, smart) => {
        let guard = 0;
        while (!shown.done && guard++ < 3000) {
          screens++;
          ok(document.querySelector(".reading").textContent === shown.text, "the screen shows the host's words");
          const endIdx = shown.choices.findIndex(c => c.label === "End the game now");
          if (guard > 150 && endIdx >= 0) { key(String(endIdx + 1)); key("1"); continue; }
          const right = shown.question ? answerKey[shown.question] : null;
          const inp = document.getElementById("answer");
          if (shown.input) {
            ok(document.activeElement === inp, "the answer box has focus");
            ok(!shown.timed || !S.timer || document.querySelector(".timer"), "the timer is shown");
            inp.value = smart && right ? right : "Paris";
            inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          } else {
            let i = smart && right ? shown.choices.findIndex(c => c.label === right) : -1;
            if (i < 0) { const real = shown.choices.map((c, j) => j).filter(j => j < 9 && !/^Hear |^I don't know|^End the game|^No, keep/.test(shown.choices[j].label)); i = real.length ? real[guard % real.length] : 0; }
            key(String(i + 1));
          }
        }
        ok(shown.done, label + " finished");
      };
      // Every combination: board and quick, typed and multiple choice, 1 to 4 players.
      for (const mode of ["1", "2"]) for (const style of ["1", "2"]) for (const count of [1, 2, 3, 4]) {
        go("Play"); key(mode);
        ok(document.title.indexOf("Board game") >= 0 || document.title.indexOf("Quick Questions") >= 0, "answer page");
        key(style);
        ok(S.answers === (style === "1" ? "type" : "choose"), "answer style chosen");
        key(String(count));
        for (let k = 2; k <= count; k++) go("Play as a guest");
        if (style === "2" && mode === "2") ok(!document.getElementById("answer") || shown.choices.length, "multiple choice offered");
        await playOut(mode + style + count, count === 1);
      }
      const r = saved().users.Sam.record;
      ok(r.history.length === 16 && r.right > 0 && r.points > 0, "games and points saved: " + r.history.length + ", " + r.points);
      ok(r.daily && r.daily.goals.length === 3, "daily goals kept");
      ok(r.achievements.length > 0, "achievements earned: " + r.achievements.length);
      // Lee joins with a password; save and leave; continue; finish.
      go("Play"); key("2"); key("1"); key("2"); go("Lee"); document.querySelector("#main input").value = "pw2"; go("Sign in"); await tick(300);
      ok(document.title.indexOf("Quick Questions") >= 0, "two player quick game: " + document.title);
      key("1"); const a = document.getElementById("answer"); a.value = "Paris"; a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const titleBefore = shown.title;
      ok(saved().users.Sam.saved.quick.actions.length === 2 && typeof saved().users.Sam.saved.quick.actions[1].ms === "number", "saved with the answer time");
      go("Save and leave"); go("Continue your Quick Questions"); ok(shown.title === titleBefore, "continued where it was left");
      await playOut("saved", false);
      ok(!saved().users.Sam.saved.quick && saved().users.Lee.record.history.length === 1, "finished game removed, Lee's progress saved");
      go("Daily Goals"); ok(/Today's daily goals/.test(document.querySelector(".reading").textContent), "goals page");
      go("Achievements"); ok(/Achievements: \\d+ of 28/.test(document.querySelector(".reading").textContent), "achievements page");
      go("About"); ok(document.querySelector(".reading").textContent.indexOf("time bonus") > 0, "help page");
      key("Escape"); ok(document.title.startsWith("Play"), "Escape goes back");
      return "OK: profiles, password, board and quick games, typed and multiple choice, 1 to 4 players (" + screens + " screens), save and continue with times, " + r.points + " points, " + r.achievements.length + " achievements, goals; " + said.length + " messages spoken";
    })()`);
  } catch (e) { out = "FAILED: " + e.message; }
  console.log(out);
  if (errors.length) console.log("Console problems: " + errors.slice(0, 5).join(" | "));
  app.exit(out.startsWith("OK") && !errors.length ? 0 : 1);
});
