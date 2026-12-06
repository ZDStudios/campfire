#!/bin/bash
export PATH="$HOME/.local/node/bin:$PATH"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
rsync -a --exclude node_modules --exclude dist --exclude dist-test --exclude .test-home --exclude .git "$SRC/" "$HOME/campfire-build/"
cd "$HOME/campfire-build" && rm -f /tmp/raw.log
RAWLOG=/tmp/raw.log CAMPFIRE_HOME="$HOME/cf-linux-test" node scripts/smoke-install.js 1.21.1 fabric --launch 2>&1 | grep -E "^(LOG|STATE|Window)" | head -8
echo ----; head -c 1500 /tmp/raw.log | cat -A | head -20
