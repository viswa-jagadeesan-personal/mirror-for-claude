// The plan's usage limits (weekly = 7 days, and the 5-hour window), for the
// player's usage bar. Plain Node, runs the same on Windows, Mac and Linux.
//
//   node limits.js            ask once, print the result, write bridge/limits.json
//   require('./limits.js')    tick(bridge) every second (sessions_scan.js,
//                             mirror_web.js, mirror.js), read(bridge) to show it
//
// Where the numbers come from: the same address Claude Code's own /usage
// screen asks (api.anthropic.com/api/oauth/usage), with the login Claude Code
// saved (<Claude folder>/.credentials.json; on a Mac the Keychain item
// "Claude Code-credentials"). The login is sent only to api.anthropic.com and
// is never written anywhere. Asked at most every 5 minutes by all players
// together (bridge/limits_try.txt), 15 minutes after a failure, and at once
// when a limit has just reset. Nothing to show (API key users, no login,
// offline for long) = no bar.
//
// bridge/limits.json: { time, seven_day: { used, resets_at } | null,
//                       five_hour: { used, resets_at } | null }   used = 0..100
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { execFileSync } = require('child_process');

const EVERY_MS = 5 * 60 * 1000;
const AFTER_FAIL_MS = 15 * 60 * 1000;
const AFTER_OFFLINE_MS = Number(process.env.MIRROR_LIMITS_OFFLINE_MS || 60 * 1000);   // no internet: again after a minute
const STALE_MS = 6 * 3600 * 1000;    // older than this = not shown
const URL_ = process.env.MINI_PLAYER_LIMITS_URL || 'https://api.anthropic.com/api/oauth/usage';

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

function token() {
  const file = process.env.MINI_PLAYER_CREDENTIALS || path.join(claudeDir(), '.credentials.json');
  let c = readJson(file);
  if (!c && process.platform === 'darwin' && !process.env.MINI_PLAYER_CREDENTIALS) {
    // Claude Code's own name for it; with CLAUDE_CONFIG_DIR set it adds the
    // first 8 hex signs of that folder's SHA-256 (as Claude Code 2.1 does).
    const dirSet = process.env.CLAUDE_CONFIG_DIR;
    const service = 'Claude Code-credentials' + (dirSet ? '-' + require('crypto').createHash('sha256').update(dirSet.normalize('NFC')).digest('hex').slice(0, 8) : '');
    try { c = JSON.parse(execFileSync('security', ['find-generic-password', '-s', service, '-w'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })); } catch {}
  }
  const o = c && c.claudeAiOauth;
  if (!o || !o.accessToken) return null;
  if (o.expiresAt && o.expiresAt < Date.now()) return null;   // Claude Code renews it; try again later
  return o.accessToken;
}

const pct = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null; };
function shape(body) {
  const one = (w) => (w && pct(w.utilization) !== null ? { used: pct(w.utilization), resets_at: w.resets_at || null } : null);
  return { time: new Date().toISOString(), seven_day: one(body && body.seven_day), five_hour: one(body && body.five_hour) };
}

function fetchLimits(tok) {
  return new Promise((resolve, reject) => {
    const u = new URL(URL_);
    const req = (u.protocol === 'http:' ? require('http') : https).get(u, {
      headers: { Authorization: `Bearer ${tok}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'mirror-for-claude', Accept: 'application/json' },
      timeout: 10000, family: 4,
    }, (res) => {
      let body = ''; res.setEncoding('utf8');
      res.on('data', (d) => { body += d; if (body.length > 200000) req.destroy(); });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(shape(JSON.parse(body))); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function write(bridge, data) {
  const out = path.join(bridge, 'limits.json');
  // The weekly number at the start of the day, for the daily cap (caps.js):
  // kept from the day's first reading.
  const d0 = new Date(); const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
  const old = readJson(out);
  if (data.seven_day) data.day = old && old.day && old.day.date === today ? old.day : { date: today, used0: data.seven_day.used };
  const tmp = `${out}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, out);
}

// What to show: null when there is nothing (fresh enough) to show.
function read(bridge) {
  const d = readJson(path.join(bridge, 'limits.json'));
  if (!d || !d.time || Date.now() - Date.parse(d.time) > STALE_MS) return null;
  const live = (w) => (w && typeof w.used === 'number' && !(w.resets_at && Date.parse(w.resets_at) < Date.now()) ? w : null);
  const r = { time: d.time, seven_day: live(d.seven_day), five_hour: live(d.five_hour) };
  return r.seven_day || r.five_hour ? r : null;
}

let busy = false;
function due(bridge) {
  let last = 0; let failed = false;
  try { const t = fs.readFileSync(path.join(bridge, 'limits_try.txt'), 'utf8'); last = Date.parse(t.slice(0, 24)) || 0; failed = t.includes('fail'); } catch {}
  const age = Date.now() - last;
  if (age < 20000) return false;                       // another player asked just now
  // No internet (the request never reached the server): again after a minute, so the bar is right
  // soon after the internet is back (2026-11-13: it waited 15 min). The server said no: 15 min.
  let offline = false; try { offline = fs.readFileSync(path.join(bridge, 'limits_try.txt'), 'utf8').includes('fail offline'); } catch {}
  if (age >= (failed ? (offline ? AFTER_OFFLINE_MS : AFTER_FAIL_MS) : EVERY_MS)) return true;
  const d = readJson(path.join(bridge, 'limits.json'));  // a limit reset since: ask again
  const passed = (w) => w && w.resets_at && Date.parse(w.resets_at) < Date.now();
  return !!(d && (passed(d.seven_day) || passed(d.five_hour)));
}

// Called every second by whoever runs; does nothing most of the time.
function tick(bridge) {
  if (busy || !due(bridge)) return Promise.resolve(false);
  const tok = token();
  const mark = (s) => { try { fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date().toISOString()} ${s}`); } catch {} };
  if (!tok) { mark('fail no login'); return Promise.resolve(false); }
  busy = true; mark('asking');
  return fetchLimits(tok)
    .then((d) => { write(bridge, d); mark('ok'); return true; })
    .catch((e) => { const net = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ENETDOWN|socket hang up|timed? ?out/i.test(`${e && e.code} ${e && e.message}`); mark(`fail ${net ? 'offline ' : ''}${String(e && e.message).slice(0, 60)}`); return false; })
    .finally(() => { busy = false; });
}

// "resets Mon 09:00" in the computer's own language and clock style.
function resetText(iso, locale) {
  const t = Date.parse(iso); if (!t) return '';
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(locale || undefined, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(locale || undefined, { weekday: 'short' })} ${time}`;
}

module.exports = { tick, read, resetText, shape, _due: due };

if (require.main === module) {
  const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
  try { fs.mkdirSync(bridge, { recursive: true }); } catch {}
  try { fs.unlinkSync(path.join(bridge, 'limits_try.txt')); } catch {}
  tick(bridge).then(() => { process.stdout.write(JSON.stringify(read(bridge), null, 1) + '\n'); });
}
