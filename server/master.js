'use strict';
// Medicine master list: a ready list of brands and generics that shops pick from instead of typing.
// Loads a small starter list on first run. The full government list (Common Drug Codes for India,
// "Flat Files Package" from nrces.in) can be imported with `npm run import-master -- <folder>` or from the admin panel.
const fs = require('fs');
const path = require('path');
const { db, one, all, run, tx } = require('./db');
const { norm, translit, lev } = require('./util');

const searchText = m => norm([m.name, m.generic, m.company].join(' '));
const ins = () => db.prepare('INSERT INTO master_meds (code, name, generic, company, form, pack, category, jan_aushadhi, source, search) VALUES (?,?,?,?,?,?,?,?,?,?)');

function count() { return one('SELECT COUNT(*) c FROM master_meds').c; }

function loadStarter() {
  if (count() > 0) return;
  const list = require('./master-starter.json');
  const s = ins();
  tx(() => { for (const [name, generic, company, form, pack] of list) s.run('', name, generic, company, form, pack, form === 'Device' ? 'device' : 'medicine', company === 'PMBJP' ? 1 : 0, 'starter', searchText({ name, generic, company })); });
  console.log(`[master] loaded ${list.length} starter medicines`);
}

// Search by brand or salt, in English or Hindi script, tolerant of small spelling mistakes.
function search(qRaw, limit = 20) {
  const q = norm(translit(String(qRaw || ''))).slice(0, 60);
  if (q.length < 2) return [];
  let rows = [];
  const terms = q.split(' ').filter(t => t.length >= 3);
  if (terms.length) {
    const match = terms.map(t => `"${t.replace(/"/g, '')}"`).join(' AND ');
    try { rows = all(`SELECT m.* FROM master_fts f JOIN master_meds m ON m.id = f.rowid WHERE master_fts MATCH ? LIMIT 400`, match); } catch { rows = []; }
  } else rows = all('SELECT * FROM master_meds WHERE search LIKE ? LIMIT 400', q + '%');
  if (rows.length < 5 && q.length >= 4) {
    // Fuzzy fallback: names starting with the same two letters, ranked by edit distance.
    const cand = all('SELECT * FROM master_meds WHERE search LIKE ? LIMIT 3000', q.slice(0, 2) + '%');
    const fuzzy = cand.map(m => [lev(q, norm(m.name).slice(0, q.length)), m]).filter(x => x[0] <= Math.max(1, Math.floor(q.length / 4))).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const seen = new Set(rows.map(r => r.id));
    for (const m of fuzzy) if (!seen.has(m.id)) rows.push(m);
  }
  const score = m => { const n = norm(m.name); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : norm(m.generic).includes(q) ? 2 : 3; };
  return rows.sort((a, b) => score(a) - score(b) || a.name.length - b.name.length || a.name.localeCompare(b.name)).slice(0, limit)
    .map(m => ({ id: m.id, name: m.name, generic: m.generic, company: m.company, form: m.form, pack: m.pack, category: m.category, jan_aushadhi: !!m.jan_aushadhi }));
}

// ---- CDCI flat-file import ----
// The package is a set of tab-separated text files (Brand, Generic, Supplier, Drug Form, Substance...).
// Column names vary between releases, so columns are found by their header words.
function readTsv(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = lines[0].includes('\t') ? '\t' : (lines[0].includes('|') ? '|' : ',');
  const split = sep === ',' ? splitCsv : l => l.split(sep);
  const headers = split(lines[0]).map(h => h.trim().toLowerCase());
  return { headers, rows: lines.slice(1).map(l => split(l).map(c => c.trim())) };
}
// Splits one CSV line, keeping commas inside "quoted, fields" and turning "" into ".
function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
const col = (headers, ...want) => headers.findIndex(h => want.some(w => (typeof w === 'string' ? h.includes(w) : w.test(h))));
function kindOf(file, headers) {
  const n = path.basename(file).toLowerCase();
  for (const k of ['brand', 'generic', 'supplier', 'substance', 'form', 'route', 'product']) if (n.includes(k)) return k;
  if (headers.some(h => h.includes('brand'))) return 'brand';
  return 'unknown';
}
function codeAndName(headers, kind) {
  const code = col(headers, new RegExp(`^${kind}.*(code|id)$`), /(^|_| )(code|id|conceptid|concept id)$/, 'code', 'id');
  const name = col(headers, new RegExp(`^${kind}.*(name|term|description)`), 'name', 'term', 'description', 'desc');
  return { code, name };
}
function importCdci(dir, { replace = true, log = console.log } = {}) {
  const files = fs.readdirSync(dir).filter(f => /\.(txt|tsv|csv)$/i.test(f)).map(f => path.join(dir, f));
  if (!files.length) throw new Error('No .txt/.tsv/.csv files found in ' + dir);
  const tables = {};
  for (const f of files) { const t = readTsv(f); const k = kindOf(f, t.headers); tables[k] = { ...t, file: path.basename(f) }; log(`  ${path.basename(f)} -> ${k} (${t.rows.length} rows) columns: ${t.headers.join(' | ')}`); }
  const dict = k => { const t = tables[k]; const m = new Map(); if (!t) return m; const { code, name } = codeAndName(t.headers, k); if (code < 0 || name < 0) return m; for (const r of t.rows) m.set(r[code], r[name]); return m; };
  const generics = dict('generic'), suppliers = dict('supplier'), forms = dict('form');
  const brand = tables.brand || tables.product;
  if (!brand) throw new Error('Could not find the Brand Master file. Check that the extracted files are in the folder.');
  const h = brand.headers;
  const iName = col(h, /brand.*name/, /product.*name/, 'name', 'term', 'description');
  const iCode = col(h, /brand.*(code|id)$/, /(code|id)$/);
  const iGen = col(h, /generic.*(code|id)/, 'generic');
  const iSup = col(h, /supplier.*(code|id)/, /manufacturer.*(code|id)/, 'supplier', 'manufacturer', 'company');
  const iForm = col(h, /form.*(code|id)/, 'form');
  if (iName < 0) throw new Error('Could not find the brand name column in ' + brand.file + '. Columns: ' + h.join(', '));
  log(`  using ${brand.file}: name=${h[iName]} generic=${h[iGen] || '-'} supplier=${h[iSup] || '-'} form=${h[iForm] || '-'}`);
  const look = (map, v) => (v && map.get(v)) || v || '';
  const formOf = s => { const x = String(s).toLowerCase(); return /tab/.test(x) ? 'Tablet' : /cap/.test(x) ? 'Capsule' : /syrup|suspension|solution|liquid/.test(x) ? 'Syrup' : /drop/.test(x) ? 'Drops' : /cream|gel|ointment|lotion/.test(x) ? 'Cream/Gel' : /inj/.test(x) ? 'Injection' : /inhal|respule/.test(x) ? 'Inhaler' : /powder|sachet|granule/.test(x) ? 'Powder' : 'Other'; };
  const s = ins(); let n = 0;
  tx(() => {
    if (replace) run("DELETE FROM master_meds WHERE source = 'cdci' OR source = 'starter'");
    for (const r of brand.rows) {
      const name = r[iName]; if (!name) continue;
      const generic = iGen >= 0 ? look(generics, r[iGen]) : '';
      const company = iSup >= 0 ? look(suppliers, r[iSup]) : '';
      const formName = iForm >= 0 ? look(forms, r[iForm]) : name;
      s.run(iCode >= 0 ? r[iCode] : '', name, generic, company, formOf(formName || name), '', 'medicine', /jan ?aushadhi|pmbjp/i.test(company) ? 1 : 0, 'cdci', searchText({ name, generic, company }));
      n++;
    }
  });
  log(`[master] imported ${n} medicines from CDCI`);
  return n;
}

module.exports = { loadStarter, search, importCdci, count };
