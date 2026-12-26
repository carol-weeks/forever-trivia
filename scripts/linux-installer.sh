#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Forever Trivia Linux installer. Download it from the GitHub release page, then run:
#   bash ForeverTrivia-Linux-Installer.sh
# It downloads the newest ForeverTrivia-Linux.tar.gz and installs Forever Trivia for you,
# with a menu entry. It works on Arch, Debian, Ubuntu, Fedora and NixOS (Sona).
# It asks for your password with sudo only if something the app needs is missing.
set -euo pipefail
ASSET=ForeverTrivia-Linux.tar.gz
say() { printf '%s\n' "$*"; }
[ "$(uname -s)" = Linux ] || { say "This installer is for Linux. Windows has ForeverTrivia-Setup.exe on the release page."; exit 1; }
command -v curl >/dev/null || { say "curl is missing. Install curl, then run this again."; exit 1; }
WORK=$(mktemp -d "${TMPDIR:-/tmp}/forever-trivia-install.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
say "Downloading the newest Forever Trivia for Linux."
got=""
for repo in sona-groop/forever-trivia carol-weeks/forever-trivia jhdrummer3/forever-trivia; do
  if curl -fsSL --retry 3 -o "$WORK/$ASSET" "https://github.com/$repo/releases/latest/download/$ASSET"; then got=$repo; break; fi
done
[ -n "$got" ] || { say "Could not download $ASSET from GitHub. Check the internet connection and try again."; exit 1; }
tar xzf "$WORK/$ASSET" -C "$WORK"
say "Installing."
bash "$WORK/ForeverTrivia/scripts/build-linux.sh"
