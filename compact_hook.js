// Runs just before Claude Code compacts a chat (a PreCompact hook in
// ~/.claude/settings.json). It leaves a note in bridge/compacting/ so the
// player's chat list can show "Compacting" until the record shows the
// compaction is over. It never blocks or changes the compaction.
// Plain Node with no Windows-only parts, so it works on Mac and Linux too.
const fs = require('fs');
const path = require('path');

const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
const folder = path.join(bridge, 'compacting');

let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const call = JSON.parse(raw);
    const session = String(call.session_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!session) return;
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${session}.json`), JSON.stringify({
      session, transcript: call.transcript_path || '', trigger: call.trigger || '', time: new Date().toISOString(),
    }));
    // Notes older than a day are from chats long gone.
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      try { if (Date.now() - fs.statSync(file).mtimeMs > 86400000) fs.unlinkSync(file); } catch {}
    }
  } catch {}
});
