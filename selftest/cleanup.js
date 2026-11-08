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
const folders = new Set();
let hooked = false;
module.exports = function cleanUp(dir) {
  folders.add(dir);
  if (hooked) return dir;
  hooked = true;
  process.on('exit', () => { for (const d of folders) remove(d); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
  return dir;
};
module.exports.remove = remove;
