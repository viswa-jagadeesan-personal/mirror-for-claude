// Stand-in for whisper-cli in tests: answers each call with the next sentence of
// the list in MIRROR_WHISPER_SAY (a JSON file), then "[BLANK_AUDIO]"; notes each
// call's sound length (ms) in MIRROR_WHISPER_LOG. Same arguments as whisper-cli.
const fs = require('fs');
const a = process.argv.slice(2);
const wav = a[a.indexOf('-f') + 1];
const ms = Math.round((fs.statSync(wav).size - 44) / 32);
const list = process.env.MIRROR_WHISPER_SAY ? JSON.parse(fs.readFileSync(process.env.MIRROR_WHISPER_SAY, 'utf8')) : [];
const counter = (process.env.MIRROR_WHISPER_SAY || 'x') + '.n';
let n = 0; try { n = Number(fs.readFileSync(counter, 'utf8')) || 0; } catch {}
try { fs.writeFileSync(counter, String(n + 1)); } catch {}
if (process.env.MIRROR_WHISPER_LOG) fs.appendFileSync(process.env.MIRROR_WHISPER_LOG, ms + '\n');
setTimeout(() => { process.stdout.write((n < list.length ? ' ' + list[n] : '[BLANK_AUDIO]') + '\n'); }, 120);
