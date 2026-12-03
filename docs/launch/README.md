# Launch kit: Mirror for Claude

Ready-to-paste posts for every platform. Link everywhere:
**https://github.com/viswa-jagadeesan-personal/mirror-for-claude**

Website: **https://viswa-jagadeesan-personal.github.io/mirror-for-claude/** (use it as the main link on social sites, GitHub for developers).

Wording rules: always call it **beta** for now. Say "free for personal use" / "source-available", **not** "open
source" (the license is PolyForm Noncommercial). Say "for Claude Code", never
suggest it is made by Anthropic. Track results with `node stats.js`.

Best order (one or two a day, answer every comment in the first hours):
1. GitHub release (done) → 2. Show HN → 3. r/ClaudeAI + r/ClaudeCode →
4. X thread + LinkedIn → 5. YouTube demo → 6. dev.to / Hashnode / Medium article →
7. Product Hunt → 8. awesome lists + Discord communities → 9. r/vscode, r/commandline, r/androidapps.

---

## The one-liner (use everywhere)

> **Mirror for Claude** (beta): See every Claude Code chat live and approve commands or answer questions from a mini window, your terminal or your phone. Zero dependencies, all local, free for personal use. https://github.com/viswa-jagadeesan-personal/mirror-for-claude

Short (under 100 chars): *See every Claude Code chat live and approve it from anywhere, even your phone.*

## Feature list (copy as needed)

- **Every chat, one glance**: all Claude Code chats (terminal, VS Code, Cursor, Windsurf, JetBrains, WSL, also Codex CLI) with live state: *needs your OK, working, compacting, finished, failed*.
- **Approve from anywhere**: Allow / Always allow / Deny and Claude's multiple-choice questions, from the mini window, the terminal, a browser, or your phone.
- **Live steps**: commands with their output, file reads and edits with diffs, appearing within milliseconds of the editor.
- **Phone**: scan a QR code (home Wi-Fi) or use a private Cloudflare link (anywhere); Android app with home-screen widget, quick-settings tile and push alerts.
- **Talk back**: send messages, pictures and files to the chat; queue "send when it finishes" or "send at 6 pm".
- **Know your limits**: weekly usage bar (what `/usage` shows), context ring, cost estimate, 5-hour window.
- **Safety net**: warns before risky commands or secrets in files, undo snapshots before each prompt, a "changes" view with put-back.
- **Alerts your way**: sound, desktop notification, ntfy, Slack, Discord, Teams, with quiet hours.
- **Voice**: dictate with local, offline speech models (Parakeet, Whisper), nothing sent to the cloud.
- **Everyone**: Windows, macOS, Linux, Android; 9 languages; light/dark/high-contrast; screen-reader names.
- **Private by design**: zero npm dependencies, plain Node 18, server on 127.0.0.1 with a random key; nothing leaves the computer unless you turn it on.

---

## Hacker News: Show HN

**Title:** `Show HN: Mirror for Claude (beta) – approve Claude Code prompts from your phone`

**Text:**
```
I run several Claude Code sessions at once and kept missing the moment one
stopped to ask "Allow this command?". So I built a small always-on-top player
that reads Claude Code's own session records and hooks:

- every chat with its live state (needs approval / working / done / failed)
- Allow / Deny and multiple-choice answers from the window, terminal or phone
- commands, edits and outputs as they happen
- weekly usage bar, context ring, undo snapshots, risky-command warnings

It's plain Node 18 with zero dependencies (hooks have to start fast), runs on
Windows/macOS/Linux, and the phone side is a local web page over Wi-Fi
(QR code) or a Cloudflare quick tunnel, plus a small Android app.

Everything stays local: server on 127.0.0.1, random key per start, phone
answers carry a per-request secret.

It is in beta and free for personal use (PolyForm Noncommercial). Feedback very welcome,
especially on macOS/Linux.

https://github.com/viswa-jagadeesan-personal/mirror-for-claude
```

---

## Reddit

### r/ClaudeAI and r/ClaudeCode (flair: Showcase / Built with Claude)

**Title:** `[Beta] I built a mini player for Claude Code: see every chat live and approve commands from your phone`

```
Running 3-4 Claude Code chats at once, I kept coming back to find one had
been waiting 20 minutes on "Allow this?". So I made Mirror for Claude:

- A tiny always-on-top window (or terminal / browser / phone) listing every chat
  with its state: needs your OK, working, compacting, finished, failed
- Allow / Always / Deny and Claude's questions answered right there
- Live steps: commands + output, file edits with diffs
- Weekly usage bar (same numbers as /usage) and context ring
- Phone: scan a QR on home Wi-Fi, or a private link from anywhere; Android
  app with widget and push alerts
- Undo snapshots before each prompt, warnings before risky commands

Zero dependencies, plain Node, works with terminal, VS Code, Cursor,
Windsurf, JetBrains. All local.

Free for personal use: https://github.com/viswa-jagadeesan-personal/mirror-for-claude

What would you want it to do next?
```

### r/vscode

**Title:** `Status-bar button + mini player to follow Claude Code chats without switching windows`
(Use the r/ClaudeAI text, start with the VS Code add-on: one click on "Mirror" in the status bar opens the player in ~0.1 s.)

### r/commandline

**Title:** `A terminal dashboard for all your Claude Code sessions (approve/deny with a key press)`
```
`node mirror.js`: chat list with live spinner and states, the followed chat's
steps, `a`/`A`/`d` to answer permission requests, `1-9` for questions,
terminal bell when a chat finishes. Plain Node, any OS, any terminal.
https://github.com/viswa-jagadeesan-personal/mirror-for-claude
```

### r/androidapps / r/SideProject / r/programming (Saturday "show-off" threads)
Use the r/ClaudeAI text; for r/androidapps lead with the widget, tile and push alerts.

---

## X / Twitter thread

```
1/ Never miss Claude Code asking "Allow this?" again. I kept missing it while I was in
another window. So I built Mirror for Claude (now in beta): a mini player for every
Claude Code chat. 🧵
[attach docs/player-demo.gif]

2/ Every chat at a glance: needs your OK · working · compacting · done · failed.
Terminal, VS Code, Cursor, Windsurf, JetBrains, WSL.

3/ Approve from anywhere: Allow / Always / Deny and Claude's questions, from
the mini window, the terminal… or your phone (QR on Wi-Fi, private link
anywhere, Android widget + push).

4/ Live steps (commands, output, diffs), weekly usage bar, context ring,
undo snapshots, risky-command warnings, offline voice input.

5/ Zero dependencies. Plain Node 18. All local. Free for personal use.
⭐ https://github.com/viswa-jagadeesan-personal/mirror-for-claude
#ClaudeCode #AI #DevTools #BuildInPublic
```

## LinkedIn

```
I built a tool for developers who use Claude Code every day.

When you run several AI coding sessions at once, the expensive moment is the
one you miss: a session stopped and waiting for your approval while you work
elsewhere.

Mirror for Claude is a small always-on-top player that shows every Claude
Code chat live (working, waiting for you, finished, failed) and lets you
approve commands and answer questions from the window, the terminal or your
phone.

Highlights:
• Works with terminal, VS Code, Cursor, Windsurf and JetBrains
• Phone over Wi-Fi or a private link, Android widget and push alerts
• Weekly usage bar, context meter, undo snapshots, risky-command warnings
• Zero dependencies, everything stays on your machine

Free for personal use. Feedback and stars welcome:
https://github.com/viswa-jagadeesan-personal/mirror-for-claude

#ClaudeCode #DeveloperTools #AI #Productivity
```

---

## YouTube

**Title:** `Mirror for Claude (Beta): Watch & Approve Every Claude Code Chat (Even From Your Phone)`

**Description:**
```
Mirror for Claude is a free mini player for Claude Code. See every chat live,
approve commands and answer Claude's questions from a small window, your
terminal or your phone.

⭐ GitHub: https://github.com/viswa-jagadeesan-personal/mirror-for-claude

0:00 The problem: missed "Allow this?" prompts
0:20 Install (double-click)
0:45 Every chat at a glance
1:10 Approve and answer from the player
1:35 Live steps, diffs and the usage bar
2:00 On your phone (QR code, Android widget, push alerts)
2:30 Safety: undo snapshots and risky-command warnings
2:50 Terminal player

Works on Windows, macOS, Linux and Android. Zero dependencies, all local.
Free for personal use. Not affiliated with Anthropic.

#ClaudeCode #AI #DeveloperTools
```

**Tags:** `claude code, claude ai, ai coding, anthropic claude, vscode extension, cursor, developer tools, ai agent, coding assistant, productivity, mini player, claude code tips`

**Script (3 min, screen recording + voice):**
1. *(0:00)* "If you run Claude Code in more than one window, you've seen this: you come back and it's been waiting twenty minutes for you to click Allow. Let's fix that."
2. *(0:20)* Double-click `Install.cmd`, show the ticks, the player opens.
3. *(0:45)* Start two chats; point at the list: "Every chat, live: this one's working, this one needs me."
4. *(1:10)* A permission request appears; click Allow in the mini window. Answer a multiple-choice question.
5. *(1:35)* Scroll the steps: command output, an edit diff. Point at the weekly usage bar and context ring.
6. *(2:00)* Pick up the phone, scan the QR, approve from the phone; show the widget and a push alert.
7. *(2:30)* Show an undo snapshot and a risky-command warning.
8. *(2:50)* `node mirror.js` in a terminal. "Link's in the description. Star it if it helps."

**Short / Reel / TikTok (30 s):** steps 1, 4 and 6 only, vertical, captions on.
Thumbnail text: **"Never miss 'Allow?' again"** + phone and window side by side.

---

## dev.to / Hashnode / Medium article

**Title:** `I built a mini player for Claude Code with zero dependencies: here's how it works`
**Tags:** `claude, ai, productivity, node`

```
## The problem
Claude Code is great at running on its own, until it stops to ask
permission and you are in another window. With several chats open, those
silent pauses add up.

## What Mirror for Claude does
(paste the feature list)

## How it works
- **Reading, not scraping**: Claude Code writes every chat to JSONL records in
  ~/.claude/projects. A small scanner follows the newest lines with fs.watch
  and keeps a list of chats and their state.
- **Answering through hooks**: Claude Code runs a PermissionRequest hook before
  it asks. The hook writes the request to a bridge folder and waits; the
  player (window, terminal, browser or phone) writes the answer back, and the
  hook returns it to Claude Code. With no player open, the hook steps aside and
  the editor asks as usual.
- **One list drives every player**: every setting and button lives in one
  catalog.json, so the Windows window, browser, phone and terminal stay
  identical.
- **Phone without a cloud account**: a local server with a random key, a QR
  code for Wi-Fi, a Cloudflare quick tunnel for anywhere, Web Push encrypted
  in plain Node (RFC 8291).
- **Zero dependencies**: hooks must start in milliseconds, so everything is
  plain Node 18, even the zip writer and the QR maker.

## Try it
git clone https://github.com/viswa-jagadeesan-personal/mirror-for-claude
then double-click Install.cmd / Install.command, or run ./install.sh

Free for personal use. Issues and ideas welcome.
```

---

## Product Hunt

- **Name:** Mirror for Claude (beta)
- **Tagline (60):** `See every Claude Code chat live and approve it from anywhere`
- **Topics:** Developer Tools, Artificial Intelligence, Productivity, GitHub
- **First comment:** "Hi Product Hunt! I built this because I kept missing Claude Code's 'Allow this?' prompts while running several chats. It shows every chat live and lets you approve from a mini window, terminal or phone. Zero dependencies, all local, free for personal use. I'd love your feedback!"
- Gallery: `docs/player-demo.gif`, `docs/player-dark.png`, `docs/player-light.png`, `docs/player-phone.png`.

## Awesome lists and directories (submit by hand: most forbid automated submissions)

- awesome-claude-code (github.com/hesreallyhim/awesome-claude-code): use its web submission form.
  Entry: `[Mirror for Claude](https://github.com/viswa-jagadeesan-personal/mirror-for-claude) - Mini player for every Claude Code chat: live steps, approve permission requests and answer questions from a window, terminal or phone.`
- Other "awesome Claude" / "awesome AI coding tools" lists: same entry.
- VS Code Marketplace + Open VSX: publish `vscode_button` (needs a publisher account).
- AlternativeTo, Futurepedia, There's An AI For That, Uneed, Peerlist, Indie Hackers.
- Uneed (2026-12-03): submitted, draft https://www.uneed.best/edit/waiting-line/85172 (tagline = one-liner,
  Development, Free, open source, tags Chatbots / Terminal / AI Coding). NOT launched: the free waiting line
  refuses sites on a shared address (`*.github.io`). Options: Fast-track $19.99 / pick a date $39.99, or put
  the website on its own domain and submit again.

## Indie Hackers (indiehackers.com/products → Add product, then a post)

- **Name:** Mirror for Claude
- **Tagline:** `See every Claude Code chat live and approve it from anywhere, even your phone`
- **Website:** https://viswa-jagadeesan-personal.github.io/mirror-for-claude/
- **Description:** "A mini player for Claude Code. It shows every chat (terminal, VS Code, Cursor, JetBrains, WSL) with its live state, and lets you Allow / Deny commands and answer Claude's questions from a small always-on-top window, your terminal, a browser or your phone. Zero dependencies, all local, free for personal use (beta)."
- **Revenue / business model:** Free for personal use; commercial licence later (PolyForm Noncommercial today).
- **Tags:** Developer Tools, AI, Productivity, Open-source-ish / Side project.

**Post title:** `I built a mini player for Claude Code so I stop missing "Allow this?" prompts`

**Post body:**
```
Hi IH 👋

The problem: I run several Claude Code chats at once. One of them stops to ask
"Allow this command?" and sits there for 20 minutes while I'm looking at
another window. Multiply that by a day and it's hours of an AI agent doing nothing.

So I built Mirror for Claude (beta): a small always-on-top window that shows
every Claude Code chat with its live state (needs your OK / working / finished /
failed) and lets me answer from wherever I am:

- Allow / Deny and Claude's multiple-choice questions from the mini window,
  the terminal, a browser or my phone (QR code on home Wi-Fi, or a private link)
- commands, edits and outputs as they happen
- weekly usage bar, context ring, undo snapshots, risky-command warnings
- alerts by sound, notification, ntfy, Slack, Discord or Teams

How it's built: plain Node 18, zero npm dependencies (hooks have to start in
milliseconds), Windows / macOS / Linux, plus a small Android app.
Everything stays on your computer: the server listens on 127.0.0.1 with a
random key, nothing goes out unless you switch it on.

It's free for personal use while in beta. I'd really like feedback on two things:
1. Would you pay for a team / commercial version, and what would it need?
2. What's the first thing that annoys you when you try it?

GitHub: https://github.com/viswa-jagadeesan-personal/mirror-for-claude
Website: https://viswa-jagadeesan-personal.github.io/mirror-for-claude/
```
Pictures: `docs/player-demo.gif` first, then `docs/player-phone.png`.

## Discord / Slack communities
Anthropic / Claude community Discord (#showcase or similar), Cursor community,
dev Discords with a #show-your-work channel. Text:
```
Built a mini player for Claude Code: every chat's live state, approve
commands and answer questions from a small window, terminal or your phone.
Zero deps, all local, free for personal use. Feedback welcome!
https://github.com/viswa-jagadeesan-personal/mirror-for-claude
```

## Free advertising plan (Google + everything else, no paid ads)

### What people really search (checked 2026-12-03)
Search results for these are mostly dev.to posts, Product Hunt pages, GitHub
issues and small GitHub tools. That is where to show up.

| Search intent | Phrases to use (titles, first lines, tags) | Rivals already there |
|---|---|---|
| Approve from phone | approve Claude Code permissions from your phone, Claude Code remote approval | claude-remote-approver, claude-ntfy-hook, claude-board, Remote Control (has a hang bug) |
| Notified when it waits | Claude Code notification when waiting for input, VS Code Claude Code notification | claude-code-notify, HeyAgent, ccn, cmux |
| Many chats at once | monitor multiple Claude Code sessions, Claude Code dashboard | claudectl, cltop, OpsDeck, Agent View (Anthropic, terminal only) |

**Our edge to say every time:** one tool does all three, works in VS Code /
Cursor / JetBrains / terminal, answers Claude's multiple-choice questions too
(not only Allow/Deny), Android app with widget, all local, zero dependencies.

### Google (free)
1. **Search Console** (5 min, needs your Google login): search.google.com/search-console
   → Add property → *URL prefix* `https://viswa-jagadeesan-personal.github.io/mirror-for-claude/`
   → verify with *HTML tag* (paste the `google-site-verification` meta into
   `docs/index.html` head, commit, push, press Verify) → Sitemaps → `sitemap.xml`
   → URL inspection → *Request indexing* for the home page. Do the same in
   **Bing Webmaster Tools** (import from Search Console, one click).
2. **Rich results**: `docs/index.html` now has SoftwareApplication + FAQPage schema.
   Check it at search.google.com/test/rich-results after the push.
3. **YouTube**: long demo kit is above. Add 3 Shorts (vertical, 20-40 s, title = the search phrase):
   - *"Approve Claude Code from your phone"*: Claude asks "Allow this?" on the laptop → phone buzzes → tap Allow → laptop goes on.
   - *"Get notified when Claude Code waits for you"*: walk away, chime, the player shows "needs your OK".
   - *"Watch 5 Claude Code chats at once"*: the chat list with live tags.
   End card each time: "Mirror for Claude, free, link in description". Pin a comment with the install link.
4. **Keyword Planner** (free inside a Google Ads account, never start a campaign):
   enter the phrases in the table above, keep the ones with real volume, use them in titles.
5. **Google Developer Groups**: gdg.community.dev → find the nearest chapter and
   an online "AI / tooling" event → offer a 10-minute talk: *"Running Claude Code
   hands-off: approve from your phone"* (problem 2 min, live demo 6 min, how hooks work 2 min).
6. **Google Play** later ($25 once, not free): the Android app becomes searchable there.

### Automatic parts (scripts in this folder)
- `node docs/launch/make_shorts.js`: builds the 3 Shorts (1080x1920, ~18 s) and their thumbnails into
  `Downloads\Mirror for Claude launch pictures\`. `--scenes` draws only the pictures.
- `node docs/launch/devto_publish.js`: publishes the next article in `articles/` through dev.to's API
  (key in `~/.mirror-for-claude/devto_key`, one article per run; `--list`, `--draft`).
- `node docs/launch/indexnow.js`: after each website push, tells Bing / Yandex / IndexNow engines
  (key file `docs/d1af506556490f4db69bacefe5fa3cc7.txt`, no account).
- `post.html`, steps 11-19: Search Console, Bing, rich-results check, the 3 articles pre-filled in dev.to,
  the 3 Shorts with copied title + description, 6 free listing sites, GDG talk message.

### Answer people where they already ask (biggest free win)
- **dev.to articles with the search phrase as title** (dev.to ranks on Google within days):
  "How to approve Claude Code permissions from your phone (without Remote Control's hang)",
  "Get a notification when Claude Code is waiting for input (VS Code, Cursor, terminal)",
  "Monitor all your Claude Code sessions in one window". Cross-post to Hashnode and Medium
  with the canonical link set to the dev.to copy.
- **GitHub issues asking for these features** (anthropics/claude-code #36885, #45734,
  #9878 and the "mobile approval" requests): one honest comment only where it truly
  helps: "Until this is built in, I made a free tool that does it: <link> (I'm the author)."
  Never paste the same comment in many issues.
- **Stack Overflow / Reddit questions** with the same intent: answer the question
  properly first, mention the tool last, say you made it.

### Free listings (each one is a lasting backlink)
Product Hunt, AlternativeTo (add it as an alternative to claudectl, claude-code-notify),
SaaSHub, Open VSX + VS Code Marketplace (done), awesome-claude-code and
awesome-vscode lists (pull request), Hacker News Show HN, Indie Hackers,
DevHunt, Uneed, Peerlist launchpad, Fazier, MicroLaunch, BetaList (beta products),
F-Droid later for the Android app.

### Make every user an advertiser
Already built: Share with a friend, Rate it, Star on GitHub, one polite rate
message after 5 days. Also free: a "Made with Mirror for Claude" line in exported
PDFs and weekly reports (already branded), and a README badge people can add.

### Rules (so nothing gets banned)
Post by hand from your own accounts, one place a day, answer every comment.
Never automate posts, comments, votes or stars (every site above bans that).
Always say "for Claude Code", never suggest it is made by Anthropic.

## Measuring

`node stats.js`: stars, forks, visits and clones (last 14 days, kept in
`bridge/github_stats.json` across runs), release downloads per file, and which
sites sent visitors.
