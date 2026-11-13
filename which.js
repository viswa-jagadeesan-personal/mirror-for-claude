// Where is a program? The PATH is searched directly (about 1 ms); asking `where` / `which`
// started a program and took ~70 ms each time (2026-11-13). Returns every match, first one first.
//   require('./which.js')('code')        -> ['C:\\...\\code.cmd', ...]   ([] when not there)
const fs = require('fs');
const path = require('path');

module.exports = function which(cmd, { env = process.env, platform = process.platform } = {}) {
  if (!cmd) return [];
  const win = platform === 'win32';
  const dirs = String(env.PATH || env.Path || '').split(win ? ';' : ':').map((d) => d.replace(/^"|"$/g, '').trim()).filter(Boolean);
  if (win) dirs.unshift(process.cwd());
  const exts = win ? (path.extname(cmd) ? [''] : String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())) : [''];
  const out = [];
  for (const d of dirs) {
    for (const e of exts) {
      const f = path.join(d, cmd + e);
      try {
        const st = fs.statSync(f);
        if (!st.isFile()) continue;
        if (!win) fs.accessSync(f, fs.constants.X_OK);
        if (!out.includes(f)) out.push(f);
      } catch {}
    }
  }
  return out;
};
