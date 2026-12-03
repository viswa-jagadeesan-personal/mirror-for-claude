---
description: Check Mirror for Claude (beta) and add the VS Code / Cursor / Windsurf button
allowed-tools: Bash(node:*), Bash(code:*), Bash(cursor:*), Bash(windsurf:*), Bash(codium:*)
---
Run `node "${CLAUDE_PLUGIN_ROOT}/install.js" --check` and show the user its result in a few short lines.
Then, if they want the Mirror button in their editor's status bar, run `node "${CLAUDE_PLUGIN_ROOT}/install.js" --vsix` (it prints the path of the built .vsix) and install that file with their editor's command line (`code`, `cursor`, `windsurf` or `codium` `--install-extension <file>`). Say they need "Reload Window" in the editor afterwards.
The plugin already brings its hooks, so do not run the full installer unless the user asks for it.
