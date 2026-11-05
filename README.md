# Peek for Claude: a mini player for Claude Code

A small always-on-top window that shows what Claude Code is doing, and lets
you answer it without switching windows. It reads Claude Code's own chat
records (`~/.claude/projects`), so it follows Claude wherever it runs: in a
terminal, in VS Code, or in JetBrains, Cursor or another editor.

There are two players:

| | Window player | Terminal player |
|---|---|---|
| Runs on | Windows 10 and 11 | Windows, macOS, Linux |
| Start it | the **Mini Player** button in VS Code's status bar, or `start.ps1 -Show` | `node peek.js` in any terminal |
| Needs | Windows PowerShell 5.1 (built in), Node.js 18 or newer | Node.js 18 or newer |

## What it does

- **Every chat at once.** A list of all recent Claude chats, most urgent first,
  each with Claude's own spinner or a dot and a tag: Approval, Processing,
  Compacting, Done, Waiting, Idle. Click a chat (Enter in the terminal) to
  follow it. `>_` brings that chat's terminal or editor window to the front.
- **Allow / Always allow / Deny.** When Claude asks to run a step, answer it in
  the player. The editor still asks as usual; whichever you answer first wins.
  "Always allow" saves the rule, as Claude Code does.
- **Claude's questions.** Choose an answer in the player.
- **The conversation, as in Claude's panel.** Same colours, fonts, spinner (the
  same twelve shapes every 120 ms), timeline and code boxes as Claude's panel
  in VS Code (Visual Studio Dark), plus light and high-contrast themes.
- **Copy buttons** like Claude's panel: on code blocks, on a command (the whole
  command), and "Copy response" under Claude's last reply of a turn.
- **Send messages** from the player: to VS Code through its add-on, or pasted
  straight into the chat's own terminal or editor window.
- **Tiny bar.** The `-` button shrinks the player to a small black bar with one
  signal (green dot, Claude's spinner, amber `!`, green tick). Hover to peek,
  click to open. The bar grows with the reason when Claude needs you.
- **Finished sound:** Claude Code's terminal bell (on Windows the "Critical
  Stop" sound), or a soft chime; notifications, taskbar flash, speech and phone
  alerts (ntfy) are optional.
- Dashboard (files, tasks, tokens, git), quick prompts (Ctrl+1 to Ctrl+9),
  screen snips, voice typing (Windows Win+H), plugins.

## Set up

1. Put this folder at `~/.claude/mini_player` (Windows:
   `C:\Users\<you>\.claude\mini_player`).
2. Add the hooks to `~/.claude/settings.json` (use your own path):

   ```json
   "hooks": {
     "PermissionRequest": [
       { "matcher": "AskUserQuestion", "hooks": [{ "type": "command", "command": "node \"<path>/mini_player/question_hook.js\"", "timeout": 3600 }] },
       { "matcher": "*", "hooks": [{ "type": "command", "command": "node \"<path>/mini_player/permission_hook.js\"", "timeout": 3600 }] }
     ],
     "PreCompact": [
       { "matcher": "", "hooks": [{ "type": "command", "command": "node \"<path>/mini_player/compact_hook.js\"", "timeout": 10 }] }
     ]
   }
   ```

   The hooks do nothing while no player is open, so Claude Code behaves as
   usual then.
3. Windows window player, optional: install the VS Code add-on in
   `vscode_button/` for the status bar button and for sending from the player
   to VS Code.

## Terminal player keys

`Up`/`Down` pick a chat, `Enter` follow it, `n` follow the newest, `a` allow,
`A` always allow, `d` deny, `1`-`9` answer a question, `t` tiny one-line view,
`s` sound on or off, `q` quit. `node peek.js --tiny` starts in the one-line
view (handy in a tmux pane or a second terminal tab). `NO_COLOR=1` turns
colours off.

## Tests

- Everything (Windows): `powershell -File selftest\rig\run_all.ps1`. It runs on
  a separate test copy of the player and never sends anything to Claude.
  `-NoMouse` and `-NoKeys` skip the parts that move the mouse or press keys.
- The plain Node parts (any system): `node selftest/peek_test.js`,
  `node selftest/permission_hook_test.js`, `node selftest/usage_scan_test.js`.

## On macOS

The terminal player, the hooks, the chat scanner and the usage scanner are
plain Node and run on a Mac as they are. The window player is built on
Windows (WPF); a Mac window version would need its own window layer reading
the same `bridge/*.json` files.
