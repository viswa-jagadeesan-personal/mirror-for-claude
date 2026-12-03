#!/usr/bin/env node
// `npx mirror-for-claude` (and the `mirror-for-claude` command after
// `npm i -g mirror-for-claude`). First time: sets it up (setup.js copies it
// out of npm's temporary cache to ~/mirror-for-claude). After that: opens the
// browser player from the set-up copy.
//
//   mirror-for-claude              set up the first time, then open the browser player
//   mirror-for-claude setup        set up (again)
//   mirror-for-claude check        only look; exit 1 when something must be fixed
//   mirror-for-claude terminal     the terminal player
//   mirror-for-claude uninstall    take it out of Claude Code and the editor
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const [cmd = '', ...rest] = process.argv.slice(2);
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

// The folder Claude Code was set up with (install.js leaves this note), if it is still there.
function setUpFolder() {
  try {
    const note = JSON.parse(fs.readFileSync(path.join(configDir, 'mirror-for-claude.json'), 'utf8'));
    if (note && note.folder && fs.existsSync(path.join(note.folder, 'mirror_web.js'))) return note.folder;
  } catch {}
  return null;
}
function run(folder, file, args) {
  const r = spawnSync(process.execPath, [path.join(folder, file), ...args], { stdio: 'inherit' });
  process.exitCode = r.status === null ? 1 : r.status;
}

const here = __dirname;
const home = setUpFolder();
switch (cmd) {
  case 'setup': run(here, 'setup.js', rest); break;
  case 'check': run(home || here, 'setup.js', ['--check', ...rest]); break;
  case 'uninstall': run(home || here, 'setup.js', ['--uninstall', ...rest]); break;
  case 'terminal': run(home || here, 'mirror.js', rest); break;
  case 'web': case 'start': case 'browser': run(home || here, 'mirror_web.js', rest); break;
  case '-h': case '--help': case 'help':
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(6, 11).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    break;
  case '-v': case '--version':
    console.log(require('./package.json').version);
    break;
  default:
    if (home) run(home, 'mirror_web.js', cmd ? [cmd, ...rest] : rest);
    else run(here, 'setup.js', cmd ? [cmd, ...rest] : rest);
}
