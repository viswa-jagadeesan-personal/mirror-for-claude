// Answer from the phone: sends a notification through the free ntfy service
// (the topic set in the player's settings) with buttons such as Allow / Deny,
// and reads which button was tapped. A tap posts "<id> <secret> <answer>" to
// the topic "<topic>-reply"; only an answer carrying this request's own
// random secret is accepted, so an old or made-up post cannot answer it.
// Plain Node 18+ (fetch), any system. Test setting: MIRROR_NTFY_URL.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const base = () => (process.env.MIRROR_NTFY_URL || 'https://ntfy.sh').replace(/\/$/, '');
const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
function config() {
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(settingsFile(), 'utf8').replace(/^﻿/, '')); } catch {}
  const topic = String(cfg.ntfy || '').trim();
  return { on: !!topic && cfg.phoneAnswers === true, topic };
}
const clean = (t, max) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/[,;]/g, ' ').trim().slice(0, max);

// choices: [{ label, answer }] (ntfy shows at most 3 buttons).
async function ask(topic, title, text, choices) {
  const secret = crypto.randomBytes(9).toString('hex');
  const id = `m${Date.now().toString(36)}`;
  const reply = `${base()}/${encodeURIComponent(topic)}-reply`;
  const actions = choices.slice(0, 3).map((c) => `http, ${clean(c.label, 30)}, ${reply}, method=POST, body=${id} ${secret} ${clean(c.answer, 60)}, clear=true`).join('; ');
  const res = await fetch(`${base()}/${encodeURIComponent(topic)}`, {
    method: 'POST', body: clean(text, 900) || title,
    headers: { Title: clean(title, 120), Actions: actions, Priority: 'high', Tags: 'robot' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`ntfy answered ${res.status}`);
  return { id, secret, since: Math.floor(Date.now() / 1000) - 5 };
}

// Returns the tapped answer, or null when nothing (valid) has come yet.
async function check(topic, req) {
  const res = await fetch(`${base()}/${encodeURIComponent(topic)}-reply/json?poll=1&since=${req.since}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  for (const line of (await res.text()).split('\n')) {
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (!m || m.event !== 'message') continue;
    const [id, secret, ...rest] = String(m.message || '').trim().split(' ');
    if (id === req.id && secret === req.secret) return rest.join(' ');
  }
  return null;
}

module.exports = { config, ask, check };
