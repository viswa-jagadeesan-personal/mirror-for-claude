// Runs when Claude stops on an error instead of finishing (a StopFailure hook
// in ~/.claude/settings.json): usage limit, servers overloaded, login expired,
// billing, and so on. Before, such a chat just looked idle in the player.
// It leaves a note in bridge/failed/<session>.json, which the chat scanner
// turns into a red "Failed" tag with the reason, and, when phone alerts are
// set up (settings.json "ntfy", setting "failAlerts" not false), sends one
// alert to the phone. It never changes what Claude does.
// Plain Node, the same on Windows, Mac and Linux.
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
const settingsFile = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
const folder = path.join(bridge, 'failed');

// Claude Code's error names (2.1), in plain words.
const WORDS = {
  rate_limit: 'Usage limit reached',
  overloaded: "Claude's servers are busy (overloaded)",
  authentication_failed: 'Login expired - sign in again',
  oauth_org_not_allowed: 'This organisation is not allowed to use Claude Code',
  account_on_hold: 'The account is on hold',
  verification_required: 'The account needs verifying',
  billing_error: 'Billing problem - check your plan or credits',
  invalid_request: 'Claude could not take the request',
  model_not_found: 'The chosen model is not available',
  server_error: "Claude's servers had an error",
  max_output_tokens: 'The reply hit its length limit',
  cloud_credential_error: 'Cloud login problem (Bedrock / Vertex)',
  unknown: 'Stopped on an error',
};
const words = (e) => WORDS[e] || `Stopped on an error (${String(e).slice(0, 40)})`;

function alertPhone(title, body) {
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^﻿/, '')); } catch {}
  const topic = String(cfg.ntfy || '').trim();
  if (!topic || cfg.failAlerts === false) return Promise.resolve(false);
  const base = (process.env.MIRROR_NTFY_URL || 'https://ntfy.sh').replace(/\/$/, '');
  return new Promise((resolve) => {
    try {
      const u = new URL(`${base}/${encodeURIComponent(topic)}`);
      const req = (u.protocol === 'http:' ? http : https).request(u, { method: 'POST', family: 4, timeout: 6000, headers: { Title: title.replace(/[^\x20-\x7E]/g, '?'), Priority: '4', Tags: 'warning' } }, (res) => { res.resume(); resolve(res.statusCode < 300); });
      req.on('timeout', () => req.destroy()); req.on('error', () => resolve(false));
      req.end(body);
    } catch { resolve(false); }
  });
}

let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', async () => {
  try {
    const call = JSON.parse(raw);
    const session = String(call.session_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!session) return;
    const error = String(call.error || 'unknown');
    const note = { session, error, words: words(error), details: String(call.error_details || '').slice(0, 300), transcript: call.transcript_path || '', cwd: call.cwd || '', time: new Date().toISOString() };
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${session}.json`), JSON.stringify(note));
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      try { if (Date.now() - fs.statSync(file).mtimeMs > 86400000) fs.unlinkSync(file); } catch {}
    }
    const where = note.cwd ? path.basename(note.cwd) : 'Claude Code';
    await alertPhone(`Claude stopped: ${note.words}`, `${where}${note.details ? ' - ' + note.details : ''}`);
  } catch {}
});
