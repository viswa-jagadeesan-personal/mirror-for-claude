// Speed test of sending from Mirror for Claude to Claude in VS Code, and of the
// way back (how soon the player shows a message VS Code has accepted).
//
//   node send_test.js <rounds> <image file> <document file> [focusDelayMs] [pasteDelayMs] [kinds]
//
// Each round sends one text message, one with a picture attached and one
// with a document attached (or only the kinds named, e.g. "text"), through
// the player's real sending path: the test leaves send_test.json and the
// player sends it exactly as if it had been typed in its message box.
// NOTE: these are real messages to Claude; they say that they are a test.
const fs = require('fs');
const os = require('os');
const path = require('path');

const playerDir = path.join(__dirname, '..');
const logFile = path.join(playerDir, 'bridge', 'log.txt');
const lagFile = path.join(playerDir, 'lag.log');
const rounds = Number(process.argv[2] || 5);
const image = process.argv[3];
const documentFile = process.argv[4];
const focusDelayMs = Number(process.argv[5] || 0);
const pasteDelayMs = Number(process.argv[6] || 0);
const kinds = (process.argv[7] || 'text,image,document').split(',');
const run = Date.now().toString(36).slice(-4);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The player and the add-on write to this file too; when one of them holds
// it for a moment, the last good reading is used.
let lastLines = [];
const logLines = () => {
  try {
    lastLines = fs.readFileSync(logFile, 'utf8').split(/\r?\n/);
  } catch {
    // busy; try again at the next look
  }
  return lastLines;
};
const stamp = (line) => Date.parse(line.split(' ')[0]);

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

// Only the end of the record is read (it can be tens of megabytes).
function recordTail(file, bytes) {
  const size = fs.statSync(file).size;
  const start = Math.max(0, size - bytes);
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.alloc(size - start);
  fs.readSync(fd, buffer, 0, buffer.length, start);
  fs.closeSync(fd);
  return buffer.toString('utf8').split('\n');
}

(async () => {
  const results = [];
  let number = 0;
  for (let round = 1; round <= rounds; round++) {
    for (const kind of kinds) {
      number++;
      const tag = `Speed test ${run}-${number}`;
      const before = logLines().length;
      const request = { text: `${tag} (${kind}, round ${round}). Only a timing test from Mirror for Claude; no reply needed.` };
      if (kind === 'image') request.files = [image];
      if (kind === 'document') request.files = [documentFile];
      if (focusDelayMs) request.focusDelayMs = focusDelayMs;
      if (pasteDelayMs) request.pasteDelayMs = pasteDelayMs;
      fs.writeFileSync(path.join(playerDir, 'send_test.json'), JSON.stringify(request));

      const result = { tag, kind, round };
      // The notes are left alone while the message is on its way: reading
      // them at that moment made the player wait to write its own note.
      await sleep(900);
      const until = Date.now() + 8000;
      while (Date.now() < until) {
        await sleep(250);
        const fresh = logLines().slice(before);
        const handed = fresh.find((line) => line.includes('handed to VS Code'));
        const times = fresh.find((line) => line.includes('times in ms'));
        const read = fresh.find((line) => line.includes("VS Code's answer read"));
        const enter = fresh.find((line) => line.includes('Enter pressed'));
        const failed = fresh.find((line) => /could not press Enter|FAILED/.test(line));
        if (handed) result.handed = stamp(handed);
        if (times) result.addOn = Number((times.match(/total (\d+)/) || [])[1]);
        if (read) result.read = stamp(read);
        if (enter) result.enter = stamp(enter);
        if (failed) result.failed = failed;
        if (enter || failed) break;
      }
      results.push(result);
      await sleep(1800);
    }
  }

  // The way back: when Claude Code noted the message, and when the player read that.
  await sleep(1500);
  const record = newestRecord();
  const lines = record ? recordTail(record, 3000000) : [];
  const lag = fs.existsSync(lagFile) ? fs.readFileSync(lagFile, 'utf8').split(/\r?\n/) : [];
  for (const result of results) {
    const line = lines.find((text) => text.includes(result.tag) && text.includes('"timestamp"'));
    if (!line) continue;
    const match = line.match(/"timestamp":"([^"]+)"/);
    if (!match) continue;
    result.noted = Date.parse(match[1]);
    // lag.log: "HH:mm:ss.fff  NNN ms  type" = when the player read a line, and how old it was.
    for (const entry of lag) {
      const parts = entry.trim().split(/\s+/);
      if (parts.length < 3) continue;
      const [h, m, rest] = parts[0].split(':');
      if (rest === undefined) continue;
      const when = new Date(result.noted);
      when.setHours(Number(h), Number(m), Math.floor(Number(rest)), Math.round((Number(rest) % 1) * 1000));
      const age = Number(parts[1]);
      if (Math.abs(when.getTime() - age - result.noted) <= 3) {
        result.shown = age;
        break;
      }
    }
  }

  const show = (value) => (value === undefined || Number.isNaN(value) ? '   ?' : String(Math.round(value)).padStart(4));
  console.log(`waits asked for: focus ${focusDelayMs || 'default'}, paste ${pasteDelayMs || 'default'}`);
  console.log('kind      round  player->Enter  (add-on part)  Enter->Claude noted it  noted->player shows it   arrived');
  for (const r of results) {
    console.log(
      `${r.kind.padEnd(9)} ${String(r.round).padStart(3)}    ${show(r.enter - r.handed)} ms       ${show(r.addOn)} ms          ${show(r.noted - r.enter)} ms               ${show(r.shown)} ms            ${r.noted ? 'yes' : 'NO'}${r.failed ? '  ' + r.failed : ''}`,
    );
  }
  for (const kind of kinds) {
    const sent = results.filter((r) => r.kind === kind && r.enter && r.handed).map((r) => r.enter - r.handed);
    if (sent.length) console.log(`${kind}: sending took ${Math.min(...sent)} to ${Math.max(...sent)} ms, average ${Math.round(sent.reduce((a, b) => a + b, 0) / sent.length)} ms`);
  }
  console.log(`arrived: ${results.filter((r) => r.noted).length} of ${results.length}`);
})();
