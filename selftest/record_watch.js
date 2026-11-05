// Watches the newest Claude record on its own, without the player, and notes
// for every new line how long after its own time stamp it reached the file.
// This shows whether a delay comes from Claude Code writing late or from the
// player reading late.
//
//   node record_watch.js <seconds> <output file>
const fs = require('fs');
const os = require('os');
const path = require('path');

const seconds = Number(process.argv[2] || 60);
const outFile = process.argv[3];
const root = path.join(os.homedir(), '.claude', 'projects');

let newest = '';
let newestTime = 0;
for (const folder of fs.readdirSync(root)) {
  const dir = path.join(root, folder);
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
  } catch {
    continue;
  }
  for (const name of names) {
    const time = fs.statSync(path.join(dir, name)).mtimeMs;
    if (time > newestTime) {
      newestTime = time;
      newest = path.join(dir, name);
    }
  }
}

const lines = [];
let offset = fs.statSync(newest).size;
let rest = '';
const started = Date.now();
const fd = fs.openSync(newest, 'r');

function check() {
  const size = fs.fstatSync(fd).size;
  if (size > offset) {
    const seenAt = Date.now();
    const buffer = Buffer.alloc(size - offset);
    fs.readSync(fd, buffer, 0, buffer.length, offset);
    offset = size;
    const parts = (rest + buffer.toString('utf8')).split('\n');
    rest = parts.pop();
    for (const part of parts) {
      if (!part.trim()) continue;
      try {
        const entry = JSON.parse(part);
        if (!entry.timestamp) continue;
        const content = entry.message && Array.isArray(entry.message.content) ? entry.message.content : [];
        const kinds = content.map((block) => block.type).join('+') || '-';
        lines.push(`${new Date(seenAt).toISOString().slice(11, 23)}  ${String(seenAt - Date.parse(entry.timestamp)).padStart(6)} ms  ${entry.type}  ${kinds}`);
      } catch {
        // not a whole line yet
      }
    }
  }
  if (Date.now() - started < seconds * 1000) {
    setTimeout(check, 15);
  } else {
    fs.writeFileSync(outFile, lines.join('\n') + '\n');
  }
}
check();
