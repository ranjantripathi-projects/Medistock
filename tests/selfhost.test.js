'use strict';
// Self-hosted mode (PLANS_ENABLED=false, the default): no trial, no limits, no payment screens.
const os = require('os');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medistock-selfhost-'));
process.env.DATA_DIR = dir;
process.env.DEV_MODE = 'true';
process.env.PLANS_ENABLED = 'false';
process.env.ADMIN_EMAILS = 'admin@test.local';
const app = require('../server/index');
const db = require('../server/db');

let server, base, cookie = '', store = '';
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => { server.close(); require('../server/db').db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function call(method, url, body) {
  const headers = { 'x-requested-with': 'medistock' };
  if (cookie) headers.cookie = cookie;
  if (store) headers['x-store'] = store;
  let b;
  if (body instanceof FormData) b = body;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: b, redirect: 'manual' });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}

test('self-hosted copy is free and unlimited, with no plan or payment screens', async () => {
  const c = await call('POST', '/api/auth/code', { email: 'shop@test.local' });
  assert.equal((await call('POST', '/api/auth/verify', { email: 'shop@test.local', code: c.body.devCode })).status, 200);
  const s = await call('POST', '/api/stores', { name: 'Self Hosted Chemist', address: '2 Market Road', district: 'Agra', state: 'Uttar Pradesh', pin: '282001', phone: '9888888888' });
  assert.equal(s.status, 200); store = s.body.id;

  // Even a store whose trial ended long ago keeps working.
  db.run("UPDATE stores SET plan = 'trial', trial_ends_at = 1, ai_scans_used = 99 WHERE id = ?", store);
  const info = (await call('GET', '/api/store')).body;
  assert.equal(info.plan.active, true);
  assert.equal(info.plan.plan, 'free');
  assert.equal(info.plan.aiScansLeft, 'Unlimited');
  assert.equal((await call('GET', '/api/me')).body.app.plansEnabled, false);

  const m = await call('POST', '/api/meds', { name: 'Pan 40', pack: 15, opening: { batch: 'P1', exp: '12/30', qty: 2, mrp: 150 } });
  assert.equal(m.status, 200);
  assert.equal((await call('POST', '/api/publish', {})).status, 200, 'publishing works without a plan');

  // AI scans are not counted.
  const ocr = require('../server/ocr');
  ocr._setClient({ beta: { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ kind: 'other', supplier: '', invoice_no: '', date: '', items: [] }) }] }) } } });
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  for (let i = 0; i < 3; i++) {
    const fd = new FormData(); fd.append('images', new Blob([png], { type: 'image/png' }), 'b.png');
    assert.equal((await call('POST', '/api/ocr', fd)).status, 200);
  }

  assert.equal((await call('POST', '/api/payments', { item: 'pro', utr: 'ABC123456' })).status, 404);
  assert.equal((await fetch(base + '/plans')).status, 404);
  const home = await (await fetch(base + '/')).text();
  assert.ok(!home.includes('href="/plans"'));
});
