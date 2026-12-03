// Reads the newest steps of one Claude chat record (a .jsonl file in
// ~/.claude/projects) as a short list for the players: the user's messages,
// Claude's replies, steps (tools) with their done / failed state, thinking.
// Plain Node, used by mirror.js (terminal) and mirror_web.js (window, any system).
const fs = require('fs');
let plain = null; try { plain = require('./plain.js'); } catch {}

const leaf = (p) => String(p || '').split(/[\\/]/).pop();

function readTail(file, bytes) {
  try {
    const st = fs.statSync(file); const start = Math.max(0, st.size - bytes);
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(st.size - start);
    fs.readSync(fd, buf, 0, buf.length, start); fs.closeSync(fd);
    let text = buf.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
    return text;
  } catch { return null; }
}

function cleanUserText(words) {
  return String(words || '').replace(/<(ide_[a-z_]+|system-reminder|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g, ' ').trim();
}

// max: how many items to keep (the newest). detail: also keep a step's full
// input and the first lines of its result (the window player shows them).
// The whole result of one step (up to 200 KB), for "Show the whole step".
function fullOutput(file, toolId) {
  const text = readTail(file, 8 * 1024 * 1024);
  if (text === null || !toolId) return null;
  for (const line of text.split('\n')) {
    if (!line.includes(toolId)) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const content = e.message && e.message.content;
    for (const b of Array.isArray(content) ? content : []) {
      if (b.type !== 'tool_result' || b.tool_use_id !== toolId) continue;
      const out = typeof b.content === 'string' ? b.content : (Array.isArray(b.content) ? b.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : '');
      return String(out || '').slice(0, 200000);
    }
  }
  return null;
}
function recent(file, max, detail) {
  const text = readTail(file, detail ? 400 * 1024 : 200 * 1024);
  if (text === null) return [];
  const items = []; const tools = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || e.isMeta || e.isCompactSummary) continue;
    const content = e.message && e.message.content;
    if (e.type === 'user') {
      if (typeof content === 'string' || (Array.isArray(content) && content.some((b) => b.type === 'text'))) {
        const words = typeof content === 'string' ? content : content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
        const clean = cleanUserText(words);
        // As Claude's panel: "Interrupted" / "Tool interrupted" (the window player shows it in italics, without a dot).
        if (/^\[Request interrupted/.test(clean)) items.push({ kind: 'note', interrupt: true, text: /for tool use/.test(clean) ? 'Tool interrupted' : 'Interrupted' });
        else if (clean && !clean.startsWith('<')) items.push({ kind: 'user', text: clean, time: e.timestamp || '', uuid: e.uuid || '' });
      }
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'tool_result' && tools.has(b.tool_use_id)) {
          const t = tools.get(b.tool_use_id); t.done = true; t.failed = !!b.is_error;
          if (detail) {
            const out = typeof b.content === 'string' ? b.content
              : (Array.isArray(b.content) ? b.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : '');
            const all = String(out || '');
            t.output = all.split('\n').slice(0, 8).join('\n').slice(0, 1200);
            // Cut: the page's "Show the whole step" asks for the rest (fullOutput).
            if (t.output.length < all.length) { t.cut = true; t.id = b.tool_use_id; }
          }
        }
      }
    } else if (e.type === 'assistant') {
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'text' && String(b.text || '').trim()) items.push({ kind: 'claude', text: b.text.trim(), time: e.timestamp || '', uuid: e.uuid || '', mid: (e.message && e.message.id) || e.uuid || '' });
        else if (b.type === 'tool_use') {
          const inp = b.input || {};
          const about = inp.description || (inp.file_path ? leaf(inp.file_path) : '') || inp.pattern || inp.query || inp.url || '';
          const t = { kind: 'tool', name: String(b.name || '').replace(/^mcp__(claude_ai_)?/, '').replace(/__/g, ' '), text: about, done: false };
          // Plain words and what the step does to the computer (plain.js, the same in every player).
          if (plain) { t.step = plain.stepWords(b.name, inp); t.impact = plain.impact(b.name, inp); }
          if (detail) t.input = String(inp.command || inp.file_path || inp.pattern || inp.url || inp.query || '').slice(0, 2000);
          tools.set(b.id, t); items.push(t);
        } else if (b.type === 'thinking') {
          // "Thought for 4s" as Claude's panel, from the record's own time; one reply's
          // pieces (an empty one holding the time, then the summary) make one row.
          const msg = (e.message && e.message.id) || '';
          const last = items[items.length - 1];
          const has = typeof e.thinkingDurationMs === 'number';
          if (last && last.kind === 'thought' && msg && last.msg === msg) {
            if (has) last.ms = (last.ms || 0) + e.thinkingDurationMs;
          } else items.push({ kind: 'thought', msg, ms: has ? e.thinkingDurationMs : null });
          const it = items[items.length - 1];
          it.text = it.ms == null ? 'Thinking' : 'Thought for ' + Math.max(1, Math.round(it.ms / 1000)) + 's';
        }
      }
    }
  }
  return items.filter((it, i) => !(it.kind === 'thought' && items[i + 1] && items[i + 1].kind === 'thought')).slice(-max);
}

module.exports = { recent, fullOutput, cleanUserText };
