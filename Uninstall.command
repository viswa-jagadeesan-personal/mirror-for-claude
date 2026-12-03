#!/bin/sh
# Mirror for Claude: double-click to take it out again (macOS / Linux).
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  for p in /opt/homebrew/bin /usr/local/bin "$HOME/.nvm/versions/node"/*/bin; do [ -x "$p/node" ] && PATH="$p:$PATH"; done
fi
command -v node >/dev/null 2>&1 || { echo "  Node.js is not found, so nothing could be taken out. Install it from https://nodejs.org, then run this again."; exit 1; }
node setup.js --uninstall "$@"
