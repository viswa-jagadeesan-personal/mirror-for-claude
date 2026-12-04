<p align="center"><img src="images/hero.png" alt="Mirror for Claude: see Claude Code work, answer from anywhere"></p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player"><img alt="VS Code Marketplace" src="https://img.shields.io/visual-studio-marketplace/v/viswa-jagadeesan.claude-mini-player?label=VS%20Code&color=0078D4"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player"><img alt="Installs" src="https://img.shields.io/visual-studio-marketplace/i/viswa-jagadeesan.claude-mini-player?color=D97757"></a>
  <a href="https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player"><img alt="Open VSX" src="https://img.shields.io/open-vsx/v/viswa-jagadeesan/claude-mini-player?label=Open%20VSX&color=C160EF"></a>
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/viswa-jagadeesan-personal/mirror-for-claude?style=flat&color=D97757"></a>
  <img alt="Windows, macOS, Linux, Android" src="https://img.shields.io/badge/runs%20on-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-555">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-555">
</p>

# Mirror for Claude <sup>beta</sup>

**Stop alt-tabbing to check on Claude Code.** Mirror for Claude puts every Claude Code chat in a small always-on-top window, your browser or your phone. Watch each step live, **Allow or Deny** commands, answer Claude's questions and get an alert the moment it finishes, without leaving what you are doing.

One **Mirror** button in the status bar. Zero dependencies. Everything stays on your computer.

<p align="center"><img src="images/demo.gif" width="440" alt="Mirror for Claude at work: a task running, the weekly usage bar, an Allow request"></p>

---

## ✨ Why you will like it

| | |
|---|---|
| 👀 **Every chat, live** | All your Claude Code chats at once, most urgent first, each step with its command and output. |
| ✅ **Allow / Deny in one key** | Approve commands and answer questions from the player: `A` allow, `D` deny, `1`-`9` pick an answer. |
| 📱 **On your phone** | Scan a QR code, or get Allow / Deny as phone notifications. A tap answers Claude. |
| 🔔 **Know when it's done** | A chime and a desktop alert when a chat finishes, fails or needs you. |
| 🛡️ **Danger guard** | Force-push, `rm -rf`, `.env` and other risky steps are shown in red with the reason, even in auto mode. |
| 💰 **Usage at a glance** | Weekly usage bar, cost of the task, 5-hour window and spending caps. |

---

## 🆕 New in the player 1.5.2

- **Looks like Claude Code in VS Code**: the three-dot working line with Claude's words, "Thought for Ns", the effort beside the model, the mode names, the permission box as numbered options, your prompt pinned at the top, day separators and reply times.
- **A header like Claude's panel**: lines changed in the chat (+N -M, click to review), **Bookmarks** shared with VS Code's own bookmarks, **Session history** and a new-chat button. The line counter shows the same numbers as Claude's panel.
- **Rewind and fork from any of your messages**, as in VS Code: **Rewind code to here** uses Claude Code's own checkpoints and shows what would change before you confirm; **Fork session from here** opens a new Claude Code chat in this panel with your message back in the box. Forking needs this add-on 0.3.7: after it updates, run **Reload Window** once.
- **Update notice**: the player says when a newer version is out and updates itself the way you installed it.
- **Faster**: PDF export in about 0.3 s, heavy actions in the background so the player never freezes; quick replies fold away with an arrow.

To get it, download the new ZIP and run the installer again (or `git pull` and `node install.js`). [All changes](https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/HEAD/CHANGELOG.md).

---

## 👀 Every chat, live

![Every Claude chat live in one small window](images/live.png)

Each chat gets Claude's own spinner and a tag: **Approval**, **Processing**, **Compacting**, **Done**, **Waiting**, **Idle**. Click a chat to follow it: your messages, Claude's replies with code blocks, and every step with its command and output.

## ✅ Claude asks. One key answers.

![Allow or Deny Claude's requests from the player](images/approve.png)

When Claude asks to run a step, the request shows in the player. Your editor or terminal still asks as usual: **whichever you answer first wins**. Claude's questions come with all their parts, multiple choice and your own answer.

## 📱 Step away. Claude still reaches you.

![Mirror for Claude on a phone](images/phone.png)

Open the player on your phone over Wi-Fi by scanning a QR code, or get **Allow / Deny buttons as notifications** with the free ntfy app. Alerts also go to Slack, Discord, Teams or any web hook, with quiet hours.

## 🛡️ More than a mirror. A safety net.

![Smart helpers: undo a task, secret alarm, spending caps, send later](images/smart.png)

- **Undo a task**: your files are saved each time you send Claude a message; put them back in one click.
- **Secret alarm**: stops a step that commits a password, token or private key, or stages a `.env` file.
- **Spending caps**: warned at 80% of your weekly, daily or 5-hour use.
- **Send later**: a message sent when a chat finishes, or at a time.
- **Continue by itself** after a usage limit, **task summary** when a task ends, **9 languages**, **themes** and a one-line **tiny view**.

## 🖱️ One button

![The Mirror button in the VS Code status bar](images/button.png)

Click **Mirror** in the status bar. It opens the best player for your system: the always-on-top window on Windows, a small app window on macOS and Linux. You can also send messages to Claude in VS Code straight from the player.

---

## ❓ Questions people ask

**How do I get a notification when Claude Code finishes?** Install this add-on, run the installer once, click **Mirror**. You get a chime and a desktop alert when a chat finishes, fails or needs you. Phone alerts use the free ntfy app, Slack, Discord or Teams.

**Can I approve Claude Code commands from my phone?** Yes. Scan the QR code in the player, or turn on phone notifications: **Allow** and **Deny** are buttons in the notification.

**How do I monitor several Claude Code sessions at once?** The player lists every chat, most urgent first, with a tag (Approval, Processing, Done, Waiting) and each step's command and output.

**How do I see my Claude Code usage and limits?** A weekly usage bar, the cost of the task, the 5-hour window and spending caps sit in the player.

**Does it work in Cursor, Windsurf or VSCodium?** Yes, and in JetBrains and plain terminals. It is free for personal use and keeps everything on your computer.

---

## 🚀 Get started

![Three steps: install the add-on, run the installer once, click Mirror](images/steps.png)

1. **Install this add-on** (you are here).
2. **Run the installer once.** [Download mirror-for-claude.zip](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/get.html?f=mirror-for-claude.zip), unzip it and double-click `Install.cmd` (Windows), `Install.command` (macOS) or `./install.sh` (Linux). Only **Node.js 18 or newer** is needed.
3. **Click Mirror** in the status bar.

Not set up yet? The first click on **Mirror** offers to download the player or choose its folder, and **Mirror for Claude: Get started** walks you through it with pictures.

## ⚙️ Settings

| Setting | Default | What it does |
|---|---|---|
| `claudeMiniPlayer.player` | `auto` | Which player the button opens: `auto`, `window` (Windows), `web` (any system), `terminal`. |
| `claudeMiniPlayer.startHidden` | `true` | Windows: start the player hidden when VS Code opens, so the first click shows it in milliseconds. |
| `claudeMiniPlayer.folder` | empty | The player's folder. Empty: the folder the installer noted. |

## ⌨️ Commands

| Command | What it does |
|---|---|
| **Mirror for Claude: Open** | Open the player (same as the status bar button). |
| **Mirror for Claude: Open in a terminal** | Open the terminal player in a VS Code terminal. |
| **Mirror for Claude: Get started** | A 5-step tour: set up, watch, answer, phone, share. |
| **Mirror for Claude: Choose the player's folder** | Point the button at the unzipped player and set it up. |
| **Mirror for Claude: Share with a friend** | Copy a message, or post on X, LinkedIn, Reddit, Hacker News, Bluesky or by e-mail. |
| **Mirror for Claude: Rate it** / **Star on GitHub** | Help other developers find it. |

Hover the **Mirror** button for quick links to all of them.

## 🔒 Privacy

Everything stays on your computer. The player listens on `127.0.0.1` only, every request needs a random key that changes at each start, and chat text is never run as HTML. Phone, alerts and the usage bar only reach out when you turn them on. [Read more](https://github.com/viswa-jagadeesan-personal/mirror-for-claude#privacy-and-safety).

## 💬 Works with

Claude Code in **VS Code, Cursor, Windsurf, VSCodium, JetBrains** or any **terminal**, on **Windows, macOS and Linux**, plus your **phone's** browser. Codex CLI chats show up too.

## 💛 Love it? Pass it on

Mirror for Claude is free and independent. Every ⭐ rating, GitHub star and share helps one more developer stop alt-tabbing.

- **Rate it** here on the Marketplace (Rating & Review below), or run **Mirror for Claude: Rate it**.
- **Star it** on [GitHub](https://github.com/viswa-jagadeesan-personal/mirror-for-claude).
- **Share it** with your team: run **Mirror for Claude: Share with a friend**, or send them [the website](https://viswa-jagadeesan-personal.github.io/mirror-for-claude/).

---

<p align="center">
  <a href="https://viswa-jagadeesan-personal.github.io/mirror-for-claude/"><b>Website</b></a> ·
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude"><b>GitHub</b></a> ·
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues"><b>Report a problem</b></a> ·
  <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/HEAD/CONTRIBUTING.md"><b>Contribute</b></a>
</p>

<p align="center">If Mirror for Claude saves you time, a ⭐ on GitHub or a rating here helps other developers find it.</p>

<sub>Free for personal use under the <a href="https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/HEAD/LICENSE">PolyForm Noncommercial License 1.0.0</a>. Mirror for Claude is an independent project, not made or endorsed by Anthropic. Pictures made with made-up chats.</sub>
