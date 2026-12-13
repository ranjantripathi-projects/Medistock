'use strict';
// SQLite database using Node's built-in node:sqlite module (no native add-ons to compile).
// The whole database is one file: data/medistock.db. Back it up by copying that file.
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const db = new DatabaseSync(config.DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

// Schema. Each entry runs once, in order; the applied version is stored in user_version.
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT DEFAULT '',
    lang TEXT DEFAULT 'en', is_admin INTEGER DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE login_codes (
    email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER DEFAULT 0
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
  );
  -- A register is one stock book. Branches can share one register; each store has its own page.
  CREATE TABLE registers (id TEXT PRIMARY KEY, name TEXT, created_at INTEGER NOT NULL);
  CREATE TABLE stores (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id),
    owner_id TEXT NOT NULL REFERENCES users(id),
    slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_hi TEXT DEFAULT '',
    type TEXT DEFAULT 'retail', address TEXT DEFAULT '', address_hi TEXT DEFAULT '',
    district TEXT DEFAULT '', state TEXT DEFAULT '', pin TEXT DEFAULT '',
    phone TEXT DEFAULT '', whatsapp TEXT DEFAULT '', email TEXT DEFAULT '',
    maps_url TEXT DEFAULT '', hours TEXT DEFAULT '{}', about TEXT DEFAULT '',
    gstin TEXT DEFAULT '', bill_prefix TEXT DEFAULT 'INV', bill_footer TEXT DEFAULT '',
    next_bill INTEGER DEFAULT 1, next_purchase INTEGER DEFAULT 1, alert_days INTEGER DEFAULT 90,
    logo_path TEXT DEFAULT '', theme_color TEXT DEFAULT '',
    plan TEXT DEFAULT 'trial', plan_ends_at INTEGER, trial_ends_at INTEGER,
    ai_scans_used INTEGER DEFAULT 0, ai_scans_month TEXT DEFAULT '', ai_credits INTEGER DEFAULT 0,
    syncer_addon INTEGER DEFAULT 0, ocr_addon INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE store_members (
    store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'staff', created_at INTEGER NOT NULL,
    PRIMARY KEY (store_id, user_id)
  );
  CREATE TABLE licences (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    form TEXT DEFAULT '20', number TEXT NOT NULL, holder TEXT DEFAULT '', valid_until TEXT DEFAULT '',
    address TEXT DEFAULT '', doc_path TEXT DEFAULT '', status TEXT DEFAULT 'pending',
    note TEXT DEFAULT '', verified_at INTEGER, verified_by TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE pharmacists (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL, name_hi TEXT DEFAULT '', qualification TEXT DEFAULT '', reg_no TEXT DEFAULT '',
    council TEXT DEFAULT '', valid_until TEXT DEFAULT '', photo_path TEXT DEFAULT '',
    photo_consent_at INTEGER, doc_path TEXT DEFAULT '', status TEXT DEFAULT 'pending',
    note TEXT DEFAULT '', verified_at INTEGER, created_at INTEGER NOT NULL
  );
  CREATE TABLE meds (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
    name TEXT NOT NULL, salt TEXT DEFAULT '', mfr TEXT DEFAULT '', form TEXT DEFAULT 'Tablet',
    category TEXT DEFAULT 'medicine', pack INTEGER DEFAULT 1, gst REAL DEFAULT 12, hsn TEXT DEFAULT '',
    rack TEXT DEFAULT '', min_stock INTEGER DEFAULT 0, sch TEXT DEFAULT '', barcode TEXT DEFAULT '',
    ptc REAL, master_id INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX meds_reg ON meds(register_id, name);
  CREATE TABLE batches (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
    med_id TEXT NOT NULL REFERENCES meds(id) ON DELETE CASCADE,
    batch TEXT NOT NULL, exp TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0,
    mrp REAL NOT NULL DEFAULT 0, ptr REAL NOT NULL DEFAULT 0, supplier_id TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX batches_med ON batches(med_id);
  CREATE INDEX batches_reg ON batches(register_id);
  CREATE TABLE suppliers (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
    name TEXT NOT NULL, phone TEXT DEFAULT '', gstin TEXT DEFAULT '', dl TEXT DEFAULT '', addr TEXT DEFAULT '',
    due REAL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE customers (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
    name TEXT NOT NULL, phone TEXT DEFAULT '', addr TEXT DEFAULT '', due REAL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE purchases (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
    store_id TEXT, no TEXT, supplier_id TEXT, inv TEXT DEFAULT '', date TEXT NOT NULL, status TEXT DEFAULT 'Paid',
    items TEXT NOT NULL, sub REAL, gst REAL, total REAL, source TEXT DEFAULT 'manual',
    image_path TEXT DEFAULT '', created_by TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX purchases_reg ON purchases(register_id, date);
  CREATE TABLE sales (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES registers(id) ON DELETE CASCADE,
    store_id TEXT, no TEXT NOT NULL, ts INTEGER NOT NULL, customer_id TEXT, cust TEXT DEFAULT '', phone TEXT DEFAULT '',
    doctor TEXT DEFAULT '', pay TEXT DEFAULT 'Cash', disc_pct REAL DEFAULT 0, items TEXT NOT NULL,
    gross REAL, disc REAL, taxable REAL, gst REAL, round REAL, total REAL, created_by TEXT
  );
  CREATE INDEX sales_reg ON sales(register_id, ts);
  CREATE TABLE payments (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL, party TEXT NOT NULL, party_id TEXT NOT NULL,
    amount REAL NOT NULL, mode TEXT DEFAULT 'Cash', note TEXT DEFAULT '', ts INTEGER NOT NULL, user_id TEXT
  );
  CREATE TABLE stock_log (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL, ts INTEGER NOT NULL, med_id TEXT, batch_id TEXT,
    name TEXT DEFAULT '', batch TEXT DEFAULT '', kind TEXT NOT NULL, from_qty INTEGER, to_qty INTEGER,
    reason TEXT DEFAULT '', value REAL DEFAULT 0, supplier_id TEXT, user_id TEXT
  );
  -- Weekly published stock lists. Every version is kept; the hash proves a list was not changed later.
  CREATE TABLE publications (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    week_start TEXT NOT NULL, week_end TEXT NOT NULL, published_at INTEGER NOT NULL,
    items TEXT NOT NULL, item_count INTEGER NOT NULL, hash TEXT NOT NULL, published_by TEXT, auto INTEGER DEFAULT 0
  );
  CREATE INDEX pub_store ON publications(store_id, published_at);
  CREATE TABLE import_profiles (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL, name TEXT NOT NULL, signature TEXT NOT NULL,
    mapping TEXT NOT NULL, options TEXT DEFAULT '{}', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE sub_payments (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    item TEXT NOT NULL, amount REAL NOT NULL, utr TEXT NOT NULL, status TEXT DEFAULT 'pending',
    note TEXT DEFAULT '', created_by TEXT, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by TEXT
  );
  CREATE TABLE api_tokens (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, last_used INTEGER
  );
  CREATE TABLE invites (
    id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    email TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(store_id, email)
  );
  CREATE TABLE reminders_sent (store_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (store_id, kind, key));
  CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, user_id TEXT, store_id TEXT, action TEXT NOT NULL, detail TEXT DEFAULT '');
  -- Medicine master list (CDCI flat files or the starter list). Searched with a trigram index.
  CREATE TABLE master_meds (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT DEFAULT '', name TEXT NOT NULL, generic TEXT DEFAULT '',
    company TEXT DEFAULT '', form TEXT DEFAULT '', pack TEXT DEFAULT '', category TEXT DEFAULT 'medicine',
    jan_aushadhi INTEGER DEFAULT 0, source TEXT DEFAULT 'starter', search TEXT DEFAULT ''
  );
  CREATE VIRTUAL TABLE master_fts USING fts5(search, content='master_meds', content_rowid='id', tokenize='trigram');
  CREATE TRIGGER master_ai AFTER INSERT ON master_meds BEGIN INSERT INTO master_fts(rowid, search) VALUES (new.id, new.search); END;
  CREATE TRIGGER master_ad AFTER DELETE ON master_meds BEGIN INSERT INTO master_fts(master_fts, rowid, search) VALUES ('delete', old.id, old.search); END;
  CREATE TRIGGER master_au AFTER UPDATE ON master_meds BEGIN
    INSERT INTO master_fts(master_fts, rowid, search) VALUES ('delete', old.id, old.search);
    INSERT INTO master_fts(rowid, search) VALUES (new.id, new.search);
  END;
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  `,
  // 2: search index of each store's latest published list; one payment per UPI reference.
  `
  CREATE VIRTUAL TABLE public_items USING fts5(search, store_id UNINDEXED, name UNINDEXED, mrp UNINDEXED, status UNINDEXED, tokenize='trigram');
  UPDATE sub_payments SET utr = upper(utr);
  CREATE UNIQUE INDEX sub_payments_utr ON sub_payments(utr);
  `,
];

const ver = db.prepare('PRAGMA user_version').get().user_version;
for (let i = ver; i < MIGRATIONS.length; i++) {
  db.exec('BEGIN');
  try { db.exec(MIGRATIONS[i]); db.exec(`PRAGMA user_version = ${i + 1}`); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Small helpers so route code stays short.
const stmtCache = new Map();
function st(sql) { let s = stmtCache.get(sql); if (!s) { s = db.prepare(sql); stmtCache.set(sql, s); } return s; }
const one = (sql, ...p) => st(sql).get(...p) || null;
const all = (sql, ...p) => st(sql).all(...p);
const run = (sql, ...p) => st(sql).run(...p);
// Runs fn inside a transaction; rolls back if it throws. Nested calls join the outer transaction.
let depth = 0;
function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw e; }
  finally { depth--; }
}
// Inserts a plain object into a table. Keys must be trusted column names (never user input).
function insert(table, obj) {
  const keys = Object.keys(obj);
  return run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map(k => obj[k]));
}
// Updates allowed columns only. `allowed` is a fixed list in the calling code.
function update(table, id, obj, allowed, idCol = 'id') {
  const keys = Object.keys(obj).filter(k => allowed.includes(k));
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE ${idCol} = ?`, ...keys.map(k => obj[k]), id);
}

module.exports = { db, one, all, run, tx, insert, update };
