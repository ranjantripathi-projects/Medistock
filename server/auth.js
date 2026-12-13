'use strict';
// Passwordless login: we email a 6-digit code, the person types it, we set a session cookie.
const crypto = require('crypto');
const config = require('./config');
const { one, run, insert } = require('./db');
const { uid, token, hmac, now, bad } = require('./util');
const { sendMail } = require('./mailer');

const COOKIE = 'ms_session';
const SESSION_DAYS = 30;
const CODE_MINUTES = 10;

// Simple in-memory rate limiter: at most `max` hits per key per window.
const hits = new Map();
const MAX_KEYS = 50000; // keeps memory bounded even if someone rotates emails or addresses
function limit(key, max, windowMs) {
  const t = now(), arr = (hits.get(key) || []).filter(x => t - x < windowMs);
  if (!hits.has(key) && hits.size >= MAX_KEYS) hits.delete(hits.keys().next().value); // drop the oldest key
  if (arr.length >= max) bad('Too many attempts. Please wait a few minutes and try again.', 429);
  arr.push(t); hits.set(key, arr);
}
setInterval(() => { const t = now(); for (const [k, v] of hits) if (!v.some(x => t - x < 3600e3)) hits.delete(k); }, 600e3).unref();

const validEmail = e => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);

async function requestCode(emailRaw, ip) {
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!validEmail(email)) bad('Please enter a valid email address.');
  limit('code:' + email, 5, 15 * 60e3);
  limit('codeip:' + ip, 20, 15 * 60e3);
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  run('INSERT INTO login_codes (email, code_hash, expires_at, attempts) VALUES (?,?,?,0) ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0',
    email, hmac(email + ':' + code), now() + CODE_MINUTES * 60e3);
  const sent = await sendMail(email, `${config.APP_NAME} login code: ${code}`,
    `Your ${config.APP_NAME} login code is ${code}\n\nIt works for ${CODE_MINUTES} minutes. If you did not ask for it, ignore this email.`);
  if (!config.DEV_MODE && !sent.sent) bad('We could not send the email right now. Please try again in a few minutes.', 503);
  if (config.DEV_MODE) console.log(`[dev] login code for ${email}: ${code}`);
  return config.DEV_MODE ? { devCode: code } : {};
}

function verifyCode(emailRaw, codeRaw, ip) {
  const email = String(emailRaw || '').trim().toLowerCase();
  const code = String(codeRaw || '').replace(/\D/g, '');
  limit('verifyip:' + ip, 30, 15 * 60e3);
  const row = one('SELECT * FROM login_codes WHERE email = ?', email);
  if (!row || row.expires_at < now()) bad('This code has expired. Ask for a new one.');
  if (row.attempts >= 5) bad('Too many wrong codes. Ask for a new one.');
  const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hmac(email + ':' + code)));
  if (!ok) { run('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?', email); bad('That code is not right. Check the email and try again.'); }
  run('DELETE FROM login_codes WHERE email = ?', email);
  let user = one('SELECT * FROM users WHERE email = ?', email);
  if (!user) {
    user = { id: uid(), email, name: '', lang: 'en', is_admin: config.ADMIN_EMAILS.includes(email) ? 1 : 0, created_at: now() };
    insert('users', user);
  } else if (config.ADMIN_EMAILS.includes(email) && !user.is_admin) {
    run('UPDATE users SET is_admin = 1 WHERE id = ?', user.id); user.is_admin = 1;
  }
  // Accept any pending staff invitations for this email.
  for (const inv of require('./db').all('SELECT * FROM invites WHERE email = ?', email)) {
    run('INSERT OR IGNORE INTO store_members (store_id, user_id, role, created_at) VALUES (?,?,?,?)', inv.store_id, user.id, 'staff', now());
    run('DELETE FROM invites WHERE id = ?', inv.id);
  }
  const t = token();
  insert('sessions', { token_hash: hmac(t), user_id: user.id, created_at: now(), expires_at: now() + SESSION_DAYS * 864e5 });
  return { user, token: t };
}

function setCookie(res, t) {
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: config.COOKIE_SECURE, maxAge: SESSION_DAYS * 864e5, path: '/' });
}
function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === COOKIE) return decodeURIComponent(part.slice(i + 1).trim()); }
  return '';
}
// Attaches req.user when a valid session cookie is present.
function loadUser(req, _res, next) {
  const t = readCookie(req);
  if (t) {
    const s = one('SELECT * FROM sessions WHERE token_hash = ?', hmac(t));
    if (s && s.expires_at > now()) req.user = one('SELECT * FROM users WHERE id = ?', s.user_id);
  }
  next();
}
function logout(req, res) {
  const t = readCookie(req);
  if (t) run('DELETE FROM sessions WHERE token_hash = ?', hmac(t));
  res.clearCookie(COOKIE, { path: '/' });
}
const requireUser = (req, _res, next) => (req.user ? next() : next(Object.assign(new Error('Please log in.'), { status: 401 })));
const requireAdmin = (req, _res, next) => (req.user && req.user.is_admin ? next() : next(Object.assign(new Error('Admins only.'), { status: 403 })));

// Blocks cross-site form posts: every state-changing API call must send this header (fetch does).
function csrf(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'medistock') return next(Object.assign(new Error('Bad request.'), { status: 403 }));
  next();
}

setInterval(() => { run('DELETE FROM sessions WHERE expires_at < ?', now()); run('DELETE FROM login_codes WHERE expires_at < ?', now()); }, 3600e3).unref();

module.exports = { validEmail, requestCode, verifyCode, setCookie, loadUser, logout, requireUser, requireAdmin, csrf, limit };
