// "Start when this computer starts" for Phone anywhere: runs the browser
// player's server hidden at sign-in with the remote on (no window opens):
//   node mirror_web.js --no-open --stay   (it turns on again what was left on: settings remote / lan)
// Windows: a value under HKCU\...\Run starting wscript with a small .vbs (so no
//          console window shows); macOS: a LaunchAgent; Linux: ~/.config/autostart.
// Turned on only by the person, from the remote sheet. Plain Node.
//   MIRROR_AUTOSTART_HOME   (tests) pretend home folder for the Mac / Linux files
//   MIRROR_AUTOSTART_NAME   (tests) another Run value / file name
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const NAME = () => process.env.MIRROR_AUTOSTART_NAME || 'MirrorForClaudeRemote';
const home = () => process.env.MIRROR_AUTOSTART_HOME || os.homedir();
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const args = (folder, platform = process.platform) => [(platform === 'win32' ? path.win32 : path.posix).join(folder, 'mirror_web.js'), '--no-open', '--stay'];
// .desktop Exec quoting: inside "..." the characters " ` $ \ take a backslash, and
// the file's own string rule doubles every backslash again (freedesktop spec).
const desktopArg = (x) => `"${String(x).replace(/\\/g, '\\\\\\\\').replace(/(["`$])/g, '\\\\$1')}"`;

function files(platform = process.platform) {
  if (platform === 'darwin') return { file: path.join(home(), 'Library', 'LaunchAgents', `com.mirrorforclaude.${NAME()}.plist`) };
  if (platform === 'linux') return { file: path.join(home(), '.config', 'autostart', `${NAME()}.desktop`) };
  return { file: null };
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const vbsQ = (s) => String(s).replace(/"/g, '""');

// What would be written (also used by the tests on every system).
function content(platform, folder, node, bridge) {
  const a = args(folder, platform);
  if (platform === 'darwin') return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>com.mirrorforclaude.${xml(NAME())}</string>\n<key>ProgramArguments</key><array>${[node, ...a].map((x) => `<string>${xml(x)}</string>`).join('')}</array>\n<key>RunAtLoad</key><true/>\n<key>WorkingDirectory</key><string>${xml(folder)}</string>\n</dict></plist>\n`;
  if (platform === 'linux') return `[Desktop Entry]\nType=Application\nName=Claude Mini Player remote\nExec=${[node, ...a].map((x) => (/^--/.test(x) ? x : desktopArg(x))).join(' ')}\nX-GNOME-Autostart-enabled=true\nNoDisplay=true\nTerminal=false\n`;
  // Inside a VBScript string a quote is written twice: "C:\node.exe" -> ""C:\node.exe"".
  const cmd = [node, ...a].map((x) => (/^--/.test(x) ? x : `""${vbsQ(x)}""`)).join(' ');
  return { vbs: `' Starts the Claude Mini Player remote hidden (autostart.js).\r\nCreateObject("WScript.Shell").Run "${cmd}", 0, False\r\n`, vbsFile: path.join(bridge, `${NAME()}.vbs`) };
}

function isOn(platform = process.platform) {
  if (platform !== 'win32') return fs.existsSync(files(platform).file);
  const r = spawnSync('reg', ['query', RUN_KEY, '/v', NAME()], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
  return r.status === 0;
}

function enable(folder, bridge, node = process.execPath, platform = process.platform) {
  try {
    const c = content(platform, folder, node, bridge);
    if (platform !== 'win32') {
      const f = files(platform).file; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c);
      return { ok: true, where: f };
    }
    fs.mkdirSync(path.dirname(c.vbsFile), { recursive: true }); fs.writeFileSync(c.vbsFile, c.vbs);
    const wscript = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
    const r = spawnSync('reg', ['add', RUN_KEY, '/v', NAME(), '/t', 'REG_SZ', '/d', `"${wscript}" //B //Nologo "${c.vbsFile}"`, '/f'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    return r.status === 0 ? { ok: true, where: `${RUN_KEY}\\${NAME()}` } : { ok: false, error: String(r.stderr || r.stdout).trim() || 'reg add failed' };
  } catch (e) { return { ok: false, error: e.message }; }
}

function disable(bridge, platform = process.platform) {
  try {
    if (platform !== 'win32') { const f = files(platform).file; if (fs.existsSync(f)) fs.unlinkSync(f); return { ok: true }; }
    spawnSync('reg', ['delete', RUN_KEY, '/v', NAME(), '/f'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    try { fs.unlinkSync(path.join(bridge, `${NAME()}.vbs`)); } catch {}
    return { ok: !isOn(platform) };
  } catch (e) { return { ok: false, error: e.message }; }
}

module.exports = { isOn, enable, disable, content, files, NAME, RUN_KEY };
