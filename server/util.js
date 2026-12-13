'use strict';
const crypto = require('crypto');
const config = require('./config');

const uid = () => crypto.randomBytes(9).toString('base64url');
const token = (n = 32) => crypto.randomBytes(n).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const hmac = s => crypto.createHmac('sha256', config.SECRET).update(String(s)).digest('hex');
const now = () => Date.now();
const r2 = n => Math.round((+n || 0) * 100) / 100;
const pad = n => String(n).padStart(2, '0');

// HTML-escape any value before putting it into a page.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => '₹' + (+n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Local (Indian time) dates as YYYY-MM-DD.
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
// Monday-to-Sunday week containing the date.
function weekOf(d = new Date()) {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  const e = new Date(s); e.setDate(e.getDate() + 6);
  return { start: ymd(s), end: ymd(e) };
}
// Medicine expiry is stored as YYYY-MM and means the last day of that month.
// Licence and registration dates are full YYYY-MM-DD dates and mean that exact day.
const expEnd = e => { const [y, m] = String(e).split('-').map(Number); return new Date(y, m, 0); };
const dateOf = e => (/^\d{4}-\d{2}-\d{2}$/.test(String(e)) ? parseYmd(e) : expEnd(e));
const daysTo = e => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((dateOf(e) - t) / 864e5); };

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
// Accepts 03/28, 3/2028, 03-28, 2028-03, Mar-28, MAR 2028, 31/03/2028, Excel serial numbers and Date objects.
function parseExp(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; }
  let s = String(v).trim().toLowerCase(); let m;
  const yr = y => (y.length === 2 ? 2000 + +y : +y);
  const ok = (y, mo) => (mo >= 1 && mo <= 12 && y >= 2000 && y <= 2099 ? `${y}-${pad(mo)}` : '');
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/))) return ok(+m[1], +m[2]);
  if ((m = s.match(/^\d{1,2}[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) return ok(yr(m[2]), +m[1]);
  if ((m = s.match(/^(\d{1,2})\s*[-/.]\s*(\d{2}|\d{4})$/))) return ok(yr(m[2]), +m[1]);
  if ((m = s.match(/^([a-z]{3,4})[a-z]*[\s\-/.']*(\d{2}|\d{4})$/)) && MONTHS[m[1]]) return ok(yr(m[2]), MONTHS[m[1]]);
  if ((m = s.match(/^(\d{1,2})(\d{2})$/))) return ok(yr(m[2]), +m[1]); // 0328
  return '';
}
const num = v => { if (typeof v === 'number') return v; const n = parseFloat(String(v ?? '').replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : NaN; };

function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40) || 'store';
}

// Very small Devanagari-to-Latin transliteration so Hindi typing finds English names (डोलो -> dolo).
const DEV_V = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri' };
const DEV_M = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '' };
const DEV_C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'क़': 'q', 'ज़': 'z', 'फ़': 'f', 'ड़': 'r', '़': '' };
const DEV_D = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
function translit(s) {
  if (!/[ऀ-ॿ]/.test(s)) return s;
  const ch = [...s.normalize('NFC')]; let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i], n = ch[i + 1];
    if (DEV_C[c] !== undefined) { out += DEV_C[c]; const last = i === ch.length - 1 || !/[ऀ-ॿ]/.test(n || ''); if (n && DEV_M[n] === undefined && !last && DEV_C[n] !== undefined) out += 'a'; }
    else if (DEV_M[c] !== undefined) out += DEV_M[c];
    else if (DEV_V[c] !== undefined) out += DEV_V[c];
    else if (DEV_D[c] !== undefined) out += DEV_D[c];
    else out += c;
  }
  return out;
}
// Lower case, no punctuation, single spaces: used to match names from files and searches.
const norm = s => translit(String(s ?? '')).toLowerCase().replace(/['".,()*+\-\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };
// Wraps async route handlers so thrown errors reach the error middleware.
const h = fn => (req, res, next) => { try { const p = fn(req, res, next); if (p && p.catch) p.catch(next); } catch (e) { next(e); } };
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

module.exports = { uid, token, sha256, hmac, now, r2, pad, esc, inr, ymd, parseYmd, weekOf, expEnd, daysTo, parseExp, num, slugify, translit, norm, lev, HttpError, bad, h, str };
