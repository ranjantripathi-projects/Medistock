'use strict';
// MediStock Windows syncer: watches the stock file your billing software exports and sends it
// to your MediStock store whenever it changes. Needs Node.js 18 or newer. No other installs.
//
// Settings come from syncer/config.json (see config.example.json) or command-line options:
//   node syncer.js --server https://your-site --token ms_xxx --file "C:\Marg\stock.xlsx" [--publish] [--every 5]
const fs = require('fs');
const path = require('path');

function args() {
  const a = {}; const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '--publish') a.publish = true;
    else if (v[i] === '--once') a.once = true;
    else if (v[i].startsWith('--')) a[v[i].slice(2)] = v[++i];
  }
  return a;
}
const cfgFile = path.join(__dirname, 'config.json');
const cfg = Object.assign({ every: 5, publish: false }, fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : {}, args());
for (const k of ['server', 'token', 'file']) if (!cfg[k]) { console.error(`Missing "${k}". Fill syncer/config.json or pass --${k}.`); process.exit(1); }
cfg.server = cfg.server.replace(/\/$/, '');
if (!/^https:\/\//.test(cfg.server) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(cfg.server)) console.warn('Warning: use an https:// address so your key is sent safely.');

const log = (...m) => console.log(new Date().toLocaleString('en-IN'), ...m);
let lastSent = '';

async function send() {
  let st;
  try { st = fs.statSync(cfg.file); } catch { log('File not found yet:', cfg.file); return; }
  const sig = `${st.size}:${st.mtimeMs}`;
  if (sig === lastSent) return;
  // Wait until the billing software has finished writing the file.
  await new Promise(r => setTimeout(r, 3000));
  let data;
  try {
    const st2 = fs.statSync(cfg.file);
    if (st2.size !== st.size || st2.mtimeMs !== st.mtimeMs) return; // still being written; try next time
    data = fs.readFileSync(cfg.file);
  } catch (e) { log('File is busy or was moved, will try again:', e.code || e.message); return; }
  const fd = new FormData();
  fd.append('file', new Blob([data]), path.basename(cfg.file));
  if (cfg.publish) fd.append('publish', '1');
  try {
    const r = await fetch(`${cfg.server}/api/sync/stock${cfg.publish ? '?publish=1' : ''}`, { method: 'POST', headers: { authorization: `Bearer ${cfg.token}` }, body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { log('Not accepted:', j.error || r.status); if (r.status === 401) process.exitCode = 1; return; }
    lastSent = sig;
    log(`Sent ${path.basename(cfg.file)}: ${j.rows} rows${j.issues ? `, ${j.issues} rows with problems` : ''}${j.published ? ', weekly list published' : ''}.`);
  } catch (e) { log('Could not reach the server:', e.message, '(will try again)'); }
}

log(`MediStock syncer watching ${cfg.file} every ${cfg.every} min. Keep this window open.`);
const safeSend = () => send().catch(e => log('Unexpected problem, will try again:', e.message));
safeSend().then(() => { if (cfg.once) process.exit(process.exitCode || 0); });
if (!cfg.once) setInterval(safeSend, Math.max(1, +cfg.every) * 60e3);
