'use strict';
// Creates a demo store with stock, suppliers, bills and a published list, so you can try every screen.
// Usage: npm run seed-demo -- demo@example.com   (then log in with that email)
const { one, insert, run } = require('../server/db');
const { uid, now, ymd } = require('../server/util');
const reg = require('../server/register');
const S = require('../server/stores');
const master = require('../server/master');
master.loadStarter();

const email = String(process.argv[2] || 'demo@example.com').toLowerCase();
let user = one('SELECT * FROM users WHERE email = ?', email);
if (!user) { user = { id: uid(), email, name: 'Demo owner', lang: 'en', is_admin: 0, created_at: now() }; insert('users', user); }
const slug = 'demo-medical-store';
if (one('SELECT 1 FROM stores WHERE slug = ?', slug)) { console.log('The demo store already exists. Log in as', email); process.exit(0); }
const registerId = uid();
insert('registers', { id: registerId, name: 'Demo', created_at: now() });
const hours = {}; for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']) hours[d] = { o: '08:30', c: '22:00', closed: false }; hours.sun = { o: '10:00', c: '14:00', closed: false };
const store = { id: uid(), register_id: registerId, owner_id: user.id, slug, name: 'Demo Medical Store', name_hi: 'डेमो मेडिकल स्टोर', type: 'retail', address: '14 Station Road, Hazratganj', district: 'Lucknow', state: 'Uttar Pradesh', pin: '226001', phone: '9876543210', whatsapp: '9876543210', hours: JSON.stringify(hours), gstin: '09ABCDE1234F1Z5', bill_prefix: 'DMS', bill_footer: 'Thank you. Get well soon.', plan: 'trial', trial_ends_at: now() + 7 * 864e5, created_at: now() };
insert('stores', store);
insert('store_members', { store_id: store.id, user_id: user.id, role: 'owner', created_at: now() });
insert('licences', { id: uid(), store_id: store.id, form: '20', number: 'UP-LKO-20-123456', holder: 'Demo Owner', valid_until: '2029-03-31', address: store.address, status: 'verified', verified_at: now(), created_at: now() });
insert('licences', { id: uid(), store_id: store.id, form: '21', number: 'UP-LKO-21-123457', holder: 'Demo Owner', valid_until: '2029-03-31', address: store.address, status: 'pending', created_at: now() });
insert('pharmacists', { id: uid(), store_id: store.id, name: 'Ritu Sharma', name_hi: 'रितु शर्मा', qualification: 'D.Pharm', reg_no: 'UPPC/12345', council: 'Uttar Pradesh State Pharmacy Council', valid_until: '2028-12-31', status: 'verified', verified_at: now(), created_at: now() });
const sup1 = reg.saveParty('suppliers', registerId, { name: 'Shree Pharma Distributors', phone: '9811111111', gstin: '09AAAAA1111A1Z1', dl: 'UP-LKO-20B-1111' });
const sup2 = reg.saveParty('suppliers', registerId, { name: 'Awadh Medical Agencies', phone: '9822222222' });
const d = new Date(), mm = n => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); return `${String(x.getMonth() + 1).padStart(2, '0')}/${String(x.getFullYear()).slice(2)}`; };
const items = [
  ['Dolo 650', 'Paracetamol 650 mg', 'Micro Labs', 'Tablet', 15, 'DL4A118', mm(20), 40, 33.6, 12],
  ['Pan 40', 'Pantoprazole 40 mg', 'Alkem', 'Tablet', 15, 'PN2231', mm(14), 25, 155, 12, 'H'],
  ['Azithral 500', 'Azithromycin 500 mg', 'Alembic', 'Tablet', 5, 'AZ9921', mm(2), 10, 119.5, 12, 'H1'],
  ['Allegra 120', 'Fexofenadine 120 mg', 'Sanofi', 'Tablet', 10, 'AL5512', mm(9), 12, 199, 12],
  ['Benadryl Cough Syrup', 'Diphenhydramine', 'Kenvue', 'Syrup', 1, 'BE7731', mm(1), 6, 132, 12],
  ['Shelcal 500', 'Calcium + Vitamin D3', 'Torrent', 'Tablet', 15, 'SH3321', mm(-1), 4, 120, 12],
  ['Volini Gel 30g', 'Diclofenac', 'Sun Pharma', 'Cream/Gel', 1, 'VG1102', mm(18), 2, 140, 18],
  ['Electral Powder', 'ORS', 'FDC', 'Powder', 1, 'EL8812', mm(11), 30, 22, 12],
];
reg.savePurchase(store, user.id, { supplier_id: sup1.id, inv: 'SPD/2231', date: ymd(), status: 'Due', items: items.slice(0, 5).map(i => ({ name: i[0], batch: i[5], exp: i[6], qty: i[7], ptr: +(i[8] * 0.72).toFixed(2), mrp: i[8], gst: i[9], create: { salt: i[1], mfr: i[2], form: i[3], pack: i[4], gst: i[9], sch: i[10] || '', min_stock: 3 } })) });
reg.savePurchase(store, user.id, { supplier_id: sup2.id, inv: 'AMA/778', date: ymd(), status: 'Paid', items: items.slice(5).map(i => ({ name: i[0], batch: i[5], exp: i[6], qty: i[7], ptr: +(i[8] * 0.72).toFixed(2), mrp: i[8], gst: i[9], create: { salt: i[1], mfr: i[2], form: i[3], pack: i[4], gst: i[9], min_stock: 3 } })) });
const b = name => one('SELECT b.* FROM batches b JOIN meds m ON m.id = b.med_id WHERE m.register_id = ? AND m.name = ?', registerId, name);
reg.saveSale(store, user.id, { lines: [{ batch_id: b('Dolo 650').id, units: 15 }, { batch_id: b('Allegra 120').id, units: 10 }], pay: 'UPI', cust: 'Rahul Verma', phone: '9000000001' });
reg.saveSale(store, user.id, { lines: [{ batch_id: b('Pan 40').id, units: 30 }], pay: 'Credit', cust: 'Sunita Devi', phone: '9000000002' });
reg.saveSale(store, user.id, { lines: [{ batch_id: b('Azithral 500').id, units: 5 }], pay: 'Cash', cust: 'Amit Kumar', phone: '9000000003', doctor: 'Dr. S. Gupta' });
S.publish(one('SELECT * FROM stores WHERE id = ?', store.id), user.id);
console.log(`Demo store created: /s/${slug}\nLog in at /login as ${email}`);
