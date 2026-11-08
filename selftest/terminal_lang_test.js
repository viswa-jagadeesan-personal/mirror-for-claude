// The terminal player (mirror.js) in every language: words translated, no
// line wider than the terminal in REAL columns (Japanese / Chinese letters
// take 2, Hindi vowel signs 0), the language chosen from --lang, the
// settings file, LANG or the system, and lang.js's column helpers.
// Made-up chats only.   node selftest/terminal_lang_test.js [--show]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const lang = require('../lang.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'term-lang-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(bridge, { recursive: true });
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); } };
const now = Date.now(); const at = (m) => new Date(now - m * 60000).toISOString();
const chat = (folder, name, lines, minAgo) => { const d = path.join(projects, folder); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, `${name}.jsonl`); fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n'); const t = new Date(now - minAgo * 60000); fs.utimesSync(f, t, t); return f; };
const user = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo\\site', entrypoint: 'cli', message: { role: 'user', content: text } });
const said = (text, m, stop = 'end_turn') => ({ type: 'assistant', timestamp: at(m), message: { stop_reason: stop, content: [{ type: 'text', text }] } });
const tool = (id, name, input, m) => ({ type: 'assistant', timestamp: at(m), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
chat('C--demo-site', 'busy', [user('日本語のタイトルで長いチャットの名前をここに書きます', 3), said('はい、確認します。これは長い返事で、端末の幅を超えないように折り返す必要があります。', 2, 'tool_use'), tool('t1', 'Bash', { command: 'npm test', description: 'テストを実行' }, 1)], 0.1);
chat('C--demo-api', 'hindi', [user('हिन्दी में एक लंबा शीर्षक जो काटा जाना चाहिए', 9), said('ठीक है, मैंने पूरा कर दिया।', 8)], 5);
chat('C--demo-web', 'english', [user('Fix the login page', 30), said('Fixed.', 29)], 29);
fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 42, resets_at: at(-2000) } }));
const settings = path.join(work, 'settings.json');
const env0 = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_WSL: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_SETTINGS: settings, LANG: '', LC_ALL: '', LC_MESSAGES: '' };
const run = (extra, env = {}, w = 100) => spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--width', String(w), '--height', '40', '--projects', projects, '--bridge', bridge, ...extra], { encoding: 'utf8', env: { ...env0, ...env } }).stdout;
const words = lang.words();
const codes = Object.keys(lang.LANGS).filter((c) => c === 'en' || words[c]);
check('every language of the browser page is there for the terminal too', codes.length === 9, codes.join(','));

// ---------------------------------------------------------------- the column helpers
check('cols: a Japanese letter takes 2 columns', lang.cols('日本') === 4);
check('cols: Hindi vowel signs take none', lang.cols('हिन्दी') === 3, lang.cols('हिन्दी'));
check('cols: colour codes take none', lang.cols('\x1b[38;2;1;2;3mab\x1b[39m') === 2);
check('cols: an emoji takes 2', lang.cols('😀') === 2);
check('cutCols never goes over', ['日本語のタイトルで長い', 'हिन्दी में एक लंबा शीर्षक', 'plain English text here'].every((s) => [5, 8, 11].every((n) => lang.cols(lang.cutCols(s, n)) <= n)));
check('cutCols does not split a letter in two (no half wide letter)', !/\uFFFD/.test(lang.cutCols('日本語日本語', 6)) && lang.cutCols('日本語日本語', 6) === '日...');
check('wrapCols: Japanese without spaces is split by width', lang.wrapCols('あいうえおかきくけこ', 8, 9).every((l) => lang.cols(l) <= 8) && lang.wrapCols('あいうえおかきくけこ', 8, 9).join('') === 'あいうえおかきくけこ');

// ---------------------------------------------------------------- choosing the language
const head = (out) => (out || '').split('\n')[0];
check('--lang de gives German', /Beenden|beenden/.test(run(['--lang', 'de'])), head(run(['--lang', 'de'])));
fs.writeFileSync(settings, JSON.stringify({ language: 'fr' }));
check('settings.json "language": "fr" gives French', run([]) !== run([], { MINI_PLAYER_SETTINGS: path.join(work, 'none.json') }) && /\bfr\b/.test(lang.choose({ setting: 'fr' })), head(run([])));
check('--lang wins over the setting', run(['--lang', 'es']) === run(['--lang', 'es'], { MINI_PLAYER_SETTINGS: path.join(work, 'none.json') }));
fs.writeFileSync(settings, JSON.stringify({ language: 'auto' }));
check('setting auto + LANG=ja_JP.UTF-8 gives Japanese', run([], { LANG: 'ja_JP.UTF-8' }) === run(['--lang', 'ja']));
check('LC_ALL wins over LANG', lang.choose({ env: { LC_ALL: 'pt_BR.UTF-8', LANG: 'de_DE' } }) === 'pt');
check('LANG=C falls back to the system language, not "C"', lang.choose({ env: { LANG: 'C' } }) === lang.choose({ env: {} }));
check('an unknown language (ko) falls back to English or the system, never breaks', ['en', lang.choose({ env: {} })].includes(lang.choose({ setting: 'ko', env: { LANG: 'ko_KR' } })));
check('zh-TW / zh_CN pick Chinese', lang.choose({ arg: 'zh-TW' }) === 'zh' && lang.choose({ env: { LANG: 'zh_CN.UTF-8' } }) === 'zh');
check('{name} parts are filled in', lang.translator('de')('{n} busy', { n: 3 }).includes('3') && lang.translator('en')('Answered: {x}', { x: 'Yes' }) === 'Answered: Yes');

// ---------------------------------------------------------------- every language, several widths
const english = run(['--lang', 'en']);
for (const c of codes) {
  for (const w of [100, 60, 40]) {
    const out = run(['--lang', c], {}, w);
    const lines = out.replace(/\n$/, '').split('\n');
    const wide = lines.filter((l) => lang.cols(l) > w);
    check(`${c} at ${w} columns: no line is wider than the terminal`, wide.length === 0, wide.map((l) => `[${lang.cols(l)}] ${l}`).join(' | '));
    if (process.argv.includes('--show') && w === 60) console.log(`---- ${c} ${w}\n${out}`);
  }
  if (c === 'en') continue;
  const out = run(['--lang', c]);
  const tab = words[c];
  const leftEnglish = ['Processing', 'Done', 'Idle', 'CHATS', 'Weekly (7 day)', 'q quit', 'terminal', 'busy'].filter((e) => out.includes(e) && tab[e] !== undefined && !tab[e].includes(e));
  check(`${c}: the fixed words are translated (no English tag, title row or key line left)`, leftEnglish.length === 0, leftEnglish.join(', ') + '\n' + out.split('\n').slice(0, 8).join('\n'));
  check(`${c}: the chats' own titles are kept as they are`, out.includes('Fix the login page') && /日本語のタイトル/.test(out));
  check(`${c}: differs from English`, out !== english);
}
// An Allow box and a question in German: their keys and words.
fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p1', session: 'busy', tool: 'Bash', input: { command: 'git push --force' }, words: 'Upload', canAlways: true, danger: ['force-pushes'], secrets: [] }));
const de = run(['--lang', 'de']);
check('de: the Allow box shows Erlauben / Ablehnen, and the risky line in German', de.includes(words.de['Allow']) && de.includes(words.de['Deny']) && de.includes(words.de['Careful - allow this?']), de.split('\n').slice(-6).join(' | '));
const ar = run(['--lang', 'ar'], {}, 40);
check('ar at 40 columns with the Allow box: no line too wide', ar.split('\n').every((l) => lang.cols(l) <= 40));
fs.unlinkSync(path.join(bridge, 'permission.json'));
// Every key the terminal uses exists in every language.
const src = fs.readFileSync(path.join(root, 'mirror.js'), 'utf8');
const used = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'"));
const tagKeys = ['Approval', 'Failed', 'Processing', 'Compacting', 'Done', 'Waiting', 'Idle'];
for (const c of codes.filter((x) => x !== 'en')) {
  const miss = [...new Set([...used, ...tagKeys])].filter((k) => !words[c][k]);
  check(`${c}: every word the terminal uses is in the word list`, miss.length === 0, miss.join(' | '));
}
setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 300);
console.log(`terminal languages: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
