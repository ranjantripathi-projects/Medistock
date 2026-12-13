'use strict';
// End-to-end API tests. Run with: npm test
// Uses a throwaway data folder, so your real data is never touched.
const os = require('os');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medistock-test-'));
process.env.DATA_DIR = dir;
process.env.DEV_MODE = 'true';
process.env.ADMIN_EMAILS = 'admin@test.local';
process.env.UPI_ID = 'test@upi';
process.env.PLANS_ENABLED = 'true'; // these tests cover the paid-plan rules; tests/selfhost.test.js covers the free mode
const app = require('../server/index');
const XLSX = require('xlsx');

let server, base;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); require('../server/db').db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '', store = '';
  const call = async (method, url, body, extra = {}) => {
    const headers = { 'x-requested-with': 'medistock', ...extra };
    if (cookie) headers.cookie = cookie;
    if (store) headers['x-store'] = store;
    let b;
    if (body instanceof FormData) b = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers, body: b, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  return {
    call, setStore: s => { store = s; },
    async login(email) { const c = await call('POST', '/api/auth/code', { email }); assert.ok(c.body.devCode); const v = await call('POST', '/api/auth/verify', { email, code: c.body.devCode }); assert.equal(v.status, 200); },
  };
}

let owner, storeId, slug;

test('login rejects a wrong code and accepts the right one', async () => {
  const c = client();
  const r = await c.call('POST', '/api/auth/code', { email: 'owner@test.local' });
  const bad = await c.call('POST', '/api/auth/verify', { email: 'owner@test.local', code: r.body.devCode === '000000' ? '111111' : '000000' });
  assert.equal(bad.status, 400);
  const ok = await c.call('POST', '/api/auth/verify', { email: 'owner@test.local', code: r.body.devCode });
  assert.equal(ok.status, 200);
});

test('API refuses requests without the CSRF header or a login', async () => {
  const r = await fetch(base + '/api/stores', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  const r2 = await fetch(base + '/api/me');
  assert.equal(r2.status, 401);
});

test('owner creates a store, adds stock, sells and publishes', async () => {
  owner = client(); await owner.login('owner@test.local');
  const s = await owner.call('POST', '/api/stores', { name: 'Test Medical Hall', address: '1 Main Road', district: 'Kanpur', state: 'Uttar Pradesh', pin: '208001', phone: '9999999999' });
  assert.equal(s.status, 200); storeId = s.body.id; slug = s.body.slug; owner.setStore(storeId);
  const m = await owner.call('POST', '/api/meds', { name: 'Dolo 650', salt: 'Paracetamol', mfr: 'Micro Labs', form: 'Tablet', pack: 15, opening: { batch: 'B1', exp: '12/30', qty: 4, mrp: 30 } });
  assert.equal(m.status, 200);
  const dup = await owner.call('POST', '/api/meds', { name: 'DOLO 650' });
  assert.equal(dup.status, 400, 'duplicate names are refused');
  const reg = await owner.call('GET', '/api/register');
  assert.equal(reg.body.batches[0].qty, 60);
  const sale = await owner.call('POST', '/api/sales', { lines: [{ batch_id: reg.body.batches[0].id, units: 20 }], pay: 'Cash', disc_pct: 10 });
  assert.equal(sale.status, 200);
  assert.equal(sale.body.gross, 40); // 20 tablets at 30/15
  assert.equal(sale.body.total, 36);
  const over = await owner.call('POST', '/api/sales', { lines: [{ batch_id: reg.body.batches[0].id, units: 999 }] });
  assert.equal(over.status, 400, 'cannot sell more than stock');
  const pub = await owner.call('POST', '/api/publish');
  assert.equal(pub.status, 200); assert.match(pub.body.hash, /^[0-9a-f]{64}$/);
});

test('expired batches are not published and cannot be sold', async () => {
  const m = await owner.call('POST', '/api/meds', { name: 'Old Syrup', form: 'Syrup', pack: 1, opening: { batch: 'X1', exp: '01/20', qty: 3, mrp: 50 } });
  assert.equal(m.status, 200);
  const pv = await owner.call('GET', '/api/publish/preview');
  assert.ok(!pv.body.items.some(i => i.name === 'Old Syrup'));
  const reg = await owner.call('GET', '/api/register');
  const b = reg.body.batches.find(x => x.batch === 'X1');
  const s = await owner.call('POST', '/api/sales', { lines: [{ batch_id: b.id, units: 1 }] });
  assert.equal(s.status, 400);
});

test('public store page, JSON and fingerprint check', async () => {
  const page = await fetch(`${base}/s/${slug}`).then(r => r.text());
  assert.match(page, /Test Medical Hall/); assert.match(page, /Dolo 650/);
  assert.doesNotMatch(page, /Old Syrup/);
  const j = await fetch(`${base}/s/${slug}/stock.json`).then(r => r.json());
  const crypto = require('crypto');
  const h = crypto.createHash('sha256').update(JSON.stringify({ store: j.store, week_start: j.week_start, week_end: j.week_end, published_at: j.published_at, items: j.items })).digest('hex');
  assert.equal(h, j.hash, 'anyone can recompute the fingerprint');
  assert.ok(!('ptr' in j.items[0]), 'retail lists never show purchase rates');
  for (const u of [`/s/${slug}/poster?size=a5`, `/s/${slug}/qr.svg`, `/s/${slug}/weeks`, '/stores?q=kanpur', '/medicines?q=dolo', '/']) assert.equal((await fetch(base + u)).status, 200, u);
});

test('Excel import: template, preview, commit as purchase', async () => {
  const t = await fetch(`${base}/api/import/template.xlsx?store=${storeId}`, { headers: { cookie: '' } });
  assert.equal(t.status, 401, 'template needs login');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Marg ERP stock report'], [], ['Item Name', 'Pack', 'Batch No', 'Exp Dt', 'Cl Stock', 'M.R.P', 'P.Rate', 'GST'], ['PAN 40 TAB 15\'S', '1*15', 'PN1', '11/29', 10, 155, 110, 12], ['PAN 40 TAB 15\'S', '1*15', 'PN1', '11/29', 5, 155, 110, 12], ['Bad Row', '1*10', '', '', 'x', '', '', '']]), 'S');
  const fd = new FormData(); fd.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 'marg.xlsx');
  const up = await owner.call('POST', '/api/import/upload', fd);
  assert.equal(up.status, 200);
  assert.equal(up.body.mapping.name, 0); assert.equal(up.body.mapping.batch, 2); assert.equal(up.body.mapping.qty, 4); assert.equal(up.body.mapping.mrp, 5);
  const pv = await owner.call('POST', '/api/import/preview', { id: up.body.id, mapping: up.body.mapping, options: {} });
  assert.equal(pv.body.count, 1, 'same name + batch rows are joined');
  assert.equal(pv.body.rows[0].qty, 15);
  assert.equal(pv.body.rows[0].name, 'Pan 40 Tab');
  assert.equal(pv.body.issueCount, 1);
  const c = await owner.call('POST', '/api/import/commit', { id: up.body.id, mode: 'purchase' });
  assert.equal(c.status, 200); assert.equal(c.body.created, 1);
  // Second upload of the same format remembers the columns.
  const fd2 = new FormData(); fd2.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 'marg.xlsx');
  const up2 = await owner.call('POST', '/api/import/upload', fd2);
  assert.ok(up2.body.profile);
});

test('syncer token sends a stock file and publishes', async () => {
  const tok = await owner.call('POST', '/api/tokens', { name: 'PC' });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item Name', 'Pack', 'Batch No', 'Exp Dt', 'Cl Stock', 'M.R.P', 'P.Rate', 'GST'], ['PAN 40 TAB 15\'S', '1*15', 'PN1', '11/29', 7, 155, 110, 12]]), 'S');
  // Save the mapping for this header shape first (as the user would from the dashboard).
  const fd = new FormData(); fd.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 's.xlsx');
  const up = await owner.call('POST', '/api/import/upload', fd);
  await owner.call('POST', '/api/import/preview', { id: up.body.id, mapping: up.body.mapping, options: {} });
  await owner.call('POST', '/api/import/commit', { id: up.body.id, mode: 'replace' });
  const fd2 = new FormData(); fd2.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 's.xlsx');
  const r = await fetch(`${base}/api/sync/stock?publish=1`, { method: 'POST', headers: { authorization: `Bearer ${tok.body.token}` }, body: fd2 });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j)); assert.ok(j.published);
  const bad = await fetch(`${base}/api/sync/stock`, { method: 'POST', headers: { authorization: 'Bearer nope' }, body: new FormData() });
  assert.equal(bad.status, 401);
});

test('staff cannot change store details; other users cannot see the store', async () => {
  const add = await owner.call('POST', '/api/staff', { email: 'staff@test.local' });
  assert.equal(add.status, 200);
  const staff = client(); await staff.login('staff@test.local'); staff.setStore(storeId);
  assert.equal((await staff.call('GET', '/api/register')).status, 200);
  assert.equal((await staff.call('PUT', '/api/store', { name: 'Hacked' })).status, 403);
  const third = await owner.call('POST', '/api/staff', { email: 'third@test.local' });
  assert.equal(third.status, 402, 'trial allows two logins');
  const other = client(); await other.login('other@test.local'); other.setStore(storeId);
  assert.equal((await other.call('GET', '/api/register')).status, 403);
});

test('UPI payment flow: submit, admin approves, plan switches', async () => {
  const p = await owner.call('POST', '/api/payments', { item: 'pro', utr: '123456789012' });
  assert.equal(p.status, 200); assert.equal(p.body.amount, 3999);
  const again = await owner.call('POST', '/api/payments', { item: 'pro', utr: '123456789012' });
  assert.equal(again.status, 400, 'same UTR twice is refused');
  assert.equal((await owner.call('GET', '/api/admin/overview')).status, 403);
  const admin = client(); await admin.login('admin@test.local');
  const o = await admin.call('GET', '/api/admin/overview');
  const pay = o.body.payments.find(x => x.utr === '123456789012');
  assert.equal((await admin.call('POST', `/api/admin/payments/${pay.id}`, { status: 'approved' })).status, 200);
  const st = await owner.call('GET', '/api/store');
  assert.equal(st.body.plan.plan, 'pro'); assert.ok(st.body.plan.daysLeft >= 364);
});

test('licence upload rejects non-image files and admin can verify', async () => {
  const fd = new FormData(); fd.append('number', 'UP-20-1'); fd.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');
  assert.equal((await owner.call('POST', '/api/licences', fd)).status, 400);
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const fd2 = new FormData(); fd2.append('number', 'UP-20-1'); fd2.append('file', new Blob([png]), 'l.png');
  assert.equal((await owner.call('POST', '/api/licences', fd2)).status, 200);
  const admin = client(); await admin.login('admin@test.local');
  const o = await admin.call('GET', '/api/admin/overview');
  assert.equal(o.body.licences.length, 1);
  await admin.call('POST', `/api/admin/verify/licence/${o.body.licences[0].id}`, { status: 'verified' });
  assert.match(await fetch(`${base}/s/${slug}`).then(r => r.text()), /Licence checked/);
});

test('medicine master search handles Hindi and typos', async () => {
  const a = await owner.call('GET', '/api/master/search?q=' + encodeURIComponent('डोलो'));
  assert.ok(a.body.some(x => /dolo/i.test(x.name)));
  const b = await owner.call('GET', '/api/master/search?q=pantoprazol');
  assert.ok(b.body.some(x => /pantoprazole/i.test(x.generic)));
  const c = await owner.call('GET', '/api/master/search?q=azithral');
  assert.ok(c.body.length > 0);
});

test('AI bill scan fills purchase rows and uses one scan', async () => {
  const ocr = require('../server/ocr');
  const reply = { kind: 'purchase_bill', supplier_name: 'Shree Pharma', supplier_gstin: '', invoice_no: 'SP/101', invoice_date: '2026-12-01', notes: '',
    items: [{ name: 'DOLO 650 TAB', company: 'Micro Labs', pack: '1*15', batch: 'DL9', expiry: '05/29', quantity: 10, free: 1, rate: 24.5, mrp: 33.6, gst_percent: 12, hsn: '3004' }] };
  let seen;
  ocr._setClient({ beta: { messages: { create: async req => { seen = req; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] }; } } } });
  const before = (await owner.call('GET', '/api/store')).body.plan.aiScansLeft;
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const fd = new FormData(); fd.append('images', new Blob([png], { type: 'image/png' }), 'bill.png');
  const r = await owner.call('POST', '/api/ocr', fd);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.items[0].exp, '2029-05');
  assert.equal(r.body.items[0].pack_n, 15);
  assert.equal(r.body.invoice_no, 'SP/101');
  assert.equal(seen.output_config.format.type, 'json_schema');
  assert.equal(r.body.scansLeft, before - 1);
  ocr._setClient({ beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } });
  const fd2 = new FormData(); fd2.append('images', new Blob([png], { type: 'image/png' }), 'bill.png');
  const r2 = await owner.call('POST', '/api/ocr', fd2);
  assert.equal(r2.status, 422);
  assert.equal((await owner.call('GET', '/api/store')).body.plan.aiScansLeft, before - 1, 'a failed scan is not counted');
});

// ---------- Regression tests for the security audit fixes ----------
const db = require('../server/db');

test('audit #1: parallel AI scans cannot spend more than the scans left', async () => {
  const ocr = require('../server/ocr');
  db.run("UPDATE stores SET plan = 'trial', trial_ends_at = ?, ai_scans_used = 4, ai_credits = 0 WHERE id = ?", Date.now() + 864e5, storeId); // 1 trial scan left
  let calls = 0;
  ocr._setClient({ beta: { messages: { create: async () => { calls++; await new Promise(r => setTimeout(r, 150)); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ kind: 'other', supplier_name: '', supplier_gstin: '', invoice_no: '', invoice_date: '', items: [], notes: '' }) }] }; } } } });
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const send = () => { const fd = new FormData(); fd.append('images', new Blob([png], { type: 'image/png' }), 'b.png'); return owner.call('POST', '/api/ocr', fd); };
  const res = await Promise.all([send(), send(), send()]);
  assert.deepEqual(res.map(r => r.status).sort(), [200, 402, 402]);
  assert.equal(calls, 1, 'the AI is called only once');
  // A failed scan is given back to the right bucket.
  db.run('UPDATE stores SET ai_scans_used = 4, ai_credits = 1 WHERE id = ?', storeId); // 1 trial scan + 1 credit
  ocr._setClient({ beta: { messages: { create: async () => { throw new Error('network down'); } } } });
  assert.equal((await send()).status, 500);
  const st = db.one('SELECT ai_scans_used, ai_credits FROM stores WHERE id = ?', storeId);
  assert.deepEqual([st.ai_scans_used, st.ai_credits], [4, 1]);
});

test('audit #2: negative free or loose quantities are refused and stock is unchanged', async () => {
  const reg = (await owner.call('GET', '/api/register')).body;
  const dolo = reg.meds.find(m => m.name === 'Dolo 650');
  const before = reg.batches.filter(b => b.med_id === dolo.id).reduce((a, b) => a + b.qty, 0);
  const p = await owner.call('POST', '/api/purchases', { items: [{ med_id: dolo.id, batch: 'B1', exp: '12/30', qty: 1, free: -100, ptr: 20, mrp: 30 }] });
  assert.equal(p.status, 400);
  const b = await owner.call('POST', `/api/meds/${dolo.id}/batches`, { batch: 'B1', exp: '12/30', qty: 1, loose: -500, mrp: 30 });
  assert.equal(b.status, 400);
  const after = (await owner.call('GET', '/api/register')).body.batches.filter(x => x.med_id === dolo.id).reduce((a, x) => a + x.qty, 0);
  assert.equal(after, before);
});

test('audit #3: the same import cannot be committed twice', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item Name', 'Batch No', 'Exp Dt', 'Qty', 'MRP', 'Free'], ['Replay Test Tab', 'RT1', '10/29', 3, 50, -2], ['Replay Test Tab', 'RT2', '10/29', 2, 50, 0]]), 'S');
  const fd = new FormData(); fd.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 'r.xlsx');
  const up = await owner.call('POST', '/api/import/upload', fd);
  const pv = await owner.call('POST', '/api/import/preview', { id: up.body.id, mapping: up.body.mapping, options: {} });
  assert.equal(pv.body.count, 1, 'row with negative free is left out');
  assert.match(pv.body.issues[0].problems.join(), /free quantity invalid/);
  const [a, b] = await Promise.all([owner.call('POST', '/api/import/commit', { id: up.body.id }), owner.call('POST', '/api/import/commit', { id: up.body.id })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 400]);
  const again = await owner.call('POST', '/api/import/commit', { id: up.body.id });
  assert.equal(again.status, 400);
  const reg = (await owner.call('GET', '/api/register')).body;
  const m = reg.meds.find(x => x.name === 'Replay Test Tab');
  assert.equal(reg.batches.filter(x => x.med_id === m.id).reduce((s, x) => s + x.qty, 0), 2);
});

test('audit #4: licence reminders use the exact expiry day', async () => {
  const d = new Date(); d.setDate(d.getDate() + 5);
  const util = require('../server/util');
  assert.equal(util.daysTo(util.ymd(d)), 5);
  const id = 'lic-reminder-test';
  db.insert('licences', { id, store_id: storeId, form: '20', number: 'REM-1', valid_until: util.ymd(d), status: 'pending', created_at: Date.now() });
  await require('../server/jobs').runReminders();
  const sent = db.all("SELECT key FROM reminders_sent WHERE kind = 'licences' AND key LIKE ?", id + ':%').map(r => r.key.split(':').pop());
  assert.deepEqual(sent, ['7'], 'the 7-day reminder, not the 30-day one');
  db.run('DELETE FROM licences WHERE id = ?', id);
});

test('audit #5: rejected licences and pharmacists are not public', async () => {
  db.insert('licences', { id: 'rej-lic', store_id: storeId, form: '21', number: 'REJECTED-LIC-9', status: 'rejected', created_at: Date.now() });
  db.insert('pharmacists', { id: 'rej-ph', store_id: storeId, name: 'Rejected Pharmacist Name', reg_no: 'REJ-REG-1', status: 'rejected', created_at: Date.now() });
  const page = await fetch(`${base}/s/${slug}`).then(r => r.text());
  assert.doesNotMatch(page, /REJECTED-LIC-9|Rejected Pharmacist Name/);
  const poster = await fetch(`${base}/s/${slug}/poster`).then(r => r.text());
  assert.doesNotMatch(poster, /REJECTED-LIC-9/);
});

test('audit #6 and #7: medicine search uses the index; no //host links', async () => {
  const page = await fetch(`${base}/medicines?q=pan+40`).then(r => r.text());
  assert.match(page, /Test Medical Hall/, 'store found through the published-items index');
  const r = await fetch(`${base}//evil.com`);
  const html = await r.text();
  assert.doesNotMatch(html, /href="\/\/evil/);
});

test('audit #8 helper: medicine and opening batch are saved together or not at all', async () => {
  const r = await owner.call('POST', '/api/meds', { name: 'Orphan Check 10', pack: 10, opening: { batch: 'OC1', exp: 'not a date', qty: 2, mrp: 10 } });
  assert.equal(r.status, 400);
  const reg = (await owner.call('GET', '/api/register')).body;
  assert.ok(!reg.meds.some(m => m.name === 'Orphan Check 10'));
  const ok = await owner.call('POST', '/api/meds', { name: 'Orphan Check 10', pack: 10, opening: { batch: 'OC1', exp: '05/30', qty: 2, mrp: 10 } });
  assert.equal(ok.status, 200);
});

test('audit #10: UTR case, zero credits and double approval', async () => {
  assert.equal((await owner.call('POST', '/api/payments', { item: 'credits:10', utr: 'abcd12345678' })).status, 200);
  assert.equal((await owner.call('POST', '/api/payments', { item: 'credits:10', utr: 'ABCD12345678' })).status, 400);
  assert.equal((await owner.call('POST', '/api/payments', { item: 'credits:0', utr: 'ZERO00001' })).status, 400);
  const admin = client(); await admin.login('admin@test.local');
  const pay = (await admin.call('GET', '/api/admin/overview')).body.payments.find(p => p.utr === 'ABCD12345678');
  const before = db.one('SELECT ai_credits FROM stores WHERE id = ?', storeId).ai_credits;
  const [x, y] = await Promise.all([admin.call('POST', `/api/admin/payments/${pay.id}`, { status: 'approved' }), admin.call('POST', `/api/admin/payments/${pay.id}`, { status: 'approved' })]);
  assert.deepEqual([x.status, y.status].sort(), [200, 400]);
  assert.equal(db.one('SELECT ai_credits FROM stores WHERE id = ?', storeId).ai_credits, before + 10);
});

test('audit #12: junk bodies and lines give 400, not 500', async () => {
  const r = await fetch(`${base}/api/sales`, { method: 'POST', headers: { 'x-requested-with': 'medistock', 'content-type': 'application/json', 'x-store': storeId, cookie: '' }, body: 'null' });
  assert.ok([400, 401].includes(r.status));
  assert.equal((await owner.call('POST', '/api/sales', { lines: [null, 5, 'x'] })).status, 400);
  const reg = (await owner.call('GET', '/api/register')).body;
  const b = reg.batches.find(x => x.qty > 0 && !x.exp.startsWith('2020'));
  assert.equal((await owner.call('POST', '/api/sales', { lines: [{ batch_id: b.id, units: 1 }], pay: 'Credit', phone: '---' })).status, 400);
  assert.equal((await owner.call('POST', '/api/store/logo', new FormData())).status, 400, 'logo upload needs a file');
});

test('CSV export helper escapes spreadsheet formulas', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'core.js'), 'utf8');
  assert.match(src, /\[=\+\\-@\\t\\r\]/);
  assert.match(src, /revokeObjectURL/);
});
