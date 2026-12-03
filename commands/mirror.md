---
description: Open Mirror for Claude (beta) in a browser app window - every chat live, Allow/Deny, questions, usage bar
allowed-tools: Bash(node:*)
---
Start the Mirror for Claude browser player in the background and tell the user in one line that its window is opening:

`node "${CLAUDE_PLUGIN_ROOT}/mirror_web.js"`

Run it with run_in_background so this chat is not blocked. If Node reports an error, show it in one line.
