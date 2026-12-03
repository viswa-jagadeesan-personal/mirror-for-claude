// The "smart" parts of Mirror for Claude, shared by every player (window,
// web, terminal) and by the hooks. Plain Node, any system.
//
//   node smart.js status <record.jsonl>        one JSON line: task time, cost, context, estimate, alerts
//   node smart.js summary <record.jsonl>       what the last finished task changed (JSON)
//   node smart.js handoff <record.jsonl>       a hand-off note for a new chat (text)
//   node smart.js block                        the current 5-hour usage window (JSON)
//   node smart.js search <words> [max]         every chat that mentions the words (JSON)
//   node smart.js export <record> md|pdf [dir] saves the chat, prints the file's location
//   node smart.js weekly [dir]                 the last 7 days as a web page, prints its location
//   node smart.js danger <tool> <input json>   is this step risky? (JSON)
//   node smart.js snapshot <folder> [session] [label]   saves the folder's files (git repos only)
//   node smart.js snapshots [folder]           the saved snapshots (JSON)
//   node smart.js undo-preview <id>            what an undo would change (JSON)
//   node smart.js undo <id>                    puts the files back as they were at that snapshot
//
// Settings come from the player's settings.json (next to this file):
// stuckMinutes, contextWarn, blockBudgetUsd, blockBudgetTokens.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const crypto = require('crypto');

const here = __dirname;
const projectsRoot = () => process.env.MINI_PLAYER_PROJECTS || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const bridgeDir = () => process.env.MINI_PLAYER_BRIDGE || path.join(here, 'bridge');
const nowMs = () => (process.env.MINI_PLAYER_NOW ? Date.parse(process.env.MINI_PLAYER_NOW) : Date.now());
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const settings = () => readJson(process.env.MINI_PLAYER_SETTINGS || path.join(here, 'settings.json')) || {};
const leaf = (p) => String(p || '').split(/[\\/]/).pop();
const short = (t, max) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max - 3)}...` : s; };

// ------------------------------------------------------------------ prices
// API prices in US dollars per million tokens (Anthropic's price list,
// 2026-10). A subscription is not billed per token: the players call this an
// "API-price estimate". Cache writes cost 1.25x input; cache reads as listed.
const PRICES = [
  [/fable-5-1|mythos-5-1/, 10, 50, 0.25],
  [/fable|mythos/, 10, 50, 1.0],
  [/opus-5-5/, 4, 20, 0.2],
  [/opus/, 5, 25, 0.5],
  [/sonnet-5-5|sonnet-5/, 2, 10, 0.2],
  [/sonnet/, 3, 15, 0.3],
  [/haiku-5-5/, 0.1, 0.5, 0.01],
  [/haiku/, 1, 5, 0.1],
];
function priceOf(model) {
  const m = String(model || '');
  for (const [re, inp, out, read] of PRICES) if (re.test(m)) return { input: inp, output: out, read, write: inp * 1.25 };
  return { input: 4, output: 20, read: 0.2, write: 5 };
}
function costOf(model, u) {
  if (!u) return 0;
  const p = priceOf(model);
  return ((u.input_tokens || 0) * p.input + (u.output_tokens || 0) * p.output +
    (u.cache_read_input_tokens || 0) * p.read + (u.cache_creation_input_tokens || 0) * p.write) / 1e6;
}
const tokensOf = (u) => (u ? (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0);

// ------------------------------------------------------------------ danger
// Steps that can lose work or leak secrets. Each rule: plain words for the
// player's red box. Only commands are matched, not their quoted text, so a
// commit message that mentions "rm -rf" is not a danger.
const DANGER_RULES = [
  [/\brm\s+(-[a-zA-Z]*\s+)*-[a-zA-Z]*([rR][a-zA-Z]*f|f[a-zA-Z]*[rR])\b/, 'deletes files and folders for good (rm -rf)'],
  [/\brm\s+(-[a-zA-Z]*\s+)*(-[rR]|--recursive)\b/, 'deletes a folder with everything in it (rm -r)'],
  // (Plain "rm" is left to the two rules above, so a reason is not given twice.)
  [/\b(Remove-Item|ri|del|erase|rd|rmdir)\b[^|;&\n]*\s-(Recurse|r)\b/i, 'deletes a folder with everything in it (-Recurse)'],
  [/\b(rd|rmdir)\s+\/s\b/i, 'deletes a folder with everything in it (rd /s)'],
  [/\b(del|erase)\s+(\/[a-z]\s+)*\/[sq]\b/i, 'deletes many files (del /s)'],
  [/\bgit\s+push\b[^|;&\n]*(\s--force\b|\s-f\b|\s--force-with-lease\b|\s\+\S)/, 'force-pushes, which can erase commits on GitHub'],
  [/\bgit\s+push\b[^|;&\n]*(\s--delete\b|\s-d\b|\s:\S)/, 'deletes a branch or tag on GitHub'],
  [/\bgit\s+push\b/, 'pushes to GitHub'],
  [/\bgit\s+reset\s+[^|;&\n]*--hard\b/, 'throws away uncommitted changes (git reset --hard)'],
  [/\bgit\s+clean\s+[^|;&\n]*-[a-zA-Z]*f/, 'deletes untracked files (git clean -f)'],
  [/\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/, 'throws away changes in every file'],
  [/\bgit\s+branch\s+[^|;&\n]*-D\b/, 'deletes a branch that may not be merged (git branch -D)'],
  [/\bgit\s+(rebase|filter-branch|filter-repo)\b|\bgit\s+commit\s+[^|;&\n]*--amend\b/, 'rewrites git history'],
  [/\bgit\s+stash\s+(drop|clear)\b/, 'throws away saved changes (git stash drop)'],
  [/\b(format(\.com)?\s+[a-zA-Z]:|mkfs(\.\w+)?\b|diskpart\b|dd\s+if=)/i, 'can wipe a whole disk'],
  [/\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i, 'deletes database data'],
  [/\bDELETE\s+FROM\s+\w+\s*(;|$|")/i, 'deletes every row of a table'],
  [/\b(shutdown|Stop-Computer|Restart-Computer)\b/i, 'shuts down or restarts the computer'],
  [/\b(curl|wget|iwr|Invoke-WebRequest|irm|Invoke-RestMethod)\b[^\n]*\|\s*(sh|bash|zsh|iex|Invoke-Expression)\b/i, 'runs a script straight from the internet'],
  [/\bchmod\s+(-R\s+)?777\b/, 'opens files to everyone (chmod 777)'],
  [/\bnpm\s+publish\b|\bvsce\s+publish\b|\btwine\s+upload\b/, 'publishes a package to the public'],
  [/\b(reg\s+delete|Remove-ItemProperty)\b/i, 'changes the Windows registry'],
  [/\bgit\s+config\s+--global\b/, 'changes git settings for every project'],
];
const SECRET_FILE = /(^|[\\/])(\.env(\.[\w.-]+)?|id_(rsa|ed25519|ecdsa|dsa)|[^\\/]*\.(pem|key|p12|pfx|keystore|jks)|credentials(\.json)?|\.npmrc|\.pypirc|\.netrc|secrets?\.(json|ya?ml|toml))$/i;
const SAFE_SECRET_FILE = /\.env\.(example|sample|template|dist)$/i;

// The command with quoted text blanked out, so words inside a message or an
// echo do not count as commands.
function unquoted(cmd) {
  return String(cmd || '')
    .replace(/<<-?\s*'?(\w+)'?[\s\S]*?\n\1\b/g, ' ')
    .replace(/@'[\s\S]*?'@|@"[\s\S]*?"@/g, ' ')
    .replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'[^']*'/g, "''");
}

function danger(tool, input) {
  input = input || {};
  const found = [];
  const add = (why) => { if (!found.includes(why)) found.push(why); };
  if (tool === 'Bash' || tool === 'PowerShell') {
    const raw = String(input.command || '');
    const cmd = unquoted(raw);
    for (const [re, why] of DANGER_RULES) {
      if (re.test(cmd)) {
        if (why === 'pushes to GitHub' && found.some((w) => /GitHub/.test(w))) continue;
        add(why);
      }
    }
    // A delete with a broad wildcard (*, *.*, .*, folder/*, **). Narrow ones
    // such as "after-*" or "*.log" are everyday tidying and pass (seen
    // 2026-11-06: "rm -f chk-* after-*" in a scratch folder was stopped).
    for (const part of cmd.split(/&&|\|\||[|;&\n]/)) {
      const words = part.trim().split(/\s+/).filter((w) => w && w !== 'sudo');
      if (!/^(rm|del|erase|Remove-Item|ri)$/i.test(words[0] || '')) continue;
      if (words.slice(1).some((w) => /^(\*|\*\.\*|\.\*|\*\*.*|.*[\\/]\*+|.*[\\/]\*\.\*)$/.test(w.replace(/^["']|["']$/g, '')))) { add('deletes everything in a folder (wildcard)'); break; }
    }
    // Reading or changing a secret file in a command.
    for (const word of raw.split(/[\s"'`|;&<>()]+/)) {
      if (SECRET_FILE.test(word) && !SAFE_SECRET_FILE.test(word)) { add(`touches a secret file (${leaf(word)})`); break; }
    }
  } else if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const file = String(input.file_path || input.notebook_path || '');
    if (SECRET_FILE.test(file) && !SAFE_SECRET_FILE.test(file)) add(`changes a secret file (${leaf(file)})`);
    if (/[\\/]\.git[\\/]/.test(file)) add('changes git\'s own files');
    if (/[\\/]\.claude[\\/]settings(\.local)?\.json$/i.test(file)) add('changes Claude Code\'s settings');
  }
  return found;
}

// ------------------------------------------------------------------ secrets
const SECRET_RULES = [
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/, 'a GitHub token'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, 'an Anthropic API key'],
  [/\bsk-(proj-|live-)?[A-Za-z0-9]{32,}\b/, 'an API key (sk-...)'],
  [/\bsk_live_[A-Za-z0-9]{20,}\b|\brk_live_[A-Za-z0-9]{20,}\b/, 'a Stripe live key'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/, 'a Slack token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\b(mongodb(\+srv)?|postgres(ql)?|mysql|redis|amqp):\/\/[^\s:/@]+:[^\s@/]{4,}@/i, 'a database address with its password'],
];
const GENERIC_SECRET = /\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b\s*[:=]\s*["']([^"'\s]{8,})["']/gi;
const PLACEHOLDER = /^(x+|\*+|\.+|your|my|example|sample|changeme|change_me|placeholder|dummy|test|fake|secret|password|<|\$\{|\$\(|process\.env|os\.environ|env\(|\{\{|%)/i;

function secrets(text) {
  const t = String(text || '');
  const found = [];
  for (const [re, why] of SECRET_RULES) if (re.test(t) && !found.includes(why)) found.push(why);
  GENERIC_SECRET.lastIndex = 0;
  let m;
  while ((m = GENERIC_SECRET.exec(t))) {
    const value = m[2];
    if (PLACEHOLDER.test(value) || /^[a-z_]+$/i.test(value) && value.length < 12) continue;
    if (!found.includes('a password or key written in the file')) found.push('a password or key written in the file');
  }
  return found;
}
// The words a step would write: new file content, an edit's new text, a command.
function writtenText(tool, input) {
  input = input || {};
  if (tool === 'Write') return String(input.content || '');
  if (tool === 'Edit') return String(input.new_string || '');
  if (tool === 'MultiEdit') return (input.edits || []).map((e) => e && e.new_string).join('\n');
  if (tool === 'NotebookEdit') return String(input.new_source || '');
  if (tool === 'Bash' || tool === 'PowerShell') return String(input.command || '');
  return '';
}
// Staged files and lines of a git repo, for a step that commits.
function stagedSecrets(cwd) {
  try {
    const opts = { cwd, encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024, windowsHide: true };
    const names = execFileSync('git', ['diff', '--cached', '--name-only'], opts).split('\n').filter(Boolean);
    const found = [];
    for (const n of names) if (SECRET_FILE.test(n) && !SAFE_SECRET_FILE.test(n)) found.push(`a secret file is about to be committed (${leaf(n)})`);
    const diff = execFileSync('git', ['diff', '--cached', '-U0', '--no-color'], opts);
    const added = diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
    for (const why of secrets(added)) found.push(`${why} is about to be committed`);
    return found;
  } catch { return []; }
}
// Everything risky about one step, for the guard hook and the players.
function check(tool, input, cwd) {
  const risks = danger(tool, input);
  const leaks = secrets(writtenText(tool, input)).map((w) => `writes ${w}`);
  if ((tool === 'Bash' || tool === 'PowerShell') && /\bgit\s+commit\b/.test(unquoted(input && input.command)) && cwd) leaks.push(...stagedSecrets(cwd));
  if ((tool === 'Bash' || tool === 'PowerShell') && /\bgit\s+add\b/.test(unquoted(input && input.command))) {
    for (const word of String(input.command).split(/\s+/)) if (SECRET_FILE.test(word) && !SAFE_SECRET_FILE.test(word)) { leaks.push(`adds a secret file to git (${leaf(word)})`); break; }
  }
  return { danger: risks, secrets: [...new Set(leaks)] };
}

// ------------------------------------------------------------------ records
function readTail(file, bytes) {
  try {
    const st = fs.statSync(file); const start = Math.max(0, st.size - bytes);
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(st.size - start);
    fs.readSync(fd, buf, 0, buf.length, start); fs.closeSync(fd);
    let text = buf.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
    return text;
  } catch { return ''; }
}
function entriesOf(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const e = JSON.parse(line); if (e && typeof e === 'object') out.push(e); } catch {}
  }
  return out;
}
const userWords = (e) => {
  const c = e.message && e.message.content;
  const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b && b.type === 'text').map((b) => b.text).join(' ') : '';
  return String(t || '').replace(/<(ide_[a-z_]+|system-reminder|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g, ' ').trim();
};
// A message the user typed (not a tool result, not Claude Code's own note).
const isPrompt = (e) => e.type === 'user' && !e.isMeta && !e.isSidechain && !e.isCompactSummary && !!userWords(e) && !userWords(e).startsWith('<') && !/^\[Request interrupted/.test(userWords(e));
const timeOf = (e) => { const t = Date.parse(e && e.timestamp); return isNaN(t) ? null : t; };
const resultText = (b) => (typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.filter((c) => c && c.type === 'text').map((c) => c.text).join('\n') : '');

// Splits a record into tasks: one task = a message from the user and
// everything Claude did for it.
function tasksOf(entries) {
  const tasks = [];
  let cur = null;
  for (const e of entries) {
    if (e.isSidechain) continue;
    if (isPrompt(e)) {
      cur = { prompt: userWords(e), start: timeOf(e), end: timeOf(e), steps: [], usage: new Map(), done: false, todos: null, cwd: e.cwd || '' };
      tasks.push(cur);
      continue;
    }
    if (!cur) continue;
    const t = timeOf(e); if (t) cur.end = t;
    if (e.cwd) cur.cwd = e.cwd;
    const content = e.message && e.message.content;
    if (e.type === 'assistant') {
      const id = (e.message && e.message.id) || e.uuid;
      if (e.message && e.message.usage) cur.usage.set(id, { model: e.message.model, usage: e.message.usage });
      cur.done = e.message && e.message.stop_reason === 'end_turn';
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'tool_use') {
          const s = { id: b.id, name: String(b.name || ''), input: b.input || {}, start: t, end: null, failed: false, output: '' };
          cur.steps.push(s);
          if (s.name === 'TodoWrite' && Array.isArray(s.input.todos)) cur.todos = s.input.todos.map((x) => ({ text: x.content || x.activeForm || '', status: x.status }));
          cur.done = false;
        } else if (b.type === 'text' && String(b.text || '').trim()) cur.lastText = String(b.text).trim();
      }
    } else if (e.type === 'user' && Array.isArray(content)) {
      for (const b of content) {
        if (b.type !== 'tool_result') continue;
        const s = cur.steps.find((x) => x.id === b.tool_use_id);
        if (s) { s.end = t; s.failed = !!b.is_error; s.output = resultText(b).slice(0, 2000); }
      }
      cur.done = false;
    } else if (e.type === 'system' && e.subtype === 'turn_duration') cur.done = true;
  }
  for (const k of tasks) {
    k.cost = 0; k.tokens = 0;
    for (const { model, usage } of k.usage.values()) { k.cost += costOf(model, usage); k.tokens += tokensOf(usage); }
  }
  return tasks;
}

const commandOf = (s) => String(s.input.command || '').trim();
const normCommand = (c) => c.replace(/\s+/g, ' ').replace(/\d{4,}/g, 'N').trim();
const TEST_RUNNER = /^(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|^(npx\s+)?(jest|vitest|mocha|ava|playwright\s+test|cypress\s+run)\b|^(python\d?\s+-m\s+)?(pytest|unittest)\b|^(go|cargo|dotnet|mvn|gradle|\.\/gradlew|swift|mix|deno)\s+test\b|^(phpunit|rspec|bundle\s+exec\s+rspec)\b|^node\s+\S*test\S*\.m?js\b|^(powershell|pwsh)(\.exe)?\b.*-File\s+"?[^"]*(test|selftest|run_all)[^"\s]*\.ps1|^&?\s*"?[^"\s]*(tests?_\w+|run_all|run_selftest)\.ps1/i;
const isTest = (c) => String(c).split(/&&|\|\||;|\n/).some((part) => TEST_RUNNER.test(part.trim()));
const testFailed = (s) => s.failed || /\b([1-9]\d*\s+(failed|failing|errors?)|FAIL(ED)?\b|Tests?:\s+\d+ failed)/.test(s.output) && !/\b0 failed\b/.test(s.output);

// Things worth telling the user about the running task.
function alertsOf(task, cfg, now) {
  const alerts = [];
  if (!task || task.done) return alerts;
  const stuckMin = Number(cfg.stuckMinutes) || 5;
  const running = task.steps.filter((s) => !s.end);
  for (const s of running) {
    if (s.start && now - s.start > stuckMin * 60000) {
      alerts.push({ key: `stuck:${s.id}`, kind: 'stuck', text: `One step has been running for ${Math.round((now - s.start) / 60000)} min: ${s.name} ${short(s.input.description || commandOf(s) || leaf(s.input.file_path), 80)}` });
    }
  }
  if (!running.length && task.end && now - task.end > stuckMin * 60000) {
    alerts.push({ key: `silent:${task.end}`, kind: 'silent', text: `Claude has been silent for ${Math.round((now - task.end) / 60000)} min. It may be stuck or waiting.` });
  }
  // The same command failing again and again.
  const fails = new Map();
  for (const s of task.steps) {
    if ((s.name === 'Bash' || s.name === 'PowerShell') && s.failed) {
      const c = normCommand(commandOf(s)); fails.set(c, (fails.get(c) || 0) + 1);
    }
  }
  for (const [c, n] of fails) if (n >= 3) alerts.push({ key: `repeat:${c}:${n}`, kind: 'wrongway', text: `The same command failed ${n} times: ${short(c, 90)}` });
  // Many failures in a row.
  let row = 0;
  for (const s of task.steps) { if (!s.end) continue; row = s.failed ? row + 1 : 0; }
  if (row >= 4) alerts.push({ key: `failrow:${task.steps.length}`, kind: 'wrongway', text: `The last ${row} steps all failed. Claude may be going the wrong way.` });
  // One file changed over and over.
  const edits = new Map();
  for (const s of task.steps) if (['Edit', 'MultiEdit', 'Write'].includes(s.name) && s.input.file_path) edits.set(s.input.file_path, (edits.get(s.input.file_path) || 0) + 1);
  for (const [f, n] of edits) if (n >= 8 && n % 4 === 0) alerts.push({ key: `edits:${f}:${n}`, kind: 'wrongway', text: `${leaf(f)} has been changed ${n} times in this task. Claude may be going round in circles.` });
  return alerts;
}

// How long the task may still take: from its to-do list when it has one,
// otherwise from how long this chat's earlier tasks took.
function estimateOf(task, earlier, now) {
  if (!task || task.done || !task.start) return null;
  const elapsed = now - task.start;
  if (task.todos && task.todos.length) {
    const total = task.todos.length;
    const done = task.todos.filter((t) => t.status === 'completed').length;
    const doing = task.todos.filter((t) => t.status === 'in_progress').length;
    const progress = (done + doing * 0.5) / total;
    if (done > 0 && progress < 1) return { minutes: Math.max(1, Math.round(elapsed / progress * (1 - progress) / 60000)), progress, how: `${done} of ${total} to-dos done` };
    return { minutes: null, progress, how: `${done} of ${total} to-dos done` };
  }
  const past = earlier.filter((t) => t.done && t.start && t.end && t.end > t.start).map((t) => t.end - t.start).sort((a, b) => a - b);
  if (past.length >= 3) {
    const typical = past[Math.floor(past.length / 2)];
    const progress = Math.min(0.95, elapsed / typical);
    return { minutes: elapsed < typical ? Math.max(1, Math.round((typical - elapsed) / 60000)) : null, progress, how: `this chat's tasks usually take ${Math.max(1, Math.round(typical / 60000))} min` };
  }
  return null;
}

function contextOf(entries) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.type === 'assistant' && !e.isSidechain && e.message && e.message.usage) {
      const u = e.message.usage;
      const used = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      // Current models have a 1M window; older ones 200K unless run with [1m].
      const big = /\[1m\]|fable|mythos|opus-5|opus-4-[678]|sonnet-5|sonnet-4-6|haiku-5/.test(e.message.model || '');
      const windowSize = big || used > 200000 ? 1000000 : 200000;
      return { used, window: windowSize, share: Math.min(1, used / windowSize), model: e.message.model || '' };
    }
    if (e.type === 'system' && e.subtype === 'compact_boundary') return { used: 0, window: 200000, share: 0, model: '' };
  }
  return null;
}

function summaryOf(task) {
  if (!task) return null;
  const changed = []; const created = [];
  let commands = 0, failed = 0;
  const commits = []; const tests = [];
  for (const s of task.steps) {
    if (s.failed) failed++;
    if (s.name === 'Edit' || s.name === 'MultiEdit' || s.name === 'NotebookEdit') { const f = s.input.file_path || s.input.notebook_path; if (f && !changed.includes(f)) changed.push(f); }
    if (s.name === 'Write' && s.input.file_path) { if (!created.includes(s.input.file_path)) created.push(s.input.file_path); }
    if (s.name === 'Bash' || s.name === 'PowerShell') {
      commands++;
      const c = commandOf(s);
      // A commit counts only when git's own answer ("[master 1a2b3c4] ...") shows it was made.
      if (/\bgit\s+commit\b/.test(unquoted(c)) && !s.failed && s.end) {
        const m = /\[[^\]\n]+\s([0-9a-f]{7,})\]\s*(.*)/.exec(s.output);
        if (m) commits.push(`${m[1]} ${short(m[2], 70)}`);
      }
      if (isTest(unquoted(c)) && s.end) tests.push({ command: short(c, 60), passed: !testFailed(s) });
    }
  }
  // A file written first and changed later counts once, as changed.
  for (let i = created.length - 1; i >= 0; i--) if (changed.includes(created[i])) created.splice(i, 1);
  const minutes = task.start && task.end ? Math.max(0, Math.round((task.end - task.start) / 60000)) : 0;
  const lines = [];
  const files = [...changed, ...created];
  lines.push(files.length ? `Files: ${files.length} (${files.slice(0, 4).map(leaf).join(', ')}${files.length > 4 ? ', ...' : ''})` : 'Files: none changed');
  lines.push(commits.length ? `Commits: ${commits.join('; ')}` : `Steps: ${task.steps.length}, commands: ${commands}${failed ? `, failed: ${failed}` : ''}`);
  if (tests.length) {
    const passed = tests.filter((t) => t.passed).length;
    lines.push(`Tests: ${passed === tests.length ? 'all passed' : `${tests.length - passed} of ${tests.length} runs failed`} (${tests.length} run${tests.length > 1 ? 's' : ''})`);
  } else lines.push('Tests: none run');
  return { prompt: short(task.prompt, 120), minutes, cost: task.cost, tokens: task.tokens, changed, created, commits, tests, steps: task.steps.length, failed, lines, done: task.done };
}

function status(file) {
  const cfg = settings();
  const now = nowMs();
  const entries = entriesOf(readTail(file, 3 * 1024 * 1024));
  const tasks = tasksOf(entries);
  const task = tasks[tasks.length - 1] || null;
  const ctx = contextOf(entries);
  const out = {
    file, at: new Date(now).toISOString(),
    working: !!(task && !task.done),
    task: task ? { prompt: short(task.prompt, 120), started: task.start ? new Date(task.start).toISOString() : '', minutes: task.start ? Math.round(((task.done ? task.end : now) - task.start) / 60000) : 0, cost: round(task.cost), tokens: task.tokens, steps: task.steps.length, todos: task.todos } : null,
    chatCost: round(tasks.reduce((n, t) => n + t.cost, 0)),
    context: ctx,
    estimate: estimateOf(task, tasks.slice(0, -1), now),
    alerts: alertsOf(task, cfg, now),
    cwd: (task && task.cwd) || '',
    summary: task && task.done ? summaryOf(task) : null,
  };
  // Plain words for the Windows window (plain.js; the browser's server makes the same):
  // money in the chosen currency, the weekly forecast, the finished card.
  try {
    const plain = require('./plain.js');
    let rr = null; try { rr = JSON.parse(fs.readFileSync(path.join(bridgeDir(), 'rates.json'), 'utf8')).rates; } catch {}
    const cur = cfg.currency && cfg.currency !== 'auto' ? cfg.currency : plain.currencyFor();
    let lim = null; try { lim = require('./limits.js').read(bridgeDir()); } catch {}
    out.plain = {
      money: { currency: rr && rr[cur] ? cur : 'USD', rate: (rr && rr[cur]) || 1 },
      forecast: lim && lim.seven_day ? plain.limitForecast(lim.seven_day, now) : null,
      finished: plain.finishedCard(out.summary),
      expert: !!cfg.expertView,
    };
    // Rates at most once a day, only when allowed (this short process waits for it once a day).
    plain.rates(bridgeDir(), cfg.internetLookups !== false).catch(() => {});
  } catch {}
  const warn = Number(cfg.contextWarn) || 0.8;
  if (ctx && ctx.share >= warn) out.alerts.push({ key: `context:${Math.floor(ctx.share * 10)}`, kind: 'context', text: `The chat's memory is ${Math.round(ctx.share * 100)}% full. Claude will soon compact it (summarise and forget details). A good moment to start a new chat with a hand-off note.` });
  try {
    const b = block();
    out.block = b;
    if (b && b.active) {
      const budgetUsd = Number(cfg.blockBudgetUsd) || 0; const budgetTok = Number(cfg.blockBudgetTokens) || 0;
      const share = budgetUsd ? b.cost / budgetUsd : budgetTok ? b.tokens / budgetTok : 0;
      b.share = share;
      if (share >= 0.8) out.alerts.push({ key: `block:${b.start}:${share >= 1 ? 100 : 80}`, kind: 'limit', text: `This 5-hour window has used ${Math.round(share * 100)}% of your limit. It resets at ${clock(b.end)}.` });
    }
  } catch {}
  return out;
}
const round = (n) => Math.round(n * 1000) / 1000;
// The computer's own clock style (9:15 AM in the US, 09:15 where 24-hour time is used).
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function summary(file) {
  const tasks = tasksOf(entriesOf(readTail(file, 3 * 1024 * 1024)));
  return summaryOf(tasks[tasks.length - 1]);
}

// ------------------------------------------------------------------ all records
function listRecords(sinceMs) {
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(projectsRoot(), { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return out; }
  for (const d of dirs) {
    const dir = path.join(projectsRoot(), d.name);
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')); } catch { continue; }
    for (const n of names) {
      const full = path.join(dir, n);
      try { const st = fs.statSync(full); if (!sinceMs || st.mtimeMs >= sinceMs) out.push({ full, size: st.size, mtime: st.mtimeMs, folder: d.name }); } catch {}
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

// The 5-hour usage window, as Claude counts it: it starts at the hour of the
// first message after the last window ended and lasts five hours.
function block() {
  const cacheFile = path.join(bridgeDir(), 'smart_block.json');
  const cached = readJson(cacheFile);
  const now = nowMs();
  if (cached && !process.env.MINI_PLAYER_NOW && now - Date.parse(cached.computed) < 45000) return cached;
  const since = now - 10 * 3600 * 1000;
  const seen = new Set(); const points = [];
  for (const r of listRecords(since)) {
    for (const e of entriesOf(readTail(r.full, 4 * 1024 * 1024))) {
      if (e.type !== 'assistant' || !e.message || !e.message.usage) continue;
      const t = timeOf(e); if (!t || t < since || t > now + 60000) continue;
      const id = `${e.message.id || e.uuid}:${e.requestId || ''}`;
      if (seen.has(id)) continue; seen.add(id);
      points.push({ t, cost: costOf(e.message.model, e.message.usage), tokens: tokensOf(e.message.usage) });
    }
  }
  points.sort((a, b) => a.t - b.t);
  let cur = null;
  for (const p of points) {
    if (!cur || p.t >= cur.end) { const start = Math.floor(p.t / 3600000) * 3600000; cur = { start, end: start + 5 * 3600000, cost: 0, tokens: 0, messages: 0 }; }
    cur.cost += p.cost; cur.tokens += p.tokens; cur.messages++;
  }
  const active = !!cur && now < cur.end;
  const out = active
    ? { active, start: new Date(cur.start).toISOString(), end: new Date(cur.end).toISOString(), minutesLeft: Math.max(0, Math.round((cur.end - now) / 60000)), cost: round(cur.cost), tokens: cur.tokens, messages: cur.messages, computed: new Date(now).toISOString() }
    : { active: false, computed: new Date(now).toISOString() };
  try { fs.mkdirSync(bridgeDir(), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(out)); } catch {}
  return out;
}

// ------------------------------------------------------------------ search
function projectOf(entries, fallback) {
  for (const e of entries) if (e.cwd) return e.cwd;
  return fallback;
}
// Searching 1.7 GB of records straight from disk took 20 to 80 s, so the
// searchable words (your messages, Claude's replies, commands, file names)
// are kept in a small index (search_index/), brought up to date before each
// search by reading only what each record gained since the last time.
const indexDir = () => process.env.MIRROR_SEARCH_INDEX || path.join(here, 'search_index');
function piecesOf(e) {
  const pieces = [];
  if (e.isSidechain || e.isMeta) return pieces;
  const c = e.message && e.message.content;
  if (e.type === 'user' && isPrompt(e)) pieces.push(['You', userWords(e)]);
  if (e.type === 'assistant') {
    for (const blk of Array.isArray(c) ? c : []) {
      if (blk.type === 'text' && String(blk.text || '').trim()) pieces.push(['Claude', blk.text]);
      else if (blk.type === 'tool_use') { const i = blk.input || {}; const w = i.command || i.file_path || i.pattern || i.query || i.url || i.description || ''; if (w) pieces.push([blk.name, w]); }
    }
  }
  return pieces;
}
function updateIndex() {
  const dir = indexDir();
  fs.mkdirSync(dir, { recursive: true });
  const metaFile = path.join(dir, 'meta.json');
  const meta = readJson(metaFile) || {};
  let changed = false;
  for (const r of listRecords(0)) {
    const key = r.full;
    let m = meta[key];
    const out = path.join(dir, `${Buffer.from(key).toString('base64url').slice(-80)}.jsonl`);
    if (!m || r.size < m.offset || !fs.existsSync(out)) { m = { offset: 0, cwd: '', out }; try { fs.unlinkSync(out); } catch {} }
    if (r.size === m.offset) { meta[key] = m; continue; }
    // Read only the new part, a few MB at a time, whole lines only.
    const fd = fs.openSync(r.full, 'r');
    try {
      let pos = m.offset; let rest = Buffer.alloc(0); const lines = [];
      const chunk = Buffer.alloc(8 * 1024 * 1024);
      while (pos < r.size) {
        const n = fs.readSync(fd, chunk, 0, Math.min(chunk.length, r.size - pos), pos);
        if (n <= 0) break;
        pos += n;
        let buf = Buffer.concat([rest, chunk.subarray(0, n)]);
        let start = 0; let nl;
        while ((nl = buf.indexOf(10, start)) >= 0) {
          const len = nl - start;
          // Huge lines are pictures or long tool output: only their start is read.
          const text = buf.toString('utf8', start, start + Math.min(len, len > 300000 ? 0 : len));
          start = nl + 1;
          if (!text) continue;
          let e; try { e = JSON.parse(text); } catch { continue; }
          if (!m.cwd && e.cwd) m.cwd = e.cwd;
          for (const [who, said] of piecesOf(e)) {
            const s = String(said).slice(0, 4000);
            lines.push(JSON.stringify({ t: e.timestamp || '', w: who, x: s, l: s.toLowerCase() }));
          }
        }
        rest = Buffer.from(buf.subarray(start));
        m.offset = pos - rest.length;
      }
      if (lines.length) fs.appendFileSync(out, `${lines.join('\n')}\n`);
    } finally { fs.closeSync(fd); }
    m.out = out; meta[key] = m; changed = true;
  }
  if (changed) { const tmp = `${metaFile}.tmp`; fs.writeFileSync(tmp, JSON.stringify(meta)); fs.renameSync(tmp, metaFile); }
  return meta;
}
function search(query, max) {
  max = Number(max) || 60;
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const key = [...words].sort((a, b) => b.length - a.length)[0];
  const needle = Buffer.from(JSON.stringify(key).slice(1, -1), 'utf8');
  const meta = updateIndex();
  const hits = [];
  for (const [file, m] of Object.entries(meta)) {
    let buf; try { buf = fs.readFileSync(m.out); } catch { continue; }
    let i = buf.indexOf(needle); let lastLine = -1; let inFile = 0;
    while (i >= 0 && inFile < 20) {
      const a = buf.lastIndexOf(10, i) + 1; let b = buf.indexOf(10, i); if (b < 0) b = buf.length;
      i = buf.indexOf(needle, b);
      if (a === lastLine) continue;
      lastLine = a;
      let h; try { h = JSON.parse(buf.toString('utf8', a, b)); } catch { continue; }
      if (!words.every((w) => h.l.includes(w))) continue;
      const at = h.l.indexOf(key);
      hits.push({ file, project: m.cwd || leaf(path.dirname(file)), session: leaf(file).replace(/\.jsonl$/, ''), time: h.t, who: h.w, text: short(h.x.slice(Math.max(0, at - 60), at + 160), 200) });
      inFile++;
    }
  }
  return hits.sort((x, y) => String(y.time).localeCompare(String(x.time))).slice(0, max);
}

// ------------------------------------------------------------------ export
function chatMarkdown(file) {
  const entries = entriesOf(fs.readFileSync(file, 'utf8'));
  const cwd = projectOf(entries, '');
  const first = entries.find(isPrompt);
  const title = first ? short(userWords(first), 70) : leaf(file);
  const out = [`# ${title}`, '', `Project: ${cwd || 'unknown'}  `, `Chat: ${leaf(file)}  `, `Saved: ${new Date().toLocaleString()}`, ''];
  const results = new Map();
  for (const e of entries) {
    const c = e.message && e.message.content;
    if (e.type === 'user' && Array.isArray(c)) for (const b of c) if (b.type === 'tool_result') results.set(b.tool_use_id, { text: resultText(b), failed: !!b.is_error });
  }
  const fence = (t) => { const s = String(t); const ticks = s.includes('```') ? '````' : '```'; return `${ticks}\n${s}\n${ticks}`; };
  for (const e of entries) {
    if (e.isSidechain || e.isMeta) continue;
    const c = e.message && e.message.content;
    const when = e.timestamp ? new Date(e.timestamp).toLocaleTimeString() : '';
    if (isPrompt(e)) out.push(`## You (${when})`, '', userWords(e), '');
    else if (e.type === 'assistant') {
      for (const b of Array.isArray(c) ? c : []) {
        if (b.type === 'text' && String(b.text || '').trim()) out.push(`**Claude:**`, '', b.text.trim(), '');
        else if (b.type === 'tool_use') {
          const inp = b.input || {};
          const r = results.get(b.id);
          out.push(`> **${b.name}**${inp.description ? ` - ${inp.description}` : ''}${inp.file_path ? ` \`${inp.file_path}\`` : ''}${r && r.failed ? ' (failed)' : ''}`, '');
          if (inp.command) out.push(fence(inp.command), '');
          if (r && r.text && (b.name === 'Bash' || b.name === 'PowerShell')) out.push('<details><summary>Output</summary>', '', fence(r.text.split('\n').slice(0, 30).join('\n')), '', '</details>', '');
        }
      }
    }
  }
  return { title, text: out.join('\n') };
}
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A small Markdown to HTML for the PDF (headings, code, bold, quotes, paragraphs).
function mdToHtml(md) {
  const html = []; const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^(`{3,})/.exec(l);
    if (f) { const code = []; i++; while (i < lines.length && !lines[i].startsWith(f[1])) code.push(lines[i++]); html.push(`<pre>${escapeHtml(code.join('\n'))}</pre>`); continue; }
    if (/^<\/?details>|^<summary>/.test(l)) { html.push(l); continue; }
    const inline = (t) => escapeHtml(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    if (/^# /.test(l)) html.push(`<h1>${inline(l.slice(2))}</h1>`);
    else if (/^## /.test(l)) html.push(`<h2>${inline(l.slice(3))}</h2>`);
    else if (/^> /.test(l)) html.push(`<div class="step">${inline(l.slice(2))}</div>`);
    else if (l.trim()) html.push(`<p>${inline(l)}</p>`);
  }
  return html.join('\n');
}
function findBrowser() {
  const c = process.env.MIRROR_BROWSER ? [process.env.MIRROR_BROWSER] : [];
  if (process.platform === 'win32') {
    // Looked up without regard to case: in a worker thread process.env is a plain copy, where
    // 'ProgramFiles' misses Windows' 'PROGRAMFILES' (Chrome was then not found and no PDF was made).
    const env = (name) => { const k = Object.keys(process.env).find((x) => x.toLowerCase() === name.toLowerCase()); return k ? process.env[k] : ''; };
    for (const base of [env('ProgramFiles'), env('ProgramFiles(x86)'), env('LOCALAPPDATA')]) {
      if (!base) continue;
      c.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') c.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium');
  else c.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  return c.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || '';
}
// Runs the browser without a window: prints a page to PDF or takes a picture.
function headless(args, timeoutMs) {
  const browser = findBrowser();
  if (!browser) throw new Error('No Chrome or Edge was found to make the file');
  // One kept profile in the bridge folder: a fresh profile costs the browser its first-run setup
  // (measured 2.7 s against 1.5 s a print on this laptop). A second print at the same time
  // finds it locked and uses a throwaway profile as before; a lock older than 3 min is stale.
  // Only for printing our own HTML files: a page picture of a live site must not come from a cache.
  let profile = path.join(bridgeDir(), 'headless_profile');
  const lock = profile + '.lock';
  let kept = false;
  try {
    if (!args.some((x) => String(x).startsWith('--print-to-pdf='))) throw new Error('fresh');
    fs.mkdirSync(bridgeDir(), { recursive: true });
    try { if (Date.now() - fs.statSync(lock).mtimeMs > 180000) fs.rmdirSync(lock); } catch {}
    fs.mkdirSync(lock); kept = true;
  } catch { profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-headless-')); }
  const light = ['--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--mute-audio', '--no-service-autorun', '--password-store=basic', '--disable-features=Translate,OptimizationHints,MediaRouter'];
  try {
    const r = spawnSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, ...light, ...args], { timeout: timeoutMs || 60000, stdio: 'ignore', windowsHide: true });
    return r.status;
  } finally { try { if (kept) fs.rmdirSync(lock); else fs.rmSync(profile, { recursive: true, force: true }); } catch {} }
}
const downloads = () => process.env.MIRROR_DOWNLOADS || path.join(os.homedir(), 'Downloads');
const safeName = (t) => String(t).replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'chat';
const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`; };
const PAGE_STYLE = 'body{font:14px/1.5 "Segoe UI",system-ui,sans-serif;max-width:860px;margin:24px auto;color:#1e1e1e;padding:0 16px}h1{font-size:22px}h2{font-size:15px;margin-top:22px;color:#0e639c}pre{background:#f3f3f3;padding:8px;white-space:pre-wrap;word-break:break-word;font:12px Consolas,monospace;border-radius:4px}code{background:#f3f3f3;padding:0 3px;border-radius:3px}.step{color:#555;border-left:3px solid #ccc;padding-left:8px;margin:6px 0}details{margin:4px 0 10px}';

// The session story (Phase 5): a short clean summary of a chat, task by task:
// what was asked, what changed (files, commits, tests) and how it ended.
function storyOf(file) {
  const tasks = tasksOf(entriesOf(readTail(file, 8 * 1024 * 1024)));
  const items = tasks.filter((t) => String(t.prompt || '').trim()).map((t) => ({ ...summaryOf(t), result: short(t.lastText || '', 400) }));
  const title = (chatMarkdown(file) || {}).title || 'Claude chat';
  const files = new Set(items.flatMap((i) => [...i.changed, ...i.created]));
  return { title, items, totals: { tasks: items.length, files: files.size, minutes: items.reduce((n, i) => n + i.minutes, 0), commits: items.reduce((n, i) => n + i.commits.length, 0) } };
}
function storyMarkdown(st) {
  const out = [`# ${st.title}`, '', `${st.totals.tasks} task${st.totals.tasks === 1 ? '' : 's'} · ${st.totals.files} file${st.totals.files === 1 ? '' : 's'} changed · ${st.totals.commits} commit${st.totals.commits === 1 ? '' : 's'} · about ${st.totals.minutes} min`, ''];
  st.items.forEach((i, n) => {
    out.push(`## ${n + 1}. ${i.prompt}`, '');
    out.push(`- **Changed:** ${[...i.changed, ...i.created].map(leaf).join(', ') || 'no files'}`);
    if (i.commits.length) out.push(`- **Commits:** ${i.commits.join('; ')}`);
    if (i.tests.length) out.push(`- **Tests:** ${i.tests.every((x) => x.passed) ? 'all passed' : `${i.tests.filter((x) => !x.passed).length} of ${i.tests.length} runs failed`}`);
    out.push(`- **Took:** about ${i.minutes} min${i.failed ? `, ${i.failed} step${i.failed > 1 ? 's' : ''} failed on the way` : ''}${i.done ? '' : ' (still running)'}`);
    if (i.result) out.push('', `> ${i.result.replace(/\n+/g, ' ')}`);
    out.push('');
  });
  return out.join('\n');
}
// The page a PDF is printed from: { html (a file to print, delete it after), pdf (where the PDF goes) },
// or { md } for Markdown (written already). The browser player prints the page with a browser it
// keeps open (pdf_printer.js); exportChat below starts one for each file.
function exportPage(file, format, outDir) {
  const { title, text } = format === 'story' ? (() => { const st = storyOf(file); return { title: st.title, text: storyMarkdown(st) }; })() : chatMarkdown(file);
  outDir = outDir || downloads();
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, `${format === 'story' ? 'Claude session story' : 'Claude chat'} - ${safeName(title)} - ${stamp()}`);
  if (format === 'md') { fs.writeFileSync(`${base}.md`, text); return { md: `${base}.md` }; }
  const htmlFile = path.join(os.tmpdir(), `mirror-export-${process.pid}-${threadId}-${crypto.randomBytes(4).toString('hex')}.html`);
  fs.writeFileSync(htmlFile, `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${require('./app_icon.js').faviconHtml()}<style>${PAGE_STYLE}</style></head><body>${require('./app_icon.js').brandHtml()}${mdToHtml(text)}</body></html>`);
  return { html: htmlFile, pdf: `${base}.pdf` };
}
function exportChat(file, format, outDir) {
  const page = exportPage(file, format, outDir);
  if (page.md) return page.md;
  const htmlFile = page.html; const base = page.pdf.replace(/\.pdf$/, '');
  try {
    headless([`--print-to-pdf=${base}.pdf`, '--no-pdf-header-footer', `file:///${htmlFile.replace(/\\/g, '/')}`], 90000);
  } finally { try { fs.unlinkSync(htmlFile); } catch {} }
  if (!fs.existsSync(`${base}.pdf`)) throw new Error('The browser did not make the PDF');
  return `${base}.pdf`;
}

// A picture of a web page or a local HTML file (the live preview).
function shot(target, out, width, height) {
  let url = String(target || '').trim();
  if (!url) throw new Error('No address or file');
  if (!/^(https?|file):/i.test(url)) {
    if (!fs.existsSync(url)) throw new Error(`Not found: ${url}`);
    url = `file:///${path.resolve(url).replace(/\\/g, '/')}`;
  }
  try { fs.unlinkSync(out); } catch {}
  headless([`--window-size=${Number(width) || 1280},${Number(height) || 800}`, '--hide-scrollbars', '--timeout=4000', `--screenshot=${out}`, url], 45000);
  if (!fs.existsSync(out)) throw new Error('The browser made no picture');
  return out;
}

// ------------------------------------------------------------------ weekly report
function weeklyData(days) {
  days = days || 7;
  const now = nowMs();
  const since = now - days * 86400000;
  const out = { since: new Date(since).toISOString(), until: new Date(now).toISOString(), tasks: 0, minutes: 0, cost: 0, tokens: 0, files: new Set(), commits: 0, testsRun: 0, testsFailed: 0, days: {}, projects: {}, list: [] };
  for (const r of listRecords(since)) {
    let text; try { text = r.size > 40 * 1024 * 1024 ? readTail(r.full, 40 * 1024 * 1024) : fs.readFileSync(r.full, 'utf8'); } catch { continue; }
    const entries = entriesOf(text);
    const project = leaf(projectOf(entries, r.folder));
    for (const t of tasksOf(entries)) {
      if (!t.start || t.start < since) continue;
      const s = summaryOf(t);
      const minutes = t.end > t.start ? (t.end - t.start) / 60000 : 0;
      out.tasks++; out.minutes += minutes; out.cost += t.cost; out.tokens += t.tokens;
      for (const f of [...s.changed, ...s.created]) out.files.add(f);
      out.commits += s.commits.length; out.testsRun += s.tests.length; out.testsFailed += s.tests.filter((x) => !x.passed).length;
      const day = new Date(t.start).toISOString().slice(0, 10);
      const d = out.days[day] || (out.days[day] = { tasks: 0, minutes: 0, cost: 0 });
      d.tasks++; d.minutes += minutes; d.cost += t.cost;
      const p = out.projects[project] || (out.projects[project] = { tasks: 0, minutes: 0, cost: 0 });
      p.tasks++; p.minutes += minutes; p.cost += t.cost;
      out.list.push({ prompt: s.prompt, project, minutes: Math.round(minutes), cost: round(t.cost), start: new Date(t.start).toISOString() });
    }
  }
  out.files = out.files.size;
  return out;
}
function weekly(outDir) {
  const w = weeklyData(7);
  const money = (n) => `$${n.toFixed(2)}`;
  const hours = (m) => (m >= 60 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m)} min`);
  const rows = (list) => list.map((t) => `<tr><td>${escapeHtml(t.prompt)}</td><td>${escapeHtml(t.project)}</td><td>${t.minutes} min</td><td>${money(t.cost)}</td></tr>`).join('');
  const dayRows = Object.keys(w.days).sort().map((d) => `<tr><td>${d}</td><td>${w.days[d].tasks}</td><td>${hours(w.days[d].minutes)}</td><td>${money(w.days[d].cost)}</td></tr>`).join('');
  const projRows = Object.entries(w.projects).sort((a, b) => b[1].minutes - a[1].minutes).map(([p, v]) => `<tr><td>${escapeHtml(p)}</td><td>${v.tasks}</td><td>${hours(v.minutes)}</td><td>${money(v.cost)}</td></tr>`).join('');
  const slow = [...w.list].sort((a, b) => b.minutes - a.minutes).slice(0, 8);
  const dear = [...w.list].sort((a, b) => b.cost - a.cost).slice(0, 8);
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Claude weekly report - Mirror for Claude</title>${require('./app_icon.js').faviconHtml()}<style>
:root{--bg:#fff;--fg:#1e1e1e;--muted:#666;--card:#f6f6f6;--line:#ddd}@media (prefers-color-scheme:dark){:root{--bg:#1e1e1e;--fg:#ccc;--muted:#999;--card:#252526;--line:#3c3c3c}}
body{background:var(--bg);color:var(--fg);font:14px/1.5 "Segoe UI",system-ui,sans-serif;max-width:960px;margin:24px auto;padding:0 16px}h1{font-size:22px}h2{font-size:16px;margin-top:28px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}.tile b{display:block;font-size:22px}.tile span{color:var(--muted);font-size:13px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:5px 6px;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}p.note{color:var(--muted);font-size:12px}</style></head><body>
${require('./app_icon.js').brandHtml()}<h1>Claude: the last 7 days</h1><p class="note">${new Date(w.since).toLocaleDateString()} to ${new Date(w.until).toLocaleDateString()}. Costs are API-price estimates (a subscription is not billed per token).</p>
<div class="tiles"><div class="tile"><b>${w.tasks}</b><span>tasks</span></div><div class="tile"><b>${hours(w.minutes)}</b><span>Claude worked</span></div><div class="tile"><b>${w.files}</b><span>files changed</span></div><div class="tile"><b>${w.commits}</b><span>commits</span></div><div class="tile"><b>${w.testsRun ? `${w.testsRun - w.testsFailed}/${w.testsRun}` : '0'}</b><span>test runs passed</span></div><div class="tile"><b>${money(w.cost)}</b><span>API-price estimate</span></div><div class="tile"><b>${(w.tokens / 1e6).toFixed(1)}M</b><span>tokens</span></div></div>
<h2>Per day</h2><table><tr><th>Day</th><th>Tasks</th><th>Time</th><th>Cost</th></tr>${dayRows || '<tr><td colspan="4">No tasks</td></tr>'}</table>
<h2>Per project</h2><table><tr><th>Project</th><th>Tasks</th><th>Time</th><th>Cost</th></tr>${projRows || '<tr><td colspan="4">No tasks</td></tr>'}</table>
<h2>Slowest tasks</h2><table><tr><th>Task</th><th>Project</th><th>Time</th><th>Cost</th></tr>${rows(slow)}</table>
<h2>Most expensive tasks</h2><table><tr><th>Task</th><th>Project</th><th>Time</th><th>Cost</th></tr>${rows(dear)}</table>
</body></html>`;
  outDir = outDir || path.join(here, 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `weekly ${stamp()}.html`);
  fs.writeFileSync(file, html);
  return file;
}

// ------------------------------------------------------------------ hand-off note
function handoff(file) {
  const entries = entriesOf(readTail(file, 6 * 1024 * 1024));
  const tasks = tasksOf(entries);
  const cwd = projectOf(entries.slice().reverse(), '') || (tasks[tasks.length - 1] || {}).cwd || '';
  const changed = new Set(); const commits = [];
  for (const t of tasks) { const s = summaryOf(t); for (const f of [...s.changed, ...s.created]) changed.add(f); commits.push(...s.commits); }
  const firstAsk = tasks.find((t) => t.prompt) || {};
  const last = tasks[tasks.length - 1] || {};
  const lastTodos = [...tasks].reverse().find((t) => t.todos);
  const open = lastTodos ? lastTodos.todos.filter((t) => t.status !== 'completed').map((t) => t.text) : [];
  const rel = (f) => (cwd && f.toLowerCase().startsWith(cwd.toLowerCase()) ? f.slice(cwd.length).replace(/^[\\/]/, '') : leaf(f));
  const lines = [
    `Project: ${leaf(cwd) || 'unknown'}, ${cwd}`,
    `Goal: ${short(firstAsk.prompt, 160)}`,
    `Done: ${tasks.length} task${tasks.length === 1 ? '' : 's'}${commits.length ? `; last commit ${commits[commits.length - 1]}` : ''}; last ask: ${short(last.prompt, 120)}`,
    `Next: ${open.length ? short(open.join('; '), 200) : (last.done ? short(last.lastText, 160) || 'continue from the last answer' : 'finish the last task (it was still running)')}`,
    `Key files: ${[...changed].slice(-6).map(rel).join(', ') || 'none changed'}`,
  ];
  return lines.join('\n');
}

// ------------------------------------------------------------------ undo snapshots
// A snapshot is a git commit object of every file that is not ignored, made
// with a separate index, kept under refs/mirror/snapshots/. It never touches
// HEAD, branches, the staging area or ignored files (.env and the like).
const snapFile = () => path.join(bridgeDir(), 'snapshots.json');
function git(cwd, args, env) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 }).trim();
}
function repoRoot(folder) { try { return git(folder, ['rev-parse', '--show-toplevel']).replace(/\//g, path.sep); } catch { return ''; } }
function treeOf(root) {
  const tmpIndex = path.join(os.tmpdir(), `mirror-index-${process.pid}-${threadId}-${Date.now()}`);
  try {
    // The real index is copied so unchanged files need not be read again,
    // WITH its own time: a copy stamped "now" made git trust its saved sizes
    // and times, and a file changed in the same instant with the same size
    // was missed (the Mac test on GitHub caught it: an undo of an undo
    // brought back the old a.txt).
    try {
      const real = path.resolve(root, git(root, ['rev-parse', '--git-path', 'index']));
      fs.copyFileSync(real, tmpIndex);
      const st = fs.statSync(real); fs.utimesSync(tmpIndex, st.atime, st.mtime);
    } catch {}
    git(root, ['add', '-A', '--', '.'], { GIT_INDEX_FILE: tmpIndex });
    return git(root, ['write-tree'], { GIT_INDEX_FILE: tmpIndex });
  } finally { try { fs.unlinkSync(tmpIndex); } catch {} }
}
function loadSnaps() { const s = readJson(snapFile()); return Array.isArray(s) ? s : []; }
function saveSnaps(list) { fs.mkdirSync(bridgeDir(), { recursive: true }); const tmp = `${snapFile()}.tmp`; fs.writeFileSync(tmp, JSON.stringify(list, null, 1)); fs.renameSync(tmp, snapFile()); }

function snapshot(folder, session, label) {
  const root = repoRoot(folder);
  if (!root) return { ok: false, why: 'not a git project' };
  const tree = treeOf(root);
  const list = loadSnaps();
  const mine = list.filter((s) => s.root === root);
  const newest = mine[mine.length - 1];
  if (newest && newest.tree === tree) return { ok: true, same: true, id: newest.id };
  let parent = '';
  try { parent = git(root, ['rev-parse', '--verify', '-q', 'HEAD']); } catch {}
  const commit = git(root, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `mirror snapshot: ${short(label, 80) || 'before a task'}`], { GIT_AUTHOR_NAME: 'Mirror snapshot', GIT_AUTHOR_EMAIL: 'snapshot@mirror.local', GIT_COMMITTER_NAME: 'Mirror snapshot', GIT_COMMITTER_EMAIL: 'snapshot@mirror.local' });
  const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  git(root, ['update-ref', `refs/mirror/snapshots/${id}`, commit]);
  const item = { id, root, commit, tree, session: session || '', label: short(label, 120), time: new Date(nowMs()).toISOString() };
  list.push(item);
  // Keep the newest 30 per project.
  const keepIds = new Set(); const perRoot = new Map();
  for (let i = list.length - 1; i >= 0; i--) { const n = (perRoot.get(list[i].root) || 0) + 1; perRoot.set(list[i].root, n); if (n <= 30) keepIds.add(list[i].id); }
  for (const s of list) if (!keepIds.has(s.id)) { try { git(s.root, ['update-ref', '-d', `refs/mirror/snapshots/${s.id}`]); } catch {} }
  saveSnaps(list.filter((s) => keepIds.has(s.id)));
  return { ok: true, id, root };
}
function snapshots(folder) {
  const root = folder ? repoRoot(folder) : '';
  return loadSnaps().filter((s) => !root || s.root === root).reverse();
}
function changesBetween(root, fromTree, toTree) {
  const out = git(root, ['diff', '--name-status', '--no-renames', fromTree, toTree]);
  const list = out ? out.split('\n').map((l) => { const [st, ...f] = l.split('\t'); return { status: st, file: f.join('\t') }; }) : [];
  return { added: list.filter((x) => x.status === 'A').map((x) => x.file), deleted: list.filter((x) => x.status === 'D').map((x) => x.file), changed: list.filter((x) => x.status !== 'A' && x.status !== 'D').map((x) => x.file) };
}
function undoPreview(id) {
  const s = loadSnaps().find((x) => x.id === id);
  if (!s) throw new Error('That snapshot was not found');
  const now = treeOf(s.root);
  // From now back to the snapshot: files added since will be removed, etc.
  const c = changesBetween(s.root, now, s.tree);
  return { id, root: s.root, label: s.label, time: s.time, willRestore: c.changed, willRecreate: c.added, willRemove: c.deleted, same: now === s.tree };
}
function undo(id) {
  const s = loadSnaps().find((x) => x.id === id);
  if (!s) throw new Error('That snapshot was not found');
  // First save how things are now, so the undo itself can be undone.
  const backup = snapshot(s.root, s.session, `before undo to ${s.label || s.id}`);
  const nowTree = treeOf(s.root);
  const c = changesBetween(s.root, nowTree, s.tree);
  const tmpIndex = path.join(os.tmpdir(), `mirror-undo-${process.pid}-${threadId}-${Date.now()}`);
  try {
    git(s.root, ['read-tree', s.tree], { GIT_INDEX_FILE: tmpIndex });
    git(s.root, ['checkout-index', '-a', '-f'], { GIT_INDEX_FILE: tmpIndex });
  } finally { try { fs.unlinkSync(tmpIndex); } catch {} }
  const removed = [];
  for (const f of c.deleted) {
    const full = path.join(s.root, f);
    try { fs.unlinkSync(full); removed.push(f); } catch {}
    // Folders left empty by the removal go too.
    let dir = path.dirname(full);
    while (dir.length > s.root.length) { try { fs.rmdirSync(dir); } catch { break; } dir = path.dirname(dir); }
  }
  return { ok: true, root: s.root, restored: c.changed.length + c.added.length, removed: removed.length, backupId: backup.id || '' };
}

// ------------------------------------------------------------------ changes of a task, file by file
// What a task changed since its snapshot (the one saved when you sent the
// message), each file with its diff, to keep or put back one by one.
function changes(id) {
  const s = loadSnaps().find((x) => x.id === id);
  if (!s) throw new Error('That snapshot was not found');
  const now = treeOf(s.root);
  const out = now === s.tree ? '' : git(s.root, ['diff', '--name-status', '--no-renames', s.tree, now]);
  const kept = new Set(((readJson(path.join(bridgeDir(), 'changes_kept.json')) || {})[id]) || []);
  const files = (out ? out.split('\n') : []).map((l) => { const [st, ...f] = l.split('\t'); return { file: f.join('\t'), status: st === 'A' ? 'added' : st === 'D' ? 'deleted' : 'changed' }; });
  for (const f of files) {
    let d = '';
    try { d = git(s.root, ['diff', '--no-color', '--no-renames', '-U2', s.tree, now, '--', f.file]); } catch {}
    const lines = d.split('\n');
    f.binary = /^Binary files /m.test(d);
    f.plus = lines.filter((x) => x.startsWith('+') && !x.startsWith('+++')).length;
    f.minus = lines.filter((x) => x.startsWith('-') && !x.startsWith('---')).length;
    f.diff = f.binary ? '' : lines.filter((x) => !/^(diff --git|index |--- |\+\+\+ )/.test(x)).slice(0, 300).join('\n');
    f.kept = kept.has(f.file);
  }
  return { id, root: s.root, label: s.label, time: s.time, files };
}
// Keep: only remembered, so the list can grey it out.
function keepFile(id, file) {
  const f = path.join(bridgeDir(), 'changes_kept.json');
  const all = readJson(f) || {}; const list = new Set(all[id] || []); list.add(String(file)); all[id] = [...list];
  fs.mkdirSync(bridgeDir(), { recursive: true }); fs.writeFileSync(f, JSON.stringify(all));
  return { ok: true };
}
// Put back one file as it was in the snapshot (a file the task made is
// removed). Only a file the task really changed can be named, and how things
// are now is saved first, so this can be undone like a whole undo.
function putBack(id, file) {
  const s = loadSnaps().find((x) => x.id === id);
  if (!s) throw new Error('That snapshot was not found');
  const c = changes(id);
  const f = c.files.find((x) => x.file === file);
  if (!f) throw new Error('That file was not changed by the task');
  const backup = snapshot(s.root, s.session, `before putting back ${file}`);
  const full = path.resolve(s.root, f.file);
  if (!full.startsWith(path.resolve(s.root) + path.sep)) throw new Error('That file is outside the project');
  if (f.status === 'added') {
    fs.unlinkSync(full);
    let dir = path.dirname(full);
    while (dir.length > s.root.length) { try { fs.rmdirSync(dir); } catch { break; } dir = path.dirname(dir); }
  } else {
    const tmpIndex = path.join(os.tmpdir(), `mirror-file-${process.pid}-${threadId}-${Date.now()}`);
    try {
      git(s.root, ['read-tree', s.tree], { GIT_INDEX_FILE: tmpIndex });
      git(s.root, ['checkout-index', '-f', '--', f.file], { GIT_INDEX_FILE: tmpIndex });
    } finally { try { fs.unlinkSync(tmpIndex); } catch {} }
  }
  return { ok: true, file: f.file, was: f.status, backupId: backup.id || '' };
}

// ------------------------------------------------------------------ off the main thread
// The browser player's server (mirror_web.js) runs the slow calls (git for undo and
// changes, reading big records for search / hand-off) in a worker thread: done in the
// server itself one click made every page, phone and the live link wait 0.1 to 1 s and
// more (measured 2026-12-03: changes 944 ms, search 785 ms, undo preview 727 ms of a
// frozen server). The terminal player and the hooks keep the plain calls above.
//   await smart.inWorker('changes', id)  -> same value as smart.changes(id)
const { isMainThread, parentPort, workerData, threadId = 0 } = (() => { try { return require('worker_threads'); } catch { return { isMainThread: true }; } })();
const IN_WORKER = new Set(['handoff', 'search', 'summary', 'status', 'exportChat', 'weekly', 'snapshots', 'undoPreview', 'undo', 'changes', 'keepFile', 'putBack', 'rewindPreview']);
const idleWorkers = [];
function inWorker(name, ...args) {
  if (!IN_WORKER.has(name)) return Promise.reject(new Error(`${name} cannot run apart`));
  let Worker; try { ({ Worker } = require('worker_threads')); } catch { Worker = null; }
  if (!Worker) { try { return Promise.resolve(module.exports[name](...args)); } catch (e) { return Promise.reject(e); } }
  return new Promise((done, fail) => {
    // A kept worker answers in ~1 ms; a new one costs ~40 ms (loading this file). Two are
    // kept; calls made together each get their own, so a long undo never holds a search.
    let w = idleWorkers.pop();
    if (!w) {
      w = new Worker(__filename, { workerData: { smartWorker: true } });
      w.on('exit', () => { const i = idleWorkers.indexOf(w); if (i >= 0) idleWorkers.splice(i, 1); });
      w.on('error', () => {});   // an idle worker that breaks must not end the server
      w.unref();
    }
    const finish = (reply) => {
      w.removeListener('error', broke);
      if (idleWorkers.length < 2) idleWorkers.push(w); else w.terminate();
      if (reply.error !== undefined) fail(new Error(reply.error)); else done(reply.value);
    };
    const broke = (e) => { w.removeListener('message', finish); fail(e); };
    w.once('message', finish); w.once('error', broke);
    w.postMessage({ name, args });
  });
}
if (!isMainThread && workerData && workerData.smartWorker) {
  parentPort.on('message', ({ name, args }) => {
    let reply; try { reply = { value: module.exports[name](...args) }; } catch (e) { reply = { error: String(e && e.message || e) }; }
    parentPort.postMessage(reply);
  });
}

// ------------------------------------------------------------------ rewind to a message
// The round arrow beside a message of yours in Claude's panel (VS Code 2.1.335) offers
// "Rewind code to here": the files go back to how they were when you sent that message.
// Here that is the undo snapshot saved when the message was sent (snapshot_hook.js, the
// same chat, within a minute after it); a message whose snapshot was skipped because
// nothing had changed uses the newest snapshot before it of the same project.
function rewindPoint(folder, session, time) {
  const at = Date.parse(time || '');
  if (!folder || !at) return null;
  const list = snapshots(folder).filter((s) => !/^before (undo|putting back)/.test(s.label || ''));
  const near = list.filter((s) => (!session || s.session === session) && Date.parse(s.time) >= at - 2000 && Date.parse(s.time) <= at + 60000)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))[0];
  return near || list.find((s) => Date.parse(s.time) <= at + 2000) || null;
}
// What a rewind would do, with line counts as VS Code's "Rewind code" box:
// "N lines will be removed and M lines will be added across K files".
function rewindPreview(folder, session, time) {
  const s = rewindPoint(folder, session, time);
  if (!s) return { ok: false, error: 'No checkpoint for this message. One is saved each time you send Claude a message in a git project.' };
  const p = undoPreview(s.id);
  let added = 0; let removed = 0; const files = [];
  if (!p.same) {
    const now = treeOf(s.root);
    const out = git(s.root, ['diff', '--numstat', '--no-renames', now, s.tree]);
    for (const l of out ? out.split('\n') : []) { const [a, r, ...f] = l.split('\t'); added += Number(a) || 0; removed += Number(r) || 0; files.push(f.join('\t')); }
  }
  return { ok: true, id: s.id, time: s.time, label: s.label, same: !!p.same, added, removed, files };
}

// ------------------------------------------------------------------ command line
module.exports = { danger, secrets, check, writtenText, priceOf, costOf, tasksOf, entriesOf, alertsOf, estimateOf, contextOf, summaryOf, status, summary, block, search, chatMarkdown, exportChat, exportPage, storyOf, storyMarkdown, weekly, weeklyData, handoff, snapshot, snapshots, undoPreview, undo, changes, keepFile, putBack, rewindPoint, rewindPreview, findBrowser, headless, repoRoot, unquoted, shot, inWorker };

if (require.main === module && isMainThread) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const print = (x) => process.stdout.write(typeof x === 'string' ? `${x}\n` : `${JSON.stringify(x)}\n`);
  try {
    switch (cmd) {
      case 'status': print(status(a)); break;
      case 'summary': print(summary(a)); break;
      case 'handoff': print(handoff(a)); break;
      case 'block': print(block()); break;
      case 'search': print(search(a, b)); break;
      case 'export': print(exportChat(a, b === 'md' || b === 'story' ? b : 'pdf', c)); break;
      case 'export-page': print(exportPage(a, b === 'md' || b === 'story' ? b : 'pdf', c)); break;
      case 'weekly': print(weekly(a)); break;
      case 'shot': print(shot(a, b, c, process.argv[6])); break;
      case 'danger': print(check(a, JSON.parse(b || '{}'), c)); break;
      case 'snapshot': print(snapshot(a, b, c)); break;
      case 'snapshots': print(snapshots(a)); break;
      case 'undo-preview': print(undoPreview(a)); break;
      case 'undo': print(undo(a)); break;
      case 'changes': print(changes(a)); break;
      case 'putback': print(putBack(a, b)); break;
      case 'keep': print(keepFile(a, b)); break;
      case 'rewind-preview': print(rewindPreview(a, b, c)); break;
      default: print('usage: node smart.js status|summary|handoff|block|search|export|weekly|danger|snapshot|snapshots|undo-preview|undo ...'); process.exit(2);
    }
  } catch (error) { print({ error: String(error && error.message || error) }); process.exit(1); }
}
