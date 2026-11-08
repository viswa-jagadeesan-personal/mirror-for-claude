// Protection against Claude Code changing its record format: makes ONE tiny
// real chat with the Claude Code found on this computer (or on the GitHub
// computer, see .github/workflows/record-format.yml), then runs every reader
// of the player on the fresh record: the chat scanner, the step reader
// (record_view.js), the smart engine and the usage of the chat. If Claude Code
// changed how it writes, this fails before users notice.
//   node selftest/format_check.js           (needs a logged-in Claude Code)
// The chat is made in a temporary folder with the smallest model and one
// short answer; it costs next to nothing. Skips when no Claude Code is found.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); } else console.log(`ok    ${name}`); };
function findClaude() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8', windowsHide: true });
  const onPath = String(which.stdout || '').split(/\r?\n/).find((l) => l.trim());
  if (onPath) return onPath.trim();
  // The copy inside the VS Code add-on (newest version).
  const ext = path.join(os.homedir(), '.vscode', 'extensions');
  try {
    const dirs = fs.readdirSync(ext).filter((d) => /^anthropic\.claude-code-/.test(d)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).reverse();
    for (const d of dirs) { const f = path.join(ext, d, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude'); if (fs.existsSync(f)) return f; }
  } catch {}
  return '';
}
const claude = findClaude();
if (!claude) { console.log('SKIP  no Claude Code found (set CLAUDE_BIN)'); process.exit(0); }
const version = String(spawnSync(claude, ['--version'], { encoding: 'utf8', windowsHide: true }).stdout || '').trim();
console.log(`      Claude Code: ${version}`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-format-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const word = `mirror-format-check-${Date.now()}`;
const t0 = Date.now();
const r = spawnSync(claude, ['-p', `Reply with exactly the word OK and nothing else. (${word})`, '--model', 'haiku', '--max-turns', '1'], { cwd: work, encoding: 'utf8', timeout: 180000, windowsHide: true });
check('Claude Code answered a one-line request', r.status === 0 && /OK/i.test(r.stdout), (r.stdout || '') + (r.stderr || '') + (r.error || ''));
// Its record: the newest .jsonl that holds the request's word.
const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
let record = '';
try {
  const all = [];
  for (const d of fs.readdirSync(projects)) { const p = path.join(projects, d); try { for (const f of fs.readdirSync(p)) if (f.endsWith('.jsonl')) { const full = path.join(p, f); const st = fs.statSync(full); if (st.mtimeMs >= t0 - 5000) all.push(full); } } catch {} }
  record = all.find((f) => fs.readFileSync(f, 'utf8').includes(word)) || '';
} catch {}
check('a record of that chat was written under ~/.claude/projects', !!record, projects);
if (record) {
  const lines = fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } });
  check('every line of the record is JSON', lines.every(Boolean));
  const user = lines.find((e) => e && e.type === 'user' && JSON.stringify(e.message || {}).includes(word));
  const reply = lines.find((e) => e && e.type === 'assistant' && e.message && Array.isArray(e.message.content));
  check('the request is a "user" line with message.content (what every reader expects)', !!user && !!user.timestamp && !!user.cwd, JSON.stringify(user || {}).slice(0, 300));
  check('the answer is an "assistant" line with content blocks, model, stop_reason and usage', !!reply && !!reply.message.model && 'stop_reason' in reply.message && !!reply.message.usage, JSON.stringify(reply || {}).slice(0, 300));
  // The scanner, on just this chat (a copy, so the real folder is not touched).
  const copy = path.join(work, 'projects', 'C--format'); fs.mkdirSync(copy, { recursive: true }); fs.copyFileSync(record, path.join(copy, path.basename(record)));
  const out = spawnSync(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--once', '--projects', path.join(work, 'projects'), '--bridge', path.join(work, 'bridge')], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_NO_WSL: '1' } });
  let chat = null; try { chat = JSON.parse(out.stdout).chats[0]; } catch {}
  // The title is Claude Code's own name for the chat when it made one, else the first message.
  check('scanner: the chat is listed as finished, with a title and its folder', chat && ['done', 'waiting'].includes(chat.state) && String(chat.title || '').trim().length > 2 && chat.cwd, JSON.stringify(chat));
  const { recent } = require('../record_view.js');
  const items = recent(record, 20, true);
  check('step reader: your message and Claude\'s answer', items.some((i) => i.kind === 'user' && i.text.includes(word)) && items.some((i) => i.kind === 'claude' && /OK/i.test(i.text)), JSON.stringify(items).slice(0, 300));
  const smart = require('../smart.js');
  let st = null; try { st = smart.status(record); } catch (e) { st = { error: e.message }; }
  check('smart engine: reads the chat (cost, model) without an error', st && !st.error && typeof st.chatCost === 'number', JSON.stringify(st).slice(0, 300));
  // The record is the player's test, not a real chat: removed again.
  try { fs.unlinkSync(record); } catch {}
}
try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
console.log(`format check (${version}): ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
