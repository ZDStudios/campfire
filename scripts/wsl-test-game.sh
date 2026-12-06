#!/bin/bash
# Linux smoke test: install + launch Minecraft through Campfire's code, inside WSL.
set -o pipefail
export PATH="$HOME/.local/node/bin:$PATH"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$HOME/campfire-build"
rsync -a --exclude node_modules --exclude dist --exclude dist-test --exclude .test-home --exclude .git "$SRC/" "$HOME/campfire-build/"
cd "$HOME/campfire-build" && npm ci --no-audit --no-fund >/dev/null 2>&1
CAMPFIRE_HOME="$HOME/cf-linux-test" node scripts/smoke-install.js 1.21.1 fabric --launch 2>&1 | grep -vE "^\s" | tail -25
ls -la "$HOME/cf-linux-test/runtime/java-runtime-delta/bin/java" 2>&1
