#!/bin/sh
# Usage: scripts/shot.sh out.png "<js to run before capture>" [delay]
cd "$(dirname "$0")/.."
CAMPFIRE_HOME="$PWD/.test-home" CAMPFIRE_DEV=1 CAMPFIRE_CAPTURE="$(cygpath -w "$1")" CAMPFIRE_CAPTURE_DELAY=${3:-3500} CAMPFIRE_CAPTURE_JS="$2" timeout 90 npx electron . 2>&1 | grep -v "^$" | tail -15
