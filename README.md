# Forever Trivia

A trivia board game for blind and sighted players, for 1 to 4 people on one device.
It plays like the classic roll-and-move trivia board games, but the name, board, stars, questions and sounds are all our own. All 300 questions were written for this app.

It runs on Linux (GTK 3 with GJS), Android, Windows, and in any web browser, including iPhone:
https://sona-groop.github.io/forever-trivia/

## How to play

- **The board game**: the board is a ring of 42 spaces. Roll the die, choose clockwise or counterclockwise, and answer a question in the category of the space you land on.
  - Every seventh space is a star space. Answer its question to win that category's star.
  - A right answer lets you roll again. A wrong answer passes the die to the next player.
  - Win every star (three in a Quick game, six in a Full game), then answer the final question to win. With more than one player, the next player picks the final category.
  - "End the game now" finishes early: the most stars wins, and points break a tie.
- **Quick Questions**: no board, just 5 or 10 questions for each player, in one category or all mixed.

The six categories and their stars:
- Places and Planet: Ocean Blue
- Stage, Screen and Song: Ruby Red
- Days Gone By: Amber Gold
- Books, Words and Art: Royal Violet
- Science and Nature: Emerald Green
- Sports and Pastimes: Silver

## Answering

- Before every game, choose how to answer: **type your answers** in the answer box, or **multiple choice** from four answers. The same choice is in Settings.
- Typed answers forgive a small spelling slip in longer words, and "what is" is fine but not needed. Numbers and short words must be exact.
- "Hear the question again" repeats it without restarting the clock. "I don't know" moves on.

## Points and the clock

- 100 points for a right answer, 200 for a star question, 500 for the final question, and 1,000 for winning.
- Time bonus: 100 points within 5 seconds, 75 within 10, 50 within 20, 25 within 40.
- The clock gives everyone time to hear the question first, about one second for every 14 letters, so screen reader users are not slowed down by the reading.
- The host tells you how long you took. Sighted players can see a timer on the screen; it can be turned off in Settings.

## Daily goals and achievements

- Three new daily goals every day, the same for everyone, like answering 10 questions right, 3 within 10 seconds, or 5 in a row. Each goal done earns 250 bonus points. Finish all three, day after day, to build a goal streak.
- 28 achievements, from your first right answer to "Master of" each category, a perfect game, all six star colors and a week of goals.
- The Daily Goals tab shows today's goals, your streak, your totals and your recent games. The Achievements tab lists every achievement, earned or not.

## Sign in and saving

- Sign in with a profile and an optional password, or play as a guest. Players 2 to 4 sign in with their own profile and password, make a new profile, or play as a guest. Points, goals and achievements are saved for each player.
- Your game is saved after every move, with your answer times. "Save and leave" goes back to Play, and "Continue" at the top of the Play page brings it back. "Save my progress now" is on the Sign In tab. Guests cannot save games.
- Everything stays on your own device. Nothing is sent anywhere.

## Keys

- Number keys 1 to 9 choose. R or F5 hears it again.
- F1 help. F2 voice on or off. F3 sound effects on or off. Escape goes back.
- Control+1 to 6 open the tabs: Play, Daily Goals, Achievements, Sign In, Settings, About.
- On a question with the answer box, the box has focus: type and press Enter.

Every control has a name for screen readers (Orca and Linda on Linux, TalkBack on Android, NVDA and Narrator on Windows).

## Sounds

Every sound is made by the app itself at 48,000 Hz in stereo; on Linux they are saved as 24-bit WAV files: a die rolling, footsteps on the board, a star sparkle, chimes for right answers, goals and achievements, trumpets and applause.

## Build and install

- Linux with Nix: `nix-build`, then run `result/bin/forever-trivia`. Or `bash scripts/build-linux.sh`.
- Android: `cd mobile/android && nix-shell sdk.nix --run ./build.sh`. Keep `release.keystore` and its password file safe; they are not in git.
- Windows: `cd windows && ./build.sh` makes the installer and a zip.
- Web: open `www/index.html`, or the GitHub Pages address above.

## Tests

- `node tests/test_trivia.js`: checks all 300 questions (four different choices, wrong answers never accepted), then a robot plays 192 games with 1 to 4 players, typed and multiple choice, and checks every screen, the points, daily goals, achievements and saving. Nix runs it during the build.
- `electron tests/web_smoke.js`: plays the web app with the keyboard on a hidden display.
- `FOREVER_TRIVIA_SELFTEST=1 FOREVER_TRIVIA_SILENT=1 forever-trivia`: the Linux app plays with the number keys and the answer box on a hidden display.

## License

Forever Trivia
Copyright (C) 2026 Carol and Josh (jhdrummer3)

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See `LICENSE`.
