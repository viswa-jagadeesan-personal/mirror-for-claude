// Which English labels the Windows window showed in a test run (harvest mode:
// bridge\lang_missing.txt of the test copy) are NOT covered by the word list,
// line by line, exactly or through a {name} key. Brand names, model names and
// the made-up test chats are allowed to stay English.
//   node selftest/i18n_coverage.js [file]   (default: the rig's test copy)
const fs = require('fs');
const os = require('os');
const path = require('path');
const langArg = process.argv.indexOf('--lang') > 0 ? process.argv[process.argv.indexOf('--lang') + 1] : '';
const file = (process.argv[2] && process.argv[2] !== '--lang' ? process.argv[2] : '') || path.join(process.env.TEMP || os.tmpdir(), 'mini_player_rig', 'player', 'bridge', 'lang_missing.txt');
const words = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web_i18n.json'), 'utf8'));
const keys = Object.keys(words.de);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pats = keys.filter((k) => /\{\w+\}/.test(k)).map((k) => new RegExp('^' + esc(k).replace(/\\\{\w+\\\}/g, '(.+?)') + '$', 's'));
// Allowed to stay as they are: names, not words.
const KEEP = /^(\(\w+\)|Claude( Code)?|Mirror for Claude( TEST)?( \(bar\))?|VS Code|Visual Studio Code|GitHub|Opus.*|Sonnet.*|Haiku.*|Fable.*|claude-[\w.-]+|English|Deutsch|Espa.ol|Portugu.s|Fran.ais|ntfy|Slack|Discord|Teams|PDF|Markdown|Ctrl\+[\w+]+|>_|\/\w+.*|[\w.-]+\.(js|ps1|json|md|txt|html|css|py)|[A-Z]:\\.*|\$[\d.]+.*|[\d\s.:%$KMB()-]+)$/;
// In a language: its own translations (and their {name} shapes) count as covered, also when
// several are joined with ': ', ' · ' or ' | ' (the info line, a tag and its sentence).
const tab = langArg ? words[langArg] || {} : {};
const vals = new Set(Object.values(tab));
const vpats = Object.values(tab).filter((v) => /\{\w+\}/.test(v)).map((v) => new RegExp('^' + esc(v).replace(/\\\{\w+\\\}/g, '(.+?)') + '$', 's'));
const inLang = (x) => vals.has(x) || vals.has(x.trim()) || vpats.some((p) => p.test(x));
const pieces = (x) => x.split(/: | · | \| |：/).every((p) => !/[A-Za-z]{2}/.test(p) || KEEP.test(p.trim()) || inLang(p) || keys.includes(p) || pats.some((q) => q.test(p)));
const coveredLine0 = (s) => { const x = s.replace(/\r$/, ''); return !/[A-Za-z]{2}/.test(x) || KEEP.test(x.trim()) || keys.includes(x) || keys.includes(x.trim()) || pats.some((p) => p.test(x)); };
let seen = [];
try { seen = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean); } catch (e) { console.log(`no harvest file: ${file}`); process.exit(2); }
// The made-up chats and records the tests use are content, not labels.
const made = /selftest|Speed probe|test question|demo|Fix the login|Hello|lorem|^You:|\bTEST\b/i;
// A chain of translations joined by spaces, ' | ', ' · ' or ': ' ("Última tarea (0 min): Archivos: ninguno cambiado | ...").
const alt = Object.values(tab).filter((v) => /[^\s]/.test(v)).sort((a, b) => b.length - a.length).map((v) => esc(v.trim()).replace(/\\\{\w+\\\}/g, '[^|·]+?')).join('|');
const chain = langArg && alt ? new RegExp(`^(?:\\s*(?:${alt})\\s*(?:[|·]\\s*)?)+$`, 's') : null;
const chained = (x) => !!chain && x.length < 400 && chain.test(x.trim());
// Arabic carries right-to-left marks (U+202A-U+202E) around each translation: ignored here.
const coveredLine = (s) => { s = s.replace(/[‪-‮]/g, '').replace(/\r$/, ''); return coveredLine0(s) || (langArg && (inLang(s) || pieces(s) || chained(s))); };
const left = seen.filter((s) => !made.test(s) && !s.split('\n').every(coveredLine));
console.log(left.map((s) => JSON.stringify(s)).join('\n'));
console.log(`coverage: ${seen.length} labels seen, ${left.length} not covered`);
process.exitCode = left.length ? 1 : 0;
