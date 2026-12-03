// Publishes the articles in docs/launch/articles/ to dev.to through dev.to's own API
// (allowed by dev.to; uses the account's API key, never a password).
// Key: env DEVTO_API_KEY or the file ~/.mirror-for-claude/devto_key (dev.to Settings > Extensions > Generate API Key).
// One article per run, so they come out a day or more apart; what was published is kept in devto_published.json.
// node docs/launch/devto_publish.js          publish the next article
// node docs/launch/devto_publish.js --list   show what is published and what is next
// node docs/launch/devto_publish.js --draft  send the next one as an unpublished draft
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const DIR = path.join(__dirname, 'articles');
const DONE = path.join(__dirname, 'devto_published.json');
const done = fs.existsSync(DONE) ? JSON.parse(fs.readFileSync(DONE, 'utf8')) : {};
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.md')).sort();
const next = files.find(f => !done[f]);

if (process.argv.includes('--list')) {
  for (const f of files) console.log((done[f] ? 'published  ' + (done[f].url || 'link unknown') : 'waiting    ') + '  ' + f);
  process.exit(0);
}
if (!next) { console.log('All articles are published.'); process.exit(0); }

const keyFile = path.join(os.homedir(), '.mirror-for-claude', 'devto_key');
const key = (process.env.DEVTO_API_KEY || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8') : '')).trim();
if (!key) { console.log('No dev.to API key yet. Save it in ' + keyFile + ' (dev.to Settings > Extensions > Generate API Key).'); process.exit(2); }

let body = fs.readFileSync(path.join(DIR, next), 'utf8');
// A draft is not marked as published here, so the next run still publishes it.
const draft = process.argv.includes('--draft');
if (draft) body = body.replace(/^published: true(?=\r?$)/m, 'published: false');
const data = JSON.stringify({ article: { body_markdown: body } });
const req = https.request({ host: 'dev.to', path: '/api/articles', method: 'POST', family: 4,
  headers: { 'api-key': key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'user-agent': 'mirror-for-claude-launch' } }, res => {
  let out = '';
  res.on('data', c => out += c);
  res.on('end', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      let a = {};
      try { a = JSON.parse(out); } catch (e) {}
      if (draft) { console.log('Draft saved on dev.to: ' + (a.url || 'see your dev.to Dashboard') + ' (not marked as published here).'); return; }
      done[next] = { id: a.id, url: a.url, at: new Date().toISOString() };
      fs.writeFileSync(DONE, JSON.stringify(done, null, 2) + '\n');
      console.log('Published: ' + (a.url || next + ' (see your dev.to Dashboard for the link)'));
    } else { console.log('dev.to answered ' + res.statusCode + ': ' + out.slice(0, 300)); process.exit(1); }
  });
});
req.setTimeout(30000, () => req.destroy(new Error('no answer in 30 s')));
req.on('error', e => { console.log('Could not reach dev.to: ' + e.message); process.exit(1); });
req.end(data);
