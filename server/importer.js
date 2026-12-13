'use strict';
// Excel / CSV stock import: read the file, guess which column is which, clean the rows,
// show a preview, then add the stock as a purchase or replace current stock (stock-take).
const XLSX = require('xlsx');
const { one, all, run, tx, insert } = require('./db');
const { uid, now, r2, sha256, parseExp, num, norm, daysTo, bad, str } = require('./util');
const reg = require('./register');

// Fields we can import, with the header words that usually mean them (Marg, GoFrugal, Tally, BUSY, Vyapar, RetailGraph...).
const FIELDS = {
  name: { label: 'Medicine name', req: true, words: ['item name', 'product name', 'medicine name', 'item description', 'description', 'product', 'item', 'medicine', 'name', 'particulars', 'drug name'] },
  pack: { label: 'Pack (e.g. 1*15 or 10)', words: ['pack size', 'packing', 'pack', 'pkg', 'unit size', 'conv', 'conversion'] },
  mfr: { label: 'Company', words: ['manufacturer', 'mfg', 'mfr', 'company', 'comp', 'make', 'brand owner', 'marketed by'] },
  salt: { label: 'Salt / composition', words: ['composition', 'salt', 'generic', 'content', 'molecule'] },
  form: { label: 'Form', words: ['dosage form', 'form', 'type', 'category'] },
  batch: { label: 'Batch', req: true, words: ['batch no', 'batch number', 'batch', 'b no', 'bno', 'lot'] },
  exp: { label: 'Expiry', req: true, words: ['expiry date', 'exp date', 'expiry', 'exp', 'exp dt', 'expdt', 'best before'] },
  qty: { label: 'Quantity', req: true, words: ['closing stock', 'closing qty', 'stock qty', 'balance qty', 'current stock', 'quantity', 'qty', 'stock', 'balance', 'cl stock'] },
  free: { label: 'Free quantity', words: ['free qty', 'free', 'scheme qty', 'bonus'] },
  mrp: { label: 'MRP', req: true, words: ['mrp', 'm r p', 'max retail price'] },
  ptr: { label: 'Purchase rate (PTR)', words: ['ptr', 'purchase rate', 'p rate', 'prate', 'pur rate', 'purchase price', 'cost', 'rate', 'landing'] },
  ptc: { label: 'Patient price (PTC)', words: ['ptc', 'patient price', 'sale rate', 'selling price'] },
  gst: { label: 'GST %', words: ['gst %', 'gst', 'tax %', 'tax', 'igst', 'gst rate'] },
  hsn: { label: 'HSN', words: ['hsn code', 'hsn', 'hsn sac'] },
  rack: { label: 'Rack', words: ['rack', 'location', 'shelf', 'bin'] },
  barcode: { label: 'Barcode', words: ['barcode', 'ean', 'bar code', 'item code'] },
  sch: { label: 'Schedule', words: ['schedule', 'sch', 'drug schedule'] },
};
const TEMPLATE_COLS = ['Medicine name', 'Salt / composition', 'Company', 'Form', 'Pack size', 'Batch', 'Expiry (MM/YY)', 'Quantity', 'Free', 'MRP', 'Purchase rate (PTR)', 'Patient price (PTC)', 'GST %', 'HSN', 'Rack', 'Barcode', 'Schedule'];
const TEMPLATE_MAP = { name: 0, salt: 1, mfr: 2, form: 3, pack: 4, batch: 5, exp: 6, qty: 7, free: 8, mrp: 9, ptr: 10, ptc: 11, gst: 12, hsn: 13, rack: 14, barcode: 15, sch: 16 };

function templateBuffer(type = 'xlsx') {
  const rows = [TEMPLATE_COLS,
    ['Dolo 650', 'Paracetamol 650mg', 'Micro Labs', 'Tablet', '1*15', 'DL4A118', '03/28', 45, 0, 33.6, 24.2, '', 12, '3004', 'A1', '8901234567890', ''],
    ['Pan 40', 'Pantoprazole 40mg', 'Alkem', 'Tablet', '1*15', 'PN2231', '11/27', 30, 0, 155, 111.6, '', 12, '3004', 'B1', '', 'H'],
    ['Benadryl Cough Syrup 150ml', 'Diphenhydramine', 'Kenvue', 'Syrup', '1', 'BE7731', '06/27', 12, 0, 132, 95, '', 12, '3004', 'F1', '', '']];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = TEMPLATE_COLS.map(c => ({ wch: Math.max(12, c.length + 2) }));
  const notes = XLSX.utils.aoa_to_sheet([['How to fill this sheet'], ['One row per batch. Delete the three example rows first.'], ['Quantity: number of packs (strips, bottles). For loose tablets write the pack as 1*15 and quantity in packs; you can choose "units" when uploading.'], ['Expiry: MM/YY, like 03/28.'], ['MRP and purchase rate: per pack, in rupees.'], ['Schedule: leave empty for OTC, or H, H1, X.'], ['Patient price (PTC): only for hospital pharmacies.']]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stock');
  XLSX.utils.book_append_sheet(wb, notes, 'Instructions');
  return XLSX.write(wb, { type: 'buffer', bookType: type === 'csv' ? 'csv' : 'xlsx' });
}

// Reads the first sheet. Finds the header row (the first row with 3+ text cells that look like headers).
const MAX_ROWS = 20000;
function readFile(buffer) {
  let wb;
  // sheetRows stops SheetJS reading past the limit, so a huge file cannot use up memory before we check it.
  try { wb = XLSX.read(buffer, { type: 'buffer', cellDates: true, raw: false, dense: true, sheetRows: MAX_ROWS + 20 }); }
  catch { bad('This file could not be read. Save it as .xlsx, .xls or .csv and try again.'); }
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
  if (!aoa.length) bad('The file is empty.');
  if (aoa.length >= MAX_ROWS + 20) bad('This file has more than 20,000 rows. Split it into smaller files.');
  let hi = 0, best = -1;
  for (let i = 0; i < Math.min(15, aoa.length); i++) {
    const score = aoa[i].filter(c => typeof c === 'string' && /[a-z]/i.test(c) && c.length < 40).length;
    const hits = aoa[i].filter(c => typeof c === 'string' && guessField(c)).length;
    if (hits * 3 + score > best) { best = hits * 3 + score; hi = i; }
  }
  const headers = aoa[hi].map((c, i) => String(c || '').trim() || `Column ${i + 1}`);
  const rows = aoa.slice(hi + 1).filter(r => r.some(c => String(c).trim() !== ''));
  if (rows.length > 20000) bad('This file has more than 20,000 rows. Split it into smaller files.');
  return { headers, rows };
}
function guessField(h) {
  const n = norm(h).replace(/\./g, ' ');
  let best = null, bestLen = 0;
  for (const [f, d] of Object.entries(FIELDS)) for (const w of d.words) {
    if ((n === w || n.startsWith(w + ' ') || n.endsWith(' ' + w) || n.includes(' ' + w + ' ') || (w.length > 3 && n.includes(w))) && w.length > bestLen) { best = f; bestLen = w.length; }
  }
  return best;
}
function guessMapping(headers) {
  const map = {};
  headers.forEach((h, i) => { const f = guessField(h); if (f && map[f] === undefined) map[f] = i; });
  return map;
}
const signature = headers => sha256(headers.map(h => norm(h)).join('|')).slice(0, 16);

// "1*15", "15's", "10 TAB", "strip of 10", "15" -> 15
function parsePack(v) {
  if (v === '' || v === null || v === undefined) return 0;
  if (typeof v === 'number') return v > 0 && v <= 1000 ? Math.round(v) : 0;
  const s = String(v).toLowerCase();
  let m = s.match(/(\d+)\s*[*x×]\s*(\d+)/); if (m) return Math.round(+m[2]) || 0;
  m = s.match(/(?:of|×|x)\s*(\d+)/); if (m) return +m[1];
  m = s.match(/(\d+)/); return m ? Math.min(1000, +m[1]) : 0;
}
function guessForm(name, formCell) {
  const s = (String(formCell || '') + ' ' + name).toLowerCase();
  if (/\b(tab|tabs|tablet|tablets)\b/.test(s)) return 'Tablet';
  if (/\b(cap|caps|capsule|capsules)\b/.test(s)) return 'Capsule';
  if (/\b(syp|syr|syrup|susp|suspension|liquid|solution)\b/.test(s)) return 'Syrup';
  if (/\b(drop|drops|eye|ear)\b/.test(s)) return 'Drops';
  if (/\b(cream|gel|oint|ointment|lotion)\b/.test(s)) return 'Cream/Gel';
  if (/\b(inj|injection|vial|amp)\b/.test(s)) return 'Injection';
  if (/\b(inhaler|respules|rotacap)\b/.test(s)) return 'Inhaler';
  if (/\b(powder|sachet|ors|granules)\b/.test(s)) return 'Powder';
  if (/\b(strip|strips|meter|thermometer|device|mask|bandage|cotton)\b/.test(s)) return 'Device';
  return reg.FORMS.find(f => f.toLowerCase() === String(formCell || '').toLowerCase()) || 'Other';
}
// Removes billing-software noise: "DOLO 650 TAB 15'S" -> "Dolo 650 Tab"
function cleanName(s) {
  let n = String(s || '').replace(/\s+/g, ' ').trim();
  n = n.replace(/\b\d+\s*'?s\b/gi, '').replace(/\s+/g, ' ').trim();
  if (n === n.toUpperCase()) n = n.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
  return n;
}

// Turns raw rows into clean rows plus a list of problems. Same name + batch rows are joined.
function cleanRows(headers, rows, mapping, opts, registerId) {
  const get = (r, f) => (mapping[f] === undefined || mapping[f] === null || mapping[f] === '' ? '' : r[+mapping[f]]);
  const meds = all('SELECT * FROM meds WHERE register_id = ?', registerId);
  const byName = new Map(meds.map(m => [norm(m.name), m]));
  const byBarcode = new Map(meds.filter(m => m.barcode).map(m => [m.barcode, m]));
  const out = new Map(), issues = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    const rawName = get(r, 'name');
    if (!String(rawName).trim()) return;
    const name = cleanName(rawName);
    const batch = str(get(r, 'batch'), 40) || (opts.noBatch ? 'NA' : '');
    const exp = parseExp(get(r, 'exp'));
    let qty = num(get(r, 'qty')), free = num(get(r, 'free')) || 0, mrp = num(get(r, 'mrp')), ptr = num(get(r, 'ptr')), gst = num(get(r, 'gst')), ptc = num(get(r, 'ptc'));
    const bc = str(get(r, 'barcode'), 64);
    const existing = (bc && byBarcode.get(bc)) || byName.get(norm(name));
    const pack = parsePack(get(r, 'pack')) || existing?.pack || 1;
    const problems = [];
    if (!batch) problems.push('no batch');
    if (!exp) problems.push('expiry not understood');
    else if (daysTo(exp) < 0) problems.push('already expired');
    if (!Number.isFinite(qty) || qty < 0) problems.push('quantity not a number');
    if (!Number.isFinite(free) || free < 0) problems.push('free quantity invalid');
    if (!(mrp > 0)) problems.push('MRP missing');
    if (opts.qtyUnit === 'units' && Number.isFinite(qty)) { qty = qty / pack; free = free / pack; }
    if (Number.isFinite(mrp) && opts.priceUnit === 'unit') { mrp *= pack; if (ptr > 0) ptr *= pack; }
    if (!(ptr > 0) && mrp > 0) ptr = r2(mrp * 0.75);
    if (![0, 5, 12, 18, 28].includes(gst)) gst = existing?.gst ?? 12;
    const fatal = problems.some(p => p !== 'already expired');
    if (problems.length) issues.push({ line, name, problems });
    if (fatal) return;
    const key = norm(name) + '|' + batch.toLowerCase();
    const prev = out.get(key);
    if (prev) { prev.qty = r2(prev.qty + qty); prev.free = r2(prev.free + free); prev.joined++; return; }
    out.set(key, {
      line, name: existing?.name || name, med_id: existing?.id || null, isNew: !existing,
      salt: str(get(r, 'salt'), 300), mfr: str(get(r, 'mfr'), 120), form: existing?.form || guessForm(name, get(r, 'form')),
      pack, batch, exp, qty: r2(qty), free: r2(free), mrp: r2(mrp), ptr: r2(ptr), gst, ptc: ptc > 0 ? r2(ptc) : null,
      hsn: str(get(r, 'hsn'), 12), rack: str(get(r, 'rack'), 20), barcode: bc, sch: ['H', 'H1', 'X', 'G'].includes(String(get(r, 'sch')).trim().toUpperCase()) ? String(get(r, 'sch')).trim().toUpperCase() : '',
      expired: daysTo(exp) < 0, joined: 1,
    });
  });
  return { rows: [...out.values()], issues };
}

// Applies the cleaned rows. mode "purchase" adds stock; mode "replace" sets stock to the file's numbers.
function commit(store, userId, rows, { mode = 'purchase', zeroOthers = false, supplier_id = null, inv = '', date = '', status = 'Paid', skipExpired = true, source = 'import' }) {
  const registerId = store.register_id;
  const use = rows.filter(r => !(skipExpired && r.expired));
  if (!use.length) bad('No usable rows to import.');
  return tx(() => {
    let created = 0;
    const medFor = r => {
      let m = r.med_id ? one('SELECT * FROM meds WHERE id = ? AND register_id = ?', r.med_id, registerId) : reg.findMedByName(registerId, r.name);
      if (!m) { m = reg.saveMed(registerId, { name: r.name, salt: r.salt, mfr: r.mfr, form: r.form, pack: r.pack, gst: r.gst, hsn: r.hsn, rack: r.rack, barcode: r.barcode, sch: r.sch, ptc: r.ptc, min_stock: 2 }); created++; }
      else {
        const fill = {};
        for (const k of ['salt', 'mfr', 'hsn', 'rack', 'barcode']) if (!m[k] && r[k]) fill[k] = r[k];
        if (r.ptc && store.type === 'hospital') fill.ptc = r.ptc;
        if (Object.keys(fill).length) require('./db').update('meds', m.id, fill, Object.keys(fill));
      }
      return m;
    };
    if (mode === 'replace') {
      const touched = new Set();
      for (const r of use) {
        const m = medFor(r);
        const units = Math.round((r.qty + r.free) * m.pack);
        const cur = one('SELECT * FROM batches WHERE med_id = ? AND lower(batch) = lower(?)', m.id, r.batch);
        if (cur) {
          run('UPDATE batches SET qty = ?, exp = ?, mrp = ?, ptr = ? WHERE id = ?', units, r.exp, r.mrp, r.ptr || cur.ptr, cur.id);
          if (cur.qty !== units) insert('stock_log', { id: uid(), register_id: registerId, ts: now(), med_id: m.id, batch_id: cur.id, name: m.name, batch: cur.batch, kind: 'adjust', from_qty: cur.qty, to_qty: units, reason: 'Stock file import', user_id: userId });
          touched.add(cur.id);
        } else if (units > 0) touched.add(reg.addToBatch(registerId, m, { batch: r.batch, exp: r.exp, units, mrp: r.mrp, ptr: r.ptr, supplier_id }));
      }
      let zeroed = 0;
      if (zeroOthers) for (const b of all('SELECT * FROM batches WHERE register_id = ? AND qty > 0', registerId)) {
        if (touched.has(b.id)) continue;
        run('UPDATE batches SET qty = 0 WHERE id = ?', b.id); zeroed++;
      }
      return { mode, rows: use.length, created, zeroed };
    }
    const buy = use.filter(r => r.qty > 0); // a purchase needs a quantity; zero rows only matter in a stock-take
    if (!buy.length) bad('Every row has quantity 0. To set stock to these numbers, choose "My full current stock".');
    for (const r of buy) if (!r.med_id) r.med_id = medFor(r).id;
    const p = reg.savePurchase(store, userId, { supplier_id, inv, date, status, source, items: buy.map(r => ({ med_id: r.med_id, batch: r.batch, exp: r.exp, qty: r.qty, free: r.free, ptr: r.ptr, mrp: r.mrp, gst: r.gst })) });
    return { mode, rows: buy.length, created, purchase: p.no };
  });
}

// Uploaded files wait here between "preview" and "import" (30 minutes, in memory).
// At most 2 waiting uploads per store and 100 in total; the oldest are dropped first.
const pending = new Map();
const PER_STORE = 2, TOTAL = 100;
function stash(data) {
  const mine = [...pending].filter(([, v]) => v.storeId === data.storeId).sort((a, b) => a[1].at - b[1].at);
  while (mine.length >= PER_STORE) pending.delete(mine.shift()[0]);
  while (pending.size >= TOTAL) pending.delete(pending.keys().next().value); // Map keeps insertion order
  const id = uid(); pending.set(id, { ...data, at: now() }); return id;
}
function take(id, storeId) { const p = pending.get(String(id || '')); if (!p || p.storeId !== storeId) bad('This upload has expired or was already imported. Please upload the file again.'); return p; }
// Removes an upload once it has been imported, so the same file cannot be added twice.
function consume(id) { pending.delete(String(id || '')); }
setInterval(() => { for (const [k, v] of pending) if (now() - v.at > 30 * 60e3) pending.delete(k); }, 60e3).unref();

function saveProfile(registerId, name, headers, mapping, options) {
  const sig = signature(headers);
  const cur = one('SELECT id FROM import_profiles WHERE register_id = ? AND signature = ?', registerId, sig);
  if (cur) run('UPDATE import_profiles SET mapping = ?, options = ?, name = ?, updated_at = ? WHERE id = ?', JSON.stringify(mapping), JSON.stringify(options || {}), str(name, 60) || 'Saved format', now(), cur.id);
  else insert('import_profiles', { id: uid(), register_id: registerId, name: str(name, 60) || 'Saved format', signature: sig, mapping: JSON.stringify(mapping), options: JSON.stringify(options || {}), created_at: now(), updated_at: now() });
}
function profileFor(registerId, headers) {
  const p = one('SELECT * FROM import_profiles WHERE register_id = ? AND signature = ?', registerId, signature(headers));
  return p ? { name: p.name, mapping: JSON.parse(p.mapping), options: JSON.parse(p.options || '{}') } : null;
}

module.exports = { FIELDS, TEMPLATE_MAP, templateBuffer, readFile, guessMapping, cleanRows, commit, stash, take, consume, saveProfile, profileFor, signature, parsePack, cleanName, guessForm };
