# Contributing to Mirror for Claude

Thanks for helping! Bug reports, ideas, translations and code are all welcome.

## Quick start

```sh
git clone https://github.com/viswa-jagadeesan-personal/mirror-for-claude.git
cd mirror-for-claude
node install.js --check   # what is set up, nothing is changed
npm test                  # the Node test suite (Windows, macOS, Linux)
npm start                 # the browser player
```

You need only **Node.js 18 or newer**. There are no npm dependencies.

## How the code is laid out

| Part | Files |
|---|---|
| Hooks Claude Code runs | `permission_hook.js`, `question_hook.js`, `guard_hook.js`, `compact_hook.js`, `failure_hook.js`, `snapshot_hook.js` |
| Chat reader | `sessions_scan.js`, `record_view.js`, `limits.js`, `usage_scan.js` |
| Browser and phone player | `mirror_web.js` (server), `mirror_web.html` + `mirror_web_*.js` (page) |
| Terminal player | `mirror.js`, `mirror_menu.js` |
| Windows window player | `mini_player.ps1` + the `*.ps1` extras |
| VS Code add-on | `vscode_button/` |
| Android app | `android/` |
| Every setting and button | `catalog.json` (one list drives all players) |
| Words in 9 languages | `web_i18n.json` |

## Rules for changes

- **Plain Node, no dependencies.** Hooks must start fast and run anywhere.
- **Same in every player.** A new setting or button goes in `catalog.json` first.
- **Never break the user's settings.** `install.js` merges, keeps a backup and refuses broken JSON.
- **Tests clean up after themselves.** No leftover Temp folders or programs; `npm test` checks this.
- **Hooks honour `MINI_PLAYER_BRIDGE`, `MINI_PLAYER_WAIT_MS` and `MINI_PLAYER_SETTINGS`**, so tests never reach a real player or phone.
- Keep the existing hand-written style; please don't run a formatter over whole files.

## Reporting a bug

Open an issue with the **Bug report** form. `node install.js --report` makes a zip
with logs and settings (keys and secrets removed) that you can attach.

## Translations

Add or fix words in `web_i18n.json` (English is the key), then run
`node selftest/i18n_check.js`.
