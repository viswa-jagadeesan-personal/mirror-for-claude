// Continue by itself after a usage limit (setting "autoContinue", OFF by
// default; settings.json next to this file, or MINI_PLAYER_SETTINGS).
//
// When a chat stops with "usage limit reached" (failure_hook.js notes the
// error rate_limit), the reset time is taken at once from limits.js's
// numbers (the window that is full), else from the error's own words
// ("resets 3pm"). 90 s after that time, "continue" (or the setting
// "autoContinueText") is sent once to that chat through the VS Code add-on
// (bridge/request.json with the chat's folder and submit: true). Nothing is
// sent when you already continued yourself, when the chat is not a VS Code
// chat, or when the add-on is not running (the plan waits up to 2 hours).
//
// Plans live in bridge/autocontinue.json: { <chat id>: { failedAt, resetAt,
// cwd, state: planned|sent|done|gave-up, sentAt, why } }. tick() is called
// every second by sessions_scan.js and mirror_web.js; whoever writes the
// request first marks it, so the message is never sent twice.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// A request the add-on has not taken yet (a message just sent from a player) is never written
// over; this one waits for the next tick. One left by a program that ended (> 15 s) does not count.
const requestPending = (bridge) => { try { return Date.now() - fs.statSync(path.join(bridge, 'request.json')).mtimeMs < 15000; } catch { return false; } };

const AFTER_MS = Number(process.env.MINI_PLAYER_AUTO_AFTER_MS || 90 * 1000);   // tests may shorten it
const WAIT_ADDON_MS = 2 * 3600 * 1000;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const writeJson = (f, v) => { const tmp = `${f}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(v, null, 1)); fs.renameSync(tmp, f); };
const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
function config() {
  const s = readJson(settingsFile()) || {};
  return { on: s.autoContinue === true, text: String(s.autoContinueText || 'continue').trim() || 'continue' };
}
function note(bridge, text) { try { fs.appendFileSync(path.join(bridge, 'log.txt'), `${new Date().toISOString()} [auto-continue] ${text}\n`); } catch {} }

// "resets 3pm", "resets at 15:30", "resets 3:30 PM (Asia/Calcutta)" -> the next such time.
function parseReset(words, now) {
  const m = /resets?\s*(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(String(words || ''));
  if (!m) return 0;
  let h = Number(m[1]); const min = Number(m[2] || 0); const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return 0;
  const d = new Date(now); d.setHours(h, min, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
// The window that is full decides; the sooner one if both are.
function resetFrom(bridge, failure, now) {
  const L = readJson(path.join(bridge, 'limits.json'));
  const times = [];
  for (const k of ['five_hour', 'seven_day']) {
    const w = L && L[k]; const t = w && Date.parse(w.resets_at || '');
    if (t && t > now - 60000 && Number(w.used) >= 95) times.push(t);
  }
  if (times.length) return Math.min(...times);
  return parseReset(`${failure.details || ''} ${failure.words || ''}`, now);
}
const addonAlive = (bridge) => { try { return fs.readdirSync(bridge).some((n) => /^alive\.\d+\.json$/.test(n) && Date.now() - Number((readJson(path.join(bridge, n)) || {}).time) < 6000); } catch { return false; } };

// chats: the scanner's list. Returns what it did (for tests and the log).
function tick(bridge, chats) {
  const cfg = config();
  const file = path.join(bridge, 'autocontinue.json');
  const plans = readJson(file) || {};
  const now = Date.now();
  let changed = false; const did = [];
  for (const c of chats || []) {
    if (c.agent === 'codex') continue;
    const id = String(c.id);
    const failure = readJson(path.join(bridge, 'failed', `${id}.json`));
    const p = plans[id];
    // A new usage-limit stop: plan it (even with the setting off, so turning
    // it on later still knows the time; nothing is sent while it is off).
    if (c.state === 'failed' && failure && failure.error === 'rate_limit' && (!p || p.failedAt !== failure.time)) {
      const resetAt = resetFrom(bridge, failure, Date.parse(failure.time) || now);
      plans[id] = { failedAt: failure.time, resetAt: resetAt ? new Date(resetAt).toISOString() : '', cwd: c.cwd || '', title: c.title || '', vscode: /vscode/i.test(String(c.entrypoint || '')), state: resetAt ? 'planned' : 'gave-up', why: resetAt ? '' : 'no reset time known' };
      changed = true; did.push({ id, planned: plans[id].resetAt });
      continue;
    }
    if (!p || p.state !== 'planned') continue;
    // You carried on yourself (or Claude did): nothing to do.
    if (c.state !== 'failed') { p.state = 'done'; p.why = 'continued without auto-continue'; changed = true; continue; }
    const at = Date.parse(p.resetAt) + AFTER_MS;
    if (!cfg.on || now < at) continue;
    if (!p.vscode) { p.state = 'gave-up'; p.why = 'only VS Code chats can be continued by themselves'; changed = true; note(bridge, `${id}: ${p.why}`); continue; }
    if (!addonAlive(bridge)) {
      if (now - at > WAIT_ADDON_MS) { p.state = 'gave-up'; p.why = 'the VS Code add-on was not running'; changed = true; note(bridge, `${id}: ${p.why}`); }
      continue;
    }
    if (requestPending(bridge)) continue;
    // Mark first (another player may tick at the same time), then send.
    const fresh = readJson(file) || {};
    if (fresh[id] && fresh[id].state === 'sent' && fresh[id].failedAt === p.failedAt) { plans[id] = fresh[id]; continue; }
    p.state = 'sent'; p.sentAt = new Date().toISOString(); p.request = `auto-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    plans[id] = p; writeJson(file, plans); changed = false;
    writeJson(path.join(bridge, 'request.json'), { id: p.request, text: cfg.text, submit: true, cwd: p.cwd, focusDelayMs: 60, pasteDelayMs: 60 });
    note(bridge, `${id}: sent "${cfg.text}" to ${p.cwd || 'VS Code'} (limit reset ${p.resetAt})`);
    did.push({ id, sent: cfg.text });
  }
  // Plans older than two days go.
  for (const [id, p] of Object.entries(plans)) if (now - (Date.parse(p.failedAt) || 0) > 2 * 86400000) { delete plans[id]; changed = true; }
  if (changed) writeJson(file, plans);
  return did;
}

// Words for the chat list: "continues by itself at 15:31".
function planFor(bridge, id) {
  const p = (readJson(path.join(bridge, 'autocontinue.json')) || {})[id];
  if (!p || p.state !== 'planned' || !config().on || !p.vscode) return '';
  const t = new Date(Date.parse(p.resetAt) + AFTER_MS);
  return isNaN(t) ? '' : `continues by itself at ${t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

module.exports = { tick, planFor, parseReset, config };
