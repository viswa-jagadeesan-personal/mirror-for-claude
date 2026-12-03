#!/bin/sh
# Mirror for Claude: double-click to set it up (macOS; on Linux run ./install.sh).
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  for p in /opt/homebrew/bin /usr/local/bin "$HOME/.nvm/versions/node"/*/bin; do [ -x "$p/node" ] && PATH="$p:$PATH"; done
fi
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Mirror for Claude needs Node.js (free, from nodejs.org)."
  if command -v brew >/dev/null 2>&1; then
    printf "  Install Node.js now with Homebrew? [Y/n] "; read -r a
    case "$a" in n*|N*) ;; *) brew install node ;; esac
  fi
  if ! command -v node >/dev/null 2>&1; then
    echo "  Opening the Node.js download page: https://nodejs.org/en/download"
    echo "  Install it, then run this again."
    (open "https://nodejs.org/en/download" || xdg-open "https://nodejs.org/en/download") >/dev/null 2>&1
    exit 1
  fi
fi
node setup.js "$@"
