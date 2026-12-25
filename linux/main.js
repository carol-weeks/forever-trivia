// SPDX-License-Identifier: AGPL-3.0-or-later
// Forever Trivia for Linux: GTK 3, run with GJS.
// Copyright (C) 2026 Carol and Josh (jhdrummer3).
// The game, questions and sounds are shared with the phone, Windows and web app (in ../www).
imports.gi.versions.Gtk = "3.0";
imports.gi.versions.Gdk = "3.0";
imports.gi.versions.Atk = "1.0";
const { Gtk, Gdk, GLib, Gio, Atk } = imports.gi;
const System = imports.system;
let Gst = null;
try { imports.gi.versions.Gst = "1.0"; Gst = imports.gi.Gst; Gst.init(null); } catch (e) { Gst = null; }

const APP_ID = "org.sona.ForeverTrivia";
const HERE = GLib.path_get_dirname(System.programPath || System.programInvocationName);
const WWW = GLib.getenv("FOREVER_TRIVIA_WWW") || GLib.build_filenamev([HERE, "..", "www"]);
const SILENT = !!GLib.getenv("FOREVER_TRIVIA_SILENT");   // tests: no speech, no sound
function readText(path) { const [, bytes] = GLib.file_get_contents(path); return new TextDecoder().decode(bytes); }
const FILES = ["sounds.js", "questions.js", "forever.js"];
const NS = (0, eval)(FILES.map(f => readText(GLib.build_filenamev([WWW, f]))).join("\n;\n") +
  "\n;({ VERSION, APP_NAME, SK, HELP_TEXT, CATEGORIES, ACHIEVEMENTS, MODES, GOAL_BONUS, makeRng, newRecord, fixRecord, commas, Session, newGame, savedLine, modeTitle, dailyGoals, goalsText, today })");
const NAME = NS.APP_NAME;

// ---- Settings and profiles ---------------------------------------------------------------
const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), "forever-trivia"]);
const PROFILES = GLib.build_filenamev([CONFIG_DIR, "profiles.json"]);
const DEFAULTS = { speech: true, speakMenus: null, rate: 175, sounds: true, effectsVolume: 80, length: "Quick", answers: "type", timer: true, large: false, contrast: false };
function loadStore() { try { const st = JSON.parse(readText(PROFILES)); st.users = st.users || {}; return st; } catch (e) { return { last: null, users: {} }; } }
function saveStore(st) { try { GLib.mkdir_with_parents(CONFIG_DIR, 0o700); GLib.file_set_contents(PROFILES, JSON.stringify(st, null, 1)); GLib.chmod(PROFILES, 0o600); return true; } catch (e) { return false; } }
function hashPin(pin, salt) { return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, salt + ":" + pin, -1); }
let readerCache = null;
function screenReaderRunning() {
  if (readerCache !== null) return readerCache;
  try { const [, out] = GLib.spawn_command_line_sync("pgrep -f -i -c /linda-|orca"); readerCache = parseInt(new TextDecoder().decode(out), 10) > 0; } catch (e) { readerCache = false; }
  return readerCache;
}
function fillSettings(s) {
  s = s || {};
  for (const k in DEFAULTS) if (!(k in s)) s[k] = DEFAULTS[k];
  for (const k of Object.keys(s)) if (!(k in DEFAULTS)) delete s[k];
  // With a screen reader, it reads the buttons itself; the host still reads every screen.
  if (s.speakMenus === null) s.speakMenus = !screenReaderRunning();
  return s;
}

// ---- Speech and sound ---------------------------------------------------------------------
class Speaker {
  constructor() { this.pipe = null; this.proc = null; if (SILENT) return; try { this.proc = Gio.Subprocess.new(["python3", GLib.build_filenamev([HERE, "speak_helper.py"])], Gio.SubprocessFlags.STDIN_PIPE); this.pipe = this.proc.get_stdin_pipe(); } catch (e) { this.proc = null; } }
  send(line) { if (!this.pipe) return; try { this.pipe.write_all(new TextEncoder().encode(line + "\n"), null); } catch (e) { this.pipe = null; } }
  say(text, urgent, rate) { this.send("SAY " + Math.round(rate || 175) + " " + (urgent ? 1 : 0) + " 0 " + String(text).replace(/\s+/g, " ")); }
  stop() { this.send("STOP"); }
  close() { this.stop(); if (this.proc) this.proc.force_exit(); }
}
class Audio {
  constructor(settings) {
    this.settings = settings; this.playing = new Set();
    this.dir = GLib.build_filenamev([GLib.get_user_cache_dir(), "forever-trivia", "sounds-" + NS.VERSION]);
    this.ok = Gst !== null && Gst.ElementFactory.find("playbin") !== null && !SILENT;
    if (this.ok) { try { this.maker = Gio.Subprocess.new(["gjs", GLib.build_filenamev([HERE, "makesounds.js"]), this.dir, WWW], Gio.SubprocessFlags.NONE); } catch (e) { this.maker = null; } }
  }
  path(name) { return GLib.build_filenamev([this.dir, name + ".wav"]); }
  play(name, vol) {
    if (!this.ok || !this.settings.sounds || this.playing.size > 20 || !GLib.file_test(this.path(name), GLib.FileTest.EXISTS)) return;
    const pb = Gst.ElementFactory.make("playbin", null); if (!pb) return;
    pb.set_property("uri", GLib.filename_to_uri(this.path(name), null)); pb.set_property("volume", Math.max(0, Math.min(1.5, (vol === undefined ? 1 : vol) * this.settings.effectsVolume / 100)));
    const bus = pb.get_bus(); bus.add_signal_watch();
    bus.connect("message", (_b, msg) => { if (msg.type === Gst.MessageType.EOS || msg.type === Gst.MessageType.ERROR) { pb.set_state(Gst.State.NULL); bus.remove_signal_watch(); this.playing.delete(pb); } });
    this.playing.add(pb); pb.set_state(Gst.State.PLAYING);
  }
  stopAll() { for (const pb of this.playing) pb.set_state(Gst.State.NULL); this.playing.clear(); if (this.maker) this.maker.force_exit(); }
}

// ---- The window --------------------------------------------------------------------------------
const TABS = [["play", "_Play"], ["goals", "Daily _Goals"], ["awards", "A_chievements"], ["account", "Sign _In"], ["settings", "Setti_ngs"], ["about", "_About"]];
class Win {
  constructor(app) {
    this.store = loadStore(); this.user = null; this.signedIn = false; this.timers = [];
    this.settings = fillSettings({}); this.guest = NS.newRecord();
    this.speaker = new Speaker(); this.audio = new Audio(this.settings);
    this.rng = NS.makeRng((Date.now() ^ 0x5eed) >>> 0);
    this.win = new Gtk.ApplicationWindow({ application: app, title: NAME, default_width: 960, default_height: 760 });
    this.css = new Gtk.CssProvider();
    Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), this.css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    const outer = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    this.stack = new Gtk.Stack({ vexpand: true });
    this.status = new Gtk.Label({ label: "", wrap: true, xalign: 0, margin: 8, selectable: true });
    this.status.get_style_context().add_class("status");
    outer.pack_start(this.stack, true, true, 0); outer.pack_start(this.status, false, false, 0);
    this.win.add(outer);
    this.win.connect("key-press-event", (_w, ev) => this.onKey(ev));
    this.win.connect("set-focus", (_w, widget) => this.onFocus(widget));
    this.win.connect("delete-event", () => { this.quit(); return false; });
    this.applyStyle();
    this.signInPage(true);
    this.win.show_all();
  }
  // ---- helpers
  // spoken: what the host says, when it differs from what is shown (the Spelling Bee word). It is spoken even if the voice is off.
  say(text, urgent, spoken) { if (!text) return; this.lastText = spoken || text; this.status.set_text(text); if (spoken) this.speaker.say(spoken, urgent, this.settings.rate); else if (this.settings.speech) this.speaker.say(text, urgent, this.settings.rate); }
  name(widget, name, desc) {
    const acc = widget.get_accessible();
    if (acc) { if (name) Atk.Object.prototype.set_name.call(acc, name); if (desc) Atk.Object.prototype.set_description.call(acc, desc); }
    if (desc) widget.set_tooltip_text(desc);
    return widget;
  }
  button(label, fn, desc, spoken) {
    const b = Gtk.Button.new_with_mnemonic(label);
    b.connect("clicked", () => { this.audio.play("click", 0.5); fn(); });
    this.name(b, spoken || label.replace(/_/g, ""), desc);
    const l = b.get_child(); if (l instanceof Gtk.Label) { l.set_line_wrap(true); l.set_xalign(0); }
    return b;
  }
  // A plain button whose label has no mnemonic (for text that may hold underscores).
  plain(label, fn, desc) { const b = new Gtk.Button({ label: label }); b.connect("clicked", () => { this.audio.play("click", 0.5); fn(); }); this.name(b, label, desc); const l = b.get_child(); if (l instanceof Gtk.Label) { l.set_line_wrap(true); l.set_xalign(0); } return b; }
  label(text, cls) { const l = new Gtk.Label({ label: text, wrap: true, xalign: 0, selectable: false }); if (cls) l.get_style_context().add_class(cls); return l; }
  reading(text, name) { const l = new Gtk.Label({ label: text, wrap: true, xalign: 0, selectable: true, can_focus: true }); l.get_style_context().add_class("reading"); if (name) this.name(l, name); return l; }
  entry(labelText, secret) {
    const box = new Gtk.Box({ spacing: 8 }), e = new Gtk.Entry({ visibility: !secret }), l = Gtk.Label.new_with_mnemonic(labelText);
    l.set_mnemonic_widget(e); this.name(e, labelText.replace(/_/g, "").replace(/:$/, ""));
    box.pack_start(l, false, false, 0); box.pack_start(e, true, true, 0); return [box, e];
  }
  navBar(current) {
    const bar = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, max_children_per_line: 6, min_children_per_line: 2 });
    TABS.forEach(([id, label], i) => {
      const b = this.button(label + (id === current ? " (open)" : ""), () => this.openTab(id), "Control+" + (i + 1), label.replace(/_/g, "") + " tab" + (id === current ? ", open" : ""));
      if (id === current) b.get_style_context().add_class("current");
      bar.add(b);
    });
    return bar;
  }
  clearTimers() { for (const t of this.timers) GLib.source_remove(t); this.timers = []; }
  later(ms, fn) { const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { this.timers = this.timers.filter(t => t !== id); fn(); return false; }); this.timers.push(id); }
  page(id, title, widgets, focus, back, tab) {
    this.clearTimers(); this.keyFn = null;
    const old = this.stack.get_child_by_name(id); if (old) this.stack.remove(old);
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin: 18 });
    if (tab !== null && this.signedIn) box.pack_start(this.navBar(tab || ""), false, false, 0);
    const h = this.label(title, "title"); box.pack_start(h, false, false, 0);
    for (const w of widgets) if (w) box.pack_start(w, false, false, 0);
    const scroll = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER }); scroll.add(box);
    this.stack.add_named(scroll, id); scroll.show_all(); this.stack.set_visible_child_name(id);
    this.pageId = id; this.backFn = back || null; this.win.set_title(title + " - " + NAME);
    if (focus) { this.quiet = true; focus.grab_focus(); this.quiet = false; }
  }
  onFocus(widget) {
    if (!widget || this.quiet || !this.settings.speech || !this.settings.speakMenus) return;
    const acc = widget.get_accessible(); let text = acc ? Atk.Object.prototype.get_name.call(acc) || "" : "";
    if (widget instanceof Gtk.CheckButton) text += widget.get_active() ? ", on" : ", off";
    if (widget instanceof Gtk.Scale) text += ", " + Math.round(widget.get_value());
    if (widget instanceof Gtk.Label && widget.get_selectable()) text = widget.get_text().slice(0, 300);
    const desc = acc ? Atk.Object.prototype.get_description.call(acc) : ""; if (desc && !(widget instanceof Gtk.Label)) text += ". " + desc;
    if (text) { this.audio.play("click", 0.3); this.speaker.say(text, true, this.settings.rate); }
  }
  applyStyle() {
    const size = this.settings.large ? 24 : 17;
    const colors = this.settings.contrast
      ? "window, scrolledwindow, viewport, box, label, flowbox, flowboxchild { background: #000; color: #fff; } button { background: #000; color: #ff0; border: 3px solid #ff0; } button:focus { background: #ff0; color: #000; } button label { background: transparent; color: inherit; } .current { border-width: 6px; }"
      : "window, viewport { background: #eef4ff; color: #0f1d3a; } button { background: #ffffff; color: #0f1d3a; border: 2px solid #1f4fa8; border-radius: 12px; } button:focus { background: #d6e6ff; outline: 4px solid #1c71d8; } .current { background: #ffd27a; font-weight: bold; } .status { background: #e3ecfb; } .reading { background: #ffffff; padding: 12px; } .title { color: #1f4fa8; } .timer { color: #1f4fa8; font-weight: bold; }";
    this.css.load_from_data(`* { font-size: ${size}px; } .title { font-size: ${size + 10}px; font-weight: bold; } .big { font-size: ${size + 4}px; font-weight: bold; } button { padding: 8px; } ${colors}`);
  }
  persist() { return saveStore(this.store); }
  rec() { const u = this.user ? this.store.users[this.user] : null; if (!u) { this.guest = NS.fixRecord(this.guest); return this.guest; } u.record = NS.fixRecord(u.record); return u.record; }
  openTab(id) {
    if (!this.signedIn) return;
    ({ play: () => this.playPage(), goals: () => this.goalsPage(), awards: () => this.awardsPage(), account: () => this.accountPage(), settings: () => this.settingsPage(), about: () => this.helpPage(() => this.playPage()) })[id]();
  }
  // ---- sign in
  signInPage(first) {
    this.signedIn = false; this.user = null;
    const names = Object.keys(this.store.users).sort((a, b) => (b === this.store.last) - (a === this.store.last) || a.localeCompare(b));
    const people = names.map(n => this.plain(n, () => this.signIn(n), (this.store.users[n].salt ? "Has a password. " : "") + NS.commas(NS.fixRecord(this.store.users[n].record).points) + " points"));
    const fresh = this.button("_New profile", () => this.newProfilePage(), "Make a profile so your progress is saved");
    this.page("signin", "Welcome to " + NAME, [this.label(names.length ? "Who is playing today? Choose your name. Your points, goals, achievements and settings are saved for you." : "Make a profile to save your progress, or play as a guest."),
      ...people, fresh, this.button("Play as a _guest", () => this.useProfile(null), "Nothing is saved"), this.button("_Help", () => this.helpPage(() => this.signInPage())), this.button("_Quit", () => this.quit())], people[0] || fresh, null, null);
    this.audio.play("hello");
    this.say((first ? "Welcome to " + NAME + "! " : "") + "Who is playing today? Choose your name, make a new profile, or play as a guest. Press F1 for help.", false);
  }
  signIn(name) {
    const u = this.store.users[name]; if (!u.salt) { this.useProfile(name); return; }
    const [box, e] = this.entry("_Password:", true);
    const ok = this.button("_Sign in", () => { if (hashPin(e.get_text(), u.salt) === u.hash) this.useProfile(name); else { this.audio.play("wrong"); this.say("That password is not right. Try again.", true); e.set_text(""); e.grab_focus(); } });
    e.connect("activate", () => ok.clicked());
    this.page("password", "Password for " + name, [box, ok, this.button("_Back", () => this.signInPage())], e, () => this.signInPage(), null);
    this.say("Type the password for " + name + ", then press Enter.", true);
  }
  newProfilePage(keepGuest, made) {
    const [nb, name] = this.entry("_Name:", false), [pb, pin] = this.entry("_Password (you can leave it empty):", true), [pb2, pin2] = this.entry("_Type the password again:", true);
    const back = () => (made ? this.playPage() : this.signedIn ? this.accountPage() : this.signInPage());
    const make = this.button("_Make my profile", () => {
      const n = name.get_text().trim(); let err = "";
      if (!n) err = "Type your name first."; else if (n.length > 30) err = "Use a shorter name, 30 letters or fewer.";
      else if (Object.keys(this.store.users).some(k => k.toLowerCase() === n.toLowerCase())) err = "There is already a profile called " + n + ".";
      else if (pin.get_text() !== pin2.get_text()) err = "The two passwords are not the same.";
      if (err) { this.audio.play("wrong"); this.say(err, true); return; }
      const salt = pin.get_text() ? GLib.uuid_string_random() : "";
      this.store.users[n] = { salt: salt, hash: salt ? hashPin(pin.get_text(), salt) : "", settings: fillSettings({}), record: keepGuest && !this.user ? this.guest : NS.newRecord() };
      if (!saveStore(this.store)) this.say("Your profile could not be saved to disk.", true);
      if (made) { this.audio.play("hello"); made(n); return; }
      this.useProfile(n, true);
    });
    name.connect("activate", () => pin.grab_focus());
    this.page("newprofile", "New profile", [nb, pb, pb2, make, this.button("_Back", back)], name, back, null);
    this.say("Make a new profile. Type your name. A password is only needed if you want one. Then press Make my profile.", true);
  }
  useProfile(name, fresh) {
    this.user = name; this.signedIn = true;
    if (name) { const u = this.store.users[name]; u.settings = fillSettings(u.settings); u.record = NS.fixRecord(u.record); this.settings = u.settings; this.store.last = name; saveStore(this.store); }
    else { this.settings = fillSettings({}); this.guest = NS.newRecord(); }
    this.audio.settings = this.settings; this.applyStyle();
    this.playPage(name ? (fresh ? "Welcome, " + name + "!" : "Welcome back, " + name + "!") : "Hi, guest! Your progress will not be saved. Choose Sign In to make a profile.");
  }
  // ---- play
  savedGames() { const u = this.user ? this.store.users[this.user] : null; if (!u) return {}; if (!u.saved || typeof u.saved !== "object") u.saved = {}; return u.saved; }
  playPage(greet) {
    const r = this.rec(), d = NS.dailyGoals(r, NS.today()), sg = this.savedGames();
    const saved = Object.keys(sg).map(k => this.plain(NS.savedLine(sg[k]), () => this.resume(k)));
    const modes = NS.MODES.map((m, i) => this.plain((i + 1) + ". " + m.title, () => this.answerPage(m.id), m.about));
    const left = d.goals.filter(g => !g.done).length;
    this.page("play", "Play Forever Trivia", [...saved, this.label("You have " + NS.commas(r.points) + " points. " + (left ? left + " of today's 3 daily goals left." : "All of today's daily goals are done!")), ...modes], saved[0] || modes[0], null, "play");
    this.keyFn = k => { const n = parseInt(k, 10); if (n >= 1 && n <= NS.MODES.length) { this.answerPage(NS.MODES[n - 1].id); return true; } return false; };
    this.say((greet ? greet + " " : "") + "Play. " + (saved.length ? saved.length + " saved game" + (saved.length > 1 ? "s are" : " is") + " waiting at the top. " : "") + "Press 1 for the board game, or 2 for Quick Questions.", true);
  }
  // Typed answers, or multiple choice: asked before every game.
  answerPage(mode) {
    const st = this.settings;
    this.current = mode;
    const typed = this.plain("1. Type my answers", () => { st.answers = "type"; this.persist(); this.startPage(mode); }, "A box to type each answer in");
    const multi = this.plain("2. Multiple choice", () => { st.answers = "choose"; this.persist(); this.startPage(mode); }, "Choose one of four answers");
    const len = this.plain("3. Game length: " + (st.length === "Quick" ? "Quick, three stars and five questions each" : "Full, six stars and ten questions each") + ". Press to change", () => { st.length = st.length === "Quick" ? "Full" : "Quick"; this.persist(); this.answerPage(mode); });
    this.page("answers", NS.modeTitle(mode), [this.label("How do you want to answer? Last time you chose " + (st.answers === "type" ? "to type your answers." : "multiple choice.")), typed, multi, len, this.button("_Back", () => this.playPage())], st.answers === "type" ? typed : multi, () => this.playPage(), "play");
    this.keyFn = k => { if (k === "1") { typed.clicked(); return true; } if (k === "2") { multi.clicked(); return true; } if (k === "3") { len.clicked(); return true; } return false; };
    this.say(NS.modeTitle(mode) + ". How do you want to answer? Press 1 to type your answers, or 2 for multiple choice. Press 3 to change the game length; it is " + st.length + ".", true);
  }
  startPage(mode) {
    this.current = mode;
    const title = NS.modeTitle(mode), me = this.user || "Guest", first = [{ name: me, guest: !this.user }];
    const bs = [1, 2, 3, 4].map(n => this.plain(n + (n === 1 ? " player, just " + me : " players"), () => n === 1 ? this.startGame(mode, first) : this.choosePlayer(mode, first, n), "Key " + n));
    const kids = [this.label("How many players? Up to four people can take turns on this computer. Each player signs in, or plays as a guest.")].concat(bs);
    if (this.user && this.savedGames()[mode]) kids.unshift(this.label("You already have a saved " + title + ". Starting a new one replaces it."));
    kids.push(this.button("_Back", () => this.answerPage(mode)));
    this.page("players", title, kids, bs[0], () => this.answerPage(mode), "play");
    this.keyFn = k => { const n = parseInt(k, 10); if (n >= 1 && n <= 4) { bs[n - 1].clicked(); return true; } return false; };
    this.say(title + ". How many players? Press 1, 2, 3 or 4.", true);
  }
  choosePlayer(mode, chosen, total) {
    const k = chosen.length + 1, title = NS.modeTitle(mode);
    if (k > total) { this.startGame(mode, chosen); return; }
    const taken = chosen.map(c => c.name.toLowerCase()), add = entry => this.choosePlayer(mode, chosen.concat([entry]), total), again = () => this.choosePlayer(mode, chosen, total);
    const names = Object.keys(this.store.users).filter(n => taken.indexOf(n.toLowerCase()) < 0).sort((a, b) => a.localeCompare(b));
    const people = names.map(n => this.plain(n, () => {
      const u = this.store.users[n]; if (!u.salt) { add({ name: n }); return; }
      const [box, e] = this.entry("_Password for " + n + ":", true);
      const ok = this.button("_Sign in", () => { if (hashPin(e.get_text(), u.salt) === u.hash) add({ name: n }); else { this.audio.play("wrong"); this.say("That password is not right. Try again.", true); e.set_text(""); e.grab_focus(); } });
      e.connect("activate", () => ok.clicked());
      this.page("password", "Password for " + n, [box, ok, this.button("_Back", again)], e, again, null);
      this.say(n + ", type your password, then press Enter.", true);
    }, this.store.users[n].salt ? "Has a password" : null));
    let guestName = "Player " + k; while (taken.indexOf(guestName.toLowerCase()) >= 0) guestName += " B";
    const guest = this.plain("Play as a guest, " + guestName, () => add({ name: guestName, guest: true }), "Progress is not saved");
    const fresh = this.button("Make a _new profile", () => this.newProfilePage(false, n => add({ name: n })));
    this.page("pick", title + ": player " + k, [this.label("Who is player " + k + " of " + total + "? Choose a profile, play as a guest, or make a new profile.")].concat(people, [guest, fresh, this.button("_Back", () => this.startPage(mode))]), people[0] || guest, () => this.startPage(mode), null);
    this.say("Who is player " + k + "? " + (names.length ? "Choose a name, " : "") + "play as a guest, or make a new profile.", true);
  }
  playersFor(entries) {
    return entries.map((e, i) => {
      if (!e.guest && this.store.users[e.name]) { const u = this.store.users[e.name]; u.record = NS.fixRecord(u.record); return { name: e.name, rec: u.record }; }
      return { name: e.name, rec: i === 0 ? this.rec() : NS.newRecord() };
    });
  }
  startGame(mode, entries) {
    this.current = mode;
    const game = NS.newGame(mode, this.settings, entries, (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0);
    this.run(() => new NS.Session(game, this.playersFor(entries), () => this.persist()));
  }
  resume(mode) {
    const game = this.savedGames()[mode];
    this.current = mode;
    this.run(() => new NS.Session(JSON.parse(JSON.stringify(game)), this.playersFor(game.names), () => this.persist()),
      () => { delete this.savedGames()[mode]; this.persist(); this.playPage(); this.say("Sorry, that saved game could not be continued, so it was removed.", true); });
  }
  run(make, failed) {
    try { this.sess = make(); } catch (e) { logError(e); if (failed) failed(); else this.say("Something went wrong: " + e.message, true); return; }
    this.keep(); this.showScreen(this.sess.screen);
  }
  // The game is saved after every move, for the signed-in player. A finished game is removed.
  keep() {
    const sess = this.sess;
    if (!this.user || !sess || sess.game.names[0].guest) return;
    if (sess.screen.done) delete this.savedGames()[sess.game.mode]; else this.savedGames()[sess.game.mode] = sess.game;
    this.persist();
  }
  now() { return GLib.get_monotonic_time() / 1000; }
  act(move) {
    const ms = this.shown && this.shown.timed ? Math.round(this.now() - this.qStart) : undefined;
    try { if (move.t !== undefined) this.sess.type(move.t, ms); else this.sess.choose(move.c, ms); } catch (e) { logError(e); this.say("Something went wrong: " + e.message, true); return; }
    this.keep(); this.showScreen(this.sess.screen);
  }
  showScreen(scr) {
    this.shown = scr;
    const kids = [this.reading(scr.text, "The host says")];
    let focus = null, timerLabel = null;
    if (scr.timed) {
      if (!scr.keepTime) this.qStart = this.now();
      if (this.settings.timer) { timerLabel = this.label("Time: 0 seconds", "timer"); timerLabel.get_accessible().set_role(Atk.Role.UNKNOWN); kids.push(timerLabel); }
    }
    if (scr.input) {
      const [box, e] = this.entry(scr.input.label + ":", false);
      const send = () => { if (!e.get_text().trim()) { this.audio.play("wrong"); this.say("Type your answer first, or choose I don't know.", true); e.grab_focus(); return; } this.act({ t: e.get_text() }); };
      e.connect("activate", send);
      kids.push(box, this.button("_Enter my answer", send));
      focus = e;
    }
    const bs = scr.choices.map((c, i) => this.plain((i < 9 ? (i + 1) + ". " : "") + c.label, () => this.act({ c: i })));
    kids.push(...bs);
    kids.push(this.button("_Hear it again", () => this.say(scr.text, true), "Key R"));
    const canSave = this.user && !this.sess.game.names[0].guest;
    if (scr.done) {
      const again = this.button("_Play again with the same players", () => this.startGame(this.sess.game.mode, this.sess.game.names));
      kids.push(again, this.button("Daily _goals", () => this.goalsPage()), this.button("_Back to Play", () => this.playPage()));
      if (!bs.length) focus = again;
    } else {
      if (canSave) kids.push(this.button("_Save and leave", () => { this.speaker.stop(); this.keep(); this.playPage(); this.say("Saved. Find it under Continue on the Play page.", true); }, "Continue later from the Play page"));
      kids.push(this.button(canSave ? "_Leave and delete this game" : "_Leave the game", () => { this.speaker.stop(); if (canSave) { delete this.savedGames()[this.sess.game.mode]; this.persist(); } this.playPage(); }));
    }
    this.page("game", scr.title, kids, focus || bs[0], () => this.playPage(), "play");
    if (timerLabel) { const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => { timerLabel.set_text("Time: " + Math.floor((this.now() - this.qStart) / 1000) + " seconds"); return true; }); this.timers.push(id); }
    this.keyFn = k => {
      const n = parseInt(k, 10);
      if (n >= 1 && n <= Math.min(9, scr.choices.length)) { this.audio.play("click", 0.5); this.act({ c: n - 1 }); return true; }
      if (k === "r" || k === "R") { this.say(scr.text, true); return true; }
      return false;
    };
    if (scr.sound) this.audio.play(scr.sound);
    (scr.sounds || []).forEach(([ms, n]) => { if (ms) this.later(ms, () => this.audio.play(n)); else this.audio.play(n); });
    if (/Achievement|Daily goal done|All three daily goals/.test(scr.text)) this.later(1200, () => this.audio.play(/Achievement/.test(scr.text) ? "badge" : "goal"));
    this.say(scr.text, true);
  }
  // ---- daily goals and achievements
  goalsPage() {
    const r = this.rec(), day = NS.today(), d = NS.dailyGoals(r, day);
    const lines = ["Today's daily goals, " + day + ":", NS.goalsText(r, day), "", "Each goal done earns " + NS.GOAL_BONUS + " bonus points. Finish all three, day after day, to build a goal streak.",
      "Your goal streak: " + r.goalStreak + " day" + (r.goalStreak === 1 ? "" : "s") + ". Days with all three goals done: " + r.fullDays + ".", "",
      "Your totals: " + NS.commas(r.points) + " points. " + r.right + " right and " + r.wrong + " wrong. Best game: " + NS.commas(r.bestGame) + " points. Board games: " + r.games + " played, " + r.wins + " won. Quick Questions rounds: " + r.quizzes + ".",
      "Right answers by category: " + NS.CATEGORIES.map(c => c.name + ", " + (r.catRight[c.id] || 0)).join("; ") + "."];
    if (r.history.length) { lines.push("", "Recent games, newest first:"); r.history.slice(0, 15).forEach(h => lines.push(h.date + ", " + (h.mode === "quick" ? "Quick Questions, " + h.right + " of " + h.of + " right" : "board game" + (h.won ? ", won" : "")) + ", " + NS.commas(h.points) + " points" + (h.players > 1 ? ", " + h.players + " players" : "") + ".")); }
    const body = this.reading(lines.join("\n"), "Daily goals");
    this.page("goals", "Daily Goals", [body, this.button("_Play now", () => this.playPage())], body, () => this.playPage(), "goals");
    this.say("Daily goals. " + d.goals.map(g => g.text + (g.done ? ", done" : ", " + NS.commas(Math.min(g.have, g.target)) + " of " + NS.commas(g.target))).join(". ") + ". The details have focus.", true);
  }
  awardsPage() {
    const r = this.rec(), lines = ["Achievements: " + r.achievements.length + " of " + NS.ACHIEVEMENTS.length + "."];
    NS.ACHIEVEMENTS.forEach(a => lines.push((r.achievements.indexOf(a[0]) >= 0 ? "Earned: " : "Not yet: ") + a[1] + ". " + a[2]));
    const body = this.reading(lines.join("\n"), "Achievements"), kids = [body];
    if (r.right + r.wrong) kids.push(this.button("_Start over: clear my points, goals and achievements", () => this.clearPage()));
    this.page("awards", "Achievements", kids, body, () => this.playPage(), "awards");
    this.say("Achievements. You have " + r.achievements.length + " of " + NS.ACHIEVEMENTS.length + ". The list has focus.", true);
  }
  clearPage() {
    const no = this.button("_No, keep it all", () => this.awardsPage());
    this.page("clear", "Start over?", [this.label("This clears every point, goal, achievement and result for " + (this.user || "the guest") + ". It cannot be undone."), no,
      this.button("_Yes, start over", () => { const r = this.rec(), f = NS.newRecord(); for (const k in f) r[k] = f[k]; this.persist(); this.awardsPage(); this.say("A fresh start!", true); })], no, () => this.awardsPage(), "awards");
    this.say("Start over? This cannot be undone. Choose No or Yes.", true);
  }
  // ---- account, settings, help
  accountPage() {
    const items = [];
    let text;
    if (this.user) {
      text = "You are signed in as " + this.user + ". Your progress saves by itself after every answer. You have " + NS.commas(this.rec().points) + " points.";
      items.push(this.label(text), this.button("_Save my progress now", () => { const okSaved = saveStore(this.store); this.audio.play(okSaved ? "badge" : "wrong"); this.say(okSaved ? "Saved! Your progress is safe." : "Could not save. Is the disk full?", true); }),
        this.button("_Change my password", () => this.passwordPage()), this.button("S_witch profile", () => this.signInPage()), this.button("Make a _new profile", () => this.newProfilePage()));
    } else {
      text = "You are a guest, so your progress is not saved yet. Make a profile to keep it.";
      items.push(this.label(text), this.button("_Make a profile and keep my progress", () => this.newProfilePage(true)), this.button("Sign _in as someone else", () => this.signInPage()));
    }
    items.push(this.label("Your progress is kept on this computer, in your own folder: " + PROFILES + ". Nothing is sent anywhere."));
    this.page("account", "Sign In", items, items[1], () => this.playPage(), "account");
    this.say("Sign In. " + text, true);
  }
  passwordPage() {
    const u = this.store.users[this.user];
    const [ob, old] = this.entry("_Old password:", true), [pb, pin] = this.entry("_New password (empty for none):", true), [pb2, pin2] = this.entry("_Type the new password again:", true);
    const ok = this.button("_Change password", () => {
      if (u.salt && hashPin(old.get_text(), u.salt) !== u.hash) { this.audio.play("wrong"); this.say("The old password is not right.", true); return; }
      if (pin.get_text() !== pin2.get_text()) { this.audio.play("wrong"); this.say("The two new passwords are not the same.", true); return; }
      u.salt = pin.get_text() ? GLib.uuid_string_random() : ""; u.hash = u.salt ? hashPin(pin.get_text(), u.salt) : "";
      saveStore(this.store); this.accountPage(); this.say(u.salt ? "Your new password is saved." : "Your password is removed.", true);
    });
    this.page("password2", "Change my password", (u.salt ? [ob] : []).concat([pb, pb2, ok, this.button("_Back", () => this.accountPage())]), u.salt ? old : pin, () => this.accountPage(), "account");
    this.say("Change your password. " + (u.salt ? "Type your old password first." : "Type a new password, twice."), true);
  }
  settingsPage() {
    const st = this.settings;
    const check = (label, key, after) => { const c = Gtk.CheckButton.new_with_mnemonic(label); c.set_active(!!st[key]); this.name(c, label.replace(/_/g, "")); c.connect("toggled", () => { st[key] = c.get_active(); this.persist(); if (after) after(); this.audio.play("click"); }); return c; };
    const scale = (label, key, lo, hi, step) => { const box = new Gtk.Box({ spacing: 8 }), sc = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, lo, hi, step); sc.set_value(st[key]); sc.set_hexpand(true);
      const l = Gtk.Label.new_with_mnemonic(label); l.set_mnemonic_widget(sc); this.name(sc, label.replace(/_/g, "").replace(/:$/, ""));
      sc.connect("value-changed", () => { st[key] = Math.round(sc.get_value()); this.persist(); }); box.pack_start(l, false, false, 0); box.pack_start(sc, true, true, 0); return box; };
    const radios = (title, key, opts) => {
      const frame = new Gtk.Frame({ label: title }), box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, margin: 6 });
      let group = null, first = null;
      opts.forEach(([v, text]) => {
        const r = group ? new Gtk.RadioButton({ label: text, use_underline: true, group: group }) : new Gtk.RadioButton({ label: text, use_underline: true });
        group = group || r; first = first || r;
        this.name(r, title + ": " + text.replace(/_/g, ""));
        r.set_active(st[key] === v);
        r.connect("toggled", () => { if (r.get_active()) { st[key] = v; this.persist(); this.audio.play("click"); } });
        box.pack_start(r, false, false, 0);
      });
      frame.add(box); frame._first = first; return frame;
    };
    const ans = radios("How I answer", "answers", [["type", "_Type my answers"], ["choose", "_Multiple choice"]]);
    this.page("settings", "Settings", [ans, radios("Game length", "length", [["Quick", "_Quick: three stars, five Quick Questions each"], ["Full", "_Full: six stars, ten Quick Questions each"]]),
      check("Show the answer _timer on the screen", "timer"),
      check("Host _voice (reads every screen)", "speech"), check("Read _buttons aloud as I move", "speakMenus"), scale("Voice _speed:", "rate", 90, 320, 5),
      check("Sound e_ffects", "sounds"), scale("Effects vo_lume:", "effectsVolume", 0, 100, 5),
      check("_Large text", "large", () => this.applyStyle()), check("High c_ontrast", "contrast", () => this.applyStyle()),
      this.label(this.user ? "Settings are saved for " + this.user + "." : "You are a guest: settings are not saved."), this.button("He_lp", () => this.helpPage(() => this.settingsPage()))], ans._first, () => this.playPage(), "settings");
    this.say("Settings. How you answer, game length, timer, voice, sounds and looks.", true);
  }
  helpPage(back) {
    const text = NS.HELP_TEXT + "\n\nSound effects:\n" + Object.keys(NS.SK.SOUND_GUIDE).map(k => NS.SK.SOUND_GUIDE[k]).join(".\n") + ".";
    const l = this.reading(text, "Help"), b = this.button("_Back", back);
    this.page("help", "About and Help", [l, b], l, back, this.signedIn ? "about" : null);
    this.say("About and Help. The help text has focus. Press Escape to go back.", true);
  }
  // ---- keys
  onKey(ev) {
    const name = Gdk.keyval_name(ev.get_keyval()[1]) || "", st = this.settings, mods = ev.get_state()[1], ctrl = mods & Gdk.ModifierType.CONTROL_MASK;
    if (name === "F1") { if (this.pageId !== "help") this.helpPage(this.signedIn ? () => this.playPage() : () => this.signInPage()); return true; }
    if (name === "F2") { st.speech = !st.speech; this.persist(); if (!st.speech) this.speaker.stop(); this.speaker.say(st.speech ? "Voice on." : "Voice off.", true, st.rate); return true; }
    if (name === "F3") { st.sounds = !st.sounds; this.persist(); this.say(st.sounds ? "Sound effects on." : "Sound effects off.", true); return true; }
    if (name === "F5") { if (this.lastText) this.say(this.lastText, true); return true; }
    if (ctrl && /^[1-6]$/.test(name) && this.signedIn) { this.openTab(TABS[parseInt(name, 10) - 1][0]); return true; }
    if (name === "Escape") { this.speaker.stop(); if (this.backFn) this.backFn(); return true; }
    const focus = this.win.get_focus(), typing = focus instanceof Gtk.Entry || focus instanceof Gtk.TextView;
    if (this.keyFn && !typing && !(mods & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.MOD1_MASK))) {
      if (this.keyFn(name.replace(/^KP_/, ""))) return true;
    }
    return false;
  }
  quit() { this.clearTimers(); this.audio.stopAll(); this.speaker.close(); this.persist(); this.win.destroy(); }
}
function logError(e) { try { printerr("Forever Trivia: " + e.message + "\n" + e.stack); } catch (x) { /* nothing */ } }
// A check for tests: play both games on a hidden screen with the keys and the answer box, then quit.
function selfTest(w) {
  const check = (c, m) => { if (!c) throw new Error("self test: " + m); };
  const playOut = (label) => {
    let guard = 0, screens = 0;
    while (!w.shown.done && guard++ < 3000) {
      screens++;
      const sc = w.shown;
      check(w.pageId === "game", "a game page is open in " + label);
      const endIdx = sc.choices.findIndex(c => c.label === "End the game now");
      if (guard > 150 && endIdx >= 0) { w.keyFn(String(endIdx + 1)); w.keyFn("1"); continue; }
      if (sc.input && guard % 3) {
        const e = w.win.get_focus();
        check(e instanceof Gtk.Entry, "the answer box has focus in " + label);
        e.set_text(guard % 2 ? "Paris" : "mars"); e.activate();
      } else {
        const real = sc.choices.map((c, i) => i).filter(i => i < 9 && !/^Hear |^I don't know|^End the game|^No, keep/.test(sc.choices[i].label));
        const i = real.length ? real[guard % real.length] : 0;
        check(w.keyFn(String(i + 1)), "number key chooses on " + sc.title);
      }

    }
    check(w.shown.done, label + " finished");
    return screens;
  };
  w.store.users.Sam = { salt: "", hash: "", settings: fillSettings({}), record: NS.newRecord() };
  w.store.users.Lee = { salt: "s1", hash: hashPin("pw", "s1"), settings: fillSettings({}), record: NS.newRecord() };
  w.useProfile("Sam");
  for (const t of TABS) w.openTab(t[0]);
  let screens = 0, games = 0;
  for (const mode of ["quick", "board"]) for (const answers of [1, 2]) for (const count of [1, 2, 4]) {
    w.answerPage(mode);
    check(w.pageId === "answers" && w.keyFn(String(answers)), "answer style page");
    check(w.settings.answers === (answers === 1 ? "type" : "choose"), "answer style chosen");
    check(w.pageId === "players" && w.keyFn(String(count)), "players page");
    for (let k = 2; k <= count; k++) { const g = w.stack.get_visible_child().get_child().get_child().get_children().filter(x => x instanceof Gtk.Button && /^Play as a guest/.test(x.get_label())); check(g.length === 1, "guest button"); g[0].clicked(); }
    screens += playOut(mode + " " + answers + " " + count); games++;
    check(!w.savedGames()[mode], mode + " is not saved after it ends");
  }
  check(w.rec().history.length === games && w.rec().right + w.rec().wrong > 0, "Sam's games and answers saved: " + w.rec().history.length);
  check(NS.dailyGoals(w.rec(), NS.today()).goals.length === 3, "daily goals");
  // Lee signs in with a password; save and leave; continue; finish.
  w.answerPage("quick"); w.keyFn("1"); w.keyFn("2");
  const lee = w.stack.get_visible_child().get_child().get_child().get_children().filter(x => x instanceof Gtk.Button && x.get_label() === "Lee")[0];
  check(lee, "Lee is offered"); lee.clicked();
  check(w.pageId === "password", "Lee's password is asked"); const pe = w.win.get_focus(); pe.set_text("pw"); pe.activate();
  check(w.pageId === "game", "two player game started");
  w.keyFn("1");
  const e1 = w.win.get_focus(); e1.set_text("Paris"); e1.activate();
  const before = w.shown.title;
  check(w.savedGames().quick && w.savedGames().quick.actions.length === 2 && typeof w.savedGames().quick.actions[1].ms === "number", "saved after every move, with the time");
  w.playPage(); w.resume("quick");
  check(w.shown.title === before, "continued where it was left");
  screens += playOut("saved quick");
  check(w.store.users.Lee.record.history.length === 1 && !w.savedGames().quick, "Lee's progress saved and the finished game removed");
  check(JSON.parse(readText(PROFILES)).users.Lee.record.history.length === 1, "written to disk");
  w.goalsPage(); w.awardsPage(); w.clearPage(); w.accountPage(); w.settingsPage(); w.helpPage(() => {}); w.signInPage(); w.newProfilePage();
  print("SELFTEST OK " + games + " games with 1 to 4 players, typed and multiple choice, save and continue, " + screens + " screens, " + NS.commas(w.rec().points) + " points");
  w.quit();
}
const app = new Gtk.Application({ application_id: APP_ID, flags: Gio.ApplicationFlags.FLAGS_NONE });
let main = null;
app.connect("activate", () => {
  if (main) { main.win.present(); return; }
  main = new Win(app);
  if (GLib.getenv("FOREVER_TRIVIA_SELFTEST")) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => { try { selfTest(main); } catch (e) { print("SELFTEST FAILED " + e.message + "\n" + e.stack); main.quit(); } return false; });
});
app.run([System.programInvocationName].concat(ARGV));
