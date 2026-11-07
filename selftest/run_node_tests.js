// Runs every plain Node test (any system): npm test, or node selftest/run_node_tests.js
// The Windows window player has its own full run: selftest\rig\run_all.ps1.
const path = require('path');
const { spawnSync } = require('child_process');

const tests = ['mirror_test.js', 'permission_hook_test.js', 'hook_wait_test.js', 'usage_scan_test.js', 'install_test.js', 'extension_test.js', 'mirror_web_test.js', 'smart_test.js', 'scanner_single_test.js', 'limits_test.js', 'failure_test.js', 'autocontinue_test.js', 'codex_test.js', 'qr_test.js', 'lan_test.js', 'extra_roots_test.js', 'wsl_test.js', 'jump_test.js', 'changes_test.js', 'notify_test.js', 'outbox_test.js', 'caps_test.js', 'report_test.js', 'web_visual.js', 'phone_web_test.js', 'phone_wifi_test.js', 'tunnel_test.js', 'remote_test.js', 'push_test.js', 'phone_push_test.js', 'apk_phone_test.js','i18n_check.js', 'terminal_lang_test.js'];
let bad = 0;
const started = Date.now();
for (const t of tests) {
  const r = spawnSync(process.execPath, [path.join(__dirname, t)], { encoding: 'utf8', timeout: 300000, env: { ...process.env, NO_COLOR: '', MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_UPDATE_CHECK: '1' } });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n');
  for (const line of out) if (/^(FAIL|SKIP)/.test(line)) console.log(`  ${line}`);
  const summary = out.reverse().find((l) => /checks?,|passed|failed/.test(l)) || '(no summary)';
  console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'}  ${t.padEnd(26)} ${summary.trim()}`);
  if (r.status !== 0) bad++;
}
console.log(bad ? `\n${bad} test file(s) failed.` : `\nAll ${tests.length} test files passed in ${Math.round((Date.now() - started) / 1000)} s.`);
process.exit(bad ? 1 : 0);
