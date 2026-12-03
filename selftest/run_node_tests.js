// Runs every plain Node test (any system): npm test, or node selftest/run_node_tests.js
// The Windows window player has its own full run: selftest\rig\run_all.ps1.
// No leftovers (2026-11-08): after each test, any new folder in Temp and any
// program still running from it (a server, a headless Chrome, a tunnel
// stand-in) is ended and deleted, and counted as a failure of that test.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { remove } = require('./cleanup.js');

// Players started by tests show no first-run tour and no sample chat (welcome_test turns them on).
process.env.MIRROR_TEST_QUIET = '1';
const tests = ['mirror_test.js', 'permission_hook_test.js', 'hook_wait_test.js', 'usage_scan_test.js', 'install_test.js', 'setup_test.js', 'welcome_test.js', 'welcome_terminal_test.js', 'plain_test.js', 'palette_test.js', 'help_test.js', 'extension_test.js', 'mirror_web_test.js', 'smart_test.js', 'pdf_printer_test.js', 'scanner_single_test.js', 'limits_test.js', 'failure_test.js', 'autocontinue_test.js', 'codex_test.js', 'qr_test.js', 'lan_test.js', 'extra_roots_test.js', 'wsl_test.js', 'jump_test.js', 'changes_test.js', 'checkpoints_test.js', 'notify_test.js', 'outbox_test.js', 'caps_test.js', 'report_test.js', 'update_test.js', 'web_visual.js', 'phone_web_test.js', 'phone_wifi_test.js', 'tunnel_test.js', 'remote_test.js', 'push_test.js', 'phone_push_test.js', 'apk_phone_test.js', 'apk_remember_test.js', 'apk_autoconnect_test.js', 'apk_widget_test.js', 'phone_speed_test.js', 'computers_test.js', 'groups_test.js', 'lan_follow_test.js', 'chat_delete_test.js', 'past_chats_test.js', 'speech_test.js', 'button_speed_test.js', 'i18n_check.js', 'terminal_lang_test.js', 'catalog_test.js', 'browsers_test.js', 'parity_test.js', 'terminal_parity_test.js', 'games_test.js', 'games_speed_test.js', 'phone_games_test.js', 'app_games_test.js'];
const only = process.argv.slice(2).filter((a) => a.endsWith('.js'));
const tmp = os.tmpdir();
const here = __dirname;

// Programs whose command line names one of these folders, or a test stand-in of this folder.
function programs() {
  if (process.platform === 'win32') {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.CommandLine)" }'], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
    return String(r.stdout || '').split(/\r?\n/).map((l) => { const i = l.indexOf('\t'); return { pid: Number(l.slice(0, i)), cmd: l.slice(i + 1) }; }).filter((p) => p.pid && p.cmd);
  }
  const r = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', timeout: 10000, maxBuffer: 32 * 1024 * 1024 });
  return String(r.stdout || '').split('\n').map((l) => { const m = /^\s*(\d+)\s+(.*)$/.exec(l); return m ? { pid: Number(m[1]), cmd: m[2] } : null; }).filter(Boolean);
}
const tempFolders = () => new Set(fs.readdirSync(tmp, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
const strays = (folders) => programs().filter((p) => p.pid !== process.pid && (
  [...folders].some((f) => p.cmd.toLowerCase().includes(path.join(tmp, f).toLowerCase())) ||
  (/tunnel_standin\.js/.test(p.cmd) && p.cmd.toLowerCase().includes(here.toLowerCase()))));
const endProgram = (pid) => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); else process.kill(pid, 'SIGKILL'); } catch {} };
// Folders the tests (and the player parts they run) make: other programs' Temp folders are not judged.
const ours = /^(apk-|auto-test-|caps-test-|catalog-|changes-test-|codex-test-|mirror-|extra-roots-|failure-test-|hook-wait-|jump-test-|lan-test-|limits-test-|notify-test-|outbox-test-|parity-|perm-hook-|phone-|push-test-|remote-test-|report-test-|scanner-single-|smart-test-|term-|tunnel-test-|usage-scan-|web-visual-|window-shot-|wsl-test-|mini_player_|mp_)/;
// Folders that are results on purpose (pictures to look at), kept between runs.
const phoneFolder = /^(apk-|app-games-|computers-test-|phone-)/;
const keep = /^(web_visual|phone_web|phone_wifi|phone_push|remote_test|usage_shots|apk_phone|claude)$/;

// The phone's port links (adb reverse / forward) a test made and did not remove.
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe')].find((p) => fs.existsSync(p)) || '';
const adbLinks = () => {
  if (!adb) return new Set();
  const lines = (args) => String(spawnSync(adb, args, { encoding: 'utf8', timeout: 10000, windowsHide: true }).stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return new Set([...lines(['reverse', '--list']).map((l) => 'reverse ' + l.split(/\s+/).slice(-2).join(' ')), ...lines(['forward', '--list']).map((l) => 'forward ' + l.split(/\s+/).slice(-2).join(' '))]);
};
const dropLink = (l) => { const [kind, local] = l.split(' '); spawnSync(adb, [kind, '--remove', local], { timeout: 10000, windowsHide: true }); };

const phoneLocks = require('./phone_restore.js');
let bad = 0;
const started = Date.now();
for (const t of (only.length ? only : tests)) {
  // A phone test: the phone is ours for the whole test and its clean-up (other sessions' phone
  // tests wait; before, two runners cleaned away each other's phone links and test players).
  const phoneTest = !!adb && /^(apk_|phone_|app_games|computers_test)/.test(t);
  if (phoneTest) phoneLocks.phoneLock();
  // adb must answer: it hung three times on 2026-11-16 (every later phone test then failed for
  // nothing). Not answering within 10 s = its server is restarted, said in the log.
  if (phoneTest) {
    const alive = () => /\tdevice\b/.test(String(spawnSync(adb, ['devices'], { encoding: 'utf8', timeout: 10000, windowsHide: true }).stdout || ''));
    if (!alive()) {
      console.log(`      adb did not answer before ${t}: restarted`);
      if (process.platform === 'win32') spawnSync('taskkill', ['/IM', 'adb.exe', '/F'], { windowsHide: true }); else spawnSync(adb, ['kill-server'], { timeout: 10000 });
      spawnSync(adb, ['start-server'], { timeout: 20000, windowsHide: true });
      for (let i = 0; i < 10 && !alive(); i++) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},1500)']);
    }
  }
  const before = tempFolders();
  const linksBefore = phoneTest ? adbLinks() : new Set();
  // The long ones (every width x view x button, real phone runs) get 15 minutes, the rest 5.
  const long = /^(parity_test|phone_|apk_|remote_test|web_visual|button_speed_test|smart_test|palette_test)/.test(t);   // button speed: slow buttons get extra tries; smart: PDFs and git snapshots; palette: a PowerShell run
  const r = spawnSync(process.execPath, [path.join(here, t)], { encoding: 'utf8', timeout: long ? 900000 : 300000, env: { ...process.env, NO_COLOR: '', MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_UPDATE_CHECK: '1', MIRROR_PHONE_LOCK_OWNER: String(process.pid) } });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n');
  for (const line of out) if (/^(FAIL|SKIP)/.test(line)) console.log(`  ${line}`);
  // A test that ran out of time says so first (its last lines are only check names, not a summary).
  const tooLong = r.error && r.error.code === 'ETIMEDOUT' ? `(stopped: took longer than ${long ? 15 : 5} minutes) ` : '';
  let summary = tooLong + (out.slice().reverse().find((l) => /^\S.*(checks?,|passed|failed)/.test(l) && !/^(ok|FAIL|PASS|NOTE)\s/.test(l)) || (tooLong ? '' : '(no summary)'));
  // Leftovers of this test: new folders in Temp, programs still running from them.
  // A phone test's folders are judged only after a phone test (it holds the phone lock): a test without
  // the phone took a phone test's folder and player beside it for its own leftovers (2026-11-15).
  const added = [...tempFolders()].filter((f) => !before.has(f) && !keep.test(f) && ours.test(f) && phoneFolder.test(f) === phoneTest);
  const running = strays(added);
  for (const p of running) endProgram(p.pid);
  const stuck = added.filter((f) => !remove(path.join(tmp, f)));
  // Only a phone test (it holds the phone lock) makes phone links; a test without the phone must not
  // take away the links of a phone test running beside it (2026-11-15: it broke one that way).
  const newLinks = phoneTest ? [...adbLinks()].filter((l) => !linksBefore.has(l)) : [];
  for (const l of newLinks) dropLink(l);
  const left = [...running.map((p) => `program ${p.pid} (${p.cmd.slice(0, 90)})`), ...added.map((f) => `folder ${f}${stuck.includes(f) ? ' (could not be deleted)' : ''}`), ...newLinks.map((l) => `phone link ${l}`)];
  // A phone app test must leave the app on the person's REAL player (2026-11-15: a failed
  // reconnect only printed NOTE, and the app sat on a test server's 127.0.0.1 for hours).
  if (phoneTest) {
    const back = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(here, 'phone_restore.js'))}).restore(${JSON.stringify(adb)}).then((r) => { console.log(r.how); process.exit(r.ok || /not installed/.test(r.how) ? 0 : 1); })`], { encoding: 'utf8', timeout: 180000, windowsHide: true, env: { ...process.env, MIRROR_PHONE_LOCK_OWNER: String(process.pid) } });
    if (back.status !== 0) left.push(`the phone app not connected to your real player (${String(back.stdout || back.stderr || 'no answer').trim().slice(0, 160)})`);
  }
  if (phoneTest) phoneLocks.phoneUnlock();
  if (left.length) { console.log(`  FAIL  ${t} left behind: ${left.join('; ')}`); summary += `  + left ${left.length} thing(s) behind (now cleaned)`; }
  const ok = r.status === 0 && !left.length;
  // The whole output of a failed test is kept (selftest/logs, git-ignored) so it can be read afterwards.
  if (!ok) { try { const dir = path.join(here, 'logs'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${t.replace(/\.js$/, '')}-${new Date().toISOString().replace(/[:.]/g, '-')}.log`), `${r.stdout || ''}\n--- stderr ---\n${r.stderr || ''}`); summary += '  (output kept in selftest/logs)'; } catch {} }
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${t.padEnd(26)} ${summary.trim()}`);
  if (!ok) bad++;
}
console.log(bad ? `\n${bad} test file(s) failed.` : `\nAll ${(only.length ? only : tests).length} test files passed in ${Math.round((Date.now() - started) / 1000)} s, nothing left behind.`);
process.exit(bad ? 1 : 0);
