#!/bin/bash
# Build the Linux AppImage + .deb inside WSL and copy them into the Windows dist/ folder.
# Run from Windows:  wsl -e bash /mnt/c/Users/<you>/campfire-launcher/scripts/build-linux.sh
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$HOME/campfire-build"
export PATH="$HOME/.local/node/bin:$PATH"
mkdir -p "$WORK"
rsync -a --delete --exclude node_modules --exclude dist --exclude .test-home --exclude .git "$SRC/" "$WORK/"
cd "$WORK"
npm ci --no-audit --no-fund
rm -rf dist
npm run dist:linux
mkdir -p "$SRC/dist"
cp dist/*.AppImage dist/*.deb dist/latest-linux.yml "$SRC/dist/"
ls -la "$SRC/dist" | grep -iE "appimage|deb|linux"
