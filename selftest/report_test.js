// "node install.js --report": one zip in Downloads (here a temporary folder),
// readable, with the parts that help, and no secrets in it.
//   node selftest/report_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'report-test-'));
require('./cleanup.js')(dl);   // deleted when the test ends, pass or fail (no leftovers)
const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'install.js'), '--report'], { encoding: 'utf8', env: { ...process.env, MIRROR_DOWNLOADS: dl, NO_COLOR: '1' }, timeout: 120000 });
const zipFile = fs.readdirSync(dl).find((f) => f.endsWith('.zip'));
check('saves one zip in Downloads and says where', r.status === 0 && zipFile && /Report saved/.test(r.stdout), r.stdout + r.stderr);
// Read the zip back (central directory -> each deflated entry).
const files = {};
if (zipFile) {
  const buf = fs.readFileSync(path.join(dl, zipFile));
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(end + 16); const n = buf.readUInt16LE(end + 10);
  for (let i = 0; i < n; i++) {
    const nameLen = buf.readUInt16LE(p + 28); const extra = buf.readUInt16LE(p + 30); const comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42); const size = buf.readUInt32LE(p + 20); const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lName = buf.readUInt16LE(local + 26); const lExtra = buf.readUInt16LE(local + 28);
    files[name] = zlib.inflateRawSync(buf.slice(local + 30 + lName + lExtra, local + 30 + lName + lExtra + size)).toString('utf8');
    p += 46 + nameLen + extra + comment;
  }
}
check('holds about, check, settings and the logs', ['about.txt', 'check.txt', 'settings.json', 'log.txt', 'features.log'].every((f) => f in files), Object.keys(files).join(', '));
check('about.txt names the system and versions', /system: .+\nnode: v\d+/.test(files['about.txt'] || ''));
const all = Object.values(files).join('\n');
const user = os.userInfo().username;
check('no user name in paths', !all.includes(`\\${user}\\`) && !all.includes(`/${user}/`));
let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'settings.json'), 'utf8')); } catch {}
check('the phone topic and web hook address are not in it', (!cfg.ntfy || !all.includes(cfg.ntfy)) && (!cfg.webhookUrl || !all.includes(cfg.webhookUrl)));
check('no keys or tokens', !/sk-ant-[A-Za-z0-9_-]{10}|gh[pousr]_[A-Za-z0-9]{10}|[?&]t=[0-9a-f]{16}/.test(all));
try { fs.rmSync(dl, { recursive: true, force: true }); } catch {}
console.log(`report: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
