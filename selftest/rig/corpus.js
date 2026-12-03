// Builds the test corpus from the real conversation records, and with it the
// "answer sheet": for every entry, what the conversation should show for it
// (the rules of Claude's panel in VS Code, written independently of the player).
//   node corpus.js <linesPerFile> <outDir>
const fs = require('fs');
const path = require('path');
const root = path.join(process.env.USERPROFILE, '.claude', 'projects');
const perFile = parseInt(process.argv[2] || '300', 10);
const outDir = process.argv[3];

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
const key = (s) => { const n = norm(s); return `${n.length}:${n.slice(0, 60)}`; };
// Text that Claude Code adds around what the user typed.
const stripWrappers = (s) => String(s)
  .replace(/<ide_opened_file>[\s\S]*?<\/ide_opened_file>/g, '')
  .replace(/<ide_selection>[\s\S]*?<\/ide_selection>/g, '')
  .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
  .replace(/<\/?pasted_content[^>]*>/g, '');

// The player shows all thinking pieces of one reply (same message id, nothing
// shown between them) as ONE "Thought for Ns" row, like Claude's panel.
let lastThought = '';
function expected(e) {
  const out = expectedRaw(e);
  if (out.length) lastThought = out[out.length - 1].k === 'thought' ? out[out.length - 1].msg || '' : '';
  return out.map(({ msg, ...rest }) => rest);
}
function expectedRaw(e) {
  const out = [];
  if (!e || e.isSidechain) return out;
  if (['ai-title', 'queue-operation', 'custom-title'].includes(e.type)) return out;
  // "Can't reach the API server" is shown as a grey note.
  if (e.type === 'system') { if (e.subtype === 'api_error' && e.error && e.error.formatted) out.push({ k: 'thought' }); return out; }
  if (e.isMeta || e.isCompactSummary) return out;
  if (e.attachment && e.attachment.type === 'queued_command') {
    let text = ''; let pictures = 0;
    const prompt = e.attachment.prompt;
    for (const b of Array.isArray(prompt) ? prompt : [prompt]) {
      if (typeof b === 'string') text += b + ' '; else if (b && b.type === 'text') text += b.text + ' '; else if (b && b.type === 'image') pictures++;
    }
    text = stripWrappers(text);
    if ((text.trim() && !text.trimStart().startsWith('<')) || (!text.trim() && pictures)) out.push({ k: 'user', t: key(text), p: pictures });
    return out;
  }
  if (e.type === 'assistant') {
    for (const b of (e.message && e.message.content) || []) {
      if (b.type === 'thinking') {
        const msg = (e.message && e.message.id) || '';
        const prev = out.length ? (out[out.length - 1].k === 'thought' ? out[out.length - 1].msg : '') : lastThought;
        if (!(msg && prev === msg)) out.push({ k: 'thought', msg });
      }
      else if (b.type === 'tool_use') out.push({ k: 'tool', id: b.id });
      else if (b.type === 'text' && String(b.text).trim()) {
        let w = String(b.text).trim(); if (w.length > 8000) w = w.slice(0, 8000) + '...';
        out.push({ k: 'claude', t: key(w) });
      }
    }
    return out;
  }
  if (e.type === 'user') {
    const c = e.message && e.message.content;
    let text = ''; let hasResult = false; let pictures = 0;
    if (typeof c === 'string') text = c;
    else for (const b of c || []) {
      if (b.type === 'text') text += b.text + ' ';
      else if (b.type === 'tool_result') hasResult = true;
      else if (b.type === 'image') pictures++;
    }
    text = stripWrappers(text);
    if (hasResult) return out;
    if (/^\[Request interrupted/.test(text.trim())) { out.push({ k: 'interrupted' }); return out; }
    if ((text.trim() && !text.trimStart().startsWith('<')) || (!text.trim() && pictures)) out.push({ k: 'user', t: key(text), p: pictures });
    return out;
  }
  return out;
}
// What state the player should be in after an entry (null: no change).
function stateAfter(e) {
  if (!e || e.isSidechain || e.isMeta || e.isCompactSummary) return null;
  if (e.type === 'assistant') {
    const m = e.message || {};
    if (['end_turn', 'stop_sequence'].includes(m.stop_reason) || m.model === '<synthetic>') return 'waiting';
    const asks = (m.content || []).some((b) => b.type === 'tool_use' && b.name === 'AskUserQuestion');
    return asks ? 'waiting' : 'working';
  }
  if (e.type === 'user') {
    const c = e.message && e.message.content;
    if (Array.isArray(c) && c.some((b) => b.type === 'tool_result')) return 'working';
    const got = expected(e);
    if (got.length && got[0].k === 'interrupted') return 'waiting';
    if (got.length && got[0].k === 'user') return 'working';
  }
  return null;
}

const files = [];
for (const folder of fs.readdirSync(root)) {
  const dir = path.join(root, folder);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) files.push(path.join(dir, f));
}
const corpus = fs.createWriteStream(path.join(outDir, 'corpus.jsonl'));
const sheet = [];
let total = 0;
for (const file of files) {
  const size = fs.statSync(file).size;
  // The end of the file (up to 14 MB of it), cut into whole lines.
  const take = Math.min(size, 14e6);
  const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(take); fs.readSync(fd, buf, 0, take, size - take); fs.closeSync(fd);
  let lines = buf.toString('utf8').split('\n').filter((l) => l.trim());
  if (take < size) lines = lines.slice(1);
  lines = lines.slice(-perFile);
  // A marker so the test can reset the player between files.
  sheet.push({ file: path.basename(file), reset: true }); lastThought = '';
  corpus.write(JSON.stringify({ type: 'rig-reset' }) + '\n');
  for (const line of lines) {
    let e = null; try { e = JSON.parse(line); } catch { }
    sheet.push({ len: line.length, want: expected(e), state: stateAfter(e), type: e && e.type });
    corpus.write(line + '\n'); total++;
  }
}
corpus.end(() => {
  fs.writeFileSync(path.join(outDir, 'sheet.json'), JSON.stringify(sheet));
  console.log(`corpus: ${files.length} files, ${total} entries, ${(fs.statSync(path.join(outDir, 'corpus.jsonl')).size / 1e6).toFixed(1)} MB`);
});
