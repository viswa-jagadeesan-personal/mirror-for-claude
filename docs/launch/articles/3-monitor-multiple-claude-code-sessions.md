---
title: Monitor all your Claude Code sessions in one window
published: true
description: Running several Claude Code chats at once? See which one is working, waiting or done, with live steps, in one small always-on-top window, your browser or your phone.
tags: claudecode, ai, devtools, productivity
cover_image: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/marketing/producthunt-1.png
---

Once Claude Code works well, you start running it in parallel: one chat on the API, one on the tests, one on the docs. Then the hard part is not the code, it's keeping track:

- Which chat is waiting for me?
- Which one finished ten minutes ago?
- Which one is stuck compacting?

I built **Mirror for Claude** to answer that at a glance.

![Every chat with live steps](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/player-demo.gif)

## What it shows

- **Every chat**, most urgent first, with live tags: *needs your OK, working, compacting, finished, failed*. Terminal, VS Code, Cursor, Windsurf, JetBrains, WSL, and Codex CLI chats too.
- **Live steps** of the chat you follow: commands with their output, file reads, edits with diffs, searches. They appear within milliseconds of your editor.
- **Your limits**: the weekly usage bar (the numbers `/usage` shows), a context ring and the 5-hour window.
- **Answer from it**: Allow / Deny, Claude's questions, or send a message, a picture or a file, also "when it finishes" or "at 6 pm".

## Four players, same buttons

| Player | Where |
|---|---|
| Window | small always-on-top window (Windows), app window on macOS / Linux |
| Browser | any Chromium browser or Firefox |
| Phone | home Wi-Fi via QR code, or a private link from anywhere; Android app |
| Terminal | `node mirror.js` in any terminal |

## How it reads Claude Code

It never wraps or restarts Claude Code. It reads the chat records Claude Code already writes in `~/.claude/projects`, and adds a few small hooks (plain Node, no npm packages) for permission prompts and questions. The scanner uses under 1% of a core. Everything stays on your computer.

## Try it

Install the **Mirror** add-on from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) or [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player), or [download the zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) and double-click the installer.

Free for personal use, in beta: **https://github.com/viswa-jagadeesan-personal/mirror-for-claude**

*Mirror for Claude is an independent project, not made by Anthropic.*
