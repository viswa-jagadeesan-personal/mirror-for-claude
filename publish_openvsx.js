#!/usr/bin/env node
// Publishes the VS Code add-on (vscode_button) to Open VSX (open-vsx.org).
//   node publish_openvsx.js            package + publish
//   node publish_openvsx.js --package  package only (dist/<namespace>.claude-mini-player-<v>.vsix), nothing sent
// Token: env OVSX_PAT, else the file ~/.mirror-for-claude/ovsx_token (never kept in this repo).
// Namespace: env OVSX_NAMESPACE, else "viswa-jagadeesan". Only the store copy gets this publisher;
// install.js keeps installing the local id local.claude-mini-player.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = __dirname;
const ns = process.env.OVSX_NAMESPACE || 'viswa-jagadeesan';
const packageOnly = process.argv.includes('--package');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(args, opts = {}) {
  const r = spawnSync(npx, ['--yes', ...args], { cwd: opts.cwd || root, encoding: 'utf8', shell: process.platform === 'win32', windowsHide: true, env: { ...process.env, ...(opts.env || {}) } });
  if (r.error) throw r.error;
  const out = (r.stdout || '') + (r.stderr || '');
  return { code: r.status, out };
}

function token() {
  if (process.env.OVSX_PAT) return process.env.OVSX_PAT.trim();
  const f = path.join(os.homedir(), '.mirror-for-claude', 'ovsx_token');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  return '';
}

// 1. Store copy of the add-on with publisher, links, readme and licence.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-ovsx-'));
try {
  const src = path.join(root, 'vscode_button');
  // Files only: the readme pictures (images/) are shown from GitHub on the store page.
  for (const f of fs.readdirSync(src)) if (fs.statSync(path.join(src, f)).isFile()) fs.copyFileSync(path.join(src, f), path.join(work, f));
  const pkg = JSON.parse(fs.readFileSync(path.join(work, 'package.json'), 'utf8'));
  const top = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  pkg.publisher = ns;
  pkg.repository = top.repository;
  pkg.homepage = top.homepage;
  pkg.bugs = { url: 'https://github.com/viswa-jagadeesan-personal/mirror-for-claude/issues' };
  fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  // The packer rewrites relative markdown links and pictures, not HTML <a href="...">;
  // on the store page those (CONTRIBUTING.md, LICENSE) led nowhere.
  const blob = 'https://github.com/viswa-jagadeesan-personal/mirror-for-claude/blob/HEAD/';
  // The store page is the add-on's own readme (vscode_button/README.md, with the store pictures).
  const readme = fs.readFileSync(path.join(src, 'README.md'), 'utf8')
    .replace(/href="(?![a-z]+:|#|\/)([^"]+)"/gi, (m, rel) => `href="${blob}${rel}"`);
  fs.writeFileSync(path.join(work, 'README.md'), readme);
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(work, 'LICENSE'));

  // 2. Package with Microsoft's own packer (relative readme pictures become GitHub links to vscode_button/).
  const pics = 'https://github.com/viswa-jagadeesan-personal/mirror-for-claude/raw/HEAD/vscode_button/';
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  const vsix = path.join(root, 'dist', `${ns}.${pkg.name}-${pkg.version}.vsix`);
  const p = run(['@vscode/vsce', 'package', '--no-dependencies', '--allow-missing-repository', '--baseImagesUrl', pics, '-o', vsix], { cwd: work });
  if (p.code !== 0 || !fs.existsSync(vsix)) { console.log(p.out); console.log('Packaging failed.'); process.exit(1); }
  console.log('Packaged: ' + vsix);
  if (packageOnly) process.exit(0);

  // 3. Namespace (once) and publish.
  const pat = token();
  if (!pat) { console.log('No token: set OVSX_PAT or put it in ~/.mirror-for-claude/ovsx_token'); process.exit(2); }
  const env = { OVSX_PAT: pat };
  const c = run(['ovsx', 'create-namespace', ns], { env });
  if (c.code !== 0 && !/already exists/i.test(c.out)) console.log('Namespace: ' + c.out.trim());
  const pub = run(['ovsx', 'publish', vsix], { env });
  console.log(pub.out.split(pat).join('***').trim());
  if (pub.code !== 0) process.exit(1);
  console.log(`Live soon at https://open-vsx.org/extension/${ns}/${pkg.name}`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
