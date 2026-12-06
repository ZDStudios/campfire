#!/bin/bash
# Launch the built AppImage in WSL (WSLg) on a fresh profile and capture a screenshot.
APP="$1"; OUT="$2"; JS="$3"
H=$(mktemp -d)
echo '{"setupDone":true}' > "$H/settings.json"
cd /tmp
CAMPFIRE_HOME="$H" CAMPFIRE_CAPTURE="$OUT" CAMPFIRE_CAPTURE_DELAY=7000 CAMPFIRE_CAPTURE_JS="$JS" timeout 90 "$APP" 2>&1 | grep -vE "dbus|Fontconfig|libva|viz_main|gpu_init|ERROR:gl_|Exiting GPU|GPU process|vaInitialize|MESA" | tail -15
echo "exit=$?"; ls -la "$OUT" 2>&1
