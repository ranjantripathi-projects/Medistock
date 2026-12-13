// Billing (POS), bill history and invoice, customers, reports.
'use strict';
(function () {
  var V = MS.V, S = MS.S, $ = MS.$, esc = MS.esc;
  var cart = []; // [{med_id, batch_id, n, unit:'pack'|'loose'}]

  function lineUnits(l) { var m = MS.med(l.med_id); return l.unit === 'loose' ? l.n : l.n * m.pack; }
  function batchOf(l) { return S.reg.batches.find(function (b) { return b.id === l.batch_id; }); }
  function lineAmt(l) { var m = MS.med(l.med_id), b = batchOf(l); return b ? MS.r2(lineUnits(l) * b.mrp / m.pack) : 0; }
  function freeUnits(batchId, except) { var b = S.reg.batches.find(function (x) { return x.id === batchId; }); var used = cart.filter(function (l) { return l !== except && l.batch_id === batchId; }).reduce(function (a, l) { return a + lineUnits(l); }, 0); return b ? b.qty - used : 0; }

  V.bill = function (el) {
    MS.title('New bill');
    el.innerHTML = '<div class="bill"><div>' +
      '<div class="srch big"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/></svg><input id="bq" placeholder="Type medicine, salt or scan barcode" autocomplete="off" aria-label="Find medicine"></div>' +
      '<p class="mute sm" style="margin-top:6px">Tip: type 2–3 letters, use ↑ ↓ and Enter. The batch that expires first is picked for you.</p>' +
      '<div class="card" id="cart" style="margin-top:12px"></div></div>' +
      '<aside class="card br"><h3>Customer</h3><label>Mobile<input id="cph" inputmode="tel" maxlength="15" autocomplete="off"></label><label>Name<input id="cnm" maxlength="80" autocomplete="off"></label><label>Doctor (for Schedule H/H1)<input id="cdr" maxlength="80"></label>' +
      '<h3>Payment</h3><div class="pay" id="pay">' + ['Cash', 'UPI', 'Card', 'Credit'].map(function (p, i) { return '<button type="button" class="chip' + (i ? '' : ' on') + '" data-p="' + p + '">' + p + '</button>'; }).join('') + '</div>' +
      '<label>Discount %<input id="disc" type="number" min="0" max="100" step="0.5" value="0" inputmode="decimal"></label>' +
      '<div class="tot" id="tot"></div><label id="paidL">Cash received<input id="paid" type="number" min="0" inputmode="decimal"></label><div id="chg" class="mute"></div>' +
      '<button class="btn p lg" id="save" type="button">Save bill</button><button class="btn" id="clr" type="button">Clear</button></aside></div>';
    MS.searchBox($('#bq'), function (q) {
      return MS.findMeds(q, 10).map(function (m) {
        var u = MS.units(m.id), st = MS.status(m);
        return { item: m, off: !u, html: '<div><b>' + esc(m.name) + '</b>' + (m.sch ? ' <span class="bd rx">' + esc(m.sch) + '</span>' : '') + '<small>' + esc([m.salt, m.mfr, m.rack && 'Rack ' + m.rack].filter(Boolean).join(' · ')) + '</small></div><div class="r"><b>' + (MS.batchesOf(m.id)[0] ? MS.inr(MS.batchesOf(m.id)[0].mrp) : '') + '</b><small>' + (u ? MS.fmtQty(u, m.pack) + ' in stock' : 'Out of stock') + '</small></div>' + (st === 'low' ? '<span class="bd low">Low</span>' : '') };
      });
    }, function (m) { add(m); $('#bq').value = ''; $('#bq').focus(); }, { empty: 'Not in your stock. Add it from Stock or a purchase.' });
    $('#pay').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; MS.$$('#pay .chip').forEach(function (c) { c.classList.toggle('on', c === b); }); draw(); };
    $('#disc').oninput = draw; $('#paid').oninput = draw;
    $('#clr').onclick = function () { cart = []; ['cph', 'cnm', 'cdr', 'paid'].forEach(function (i) { $('#' + i).value = ''; }); $('#disc').value = 0; draw(); };
    $('#cph').onchange = function () { var d = this.value.replace(/\D/g, ''); var c = d && S.reg.customers.find(function (c) { return c.phone.replace(/\D/g, '') === d; }); if (c && !$('#cnm').value) { $('#cnm').value = c.name; if (c.due > 0) MS.toast(c.name + ' owes ' + MS.inr0(c.due)); } };
    $('#save').onclick = save;
    draw();
    $('#bq').focus();
  };
  function add(m) {
    var bs = MS.batchesOf(m.id).filter(function (b) { return MS.daysTo(b.exp) >= 0 && freeUnits(b.id) > 0; });
    if (!bs.length) return MS.toast(m.name + ' is out of stock.', true);
    var have = cart.find(function (l) { return l.med_id === m.id && l.batch_id === bs[0].id && l.unit === 'pack'; });
    if (have && freeUnits(have.batch_id, have) >= (have.n + 1) * m.pack) have.n++;
    else cart.push({ med_id: m.id, batch_id: bs[0].id, n: 1, unit: freeUnits(bs[0].id) >= m.pack ? 'pack' : 'loose' });
    draw();
  }
  function totals() {
    var gross = cart.reduce(function (a, l) { return a + lineAmt(l); }, 0), d = (+$('#disc').value || 0) / 100;
    var disc = MS.r2(gross * d), net = gross - disc, total = Math.round(net);
    var taxable = cart.reduce(function (a, l) { var m = MS.med(l.med_id); return a + lineAmt(l) * (1 - d) / (1 + m.gst / 100); }, 0);
    return { gross: MS.r2(gross), disc: disc, gst: MS.r2(net - taxable), round: MS.r2(total - net), total: total };
  }
  function draw() {
    var c = $('#cart'); if (!c) return;
    if (!cart.length) c.innerHTML = '<div class="empty" style="border:0"><h3>No medicines yet</h3><p>Search above to add medicines to this bill.</p></div>';
    else c.innerHTML = '<div class="scroll"><table class="tbl cartt"><thead><tr><th>Medicine</th><th>Batch</th><th>Qty</th><th class="r">Amount</th><th></th></tr></thead><tbody>' + cart.map(function (l, i) {
      var m = MS.med(l.med_id), b = batchOf(l), bs = MS.batchesOf(m.id).filter(function (x) { return MS.daysTo(x.exp) >= 0; });
      var over = lineUnits(l) > freeUnits(l.batch_id, l);
      return '<tr><td><b>' + esc(m.name) + '</b>' + (m.sch ? ' <span class="bd rx">' + esc(m.sch) + '</span>' : '') + '<span class="mute">' + esc(m.salt) + '</span></td>' +
        '<td><select data-b="' + i + '" aria-label="Batch">' + bs.map(function (x) { return '<option value="' + x.id + '"' + (x.id === l.batch_id ? ' selected' : '') + '>' + esc(x.batch) + ' · ' + MS.expLabel(x.exp) + ' · ' + MS.inr(x.mrp) + '</option>'; }).join('') + '</select></td>' +
        '<td><div class="row" style="gap:6px;flex-wrap:wrap"><span class="step"><button type="button" data-m="' + i + '" aria-label="Less">−</button><input data-n="' + i + '" value="' + l.n + '" inputmode="numeric" aria-label="Quantity"><button type="button" data-p="' + i + '" aria-label="More">+</button></span>' +
        (m.pack > 1 ? '<select data-u="' + i + '" aria-label="Unit"><option value="pack"' + (l.unit === 'pack' ? ' selected' : '') + '>' + (m.form === 'Tablet' || m.form === 'Capsule' ? 'strip' : 'pack') + ' of ' + m.pack + '</option><option value="loose"' + (l.unit === 'loose' ? ' selected' : '') + '>loose</option></select>' : '') + '</div>' +
        (over ? '<span class="bd bad">Only ' + MS.fmtQty(freeUnits(l.batch_id, l), m.pack) + ' left</span>' : '') + '</td>' +
        '<td class="r"><b>' + MS.inr(lineAmt(l)) + '</b><span class="mute">MRP ' + MS.inr(b ? b.mrp : 0) + '</span></td><td><button class="ib" data-x="' + i + '" aria-label="Remove">✕</button></td></tr>';
    }).join('') + '</tbody></table></div>';
    var t = totals(), pay = ($('#pay .on') || {}).dataset ? $('#pay .on').dataset.p : 'Cash';
    $('#tot').innerHTML = '<div><span>Items</span><span>' + cart.length + '</span></div><div><span>MRP total</span><span>' + MS.inr(t.gross) + '</span></div>' + (t.disc ? '<div><span>Discount</span><span>−' + MS.inr(t.disc) + '</span></div>' : '') + '<div class="mute"><span>GST included</span><span>' + MS.inr(t.gst) + '</span></div>' + (t.round ? '<div class="mute"><span>Round off</span><span>' + MS.inr(t.round) + '</span></div>' : '') + '<div class="net"><span>Total</span><span>' + MS.inr0(t.total) + '</span></div>';
    $('#paidL').hidden = pay !== 'Cash';
    var paid = +$('#paid').value; $('#chg').textContent = pay === 'Cash' && paid ? (paid >= t.total ? 'Return ' + MS.inr0(paid - t.total) : 'Short by ' + MS.inr0(t.total - paid)) : '';
    c.onclick = function (e) {
      var x = e.target.closest('button'); if (!x) return;
      if (x.dataset.x !== undefined) cart.splice(+x.dataset.x, 1);
      if (x.dataset.m !== undefined) { var l = cart[+x.dataset.m]; l.n = Math.max(1, l.n - 1); }
      if (x.dataset.p !== undefined) cart[+x.dataset.p].n++;
      draw();
    };
    c.onchange = function (e) {
      var t = e.target, i;
      if (t.dataset.b !== undefined) cart[+t.dataset.b].batch_id = t.value;
      if (t.dataset.u !== undefined) { i = +t.dataset.u; var m = MS.med(cart[i].med_id); cart[i].n = t.value === 'loose' ? cart[i].n * m.pack : Math.max(1, Math.round(cart[i].n / m.pack)); cart[i].unit = t.value; }
      if (t.dataset.n !== undefined) cart[+t.dataset.n].n = Math.max(1, Math.round(+t.value || 1));
      draw();
    };
  }
  function save() {
    if (!cart.length) return MS.toast('Add a medicine first.', true);
    var rx = cart.map(function (l) { return MS.med(l.med_id); }).filter(function (m) { return m.sch === 'H1' || m.sch === 'X'; });
    if (rx.length && (!$('#cdr').value.trim() || !$('#cnm').value.trim())) return MS.toast('Schedule H1/X medicines need the patient and doctor name for the register.', true);
    var body = { lines: cart.map(function (l) { return { batch_id: l.batch_id, units: lineUnits(l) }; }), pay: $('#pay .on').dataset.p, disc_pct: +$('#disc').value || 0, cust: $('#cnm').value, phone: $('#cph').value, doctor: $('#cdr').value };
    MS.busy($('#save'), MS.post('/sales', body).then(function (sale) {
      cart = []; ['cph', 'cnm', 'cdr', 'paid'].forEach(function (i) { $('#' + i).value = ''; }); $('#disc').value = 0;
      return MS.reload().then(function () { draw(); invoice(sale); });
    })).catch(MS.fail);
  }

  // ---------- invoice ----------
  function invoice(s) {
    var st = S.info.store;
    var rows = s.items.map(function (it, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(it.name) + (it.sch ? ' (' + esc(it.sch) + ')' : '') + '</td><td>' + esc(it.batch) + '</td><td>' + MS.expLabel(it.exp) + '</td><td class="r">' + MS.fmtQty(it.units, it.pack) + '</td><td class="r">' + MS.inr(it.mrp) + '</td><td class="r">' + it.gst + '%</td><td class="r">' + MS.inr(it.amt) + '</td></tr>'; }).join('');
    var lic = S.info.licences.map(function (l) { return l.number; }).join(', ');
    var box = MS.modal(MS.mhead('Bill ' + s.no) + '<div class="inv" id="inv"><div class="ih"><div><h2>' + esc(st.name) + '</h2><p>' + esc(st.address) + (st.district ? ', ' + esc(st.district) : '') + ' ' + esc(st.pin) + '</p><p>Ph ' + esc(st.phone) + (st.gstin ? ' · GSTIN ' + esc(st.gstin) : '') + (lic ? ' · DL ' + esc(lic) : '') + '</p></div>' +
      '<div style="text-align:right"><p><b>Tax invoice ' + esc(s.no) + '</b></p><p>' + MS.dtt(s.ts) + '</p>' + (s.cust ? '<p>' + esc(s.cust) + ' ' + esc(s.phone) + '</p>' : '') + (s.doctor ? '<p>Dr. ' + esc(s.doctor) + '</p>' : '') + '<p>' + esc(s.pay) + '</p></div></div>' +
      '<table class="tbl"><thead><tr><th>#</th><th>Item</th><th>Batch</th><th>Exp</th><th class="r">Qty</th><th class="r">MRP</th><th class="r">GST</th><th class="r">Amount</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="isum"><div><span>Total MRP</span><span>' + MS.inr(s.gross) + '</span></div>' + (s.disc ? '<div><span>Discount (' + s.disc_pct + '%)</span><span>−' + MS.inr(s.disc) + '</span></div>' : '') + '<div><span>Taxable value</span><span>' + MS.inr(s.taxable) + '</span></div><div><span>GST included</span><span>' + MS.inr(s.gst) + '</span></div>' + (s.round ? '<div><span>Round off</span><span>' + MS.inr(s.round) + '</span></div>' : '') + '<div class="net"><span>Total</span><span>' + MS.inr0(s.total) + '</span></div></div>' +
      '<p class="mute sm">' + esc(st.bill_footer || 'Thank you. Get well soon.') + '</p></div>' +
      '<div class="row noprint" style="justify-content:flex-end"><button class="btn" data-close>Close</button>' + (s.phone ? '<a class="btn" id="wa" target="_blank" rel="noopener">Send on WhatsApp</a>' : '') + '<button class="btn p" id="pr">Print</button></div>', true);
    $('#pr', box).onclick = MS.printModal;
    var wa = $('#wa', box);
    if (wa) { var d = s.phone.replace(/\D/g, ''); if (d.length === 10) d = '91' + d; wa.href = 'https://wa.me/' + d + '?text=' + encodeURIComponent(st.name + '\nBill ' + s.no + ' · ' + MS.dt(s.ts) + '\n' + s.items.map(function (it) { return it.name + ' × ' + MS.fmtQty(it.units, it.pack) + ' = ' + MS.inr(it.amt); }).join('\n') + '\nTotal: ' + MS.inr0(s.total) + '\n' + (st.bill_footer || 'Thank you.')); }
  }
  MS.invoice = invoice;

  // ---------- bills list ----------
  V.sales = function (el) {
    MS.title('Bills');
    var from = MS.ymd(new Date(Date.now() - 6 * 864e5)), to = MS.ymd();
    el.innerHTML = '<div class="bartop"><label>From<input type="date" id="f" value="' + from + '"></label><label>To<input type="date" id="t" value="' + to + '"></label><div class="srch"><input id="q" placeholder="Bill no., customer or medicine" aria-label="Search bills"></div><a class="btn p" href="#bill">New bill</a></div><div id="list"></div>';
    var data = [];
    function load() { var f = new Date($('#f').value + 'T00:00').getTime(), t = new Date($('#t').value + 'T00:00').getTime() + 864e5; return MS.get('/sales?from=' + f + '&to=' + t).then(function (r) { data = r; draw(); }).catch(MS.fail); }
    function draw() {
      var q = $('#q').value.trim(), rows = data.filter(function (s) { return !q || MS.match(s.no + ' ' + s.cust + ' ' + s.phone + ' ' + s.items.map(function (i) { return i.name; }).join(' '), q); });
      var sum = rows.reduce(function (a, s) { return a + s.total; }, 0);
      $('#list').innerHTML = rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>Bill</th><th>Date</th><th>Customer</th><th>Items</th><th>Paid by</th><th class="r">Total</th></tr></thead><tbody>' + rows.map(function (s, i) { return '<tr class="click" data-i="' + data.indexOf(s) + '" tabindex="0"><td><b>' + esc(s.no) + '</b></td><td>' + MS.dtt(s.ts) + '</td><td>' + esc(s.cust || '—') + '<span class="mute">' + esc(s.phone) + '</span></td><td>' + s.items.length + '</td><td>' + (s.pay === 'Credit' ? '<span class="bd low">Credit</span>' : esc(s.pay)) + '</td><td class="r"><b>' + MS.inr0(s.total) + '</b></td></tr>'; }).join('') + '</tbody><tfoot><tr><td colspan="5">' + rows.length + ' bills</td><td class="r">' + MS.inr0(sum) + '</td></tr></tfoot></table></div>' : '<div class="empty"><h3>No bills in these dates</h3></div>';
    }
    $('#list').onclick = function (e) { var r = e.target.closest('[data-i]'); if (r) invoice(data[+r.dataset.i]); };
    $('#list').onkeydown = function (e) { if (e.key === 'Enter') { var r = e.target.closest('[data-i]'); if (r) invoice(data[+r.dataset.i]); } };
    $('#f').onchange = load; $('#t').onchange = load; $('#q').oninput = draw;
    return load();
  };

  // ---------- customers ----------
  V.customers = function (el) {
    MS.title('Customers');
    el.innerHTML = '<div class="bartop"><div class="srch"><input id="q" placeholder="Name or mobile" aria-label="Search customers"></div><label class="chk"><input type="checkbox" id="due"> Only with dues</label><button class="btn p" id="add">Add customer</button></div><div id="list"></div>';
    function draw() {
      var q = $('#q').value.trim(), only = $('#due').checked;
      var rows = S.reg.customers.filter(function (c) { return (!q || MS.match(c.name + ' ' + c.phone, q)) && (!only || c.due > 0); });
      $('#list').innerHTML = rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>Name</th><th>Mobile</th><th class="r">Due</th><th></th></tr></thead><tbody>' + rows.map(function (c) { return '<tr><td><b>' + esc(c.name) + '</b><span class="mute">' + esc(c.addr) + '</span></td><td>' + esc(c.phone) + '</td><td class="r">' + (c.due > 0 ? '<b style="color:var(--claret)">' + MS.inr(c.due) + '</b>' : '—') + '</td><td class="r"><div class="row" style="justify-content:flex-end">' + (c.due > 0 ? '<button class="btn sm" data-pay="' + c.id + '">Receive payment</button>' + (c.phone ? '<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/' + (c.phone.replace(/\D/g, '').length === 10 ? '91' : '') + c.phone.replace(/\D/g, '') + '?text=' + encodeURIComponent('Namaste ' + c.name + ', your balance at ' + S.info.store.name + ' is ' + MS.inr0(c.due) + '. Thank you.') + '">Remind</a>' : '') : '') + '<button class="btn sm" data-ed="' + c.id + '">Edit</button></div></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty"><h3>No customers yet</h3><p>Customers are added when you type a mobile number on a bill.</p></div>';
    }
    MS.partyActions($('#list'), 'customers', draw);
    $('#q').oninput = draw; $('#due').onchange = draw; $('#add').onclick = function () { MS.partyForm('customers', null, draw); };
    draw();
  };
  // Shared add/edit and payment dialogs for customers and suppliers.
  MS.partyForm = function (kind, p, done) {
    p = p || {};
    var sup = kind === 'suppliers';
    var box = MS.modal(MS.mhead((p.id ? 'Edit ' : 'Add ') + (sup ? 'supplier' : 'customer')) + '<form><div class="fg"><label class="span2">Name<input name="name" required value="' + esc(p.name) + '"></label><label>Mobile<input name="phone" inputmode="tel" value="' + esc(p.phone) + '"></label>' + (sup ? '<label>GSTIN<input name="gstin" value="' + esc(p.gstin) + '"></label><label>Drug licence no.<input name="dl" value="' + esc(p.dl) + '"></label>' : '') + '<label class="span2">Address<input name="addr" value="' + esc(p.addr) + '"></label></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">Save</button></div></form>');
    $('form', box).onsubmit = function (e) { e.preventDefault(); var o = MS.formObj(e.target); (p.id ? MS.put('/' + kind + '/' + p.id, o) : MS.post('/' + kind, o)).then(function (r) { return MS.reload().then(function () { MS.close(); MS.toast('Saved'); done && done(r); }); }).catch(MS.fail); };
  };
  MS.partyActions = function (root, kind, draw) {
    root.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var list = S.reg[kind], p = list.find(function (x) { return x.id === (b.dataset.pay || b.dataset.ed); });
      if (b.dataset.ed) MS.partyForm(kind, p, draw);
      if (b.dataset.pay) {
        var box = MS.modal(MS.mhead((kind === 'suppliers' ? 'Pay ' : 'Receive from ') + p.name) + '<p>Due: <b>' + MS.inr(p.due) + '</b></p><form><div class="fg"><label>Amount<input name="amount" type="number" step="0.01" min="0.01" max="' + p.due + '" value="' + p.due + '" required></label><label>Mode<select name="mode">' + MS.opts(['Cash', 'UPI', 'Card', 'Bank', 'Cheque']) + '</select></label></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">Save payment</button></div></form>');
        $('form', box).onsubmit = function (e) { e.preventDefault(); MS.post('/' + kind + '/' + p.id + '/pay', MS.formObj(e.target)).then(function () { return MS.reload(); }).then(function () { MS.close(); MS.toast('Payment saved'); draw(); }).catch(MS.fail); };
      }
    };
  };

  // ---------- reports ----------
  V.reports = function (el, args) {
    MS.title('Reports');
    var tab = args[0] || 'sales', d = new Date();
    var from = MS.ymd(new Date(d.getFullYear(), d.getMonth(), 1)), to = MS.ymd();
    var tabs = [['sales', 'Sales & profit'], ['gst', 'GST summary'], ['h1', 'Schedule H1 register'], ['stock', 'Stock value'], ['log', 'Stock changes']];
    el.innerHTML = '<div class="chips">' + tabs.map(function (t) { return '<a class="chip' + (t[0] === tab ? ' on' : '') + '" href="#reports/' + t[0] + '">' + t[1] + '</a>'; }).join('') + '</div>' +
      (tab === 'stock' || tab === 'log' ? '' : '<div class="bartop"><label>From<input type="date" id="f" value="' + from + '"></label><label>To<input type="date" id="t" value="' + to + '"></label><button class="btn" id="dl">Download CSV</button></div>') + '<div id="out"></div>';
    var out = $('#out');
    if (tab === 'stock') return stockValue(out);
    if (tab === 'log') return MS.get('/stocklog').then(function (rows) {
      out.innerHTML = rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>When</th><th>Medicine</th><th>Batch</th><th>What</th><th class="r">From</th><th class="r">To</th><th>Reason</th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td>' + MS.dtt(r.ts) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.batch) + '</td><td>' + ({ adjust: 'Stock corrected', 'return': 'Returned to supplier', dispose: 'Disposed' }[r.kind] || esc(r.kind)) + '</td><td class="r">' + r.from_qty + '</td><td class="r">' + r.to_qty + '</td><td>' + esc(r.reason) + (r.value ? ' (' + MS.inr(r.value) + ')' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty"><h3>No stock changes yet</h3></div>';
    });
    var rows = [];
    function load() {
      var f = new Date($('#f').value + 'T00:00').getTime(), t = new Date($('#t').value + 'T00:00').getTime() + 864e5;
      return MS.get('/sales?from=' + f + '&to=' + t).then(function (sales) {
        if (tab === 'sales') {
          var tot = 0, cost = 0, byMed = {};
          sales.forEach(function (s) { var k = s.gross ? s.total / s.gross : 1; s.items.forEach(function (it) { var amt = it.amt * k, c = it.units * it.unit_cost; tot += amt; cost += c; var x = byMed[it.name] = byMed[it.name] || { name: it.name, units: 0, pack: it.pack, amt: 0, cost: 0 }; x.units += it.units; x.amt += amt; x.cost += c; }); });
          var list = Object.values(byMed).sort(function (a, b) { return b.amt - a.amt; }), mx = list[0] ? list[0].amt : 1;
          rows = [['Medicine', 'Qty (units)', 'Sales', 'Cost', 'Profit']].concat(list.map(function (x) { return [x.name, x.units, MS.r2(x.amt), MS.r2(x.cost), MS.r2(x.amt - x.cost)]; }));
          var byPay = {}; sales.forEach(function (s) { byPay[s.pay] = (byPay[s.pay] || 0) + s.total; });
          out.innerHTML = '<div class="kpis"><div class="kpi"><span>Sales</span><strong>' + MS.inr0(tot) + '</strong><small>' + sales.length + ' bills</small></div><div class="kpi"><span>Cost of goods</span><strong>' + MS.inr0(cost) + '</strong><small>at purchase rate</small></div><div class="kpi"><span>Gross profit</span><strong>' + MS.inr0(tot - cost) + '</strong><small>' + (tot ? Math.round((tot - cost) / tot * 100) : 0) + '% margin</small></div><div class="kpi"><span>By payment</span><strong style="font-size:1rem">' + Object.keys(byPay).map(function (k) { return esc(k) + ' ' + MS.inr0(byPay[k]); }).join('<br>') + '</strong></div></div>' +
            '<div class="card"><h3>Top medicines</h3>' + (list.slice(0, 15).map(function (x) { return '<div class="hr"><span>' + esc(x.name) + '</span><i style="width:' + Math.max(2, x.amt / mx * 100) + '%"></i><b>' + MS.inr0(x.amt) + '</b></div>'; }).join('') || '<p class="mute">No sales in these dates.</p>') + '</div>';
        } else if (tab === 'gst') {
          var g = {};
          sales.forEach(function (s) { var k = s.gross ? (s.gross - s.disc) / s.gross : 1; s.items.forEach(function (it) { var net = it.amt * k, tx = net / (1 + it.gst / 100); var r = g[it.gst] = g[it.gst] || { taxable: 0, tax: 0 }; r.taxable += tx; r.tax += net - tx; }); });
          var keys = Object.keys(g).sort(function (a, b) { return a - b; });
          rows = [['GST %', 'Taxable value', 'CGST', 'SGST', 'Total GST']].concat(keys.map(function (k) { return [k, MS.r2(g[k].taxable), MS.r2(g[k].tax / 2), MS.r2(g[k].tax / 2), MS.r2(g[k].tax)]; }));
          out.innerHTML = '<div class="card scroll"><table class="tbl"><thead><tr><th>GST rate</th><th class="r">Taxable value</th><th class="r">CGST</th><th class="r">SGST</th><th class="r">Total GST</th></tr></thead><tbody>' + keys.map(function (k) { return '<tr><td>' + k + '%</td><td class="r">' + MS.inr(g[k].taxable) + '</td><td class="r">' + MS.inr(g[k].tax / 2) + '</td><td class="r">' + MS.inr(g[k].tax / 2) + '</td><td class="r">' + MS.inr(g[k].tax) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="mute sm">Sales are inclusive of GST (MRP). Intra-state split shown as CGST + SGST. Check with your accountant before filing.</p>';
        } else {
          var h1 = []; sales.forEach(function (s) { s.items.forEach(function (it) { if (it.sch === 'H1' || it.sch === 'X') h1.push([MS.dtt(s.ts), s.no, s.cust, s.phone, s.doctor, it.name, it.batch, MS.expLabel(it.exp), it.units]); }); });
          rows = [['Date', 'Bill', 'Patient', 'Mobile', 'Doctor', 'Medicine', 'Batch', 'Expiry', 'Qty (units)']].concat(h1);
          out.innerHTML = h1.length ? '<div class="card scroll"><table class="tbl"><thead><tr>' + rows[0].map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + h1.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty"><h3>No Schedule H1 sales in these dates</h3><p>Mark medicines as H1 in Stock › Edit to track them here.</p></div>';
        }
      }).catch(MS.fail);
    }
    $('#f').onchange = load; $('#t').onchange = load;
    $('#dl').onclick = function () { MS.csv('medistock-' + tab + '-' + $('#f').value + '-to-' + $('#t').value + '.csv', rows); };
    return load();
  };
  function stockValue(out) {
    var rows = S.reg.meds.map(function (m) { var bs = MS.batchesOf(m.id), u = bs.reduce(function (a, b) { return a + b.qty; }, 0); return { m: m, u: u, cost: bs.reduce(function (a, b) { return a + b.qty * b.ptr / m.pack; }, 0), mrp: bs.reduce(function (a, b) { return a + b.qty * b.mrp / m.pack; }, 0) }; }).filter(function (r) { return r.u > 0; });
    var c = rows.reduce(function (a, r) { return a + r.cost; }, 0), v = rows.reduce(function (a, r) { return a + r.mrp; }, 0);
    out.innerHTML = '<div class="kpis"><div class="kpi"><span>Stock at purchase rate</span><strong>' + MS.inr0(c) + '</strong></div><div class="kpi"><span>Stock at MRP</span><strong>' + MS.inr0(v) + '</strong></div><div class="kpi"><span>Medicines in stock</span><strong>' + rows.length + '</strong></div></div><button class="btn" id="dl2">Download CSV</button>';
    $('#dl2').onclick = function () { MS.csv('medistock-stock-value.csv', [['Medicine', 'Units', 'Value at PTR', 'Value at MRP']].concat(rows.map(function (r) { return [r.m.name, r.u, MS.r2(r.cost), MS.r2(r.mrp)]; }))); };
  }
})();
