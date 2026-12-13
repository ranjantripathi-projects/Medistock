'use strict';
// Store access checks, plan limits and weekly stock publishing.
const config = require('./config');
const { one, all, run, insert, tx } = require('./db');
const { uid, now, sha256, weekOf, daysTo, bad, r2, norm } = require('./util');

function memberRole(storeId, user) {
  if (!user) return null;
  const m = one('SELECT role FROM store_members WHERE store_id = ? AND user_id = ?', storeId, user.id);
  return m ? m.role : (user.is_admin ? 'admin' : null);
}
// Loads the store named in the X-Store header (or :storeId) and checks the user may use it.
function storeFor(req, { owner = false } = {}) {
  const id = req.params.storeId || req.get('x-store') || req.query.store;
  if (!id) bad('No store selected.');
  const store = one('SELECT * FROM stores WHERE id = ?', id);
  if (!store) bad('Store not found.', 404);
  const role = memberRole(store.id, req.user);
  if (!role) bad('You do not have access to this store.', 403);
  if (owner && role === 'staff') bad('Only the store owner can do this.', 403);
  req.store = store; req.role = role;
  return store;
}

// ---- plans ----
const FREE = { plan: 'free', name: 'Self-hosted', active: true, endsAt: null, daysLeft: null, logins: 100, branding: true, syncer: true, purchasesPerMonth: null, aiScansLeft: 'Unlimited', aiCredits: 0, unlimited: true };
function planInfo(store) {
  if (!config.PLANS_ENABLED) return { ...FREE };
  const t = now();
  const p = store.plan || 'trial';
  const def = config.PLANS[p] || config.PLANS.trial;
  const ends = p === 'trial' ? store.trial_ends_at : store.plan_ends_at;
  const active = p === 'lifetime' || (ends && ends > t);
  const month = new Date().toISOString().slice(0, 7);
  const used = store.ai_scans_month === month ? store.ai_scans_used : 0;
  const scansAllowed = p === 'trial' ? Math.max(0, def.aiScansTotal - store.ai_scans_used) : Math.max(0, (def.aiScansMonth || 0) + (store.ocr_addon ? 250 : 0) - used);
  return {
    plan: p, name: def.name, active: !!active, endsAt: ends || null,
    daysLeft: ends ? Math.max(0, Math.ceil((ends - t) / 864e5)) : null,
    logins: def.logins, branding: def.branding, syncer: def.syncer || !!store.syncer_addon,
    purchasesPerMonth: def.purchasesPerMonth === Infinity ? null : def.purchasesPerMonth,
    aiScansLeft: scansAllowed + (store.ai_credits || 0), aiCredits: store.ai_credits || 0,
  };
}
function requireActive(store) {
  if (!planInfo(store).active) bad('Your plan has ended. Pick a plan in Settings › Plan to keep using this feature.', 402);
}
// Reserves one AI scan before the (slow) AI call: plan allowance first, then paid credits.
// Runs in a transaction on a fresh copy of the store row, so parallel requests cannot both take the last scan.
// Returns which bucket was used so a failed scan can be given back with refundAiScan().
function useAiScan(storeId) {
  if (!config.PLANS_ENABLED) return { bucket: 'none' };
  return tx(() => {
    const store = one('SELECT * FROM stores WHERE id = ?', storeId);
    const info = planInfo(store);
    if (info.aiScansLeft <= 0) bad('No AI scans left this month. Buy scan credits or move to Pro in Settings › Plan.', 402);
    const month = new Date().toISOString().slice(0, 7);
    const fromPlan = info.aiScansLeft - info.aiCredits > 0;
    if (store.plan === 'trial' && fromPlan) { run('UPDATE stores SET ai_scans_used = ai_scans_used + 1 WHERE id = ?', store.id); return { bucket: 'trial' }; }
    if (fromPlan) {
      if (store.ai_scans_month !== month) run('UPDATE stores SET ai_scans_month = ?, ai_scans_used = 1 WHERE id = ?', month, store.id);
      else run('UPDATE stores SET ai_scans_used = ai_scans_used + 1 WHERE id = ?', store.id);
      return { bucket: 'month', month };
    }
    run('UPDATE stores SET ai_credits = ai_credits - 1 WHERE id = ? AND ai_credits > 0', store.id);
    return { bucket: 'credit' };
  });
}
function refundAiScan(storeId, r) {
  if (r.bucket === 'none') return;
  tx(() => {
    if (r.bucket === 'credit') run('UPDATE stores SET ai_credits = ai_credits + 1 WHERE id = ?', storeId);
    else if (r.bucket === 'trial') run('UPDATE stores SET ai_scans_used = MAX(0, ai_scans_used - 1) WHERE id = ?', storeId);
    else run('UPDATE stores SET ai_scans_used = MAX(0, ai_scans_used - 1) WHERE id = ? AND ai_scans_month = ?', storeId, r.month);
  });
}
function checkPurchaseLimit(store) {
  const info = planInfo(store);
  if (!info.purchasesPerMonth) return;
  const d = new Date(); const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  const n = one('SELECT COUNT(*) c FROM purchases WHERE register_id = ? AND date >= ?', store.register_id, from).c;
  if (n >= info.purchasesPerMonth) bad(`Your plan saves ${info.purchasesPerMonth} purchase bills a month. Move to Pro for unlimited bills.`, 402);
}

// ---- weekly stock publishing ----
// Builds the public stock list from the register: expired batches never show; purchase prices only for hospitals.
function buildStockList(store) {
  const meds = all('SELECT * FROM meds WHERE register_id = ? ORDER BY name COLLATE NOCASE', store.register_id);
  const batches = all('SELECT * FROM batches WHERE register_id = ? AND qty > 0', store.register_id);
  const byMed = new Map();
  for (const b of batches) { if (daysTo(b.exp) < 0) continue; (byMed.get(b.med_id) || byMed.set(b.med_id, []).get(b.med_id)).push(b); }
  const items = [];
  for (const m of meds) {
    const bs = (byMed.get(m.id) || []).sort((a, b) => (a.exp < b.exp ? -1 : 1));
    if (!bs.length) continue;
    const qty = bs.reduce((a, b) => a + b.qty, 0);
    const lowAt = Math.max(1, m.min_stock) * m.pack;
    const item = { name: m.name, salt: m.salt || '', mfr: m.mfr || '', form: m.form, pack: m.pack, category: m.category || 'medicine', mrp: r2(bs[0].mrp), status: qty <= lowAt ? 'few' : 'in' };
    if (store.type === 'hospital') { item.ptr = r2(bs[0].ptr); item.ptc = r2(m.ptc ?? bs[0].mrp); }
    items.push(item);
  }
  return items;
}
// Canonical text that the fingerprint covers. Anyone can recompute it from the public JSON.
function canonical(pub) {
  return JSON.stringify({ store: pub.store_id, week_start: pub.week_start, week_end: pub.week_end, published_at: pub.published_at, items: pub.items });
}
function hospitalMissing(items) {
  return items.filter(i => !(i.ptr > 0) || !(i.ptc > 0) || !i.salt || !i.mfr).map(i => i.name);
}
function publish(store, userId, { auto = false } = {}) {
  requireActive(store);
  const items = buildStockList(store);
  if (!items.length) bad('There is no stock to publish yet. Add medicines and batches first.');
  if (store.type === 'hospital') {
    const miss = hospitalMissing(items);
    if (miss.length) bad(`Hospital lists need salt, company, purchase price and patient price on every row. Missing on: ${miss.slice(0, 8).join(', ')}${miss.length > 8 ? ` and ${miss.length - 8} more` : ''}.`);
  }
  const w = weekOf();
  const pub = { id: uid(), store_id: store.id, week_start: w.start, week_end: w.end, published_at: now(), items };
  pub.hash = sha256(canonical(pub));
  tx(() => {
    insert('publications', { ...pub, items: JSON.stringify(items), item_count: items.length, published_by: userId || null, auto: auto ? 1 : 0 });
    indexPublication(store.id, items);
  });
  return { id: pub.id, hash: pub.hash, week_start: w.start, week_end: w.end, item_count: items.length, published_at: pub.published_at };
}
// Keeps the public medicine search index in step with each store's latest list.
function indexPublication(storeId, items) {
  tx(() => {
    run('DELETE FROM public_items WHERE store_id = ?', storeId);
    for (const i of items) run('INSERT INTO public_items (search, store_id, name, mrp, status) VALUES (?,?,?,?,?)', norm(`${i.name} ${i.salt || ''}`), storeId, i.name, i.mrp, i.status);
  });
}
// Fills the index once for lists published before it existed.
if (!one("SELECT 1 x FROM meta WHERE key = 'public_items_v1'")) {
  for (const s of all('SELECT DISTINCT store_id FROM publications')) {
    const p = one('SELECT items FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 1', s.store_id);
    if (p) indexPublication(s.store_id, JSON.parse(p.items));
  }
  run("INSERT INTO meta (key, value) VALUES ('public_items_v1', '1')");
}
function latestPublication(storeId) {
  const p = one('SELECT * FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 1', storeId);
  if (p) p.items = JSON.parse(p.items);
  return p;
}
function verifyPublication(p) {
  const items = typeof p.items === 'string' ? JSON.parse(p.items) : p.items;
  return sha256(canonical({ ...p, items })) === p.hash;
}
// A store page is public when the plan is active and something has been published.
function storePublic(store) { return planInfo(store).active; }

function audit(userId, storeId, action, detail = '') {
  insert('audit_log', { ts: now(), user_id: userId || null, store_id: storeId || null, action, detail: String(detail).slice(0, 500) });
}

module.exports = { memberRole, storeFor, planInfo, requireActive, useAiScan, refundAiScan, checkPurchaseLimit, buildStockList, publish, latestPublication, verifyPublication, canonical, storePublic, audit };
