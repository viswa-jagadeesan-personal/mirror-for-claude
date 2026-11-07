// Runs one of the player's hooks the way Claude Code runs it from VS Code:
// a hidden child with the call on its input. Used with flash_watch.ps1 to
// check that no window flashes up when the user sends a message.
// Usage: node run_hook_like_claude.js <hook file> <cwd> [settings file] [call as JSON]
// (Without a call: a UserPromptSubmit message.)
const { spawn } = require('child_process');
const path = require('path');
const [hook, cwd, settings, callJson] = process.argv.slice(2);
const env = { ...process.env };
if (settings) env.MINI_PLAYER_SETTINGS = settings;
const child = spawn(process.execPath, [path.resolve(hook)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env });
let out = '';
child.stdout.on('data', d => { out += d; });
child.on('close', code => { console.log(`hook ended (code ${code}), printed ${out.length} characters`); });
// (A file holding the call works too: Windows PowerShell 5.1 strips the
// quotes out of JSON given to a program on its command line.)
const callText = callJson && require('fs').existsSync(callJson) ? require('fs').readFileSync(callJson, 'utf8') : callJson;
const call = callText ? { cwd, session_id: 'selftest-flash', ...JSON.parse(callText) } : { hook_event_name: 'UserPromptSubmit', session_id: 'selftest-flash', cwd, prompt: 'selftest flash check' };
child.stdin.end(JSON.stringify(call));
