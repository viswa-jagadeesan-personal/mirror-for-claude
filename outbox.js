// Messages to send later (bridge/outbox.json), through the VS Code add-on:
//   when: 'finish'  as soon as that chat finishes its current task
//   when: 'time'    at a clock time (for example 02:05, after a limit resets)
// Each item: { id, text, chat (record path), chatId, cwd, title, when, at,
// created, state: waiting | sent | gave-up, why }. tick() is called every
// second by sessions_scan.js and mirror_web.js; whoever sends marks the item
// first, so it goes out once. Only VS Code chats can receive (the add-on puts
// the text in that folder's Claude panel and presses Enter).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// A request the add-on has not taken yet (a message just sent from a player) is never written
// over; this one waits for the next tick. One left by a program that ended (> 15 s) does not count.
const requestPending = (bridge) => { try { return Date.now() - fs.statSync(path.join(bridge, 'request.json')).mtimeMs < 15000; } catch { return false; } };

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const writeJson = (f, v) => { const tmp = `${f}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(v, null, 1)); fs.renameSync(tmp, f); };
const file = (bridge) => path.join(bridge, 'outbox.json');
const list = (bridge) => { const l = readJson(file(bridge)); return Array.isArray(l) ? l : []; };
const note = (bridge, t) => { try { fs.appendFileSync(path.join(bridge, 'log.txt'), `${new Date().toISOString()} [outbox] ${t}\n`); } catch {} };
const addonAlive = (bridge) => { try { return fs.readdirSync(bridge).some((n) => /^alive\.\d+\.json$/.test(n) && Date.now() - Number((readJson(path.join(bridge, n)) || {}).time) < 6000); } catch { return false; } };

// "02:05" -> the next such time (today, or tomorrow when it has passed).
function nextTime(hhmm, now = Date.now()) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
  if (!m) return 0;
  const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

function add(bridge, { text, chat, when, time }) {
  text = String(text || '').trim();
  if (!text) return { ok: false, error: 'Nothing to send.' };
  if (!chat || !chat.path) return { ok: false, error: 'Pick a chat first.' };
  if (!/vscode/i.test(String(chat.entrypoint || ''))) return { ok: false, error: 'Only VS Code chats can get messages sent later.' };
  let at = 0;
  if (when === 'time') { at = nextTime(time); if (!at) return { ok: false, error: 'Write the time as 02:05 or 14:30.' }; }
  else if (when !== 'finish') return { ok: false, error: 'Send when the chat finishes, or at a time.' };
  const items = list(bridge);
  if (items.filter((i) => i.state === 'waiting').length >= 20) return { ok: false, error: 'At most 20 messages can wait.' };
  const item = { id: crypto.randomBytes(6).toString('hex'), text: text.slice(0, 20000), chat: chat.path, chatId: chat.id, cwd: chat.cwd || '', title: chat.title || '', when, at: at ? new Date(at).toISOString() : '', created: new Date().toISOString(), state: 'waiting' };
  items.push(item); writeJson(file(bridge), items);
  return { ok: true, item };
}
function cancel(bridge, id) {
  const items = list(bridge); const i = items.find((x) => x.id === id && x.state === 'waiting');
  if (!i) return { ok: false, error: 'That message is not waiting any more.' };
  writeJson(file(bridge), items.filter((x) => x !== i));
  return { ok: true };
}
// What is waiting (for the page), newest first.
const waiting = (bridge) => list(bridge).filter((i) => i.state === 'waiting');

function tick(bridge, chats) {
  const items = list(bridge); if (!items.length) return [];
  const now = Date.now(); const did = []; let changed = false;
  for (const it of items) {
    if (it.state !== 'waiting') continue;
    const c = (chats || []).find((x) => x.path === it.chat || x.id === it.chatId);
    let due = false;
    if (it.when === 'time') due = now >= Date.parse(it.at);
    else if (c) due = ['done', 'waiting', 'idle'].includes(c.state) && Date.parse(c.changed || 0) >= Date.parse(it.created) - 1000;
    // A chat that finished before the message was queued counts as finished.
    if (it.when === 'finish' && c && ['done', 'waiting', 'idle'].includes(c.state)) due = true;
    if (!due) continue;
    if (!addonAlive(bridge)) { if (now - Date.parse(it.at || it.created) > 6 * 3600000) { it.state = 'gave-up'; it.why = 'the VS Code add-on was not running'; changed = true; } continue; }
    if (requestPending(bridge)) break;
    // Mark first (another player may tick at the same moment), then send.
    const fresh = list(bridge).find((x) => x.id === it.id);
    if (!fresh || fresh.state !== 'waiting') continue;
    it.state = 'sent'; it.sent = new Date().toISOString();
    writeJson(file(bridge), items); changed = false;
    writeJson(path.join(bridge, 'request.json'), { id: `outbox-${it.id}`, text: it.text, submit: true, cwd: it.cwd, focusDelayMs: 60, pasteDelayMs: 60 });
    note(bridge, `sent a ${it.when === 'time' ? 'timed' : 'queued'} message to ${it.title || it.cwd}`);
    did.push(it.id);
    break;   // one at a time: the add-on handles one request
  }
  // Sent or given-up items older than a day go.
  const keep = items.filter((i) => i.state === 'waiting' || now - Date.parse(i.sent || i.created) < 86400000);
  if (keep.length !== items.length) changed = true;
  if (changed) writeJson(file(bridge), keep);
  return did;
}

module.exports = { add, cancel, waiting, tick, nextTime };
