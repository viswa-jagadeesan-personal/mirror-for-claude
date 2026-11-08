// Opens the window player (mirror_web.js) as a real app window with a made-up
// chat, a risky Allow request and a question, then takes a picture of the
// whole screen. Used on GitHub's Mac, Linux and Windows computers to see the
// real window on each system:  node selftest/window_shot.js <picture.png>
// Nothing here touches the real chats: it uses its own temporary folders.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const out = path.resolve(process.argv[2] || 'window.png');
const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'window-shot-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, '-Users-anna-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const lines = [
  { type: 'user', timestamp: at(6), cwd: '/Users/anna/site', permissionMode: 'auto', message: { role: 'user', content: 'show me how it looks on different systems' } },
  { type: 'assistant', timestamp: at(5), message: { model: 'claude-opus-5-5', usage: { input_tokens: 2000, output_tokens: 300 }, stop_reason: 'tool_use', content: [{ type: 'text', text: 'Sure — first a dry run of the install, then the mockups.' }] } },
  { type: 'assistant', timestamp: at(5), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node install.js --dry-run', description: 'Show what the install would change' } }] } },
  { type: 'user', timestamp: at(4), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'would copy 4 files, add 3 hooks' }] } },
  { type: 'assistant', timestamp: at(3), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/Users/anna/site/mirror_web.html' } }] } },
  { type: 'user', timestamp: at(3), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: '<html>' }] } },
];
fs.writeFileSync(path.join(projects, '-Users-anna-site', 'chat-one.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
// A risky step waiting for an OK (red box), as the guard and permission hook leave it.
fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'perm-shot', session: 'chat-one', cwd: '/Users/anna/site', tool: 'Bash', input: { command: 'git push --force origin main' }, words: 'Upload the commits to GitHub', canAlways: false, danger: ['force-pushes, which can erase commits on GitHub'], secrets: [], time: new Date().toISOString() }));

const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--bridge', bridge, '--projects', projects, '--stay'], { stdio: ['ignore', 'pipe', 'pipe'] });
let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await sleep(12000);
  console.log(said.trim());
  let r;
  if (process.platform === 'darwin') r = spawnSync('screencapture', ['-x', out]);
  else if (process.platform === 'win32') r = spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $p=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($p); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $p.Save('${out.replace(/'/g, "''")}')`]);
  else r = spawnSync('import', ['-window', 'root', out]);
  console.log(fs.existsSync(out) ? `screen picture: ${out} (${fs.statSync(out).size} bytes)` : `no screen picture (${r && r.error ? r.error.message : (r && String(r.stderr)) || 'unknown'})`);
  server.kill();
  // The app window's browser was started by the server; close it too, but
  // only on GitHub's throwaway computers (on a real laptop this would also
  // close the user's own Chrome windows).
  if (process.env.CI) {
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/IM', 'chrome.exe']);
      else spawnSync('pkill', ['-f', 'web_window']);
    } catch {}
  } else console.log('Close the test window yourself (it uses its own browser profile).');
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  process.exit(0);
})();
