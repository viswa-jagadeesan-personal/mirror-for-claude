// Answer from the phone: sends a notification through the free ntfy service
// (the topic set in the player's settings) with buttons such as Allow / Deny,
// and reads which button was tapped. A tap posts "<id> <secret> <answer>" to
// the topic "<topic>-reply"; only an answer carrying this request's own
// random secret is accepted, so an old or made-up post cannot answer it.
// Plain Node 18+ (fetch), any system. Test setting: MIRROR_NTFY_URL.
const crypto = require('crypto');
// IPv4 first: on a network whose IPv6 path is broken, Node tried ntfy.sh's
// IPv6 address first and 4 of 5 sends failed after ~10.8 s (2026-11-06);
// with IPv4 first 8 of 8 went through in ~0.27 s.
try { require('dns').setDefaultResultOrder('ipv4first'); } catch {}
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
  // ntfy answers 429 when a topic sent many messages in a short time (seen
  // 2026-11-06 after a burst of tests): wait and try again a few times.
  // A send can also hang for many seconds (seen 2026-11-06: two in a row were
  // cut off after 8 s while a manual send went through at once): each try
  // gets 6 s, then a fresh connection is tried.
  let res = null; let lastError = null;
  // Waits between tries grow (0.3, 1, 2, 3, 5 s): the network here dropped for
  // about a second at a time (ECONNRESET, "fetch failed").
  const gaps = [0, 300, 1000, 2000, 3000, 5000];
  for (let attempt = 0; attempt < gaps.length; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, res && res.status === 429 ? (Number(process.env.MIRROR_NTFY_RETRY_MS) || 6000) : gaps[attempt]));
    try {
      res = await fetch(`${base()}/${encodeURIComponent(topic)}`, {
        method: 'POST', body: clean(text, 900) || title,
        headers: { Title: clean(title, 120), Actions: actions, Priority: 'high', Tags: 'robot' },
        signal: AbortSignal.timeout(6000),
      });
      lastError = null;
      if (res.status !== 429) break;
    } catch (e) { lastError = e; res = null; }
  }
  if (lastError) throw lastError;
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

// Waits for the tap on a live connection to "<topic>-reply" (ntfy streams each
// new message at once), so an answer arrives in well under a second instead
// of at the next 2.5 s check. Calls onAnswer(text) once; returns a stop().
// If the connection drops, it opens again after a short pause.
function listen(topic, req, onAnswer) {
  let stopped = false; let ctrl = null;
  const run = async () => {
    while (!stopped) {
      ctrl = new AbortController();
      try {
        const res = await fetch(`${base()}/${encodeURIComponent(topic)}-reply/json?since=${req.since}`, { signal: ctrl.signal });
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
        while (!stopped) {
          const { value, done } = await reader.read();
          // At the end, a last line without a line break counts too.
          if (done) { if (!buf.trim()) break; buf += '\n'; } else buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1);
            let m; try { m = JSON.parse(line); } catch { continue; }
            if (!m || m.event !== 'message') continue;
            const [id, secret, ...rest] = String(m.message || '').trim().split(' ');
            if (id === req.id && secret === req.secret && !stopped) { stopped = true; try { ctrl.abort(); } catch {} onAnswer(rest.join(' ')); return; }
          }
        }
      } catch {}
      // Dropped (seen: ECONNRESET): open again at once; "since" brings back
      // anything that came meanwhile.
      if (!stopped) await new Promise((r) => setTimeout(r, 300));
    }
  };
  run();
  return () => { stopped = true; try { if (ctrl) ctrl.abort(); } catch {} };
}

module.exports = { config, ask, check, listen };
