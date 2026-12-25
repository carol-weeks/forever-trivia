# SPDX-License-Identifier: AGPL-3.0-or-later
# Forever Trivia. Copyright (C) 2026 Carol and Josh (jhdrummer3).
{ lib, stdenv, gjs, gtk3, gobject-introspection, wrapGAppsHook3, gst_all_1, at-spi2-core
, gsettings-desktop-schemas, python3, espeak-ng, procps, nodejs }:

stdenv.mkDerivation {
  pname = "forever-trivia";
  version = "1.0.0";
  src = lib.cleanSource ./.;
  nativeBuildInputs = [ wrapGAppsHook3 gobject-introspection nodejs ];
  buildInputs = [ gjs gtk3 at-spi2-core gsettings-desktop-schemas gst_all_1.gstreamer gst_all_1.gst-plugins-base gst_all_1.gst-plugins-good ];
  dontBuild = true;
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    node tests/test_trivia.js
    runHook postCheck
  '';
  installPhase = ''
    runHook preInstall
    d=$out/share/forever-trivia
    mkdir -p $d/www $d/linux $out/bin
    cp www/sounds.js www/questions.js www/forever.js $d/www/
    cp linux/main.js linux/makesounds.js linux/speak_helper.py linux/app_voices.py $d/linux/
    cat > $out/bin/forever-trivia <<SH
    #!${stdenv.shell}
    exec ${gjs}/bin/gjs $d/linux/main.js "\$@"
    SH
    chmod +x $out/bin/forever-trivia
    install -Dm644 data/org.sona.ForeverTrivia.desktop $out/share/applications/org.sona.ForeverTrivia.desktop
    install -Dm644 data/org.sona.ForeverTrivia.svg $out/share/icons/hicolor/scalable/apps/org.sona.ForeverTrivia.svg
    runHook postInstall
  '';
  preFixup = ''
    gappsWrapperArgs+=(--prefix PATH : ${lib.makeBinPath [ python3 espeak-ng procps gjs ]})
  '';
  meta = {
    description = "Forever Trivia: a trivia board game for blind and sighted players, for 1 to 4 people";
    license = lib.licenses.agpl3Plus;
    mainProgram = "forever-trivia";
    platforms = lib.platforms.linux;
  };
}
