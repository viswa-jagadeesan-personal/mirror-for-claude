# Changelog

All notable changes to Mirror for Claude. Newest first; the format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Mirror for Claude is
in beta.

## [1.5.2] - 2026-12-04

### Added

- Header like Claude's panel in VS Code: a line counter (+N -M lines changed
  in the chat; click it to review the changes), Bookmarks, Session history and
  a new-chat button (Windows and browser players).
- Bookmarks are kept in VS Code's own bookmark file, so a bookmark set in the
  player shows in VS Code and the other way round. A bookmark button under
  replies.
- Exact line counter: the same numbers as Claude's panel in VS Code (checked
  on 40 real chats), including files written by helper agents.
- The time and a round arrow on your own messages, with the same three items
  as VS Code:
  - **Rewind code to here** uses Claude Code's own checkpoints. It first shows
    what would change (lines removed and added across how many files, with a
    warning) and puts files back only after you confirm. Computer only, not
    from the phone.
  - **Fork session from here** makes a real Claude Code chat that opens in VS
    Code with your message back in the box.
  - **Fork session and rewind code** does both.
- Forking needs the VS Code add-on 0.3.7: after it updates, run Reload Window
  once in VS Code.
- Update notice in every player when a newer version is out, with an Update
  button that updates the way you installed it (git, npm / npx or the plugin
  command) and a Restart button. "Check for updates" in the Smart menu and in
  Tools.
- Quick replies can be minimized with an arrow at the end of the "Sending to"
  line; the player remembers it.
- What's new box after an update, in all 9 languages.
- Install as a Claude Code plugin (`/plugin marketplace add
  viswa-jagadeesan-personal/mirror-for-claude`), or set up with `npx`.
- Terminal player animation in the README.

### Changed

- Looks like Claude Code 2.1.335 in VS Code: the three-dot working line with
  Claude's own words, "Thought for Ns", the effort beside the model (for
  example Opus 5.5 Medium), the mode names (Manual, Accept edits, Plan, Auto,
  Bypass permissions), the permission box as numbered options, your prompt
  pinned at the top, day separators, reply times and notes when a step was
  interrupted.
- Faster: undo, Changes, search, hand-off notes, past chats and the dashboard
  run in the background, so the browser player never freezes while they work.
  The server uses about half the processor time when idle and past chats open
  in 30-40 ms in the Windows player.
- PDF and story export take about 0.3 s (one browser is kept ready for a few
  minutes instead of starting one per file).
- Windows player: its windows (command palette, phone, Tools, Explain the
  words, past chats) open within about 150 ms and fill right after.
- Fix problems answers in about 0.2 s.
- The line counter recounts only files that changed.
- Setup: an empty chats folder no longer counts as "chats found".

### Fixed

- PDF and story export made no file.
- The welcome tour card could go off screen.
- In a narrow window the BETA tag gives way first, so `+` and the title stay.
- Hints and buttons readable on phones at large text sizes; the copy button
  stays above the pinned prompt.
- Setup without an editor now points to the browser and terminal players
  instead of the Mirror button; on Linux without `xdg-open` it says which
  address to open before the next question, not in the middle of it.
- Uninstalling with a custom Claude folder (`CLAUDE_CONFIG_DIR` or
  `--config`) keeps the editor add-on only while another Claude folder still
  uses the player, and removes it otherwise; add `--addon` to remove it
  anyway.
- Helper agents no longer show up as chats in the browser player.
- Bookmarks made in VS Code can be removed from the player.
- Rewind also puts back files where only line endings changed, makes again a
  deleted file that was empty, and never leaves temporary files in your
  project.
- A message you send is never overwritten by another request to VS Code (a
  fork, a new chat, Stop) sent at the same moment.
- Switching language redoes every label, including the newer ones; error
  messages in the browser player are translated (9 languages).
- Windows player: a step running longer than 2 minutes froze the window, and
  long steps were reported as timed out.
- Windows player: the System theme left parts of the window dark on a light
  Windows.
- Browser player: Tools from the command palette failed, the Usage tab could
  hold up the player for up to a minute, and Esc closing a menu also
  cancelled Claude's question.
- Editor add-on from the store: the first click with no player set up now
  offers to download it or choose its folder.

## [1.5.1] - 2026-12-04

### Fixed

- The npm package of 1.5.0 was missing four new files, so the browser player
  crashed. Packaging now refuses to publish when a file the player needs is
  missing.

## [1.5.0-beta] - 2026-12-03

First public release: every Claude Code chat live in a window, browser,
terminal or phone player; Allow / Deny and Claude's questions from any of
them; phone over Wi-Fi or a private link, Android app with widget and push
alerts; weekly usage bar, danger guard and undo; offline voice typing; 9
languages; free for personal use (PolyForm Noncommercial 1.0.0).

[1.5.2]: https://github.com/viswa-jagadeesan-personal/mirror-for-claude/compare/v1.5.0-beta...main
[1.5.1]: https://www.npmjs.com/package/mirror-for-claude/v/1.5.1
[1.5.0-beta]: https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/tag/v1.5.0-beta
