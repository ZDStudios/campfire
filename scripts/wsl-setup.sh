#!/bin/bash
# One-time: Node for building the Linux packages inside WSL.
set -e
if [ ! -x "$HOME/.local/node/bin/node" ]; then
  mkdir -p "$HOME/.local"
  curl -fsSL https://nodejs.org/dist/v22.21.1/node-v22.21.1-linux-x64.tar.xz -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C "$HOME/.local"
  mv "$HOME/.local/node-v22.21.1-linux-x64" "$HOME/.local/node"
fi
"$HOME/.local/node/bin/node" -v
for t in ar dpkg-deb rsync xz; do command -v $t >/dev/null && echo "have $t" || echo "MISSING $t"; done
ls /usr/lib/x86_64-linux-gnu/ | grep -i libfuse || echo "no libfuse"
echo "WSLG: WAYLAND=$WAYLAND_DISPLAY DISPLAY=$DISPLAY"
