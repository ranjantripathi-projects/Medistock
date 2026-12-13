'use strict';
// Stock register operations: medicines, batches, purchases, sales, returns and parties.
// All money is in rupees. Quantities in batches are stored in single units (tablets, bottles...).
const { one, all, run, tx, insert, update } = require('./db');
const { uid, now, r2, ymd, daysTo, parseExp, norm, bad, str } = require('./util');

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Drops', 'Cream/Gel', 'Injection', 'Inhaler', 'Powder', 'Device', 'Other'];
const MED_COLS = ['name', 'salt', 'mfr', 'form', 'category', 'pack', 'gst', 'hsn', 'rack', 'min_stock', 'sch', 'barcode', 'ptc', 'master_id'];

function cleanMed(b) {
  const m = {
    name: str(b.name, 120), salt: str(b.salt, 300), mfr: str(b.mfr, 120),
    form: FORMS.includes(b.form) ? b.form : 'Other',
    category: ['medicine', 'device', 'supplement', 'other'].includes(b.category) ? b.category : (b.form === 'Device' ? 'device' : 'medicine'),
    pack: Math.max(1, Math.min(10000, Math.round(+b.pack || 1))),
    gst: [0, 5, 12, 18, 28].includes(+b.gst) ? +b.gst : 12,
    hsn: str(b.hsn, 12), rack: str(b.rack, 20), min_stock: Math.max(0, Math.round(+b.min_stock || 0)),
    sch: ['', 'H', 'H1', 'X', 'G'].includes(b.sch) ? b.sch : '', barcode: str(b.barcode, 64),
    ptc: b.ptc === '' || b.ptc === null || b.ptc === undefined || isNaN(+b.ptc) ? null : r2(b.ptc),
    master_id: Number.isInteger(+b.master_id) && +b.master_id > 0 ? +b.master_id : null,
  };
  if (!m.name) bad('Medicine name is required.');
  return m;
}

function snapshot(registerId) {
  return {
    meds: all('SELECT * FROM meds WHERE register_id = ? ORDER BY name COLLATE NOCASE', registerId),
    batches: all('SELECT * FROM batches WHERE register_id = ? AND qty > 0 ORDER BY exp', registerId),
    suppliers: all('SELECT * FROM suppliers WHERE register_id = ? ORDER BY name COLLATE NOCASE', registerId),
    customers: all('SELECT * FROM customers WHERE register_id = ? ORDER BY name COLLATE NOCASE', registerId),
  };
}

// Normalised name -> medicine id, built once per register and kept up to date by saveMed/deleteMed,
// so big imports do not rescan the whole medicine list for every row.
const nameIndex = new Map();
function namesOf(registerId) {
  let idx = nameIndex.get(registerId);
  if (!idx) {
    idx = new Map();
    for (const m of all('SELECT id, name FROM meds WHERE register_id = ?', registerId)) idx.set(norm(m.name), m.id);
    nameIndex.set(registerId, idx);
  }
  return idx;
}
const forgetNames = registerId => nameIndex.delete(registerId);
function findMedByName(registerId, name) {
  const n = norm(name);
  if (!n) return null;
  const id = namesOf(registerId).get(n);
  const m = id && one('SELECT * FROM meds WHERE id = ? AND register_id = ?', id, registerId);
  if (id && !m) { forgetNames(registerId); return findMedByName(registerId, name); } // stale entry
  return m || null;
}

function saveMed(registerId, body, id) {
  const m = cleanMed(body);
  const dup = findMedByName(registerId, m.name);
  if (dup && dup.id !== id) bad(`"${m.name}" is already in your list.`);
  if (id) {
    const cur = one('SELECT * FROM meds WHERE id = ? AND register_id = ?', id, registerId);
    if (!cur) bad('Medicine not found.', 404);
    update('meds', id, { ...m, updated_at: now() }, [...MED_COLS, 'updated_at']);
    forgetNames(registerId); // the name may have changed
    return one('SELECT * FROM meds WHERE id = ?', id);
  }
  const row = { id: uid(), register_id: registerId, ...m, created_at: now(), updated_at: now() };
  insert('meds', row);
  const idx = nameIndex.get(registerId); if (idx) idx.set(norm(row.name), row.id); // a rolled-back insert is caught as a stale entry
  return row;
}

function deleteMed(registerId, id) {
  const r = run('DELETE FROM meds WHERE id = ? AND register_id = ?', id, registerId);
  if (!r.changes) bad('Medicine not found.', 404);
  forgetNames(registerId);
}

// Adds units to a batch, creating it if needed. Same med + same batch number = same batch.
function addToBatch(registerId, med, { batch, exp, units, mrp, ptr, supplier_id }) {
  const b = str(batch, 40);
  if (!b) bad(`Batch number missing for ${med.name}.`);
  if (!exp) bad(`Expiry missing for ${med.name} batch ${b}.`);
  if (!Number.isInteger(units) || units <= 0) bad(`Quantity for ${med.name} must be more than zero.`);
  const cur = one('SELECT * FROM batches WHERE med_id = ? AND lower(batch) = lower(?)', med.id, b);
  if (cur) {
    run('UPDATE batches SET qty = qty + ?, exp = ?, mrp = ?, ptr = ?, supplier_id = COALESCE(?, supplier_id) WHERE id = ?',
      units, exp, r2(mrp || cur.mrp), r2(ptr || cur.ptr), supplier_id || null, cur.id);
    return cur.id;
  }
  const id = uid();
  insert('batches', { id, register_id: registerId, med_id: med.id, batch: b, exp, qty: units, mrp: r2(mrp), ptr: r2(ptr), supplier_id: supplier_id || null, created_at: now() });
  return id;
}

function addBatch(registerId, medId, body) {
  const med = one('SELECT * FROM meds WHERE id = ? AND register_id = ?', medId, registerId);
  if (!med) bad('Medicine not found.', 404);
  const exp = parseExp(body.exp); if (!exp) bad('Enter expiry as MM/YY.');
  const packs = +body.qty; if (!Number.isFinite(packs) || packs <= 0) bad('Enter a quantity.');
  const loose = body.loose === undefined || body.loose === '' ? 0 : +body.loose;
  if (!Number.isFinite(loose) || loose < 0) bad('Loose units cannot be negative.');
  const mrp = +body.mrp; if (!Number.isFinite(mrp) || mrp <= 0) bad('Enter the MRP.');
  const ptr = body.ptr === undefined || body.ptr === '' ? r2(mrp * 0.75) : +body.ptr;
  if (!Number.isFinite(ptr) || ptr < 0) bad('Purchase rate cannot be negative.');
  const supplier = body.supplier_id ? one('SELECT id FROM suppliers WHERE id = ? AND register_id = ?', body.supplier_id, registerId) : null;
  return tx(() => addToBatch(registerId, med, { batch: body.batch, exp, units: Math.round(packs * med.pack + loose), mrp, ptr, supplier_id: supplier?.id }));
}

function adjustBatch(registerId, batchId, qty, reason, userId) {
  const b = one('SELECT b.*, m.name FROM batches b JOIN meds m ON m.id = b.med_id WHERE b.id = ? AND b.register_id = ?', batchId, registerId);
  if (!b) bad('Batch not found.', 404);
  if (qty === '' || qty === null || !Number.isFinite(+qty) || +qty < 0) bad('Enter a quantity of zero or more.');
  const q = Math.round(+qty);
  tx(() => {
    run('UPDATE batches SET qty = ? WHERE id = ?', q, b.id);
    insert('stock_log', { id: uid(), register_id: registerId, ts: now(), med_id: b.med_id, batch_id: b.id, name: b.name, batch: b.batch, kind: 'adjust', from_qty: b.qty, to_qty: q, reason: str(reason, 100), user_id: userId });
  });
}

// Removes a batch from stock as a return to the supplier or as disposal.
function writeOff(registerId, batchId, kind, userId) {
  const b = one('SELECT b.*, m.name, m.pack FROM batches b JOIN meds m ON m.id = b.med_id WHERE b.id = ? AND b.register_id = ?', batchId, registerId);
  if (!b) bad('Batch not found.', 404);
  const k = kind === 'return' ? 'return' : 'dispose';
  tx(() => {
    insert('stock_log', { id: uid(), register_id: registerId, ts: now(), med_id: b.med_id, batch_id: b.id, name: b.name, batch: b.batch, kind: k, from_qty: b.qty, to_qty: 0, value: r2(b.qty * b.ptr / b.pack), supplier_id: k === 'return' ? b.supplier_id : null, user_id: userId });
    run('UPDATE batches SET qty = 0 WHERE id = ?', b.id);
  });
}

// items: [{ med_id | name, batch, exp, qty (packs), free, ptr, mrp, gst, create:{form,pack,...} }]
function savePurchase(store, userId, body) {
  const registerId = store.register_id;
  const supplier = body.supplier_id ? one('SELECT * FROM suppliers WHERE id = ? AND register_id = ?', body.supplier_id, registerId) : null;
  if (body.supplier_id && !supplier) bad('Supplier not found.');
  const rows = (Array.isArray(body.items) ? body.items : []).filter(r => r && (r.med_id || str(r.name)));
  if (!rows.length) bad('Add at least one item.');
  if (rows.length > 500) bad('Too many items in one purchase.');
  return tx(() => {
    const items = rows.map((r, i) => {
      let med = r.med_id ? one('SELECT * FROM meds WHERE id = ? AND register_id = ?', r.med_id, registerId) : findMedByName(registerId, r.name);
      if (!med && r.create) med = saveMed(registerId, { ...r.create, name: r.name });
      if (!med) bad(`Row ${i + 1}: "${r.name}" is not in your medicine list.`);
      const exp = parseExp(r.exp); if (!exp) bad(`Row ${i + 1}: enter expiry for ${med.name}.`);
      const qty = +r.qty, free = r.free === undefined || r.free === null || r.free === '' ? 0 : +r.free, ptr = +r.ptr, mrp = +r.mrp;
      if (!Number.isFinite(qty) || qty <= 0) bad(`Row ${i + 1}: enter quantity for ${med.name}.`);
      if (!Number.isFinite(free) || free < 0) bad(`Row ${i + 1}: free quantity for ${med.name} cannot be negative.`);
      if (!Number.isFinite(mrp) || mrp <= 0 || !Number.isFinite(ptr) || ptr < 0) bad(`Row ${i + 1}: enter rate and MRP for ${med.name}.`);
      const gst = [0, 5, 12, 18, 28].includes(+r.gst) ? +r.gst : med.gst;
      addToBatch(registerId, med, { batch: r.batch, exp, units: Math.round((qty + free) * med.pack), mrp, ptr, supplier_id: supplier?.id });
      if (gst !== med.gst) run('UPDATE meds SET gst = ? WHERE id = ?', gst, med.id);
      return { med_id: med.id, name: med.name, batch: str(r.batch, 40), exp, qty, free, ptr: r2(ptr), mrp: r2(mrp), gst };
    });
    const sub = r2(items.reduce((a, t) => a + t.qty * t.ptr, 0));
    const gst = r2(items.reduce((a, t) => a + t.qty * t.ptr * t.gst / 100, 0));
    const total = Math.round(sub + gst);
    const s = one('SELECT next_purchase FROM stores WHERE id = ?', store.id);
    run('UPDATE stores SET next_purchase = next_purchase + 1 WHERE id = ?', store.id);
    const status = body.status === 'Due' ? 'Due' : 'Paid';
    const p = { id: uid(), register_id: registerId, store_id: store.id, no: 'PUR-' + String(s.next_purchase).padStart(4, '0'), supplier_id: supplier?.id || null, inv: str(body.inv, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : ymd(), status, items: JSON.stringify(items), sub, gst, total, source: ['manual', 'import', 'ocr', 'sync'].includes(body.source) ? body.source : 'manual', image_path: str(body.image_path, 200), created_by: userId, created_at: now() };
    insert('purchases', p);
    if (status === 'Due' && supplier) run('UPDATE suppliers SET due = due + ? WHERE id = ?', total, supplier.id);
    return { ...p, items };
  });
}

// lines: [{ batch_id, units }]. Totals are worked out here, never trusted from the browser.
function saveSale(store, userId, body) {
  const registerId = store.register_id;
  const lines = (Array.isArray(body.lines) ? body.lines : []).filter(l => l && typeof l === 'object' && typeof l.batch_id === 'string');
  if (!lines.length) bad('Add at least one medicine.');
  if (lines.length > 200) bad('Too many lines in one bill.');
  const discPct = Math.min(100, Math.max(0, +body.disc_pct || 0));
  const pay = ['Cash', 'UPI', 'Card', 'Credit'].includes(body.pay) ? body.pay : 'Cash';
  const phone = str(body.phone, 20), custName = str(body.cust, 80), doctor = str(body.doctor, 80);
  if (pay === 'Credit' && phone.replace(/\D/g, '').length < 10) bad('Credit bills need the customer\'s 10-digit mobile number.');
  return tx(() => {
    const used = new Map();
    let gross = 0, taxable = 0;
    const d = discPct / 100;
    const items = lines.map(l => {
      const b = one('SELECT * FROM batches WHERE id = ? AND register_id = ?', l.batch_id, registerId);
      if (!b) bad('A batch in this bill no longer exists. Refresh and try again.');
      const m = one('SELECT * FROM meds WHERE id = ?', b.med_id);
      const units = Math.round(+l.units);
      if (!(units > 0)) bad(`Enter a quantity for ${m.name}.`);
      if (daysTo(b.exp) < 0) bad(`${m.name} batch ${b.batch} has expired and cannot be sold.`);
      const total = (used.get(b.id) || 0) + units;
      if (total > b.qty) bad(`Only ${b.qty} units of ${m.name} left in batch ${b.batch}.`);
      used.set(b.id, total);
      const amt = r2(units * b.mrp / m.pack), net = amt * (1 - d);
      gross += amt; taxable += net / (1 + m.gst / 100);
      return { med_id: m.id, batch_id: b.id, name: m.name, batch: b.batch, exp: b.exp, units, pack: m.pack, form: m.form, sch: m.sch, mrp: b.mrp, unit_cost: b.ptr / m.pack, gst: m.gst, amt };
    });
    gross = r2(gross);
    const disc = r2(gross * d), net = gross - disc, total = Math.round(net);
    for (const [bid, u] of used) run('UPDATE batches SET qty = qty - ? WHERE id = ?', u, bid);
    let cust = null;
    if (phone || custName) {
      const digits = phone.replace(/\D/g, '');
      cust = digits ? all('SELECT * FROM customers WHERE register_id = ?', registerId).find(c => c.phone.replace(/\D/g, '') === digits) : one('SELECT * FROM customers WHERE register_id = ? AND lower(name) = lower(?)', registerId, custName);
      if (!cust) { cust = { id: uid(), register_id: registerId, name: custName || 'Customer', phone, addr: '', due: 0, created_at: now() }; insert('customers', cust); }
      else if (custName && cust.name === 'Customer') run('UPDATE customers SET name = ? WHERE id = ?', custName, cust.id);
    }
    if (pay === 'Credit') run('UPDATE customers SET due = due + ? WHERE id = ?', total, cust.id);
    const s = one('SELECT bill_prefix, next_bill FROM stores WHERE id = ?', store.id);
    run('UPDATE stores SET next_bill = next_bill + 1 WHERE id = ?', store.id);
    const sale = { id: uid(), register_id: registerId, store_id: store.id, no: `${s.bill_prefix || 'INV'}-${String(s.next_bill).padStart(5, '0')}`, ts: now(), customer_id: cust?.id || null, cust: custName || cust?.name || '', phone, doctor, pay, disc_pct: discPct, items: JSON.stringify(items), gross, disc, taxable: r2(taxable), gst: r2(net - taxable), round: r2(total - net), total, created_by: userId };
    insert('sales', sale);
    return { ...sale, items };
  });
}

function saveParty(table, registerId, body, id) {
  const o = table === 'suppliers'
    ? { name: str(body.name, 120), phone: str(body.phone, 20), gstin: str(body.gstin, 20), dl: str(body.dl, 60), addr: str(body.addr, 200) }
    : { name: str(body.name, 80), phone: str(body.phone, 20), addr: str(body.addr, 200) };
  if (!o.name) bad('Name is required.');
  if (id) {
    if (!one(`SELECT id FROM ${table} WHERE id = ? AND register_id = ?`, id, registerId)) bad('Not found.', 404);
    update(table, id, o, Object.keys(o));
    return one(`SELECT * FROM ${table} WHERE id = ?`, id);
  }
  const row = { id: uid(), register_id: registerId, ...o, due: 0, created_at: now() };
  insert(table, row);
  return row;
}

function recordPayment(registerId, party, partyId, amount, mode, userId) {
  const table = party === 'supplier' ? 'suppliers' : 'customers';
  const p = one(`SELECT * FROM ${table} WHERE id = ? AND register_id = ?`, partyId, registerId);
  if (!p) bad('Not found.', 404);
  const a = r2(amount); if (!(a > 0)) bad('Enter an amount.');
  tx(() => {
    run(`UPDATE ${table} SET due = MAX(0, due - ?) WHERE id = ?`, a, p.id);
    insert('payments', { id: uid(), register_id: registerId, party: table === 'suppliers' ? 'supplier' : 'customer', party_id: p.id, amount: a, mode: str(mode, 20) || 'Cash', ts: now(), user_id: userId });
  });
}

function markPurchasePaid(registerId, id) {
  const p = one('SELECT * FROM purchases WHERE id = ? AND register_id = ?', id, registerId);
  if (!p) bad('Purchase not found.', 404);
  if (p.status !== 'Due') return;
  tx(() => {
    run("UPDATE purchases SET status = 'Paid' WHERE id = ?", p.id);
    if (p.supplier_id) run('UPDATE suppliers SET due = MAX(0, due - ?) WHERE id = ?', p.total, p.supplier_id);
  });
}

module.exports = { FORMS, cleanMed, snapshot, findMedByName, saveMed, deleteMed, addToBatch, addBatch, adjustBatch, writeOff, savePurchase, saveSale, saveParty, recordPayment, markPurchasePaid };
