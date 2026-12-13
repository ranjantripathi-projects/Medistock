'use strict';
// Background reminders, checked every hour. Each reminder is sent once (tracked in reminders_sent).
const config = require('./config');
const { one, all, run } = require('./db');
const { now, weekOf, daysTo } = require('./util');
const { planInfo } = require('./stores');
const { sendMail } = require('./mailer');

function once(storeId, kind, key) {
  if (one('SELECT 1 FROM reminders_sent WHERE store_id = ? AND kind = ? AND key = ?', storeId, kind, key)) return false;
  run('INSERT INTO reminders_sent (store_id, kind, key, sent_at) VALUES (?,?,?,?)', storeId, kind, key, now());
  return true;
}
const ownerEmail = s => one('SELECT email FROM users WHERE id = ?', s.owner_id)?.email;

async function runReminders() {
  const w = weekOf();
  const dow = new Date().getDay(); // 0 = Sunday
  const hour = new Date().getHours();
  for (const s of all('SELECT * FROM stores')) {
    const to = ownerEmail(s);
    if (!to) continue;
    const info = planInfo(s);
    const link = `${config.BASE_URL}/app`;
    try {
      // Weekly stock list: remind from Thursday 10am if this week's list is not out yet.
      if (info.active && (dow >= 4 || dow === 0) && hour >= 10) {
        const pub = one('SELECT 1 FROM publications WHERE store_id = ? AND week_start = ?', s.id, w.start);
        if (!pub && once(s.id, 'weekly', w.start))
          await sendMail(to, `${s.name}: this week's stock list is not published yet`, `Your customers see the stock list you publish each week. Publish this week's list (${w.start} to ${w.end}) from the dashboard: ${link}#publish`);
      }
      // Licence and pharmacist registration expiry: 30 days and 7 days before.
      for (const [tbl, label] of [['licences', 'Drug licence'], ['pharmacists', 'Pharmacist registration']]) {
        for (const r of all(`SELECT * FROM ${tbl} WHERE store_id = ? AND valid_until != ''`, s.id)) {
          const d = daysTo(r.valid_until);
          for (const at of [30, 7, 0]) if (d <= at && d > at - 7 && once(s.id, tbl, `${r.id}:${r.valid_until}:${at}`))
            await sendMail(to, `${s.name}: ${label} ${d < 0 ? 'has expired' : `expires in ${d} days`}`, `${label} ${r.number || r.reg_no || r.name} is valid until ${r.valid_until}. Upload the renewed copy in Settings › Licence so your store page stays verified: ${link}#settings`);
        }
      }
      // Plan or trial ending in 3 days.
      if (info.daysLeft !== null && info.daysLeft <= 3 && info.daysLeft > 0 && info.plan !== 'lifetime' && once(s.id, 'plan', `${info.plan}:${info.endsAt}`))
        await sendMail(to, `${s.name}: your ${info.name} ends in ${info.daysLeft} day${info.daysLeft > 1 ? 's' : ''}`, `Pick a plan to keep your store page and stock list online: ${link}#plan`);
    } catch (e) { console.error('[jobs] reminder failed for', s.id, e.message); }
  }
}

// Keeps a daily copy of the database in data/backups (last 14 days).
function backup() {
  const fs = require('fs'), path = require('path');
  const { db } = require('./db');
  const dir = path.join(config.DATA_DIR, 'backups');
  const file = path.join(dir, `medistock-${new Date().toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(file)) return;
  try { db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } catch (e) { console.error('[jobs] backup failed', e.message); return; }
  const files = fs.readdirSync(dir).filter(f => /^medistock-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for (const f of files.slice(0, -14)) fs.rmSync(path.join(dir, f));
}

function start() {
  const tick = () => { runReminders().catch(e => console.error('[jobs]', e)); backup(); };
  setTimeout(tick, 15e3).unref();
  setInterval(tick, 3600e3).unref();
}

module.exports = { start, runReminders, backup };
