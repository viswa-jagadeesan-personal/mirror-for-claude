// Tests for install.js on a made-up Claude folder and a made-up editor, so
// the real settings and editors are never touched. Any system.
//   node selftest/install_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const installer = path.join(root, 'install.js');
const addon = JSON.parse(fs.readFileSync(path.join(root, 'vscode_button', 'package.json'), 'utf8'));
let failed = 0; let count = 0;
function check(name, ok, detail) { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  -> ${String(detail).slice(0, 300)}`}`); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-install-'));

require('./cleanup.js')(tmp);   // deleted when the test ends, pass or fail (no leftovers)
const config = path.join(tmp, 'claude');
const extDir = path.join(tmp, 'editor', 'extensions');
fs.mkdirSync(path.dirname(extDir), { recursive: true });
fs.mkdirSync(path.join(config, 'projects'), { recursive: true });
const settingsFile = path.join(config, 'settings.json');
// A made-up home too: the real ~/.claude (its player note) must not decide what a test uninstall does.
const home = path.join(tmp, 'home'); fs.mkdirSync(home, { recursive: true });
const env = { ...process.env, NO_COLOR: '1', MIRROR_EDITORS: `Test Editor==${extDir}`, HOME: home, USERPROFILE: home };
delete env.CLAUDE_CONFIG_DIR;
const run = (...a) => spawnSync(process.execPath, [installer, '--config', config, ...a], { encoding: 'utf8', env, timeout: 60000 });
const read = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
const backups = () => fs.readdirSync(config).filter((n) => n.startsWith('settings.json.mirror-backup-'));
const commands = (s) => Object.values(s.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));
const slash = (p) => p.replace(/\\/g, '/');

try {
  // ---- a settings file with the user's own things and an OLD copy's hooks
  const before = {
    model: 'opus', permissions: { allow: ['Bash(ls)'] },
    hooks: {
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node "/somewhere/else/reminder.js"', timeout: 10 }] }],
      PermissionRequest: [
        { matcher: 'AskUserQuestion', hooks: [{ type: 'command', command: 'node "/old/place/mini_player/question_hook.js"', timeout: 3600 }] },
        { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "/mine/bash_guard.js"' }, { type: 'command', command: 'node "/old/place/mini_player/permission_hook.js"' }] },
      ],
    },
  };
  fs.writeFileSync(settingsFile, JSON.stringify(before, null, 2));

  // ---- dry run writes nothing
  let r = run('--dry-run');
  check('dry run exits 0', r.status === 0, r.stderr);
  check('dry run leaves settings as they were', JSON.stringify(read()) === JSON.stringify(before));
  check('dry run makes no note and no backup', !fs.existsSync(path.join(config, 'mirror-for-claude.json')) && backups().length === 0);

  // ---- install
  r = run();
  check('install exits 0', r.status === 0, r.stderr + r.stdout);
  const s = read();
  const cmds = commands(s);
  for (const f of ['question_hook.js', 'permission_hook.js', 'compact_hook.js']) {
    const mine = cmds.filter((c) => c.includes(f));
    check(`${f}: exactly one hook`, mine.length === 1, mine);
    check(`${f}: points at this folder`, mine[0] && mine[0].includes(slash(path.join(root, f))), mine[0]);
  }
  check('old copy\'s hooks are gone', !cmds.some((c) => c.includes('/old/place/')), cmds);
  check('user\'s own hooks kept', cmds.includes('node "/somewhere/else/reminder.js"') && cmds.includes('node "/mine/bash_guard.js"'), cmds);
  check('user\'s Bash group kept with its own hook only', s.hooks.PermissionRequest.some((g) => g.matcher === 'Bash' && g.hooks.length === 1));
  check('other settings kept', s.model === 'opus' && s.permissions.allow[0] === 'Bash(ls)');
  const q = s.hooks.PermissionRequest.find((g) => g.hooks.some((h) => h.command.includes('question_hook.js')));
  const p = s.hooks.PermissionRequest.find((g) => g.hooks.some((h) => h.command.includes('permission_hook.js')));
  check('question hook matcher is AskUserQuestion, timeout 3600', q && q.matcher === 'AskUserQuestion' && q.hooks[0].timeout === 3600);
  check('permission hook matcher is *', p && p.matcher === '*');
  check('compact hook under PreCompact', (s.hooks.PreCompact || []).some((g) => g.hooks.some((h) => h.command.includes('compact_hook.js'))));
  check('one backup of the old settings', backups().length === 1 && JSON.stringify(JSON.parse(fs.readFileSync(path.join(config, backups()[0]), 'utf8'))) === JSON.stringify(before));
  const note = JSON.parse(fs.readFileSync(path.join(config, 'mirror-for-claude.json'), 'utf8'));
  check('folder note points here', path.resolve(note.folder) === path.resolve(root) && fs.existsSync(note.node), note);
  const copied = path.join(extDir, `local.claude-mini-player-${addon.version}`);
  check('add-on copied into the editor', fs.existsSync(path.join(copied, 'extension.js')) && fs.existsSync(path.join(copied, 'package.json')) && fs.existsSync(path.join(copied, 'keys_windows.ps1')));

  // ---- the .vsix is a real zip with the right files
  const vsix = path.join(root, 'dist', `claude-mini-player-${addon.version}.vsix`);
  check('vsix built', fs.existsSync(vsix));
  const buf = fs.readFileSync(vsix);
  const names = []; let ok = true;
  for (let i = 0; i + 30 < buf.length && buf.readUInt32LE(i) === 0x04034b50;) {
    const size = buf.readUInt32LE(i + 18); const real = buf.readUInt32LE(i + 22); const nameLen = buf.readUInt16LE(i + 26);
    const name = buf.slice(i + 30, i + 30 + nameLen).toString(); names.push(name);
    const data = zlib.inflateRawSync(buf.slice(i + 30 + nameLen, i + 30 + nameLen + size));
    if (data.length !== real) ok = false;
    if (name === 'extension/package.json' && JSON.parse(data.toString()).version !== addon.version) ok = false;
    i += 30 + nameLen + size;
  }
  check('vsix entries unpack to their sizes', ok);
  check('vsix holds manifest, content types and the add-on', ['[Content_Types].xml', 'extension.vsixmanifest', 'extension/package.json', 'extension/extension.js', 'extension/keys_windows.ps1'].every((n) => names.includes(n)), names);
  if (process.platform === 'win32' || spawnSync('which', ['unzip']).status === 0) {
    // Windows' own tar.exe by full path: Git Bash's GNU tar comes first in PATH there and reads "C:" as a host
    const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const list = process.platform === 'win32' ? spawnSync(winTar, ['-tf', vsix], { encoding: 'utf8' }) : spawnSync('unzip', ['-l', vsix], { encoding: 'utf8' });
    check('the system\'s own unzip tool reads the vsix', list.status === 0 && list.stdout.includes('extension/extension.js'), list.stderr);
  }

  // ---- running again changes nothing
  r = run();
  check('second install exits 0', r.status === 0, r.stderr);
  check('second install says up to date', /already up to date/.test(r.stdout), r.stdout);
  check('second install makes no new backup', backups().length === 1, backups());
  check('still exactly one hook each', ['question_hook.js', 'permission_hook.js', 'compact_hook.js'].every((f) => commands(read()).filter((c) => c.includes(f)).length === 1));

  // ---- check
  r = run('--check');
  check('check passes after install', r.status === 0, r.stdout);
  check('check ran every hook', (r.stdout.match(/runs and stays quiet/g) || []).length === 6, r.stdout);
  const broken = read(); broken.hooks.PreCompact = []; fs.writeFileSync(settingsFile, JSON.stringify(broken));
  r = run('--check');
  check('check fails when a hook is missing', r.status === 1 && /compact_hook\.js missing/.test(r.stdout), r.stdout);
  check('check names the fix', /fix: node install\.js/.test(r.stdout));
  run();
  // A clean run of the hooks is kept (bridge/hook_check.json) for these very files; any change runs them again.
  const memo = path.join(root, 'bridge', 'hook_check.json');
  const memoWas = fs.existsSync(memo) ? fs.readFileSync(memo) : null;
  try {
    try { fs.unlinkSync(memo); } catch {}
    r = run('--check');
    const kept = JSON.parse(fs.readFileSync(memo, 'utf8'));
    check('check keeps a clean hook run', r.status === 0 && kept.ran.length === 6 && kept.key, r.stdout);
    kept.ran[1] = { status: 1, stdout: '', stderr: 'made-up failure' }; fs.writeFileSync(memo, JSON.stringify(kept));
    r = run('--check');
    check('check uses the kept run while nothing changed (no new hook runs)', r.status === 1 && /made-up failure/.test(r.stdout), r.stdout);
    kept.key = 'files of an older version'; fs.writeFileSync(memo, JSON.stringify(kept));
    r = run('--check');
    check('check runs the hooks again once a file changed', r.status === 0 && (r.stdout.match(/runs and stays quiet/g) || []).length === 6 && !/made-up failure/.test(r.stdout), r.stdout);
  } finally { if (memoWas) fs.writeFileSync(memo, memoWas); else try { fs.unlinkSync(memo); } catch {} }

  // ---- a broken settings file is never overwritten
  const good = fs.readFileSync(settingsFile, 'utf8');
  fs.writeFileSync(settingsFile, '{ "model": "opus", ');
  r = run();
  check('broken settings: install refuses (exit 1)', r.status === 1 && /not valid JSON/.test(r.stderr), r.stderr);
  check('broken settings: file left untouched', fs.readFileSync(settingsFile, 'utf8') === '{ "model": "opus", ');
  fs.writeFileSync(settingsFile, good);

  // ---- no settings file at all
  const config2 = path.join(tmp, 'claude2');
  r = spawnSync(process.execPath, [installer, '--config', config2, '--no-addon'], { encoding: 'utf8', env, timeout: 60000 });
  check('no settings file: install creates one', r.status === 0 && commands(JSON.parse(fs.readFileSync(path.join(config2, 'settings.json'), 'utf8'))).length === 6, r.stderr);

  // ---- CLAUDE_CONFIG_DIR is honoured
  const config3 = path.join(tmp, 'claude3');
  r = spawnSync(process.execPath, [installer, '--no-addon'], { encoding: 'utf8', env: { ...env, CLAUDE_CONFIG_DIR: config3 }, timeout: 60000 });
  check('CLAUDE_CONFIG_DIR is used', r.status === 0 && fs.existsSync(path.join(config3, 'settings.json')), r.stderr);

  // ---- uninstall
  r = run('--uninstall');
  check('uninstall exits 0', r.status === 0, r.stderr);
  const after = read();
  check('uninstall removes all player hooks', !commands(after).some((c) => /question_hook|permission_hook|compact_hook/.test(c)), commands(after));
  check('uninstall keeps the user\'s hooks', commands(after).includes('node "/mine/bash_guard.js"') && commands(after).includes('node "/somewhere/else/reminder.js"'));
  check('uninstall drops empty hook lists', !after.hooks.PreCompact);
  check('uninstall removes the note and the add-on', !fs.existsSync(path.join(config, 'mirror-for-claude.json')) && !fs.existsSync(copied));
  r = run('--uninstall');
  check('second uninstall is harmless', r.status === 0 && /no player hooks/.test(r.stdout), r.stdout);

  // ---- the add-on serves every Claude folder: a second setup taken out leaves it while another still uses it
  const mainNote = path.join(home, '.claude', 'mirror-for-claude.json');
  fs.mkdirSync(path.dirname(mainNote), { recursive: true }); fs.writeFileSync(mainNote, '{}');
  run(); r = run('--uninstall');
  check('uninstall of a second setup leaves the add-on while ~/.claude still has the player', r.status === 0 && fs.existsSync(copied) && /add-on left in place/.test(r.stdout), r.stdout);
  r = run('--uninstall', '--addon');
  check('--addon removes it anyway', r.status === 0 && !fs.existsSync(copied), r.stdout);
  fs.unlinkSync(mainNote);
  // The user's own setup lives in CLAUDE_CONFIG_DIR (no ~/.claude setup): its uninstall removes the add-on.
  const own = { ...env, CLAUDE_CONFIG_DIR: config };
  spawnSync(process.execPath, [installer], { encoding: 'utf8', env: own, timeout: 60000 });
  check('install through CLAUDE_CONFIG_DIR copies the add-on', fs.existsSync(copied));
  r = spawnSync(process.execPath, [installer, '--uninstall'], { encoding: 'utf8', env: own, timeout: 60000 });
  check('uninstall of your own CLAUDE_CONFIG_DIR setup removes the add-on too', r.status === 0 && !fs.existsSync(copied) && !fs.existsSync(path.join(config, 'mirror-for-claude.json')), r.stdout);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`install : ${count} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
