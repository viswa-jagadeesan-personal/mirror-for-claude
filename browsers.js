'use strict';
// Which browser opens the browser player, and how (plain Node, any system).
// Setting "browser" (a button in every player's Settings): auto, chrome, edge, brave,
// vivaldi, chromium, firefox, opera, system. The chosen one is tried first; when it
// is not installed the automatic order is used, so the player always opens.
//
// Chrome, Edge, Brave, Vivaldi and Chromium open it as its own small app window
// (no tabs, no address bar; a profile of its own). Firefox and Opera have no app
// window, so they open it in a new window of their own. "system" = the computer's
// default browser, as a normal tab. Chrome comes first in the automatic order: a
// fresh Edge profile shows its own sign-in / sync popup over the window (2026-11-06).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const KINDS = ['chrome', 'edge', 'brave', 'vivaldi', 'chromium', 'firefox', 'opera'];
const APP_WINDOW = new Set(['chrome', 'edge', 'brave', 'vivaldi', 'chromium']);

// Every place each browser is usually installed, in the automatic order.
function places(platform = process.platform, env = process.env, home = os.homedir()) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files', pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', local = env.LOCALAPPDATA || P.join(home, 'AppData', 'Local');
    return [
      ['chrome', P.join(pf, 'Google/Chrome/Application/chrome.exe')], ['chrome', P.join(pf86, 'Google/Chrome/Application/chrome.exe')], ['chrome', P.join(local, 'Google/Chrome/Application/chrome.exe')],
      ['edge', P.join(pf86, 'Microsoft/Edge/Application/msedge.exe')], ['edge', P.join(pf, 'Microsoft/Edge/Application/msedge.exe')],
      ['brave', P.join(pf, 'BraveSoftware/Brave-Browser/Application/brave.exe')], ['brave', P.join(local, 'BraveSoftware/Brave-Browser/Application/brave.exe')],
      ['vivaldi', P.join(local, 'Vivaldi/Application/vivaldi.exe')], ['vivaldi', P.join(pf, 'Vivaldi/Application/vivaldi.exe')],
      ['chromium', P.join(local, 'Chromium/Application/chrome.exe')], ['chromium', P.join(pf, 'Chromium/Application/chrome.exe')],
      ['firefox', P.join(pf, 'Mozilla Firefox/firefox.exe')], ['firefox', P.join(pf86, 'Mozilla Firefox/firefox.exe')], ['firefox', P.join(local, 'Mozilla Firefox/firefox.exe')],
      ['opera', P.join(local, 'Programs/Opera/opera.exe')], ['opera', P.join(local, 'Programs/Opera GX/opera.exe')], ['opera', P.join(pf, 'Opera/opera.exe')],
    ];
  }
  if (platform === 'darwin') {
    const apps = ['/Applications', P.join(home, 'Applications')];
    const app = (name, bin) => apps.map((a) => P.join(a, `${name}.app/Contents/MacOS/${bin || name}`));
    return [
      ...app('Google Chrome').map((p) => ['chrome', p]), ...app('Microsoft Edge').map((p) => ['edge', p]), ...app('Brave Browser').map((p) => ['brave', p]),
      ...app('Vivaldi').map((p) => ['vivaldi', p]), ...app('Chromium').map((p) => ['chromium', p]),
      ...app('Firefox', 'firefox').map((p) => ['firefox', p]), ...app('Opera').map((p) => ['opera', p]),
    ];
  }
  return [
    ['chrome', 'google-chrome'], ['chrome', 'google-chrome-stable'], ['edge', 'microsoft-edge'], ['edge', 'microsoft-edge-stable'], ['brave', 'brave-browser'], ['brave', 'brave'],
    ['vivaldi', 'vivaldi'], ['vivaldi', 'vivaldi-stable'], ['chromium', 'chromium'], ['chromium', 'chromium-browser'],
    ['firefox', 'firefox'], ['opera', 'opera'],
  ];
}

const realExists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const realWhich = (name) => { const r = spawnSync('which', [name], { encoding: 'utf8', windowsHide: true }); return r.status === 0 && r.stdout.trim() ? r.stdout.trim().split('\n')[0] : ''; };

// The browsers installed here: [{ kind, path }], one per kind, in the automatic order.
function installed({ platform = process.platform, env = process.env, home = os.homedir(), exists = realExists, which = realWhich } = {}) {
  const seen = new Set(), out = [];
  for (const [kind, p] of places(platform, env, home)) {
    if (seen.has(kind)) continue;
    const abs = (platform === 'win32' ? path.win32 : path.posix).isAbsolute(p);
    const found = abs ? (exists(p) ? p : '') : which(p);
    if (found) { seen.add(kind); out.push({ kind, path: found }); }
  }
  return out;
}

// The browser for the player: { kind, path } (kind 'system' = the default browser, no path).
// A typed path (MIRROR_BROWSER, for tests) is taken as it is.
function pick(choice, opts = {}) {
  const c = String(choice || 'auto').trim();
  if (c === 'system') return { kind: 'system', path: '' };
  if (c && c !== 'auto' && !KINDS.includes(c)) return { kind: kindOf(c), path: c };
  const list = installed(opts);
  return list.find((b) => b.kind === c) || list[0] || { kind: 'system', path: '' };
}

function kindOf(p) {
  const n = String(p).toLowerCase();
  if (/firefox/.test(n)) return 'firefox';
  if (/opera/.test(n)) return 'opera';
  if (/vivaldi/.test(n)) return 'vivaldi';
  if (/brave/.test(n)) return 'brave';
  if (/edge/.test(n)) return 'edge';
  if (/chromium/.test(n)) return 'chromium';
  return 'chrome';
}

// How to start it: [program, arguments] (no shell).
function launch(b, url, profile, platform = process.platform, { size = '' } = {}) {
  if (!b || b.kind === 'system' || !b.path) {
    return platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  }
  if (APP_WINDOW.has(b.kind)) {
    const flags = [`--app=${url}`, `--user-data-dir=${profile}`, `--window-size=${/^\d{3,4},\d{3,4}$/.test(size) ? size : '440,720'}`, '--no-first-run', '--no-default-browser-check', '--disable-sync'];
    // Edge signs a fresh profile in by itself and says so in a popup.
    if (b.kind === 'edge') flags.push('--disable-features=msImplicitSignin,msEdgeSyncConsent');
    return [b.path, flags];
  }
  // Firefox and Opera: a new window of the person's own browser.
  return [b.path, b.kind === 'firefox' ? ['-new-window', url] : ['--new-window', url]];
}

module.exports = { KINDS, APP_WINDOW, places, installed, pick, kindOf, launch };

// node browsers.js  = lists the browsers found here (for a quick look).
if (require.main === module) console.log(JSON.stringify(installed(), null, 1));
