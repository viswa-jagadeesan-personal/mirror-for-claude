// The PDF printer (pdf_printer.js): one headless browser kept for a few minutes prints our own
// pages to PDF; later prints are fast; it ends when idle and on stop(); nothing is left running.
//   node selftest/pdf_printer_test.js        (skips when no Chrome or Edge is installed)
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.MIRROR_PRINTER_IDLE_MS = '2000';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-printer-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!require('../smart.js').findBrowser() || typeof WebSocket !== 'function') { console.log('pdf printer: no Chrome / Edge (or Node < 22) here, skipped'); return; }
  const P = require('../pdf_printer.js');
  const html = path.join(work, 'page.html');
  fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><h1>Printer test</h1><p>' + 'Some words. '.repeat(800) + '</p>');
  P.warm({ bridge: work });
  const times = [];
  for (let i = 0; i < 3; i++) {
    const out = path.join(work, `out${i}.pdf`); const t = Date.now();
    await P.print(html, out, { bridge: work });
    times.push(Date.now() - t);
    check(`print ${i + 1}: a real PDF`, fs.readFileSync(out).subarray(0, 5).toString() === '%PDF-' && fs.statSync(out).size > 1000, fs.statSync(out).size);
  }
  check(`prints after the first are quick (${times.join(', ')} ms; under 1000)`, times.slice(1).every((x) => x < 1000), times.join(', '));
  const both = await Promise.all([P.print(html, path.join(work, 'a.pdf'), { bridge: work }), P.print(html, path.join(work, 'b.pdf'), { bridge: work })]);
  check('two prints at once both arrive (one after the other)', both.every((f) => fs.existsSync(f)));
  const pid = P.pid();
  check('one browser kept running between prints', pid && alive(pid) && P.running(), pid);
  await sleep(4500);
  check('the browser ends by itself when idle', !alive(pid) && !P.running(), pid);
  await P.print(html, path.join(work, 'again.pdf'), { bridge: work });
  const pid2 = P.pid();
  check('it starts again when needed', fs.existsSync(path.join(work, 'again.pdf')) && pid2 && pid2 !== pid);
  P.stop(); await sleep(2500);
  check('stop() ends it', !alive(pid2));
  // Stopped while it is still starting: the browser that comes up is ended at once.
  P.warm({ bridge: work }); P.stop(); await sleep(4000);
  const left = process.platform === 'win32'
    ? require('child_process').spawnSync('powershell.exe', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like ('*${path.basename(work).slice(0, 4)}' + '${path.basename(work).slice(4)}*') -and $_.ProcessId -ne ${process.pid} }).Count`], { encoding: 'utf8', windowsHide: true }).stdout.trim()
    : require('child_process').spawnSync('sh', ['-c', `ps -eo args | grep -c '[${path.basename(work)[0]}]${path.basename(work).slice(1)}'`], { encoding: 'utf8' }).stdout.trim();
  check('stopped while starting: nothing is left running', !P.running() && !P.pid() && Number(left) === 0, left);
})().catch((e) => { fails++; console.log('FAIL  ' + e.stack); }).finally(() => {
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 }); } catch {}
  console.log(`pdf printer: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 200);
});
