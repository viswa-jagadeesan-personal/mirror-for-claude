// Works out the times of the last send test from the notes it left:
//   node send_report.js <run tag, e.g. mqnd>
// bridge/log.txt gives the sending side, Claude's record the moment Claude
// Code noted each message, lag.log the moment the player read that note.
const fs = require('fs');
const os = require('os');
const path = require('path');

const playerDir = path.join(__dirname, '..');
const run = process.argv[2];
// "2026-10-12T10:58:50.9988621Z": seven decimals, which Date.parse refuses.
const stamp = (text) => Date.parse(text.replace(/(\.\d{3})\d*Z/, '$1Z'));

function newestRecord() {
  const projects = path.join(os.homedir(), '.claude', 'projects');
  let best = null;
  for (const folder of fs.readdirSync(projects)) {
    const dir = path.join(projects, folder);
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const name of names) {
      const file = path.join(dir, name);
      const time = fs.statSync(file).mtimeMs;
      if (!best || time > best.time) best = { file, time };
    }
  }
  return best && best.file;
}
function tail(file, bytes) {
  const size = fs.statSync(file).size;
  const start = Math.max(0, size - bytes);
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.alloc(size - start);
  fs.readSync(fd, buffer, 0, buffer.length, start);
  fs.closeSync(fd);
  return buffer.toString('utf8').split('\n');
}

// Sending side: one block of log lines per request id.
const requests = new Map();
for (const line of fs.readFileSync(path.join(playerDir, 'bridge', 'log.txt'), 'utf8').split(/\r?\n/)) {
  const id = (line.match(/request ([0-9a-f-]{36})/) || [])[1];
  if (!id) continue;
  const entry = requests.get(id) || {};
  const at = stamp(line.split(' ')[0]);
  if (line.includes('handed to VS Code')) entry.handed = at;
  if (line.includes('focusing Claude')) entry.taken = at;
  if (line.includes('times in ms')) {
    entry.addOn = Number((line.match(/total (\d+)/) || [])[1]);
    entry.parts = (line.match(/times in ms: (.*)$/) || [])[1];
  }
  if (line.includes("VS Code's answer read")) entry.read = at;
  if (line.includes('Enter pressed')) entry.enter = at;
  requests.set(id, entry);
}
const sends = [...requests.values()].filter((entry) => entry.handed && entry.enter).sort((a, b) => a.handed - b.handed);

// Arrival side: each test message in Claude's record, in order.
const record = newestRecord();
const lines = tail(record, 6000000);
const lag = fs.readFileSync(path.join(playerDir, 'lag.log'), 'utf8').split(/\r?\n/).map((entry) => {
  const parts = entry.trim().split(/\s+/);
  if (parts.length < 3) return null;
  const [h, m, s] = parts[0].split(':');
  return { h: Number(h), m: Number(m), s: Number(s), age: Number(parts[1]) };
}).filter(Boolean);

const rows = [];
for (let number = 1; number <= 40; number++) {
  const tag = `Speed test ${run}-${number} `;
  const line = lines.find((text) => text.includes(tag) && /"timestamp":"/.test(text));
  if (!line) break;
  const noted = stamp((line.match(/"timestamp":"([^"]+)"/) || [])[1]);
  const kind = (line.match(new RegExp(`${run}-${number} \\((\\w+)`)) || [])[1];
  // The send whose Enter came just before Claude Code noted the message.
  const send = sends.filter((entry) => entry.enter <= noted + 50 && noted - entry.enter < 3000).pop();
  let shown;
  for (const entry of lag) {
    const when = new Date(noted);
    when.setHours(entry.h, entry.m, Math.floor(entry.s), Math.round((entry.s % 1) * 1000));
    if (Math.abs(when.getTime() - entry.age - noted) <= 3) {
      shown = entry.age;
      break;
    }
  }
  rows.push({ number, kind, noted, send, shown });
}

const pad = (value) => (value === undefined || Number.isNaN(value) ? '  ?' : String(Math.round(value))).padStart(4);
console.log('no. kind       taken by   add-on   answer read   Enter     WHOLE    Enter to      Claude noted to');
console.log('               VS Code    work     by player     pressed   SEND     Claude noted  player read it');
for (const row of rows) {
  const s = row.send || {};
  console.log(
    `${String(row.number).padStart(2)}  ${String(row.kind).padEnd(9)} ${pad(s.taken - s.handed)} ms  ${pad(s.addOn)} ms  ${pad(s.read - s.taken - s.addOn)} ms       ${pad(s.enter - s.read)} ms  ${pad(s.enter - s.handed)} ms  ${pad(row.noted - s.enter)} ms       ${pad(row.shown)} ms`,
  );
}
const stats = (name, values) => {
  const good = values.filter((value) => Number.isFinite(value));
  if (good.length) console.log(`${name}: ${Math.round(Math.min(...good))} to ${Math.round(Math.max(...good))} ms, average ${Math.round(good.reduce((a, b) => a + b, 0) / good.length)} ms (${good.length} messages)`);
};
for (const kind of ['text', 'image', 'document']) stats(`whole send, ${kind}`, rows.filter((row) => row.kind === kind && row.send).map((row) => row.send.enter - row.send.handed));
stats('whole send, all', rows.filter((row) => row.send).map((row) => row.send.enter - row.send.handed));
stats('Enter to Claude noting it', rows.filter((row) => row.send).map((row) => row.noted - row.send.enter));
stats('Claude noting it to the player reading it', rows.map((row) => row.shown));
console.log(`messages found in Claude's record: ${rows.length}`);
if (rows[0] && rows[0].send) console.log(`parts of one send inside VS Code: ${rows[0].send.parts}`);
