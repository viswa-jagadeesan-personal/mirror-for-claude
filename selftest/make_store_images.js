// Saves the store pictures of the editor add-on from selftest/store_cards.html
// into vscode_button/images/*.png with a headless Chrome or Edge.
//   node selftest/make_store_images.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'vscode_button', 'images');
const page = path.join(__dirname, 'store_cards.html');
const cards = { hero: [1280, 640], live: [1280, 560], approve: [1280, 560], phone: [1280, 560], smart: [1280, 560], button: [1280, 520], steps: [1280, 440] };

const browsers = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
];
const browser = browsers.find((b) => fs.existsSync(b));
if (!browser) { console.log('No Chrome or Edge found.'); process.exit(1); }

fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'store-cards-'));
try {
  for (const [name, [w, h]] of Object.entries(cards)) {
    const file = path.join(out, `${name}.png`);
    const url = 'file:///' + page.replace(/\\/g, '/') + '?c=' + name;
    execFileSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
      `--user-data-dir=${profile}`, `--window-size=${w},${h}`, '--virtual-time-budget=1500', `--screenshot=${file}`, url], { stdio: 'ignore' });
    console.log(`${name}.png ${fs.statSync(file).size} bytes`);
  }
} finally { fs.rmSync(profile, { recursive: true, force: true }); }
