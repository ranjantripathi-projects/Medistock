'use strict';
// Checks the project is safe to publish publicly: no secrets, no shop data, licence filled in, tests pass.
// Usage: npm run check-publish        (add -- --skip-tests to skip the tests)
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const problems = [], warnings = [];
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });

let files;
try { files = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean); }
catch { console.error('This folder is not a Git repository, or Git is not installed.'); process.exit(1); }

// 1. Files that must never be published.
const banned = [/^\.env$/, /^\.env\./, /^data\//, /^node_modules\//, /^syncer\/config\.json$/, /\.db$/, /\.sqlite$/, /\.log$/];
for (const f of files) if (banned.some(r => r.test(f)) && f !== '.env.example') problems.push(`Must not be published: ${f}`);
if (!fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').includes('.env')) problems.push('.gitignore does not exclude .env');

// 2. Secrets inside files.
const patterns = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/, 'Anthropic API key'],
  [/AKIA[0-9A-Z]{16}/, 'AWS access key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/gh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/^\s*(SMTP_PASS|ANTHROPIC_API_KEY|SECRET)=(?!$|change-me|the-16-letter|sk-ant-\.\.\.|<)\S+/m, 'filled-in secret setting'],
];
for (const f of files) {
  const p = path.join(ROOT, f);
  let st; try { st = fs.statSync(p); } catch { continue; }
  if (!st.isFile() || st.size > 2e6 || /\.(png|jpe?g|gif|webp|ico|xlsx|zip)$/i.test(f)) continue;
  const text = fs.readFileSync(p, 'utf8');
  for (const [re, what] of patterns) if (re.test(text)) problems.push(`Possible ${what} in ${f}`);
}

// 3. Licence holder.
const lic = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
if (/Copyright \(c\) \d{4} MediStock contributors/.test(lic)) warnings.push('LICENSE still says "MediStock contributors". Put the owner\'s name in it (or keep it, which is allowed).');

// 4. Git identity used for new commits.
try {
  const email = git('config', 'user.email').trim();
  if (!email) warnings.push('git user.email is not set.');
  else if (!/noreply\.github\.com$/.test(email)) warnings.push(`New commits will publicly show the email ${email}. Use the GitHub "noreply" address to keep it private.`);
} catch { warnings.push('git user.email is not set.'); }

// 5. Tests.
if (!process.argv.includes('--skip-tests')) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
  const out = (r.stdout || '') + (r.stderr || '');
  const pass = (out.match(/^# pass (\d+)/m) || [])[1], fail = (out.match(/^# fail (\d+)/m) || [])[1];
  if (r.status !== 0) problems.push(`Tests failed (${fail || '?'} failing). Run npm test to see which.`);
  else console.log(`Tests: ${pass} passed.`);
}

for (const w of warnings) console.log('WARNING: ' + w);
if (problems.length) { for (const p of problems) console.log('PROBLEM: ' + p); console.log('\nNot safe to publish yet. Fix the problems above.'); process.exit(1); }
console.log(`\nChecked ${files.length} files: safe to publish.`);
