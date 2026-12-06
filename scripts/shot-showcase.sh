#!/bin/sh
# scripts/shot-showcase.sh out.jpg "<js>" [delay]: screenshot with the tidy .showcase-home profile and a demo server status.
cd "$(dirname "$0")/.."
CAMPFIRE_DEMO_STATUS='{"online":true,"latency":24,"players":{"online":7,"max":20,"sample":["Alex","Sunny","Kai","Nova","Milo"]},"version":"1.21.1","motd":"Ember Valley SMP"}' \
CAMPFIRE_HOME="$PWD/.showcase-home" CAMPFIRE_CAPTURE="$(cygpath -w "$1")" CAMPFIRE_CAPTURE_DELAY=${3:-3500} CAMPFIRE_CAPTURE_JS="$2" timeout 90 npx electron . 2>&1 | grep -v "^$" | tail -5
