'use strict';
// JSON API used by the dashboard (/app) and the Windows syncer.
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('../config');
const { one, all, run, tx, insert, update } = require('../db');
const { uid, token, hmac, now, r2, ymd, weekOf, slugify, h, bad, str, parseExp } = require('../util');
const auth = require('../auth');
const S = require('../stores');
const reg = require('../register');
const imp = require('../importer');
const ocr = require('../ocr');
const master = require('../master');
const { emailConfigured, sendMail } = require('../mailer');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 4 } });
const IMG = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const DOC = { ...IMG, 'application/pdf': '.pdf' };
// Checks the file's first bytes, not just its claimed type.
function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.slice(0, 4).toString() === '%PDF') return 'application/pdf';
  return '';
}
// Deletes an old upload once nothing points to it any more.
function removeUpload(name) {
  if (!name) return;
  try { fs.rmSync(path.join(config.UPLOAD_DIR, path.basename(name)), { force: true }); } catch (e) { console.error('[uploads] could not delete', name, e.message); }
}
function saveUpload(file, allowed) {
  if (!file) return '';
  const type = sniff(file.buffer);
  if (!allowed[type]) bad('Upload a JPEG, PNG' + (allowed['application/pdf'] ? ' or PDF' : '') + ' file.');
  const name = uid() + allowed[type];
  fs.writeFileSync(path.join(config.UPLOAD_DIR, name), file.buffer);
  return name;
}

// The syncer route below uses a Bearer key and no cookie, so it does not need the CSRF header.
// Every other non-GET route does (checked right after it).
// ---------- syncer (token auth, no cookie) ----------
router.post('/sync/stock', upload.single('file'), h((req, res) => {
  const t = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const tok = t && one('SELECT * FROM api_tokens WHERE token_hash = ?', hmac(t));
  if (!tok) bad('Invalid token.', 401);
  run('UPDATE api_tokens SET last_used = ? WHERE id = ?', now(), tok.id);
  const store = one('SELECT * FROM stores WHERE id = ?', tok.store_id);
  S.requireActive(store);
  if (!S.planInfo(store).syncer) bad('The Windows syncer is included in Pro. Upgrade or buy the add-on.', 402);
  if (!req.file) bad('Send the stock file as "file".');
  const { headers, rows } = imp.readFile(req.file.buffer);
  const prof = imp.profileFor(store.register_id, headers);
  if (!prof) bad('Upload this file once from the dashboard (Stock › Import) so the columns are saved, then the syncer can send it.', 409);
  const cleaned = imp.cleanRows(headers, rows, prof.mapping, prof.options, store.register_id);
  const r = imp.commit(store, null, cleaned.rows, { mode: 'replace', zeroOthers: !!prof.options.zeroOthers, source: 'sync' });
  let published = null;
  if (req.query.publish === '1' || req.body.publish === '1') published = S.publish(store, null, { auto: true });
  S.audit(null, store.id, 'sync', `${r.rows} rows${published ? ', published' : ''}`);
  res.json({ ok: true, ...r, issues: cleaned.issues.length, published });
}));

router.use(auth.csrf);
// Routes always see req.body as a plain object (never null, a string or an array).
function objBody(req, _res, next) { if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {}; next(); }

// ---------- login ----------
router.post('/auth/code', express.json(), objBody, h(async (req, res) => res.json(await auth.requestCode(req.body.email, req.ip))));
router.post('/auth/verify', express.json(), objBody, h((req, res) => { const r = auth.verifyCode(req.body.email, req.body.code, req.ip); auth.setCookie(res, r.token); res.json({ ok: true }); }));
router.post('/auth/logout', h((req, res) => { auth.logout(req, res); res.json({ ok: true }); }));

router.use(auth.requireUser);
router.use(express.json({ limit: '2mb' }));
router.use(objBody);

// ---------- me / stores ----------
router.get('/me', h((req, res) => {
  const stores = all('SELECT s.*, m.role FROM stores s JOIN store_members m ON m.store_id = s.id WHERE m.user_id = ? ORDER BY s.created_at', req.user.id)
    .map(s => ({ id: s.id, name: s.name, slug: s.slug, role: s.role, plan: S.planInfo(s) }));
  res.json({ user: { id: req.user.id, email: req.user.email, name: req.user.name, lang: req.user.lang, is_admin: !!req.user.is_admin }, stores,
    app: { name: config.APP_NAME, baseUrl: config.BASE_URL, ocr: ocr.ocrConfigured(), email: emailConfigured(), upi: config.UPI_ID, upiName: config.UPI_NAME, plans: Object.fromEntries(Object.entries(config.PLANS).map(([k, p]) => [k, { ...p, purchasesPerMonth: p.purchasesPerMonth === Infinity ? null : p.purchasesPerMonth }])), aiCreditPrice: config.AI_CREDIT_PRICE, plansEnabled: config.PLANS_ENABLED, masterCount: master.count() } });
}));
router.put('/me', h((req, res) => { update('users', req.user.id, { name: str(req.body.name, 80), lang: req.body.lang === 'hi' ? 'hi' : 'en' }, ['name', 'lang']); res.json({ ok: true }); }));

const STORE_COLS = ['name', 'name_hi', 'type', 'address', 'address_hi', 'district', 'state', 'pin', 'phone', 'whatsapp', 'email', 'maps_url', 'hours', 'about', 'gstin', 'bill_prefix', 'bill_footer', 'alert_days', 'theme_color'];
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
function cleanHours(v) {
  let o = v; if (typeof v === 'string') { try { o = JSON.parse(v || '{}'); } catch { o = {}; } }
  const out = {}, tm = x => (/^\d{2}:\d{2}$/.test(x) ? x : '');
  for (const d of DAY_KEYS) if (o && o[d]) out[d] = { o: tm(o[d].o), c: tm(o[d].c), closed: !!o[d].closed };
  return JSON.stringify(out);
}
function cleanStore(b) {
  const o = {};
  for (const k of STORE_COLS) if (b[k] !== undefined) o[k] = k === 'hours' ? cleanHours(b.hours) : str(b[k], k === 'about' ? 1000 : 200);
  if (o.type !== undefined && !['retail', 'hospital'].includes(o.type)) o.type = 'retail';
  if (o.alert_days !== undefined) o.alert_days = Math.min(365, Math.max(7, +o.alert_days || 90));
  if (o.pin !== undefined && o.pin && !/^\d{6}$/.test(o.pin)) bad('PIN code must be 6 digits.');
  if (o.maps_url && !/^https:\/\//.test(o.maps_url)) bad('Map link must start with https://');
  if (o.theme_color && !/^#[0-9a-f]{6}$/i.test(o.theme_color)) o.theme_color = '';
  if (o.bill_prefix !== undefined) o.bill_prefix = o.bill_prefix.replace(/[^A-Za-z0-9/-]/g, '').slice(0, 10) || 'INV';
  return o;
}
router.post('/stores', h((req, res) => {
  const b = req.body; const o = cleanStore(b);
  if (!o.name) bad('Store name is required.');
  let slug = slugify(b.slug || o.name);
  if (one('SELECT 1 FROM stores WHERE slug = ?', slug) || ['app', 'api', 'admin', 'www', 'login'].includes(slug)) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  let registerId;
  if (b.share_register_with) {
    const other = one('SELECT * FROM stores WHERE id = ?', b.share_register_with);
    if (!other || S.memberRole(other.id, req.user) !== 'owner') bad('You can only share a register with your own store.');
    registerId = other.register_id;
  } else { registerId = uid(); insert('registers', { id: registerId, name: o.name, created_at: now() }); }
  const store = { id: uid(), register_id: registerId, owner_id: req.user.id, slug, ...o, plan: 'trial', trial_ends_at: now() + config.PLANS.trial.days * 864e5, created_at: now() };
  if (!store.hours) store.hours = JSON.stringify(Object.fromEntries(DAY_KEYS.map(d => [d, { o: '09:00', c: '21:00', closed: false }])));
  tx(() => { insert('stores', store); insert('store_members', { store_id: store.id, user_id: req.user.id, role: 'owner', created_at: now() }); });
  S.audit(req.user.id, store.id, 'store.create', store.name);
  res.json({ id: store.id, slug });
}));
router.get('/store', h((req, res) => {
  const s = S.storeFor(req);
  res.json({ store: { ...s, hours: JSON.parse(s.hours || '{}') }, role: req.role, plan: S.planInfo(s), url: `${config.BASE_URL}/s/${s.slug}`,
    licences: all('SELECT * FROM licences WHERE store_id = ? ORDER BY created_at', s.id),
    pharmacists: all('SELECT * FROM pharmacists WHERE store_id = ? ORDER BY created_at', s.id),
    lastPublication: one('SELECT id, week_start, week_end, published_at, item_count, hash FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 1', s.id),
    week: weekOf(),
    branches: all('SELECT id, name, slug FROM stores WHERE register_id = ? AND id != ?', s.register_id, s.id) });
}));
router.put('/store', h((req, res) => {
  const s = S.storeFor(req, { owner: true });
  const o = cleanStore(req.body);
  if (req.body.slug && req.body.slug !== s.slug) {
    const slug = slugify(req.body.slug);
    if (one('SELECT 1 FROM stores WHERE slug = ? AND id != ?', slug, s.id)) bad('That web address is taken. Try another.');
    o.slug = slug;
  }
  update('stores', s.id, o, [...STORE_COLS, 'slug']);
  res.json({ ok: true });
}));
router.post('/store/logo', upload.single('file'), h((req, res) => {
  const s = S.storeFor(req, { owner: true });
  if (!S.planInfo(s).branding) bad('Your own logo and colours come with Pro.', 402);
  if (!req.file) bad('Choose an image first.');
  update('stores', s.id, { logo_path: saveUpload(req.file, IMG) }, ['logo_path']);
  removeUpload(s.logo_path);
  res.json({ ok: true });
}));

// ---------- licences and pharmacists ----------
router.post('/licences', upload.single('file'), h((req, res) => {
  const s = S.storeFor(req, { owner: true }); const b = req.body;
  if (!str(b.number)) bad('Licence number is required.');
  const row = { form: str(b.form, 10) || '20', number: str(b.number, 60), holder: str(b.holder, 100), valid_until: /^\d{4}-\d{2}-\d{2}$/.test(b.valid_until) ? b.valid_until : '', address: str(b.address, 300) };
  if (b.id) {
    const cur = one('SELECT * FROM licences WHERE id = ? AND store_id = ?', b.id, s.id); if (!cur) bad('Not found.', 404);
    const doc = req.file ? saveUpload(req.file, DOC) : cur.doc_path;
    const changed = cur.number !== row.number || cur.form !== row.form || cur.holder !== row.holder || doc !== cur.doc_path;
    update('licences', cur.id, { ...row, doc_path: doc, ...(changed ? { status: 'pending', verified_at: null } : {}) }, ['form', 'number', 'holder', 'valid_until', 'address', 'doc_path', 'status', 'verified_at']);
    if (doc !== cur.doc_path) removeUpload(cur.doc_path);
  } else insert('licences', { id: uid(), store_id: s.id, ...row, doc_path: saveUpload(req.file, DOC), status: 'pending', created_at: now() });
  res.json({ ok: true });
}));
router.delete('/licences/:id', h((req, res) => {
  const s = S.storeFor(req, { owner: true });
  const cur = one('SELECT * FROM licences WHERE id = ? AND store_id = ?', req.params.id, s.id);
  if (cur) { run('DELETE FROM licences WHERE id = ?', cur.id); removeUpload(cur.doc_path); }
  res.json({ ok: true });
}));
router.post('/pharmacists', upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'doc', maxCount: 1 }]), h((req, res) => {
  const s = S.storeFor(req, { owner: true }); const b = req.body;
  if (!str(b.name)) bad('Pharmacist name is required.');
  const consent = b.photo_consent === 'yes' || b.photo_consent === 'true';
  const row = { name: str(b.name, 80), name_hi: str(b.name_hi, 80), qualification: str(b.qualification, 40), reg_no: str(b.reg_no, 60), council: str(b.council, 100), valid_until: /^\d{4}-\d{2}-\d{2}$/.test(b.valid_until) ? b.valid_until : '' };
  const photo = req.files?.photo?.[0] ? saveUpload(req.files.photo[0], IMG) : null;
  const doc = req.files?.doc?.[0] ? saveUpload(req.files.doc[0], DOC) : null;
  if (b.id) {
    const cur = one('SELECT * FROM pharmacists WHERE id = ? AND store_id = ?', b.id, s.id); if (!cur) bad('Not found.', 404);
    const changed = cur.reg_no !== row.reg_no || cur.name !== row.name || !!doc;
    update('pharmacists', cur.id, { ...row, ...(photo ? { photo_path: photo } : {}), ...(doc ? { doc_path: doc } : {}), photo_consent_at: consent ? (cur.photo_consent_at || now()) : null, ...(changed ? { status: 'pending', verified_at: null } : {}) },
      ['name', 'name_hi', 'qualification', 'reg_no', 'council', 'valid_until', 'photo_path', 'doc_path', 'photo_consent_at', 'status', 'verified_at']);
    if (photo) removeUpload(cur.photo_path);
    if (doc) removeUpload(cur.doc_path);
  } else insert('pharmacists', { id: uid(), store_id: s.id, ...row, photo_path: photo || '', doc_path: doc || '', photo_consent_at: consent && photo ? now() : null, status: 'pending', created_at: now() });
  res.json({ ok: true });
}));
router.delete('/pharmacists/:id', h((req, res) => {
  const s = S.storeFor(req, { owner: true });
  const cur = one('SELECT * FROM pharmacists WHERE id = ? AND store_id = ?', req.params.id, s.id);
  if (cur) { run('DELETE FROM pharmacists WHERE id = ?', cur.id); removeUpload(cur.photo_path); removeUpload(cur.doc_path); }
  res.json({ ok: true });
}));
// Private documents: only the store's members and admins.
router.get('/doc/:kind/:id', h((req, res) => {
  const tbl = req.params.kind === 'pharmacist' ? 'pharmacists' : 'licences';
  const r = one(`SELECT * FROM ${tbl} WHERE id = ?`, req.params.id);
  if (!r || !r.doc_path || !S.memberRole(r.store_id, req.user)) return res.sendStatus(404);
  res.sendFile(path.join(config.UPLOAD_DIR, path.basename(r.doc_path)));
}));

// ---------- stock register ----------
router.get('/register', h((req, res) => { const s = S.storeFor(req); res.json(reg.snapshot(s.register_id)); }));
router.post('/meds', h((req, res) => {
  const s = S.storeFor(req);
  const m = tx(() => { // the medicine is not kept if its opening batch is invalid
    const med = reg.saveMed(s.register_id, req.body);
    if (req.body.opening && typeof req.body.opening === 'object' && req.body.opening.qty !== undefined && req.body.opening.qty !== '') reg.addBatch(s.register_id, med.id, req.body.opening);
    return med;
  });
  res.json(m);
}));
router.put('/meds/:id', h((req, res) => { const s = S.storeFor(req); res.json(reg.saveMed(s.register_id, req.body, req.params.id)); }));
router.delete('/meds/:id', h((req, res) => { const s = S.storeFor(req, { owner: true }); reg.deleteMed(s.register_id, req.params.id); res.json({ ok: true }); }));
router.post('/meds/:id/batches', h((req, res) => { const s = S.storeFor(req); res.json({ id: reg.addBatch(s.register_id, req.params.id, req.body) }); }));
router.post('/batches/:id/adjust', h((req, res) => { const s = S.storeFor(req); reg.adjustBatch(s.register_id, req.params.id, req.body.qty, req.body.reason, req.user.id); res.json({ ok: true }); }));
router.post('/batches/:id/writeoff', h((req, res) => { const s = S.storeFor(req); reg.writeOff(s.register_id, req.params.id, req.body.kind, req.user.id); res.json({ ok: true }); }));
router.get('/stocklog', h((req, res) => { const s = S.storeFor(req); res.json(all('SELECT * FROM stock_log WHERE register_id = ? ORDER BY ts DESC LIMIT 300', s.register_id)); }));

router.get('/sales', h((req, res) => {
  const s = S.storeFor(req);
  const from = +req.query.from || 0, to = +req.query.to || 8.64e15;
  const rows = all('SELECT * FROM sales WHERE register_id = ? AND ts >= ? AND ts < ? ORDER BY ts DESC LIMIT 5000', s.register_id, from, to);
  res.json(rows.map(x => ({ ...x, items: JSON.parse(x.items) })));
}));
router.post('/sales', h((req, res) => { const s = S.storeFor(req); S.requireActive(s); res.json(reg.saveSale(s, req.user.id, req.body)); }));
router.get('/purchases', h((req, res) => { const s = S.storeFor(req); res.json(all('SELECT * FROM purchases WHERE register_id = ? ORDER BY date DESC, created_at DESC LIMIT 1000', s.register_id).map(p => ({ ...p, items: JSON.parse(p.items) }))); }));
router.post('/purchases', h((req, res) => { const s = S.storeFor(req); S.requireActive(s); S.checkPurchaseLimit(s); res.json(reg.savePurchase(s, req.user.id, req.body)); }));
router.post('/purchases/:id/paid', h((req, res) => { const s = S.storeFor(req); reg.markPurchasePaid(s.register_id, req.params.id); res.json({ ok: true }); }));
for (const [p, tbl] of [['suppliers', 'suppliers'], ['customers', 'customers']]) {
  router.post(`/${p}`, h((req, res) => { const s = S.storeFor(req); res.json(reg.saveParty(tbl, s.register_id, req.body)); }));
  router.put(`/${p}/:id`, h((req, res) => { const s = S.storeFor(req); res.json(reg.saveParty(tbl, s.register_id, req.body, req.params.id)); }));
  router.post(`/${p}/:id/pay`, h((req, res) => { const s = S.storeFor(req); reg.recordPayment(s.register_id, p === 'suppliers' ? 'supplier' : 'customer', req.params.id, req.body.amount, req.body.mode, req.user.id); res.json({ ok: true }); }));
}

// ---------- publishing ----------
router.get('/publications', h((req, res) => { const s = S.storeFor(req); res.json(all('SELECT id, week_start, week_end, published_at, item_count, hash, auto FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 100', s.id)); }));
router.get('/publish/preview', h((req, res) => { const s = S.storeFor(req); res.json({ items: S.buildStockList(s), week: weekOf() }); }));
router.post('/publish', h((req, res) => { const s = S.storeFor(req); const r = S.publish(s, req.user.id); S.audit(req.user.id, s.id, 'publish', r.hash); res.json(r); }));

// ---------- import ----------
router.get('/import/template.:ext(xlsx|csv)', h((req, res) => {
  res.attachment(`medistock-stock-template.${req.params.ext}`).type(req.params.ext === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(imp.templateBuffer(req.params.ext));
}));
router.post('/import/upload', upload.single('file'), h((req, res) => {
  const s = S.storeFor(req);
  if (!req.file) bad('Choose a file.');
  const { headers, rows } = imp.readFile(req.file.buffer);
  const prof = imp.profileFor(s.register_id, headers);
  const id = imp.stash({ storeId: s.id, headers, rows, filename: req.file.originalname });
  res.json({ id, headers, sample: rows.slice(0, 8), total: rows.length, mapping: prof ? prof.mapping : imp.guessMapping(headers), options: prof?.options || {}, profile: prof?.name || null, fields: imp.FIELDS });
}));
router.post('/import/preview', h((req, res) => {
  const s = S.storeFor(req);
  const p = imp.take(req.body.id, s.id);
  for (const f of Object.keys(imp.FIELDS).filter(f => imp.FIELDS[f].req && !(f === 'batch' && req.body.options?.noBatch))) if (req.body.mapping?.[f] === undefined || req.body.mapping[f] === '') bad(`Choose the column for "${imp.FIELDS[f].label}".`);
  const r = imp.cleanRows(p.headers, p.rows, req.body.mapping, req.body.options || {}, s.register_id);
  p.mapping = req.body.mapping; p.options = req.body.options || {}; p.cleaned = r.rows;
  res.json({ rows: r.rows.slice(0, 300), count: r.rows.length, newMeds: r.rows.filter(x => x.isNew).length, expired: r.rows.filter(x => x.expired).length, joined: r.rows.filter(x => x.joined > 1).length, issues: r.issues.slice(0, 300), issueCount: r.issues.length });
}));
router.post('/import/commit', h((req, res) => {
  const s = S.storeFor(req); S.requireActive(s);
  const p = imp.take(req.body.id, s.id);
  if (!p.cleaned) bad('Preview the file first.');
  if (p.committing) bad('This file is already being imported.');
  if ((req.body.mode || 'purchase') === 'purchase') S.checkPurchaseLimit(s);
  p.committing = true;
  let r;
  try {
    r = imp.commit(s, req.user.id, p.cleaned, { mode: req.body.mode === 'replace' ? 'replace' : 'purchase', zeroOthers: !!req.body.zeroOthers, supplier_id: req.body.supplier_id || null, inv: req.body.inv, date: req.body.date, status: req.body.status, skipExpired: req.body.skipExpired !== false });
  } finally { p.committing = false; }
  imp.consume(req.body.id); // done: a replay or double-click cannot import it again
  imp.saveProfile(s.register_id, req.body.profileName || p.filename, p.headers, p.mapping, { ...p.options, zeroOthers: !!req.body.zeroOthers });
  S.audit(req.user.id, s.id, 'import', `${r.rows} rows, ${r.mode}`);
  res.json(r);
}));

// ---------- AI scan ----------
router.post('/ocr', upload.array('images', 4), h(async (req, res) => {
  const s = S.storeFor(req); S.requireActive(s);
  if (!req.files?.length) bad('Take or choose a photo first.');
  const imgs = req.files.map(f => { const type = sniff(f.buffer); if (!IMG[type]) bad('Photos must be JPEG, PNG or WebP.'); if (f.size > 5 * 1024 * 1024) bad('Each photo must be under 5 MB.'); return { buffer: f.buffer, mimetype: type }; });
  auth.limit('ocr:' + s.id, 30, 3600e3);
  const reserved = S.useAiScan(s.id); // taken before the AI call, so parallel requests cannot overspend
  let data;
  try { data = await ocr.scan(imgs); }
  catch (e) { S.refundAiScan(s.id, reserved); throw e; } // a failed scan is not counted
  const name = saveUpload({ buffer: imgs[0].buffer }, IMG);
  // Match supplier and medicines already in the register.
  const sup = data.supplier_name ? all('SELECT * FROM suppliers WHERE register_id = ?', s.register_id).find(x => x.name.toLowerCase().includes(data.supplier_name.toLowerCase().slice(0, 12)) || (data.supplier_gstin && x.gstin === data.supplier_gstin)) : null;
  data.items = data.items.map(it => { const m = reg.findMedByName(s.register_id, imp.cleanName(it.name)); return { ...it, name: m ? m.name : imp.cleanName(it.name), med_id: m?.id || null, pack_n: imp.parsePack(it.pack) || m?.pack || 1, form: m?.form || imp.guessForm(it.name, '') }; });
  S.audit(req.user.id, s.id, 'ocr', `${data.items.length} items`);
  res.json({ ...data, supplier_id: sup?.id || null, image_path: name, scansLeft: S.planInfo(one('SELECT * FROM stores WHERE id = ?', s.id)).aiScansLeft });
}));

// ---------- medicine master ----------
router.get('/master/search', h((req, res) => res.json(master.search(req.query.q, 25))));

// ---------- staff ----------
router.get('/staff', h((req, res) => {
  const s = S.storeFor(req);
  res.json({ members: all('SELECT u.id, u.email, u.name, m.role FROM store_members m JOIN users u ON u.id = m.user_id WHERE m.store_id = ?', s.id), invites: all('SELECT * FROM invites WHERE store_id = ?', s.id) });
}));
router.post('/staff', h(async (req, res) => {
  const s = S.storeFor(req, { owner: true });
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!auth.validEmail(email)) bad('Enter a valid email.');
  const n = one('SELECT COUNT(*) c FROM store_members WHERE store_id = ?', s.id).c + one('SELECT COUNT(*) c FROM invites WHERE store_id = ?', s.id).c;
  if (n >= S.planInfo(s).logins) bad(`Your plan allows ${S.planInfo(s).logins} login${S.planInfo(s).logins > 1 ? 's' : ''}. Move to Pro to add staff.`, 402);
  const u = one('SELECT * FROM users WHERE email = ?', email);
  if (u) run('INSERT OR IGNORE INTO store_members (store_id, user_id, role, created_at) VALUES (?,?,?,?)', s.id, u.id, 'staff', now());
  else run('INSERT OR IGNORE INTO invites (id, store_id, email, created_at) VALUES (?,?,?,?)', uid(), s.id, email, now());
  await sendMail(email, `You have been added to ${s.name} on ${config.APP_NAME}`, `${req.user.email} added you as staff at ${s.name}.\nLog in at ${config.BASE_URL}/app with this email address.`);
  res.json({ ok: true });
}));
router.delete('/staff/:userId', h((req, res) => {
  const s = S.storeFor(req, { owner: true });
  run("DELETE FROM store_members WHERE store_id = ? AND user_id = ? AND role = 'staff'", s.id, req.params.userId);
  run('DELETE FROM invites WHERE store_id = ? AND (id = ? OR email = ?)', s.id, req.params.userId, req.params.userId);
  res.json({ ok: true });
}));

// ---------- syncer tokens ----------
router.get('/tokens', h((req, res) => { const s = S.storeFor(req, { owner: true }); res.json(all('SELECT id, name, created_at, last_used FROM api_tokens WHERE store_id = ?', s.id)); }));
router.post('/tokens', h((req, res) => {
  const s = S.storeFor(req, { owner: true });
  const t = 'ms_' + token(24);
  insert('api_tokens', { id: uid(), store_id: s.id, name: str(req.body.name, 40) || 'Syncer', token_hash: hmac(t), created_at: now() });
  res.json({ token: t });
}));
router.delete('/tokens/:id', h((req, res) => { const s = S.storeFor(req, { owner: true }); run('DELETE FROM api_tokens WHERE id = ? AND store_id = ?', req.params.id, s.id); res.json({ ok: true }); }));

// ---------- plan payments ----------
const QRCode = require('qrcode');
router.get('/upi-qr', h(async (req, res) => {
  if (!config.UPI_ID) return res.sendStatus(404);
  const amount = Math.max(1, Math.round(+req.query.amount || 0));
  const url = `upi://pay?pa=${encodeURIComponent(config.UPI_ID)}&pn=${encodeURIComponent(config.UPI_NAME)}&am=${amount}&cu=INR&tn=${encodeURIComponent(config.APP_NAME + ' ' + str(req.query.item, 30))}`;
  res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 1 }));
}));
router.get('/payments', h((req, res) => { const s = S.storeFor(req); res.json(all('SELECT * FROM sub_payments WHERE store_id = ? ORDER BY created_at DESC', s.id)); }));
router.post('/payments', h((req, res) => {
  if (!config.PLANS_ENABLED) bad('Plans are turned off on this server: everything is already free.', 404);
  const s = S.storeFor(req, { owner: true });
  const item = String(req.body.item || '');
  let amount;
  if (['basic', 'pro', 'lifetime'].includes(item)) {
    amount = config.PLANS[item].price;
    if (s.plan === 'basic' && item === 'pro' && S.planInfo(s).active) amount = Math.round((config.PLANS.pro.price - config.PLANS.basic.price) * (S.planInfo(s).daysLeft / 365)); // pay only the difference for the rest of the year
  } else if (/^credits:\d{1,5}$/.test(item)) {
    const n = +item.split(':')[1];
    if (n < 1 || n > 10000) bad('Buy between 1 and 10,000 scan credits.');
    amount = n * config.AI_CREDIT_PRICE;
  } else bad('Pick a plan.');
  amount = Math.max(1, Math.round(amount)); // never a zero or negative bill, whatever the prices in .env
  const utr = str(req.body.utr, 40).replace(/\s/g, '').toUpperCase(); // UTRs are compared without case
  if (!/^[A-Z0-9]{6,40}$/.test(utr)) bad('Enter the UPI reference (UTR) number from your payment app.');
  if (one('SELECT 1 x FROM sub_payments WHERE utr = ?', utr)) bad('This UPI reference was already submitted.');
  insert('sub_payments', { id: uid(), store_id: s.id, item, amount, utr, status: 'pending', created_by: req.user.id, created_at: now() });
  for (const a of config.ADMIN_EMAILS) sendMail(a, `Payment to check: ${s.name}`, `${s.name} paid ₹${amount} for ${item}. UTR ${utr}. Approve in the admin panel: ${config.BASE_URL}/app#admin`);
  res.json({ ok: true, amount });
}));

// ---------- admin ----------
const admin = express.Router();
admin.use(auth.requireAdmin);
admin.get('/overview', h((req, res) => {
  const stores = all('SELECT * FROM stores ORDER BY created_at DESC');
  res.json({
    stores: stores.map(s => ({ id: s.id, name: s.name, slug: s.slug, district: s.district, state: s.state, type: s.type, created_at: s.created_at, owner: one('SELECT email FROM users WHERE id = ?', s.owner_id)?.email, plan: S.planInfo(s), meds: one('SELECT COUNT(*) c FROM meds WHERE register_id = ?', s.register_id).c, lastPub: one('SELECT published_at FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 1', s.id)?.published_at || null })),
    licences: all("SELECT l.*, s.name store FROM licences l JOIN stores s ON s.id = l.store_id WHERE l.status = 'pending' ORDER BY l.created_at"),
    pharmacists: all("SELECT p.*, s.name store FROM pharmacists p JOIN stores s ON s.id = p.store_id WHERE p.status = 'pending' ORDER BY p.created_at"),
    payments: all("SELECT p.*, s.name store FROM sub_payments p JOIN stores s ON s.id = p.store_id ORDER BY p.status = 'pending' DESC, p.created_at DESC LIMIT 200"),
    users: one('SELECT COUNT(*) c FROM users').c, master: master.count(),
  });
}));
admin.get('/doc/:kind/:id', h((req, res) => {
  const tbl = req.params.kind === 'pharmacist' ? 'pharmacists' : 'licences';
  const r = one(`SELECT doc_path FROM ${tbl} WHERE id = ?`, req.params.id);
  if (!r || !r.doc_path) return res.sendStatus(404);
  res.sendFile(path.join(config.UPLOAD_DIR, path.basename(r.doc_path)));
}));
admin.post('/verify/:kind/:id', h((req, res) => {
  const tbl = req.params.kind === 'pharmacist' ? 'pharmacists' : 'licences';
  const status = req.body.status === 'verified' ? 'verified' : 'rejected';
  const r = one(`SELECT * FROM ${tbl} WHERE id = ?`, req.params.id); if (!r) bad('Not found.', 404);
  update(tbl, r.id, { status, note: str(req.body.note, 200), verified_at: status === 'verified' ? now() : null }, ['status', 'note', 'verified_at']);
  S.audit(req.user.id, r.store_id, `verify.${req.params.kind}`, status);
  res.json({ ok: true });
}));
function applyPurchase(storeId, item) {
  const s = one('SELECT * FROM stores WHERE id = ?', storeId);
  if (item.startsWith('credits:')) return run('UPDATE stores SET ai_credits = ai_credits + ? WHERE id = ?', +item.split(':')[1], s.id);
  if (item === 'syncer') return run('UPDATE stores SET syncer_addon = 1 WHERE id = ?', s.id);
  const p = config.PLANS[item]; if (!p) bad('Unknown plan.');
  const base = s.plan === item && s.plan_ends_at > now() ? s.plan_ends_at : now();
  const ends = item === 'pro' && s.plan === 'basic' && s.plan_ends_at > now() ? s.plan_ends_at : base + p.days * 864e5;
  run('UPDATE stores SET plan = ?, plan_ends_at = ? WHERE id = ?', item, ends, s.id);
}
admin.post('/payments/:id', h((req, res) => {
  const status = req.body.status === 'approved' ? 'approved' : 'rejected';
  const note = str(req.body.note, 200);
  // Read and decide inside one transaction, so two clicks cannot apply the same payment twice.
  const p = tx(() => {
    const row = one('SELECT * FROM sub_payments WHERE id = ?', req.params.id); if (!row) bad('Not found.', 404);
    if (row.status !== 'pending') bad('Already decided.');
    if (status === 'approved') applyPurchase(row.store_id, row.item);
    update('sub_payments', row.id, { status, decided_at: now(), decided_by: req.user.id, note }, ['status', 'decided_at', 'decided_by', 'note']);
    return row;
  });
  S.audit(req.user.id, p.store_id, 'payment.' + status, `${p.item} ₹${p.amount}`);
  const owner = one('SELECT u.email FROM stores s JOIN users u ON u.id = s.owner_id WHERE s.id = ?', p.store_id);
  if (owner) sendMail(owner.email, `Payment ${status}`, status === 'approved' ? `Thank you. Your ${p.item} purchase is active.` : `We could not match your payment (UTR ${p.utr}). Reply to this email with a screenshot.${note ? '\n' + note : ''}`);
  res.json({ ok: true });
}));
admin.post('/stores/:id/plan', h((req, res) => {
  const s = one('SELECT * FROM stores WHERE id = ?', req.params.id); if (!s) bad('Not found.', 404);
  const plan = req.body.plan;
  if (plan === 'trial') run('UPDATE stores SET plan = ?, trial_ends_at = ? WHERE id = ?', 'trial', now() + (+req.body.days || 7) * 864e5, s.id);
  else if (config.PLANS[plan]) run('UPDATE stores SET plan = ?, plan_ends_at = ? WHERE id = ?', plan, now() + (+req.body.days || config.PLANS[plan].days) * 864e5, s.id);
  else bad('Unknown plan.');
  if (req.body.credits) run('UPDATE stores SET ai_credits = ai_credits + ? WHERE id = ?', Math.round(+req.body.credits), s.id);
  if (req.body.syncer !== undefined) run('UPDATE stores SET syncer_addon = ? WHERE id = ?', req.body.syncer ? 1 : 0, s.id);
  S.audit(req.user.id, s.id, 'admin.plan', JSON.stringify(req.body));
  res.json({ ok: true });
}));
admin.post('/master/import', upload.array('files', 12), h((req, res) => {
  if (!req.files?.length) bad('Choose the CDCI text files.');
  const dir = path.join(config.TMP_DIR, 'cdci-' + uid());
  fs.mkdirSync(dir);
  try {
    for (const f of req.files) fs.writeFileSync(path.join(dir, path.basename(f.originalname).replace(/[^\w.\- ]/g, '_')), f.buffer);
    const lines = [];
    const n = master.importCdci(dir, { log: l => lines.push(l) });
    res.json({ ok: true, imported: n, log: lines });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}));
admin.get('/audit', h((req, res) => res.json(all('SELECT a.*, u.email FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 300'))));
router.use('/admin', admin);

module.exports = router;
