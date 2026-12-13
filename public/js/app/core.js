// MediStock dashboard: shared helpers, state, navigation and the home screen.
// Plain browser JavaScript, no build step. Every screen is a function in V that draws into #view.
'use strict';
var MS = window.MS = { V: {}, S: { me: null, storeId: null, info: null, reg: null } };
(function () {
  var V = MS.V, S = MS.S;
  var $ = MS.$ = function (sel, root) { return (root || document).querySelector(sel); };
  MS.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = MS.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  MS.inr = function (n) { n = Number(n) || 0; return (n < 0 ? '−₹' : '₹') + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  MS.inr0 = function (n) { n = Math.round(Number(n) || 0); return (n < 0 ? '−₹' : '₹') + Math.abs(n).toLocaleString('en-IN'); };
  MS.r2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  MS.ymd = function (d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  MS.dt = function (ts) { return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  MS.dtt = function (ts) { return new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  // Expiry is stored as YYYY-MM and means the end of that month.
  MS.expEnd = function (exp) { var p = String(exp).split('-'); return new Date(+p[0], +p[1], 0, 23, 59, 59); };
  MS.daysTo = function (exp) { return Math.floor((MS.expEnd(exp) - Date.now()) / 864e5); };
  MS.expLabel = function (exp) { var p = String(exp).split('-'); return p.length === 2 ? p[1] + '/' + p[0].slice(2) : exp; };
  MS.fmtQty = function (units, pack) {
    pack = pack || 1; units = Number(units) || 0;
    if (pack === 1) return String(units);
    var full = Math.floor(units / pack), loose = units % pack;
    return full + (loose ? ' + ' + loose : '');
  };

  // Hindi letters to Latin, so "डोलो" finds "Dolo".
  var DC = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h' };
  var DM = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', '्': '', 'ृ': 'ri', '़': '' };
  var DV = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au' };
  function translit(s) {
    if (!/[ऀ-ॿ]/.test(s)) return s;
    var ch = Array.from(s), out = '';
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i], n = ch[i + 1];
      if (DC[c] !== undefined) { out += DC[c]; if (n && DM[n] === undefined && DC[n] !== undefined) out += 'a'; }
      else if (DM[c] !== undefined) out += DM[c];
      else if (DV[c] !== undefined) out += DV[c];
      else out += c;
    }
    return out;
  }
  MS.norm = function (s) { return translit(String(s == null ? '' : s)).toLowerCase().replace(/['".,()*+\-\/\\]/g, ' ').replace(/\s+/g, ' ').trim(); };
  // True when every typed word is found in the text (vowels ignored for words over 2 letters, so "pantoprazol" ≈ "pantaprazole").
  MS.match = function (text, q) {
    var t = MS.norm(text), loose = t.replace(/[aeiou ]/g, '');
    return MS.norm(q).split(' ').filter(Boolean).every(function (w) { return t.indexOf(w) >= 0 || (w.length > 2 && loose.indexOf(w.replace(/[aeiou]/g, '')) >= 0); });
  };

  // ---------- API ----------
  MS.api = function (method, url, body) {
    var opt = { method: method, headers: { 'x-requested-with': 'medistock' } };
    if (S.storeId) opt.headers['x-store'] = S.storeId;
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch('/api' + url, opt).then(function (r) {
      if (r.status === 401) { location.href = '/login'; throw new Error('Please log in.'); }
      var ct = r.headers.get('content-type') || '';
      if (!ct.includes('json')) { if (!r.ok) throw new Error('Request failed (' + r.status + ')'); return r; }
      return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Something went wrong.'); e.status = r.status; throw e; } return j; });
    });
  };
  MS.get = function (u) { return MS.api('GET', u); };
  MS.post = function (u, b) { return MS.api('POST', u, b === undefined ? {} : b); };
  MS.put = function (u, b) { return MS.api('PUT', u, b); };
  MS.del = function (u) { return MS.api('DELETE', u); };
  MS.reload = function () { return Promise.all([MS.get('/store'), MS.get('/register')]).then(function (r) { S.info = r[0]; S.reg = r[1]; banner(); }); };

  // ---------- toast, modal, confirm ----------
  var tt;
  MS.toast = function (msg, bad) { var t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(tt); tt = setTimeout(function () { t.className = ''; }, bad ? 5000 : 2600); };
  MS.fail = function (e) { MS.toast(e && e.message ? e.message : String(e), true); };
  var lastFocus;
  MS.modal = function (html, wide) {
    lastFocus = document.activeElement;
    var m = $('#modal'), box = $('.mbox', m);
    box.className = 'mbox' + (wide ? ' w' : ''); box.innerHTML = html; m.hidden = false;
    var f = box.querySelector('input,select,textarea,button:not(.ib)'); if (f) f.focus();
    return box;
  };
  MS.close = function () { $('#modal').hidden = true; $('.mbox').innerHTML = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); };
  MS.mhead = function (title) { return '<div class="mhead"><h2 id="mtitle">' + esc(title) + '</h2><button class="ib" data-close aria-label="Close">✕</button></div>'; };
  MS.confirm = function (msg, okLabel, danger) {
    return new Promise(function (res) {
      var box = MS.modal(MS.mhead('Please confirm') + '<p>' + esc(msg) + '</p><div class="row" style="justify-content:flex-end"><button class="btn" data-no>Cancel</button><button class="btn ' + (danger ? 'dp' : 'p') + '" data-yes>' + esc(okLabel || 'OK') + '</button></div>');
      box.querySelector('[data-yes]').onclick = function () { MS.close(); res(true); };
      box.querySelector('[data-no]').onclick = function () { MS.close(); res(false); };
    });
  };
  document.addEventListener('click', function (e) { if (e.target.closest('[data-close]') || e.target.id === 'modal') MS.close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#modal').hidden) MS.close(); });
  // Reads a form into a plain object.
  MS.formObj = function (f) { var o = {}; new FormData(f).forEach(function (v, k) { if (!(v instanceof File)) o[k] = v; }); return o; };
  MS.busy = function (btn, p) { btn.disabled = true; var t = btn.textContent; btn.textContent = 'Please wait…'; return p.finally(function () { btn.disabled = false; btn.textContent = t; }); };
  MS.csv = function (name, rows) {
    // Text starting with = + - @ tab or CR gets a leading ' so Excel never runs it as a formula. Real numbers stay numbers.
    var cell = function (c) {
      if (typeof c === 'number') return String(c);
      c = String(c == null ? '' : c);
      if (/^[=+\-@\t\r]/.test(c)) c = "'" + c;
      return /[",\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
    };
    var text = rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };
  MS.printModal = function () { document.body.classList.add('printing'); window.print(); document.body.classList.remove('printing'); };

  // ---------- register helpers ----------
  MS.med = function (id) { return S.reg.meds.find(function (m) { return m.id === id; }); };
  MS.batchesOf = function (medId) { return S.reg.batches.filter(function (b) { return b.med_id === medId && b.qty > 0; }).sort(function (a, b) { return a.exp < b.exp ? -1 : 1; }); };
  MS.units = function (medId) { return MS.batchesOf(medId).filter(function (b) { return MS.daysTo(b.exp) >= 0; }).reduce(function (a, b) { return a + b.qty; }, 0); };
  MS.status = function (m) { var u = MS.units(m.id); if (!u) return 'out'; return u <= Math.max(1, m.min_stock) * m.pack ? 'low' : 'ok'; };
  MS.supplier = function (id) { return S.reg.suppliers.find(function (s) { return s.id === id; }); };
  MS.FORMS = ['Tablet', 'Capsule', 'Syrup', 'Drops', 'Cream/Gel', 'Injection', 'Inhaler', 'Powder', 'Device', 'Other'];
  MS.opts = function (list, cur) { return list.map(function (x) { var v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x; return '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join(''); };
  MS.plan = function () { return S.info.plan; };
  MS.isOwner = function () { return S.info.role !== 'staff'; };

  // Search box with a results list; keyboard friendly. find(q) returns [{html, item, off}] (or a Promise of it).
  MS.searchBox = function (input, find, pick, opts) {
    opts = opts || {};
    var wrap = input.parentElement, res = document.createElement('div'), list = [], on = 0, seq = 0;
    res.className = 'res'; res.hidden = true; res.setAttribute('role', 'listbox'); wrap.appendChild(res);
    function draw() {
      res.innerHTML = list.map(function (x, i) { return '<div class="hit' + (i === on ? ' on' : '') + (x.off ? ' off' : '') + '" data-i="' + i + '" role="option">' + x.html + '</div>'; }).join('') || (input.value.trim() ? '<div class="hit off"><div>' + (opts.empty || 'Nothing found') + '</div></div>' : '');
      res.hidden = !input.value.trim() && !list.length;
    }
    function run() {
      var q = input.value.trim(), my = ++seq;
      if (!q) { list = []; res.hidden = true; return; }
      Promise.resolve(find(q)).then(function (r) { if (my !== seq) return; list = r || []; on = 0; draw(); });
    }
    var timer; input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, opts.delay || 80); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); on = Math.min(list.length - 1, on + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); on = Math.max(0, on - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (list[on]) choose(list[on]); else if (opts.onEnter) opts.onEnter(input.value.trim()); }
      else if (e.key === 'Escape') { res.hidden = true; }
    });
    function choose(x) { res.hidden = true; list = []; pick(x.item, x); }
    res.addEventListener('mousedown', function (e) { var h = e.target.closest('[data-i]'); if (h) { e.preventDefault(); choose(list[+h.dataset.i]); } });
    input.addEventListener('blur', function () { setTimeout(function () { res.hidden = true; }, 150); });
    return { clear: function () { input.value = ''; list = []; res.hidden = true; } };
  };
  // Medicines in this store's register.
  MS.findMeds = function (q, n) {
    var bc = q.replace(/\s/g, '');
    return S.reg.meds.filter(function (m) { return (m.barcode && m.barcode === bc) || MS.match(m.name + ' ' + m.salt + ' ' + m.mfr, q); }).slice(0, n || 12);
  };
  MS.masterSearch = function (q) { return MS.get('/master/search?q=' + encodeURIComponent(q)).catch(function () { return []; }); };

  // ---------- language (menu and headings) ----------
  var HI = { 'Home': 'होम', 'New bill': 'नया बिल', 'Stock': 'स्टॉक', 'Purchases': 'ख़रीद', 'Import file': 'फ़ाइल अपलोड', 'Expiry': 'एक्सपायरी', 'Customers': 'ग्राहक', 'Suppliers': 'सप्लायर', 'Reports': 'रिपोर्ट', 'Publish stock': 'स्टॉक प्रकाशित करें', 'QR & poster': 'QR और पोस्टर', 'Store details': 'दुकान की जानकारी', 'Staff': 'स्टाफ़', 'Syncer': 'सिंकर', 'Plan': 'प्लान', 'Admin': 'एडमिन', 'Bills': 'बिल', 'Scan bill': 'बिल स्कैन' };
  MS.tr = function (s) { return localStorage.getItem('ms_lang') === 'hi' && HI[s] ? HI[s] : s; };

  // ---------- navigation ----------
  var NAV = [
    ['home', 'Home', 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z'],
    ['bill', 'New bill', 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4'],
    ['sales', 'Bills', 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5'],
    ['stock', 'Stock', 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10'],
    ['purchases', 'Purchases', 'M3 3h2l3 12h11l2-8H7M9 20a1 1 0 1 0 0-.01M18 20a1 1 0 1 0 0-.01'],
    ['import', 'Import file', 'M12 3v12M7 10l5 5 5-5M4 19h16'],
    ['expiry', 'Expiry', 'M12 7v5l3 3M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z'],
    ['customers', 'Customers', 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0'],
    ['suppliers', 'Suppliers', 'M3 7h11v10H3zM14 10h4l3 3v4h-7M7 20a2 2 0 1 0 0-.01M17 20a2 2 0 1 0 0-.01'],
    ['reports', 'Reports', 'M4 20V10M10 20V4M16 20v-7M22 20H2'],
    '-',
    ['publish', 'Publish stock', 'M12 3l9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4'],
    ['qr', 'QR & poster', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3z'],
    ['settings', 'Store details', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.5-1.5L17 5l-3-1-1 2h-2L10 4 7 5l.3 2L6 8.5 4 8 3 11l2 1v0l-2 1 1 3 2-.3 1.5 1.5L7 19l3 1 1-2h2l1 2 3-1-.3-2 1.5-1.5 2 .3 1-3z'],
    ['staff', 'Staff', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-5-6'],
    ['syncer', 'Syncer', 'M4 4v6h6M20 20v-6h-6M5 15a8 8 0 0 0 14 2M19 9A8 8 0 0 0 5 7'],
    ['plan', 'Plan', 'M3 6h18v12H3zM3 10h18M7 15h4'],
  ];
  var TABS = ['home', 'bill', 'stock', 'purchases', 'more'];
  MS.icon = function (d) { return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  function drawNav(cur) {
    var items = NAV.filter(function (n) { return n[0] !== 'plan' || (S.me && S.me.app.plansEnabled); }); if (S.me && S.me.user.is_admin) items.push('-', ['admin', 'Admin', 'M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z']);
    var exp = S.reg ? S.reg.batches.filter(function (b) { var d = MS.daysTo(b.exp); return d < 31; }).length : 0;
    $('#nav').innerHTML = items.map(function (n) { return n === '-' ? '<div class="sep"></div>' : '<a href="#' + n[0] + '"' + (cur === n[0] ? ' class="on" aria-current="page"' : '') + '>' + MS.icon(n[2]) + esc(MS.tr(n[1])) + (n[0] === 'expiry' && exp ? '<span class="bd bad">' + exp + '</span>' : '') + '</a>'; }).join('');
    $('#tabs').innerHTML = TABS.map(function (k) {
      if (k === 'more') return '<button type="button" id="moreBtn">' + MS.icon('M4 6h16M4 12h16M4 18h16') + 'More</button>';
      var n = NAV.find(function (x) { return x[0] === k; }); return '<a href="#' + k + '"' + (cur === k ? ' class="on"' : '') + '>' + MS.icon(n[2]) + esc(MS.tr(n[1])) + '</a>';
    }).join('');
    $('#moreBtn').onclick = function () { $('#side').classList.toggle('open'); };
  }
  MS.title = function (t) { $('#title').textContent = MS.tr(t); document.title = MS.tr(t) + ' · MediStock'; };

  function banner() {
    var b = $('#banner'); if (!S.info) { b.innerHTML = ''; return; }
    var p = S.info.plan, html = '';
    if (!p.active) html = '<div class="alert bad">Your ' + esc(p.name) + ' has ended, so your store page is offline and billing is paused. <a href="#plan">Pick a plan</a>.</div>';
    else if (p.plan === 'trial') html = '<div class="alert">Free trial: ' + p.daysLeft + ' day' + (p.daysLeft === 1 ? '' : 's') + ' left. <a href="#plan">See plans</a>.</div>';
    else if (p.daysLeft !== null && p.daysLeft <= 15 && p.plan !== 'lifetime') html = '<div class="alert">Your plan ends in ' + p.daysLeft + ' days. <a href="#plan">Renew</a>.</div>';
    b.innerHTML = html;
  }
  MS.banner = banner;

  MS.go = function (h) { if (location.hash === '#' + h) route(); else location.hash = h; };
  function route() {
    var hash = location.hash.slice(1) || 'home', parts = hash.split('/'), name = parts[0];
    $('#side').classList.remove('open');
    if (!S.me.stores.length && name !== 'admin') name = 'onboard';
    if (!V[name]) name = 'home';
    MS.close();
    drawNav(name);
    var view = $('#view'); view.innerHTML = '';
    try { var p = V[name](view, parts.slice(1)); if (p && p.catch) p.catch(MS.fail); } catch (e) { MS.fail(e); console.error(e); }
    window.scrollTo(0, 0);
  }
  MS.route = route;

  MS.start = function () {
    var root = document.documentElement;
    if (localStorage.getItem('ms_fs')) root.dataset.fs = localStorage.getItem('ms_fs');
    if (localStorage.getItem('ms_theme')) root.dataset.theme = localStorage.getItem('ms_theme');
    $('#themeBtn').textContent = root.dataset.theme === 'dark' ? 'Light' : 'Dark';
    $('#themeBtn').onclick = function () { var t = root.dataset.theme === 'dark' ? 'light' : 'dark'; root.dataset.theme = t; localStorage.setItem('ms_theme', t); $('#themeBtn').textContent = t === 'dark' ? 'Light' : 'Dark'; };
    $('#langBtn').textContent = localStorage.getItem('ms_lang') === 'hi' ? 'English' : 'हिन्दी';
    $('#langBtn').onclick = function () { localStorage.setItem('ms_lang', localStorage.getItem('ms_lang') === 'hi' ? 'en' : 'hi'); location.reload(); };
    document.addEventListener('click', function (e) { var b = e.target.closest('button[data-fs]'); if (b) { root.dataset.fs = b.dataset.fs; localStorage.setItem('ms_fs', b.dataset.fs); } });
    $('#logout').onclick = function () { MS.post('/auth/logout').then(function () { location.href = '/'; }); };
    return MS.get('/me').then(function (me) {
      S.me = me;
      $('#who').textContent = me.user.email;
      var saved = localStorage.getItem('ms_store');
      S.storeId = me.stores.some(function (s) { return s.id === saved; }) ? saved : (me.stores[0] && me.stores[0].id);
      var sel = $('#storeSel');
      if (me.stores.length > 1) {
        sel.hidden = false;
        sel.innerHTML = me.stores.map(function (s) { return '<option value="' + s.id + '"' + (s.id === S.storeId ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '<option value="+">+ Add another store</option>';
        sel.onchange = function () { if (sel.value === '+') { sel.value = S.storeId; return MS.go('onboard'); } localStorage.setItem('ms_store', sel.value); location.reload(); };
      }
      if (!S.storeId) { window.addEventListener('hashchange', route); return route(); }
      return MS.reload().then(function () { $('#storeName').textContent = S.info.store.name; window.addEventListener('hashchange', route); route(); });
    });
  };

  // ---------- Home ----------
  V.home = function (el) {
    MS.title('Home');
    var st = S.info.store, now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return MS.get('/sales?from=' + (start - 13 * 864e5)).then(function (sales) {
      var today = sales.filter(function (s) { return s.ts >= start; });
      var tTotal = today.reduce(function (a, s) { return a + s.total; }, 0);
      var meds = S.reg.meds, low = meds.filter(function (m) { return MS.status(m) !== 'ok'; });
      var exp = S.reg.batches.filter(function (b) { return MS.daysTo(b.exp) <= (st.alert_days || 90); });
      var expired = exp.filter(function (b) { return MS.daysTo(b.exp) < 0; });
      var dues = S.reg.customers.reduce(function (a, c) { return a + (c.due || 0); }, 0);
      var days = []; for (var i = 13; i >= 0; i--) { var d0 = start - i * 864e5; days.push({ d: new Date(d0), t: sales.filter(function (s) { return s.ts >= d0 && s.ts < d0 + 864e5; }).reduce(function (a, s) { return a + s.total; }, 0) }); }
      var mx = Math.max.apply(null, days.map(function (d) { return d.t; }).concat([1]));
      var pub = S.info.lastPublication, thisWeek = pub && pub.week_start === S.info.week.start;
      var steps = [
        [S.info.licences.length > 0, 'Add your drug licence', '#settings/licence'],
        [S.info.pharmacists.length > 0, 'Add your pharmacist', '#settings/pharmacist'],
        [meds.length > 0, 'Add stock (file, bill photo or by hand)', '#import'],
        [!!pub, 'Publish this week\'s stock', '#publish'],
        [false, 'Print the counter QR poster', '#qr'],
      ];
      var setupDone = steps.slice(0, 4).every(function (s) { return s[0]; });
      el.innerHTML =
        (!thisWeek && meds.length ? '<div class="alert">This week\'s stock list is not published yet. Customers still see ' + (pub ? 'the list from ' + MS.dt(pub.published_at) : 'no list') + '. <a href="#publish">Publish now</a></div>' : '') +
        (!setupDone ? '<div class="card" style="margin-bottom:16px"><h2>Get your store page live</h2><ol class="steps-list">' + steps.map(function (s, i) { return '<li class="' + (s[0] ? 'done' : '') + '"><span class="dot">' + (s[0] ? '✓' : i + 1) + '</span><a href="' + s[2] + '">' + esc(s[1]) + '</a></li>'; }).join('') + '</ol></div>' : '') +
        '<div class="kpis">' +
        '<a class="kpi" href="#sales"><span>Sales today</span><strong>' + MS.inr0(tTotal) + '</strong><small>' + today.length + ' bill' + (today.length === 1 ? '' : 's') + '</small></a>' +
        '<a class="kpi' + (low.length ? ' kw' : '') + '" href="#stock/low"><span>Low or out of stock</span><strong>' + low.length + '</strong><small>of ' + meds.length + ' medicines</small></a>' +
        '<a class="kpi' + (expired.length ? ' bad' : exp.length ? ' kw' : '') + '" href="#expiry"><span>Expiring in ' + (st.alert_days || 90) + ' days</span><strong>' + exp.length + '</strong><small>' + expired.length + ' already expired</small></a>' +
        '<a class="kpi" href="#customers"><span>Customer dues</span><strong>' + MS.inr0(dues) + '</strong><small>to collect</small></a></div>' +
        '<div class="g2"><div class="card"><div class="chead"><h3>Sales, last 14 days</h3><a href="#reports">Reports</a></div><div class="chart"><div class="bars">' +
        days.map(function (d, i) { return '<div class="b' + (i === 13 ? ' now' : '') + '" title="' + d.d.toDateString() + ': ' + MS.inr0(d.t) + '"><span style="height:' + Math.max(2, d.t / mx * 140) + 'px"></span><em>' + d.d.getDate() + '</em></div>'; }).join('') +
        '</div></div></div><div class="card"><div class="chead"><h3>Quick actions</h3></div><div class="row">' +
        '<a class="btn p lg" href="#bill">New bill</a><a class="btn lg" href="#purchases/scan">Scan purchase bill</a><a class="btn lg" href="#import">Upload stock file</a><a class="btn lg" href="#publish">Publish stock</a></div>' +
        '<h3 style="margin-top:16px">Your store page</h3><p><a href="' + esc(S.info.url) + '" target="_blank" rel="noopener">' + esc(S.info.url.replace(/^https?:\/\//, '')) + '</a></p>' +
        (pub ? '<p class="mute sm">Last published ' + MS.dtt(pub.published_at) + ' · ' + pub.item_count + ' items</p>' : '') + '</div></div>' +
        '<div class="g2" style="margin-top:16px"><div class="card"><div class="chead"><h3>Reorder soon</h3><a href="#stock/low">All</a></div>' +
        (low.slice(0, 6).map(function (m) { return '<div class="li"><div><b>' + esc(m.name) + '</b><span class="mute sm">' + MS.fmtQty(MS.units(m.id), m.pack) + ' left</span></div><span class="bd ' + (MS.status(m) === 'out' ? 'out' : 'low') + '">' + (MS.status(m) === 'out' ? 'Out' : 'Low') + '</span></div>'; }).join('') || '<p class="mute">Nothing is running low.</p>') +
        '</div><div class="card"><div class="chead"><h3>Expiring first</h3><a href="#expiry">All</a></div>' +
        (exp.slice(0, 6).map(function (b) { var m = MS.med(b.med_id) || {}, d = MS.daysTo(b.exp); return '<div class="li"><div><b>' + esc(m.name) + '</b><span class="mute sm">Batch ' + esc(b.batch) + ' · ' + MS.fmtQty(b.qty, m.pack) + '</span></div><span class="bd ' + (d < 0 ? 'bad' : 'low') + '">' + (d < 0 ? 'Expired' : MS.expLabel(b.exp)) + '</span></div>'; }).join('') || '<p class="mute">Nothing expiring soon.</p>') +
        '</div></div>';
    });
  };

  // ---------- first store ----------
  V.onboard = function (el) {
    MS.title('Set up your store');
    var mine = S.me.stores.filter(function (s) { return s.role === 'owner'; });
    el.innerHTML = '<div class="card" style="max-width:720px"><h2>' + (S.me.stores.length ? 'Add another store' : 'Welcome! Tell us about your store') + '</h2><p class="mute">You can change all of this later in Store details.</p>' +
      '<form id="of"><div class="fg"><label class="span2">Store name<input name="name" required maxlength="120" placeholder="e.g. Gupta Medical Store"></label>' +
      '<label>Store name in Hindi (optional)<input name="name_hi" maxlength="120" lang="hi"></label><label>Type<select name="type"><option value="retail">Retail medical store</option><option value="hospital">Hospital pharmacy</option></select></label>' +
      '<label class="span2">Address<input name="address" required maxlength="200"></label><label>District<input name="district" maxlength="60"></label><label>State<input name="state" maxlength="60" value="Uttar Pradesh"></label>' +
      '<label>PIN code<input name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6"></label><label>Mobile<input name="phone" inputmode="tel" maxlength="15" required></label>' +
      (mine.length ? '<label class="span2">Stock register<select name="share_register_with"><option value="">A new, separate stock register</option>' + mine.map(function (s) { return '<option value="' + s.id + '">Share stock with ' + esc(s.name) + ' (branch)</option>'; }).join('') + '</select></label>' : '') +
      '</div><button class="btn p lg">Create store</button></form></div>';
    $('#of').onsubmit = function (e) {
      e.preventDefault();
      MS.busy(e.submitter || $('#of button'), MS.post('/stores', MS.formObj(e.target)).then(function (r) { localStorage.setItem('ms_store', r.id); location.hash = 'home'; location.reload(); })).catch(MS.fail);
    };
  };
})();
