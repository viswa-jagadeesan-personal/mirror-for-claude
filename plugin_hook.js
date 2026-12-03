// Runs one of Mirror for Claude's hooks when it is installed as a Claude Code
// plugin (/plugin install mirror-for-claude). If the normal installer
// (install.js) already put the hooks into settings.json, it left the note
// <Claude's folder>/mirror-for-claude.json, and those hooks do the work:
// this one then says nothing, so a request is never shown twice.
const fs = require('fs');
const os = require('os');
const path = require('path');

const allowed = ['question_hook.js', 'permission_hook.js', 'compact_hook.js', 'failure_hook.js', 'guard_hook.js', 'snapshot_hook.js'];
const file = process.argv[2];
if (!allowed.includes(file)) process.exit(0);
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
if (fs.existsSync(path.join(configDir, 'mirror-for-claude.json'))) process.exit(0);
require(path.join(__dirname, file));
