// Runs before `npm pack` / `npm publish` (package.json "prepack"): every file
// the app loads at run time must be in package.json "files", or the npm copy
// breaks (1.5.0 shipped without bookmarks.js and the browser player would not
// start). Checks two things:
//  1. each tracked top-level file is listed (except the ones left out on purpose);
//  2. every require('./x') in the listed .js files points at a listed file.
// node selftest/npm_files_check.js [--fix]   (--fix adds the missing names)
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkgFile = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
// Kept out of the package on purpose: repo notes, maintainer tools, npm's own files.
const LEFT_OUT = /^(\.|CLAUDE\.md$|CONTRIBUTING\.md$|stats(_page)?\.js$|publish_openvsx\.js$|package\.json$|README\.md$|LICENSE$)/;

const listed = new Set(pkg.files);
const tracked = execSync('git ls-files', { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !f.includes('/'));
const missing = tracked.filter((f) => !LEFT_OUT.test(f) && !listed.has(f));

const shipped = (f) => listed.has(f) || pkg.files.some((d) => d.endsWith('/') && f.startsWith(d)) || ['package.json', 'README.md', 'LICENSE'].includes(f);
const broken = [];
for (const f of pkg.files.filter((x) => x.endsWith('.js'))) {
  let text = '';
  try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { broken.push(`${f} (listed but not found)`); continue; }
  for (const m of text.matchAll(/require\(\s*['"]\.\/([^'"]+)['"]\s*\)/g)) {
    let dep = m[1];
    if (!/\.(js|json)$/.test(dep)) dep += '.js';
    if (!shipped(dep) && !missing.includes(dep)) broken.push(`${f} needs ${dep}`);
  }
}

if (process.argv.includes('--fix') && missing.length) {
  const dirs = pkg.files.filter((x) => x.endsWith('/'));
  pkg.files = [...new Set([...pkg.files.filter((x) => !x.endsWith('/')), ...missing])].sort().concat(dirs);
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`added to package.json files: ${missing.join(' ')}`);
} else if (missing.length) {
  console.error(`npm package would miss: ${missing.join(' ')}  (run node selftest/npm_files_check.js --fix)`);
}
if (broken.length) console.error(`broken requires: ${broken.join('; ')}`);
if ((missing.length && !process.argv.includes('--fix')) || broken.length) process.exit(1);
console.log(`npm files check: ${pkg.files.length} entries, all run-time files listed`);
