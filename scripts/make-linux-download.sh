#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Builds the Linux download for a release: dist/ForeverTrivia-Linux.tar.gz
# and dist/ForeverTrivia-Linux-Installer.sh.
#   bash scripts/make-linux-download.sh [TAG]     (default: the newest tag)
# The download holds the app's code from TAG, with the Linux installer
# scripts from the current branch. The starter "forever-trivia" at the top runs it.
set -euo pipefail
cd "$(dirname "$0")/.."
TAG=${1:-$(git describe --tags --abbrev=0)}
OUT=dist; mkdir -p "$OUT"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
git archive --prefix=ForeverTrivia/ "$TAG" | tar x -C "$W"
mkdir -p "$W/ForeverTrivia/scripts"
cp scripts/build-linux.sh scripts/linux-installer.sh scripts/make-linux-download.sh "$W/ForeverTrivia/scripts/"
cp forever-trivia "$W/ForeverTrivia/forever-trivia"
# Only the starter and the .sh scripts may be marked as programs.
find "$W/ForeverTrivia" -type f ! -name '*.sh' -exec chmod a-x {} +
chmod +x "$W/ForeverTrivia/forever-trivia" "$W/ForeverTrivia"/scripts/*.sh
tar czf "$OUT/ForeverTrivia-Linux.tar.gz" --owner=0 --group=0 --sort=name -C "$W" ForeverTrivia
cp scripts/linux-installer.sh "$OUT/ForeverTrivia-Linux-Installer.sh"
echo "Made $OUT/ForeverTrivia-Linux.tar.gz and $OUT/ForeverTrivia-Linux-Installer.sh from $TAG."
