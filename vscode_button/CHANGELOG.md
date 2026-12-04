# Changelog

Changes to the **Mirror** button add-on. Newest first. The player the button
opens has its own list: [CHANGELOG.md on GitHub](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/HEAD/CHANGELOG.md).

## 0.3.8 (2026-12-04)

- Listing only: clearer description, search keywords and a questions-and-answers section so people find the add-on. No change in behaviour.

## With player 1.5.2 (2026-12-04)

- **Fork session from here** in the player opens the forked chat in Claude's
  panel, with your message back in the box (needs add-on 0.3.7).
- The player shows when a newer version is out and can update itself.
- Rewind code to here uses Claude Code's own checkpoints; the line counter
  shows the same numbers as Claude's panel.
- A message sent from the player is never overwritten by another request
  (a fork, a new chat, Stop) sent at the same moment.
- Uninstalling with a custom Claude folder removes or keeps the add-on
  correctly.
- The first click with no player set up shows the set-up message (it could
  do nothing before).
- The player it opens now looks like Claude Code in VS Code, has a header
  with lines changed, Bookmarks (shared with VS Code's own) and Session
  history, and runs heavy actions in the background.

## 0.3.7 (2026-12-04)

- Opens a forked chat by its id in a new Claude tab, with the message you
  forked from back in the box, not sent (Claude's own "Open in New Tab").
- Opens a new chat with words in its box but not sent (forking the chat's
  first message).
- Brings this VS Code window forward before opening the forked chat when the
  player is in front.
- After updating, run **Reload Window** once so VS Code loads it.

## 0.3.6 (2026-12-03)

- **Get started** tour: 5 steps with pictures (set up, watch, answer, phone,
  share).
- **Share with a friend** and **Rate it** commands.

## 0.3.5 (2026-12-03)

- Details page with pictures and the demo.

## 0.3.4 (2026-12-03)

- Store description, categories and search words.
- The first click without the player offers Download, Choose folder or How
  to set up instead of an error.

## 0.3.3 (2026-12-03)

- First public release, marked Beta.
