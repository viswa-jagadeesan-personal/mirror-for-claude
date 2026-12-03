<p align="center"><img src="web_assets/logo-256.png" width="96" height="96" alt="Mirror for Claude logo"></p>

<h1 align="center">Mirror for Claude <sup>beta</sup></h1>

<p align="center">See every Claude Code chat live and approve commands or answer questions from a mini window, your terminal or your phone. Zero dependencies, all local, free for personal use.<br><a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Website</b></a> · <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><b>Download</b></a> · <a href="CONTRIBUTING.md"><b>Contribute</b></a></p>

<p align="center">
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/viswa-jagadeesan-personal/mirror-for-claude?color=D97757"></a>
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/viswa-jagadeesan-personal/mirror-for-claude/total?color=D97757"></a>
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/viswa-jagadeesan-personal/mirror-for-claude?style=flat&color=D97757"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player"><img alt="VS Code Marketplace" src="https://img.shields.io/visual-studio-marketplace/v/viswa-jagadeesan.claude-mini-player?label=VS%20Code&color=0078D4"></a>
  <a href="https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player"><img alt="Open VSX" src="https://img.shields.io/open-vsx/v/viswa-jagadeesan/claude-mini-player?label=Open%20VSX&color=C160EF"></a>
  <img alt="Windows, macOS, Linux, Android" src="https://img.shields.io/badge/runs%20on-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-555">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-555">
  <img alt="Status: beta" src="https://img.shields.io/badge/status-beta-orange">
  <a href="LICENSE"><img alt="License: PolyForm Noncommercial" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-555"></a>
</p>

<p align="center"><img src="vscode_button/images/hero.png" alt="Mirror for Claude: see Claude Code work, answer from anywhere"></p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player"><img alt="Install in VS Code" src="https://img.shields.io/badge/Install%20in-VS%20Code-0078D4?style=for-the-badge&logo=visualstudiocode&logoColor=white"></a>
  <a href="https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player"><img alt="Install in Cursor, Windsurf, VSCodium" src="https://img.shields.io/badge/Cursor%20%C2%B7%20Windsurf-Open%20VSX-C160EF?style=for-the-badge"></a>
  <a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip"><img alt="Download the player" src="https://img.shields.io/badge/Download-the%20player-D97757?style=for-the-badge&logo=github&logoColor=white"></a>
</p>

### In 10 seconds

> **Stop alt-tabbing to check on Claude Code.** Five chats running, one is waiting for *Allow*, one finished ten minutes ago, one hit a usage limit. Mirror for Claude shows all of them in one small window (or on your phone), and you answer with one key.

| 👀 Every chat, live | ✅ `A` allows, `D` denies | 📱 Answer from your phone | 🛡️ Danger guard and undo | 💰 Usage bar and caps |
|---|---|---|---|---|
| Most urgent first, each step with its command and output | Whichever you answer first, editor or player, wins | QR code over Wi-Fi, or Allow / Deny as notifications | `rm -rf`, force-push and `.env` shown in red; put a task's files back | Weekly limit, task cost, 5-hour window |

A small window that shows what Claude Code is doing, in every chat at once,
and lets you answer it without switching windows. It reads Claude Code's own
chat records, so it follows Claude wherever it runs: in a terminal, in VS
Code, Cursor, Windsurf, JetBrains or any other editor.

> **Beta:** Mirror for Claude works every day on the author's machines and is tested on Windows, macOS and Linux, but it is still young. Please report anything odd in [Issues](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues).

Works on **Windows, macOS and Linux**. Needs only **Node.js 18 or newer**.

![Mirror for Claude at work: a task running, the weekly usage bar, minimizing the chats, an Allow request](docs/player-demo.gif)

| Dark | Light | Phone |
|---|---|---|
| ![Dark theme](docs/player-dark.png) | ![Light theme](docs/player-light.png) | ![On a phone](docs/player-phone.png) |

*Pictures made with made-up chats by `node selftest/make_demo.js`.*

## What's new in 1.5.2

- **Looks like Claude Code in VS Code (2.1.335).** The three-dot working
  line with Claude's own words, "Thought for Ns", the effort beside the model
  (for example *Opus 5.5 Medium*), the mode names (Manual, Accept edits, Plan,
  Auto, Bypass permissions), the permission box as numbered options, your
  prompt pinned at the top, day separators, reply times and notes when a step
  was interrupted.
- **A header like Claude's panel**: a line counter (+N -M lines changed in the
  chat; click it to review the changes), **Bookmarks** (the same list as VS
  Code's own bookmarks, both ways), **Session history** and a new-chat button.
  A bookmark button under replies and the time on your own messages.
- **Exact line counter.** The same numbers as Claude's panel in VS Code
  (checked on 40 real chats), including files written by helper agents.
- **Rewind code to here** uses Claude Code's own checkpoints. Like VS Code it
  first shows what would change (lines removed and added across how many
  files, with a warning) and puts files back only after you confirm. It works
  only on the computer itself, not from the phone.
- **Fork session from here** (and **Fork session and rewind code**) makes a
  real Claude Code chat that opens in VS Code with your message back in the
  box. Needs the VS Code add-on 0.3.7: after it updates, run **Reload Window**
  once in VS Code.
- **Update notice.** Every player says when a newer version is out. **Update**
  updates it the way you installed it (git, npm / npx or the plugin command),
  then **Restart**. "Check for updates" is in the Smart menu.
- **Quick replies can be minimized** with an arrow; the player remembers it.
- **Faster.** PDF and story export take about 0.3 s, Windows player windows
  open within about 150 ms, Fix problems answers in about 0.2 s, and the line
  counter recounts only files that changed. Undo, Changes, search, hand-off
  notes, past chats and the dashboard run in the background, so the browser
  player never freezes while they work.
- **What's new** box after an update, in all 9 languages.
- **Fixes**: helper agents no longer show up as chats in the browser player;
  bookmarks made in VS Code can be removed from the player; rewind also puts
  back files where only line endings changed and never leaves temporary files;
  a message you send is never overwritten by another request; switching
  language redoes every label; error messages are translated (9 languages);
  uninstalling with a custom Claude folder removes or keeps the editor add-on
  correctly; PDF and story export made no file; clearer Linux setup wording;
  readable hints and buttons on phones at large text sizes.

All changes: [CHANGELOG.md](CHANGELOG.md).

## Set up (double-click)

1. [Download mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip) and unzip it, or `git clone` it.
2. Double-click the installer for your computer:

| Windows | macOS | Linux |
|---|---|---|
| `Install.cmd` | `Install.command` | `./install.sh` |

It ticks off what it needs (Node.js, Claude Code, an editor), offers a Fix for
anything missing, sets everything up and opens the best player for your
computer: the window on Windows, the browser player on macOS and Linux.
No admin rights needed (only installing Node.js itself may ask). Keep the
folder where it is: Claude Code uses it. Moved it? Run the installer again.
To take it out again: `Uninstall.cmd` (Windows), `Uninstall.command` (macOS)
or `sh Uninstall.command` (Linux).

- **Windows** may ask "Do you want to run this file?" the first time: choose **Run**.
- **macOS** may say the file "cannot be opened" (it is not from the App Store):
  open **System Settings > Privacy & Security** and click **Open Anyway**, or
  open Terminal, type `sh ` and drag `Install.command` into the window, then press Enter.

On your phone: in the player open the menu, choose **Phone** and scan the code.

The editor add-on (the **Mirror** button in the status bar) is also on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player) and on [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player) (Cursor, Windsurf, VSCodium); the installer above still sets up the player it opens.

The same from a terminal:

```sh
node setup.js            # set up (node setup.js --check only looks)
node setup.js --uninstall
```

Without the zip or git, `npx` runs it straight from GitHub (it copies the
player to a `mirror-for-claude` folder in your home folder first, because
npm's cache is only temporary):

```sh
npx -p github:viswa-jagadeesan-personal/mirror-for-claude mirror-for-claude-setup   # set up
```

Or, inside Claude Code, add it as a plugin:

```
/plugin marketplace add viswa-jagadeesan-personal/mirror-for-claude
/plugin install mirror-for-claude@mirror-for-claude
```

`node install.js` is the engine underneath (for scripts and IT); its options
are in the table below.

`node install.js --check` also says when a newer version is out.

That is all. The installer:

1. adds a few small hooks to Claude Code's `settings.json`, pointing at this
   folder (your other settings and hooks are kept, and a backup is saved
   first; a settings file with broken JSON is never touched);
2. notes the folder in `~/.claude/mirror-for-claude.json`, so the folder can live
   anywhere (run `node install.js` again after moving it);
3. installs the editor add-on into every VS Code-style editor it finds (VS Code,
   Insiders, Cursor, Windsurf, VSCodium). Reload the editor window once.

The hooks do nothing while no player is open, so Claude Code behaves exactly
as before when you are not using the player.

| Command | What it does |
|---|---|
| `node install.js` | set up, or update after pulling or moving the folder |
| `node install.js --check` | check everything and say how to fix what is wrong (changes nothing) |
| `node install.js --dry-run` | show what set up would change |
| `node install.js --uninstall` | take the hooks, note and add-on out again |
| `node install.js --no-addon` | set up without the editor add-on |
| `node install.js --report` | a zip in Downloads to send with a problem report (logs and settings, secrets removed) |

`CLAUDE_CONFIG_DIR` is honoured if you keep Claude's folder somewhere else.

## Open a player

| | Window player (any system) | Windows window player | Terminal player |
|---|---|---|---|
| Runs on | Windows, macOS, Linux | Windows 10 and 11 | Windows, macOS, Linux |
| Start it | `node mirror_web.js` | the **Mirror** button in VS Code | `node mirror.js` |
| Looks like | a small app window (Chrome, Edge, Brave or Chromium; else your browser) | an always-on-top window | your terminal |

The **Mirror** button in the editor's status bar opens the best one for
your system: the Windows window player on Windows, the window player on macOS
and Linux. Change it with the setting `claudeMiniPlayer.player` (`auto`,
`window`, `web`, `terminal`).

The terminal player (`node mirror.js`, made-up chats): Claude asks to run a
step, you answer with `a`, the chat finishes, then Down and Enter follow
another chat.

<p align="center"><img src="docs/terminal-demo.gif" width="725" alt="The terminal player: a list of chats with their states, the followed chat's steps, an Allow / Always allow / Deny request, then the chat finishing"></p>

## What it does

- **Every chat at once**, most urgent first, each with Claude's own spinner and
  a tag: Approval, Processing, Compacting, Done, Waiting, Idle. Click a chat to
  follow it.
- **Allow / Always allow / Deny** when Claude asks to run a step. Your editor or
  terminal still asks as usual; whichever you answer first wins.
- **Claude's questions** with all their parts, multiple choice and your own
  answer ("Other").
- **The conversation** as in Claude's panel: your messages, Claude's replies
  (with code blocks and copy buttons), every step with its command and output,
  finished and failed marks.
- **Send messages** to Claude in VS Code from the player. The add-on puts the
  text in Claude's box in the VS Code window that has the chat's folder open,
  and presses Enter. (macOS: allow your editor under System Settings, Privacy &
  Security, Accessibility. Linux: needs `xdotool`.)
- **Alerts** when a chat finishes or needs you: a chime and a desktop
  notification (window player), Claude's terminal bell (terminal player).
- **Tiny view** (one line), **themes** (system, dark, light, high contrast).
- Windows window player extras: always on top, dashboard, quick prompts, screen
  snips, voice typing, plugins.

### Smart helpers (all players; engine `smart.js`)

- **Danger guard**: before a risky step (`rm -rf`, `git push --force`,
  `git reset --hard`, `git clean -f`, deleting with wildcards, disk or database
  wipes, piping a script from the internet, touching `.env` or keys) Claude Code
  asks you first, even in auto mode, and the players show the request in red
  with the reason. A plain `git push` asks too (setting "Ask me before every
  git push").
- **Secret alarm**: the same for a step that writes or commits a password,
  token or private key, or stages a `.env` file.
- **Undo a task**: in a git project the files are saved each time you send
  Claude a message (git objects under `refs/mirror/snapshots`; HEAD, branches,
  the staging area and ignored files are never touched). The smart menu lists
  the snapshots, says what would change and asks before putting files back;
  how things were before the undo is saved too.
- **Failed chats**: a red *Failed* tag with the reason (usage limit, servers busy, login expired ...) when Claude stops on an error, and an alert.
- **Continue by itself** after a usage limit (off by default): "continue" is sent to that chat when the limit resets.
- **Send later**: a message sent when a chat finishes, or at a time.
- **Changes of the last task**, file by file, with Keep or Put back.
- **Helpers**: agents and background commands shown as a tree under their chat.
- **Phone over Wi-Fi**: open the player on your phone by scanning a QR code (off by default, its own key). It picks the real Wi-Fi address (not WSL's or Hyper-V's virtual one) and tells you if Windows' firewall blocks the phone, and how to fix it.
- **Alerts** to your phone (ntfy), Slack, Discord, Teams or any web hook, with **quiet hours**.
- **Spending caps** on the real weekly, daily and 5-hour use: warned at 80%, asked (or stopped) at the cap.
- **Codex CLI** chats in the list too; chats in **WSL**, and extra folders (SSH mounts, dev containers).
- **Tray dot** (Windows): red when Claude needs you, blue while it works, green when it finished.
- **Screen-share mode** hides paths, e-mails and keys; **text size**; 9 languages (English, Español, Português, Français, Deutsch, 日本語, 中文, हिन्दी, العربية) in all three players: the browser page, the Windows window (Settings > Language; Arabic reads right to left) and the terminal (`--lang de`, the `language` setting or your `LANG`). Your and Claude's own words are never translated.
- **Weekly usage bar** right under the top bar: how much of your plan's 7-day
  limit is used, filling from left to right, with the reset time on hover. The
  real number from Claude (the one `/usage` shows), asked at most every 5
  minutes with the login Claude Code saved; nothing is shown for API-key use.
  The chat list can be minimized with the arrow next to **All** (`c` in the
  terminal player).
- **Info line**: about how long the task still needs (from Claude's to-do list
  or earlier tasks), what the task cost and the 5-hour usage window with its
  reset time. Costs are API-price estimates.
- **Alerts** when a step is stuck, Claude goes quiet, the same command keeps
  failing, a file is changed over and over, the chat's memory is nearly full,
  or the 5-hour window nears your limit.
- **Task summary** when a task ends: files changed, commits, test runs.
- **Smart menu** (✦ in the Windows window, ☰ in the browser window): hand-off
  note for a new chat, search all chats, save the chat as PDF or Markdown
  (Downloads), weekly report, undo. The Windows window also has a control room
  (every chat as a tile with Stop and a reply box), a live preview of the page
  Claude is building, voice commands ("Claude stop", "Claude allow", "Claude
  deny", "Claude read the reply", "Claude send ..."), and `{file}`,
  `{project}`, `{clipboard}`, `{selection}` blanks in quick prompts.
- **Answer from your phone**: with an ntfy topic and the setting "Answer from
  the phone", Allow / Deny and Claude's questions (one part, up to 3 choices)
  arrive as notification buttons; a tap answers Claude, player open or not.
  Set up: install the free **ntfy** app, subscribe to your private topic
  (Settings window: the ntfy box), turn on **Instant delivery** for it in the
  app (otherwise Xiaomi and other phones that stop apps in the background
  deliver only while the app is open), and allow it to run without battery
  limits. Measured on a Redmi 9 Power: a request is on the phone 1.5 to 1.9 s
  after Claude asks, a tap reaches Claude 2.3 to 2.5 s later.
  `selftest\phone_real_test.ps1` presses every button on a phone connected by
  USB (adb) and times it.

### Keys

Window player: `a` allow, `A` always allow, `d` deny, `1`-`9` pick an answer,
`Enter` submit, `Esc` cancel a question, `n` follow the newest chat, `l` chat
list, `s` sound, `t` theme, `m` tiny view.

Terminal player: `Up`/`Down` pick a chat, `Enter` follow it, `n` follow the
newest, `a` / `A` / `d` answer a request, `1`-`9` answer a question, `t` tiny
view, `s` sound, `q` quit. `node mirror.js --tiny` starts in the one-line view.
`NO_COLOR=1` turns colours off.

## Privacy and safety

Everything stays on your computer. The window player's server listens on
`127.0.0.1` only, every request needs a random key that changes at each
start, and requests from other web pages are refused. Chat text is always
shown as text, never run as HTML. Phone answers only count when they carry
the request's own random secret.

What can leave the computer, and only when you turn it on:

- **Phone over Wi-Fi** (gear menu, this computer only): the player also
  listens on your home network with its own key, new each time; turning it off
  ends that key. A phone can read and answer, but cannot undo files, move
  windows or switch the Wi-Fi mode.
- **Alerts**: to your ntfy topic and / or a chat app's web hook (Slack,
  Discord, Teams), with quiet hours.
- **The weekly usage bar** asks Claude's own usage address
  (`api.anthropic.com`, what `/usage` shows) with the login Claude Code saved,
  at most every 5 minutes. The login is sent only there and never written
  anywhere. Set `MINI_PLAYER_NO_LIMITS=1` to turn this off.

`node install.js --report` makes a zip for a problem report with secrets
removed; nothing is sent, you choose whom to give it.

## Tests

- Any system: `npm test` (installer, add-on, window player with a headless
  browser, terminal player, hooks, usage scan). Nothing touches your real
  settings or editors.
- Windows window player: `powershell -File selftest\rig\run_all.ps1` runs on a
  separate test copy; `-NoMouse` and `-NoKeys` skip the parts that move the
  mouse or press keys.
- A real Android phone over USB (adb, USB debugging on):
  `node selftest/phone_web_test.js` opens the player in the phone's Chrome
  through the cable and checks layout, touches, QR codes and speed.
- Claude Code's record format: `node selftest/format_check.js` makes one tiny
  real chat and runs every reader on it (also weekly on GitHub with an
  `ANTHROPIC_API_KEY` secret, `.github/workflows/record-format.yml`).

## Troubleshooting

- `node install.js --check` first; it names the fix for each problem.
- Messages from the player do not arrive: reload the editor window, then look
  at `bridge/log.txt`.
- The window player opens in a normal browser tab: install Chrome, Edge, Brave
  or Chromium for a small app window, or set `MIRROR_BROWSER` to a browser's path.

## Contributing

Bug reports, ideas, translations and pull requests are welcome: see
[CONTRIBUTING.md](CONTRIBUTING.md).

## 💛 Love it? Pass it on

Mirror for Claude is free and independent. If it saves you time:

- ⭐ **Star this repository**: it is how other developers find it.
- **Rate the add-on** on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player&ssr=false#review-details) or [Open VSX](https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player/reviews).
- **Share it** with your team, or in one click:
  [X](https://twitter.com/intent/tweet?text=Mirror%20for%20Claude%3A%20watch%20every%20Claude%20Code%20chat%20live%20in%20a%20small%20window%20or%20on%20your%20phone%2C%20and%20Allow%20or%20Deny%20with%20one%20key.%20Free%20and%20local.&url=https%3A%2F%2Fviswa-jagadeesan-personal.github.io%2Fmirror-for-claude%2F) ·
  [LinkedIn](https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fviswa-jagadeesan-personal.github.io%2Fmirror-for-claude%2F) ·
  [Reddit](https://www.reddit.com/submit?url=https%3A%2F%2Fviswa-jagadeesan-personal.github.io%2Fmirror-for-claude%2F&title=Mirror%20for%20Claude%3A%20every%20Claude%20Code%20chat%20live%2C%20answer%20from%20a%20mini%20window%20or%20your%20phone) ·
  [Hacker News](https://news.ycombinator.com/submitlink?u=https%3A%2F%2Fviswa-jagadeesan-personal.github.io%2Fmirror-for-claude%2F&t=Show%20HN%3A%20Mirror%20for%20Claude%2C%20every%20Claude%20Code%20chat%20live%20in%20a%20mini%20window) ·
  [Bluesky](https://bsky.app/intent/compose?text=Mirror%20for%20Claude%3A%20watch%20every%20Claude%20Code%20chat%20live%20and%20answer%20with%20one%20key.%20https%3A%2F%2Fviswa-jagadeesan-personal.github.io%2Fmirror-for-claude%2F)
- In VS Code: **Mirror for Claude: Share with a friend**.

<a href="https://star-history.com/#viswa-jagadeesan-personal/mirror-for-claude&Date"><img alt="Star history" src="https://api.star-history.com/svg?repos=viswa-jagadeesan-personal/mirror-for-claude&type=Date" width="520"></a>

## License

Free for personal use, learning, research and non-profits under the
[PolyForm Noncommercial License 1.0.0](LICENSE). Selling it or using it in a
commercial product needs a separate licence. The name, logo and visual design
are reserved: see [NOTICE.md](NOTICE.md).

Mirror for Claude is an independent project, not made or endorsed by Anthropic.
