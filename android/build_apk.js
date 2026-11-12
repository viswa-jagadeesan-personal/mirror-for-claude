#!/usr/bin/env node
// Builds Mirror for Claude (the Android app) with the Android SDK's own tools and a
// JDK; no Gradle, no Android Studio, no Google services.
//   node android/build_apk.js [--install] [--version 1.2.0]
// Needs: Android SDK (ANDROID_HOME / ANDROID_SDK_ROOT / %LOCALAPPDATA%\Android\Sdk
// / ~/Library/Android/sdk / ~/Android/Sdk) with build-tools and a platform >= 34,
// and a JDK 17+ (JAVA_HOME, or java on PATH, or Android Studio's jbr).
// Output: dist/mirror-for-claude-<version>.apk, signed with a key made once and kept
// OUTSIDE the project (<home>/.mirror-for-claude/claude-remote.jks + .pass).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const appIcon = require('../app_icon.js');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const here = __dirname; const root = path.join(here, '..');
const version = opt('--version', '1.4.0');
const code = version.split('.').reduce((a, v) => a * 100 + Number(v || 0), 0);
const win = process.platform === 'win32';
const say = (s) => console.log(s);
const fail = (s, n = 1) => { console.error('BUILD FAILED: ' + s); process.exit(n); };
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

// ---------------------------------------------------------------- tools
const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, win && path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'), path.join(os.homedir(), 'Library', 'Android', 'sdk'), path.join(os.homedir(), 'Android', 'Sdk')].find((p) => p && exists(path.join(p, 'build-tools')));
if (!sdk) fail('Android SDK not found (set ANDROID_HOME).');
const newest = (dir, re) => fs.readdirSync(dir).filter((d) => re.test(d)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
const bt = path.join(sdk, 'build-tools', newest(path.join(sdk, 'build-tools'), /^\d/) || '');
const plat = newest(path.join(sdk, 'platforms'), /^android-(3[4-9]|[4-9]\d)$/);
if (!plat) fail('Android platform 34 or newer not found in the SDK (sdkmanager "platforms;android-35").');
const androidJar = path.join(sdk, 'platforms', plat, 'android.jar');
function vscodeJdks() {
  const found = [];
  for (const base of ['.vscode', '.vscode-insiders', '.cursor', '.windsurf'].map((d) => path.join(os.homedir(), d, 'extensions')).filter(exists)) {
    for (const ext of fs.readdirSync(base).filter((x) => /^redhat\.java-/.test(x)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
      const jre = path.join(base, ext, 'jre');
      if (exists(jre)) for (const v of fs.readdirSync(jre)) found.push(path.join(jre, v));
    }
  }
  return found;
}
const exe = (n) => path.join(bt, n +(win ? (/^(d8|apksigner)$/.test(n) ? '.bat' : '.exe') : ''));
const jdkHome = [process.env.JAVA_HOME, ...(win ? [path.join(process.env.LOCALAPPDATA || '', 'mirror-build')].filter(exists).flatMap((d) => fs.readdirSync(d).filter((x) => /^jdk/i.test(x)).map((x) => path.join(d, x))) : []),
  win && path.join(process.env.ProgramFiles || '', 'Android', 'Android Studio', 'jbr'), '/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/opt/android-studio/jbr',
  // VS Code's Java add-on (redhat.java) brings a full JDK with javac: used when nothing else is there.
  ...vscodeJdks()]
  .find((p) => p && exists(path.join(p, 'bin', win ? 'javac.exe' : 'javac')));
const jbin = (n) => jdkHome ? path.join(jdkHome, 'bin', n + (win ? '.exe' : '')) : n;
const javaOk = spawnSync(jbin('javac'), ['-version'], { encoding: 'utf8', windowsHide: true });
if (javaOk.status !== 0) fail('No JDK found. Install a JDK 17 or newer (for example Eclipse Temurin from adoptium.net) and set JAVA_HOME, then run this again.', 2);
const env = { ...process.env, ...(jdkHome ? { JAVA_HOME: jdkHome, PATH: path.join(jdkHome, 'bin') + path.delimiter + process.env.PATH } : {}) };
const run = (cmd, a, what, cwd) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', windowsHide: true, env, cwd, shell: win && /\.bat$/i.test(cmd), maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`${what}:\n${(r.stdout || '') + (r.stderr || '') || (r.error && r.error.message)}`);
  return r;
};
say(`SDK ${sdk}\nbuild-tools ${path.basename(bt)}, ${plat}, JDK ${(javaOk.stdout || javaOk.stderr).trim()}`);

// ---------------------------------------------------------------- build
const out = path.join(root, 'dist', 'android-build');
fs.rmSync(out, { recursive: true, force: true });
for (const d of ['res', 'gen', 'classes', 'dex']) fs.mkdirSync(path.join(out, d), { recursive: true });
fs.cpSync(path.join(here, 'res'), path.join(out, 'res'), { recursive: true });
// launcher icons from the player's own icon (app_icon.js)
for (const [dir, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  fs.mkdirSync(path.join(out, 'res', `mipmap-${dir}`), { recursive: true });
  fs.writeFileSync(path.join(out, 'res', `mipmap-${dir}`, 'ic_launcher.png'), appIcon.png(size));
  // status bar / notification icon: the white spark (Android uses its shape only)
  fs.mkdirSync(path.join(out, 'res', `drawable-${dir}`), { recursive: true });
  fs.writeFileSync(path.join(out, 'res', `drawable-${dir}`, 'ic_stat.png'), appIcon.maskPng(size / 2));
}
// the app's own alert sound (chime.js), so alerts ring even with the phone's tone set to None
fs.mkdirSync(path.join(out, 'res', 'raw'), { recursive: true });
fs.writeFileSync(path.join(out, 'res', 'raw', 'claude_chime.wav'), require('./chime').wav());
run(exe('aapt2'), ['compile', '--dir', path.join(out, 'res'), '-o', path.join(out, 'res.zip')], 'aapt2 compile');
const unsigned = path.join(out, 'app-unsigned.apk');
run(exe('aapt2'), ['link', '-I', androidJar, '--manifest', path.join(here, 'AndroidManifest.xml'), '-o', unsigned, path.join(out, 'res.zip'), '--java', path.join(out, 'gen'), '--min-sdk-version', '24', '--target-sdk-version', '35', '--version-code', String(code), '--version-name', version, '--auto-add-overlay'], 'aapt2 link');
const javaFiles = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.java')) javaFiles.push(p); } };
walk(path.join(here, 'src')); walk(path.join(out, 'gen'));
run(jbin('javac'), ['--release', '11', '-encoding', 'UTF-8', '-Xlint:-options', '-classpath', androidJar, '-d', path.join(out, 'classes'), ...javaFiles], 'javac');
const classFiles = [];
const walkC = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walkC(p); else if (p.endsWith('.class')) classFiles.push(p); } };
walkC(path.join(out, 'classes'));
run(exe('d8'), ['--release', '--lib', androidJar, '--min-api', '24', '--output', path.join(out, 'dex'), ...classFiles], 'd8');
fs.copyFileSync(path.join(out, 'dex', 'classes.dex'), path.join(out, 'classes.dex'));
run(exe('aapt'), ['add', unsigned, 'classes.dex'], 'aapt add (classes.dex)', out);   // from out/: stored as "classes.dex"
const aligned = path.join(out, 'app-aligned.apk');
run(exe('zipalign'), ['-p', '-f', '4', unsigned, aligned], 'zipalign');

// ---------------------------------------------------------------- sign (key outside the project)
const keyDir = path.join(os.homedir(), '.mirror-for-claude'); fs.mkdirSync(keyDir, { recursive: true });
const ks = path.join(keyDir, 'claude-remote.jks'); const passFile = path.join(keyDir, 'claude-remote.pass');
if (!exists(ks)) {
  const pass = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(passFile, pass, { mode: 0o600 });
  run(jbin('keytool'), ['-genkeypair', '-keystore', ks, '-storepass', pass, '-keypass', pass, '-alias', 'claude-remote', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=Mirror for Claude, O=Mirror for Claude'], 'keytool (new signing key)');
  say(`new signing key: ${ks} (keep it: updates must be signed with the same key)`);
}
const pass = fs.readFileSync(passFile, 'utf8').trim();
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const apk = path.join(root, 'dist', `mirror-for-claude-${version}.apk`);
run(exe('apksigner'), ['sign', '--ks', ks, '--ks-pass', `pass:${pass}`, '--ks-key-alias', 'claude-remote', '--out', apk, aligned], 'apksigner sign');
run(exe('apksigner'), ['verify', '--verbose', apk], 'apksigner verify');
say(`APK ready: ${apk} (${Math.round(fs.statSync(apk).size / 1024)} KB)`);

if (args.includes('--install')) {
  const adb = path.join(sdk, 'platform-tools', win ? 'adb.exe' : 'adb');
  run(adb, ['install', '-r', apk], 'adb install');
  say('installed on the connected phone');
}
