'use strict';
// Makes an email an admin (can check licences, approve payments, load the medicine list).
// Usage: npm run make-admin -- you@example.com
const { one, run, insert } = require('../server/db');
const { uid, now } = require('../server/util');
const email = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error('Usage: npm run make-admin -- you@example.com'); process.exit(1); }
const u = one('SELECT * FROM users WHERE email = ?', email);
if (u) run('UPDATE users SET is_admin = 1 WHERE id = ?', u.id);
else insert('users', { id: uid(), email, name: '', lang: 'en', is_admin: 1, created_at: now() });
console.log(`${email} is now an admin. Log in at /login with this email.`);
