'use strict';
// One-step setup: checks Node.js, installs libraries, creates .env, and optionally loads demo data,
// runs the tests and starts MediStock. Uses only Node's built-in modules, so it runs before `npm install`.
//
// Usage:  node scripts/setup.js [--admin you@example.com] [--demo] [--test] [--start]
//   --admin EMAIL  put this email in ADMIN_EMAILS (only when .env is created, or if it still has the example value)
//   --demo         load the demo store (log in as demo@example.com)
//   --test         run the automatic tests
//   --start        start MediStock at the end (stop it with Ctrl + C)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = f => args.includes(f);
const val = f => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

function step(msg) { console.log('\n== ' + msg); }
function fail(msg) { console.error('\nSETUP FAILED: ' + msg); process.exit(1); }
function sh(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit', shell: isWin });
  return r.status === 0;
}

// 1. Node version
step('Checking Node.js');
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) fail(`Node.js ${process.versions.node} is too old. Install Node.js 22.13 or newer (LTS) from https://nodejs.org and run this again.`);
console.log('Node.js ' + process.versions.node + ': OK');

// 2. Libraries
step('Installing libraries (npm install)');
if (fs.existsSync(path.join(ROOT, 'node_modules', 'express')) && fs.existsSync(path.join(ROOT, 'node_modules', 'xlsx'))) {
  console.log('Already installed: OK');
} else if (!sh(npm, ['install', '--no-audit', '--no-fund'])) {
  fail('npm install did not finish. Check your internet connection and run this again. (The xlsx library downloads from cdn.sheetjs.com.)');
}

// 3. Settings file
step('Settings file (.env)');
const envPath = path.join(ROOT, '.env');
const admin = val('--admin');
if (admin && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin)) fail('--admin must be an email address.');
let env;
if (!fs.existsSync(envPath)) {
  env = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  env = env.replace(/^SECRET=.*$/m, 'SECRET=' + crypto.randomBytes(32).toString('hex'));
  console.log('Created .env with a new random SECRET (DEV_MODE=true for testing on this computer).');
} else {
  env = fs.readFileSync(envPath, 'utf8');
  console.log('.env already exists: keeping your settings.');
}
if (admin && (/^ADMIN_EMAILS=(you@example\.com)?\s*$/m.test(env) || !/^ADMIN_EMAILS=/m.test(env))) {
  env = /^ADMIN_EMAILS=/m.test(env) ? env.replace(/^ADMIN_EMAILS=.*$/m, 'ADMIN_EMAILS=' + admin) : env + '\nADMIN_EMAILS=' + admin + '\n';
  console.log('Admin email set to ' + admin);
}
fs.writeFileSync(envPath, env);

// 4. Demo data
if (flag('--demo')) {
  step('Loading demo store');
  if (!sh(process.execPath, ['--no-warnings', 'scripts/seed-demo.js', 'demo@example.com'])) fail('Could not load the demo data.');
}

// 5. Tests
if (flag('--test')) {
  step('Running tests (npm test)');
  if (!sh(npm, ['test'])) fail('Some tests failed. See the lines marked "not ok" above.');
  console.log('All tests passed.');
}

const port = (env.match(/^PORT=(\d+)/m) || [])[1] || '3000';
console.log(`\nSetup complete.\n  Start:   npm start\n  Open:    http://localhost:${port}\n  Log in:  ${flag('--demo') ? 'demo@example.com (demo store) or ' : ''}${admin || 'your email'} — in test mode the 6-digit code fills in by itself.`);

// 6. Start
if (flag('--start')) {
  step(`Starting MediStock on http://localhost:${port} (press Ctrl + C to stop)`);
  const child = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, stdio: 'inherit' });
  child.on('exit', code => process.exit(code || 0));
  process.on('SIGINT', () => child.kill('SIGINT'));
}
