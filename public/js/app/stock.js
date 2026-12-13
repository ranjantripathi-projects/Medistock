// Stock list, medicine form, purchases (typed or scanned), Excel/CSV import, expiry, suppliers.
'use strict';
(function () {
  var V = MS.V, S = MS.S, $ = MS.$, esc = MS.esc;

  // ---------- stock ----------
  V.stock = function (el, args) {
    MS.title('Stock');
    var f = args[0] || 'all';
    el.innerHTML = '<div class="bartop"><div class="srch"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/></svg><input id="q" placeholder="Search name, salt, company or barcode" aria-label="Search stock"></div><button class="btn p" id="add">Add medicine</button><button class="btn" id="dl">Download CSV</button></div><div class="chips" id="chips"></div><div id="list"></div>';
    function draw() {
      var q = $('#q').value.trim(), meds = S.reg.meds;
      var c = { all: meds.length, low: 0, out: 0, rx: 0 };
      meds.forEach(function (m) { var s = MS.status(m); if (s === 'low') c.low++; if (s === 'out') c.out++; if (m.sch) c.rx++; });
      $('#chips').innerHTML = [['all', 'All'], ['low', 'Low'], ['out', 'Out of stock'], ['rx', 'Schedule H/H1']].map(function (x) { return '<a class="chip' + (f === x[0] ? ' on' : '') + '" href="#stock/' + x[0] + '">' + x[1] + '<b>' + c[x[0]] + '</b></a>'; }).join('');
      var rows = meds.filter(function (m) { var s = MS.status(m); return (f === 'all' || (f === 'low' && s !== 'ok') || (f === 'out' && s === 'out') || (f === 'rx' && m.sch)) && (!q || MS.match(m.name + ' ' + m.salt + ' ' + m.mfr + ' ' + m.barcode, q)); });
      $('#list').innerHTML = rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>Medicine</th><th>Rack</th><th class="r">In stock</th><th class="r">MRP</th><th>Nearest expiry</th><th></th></tr></thead><tbody>' + rows.slice(0, 500).map(function (m) {
        var bs = MS.batchesOf(m.id), s = MS.status(m), u = MS.units(m.id), e = bs[0];
        return '<tr class="click" data-id="' + m.id + '" tabindex="0"><td><b>' + esc(m.name) + '</b>' + (m.sch ? ' <span class="bd rx">' + esc(m.sch) + '</span>' : '') + '<span class="mute">' + esc([m.salt, m.mfr, m.form + (m.pack > 1 ? ' · ' + m.pack + '/pack' : '')].filter(Boolean).join(' · ')) + '</span></td><td>' + esc(m.rack || '—') + '</td><td class="r"><b>' + MS.fmtQty(u, m.pack) + '</b>' + (s !== 'ok' ? ' <span class="bd ' + (s === 'out' ? 'out' : 'low') + '">' + (s === 'out' ? 'Out' : 'Low') + '</span>' : '') + '</td><td class="r">' + (e ? MS.inr(e.mrp) : '—') + '</td><td>' + (e ? '<span class="bd ' + (MS.daysTo(e.exp) < 0 ? 'bad' : MS.daysTo(e.exp) < 90 ? 'low' : '') + '">' + MS.expLabel(e.exp) + '</span>' : '—') + '</td><td class="r"><button class="btn sm" data-b="' + m.id + '">+ Batch</button></td></tr>';
      }).join('') + '</tbody></table></div>' + (rows.length > 500 ? '<p class="mute">Showing first 500. Search to narrow.</p>' : '') : (meds.length ? '<div class="empty"><h3>Nothing matches</h3></div>' : '<div class="empty"><h3>Your stock is empty</h3><p>Upload your stock file, scan a purchase bill, or add medicines one by one.</p><div class="row" style="justify-content:center"><a class="btn p" href="#import">Upload file</a><a class="btn" href="#purchases/scan">Scan bill</a></div></div>');
    }
    $('#list').onclick = function (e) { var b = e.target.closest('[data-b]'); if (b) { e.stopPropagation(); return batchForm(MS.med(b.dataset.b), draw); } var r = e.target.closest('[data-id]'); if (r) medDetail(MS.med(r.dataset.id), draw); };
    $('#list').onkeydown = function (e) { if (e.key === 'Enter') { var r = e.target.closest('[data-id]'); if (r) medDetail(MS.med(r.dataset.id), draw); } };
    $('#q').oninput = draw;
    $('#add').onclick = function () { medForm(null, draw); };
    $('#dl').onclick = function () { MS.csv('medistock-stock.csv', [['Medicine name', 'Salt / composition', 'Company', 'Form', 'Pack size', 'Batch', 'Expiry (MM/YY)', 'Quantity (units)', 'MRP', 'Purchase rate (PTR)', 'GST %', 'HSN', 'Rack', 'Barcode', 'Schedule']].concat(S.reg.batches.map(function (b) { var m = MS.med(b.med_id); return [m.name, m.salt, m.mfr, m.form, m.pack, b.batch, MS.expLabel(b.exp), b.qty, b.mrp, b.ptr, m.gst, m.hsn, m.rack, m.barcode, m.sch]; }))); };
    draw();
  };

  // Medicine add/edit. Search the master list to fill details.
  function medForm(m, done, preset) {
    var x = m || preset || {}, isNew = !m;
    var box = MS.modal(MS.mhead(isNew ? 'Add medicine' : 'Edit ' + m.name) +
      (isNew ? '<div class="srch" style="margin-bottom:12px"><input id="ms" placeholder="Search the medicine list (brand or salt, Hindi works too)" autocomplete="off" aria-label="Search medicine list"></div>' : '') +
      '<form><div class="fg"><label class="span2">Name<input name="name" required maxlength="120" value="' + esc(x.name) + '"></label><label class="span2">Salt / composition<input name="salt" value="' + esc(x.salt) + '"></label>' +
      '<label>Company<input name="mfr" value="' + esc(x.mfr) + '"></label><label>Form<select name="form">' + MS.opts(MS.FORMS, x.form || 'Tablet') + '</select></label>' +
      '<label>Units per pack (strip of 15 = 15)<input name="pack" type="number" min="1" value="' + (x.pack || 1) + '"></label><label>GST %<select name="gst">' + MS.opts([0, 5, 12, 18, 28], x.gst == null ? 12 : x.gst) + '</select></label>' +
      '<label>HSN<input name="hsn" value="' + esc(x.hsn) + '"></label><label>Rack<input name="rack" value="' + esc(x.rack) + '"></label>' +
      '<label>Reorder when below (packs)<input name="min_stock" type="number" min="0" value="' + (x.min_stock == null ? 2 : x.min_stock) + '"></label><label>Schedule<select name="sch">' + MS.opts([['', 'None / OTC'], ['G', 'G'], ['H', 'H'], ['H1', 'H1'], ['X', 'X']], x.sch || '') + '</select></label>' +
      '<label>Barcode<input name="barcode" value="' + esc(x.barcode) + '"></label>' + (S.info.store.type === 'hospital' ? '<label>Patient price, PTC (per pack)<input name="ptc" type="number" step="0.01" value="' + (x.ptc == null ? '' : x.ptc) + '"></label>' : '') +
      '<input type="hidden" name="master_id" value="' + (x.master_id || '') + '"></div>' +
      (isNew ? '<h3>Opening stock (optional)</h3><div class="fg4"><label>Batch<input name="o_batch"></label><label>Expiry MM/YY<input name="o_exp" placeholder="03/28"></label><label>Qty (packs)<input name="o_qty" type="number" min="0" step="any"></label><label>MRP per pack<input name="o_mrp" type="number" step="0.01" min="0"></label></div>' : '') +
      '<div class="row" style="justify-content:space-between">' + (!isNew && MS.isOwner() ? '<button type="button" class="btn d" id="delm">Delete medicine</button>' : '<span></span>') + '<div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">Save</button></div></div></form>', true);
    var form = $('form', box);
    if (isNew) MS.searchBox($('#ms', box), function (q) { return MS.masterSearch(q).then(function (r) { return r.map(function (x) { return { item: x, html: '<div><b>' + esc(x.name) + '</b>' + (x.jan_aushadhi ? ' <span class="bd">Jan Aushadhi</span>' : '') + '<small>' + esc([x.generic, x.company, x.form, x.pack && 'pack ' + x.pack].filter(Boolean).join(' · ')) + '</small></div>' }; }); }); }, function (x) {
      form.name.value = x.name; form.salt.value = x.generic || ''; form.mfr.value = x.company || ''; if (MS.FORMS.indexOf(x.form) >= 0) form.form.value = x.form; var pk = parseInt(String(x.pack || '').split(/[*x×]/).pop(), 10); if (pk > 0) form.pack.value = pk; form.master_id.value = x.id; form.o_batch.focus();
    }, { empty: 'Not in the list. Type the details below.', delay: 200 });
    form.onsubmit = function (e) {
      e.preventDefault(); var o = MS.formObj(form);
      if (isNew && o.o_qty) o.opening = { batch: o.o_batch, exp: o.o_exp, qty: o.o_qty, mrp: o.o_mrp };
      (isNew ? MS.post('/meds', o) : MS.put('/meds/' + m.id, o)).then(function (r) { return MS.reload().then(function () { MS.close(); MS.toast('Saved'); done && done(r); }); }).catch(MS.fail);
    };
    var dm = $('#delm', box); if (dm) dm.onclick = function () { MS.confirm('Delete ' + m.name + ' and all its batches? Past bills are kept.', 'Delete', true).then(function (ok) { if (ok) MS.del('/meds/' + m.id).then(MS.reload).then(function () { MS.toast('Deleted'); done && done(); }).catch(MS.fail); }); };
  }
  MS.medForm = medForm;

  function batchForm(m, done) {
    var box = MS.modal(MS.mhead('Add batch · ' + m.name) + '<form><div class="fg"><label>Batch no.<input name="batch" required></label><label>Expiry MM/YY<input name="exp" required placeholder="03/28"></label><label>Quantity (packs of ' + m.pack + ')<input name="qty" type="number" min="0" step="any" required></label>' + (m.pack > 1 ? '<label>Extra loose units<input name="loose" type="number" min="0" value="0"></label>' : '') + '<label>MRP per pack<input name="mrp" type="number" step="0.01" min="0" required></label><label>Purchase rate per pack<input name="ptr" type="number" step="0.01" min="0"></label><label class="span2">Supplier<select name="supplier_id"><option value="">—</option>' + S.reg.suppliers.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '</select></label></div><p class="mute sm">To record a supplier bill with many items, use Purchases instead.</p><div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">Add</button></div></form>');
    $('form', box).onsubmit = function (e) { e.preventDefault(); MS.post('/meds/' + m.id + '/batches', MS.formObj(e.target)).then(MS.reload).then(function () { MS.close(); MS.toast('Batch added'); done && done(); }).catch(MS.fail); };
  }

  function medDetail(m, done) {
    var bs = MS.batchesOf(m.id);
    var box = MS.modal(MS.mhead(m.name) + '<p class="mute">' + esc([m.salt, m.mfr, m.form, m.pack + ' per pack', 'GST ' + m.gst + '%', m.hsn && 'HSN ' + m.hsn].filter(Boolean).join(' · ')) + '</p>' +
      (bs.length ? '<div class="scroll"><table class="tbl"><thead><tr><th>Batch</th><th>Expiry</th><th class="r">Qty</th><th class="r">MRP</th><th class="r">PTR</th><th>Supplier</th><th></th></tr></thead><tbody>' + bs.map(function (b) { var d = MS.daysTo(b.exp), s = MS.supplier(b.supplier_id); return '<tr><td>' + esc(b.batch) + '</td><td><span class="bd ' + (d < 0 ? 'bad' : d < 90 ? 'low' : '') + '">' + MS.expLabel(b.exp) + '</span></td><td class="r">' + MS.fmtQty(b.qty, m.pack) + '</td><td class="r">' + MS.inr(b.mrp) + '</td><td class="r">' + MS.inr(b.ptr) + '</td><td>' + esc(s ? s.name : '—') + '</td><td class="r"><button class="btn sm" data-adj="' + b.id + '">Correct qty</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="empty">No stock.</p>') +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="ed">Edit details</button><button class="btn p" id="ab">Add batch</button></div>', true);
    $('#ed', box).onclick = function () { medForm(m, done); };
    $('#ab', box).onclick = function () { batchForm(m, done); };
    box.onclick = function (e) {
      var a = e.target.closest('[data-adj]'); if (!a) return;
      var b = bs.find(function (x) { return x.id === a.dataset.adj; });
      var bx = MS.modal(MS.mhead('Correct quantity · ' + m.name + ' ' + b.batch) + '<form><p>Now: <b>' + b.qty + ' units</b> (' + MS.fmtQty(b.qty, m.pack) + ' packs)</p><div class="fg"><label>Actual units on the shelf<input name="qty" type="number" min="0" value="' + b.qty + '" required></label><label>Reason<select name="reason">' + MS.opts(['Stock count', 'Damaged', 'Lost', 'Free sample', 'Entry mistake', 'Other']) + '</select></label></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">Save</button></div></form>');
      $('form', bx).onsubmit = function (ev) { ev.preventDefault(); MS.post('/batches/' + b.id + '/adjust', MS.formObj(ev.target)).then(MS.reload).then(function () { MS.close(); MS.toast('Quantity corrected'); done && done(); }).catch(MS.fail); };
    };
  }

  // ---------- purchases ----------
  V.purchases = function (el, args) {
    if (args[0] === 'new' || args[0] === 'scan') return purchaseForm(el, args[0] === 'scan');
    MS.title('Purchases');
    el.innerHTML = '<div class="bartop"><a class="btn p" href="#purchases/new">New purchase</a><a class="btn" href="#purchases/scan">Scan bill photo (AI)</a><a class="btn" href="#import">Upload Excel/CSV</a><span class="mute sm" id="lim"></span></div><div id="list"></div>';
    var p = S.info.plan; if (p.purchasesPerMonth) $('#lim').textContent = 'Your plan saves ' + p.purchasesPerMonth + ' purchase bills a month.';
    return MS.get('/purchases').then(function (rows) {
      function draw() {
        $('#list').innerHTML = rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>No.</th><th>Date</th><th>Supplier</th><th>Invoice</th><th>Items</th><th>How</th><th class="r">Total</th><th>Status</th></tr></thead><tbody>' + rows.map(function (r, i) { var s = MS.supplier(r.supplier_id); return '<tr class="click" data-i="' + i + '" tabindex="0"><td><b>' + esc(r.no) + '</b></td><td>' + esc(r.date) + '</td><td>' + esc(s ? s.name : '—') + '</td><td>' + esc(r.inv) + '</td><td>' + r.items.length + '</td><td>' + ({ manual: 'Typed', import: 'File', ocr: 'AI scan', sync: 'Syncer' }[r.source] || r.source) + '</td><td class="r">' + MS.inr0(r.total) + '</td><td>' + (r.status === 'Due' ? '<span class="bd low">Due</span>' : '<span class="bd">Paid</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty"><h3>No purchases yet</h3><p>Record supplier bills here; stock goes up automatically.</p></div>';
      }
      $('#list').onclick = function (e) {
        var tr = e.target.closest('[data-i]'); if (!tr) return; var r = rows[+tr.dataset.i], s = MS.supplier(r.supplier_id);
        var box = MS.modal(MS.mhead(r.no + (s ? ' · ' + s.name : '')) + '<p class="mute">Invoice ' + esc(r.inv || '—') + ' · ' + esc(r.date) + '</p><div class="scroll"><table class="tbl"><thead><tr><th>Item</th><th>Batch</th><th>Exp</th><th class="r">Qty</th><th class="r">Free</th><th class="r">Rate</th><th class="r">MRP</th><th class="r">GST</th></tr></thead><tbody>' + r.items.map(function (it) { return '<tr><td>' + esc(it.name) + '</td><td>' + esc(it.batch) + '</td><td>' + MS.expLabel(it.exp) + '</td><td class="r">' + it.qty + '</td><td class="r">' + (it.free || '') + '</td><td class="r">' + MS.inr(it.ptr) + '</td><td class="r">' + MS.inr(it.mrp) + '</td><td class="r">' + it.gst + '%</td></tr>'; }).join('') + '</tbody></table></div><div class="isum"><div><span>Subtotal</span><span>' + MS.inr(r.sub) + '</span></div><div><span>GST</span><span>' + MS.inr(r.gst) + '</span></div><div class="net"><span>Total</span><span>' + MS.inr0(r.total) + '</span></div></div><div class="row" style="justify-content:flex-end">' + (r.status === 'Due' ? '<button class="btn p" id="paid">Mark as paid</button>' : '') + '<button class="btn" data-close>Close</button></div>', true);
        var pb = $('#paid', box); if (pb) pb.onclick = function () { MS.post('/purchases/' + r.id + '/paid').then(MS.reload).then(function () { r.status = 'Paid'; MS.close(); draw(); MS.toast('Marked as paid'); }).catch(MS.fail); };
      };
      draw();
    });
  };

  function purchaseForm(el, scan) {
    MS.title(scan ? 'Scan bill' : 'New purchase');
    var rows = [], meta = { image_path: '', source: 'manual' };
    var plan = S.info.plan;
    el.innerHTML = (scan ? '<div class="card" style="margin-bottom:14px"><h2>Scan a purchase bill or medicine strip</h2><p class="mute">Take a clear photo in good light, whole page flat. Up to 4 photos for long bills. The AI fills the rows below; check every row before saving.</p>' +
      (S.me.app.ocr ? '' : '<div class="alert bad">AI scanning is not set up on this server yet (the server needs an Anthropic API key). You can still type the bill below.</div>') +
      '<div class="drop" id="drop"><p><b>Take photo or choose images</b></p><input type="file" id="img" accept="image/jpeg,image/png,image/webp" capture="environment" multiple style="max-width:340px"><div class="thumbs" id="th"></div><p class="mute sm" style="margin-top:8px">AI scans left: <b>' + plan.aiScansLeft + '</b>' + (plan.aiCredits ? ' (including ' + plan.aiCredits + ' credits)' : '') + (plan.unlimited ? '' : ' · <a href="#plan">Buy more</a>') + '</p></div><div class="row" style="margin-top:10px"><button class="btn p" id="go">Read the bill</button></div></div>' : '') +
      '<div class="card"><div class="fg4"><label class="span2">Supplier<select id="sup"><option value="">— choose —</option>' + S.reg.suppliers.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '<option value="+">+ Add supplier</option></select></label><label>Invoice no.<input id="inv"></label><label>Date<input id="dt" type="date" value="' + MS.ymd() + '"></label></div>' +
      '<div class="srch" style="margin-bottom:10px"><input id="pq" placeholder="Add item: search your stock or the medicine list" autocomplete="off" aria-label="Add item"></div>' +
      '<div class="scroll"><table class="tbl pt"><thead><tr><th>Medicine</th><th>Pack</th><th>Batch</th><th>Exp MM/YY</th><th>Qty (packs)</th><th>Free</th><th>Rate/pack</th><th>MRP/pack</th><th>GST</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:12px"><div class="row"><label class="chk"><input type="radio" name="st" value="Paid" checked> Paid</label><label class="chk"><input type="radio" name="st" value="Due"> Pay later (credit)</label></div><div class="row"><b id="ptot"></b><a class="btn" href="#purchases">Cancel</a><button class="btn p lg" id="sv">Save purchase</button></div></div></div>';
    function draw() {
      $('#rows').innerHTML = rows.map(function (r, i) {
        var known = r.med_id && MS.med(r.med_id);
        return '<tr data-r="' + i + '"><td class="w1"><b>' + esc(r.name) + '</b>' + (known ? '' : ' <span class="bd low">New</span>') + (r.mfr ? '<span class="mute sm" style="display:block">' + esc(r.mfr) + '</span>' : '') + '</td>' +
          '<td class="w3"><input data-k="pack" type="number" min="1" value="' + (r.pack || 1) + '"' + (known ? ' disabled title="Edit in Stock"' : '') + ' aria-label="Units per pack"></td>' +
          '<td class="w2"><input data-k="batch" value="' + esc(r.batch) + '" aria-label="Batch"></td><td class="w3"><input data-k="exp" value="' + esc(r.exp) + '" placeholder="03/28" aria-label="Expiry"></td>' +
          '<td class="w3"><input data-k="qty" type="number" min="0" step="any" value="' + (r.qty || '') + '" aria-label="Quantity"></td><td class="w3"><input data-k="free" type="number" min="0" step="any" value="' + (r.free || '') + '" aria-label="Free"></td>' +
          '<td class="w3"><input data-k="ptr" type="number" min="0" step="0.01" value="' + (r.ptr || '') + '" aria-label="Rate"></td><td class="w3"><input data-k="mrp" type="number" min="0" step="0.01" value="' + (r.mrp || '') + '" aria-label="MRP"></td>' +
          '<td class="w3"><select data-k="gst" aria-label="GST">' + MS.opts([0, 5, 12, 18, 28], r.gst == null ? 12 : r.gst) + '</select></td><td><button class="ib" data-x="' + i + '" aria-label="Remove row">✕</button></td></tr>';
      }).join('') || '<tr><td colspan="10" class="mute">No items yet.</td></tr>';
      tot();
    }
    function tot() { var s = rows.reduce(function (a, r) { return a + (+r.qty || 0) * (+r.ptr || 0) * (1 + (+r.gst || 0) / 100); }, 0); $('#ptot').textContent = rows.length ? rows.length + ' items · ' + MS.inr0(s) : ''; }
    $('#rows').oninput = $('#rows').onchange = function (e) { var t = e.target, tr = t.closest('[data-r]'); if (!tr || !t.dataset.k) return; rows[+tr.dataset.r][t.dataset.k] = t.value; tot(); };
    $('#rows').onclick = function (e) { var x = e.target.closest('[data-x]'); if (x) { rows.splice(+x.dataset.x, 1); draw(); } };
    MS.searchBox($('#pq'), function (q) {
      var mine = MS.findMeds(q, 6).map(function (m) { return { item: { mine: m }, html: '<div><b>' + esc(m.name) + '</b><small>In your stock · ' + esc(m.mfr) + '</small></div>' }; });
      return MS.masterSearch(q).then(function (r) { var have = {}; mine.forEach(function (x) { have[MS.norm(x.item.mine.name)] = 1; }); return mine.concat(r.filter(function (x) { return !have[MS.norm(x.name)]; }).slice(0, 8).map(function (x) { return { item: { master: x }, html: '<div><b>' + esc(x.name) + '</b><small>' + esc([x.generic, x.company, x.form].filter(Boolean).join(' · ')) + '</small></div><span class="bd">List</span>' }; })).concat([{ item: { typed: q }, html: '<div><b>+ Add "' + esc(q) + '" as a new medicine</b></div>' }]); });
    }, function (x) {
      var last = S.reg.batches.filter(function (b) { return x.mine && b.med_id === x.mine.id; }).pop();
      if (x.mine) rows.push({ med_id: x.mine.id, name: x.mine.name, pack: x.mine.pack, gst: x.mine.gst, mrp: last ? last.mrp : '', ptr: last ? last.ptr : '' });
      else if (x.master) { var pk = parseInt(String(x.master.pack || '').split(/[*x×]/).pop(), 10) || 1; rows.push({ name: x.master.name, salt: x.master.generic, mfr: x.master.company, form: x.master.form, pack: pk, gst: 12 }); }
      else rows.push({ name: x.typed, pack: 1, gst: 12 });
      $('#pq').value = ''; draw();
      var inp = MS.$$('#rows tr:last-child input[data-k=batch]')[0]; if (inp) inp.focus();
    }, { delay: 200 });
    $('#sup').onchange = function () { if (this.value === '+') { this.value = ''; MS.partyForm('suppliers', null, function (s) { var o = document.createElement('option'); o.value = s.id; o.textContent = s.name; $('#sup').insertBefore(o, $('#sup').lastElementChild); $('#sup').value = s.id; }); } };
    $('#sv').onclick = function () {
      if (!rows.length) return MS.toast('Add at least one item.', true);
      var body = { supplier_id: $('#sup').value || null, inv: $('#inv').value, date: $('#dt').value, status: $('input[name=st]:checked').value, source: meta.source, image_path: meta.image_path,
        items: rows.map(function (r) { return { med_id: r.med_id || null, name: r.name, batch: r.batch, exp: r.exp, qty: r.qty, free: r.free, ptr: r.ptr, mrp: r.mrp, gst: r.gst, create: r.med_id ? null : { salt: r.salt || '', mfr: r.mfr || '', form: MS.FORMS.indexOf(r.form) >= 0 ? r.form : 'Other', pack: r.pack || 1, gst: r.gst, hsn: r.hsn || '', min_stock: 2 } }; }) };
      MS.busy($('#sv'), MS.post('/purchases', body).then(function (p) { return MS.reload().then(function () { MS.toast('Saved ' + p.no + '. Stock updated.'); MS.go('purchases'); }); })).catch(MS.fail);
    };
    if (scan) {
      var files = [];
      $('#img').onchange = function () { files = Array.prototype.slice.call(this.files, 0, 4); $('#th').innerHTML = files.map(function (f) { return '<img alt="" src="' + URL.createObjectURL(f) + '">'; }).join(''); };
      $('#go').onclick = function () {
        if (!files.length) return MS.toast('Take or choose a photo first.', true);
        var fd = new FormData(); files.forEach(function (f) { fd.append('images', f); });
        MS.busy($('#go'), MS.api('POST', '/ocr', fd).then(function (r) {
          meta = { image_path: r.image_path, source: 'ocr' };
          if (r.supplier_id) $('#sup').value = r.supplier_id; else if (r.supplier_name) MS.toast('Supplier "' + r.supplier_name + '" is new. Choose or add it.');
          if (r.invoice_no) $('#inv').value = r.invoice_no;
          if (/^\d{4}-\d{2}-\d{2}$/.test(r.invoice_date || '')) $('#dt').value = r.invoice_date;
          r.items.forEach(function (it) { rows.push({ med_id: it.med_id, name: it.name, mfr: it.mfr, form: it.form, pack: it.pack_n, batch: it.batch, exp: it.exp, qty: it.qty, free: it.free, ptr: it.ptr, mrp: it.mrp, gst: it.gst, hsn: it.hsn }); });
          draw(); S.info.plan.aiScansLeft = r.scansLeft;
          MS.toast('Read ' + r.items.length + ' items. Please check each row.' + (r.notes ? ' Note: ' + r.notes : ''));
        })).catch(MS.fail);
      };
    }
    draw();
  }

  // ---------- import wizard ----------
  V.import = function (el) {
    MS.title('Import file');
    el.innerHTML = '<div class="g2"><div class="card"><h2>1. Choose your stock file</h2><p class="mute">Excel (.xlsx, .xls) or CSV from any billing software (Marg, GoFrugal, Tally, BUSY, Vyapar, RetailGraph…), or our template. We find the columns and remember them for next time.</p>' +
      '<div class="drop" id="drop"><input type="file" id="file" accept=".xlsx,.xls,.csv,.ods,text/csv" style="max-width:340px"><p class="mute sm" style="margin-top:8px">Up to 20,000 rows.</p></div></div>' +
      '<div class="card"><h2>No file? Use our template</h2><p>Fill one row per batch and upload it here.</p><div class="row"><a class="btn" href="/api/import/template.xlsx?store=' + S.storeId + '">Download Excel template</a><a class="btn" href="/api/import/template.csv?store=' + S.storeId + '">Download CSV template</a></div>' +
      '<h3 style="margin-top:14px">Every week, automatically</h3><p class="mute">The Windows syncer sends this file from your billing computer by itself. See <a href="#syncer">Syncer</a>.</p></div></div><div id="step2"></div>';
    var up;
    $('#file').onchange = function () {
      var f = this.files[0]; if (!f) return;
      var fd = new FormData(); fd.append('file', f);
      $('#step2').innerHTML = '<p class="mute">Reading the file…</p>';
      MS.api('POST', '/import/upload', fd).then(function (r) { up = r; mapping(); }).catch(function (e) { $('#step2').innerHTML = ''; MS.fail(e); });
    };
    function mapping() {
      var opt = '<option value="">— not in file —</option>' + up.headers.map(function (h, i) { return '<option value="' + i + '">' + esc(h) + '</option>'; }).join('');
      $('#step2').innerHTML = '<div class="card" style="margin-top:16px"><h2>2. Match the columns</h2>' + (up.profile ? '<div class="alert ok">We know this file format ("' + esc(up.profile) + '"). Columns are filled in from last time.</div>' : '<p class="mute">We guessed the columns. Check the ones marked * and fix any that are wrong.</p>') +
        '<p class="mute sm">' + up.total + ' rows found.</p><div class="fg4" id="map">' + Object.keys(up.fields).map(function (k) { return '<label>' + esc(up.fields[k].label) + (up.fields[k].req ? ' *' : '') + '<select data-f="' + k + '">' + opt + '</select></label>'; }).join('') + '</div>' +
        '<div class="fg3"><label>Quantity in the file is in<select id="qu"><option value="packs">Packs / strips</option><option value="units">Single units (tablets, bottles)</option></select></label><label>MRP and rate in the file are per<select id="pu"><option value="pack">Pack / strip</option><option value="unit">Single unit</option></select></label><label class="chk" style="align-self:end"><input type="checkbox" id="nb"> File has no batch numbers</label></div>' +
        '<div class="scroll" style="margin-bottom:12px"><table class="tbl"><thead><tr>' + up.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + up.sample.slice(0, 5).map(function (r) { return '<tr>' + up.headers.map(function (_, i) { return '<td>' + esc(r[i]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
        '<button class="btn p" id="pv">Check rows</button></div><div id="step3"></div>';
      MS.$$('#map select').forEach(function (s) { var v = up.mapping[s.dataset.f]; if (v !== undefined) s.value = v; });
      if (up.options.qtyUnit) $('#qu').value = up.options.qtyUnit; if (up.options.priceUnit) $('#pu').value = up.options.priceUnit; $('#nb').checked = !!up.options.noBatch;
      $('#pv').onclick = preview;
    }
    function preview() {
      var map = {}; MS.$$('#map select').forEach(function (s) { if (s.value !== '') map[s.dataset.f] = +s.value; });
      MS.busy($('#pv'), MS.post('/import/preview', { id: up.id, mapping: map, options: { qtyUnit: $('#qu').value, priceUnit: $('#pu').value, noBatch: $('#nb').checked } }).then(function (r) {
        $('#step3').innerHTML = '<div class="card" style="margin-top:16px"><h2>3. Check and import</h2><div class="kpis"><div class="kpi"><span>Rows ready</span><strong>' + r.count + '</strong></div><div class="kpi"><span>New medicines</span><strong>' + r.newMeds + '</strong><small>added to your list</small></div><div class="kpi' + (r.expired ? ' kw' : '') + '"><span>Already expired</span><strong>' + r.expired + '</strong><small>skipped by default</small></div><div class="kpi' + (r.issueCount ? ' bad' : '') + '"><span>Rows with problems</span><strong>' + r.issueCount + '</strong><small>' + r.joined + ' duplicate rows joined</small></div></div>' +
          (r.issues.length ? '<details class="faq"><summary>See the ' + r.issueCount + ' problem rows</summary><div class="scroll"><table class="tbl"><thead><tr><th>Line</th><th>Medicine</th><th>Problem</th></tr></thead><tbody>' + r.issues.map(function (x) { return '<tr><td>' + x.line + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.problems.join(', ')) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="mute sm">Rows with missing batch, expiry, quantity or MRP are left out. Fix them in the file and upload again, or add them by hand.</p></details>' : '') +
          '<div class="scroll" style="max-height:340px;overflow:auto;margin:10px 0"><table class="tbl"><thead><tr><th>Medicine</th><th>Pack</th><th>Batch</th><th>Exp</th><th class="r">Qty (packs)</th><th class="r">MRP</th><th class="r">Rate</th><th>GST</th></tr></thead><tbody>' + r.rows.map(function (x) { return '<tr><td>' + esc(x.name) + (x.isNew ? ' <span class="bd low">New</span>' : '') + (x.expired ? ' <span class="bd bad">Expired</span>' : '') + '</td><td>' + x.pack + '</td><td>' + esc(x.batch) + '</td><td>' + MS.expLabel(x.exp) + '</td><td class="r">' + x.qty + (x.free ? ' + ' + x.free : '') + '</td><td class="r">' + MS.inr(x.mrp) + '</td><td class="r">' + MS.inr(x.ptr) + '</td><td>' + x.gst + '%</td></tr>'; }).join('') + '</tbody></table></div>' +
          '<fieldset class="card" style="margin-bottom:12px"><legend><b>What is this file?</b></legend><label class="chk"><input type="radio" name="mode" value="purchase" checked> A purchase bill: add these quantities to my stock</label><label class="chk"><input type="radio" name="mode" value="replace"> My full current stock (stock-take): set my stock to these numbers</label><label class="chk" id="zl" hidden><input type="checkbox" id="zo"> Also set every batch that is not in this file to zero</label>' +
          '<div class="fg3" id="pinfo"><label>Supplier<select id="isup"><option value="">—</option>' + S.reg.suppliers.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '</select></label><label>Invoice no.<input id="iinv"></label><label>Date<input type="date" id="idt" value="' + MS.ymd() + '"></label></div></fieldset>' +
          '<div class="row"><label style="flex:1 1 240px">Remember this format as<input id="pname" value="' + esc(up.profile || 'My billing software') + '"></label><label class="chk"><input type="checkbox" id="ie"> Import expired batches too</label><button class="btn p lg" id="imp">Import ' + r.count + ' rows</button></div></div>';
        MS.$$('input[name=mode]').forEach(function (x) { x.onchange = function () { var rep = $('input[name=mode]:checked').value === 'replace'; $('#zl').hidden = !rep; $('#pinfo').hidden = rep; }; });
        $('#imp').onclick = function () {
          var mode = $('input[name=mode]:checked').value;
          var go = function () { MS.busy($('#imp'), MS.post('/import/commit', { id: up.id, mode: mode, zeroOthers: $('#zo').checked, supplier_id: $('#isup').value || null, inv: $('#iinv').value, date: $('#idt').value, profileName: $('#pname').value, skipExpired: !$('#ie').checked }).then(function (res) { return MS.reload().then(function () { MS.modal(MS.mhead('Import done') + '<p>' + res.rows + ' rows imported. ' + res.created + ' new medicines added.' + (res.purchase ? ' Saved as purchase ' + esc(res.purchase) + '.' : '') + (res.zeroed ? ' ' + res.zeroed + ' other batches set to zero.' : '') + '</p><p>Next: publish this week\'s stock so customers see it.</p><div class="row" style="justify-content:flex-end"><a class="btn" href="#stock" data-close>See stock</a><a class="btn p" href="#publish" data-close>Publish now</a></div>'); }); })).catch(MS.fail); };
          if (mode === 'replace' && $('#zo').checked) MS.confirm('Every batch not in this file will be set to zero. Continue?', 'Yes, import').then(function (ok) { if (ok) go(); }); else go();
        };
      })).catch(MS.fail);
    }
  };

  // ---------- expiry ----------
  V.expiry = function (el, args) {
    MS.title('Expiry');
    var w = args[0] || '90';
    function draw() {
      var lim = w === 'expired' ? -1 : +w;
      var all = S.reg.batches.map(function (b) { return { b: b, m: MS.med(b.med_id), d: MS.daysTo(b.exp) }; }).filter(function (x) { return x.m; });
      var cnt = { expired: 0, 30: 0, 90: 0, 180: 0 }; all.forEach(function (x) { if (x.d < 0) cnt.expired++; else { if (x.d <= 30) cnt[30]++; if (x.d <= 90) cnt[90]++; if (x.d <= 180) cnt[180]++; } });
      var rows = all.filter(function (x) { return w === 'expired' ? x.d < 0 : x.d >= 0 && x.d <= lim; }).sort(function (a, b) { return a.d - b.d; });
      var val = rows.reduce(function (a, x) { return a + x.b.qty * x.b.ptr / x.m.pack; }, 0);
      el.innerHTML = '<div class="chips">' + [['expired', 'Expired'], ['30', '30 days'], ['90', '90 days'], ['180', '180 days']].map(function (x) { return '<a class="chip' + (w === x[0] ? ' on' : '') + '" href="#expiry/' + x[0] + '">' + x[1] + '<b>' + cnt[x[0]] + '</b></a>'; }).join('') + '</div>' +
        '<p class="note">Expired batches never show on your public page and cannot be billed. Value at purchase rate: <b>' + MS.inr0(val) + '</b>. Return to the supplier before the return window closes.</p>' +
        (rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="r">Qty</th><th class="r">Value</th><th>Supplier</th><th></th></tr></thead><tbody>' + rows.map(function (x) { var s = MS.supplier(x.b.supplier_id); return '<tr><td><b>' + esc(x.m.name) + '</b><span class="mute">' + esc(x.m.mfr) + '</span></td><td>' + esc(x.b.batch) + '</td><td><span class="bd ' + (x.d < 0 ? 'bad' : x.d <= 30 ? 'bad' : 'low') + '">' + MS.expLabel(x.b.exp) + (x.d >= 0 ? ' · ' + x.d + 'd' : '') + '</span></td><td class="r">' + MS.fmtQty(x.b.qty, x.m.pack) + '</td><td class="r">' + MS.inr(x.b.qty * x.b.ptr / x.m.pack) + '</td><td>' + esc(s ? s.name : '—') + '</td><td class="r"><div class="row" style="justify-content:flex-end"><button class="btn sm" data-ret="' + x.b.id + '">Returned</button><button class="btn sm d" data-dis="' + x.b.id + '">Disposed</button></div></td></tr>'; }).join('') + '</tbody></table></div><div class="row" style="margin-top:10px"><button class="btn" id="dl">Download list for supplier (CSV)</button></div>' : '<div class="empty"><h3>Nothing here</h3></div>');
      var d = $('#dl'); if (d) d.onclick = function () { MS.csv('expiry-' + w + '.csv', [['Medicine', 'Company', 'Batch', 'Expiry', 'Units', 'Value', 'Supplier']].concat(rows.map(function (x) { var s = MS.supplier(x.b.supplier_id); return [x.m.name, x.m.mfr, x.b.batch, MS.expLabel(x.b.exp), x.b.qty, MS.r2(x.b.qty * x.b.ptr / x.m.pack), s ? s.name : '']; }))); };
    }
    el.onclick = function (e) {
      var b = e.target.closest('[data-ret],[data-dis]'); if (!b) return;
      var kind = b.dataset.ret ? 'return' : 'dispose', id = b.dataset.ret || b.dataset.dis;
      MS.confirm(kind === 'return' ? 'Mark this batch as returned to the supplier? Its quantity becomes zero.' : 'Mark this batch as disposed? Its quantity becomes zero.', kind === 'return' ? 'Returned' : 'Disposed', kind !== 'return').then(function (ok) { if (ok) MS.post('/batches/' + id + '/writeoff', { kind: kind }).then(MS.reload).then(function () { MS.toast('Done'); draw(); }).catch(MS.fail); });
    };
    draw();
  };

  // ---------- suppliers ----------
  V.suppliers = function (el) {
    MS.title('Suppliers');
    el.innerHTML = '<div class="bartop"><div class="srch"><input id="q" placeholder="Search suppliers" aria-label="Search suppliers"></div><button class="btn p" id="add">Add supplier</button></div><div id="list"></div>';
    function draw() {
      var q = $('#q').value.trim(), rows = S.reg.suppliers.filter(function (s) { return !q || MS.match(s.name + ' ' + s.phone + ' ' + s.gstin, q); });
      $('#list').innerHTML = rows.length ? '<div class="card scroll"><table class="tbl"><thead><tr><th>Name</th><th>Mobile</th><th>GSTIN</th><th>DL no.</th><th class="r">We owe</th><th></th></tr></thead><tbody>' + rows.map(function (s) { return '<tr><td><b>' + esc(s.name) + '</b><span class="mute">' + esc(s.addr) + '</span></td><td>' + esc(s.phone) + '</td><td>' + esc(s.gstin) + '</td><td>' + esc(s.dl) + '</td><td class="r">' + (s.due > 0 ? '<b style="color:var(--claret)">' + MS.inr(s.due) + '</b>' : '—') + '</td><td class="r"><div class="row" style="justify-content:flex-end">' + (s.due > 0 ? '<button class="btn sm" data-pay="' + s.id + '">Pay</button>' : '') + '<button class="btn sm" data-ed="' + s.id + '">Edit</button></div></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty"><h3>No suppliers yet</h3></div>';
    }
    MS.partyActions($('#list'), 'suppliers', draw);
    $('#q').oninput = draw; $('#add').onclick = function () { MS.partyForm('suppliers', null, draw); };
    draw();
  };
})();
