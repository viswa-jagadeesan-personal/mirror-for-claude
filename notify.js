// Alerts that leave this computer: the phone (ntfy) and a chat app's web hook
// (Slack, Discord, Microsoft Teams, or any address that takes JSON), with
// quiet hours. Plain Node, used by failure_hook.js and the chat scanner.
//
// settings.json (next to this file, or MINI_PLAYER_SETTINGS):
//   ntfy           phone topic (also used for answering from the phone)
//   webhookUrl     https://hooks.slack.com/... | https://discord.com/api/webhooks/...
//                  | https://<tenant>.webhook.office.com/... | any URL (JSON POST)
//   notifyOn       which events go out: ["failed", "approval", "done"] (default
//                  ["failed", "approval"]; "done" = a long task finished)
//   quietFrom, quietTo   "22:00", "07:30": nothing goes out in between ...
//   quietAllowApproval   ... except "Claude needs you" (default true)
// Events: failed (stopped on an error), approval (needs your OK or answer),
//         done (a task of 5 minutes or more finished).
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
function config() {
  let s = {}; try { s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8').replace(/^﻿/, '')); } catch {}
  return s;
}
const minutes = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
// Inside the quiet hours (a range over midnight, 22:00-07:00, works too)?
function quietNow(cfg, when) {
  const a = minutes(cfg.quietFrom); const b = minutes(cfg.quietTo);
  if (a === null || b === null || a === b) return false;
  const d = when ? new Date(when) : new Date(); const n = d.getHours() * 60 + d.getMinutes();
  return a < b ? n >= a && n < b : n >= a || n < b;
}
function allowed(cfg, event, when) {
  const on = Array.isArray(cfg.notifyOn) ? cfg.notifyOn : ['failed', 'approval', 'cap'];
  // A cap alert follows "failed" (both mean Claude may stop) when notifyOn is set by hand.
  if (event === 'cap' && on.includes('failed') && !on.includes('cap') && Array.isArray(cfg.notifyOn)) on.push('cap');
  if (!on.includes(event)) return false;
  if (quietNow(cfg, when) && !(event === 'approval' && cfg.quietAllowApproval !== false)) return false;
  return true;
}
// The body each service wants.
function hookBody(url, title, text) {
  const host = (() => { try { return new URL(url).host; } catch { return ''; } })();
  if (/hooks\.slack\.com$/.test(host)) return { text: `*${title}*\n${text}` };
  if (/discord(app)?\.com$/.test(host)) return { content: `**${title}**\n${text}`.slice(0, 1900) };
  if (/webhook\.office\.com$|\.logic\.azure\.com/.test(host)) return { '@type': 'MessageCard', '@context': 'https://schema.org/extensions', summary: title, title, text };
  return { title, text, source: 'Mirror for Claude' };
}
function postJson(url, body, headers = {}) {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return resolve(false);
      const data = typeof body === 'string' ? body : JSON.stringify(body);
      const req = (u.protocol === 'http:' ? http : https).request(u, { method: 'POST', family: 4, timeout: 8000, headers: { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers } }, (res) => { res.resume(); resolve(res.statusCode < 300); });
      req.on('timeout', () => req.destroy()); req.on('error', () => resolve(false));
      req.end(data);
    } catch { resolve(false); }
  });
}
// Sends one event everywhere it is set up to go. Returns where it went.
async function notify(event, title, text, opts = {}) {
  const cfg = opts.config || config();
  if (!allowed(cfg, event, opts.now)) return { sent: [], skipped: true };
  // Per-project alerts (Phase 9, setting alertProjects): with a list set, only those projects' events go out.
  if (opts.project && Array.isArray(cfg.alertProjects) && cfg.alertProjects.length && !cfg.alertProjects.some((p) => String(p).trim().toLowerCase() === String(opts.project).trim().toLowerCase())) return { sent: [], skipped: true, project: true };
  const sent = [];
  const topic = String(cfg.ntfy || '').trim();
  const phoneOk = event === 'failed' ? cfg.failAlerts !== false : true;
  if (topic && phoneOk && !opts.noPhone) {
    const base = (process.env.MIRROR_NTFY_URL || 'https://ntfy.sh').replace(/\/$/, '');
    if (await postJson(`${base}/${encodeURIComponent(topic)}`, String(text || ''), { Title: String(title).replace(/[^\x20-\x7E]/g, '?'), Priority: event === 'done' ? '3' : '4', Tags: event === 'done' ? 'white_check_mark' : 'warning' })) sent.push('phone');
  }
  const hook = String(cfg.webhookUrl || '').trim();
  if (hook && await postJson(hook, hookBody(hook, title, text))) sent.push('webhook');
  return { sent, skipped: false };
}

module.exports = { notify, quietNow, allowed, hookBody, config, postJson };
