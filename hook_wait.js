// Shared by permission_hook.js and question_hook.js: ways a waiting hook
// learns that it is no longer needed.
const fs = require('fs');
const path = require('path');

// Answered somewhere else? VS Code (or the terminal) does not tell a waiting
// hook, so without this a request answered there waited the full 55 minutes
// (with phone answers on, "player closed" never ends it either) and its box
// stayed on screen. Claude's record gets the step's result (or "rejected")
// once it is answered: watch the end of the record for that.
function answeredWatcher(call) {
  const file = String(call.transcript_path || '');
  if (!file) return () => false;
  const name = String(call.tool_name || '');
  const canon = (v) => (v && typeof v === 'object')
    ? (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`)
    : JSON.stringify(v);
  const want = canon(call.tool_input || {});
  // The step waiting here: its id when Claude Code gives one, else every step
  // in the record with the same tool and input. A result only counts when it
  // was written after this hook started (the same command run earlier
  // already has its old result).
  const mine = new Set(call.tool_use_id ? [String(call.tool_use_id)] : []);
  const since = Date.now() - 2000;
  let answered = false;
  let offset = -1; let rest = ''; let checkedAt = 0;
  return () => {
    if (Date.now() - checkedAt < 1000) return false;
    checkedAt = Date.now();
    let size;
    try { size = fs.statSync(file).size; } catch { return false; }
    let first = false;
    if (offset < 0) { offset = Math.max(0, size - 512 * 1024); first = offset > 0; }
    if (size < offset) { offset = 0; rest = ''; }
    if (size === offset) return answered;
    let text = '';
    try {
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(size - offset);
      fs.readSync(fd, buf, 0, buf.length, offset);
      fs.closeSync(fd);
      text = rest + buf.toString('utf8');
    } catch { return false; }
    offset = size;
    const lines = text.split('\n');
    rest = lines.pop();
    if (first) lines.shift(); // started in the middle of a line
    for (const line of lines) {
      if (!call.tool_use_id && line.includes('"tool_use"') && line.includes(JSON.stringify(name))) {
        try {
          const entry = JSON.parse(line);
          for (const b of ((entry.message && entry.message.content) || [])) {
            if (b && b.type === 'tool_use' && b.name === name && canon(b.input || {}) === want) mine.add(String(b.id));
          }
        } catch {}
      }
      if (!line.includes('"tool_use_id"')) continue;
      const when = Date.parse((line.match(/"timestamp":"([^"]+)"/) || [])[1] || '');
      if (!(when >= since)) continue;
      for (const m of line.matchAll(/"tool_use_id":"([^"]+)"/g)) if (mine.has(m[1])) answered = true;
    }
    return answered;
  };
}

// Ended when the Claude program that asked has ended (closed chat, closed
// window). The hook runs under one or two shells; find the first ancestor
// that is not a shell once, then check that it is still there.
function askerWatcher() {
  let asker = 0; let checkedAt = Date.now();
  const shells = /^(bash|sh|zsh|dash|cmd|powershell|pwsh)(\.exe)?$/i;
  try {
    const { execFile } = require('child_process');
    if (process.platform === 'win32') {
      const ps = `$p=${process.ppid};$all=@{};Get-CimInstance Win32_Process|%{$all[[int]$_.ProcessId]=$_};for($i=0;$i -lt 6;$i++){$x=$all[[int]$p];if(-not $x){'gone';break};$x.Name+' '+$p;$p=$x.ParentProcessId}`;
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000 }, (err, out) => {
        if (err) return;
        for (const row of String(out).trim().split(/\r?\n/)) {
          if (row === 'gone') { asker = -1; break; }
          const [exe, pid] = row.split(' ');
          if (!shells.test(exe)) { asker = Number(pid); break; }
        }
      });
    } else {
      let p = process.ppid;
      for (let i = 0; i < 6 && p > 1; i++) {
        const row = require('child_process').execFileSync('ps', ['-o', 'ppid=,comm=', '-p', String(p)], { encoding: 'utf8' }).trim();
        if (!row) { asker = -1; break; }
        const [, pp, comm] = row.match(/^(\d+)\s+(.*)$/) || [];
        if (!shells.test(path.basename(comm || ''))) { asker = p; break; }
        p = Number(pp);
      }
    }
  } catch {}
  return () => {
    if (asker === -1) return true;
    if (!asker || Date.now() - checkedAt < 2000) return false;
    checkedAt = Date.now();
    try { process.kill(asker, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
  };
}

module.exports = { answeredWatcher, askerWatcher };
