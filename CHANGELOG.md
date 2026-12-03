# Changelog

All notable changes to Mirror for Claude. Newest first; the format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Mirror for Claude is
in beta.

## [1.5.0] - 2026-12-04

### Added

- Header like Claude's panel in VS Code: a line counter (+N -M lines changed
  in the chat; click it to review the changes), Bookmarks, Session history and
  a new-chat button (Windows and browser players).
- Bookmarks are kept in VS Code's own bookmark file, so a bookmark set in the
  player shows in VS Code and the other way round. A bookmark button under
  replies.
- The time and a rewind arrow on your own messages: "Rewind code to here"
  shows what would change and asks before putting any file back.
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
  The server uses about half the processor time when idle, past chats open in
  30-40 ms in the Windows player, and PDF export is quicker.
- Setup: an empty chats folder no longer counts as "chats found".

### Fixed

- PDF and story export made no file.
- The welcome tour card could go off screen.
- In a narrow window the BETA tag gives way first, so `+` and the title stay.
- Hints and buttons readable on phones at large text sizes; the copy button
  stays above the pinned prompt.
- Setup without an editor now points to the browser and terminal players
  instead of the Mirror button; on Linux without `xdg-open` it says which
  address to open.
- Uninstalling with another Claude folder (`CLAUDE_CONFIG_DIR` or `--config`)
  no longer removes the editor add-on; add `--addon` to remove it too.
- Windows player: a step running longer than 2 minutes froze the window, and
  long steps were reported as timed out.
- Windows player: the System theme left parts of the window dark on a light
  Windows.
- Browser player: Tools from the command palette failed, the Usage tab could
  hold up the player for up to a minute, and Esc closing a menu also
  cancelled Claude's question.
- Editor add-on from the store: the first click with no player set up now
  offers to download it or choose its folder.

## [1.5.0-beta] - 2026-12-03

First public release: every Claude Code chat live in a window, browser,
terminal or phone player; Allow / Deny and Claude's questions from any of
them; phone over Wi-Fi or a private link, Android app with widget and push
alerts; weekly usage bar, danger guard and undo; offline voice typing; 9
languages; free for personal use (PolyForm Noncommercial 1.0.0).

[1.5.0]: https://github.com/viswa-jagadeesan-personal/mirror-for-claude/compare/v1.5.0-beta...main
[1.5.0-beta]: https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/tag/v1.5.0-beta
