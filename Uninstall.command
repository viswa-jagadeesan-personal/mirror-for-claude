#!/bin/sh
# Mirror for Claude: double-click to take it out again (macOS / Linux).
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
node setup.js --uninstall "$@"
