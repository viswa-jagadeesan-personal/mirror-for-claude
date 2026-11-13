// No leftovers: a test's work folder is deleted when the test ends, passed or
// failed, crashed or not. On Windows a folder stays locked for a moment after
// a Chrome or a server inside it was ended, so the delete is tried again for up
// to ~4 s (a plain rmSync at the end failed silently and 125 web-visual folders
// piled up in Temp before 2026-11-08).
//   require('./cleanup.js')(workFolder)
const fs = require('fs');
const pause = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
function remove(dir) {
  for (let i = 0; i < 14; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
    if (!fs.existsSync(dir)) return true;
    pause(300);
  }
  return !fs.existsSync(dir);
}
// Programs still running from a test's folder (a browser profile, a server) are ended first.
// Since Chrome 157 the started chrome.exe is not the browser's root on Windows, so a test's own
// kill() left whole browsers running (about 130 Chrome / Edge processes piled up, 2026-11-13).
function endPrograms(dirs) {
  const list = [...dirs].filter(Boolean); if (!list.length) return;
  const { spawnSync } = require('child_process');
  if (process.platform === 'win32') {
    const ps = `$d = @(${list.map((d) => `'${String(d).replace(/'/g, "''")}'`).join(',')}); Get-CimInstance Win32_Process | Where-Object { $c = $_.CommandLine; $c -and $_.ProcessId -ne ${process.pid} -and ($d | Where-Object { $c.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0 }) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    try { spawnSync('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000, stdio: 'ignore' }); } catch {}
  } else {
    for (const d of list) { try { spawnSync('pkill', ['-f', d], { timeout: 10000, stdio: 'ignore' }); } catch {} }
  }
}
const folders = new Set();
let hooked = false;
module.exports = function cleanUp(dir) {
  folders.add(dir);
  if (hooked) return dir;
  hooked = true;
  process.on('exit', () => { endPrograms(folders); for (const d of folders) remove(d); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
  return dir;
};
module.exports.remove = remove;
