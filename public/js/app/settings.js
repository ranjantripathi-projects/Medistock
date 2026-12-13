// Weekly publishing, QR and poster, store details (licence, pharmacist, hours, branding), staff, syncer, plan.
'use strict';
(function () {
  var V = MS.V, S = MS.S, $ = MS.$, esc = MS.esc;

  // ---------- publish ----------
  V.publish = function (el) {
    MS.title('Publish stock');
    return Promise.all([MS.get('/publish/preview'), MS.get('/publications')]).then(function (r) {
      var pv = r[0], pubs = r[1], st = S.info.store, hosp = st.type === 'hospital';
      var thisWeek = pubs[0] && pubs[0].week_start === pv.week.start;
      var missing = hosp ? pv.items.filter(function (i) { return !(i.ptr > 0) || !(i.ptc > 0) || !i.salt || !i.mfr; }) : [];
      el.innerHTML = '<div class="g2"><div class="card"><h2>This week: ' + esc(pv.week.start) + ' to ' + esc(pv.week.end) + '</h2>' +
        (thisWeek ? '<div class="alert ok">Published ' + MS.dtt(pubs[0].published_at) + '. You can publish again if stock changed; every version is kept.</div>' : '<div class="alert">Not published yet this week.</div>') +
        '<p><b>' + pv.items.length + '</b> medicines will show: ' + pv.items.filter(function (i) { return i.status === 'few'; }).length + ' marked "Few left". Expired batches and items with no stock are left out' + (hosp ? '.' : '; your purchase rates are never shown.') + '</p>' +
        (missing.length ? '<div class="alert bad">Hospital pharmacy lists need salt, company, PTR and PTC on every row. ' + missing.length + ' rows are missing something, so the list will wait: ' + esc(missing.slice(0, 6).map(function (i) { return i.name; }).join(', ')) + (missing.length > 6 ? '…' : '') + '. Fix them in Stock › Edit.</div>' : '') +
        '<div class="row"><button class="btn p lg" id="pub"' + (pv.items.length && !missing.length ? '' : ' disabled') + '>Publish this week\'s stock</button><a class="btn" href="' + esc(S.info.url) + '" target="_blank" rel="noopener">View store page</a></div>' +
        '<p class="mute sm" style="margin-top:10px">Publishing saves a copy with the date and a SHA-256 fingerprint. Anyone can check that a past list was not changed later.</p></div>' +
        '<div class="card"><h3>Preview</h3><div class="scroll" style="max-height:360px;overflow:auto"><table class="tbl"><thead><tr><th>Medicine</th><th class="r">MRP</th>' + (hosp ? '<th class="r">PTR</th><th class="r">PTC</th>' : '') + '<th>Stock</th></tr></thead><tbody>' + pv.items.map(function (i) { return '<tr><td>' + esc(i.name) + '<span class="mute">' + esc(i.salt) + '</span></td><td class="r">' + MS.inr(i.mrp) + '</td>' + (hosp ? '<td class="r">' + MS.inr(i.ptr) + '</td><td class="r">' + MS.inr(i.ptc) + '</td>' : '') + '<td>' + (i.status === 'few' ? '<span class="bd low">Few left</span>' : '<span class="bd">In stock</span>') + '</td></tr>'; }).join('') + '</tbody></table></div></div></div>' +
        '<div class="card" style="margin-top:16px"><h2>Past weeks</h2>' + (pubs.length ? '<div class="scroll"><table class="tbl"><thead><tr><th>Week</th><th>Published</th><th class="r">Items</th><th>Fingerprint (SHA-256)</th><th></th></tr></thead><tbody>' + pubs.map(function (p) { return '<tr><td>' + esc(p.week_start) + ' – ' + esc(p.week_end) + '</td><td>' + MS.dtt(p.published_at) + (p.auto ? ' <span class="bd">Syncer</span>' : '') + '</td><td class="r">' + p.item_count + '</td><td><code class="hash">' + esc(p.hash.slice(0, 16)) + '…</code></td><td><a href="/verify/' + esc(p.id) + '" target="_blank" rel="noopener">Check</a></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="mute">Nothing published yet.</p>') + '</div>';
      $('#pub').onclick = function () { MS.busy($('#pub'), MS.post('/publish').then(function (p) { return MS.reload().then(function () { MS.toast('Published ' + p.item_count + ' items'); MS.route(); }); })).catch(MS.fail); };
    });
  };

  // ---------- QR & poster ----------
  V.qr = function (el) {
    MS.title('QR & poster');
    var s = S.info.store, base = '/s/' + encodeURIComponent(s.slug);
    el.innerHTML = '<div class="g2"><div class="card"><h2>Your store page</h2><p><a href="' + esc(S.info.url) + '" target="_blank" rel="noopener">' + esc(S.info.url) + '</a></p><div class="qrbox"><img src="' + base + '/qr.svg" alt="QR code for your store page"></div>' +
      '<div class="row" style="margin-top:12px"><a class="btn" href="' + base + '/qr.png" download="qr-' + esc(s.slug) + '.png">Download PNG</a><a class="btn" href="' + base + '/qr.svg" download="qr-' + esc(s.slug) + '.svg">Download SVG</a><button class="btn" id="cp">Copy link</button></div></div>' +
      '<div class="card"><h2>Counter poster</h2><p>Hindi and English, with your store name, QR code and licence number. Print it and stick it at the counter.</p><div class="row"><a class="btn p" href="' + base + '/poster?size=a4" target="_blank" rel="noopener">A4 poster</a><a class="btn" href="' + base + '/poster?size=a5" target="_blank" rel="noopener">A5 poster</a></div>' +
      '<h3 style="margin-top:16px">Share on WhatsApp</h3><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent('See our licence, pharmacist and this week\'s stock: ' + S.info.url) + '">Share link</a></div></div>';
    $('#cp').onclick = function () { navigator.clipboard.writeText(S.info.url).then(function () { MS.toast('Link copied'); }); };
  };

  // ---------- store details ----------
  var DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
  V.settings = function (el, args) {
    MS.title('Store details');
    var tab = args[0] || 'profile', st = S.info.store, owner = MS.isOwner();
    var tabs = [['profile', 'Store'], ['hours', 'Hours'], ['licence', 'Licence'], ['pharmacist', 'Pharmacist'], ['billing', 'Bill settings'], ['branding', 'Logo & colour']];
    el.innerHTML = '<div class="chips">' + tabs.map(function (t) { return '<a class="chip' + (t[0] === tab ? ' on' : '') + '" href="#settings/' + t[0] + '">' + t[1] + '</a>'; }).join('') + '</div>' + (owner ? '' : '<div class="alert">Only the store owner can change these details.</div>') + '<div id="pane"></div>';
    var pane = $('#pane');
    var save = function (o, btn) { return MS.busy(btn, MS.put('/store', o).then(MS.reload).then(function () { MS.toast('Saved'); $('#storeName').textContent = S.info.store.name; })).catch(MS.fail); };
    if (tab === 'profile') {
      pane.innerHTML = '<form class="card" style="max-width:820px"><div class="fg"><label>Store name<input name="name" required value="' + esc(st.name) + '"></label><label>Name in Hindi<input name="name_hi" lang="hi" value="' + esc(st.name_hi) + '"></label>' +
        '<label>Type<select name="type">' + MS.opts([['retail', 'Retail medical store'], ['hospital', 'Hospital pharmacy (shows PTR and PTC)']], st.type) + '</select></label><label>Web address<input name="slug" value="' + esc(st.slug) + '" pattern="[a-z0-9-]{3,60}"><span class="mute sm">' + esc(location.origin) + '/s/<b>' + esc(st.slug) + '</b></span></label>' +
        '<label class="span2">Address<input name="address" value="' + esc(st.address) + '"></label><label class="span2">Address in Hindi<input name="address_hi" lang="hi" value="' + esc(st.address_hi) + '"></label>' +
        '<label>District<input name="district" value="' + esc(st.district) + '"></label><label>State<input name="state" value="' + esc(st.state) + '"></label><label>PIN code<input name="pin" inputmode="numeric" maxlength="6" value="' + esc(st.pin) + '"></label>' +
        '<label>Mobile (Call button)<input name="phone" inputmode="tel" value="' + esc(st.phone) + '"></label><label>WhatsApp number<input name="whatsapp" inputmode="tel" value="' + esc(st.whatsapp) + '"></label><label>Email<input name="email" type="email" value="' + esc(st.email) + '"></label>' +
        '<label class="span2">Google Maps link (optional)<input name="maps_url" type="url" placeholder="https://maps.app.goo.gl/…" value="' + esc(st.maps_url) + '"></label><label class="span2">About the store (optional)<textarea name="about" maxlength="1000">' + esc(st.about) + '</textarea></label></div><button class="btn p">Save</button></form>';
    } else if (tab === 'hours') {
      var h = st.hours || {};
      pane.innerHTML = '<form class="card" style="max-width:620px"><p class="mute">Customers see "Open now" or "Closed" on your page.</p><div class="hours-edit">' + DAYS.map(function (d) { var x = h[d[0]] || {}; return '<b>' + d[1] + '</b><input type="time" name="' + d[0] + '_o" value="' + esc(x.o || '09:00') + '" aria-label="' + d[1] + ' opens"><input type="time" name="' + d[0] + '_c" value="' + esc(x.c || '21:00') + '" aria-label="' + d[1] + ' closes"><label class="chk"><input type="checkbox" name="' + d[0] + '_x"' + (x.closed ? ' checked' : '') + '> Closed</label>'; }).join('') + '</div><div class="row" style="margin-top:12px"><button class="btn p">Save hours</button><button type="button" class="btn" id="copy">Copy Monday to all days</button></div></form>';
      $('#copy').onclick = function () { var f = $('#pane form'); DAYS.forEach(function (d) { f[d[0] + '_o'].value = f.mon_o.value; f[d[0] + '_c'].value = f.mon_c.value; }); };
    } else if (tab === 'licence') return docs(pane, 'licences');
    else if (tab === 'pharmacist') return docs(pane, 'pharmacists');
    else if (tab === 'billing') {
      pane.innerHTML = '<form class="card" style="max-width:720px"><div class="fg"><label>GSTIN<input name="gstin" value="' + esc(st.gstin) + '"></label><label>Bill number prefix<input name="bill_prefix" value="' + esc(st.bill_prefix) + '" maxlength="10"></label><label class="span2">Line at the bottom of bills<input name="bill_footer" value="' + esc(st.bill_footer) + '" placeholder="Thank you. Get well soon."></label><label>Warn about expiry this many days ahead<input name="alert_days" type="number" min="7" max="365" value="' + st.alert_days + '"></label></div><button class="btn p">Save</button></form>';
    } else if (tab === 'branding') {
      var ok = S.info.plan.branding;
      pane.innerHTML = '<div class="card" style="max-width:620px">' + (ok ? '' : '<div class="alert">Your own logo and colour come with Pro (and during the free trial).</div>') + '<h3>Logo</h3>' + (st.logo_path ? '<img src="/files/logo/' + esc(st.id) + '" alt="Current logo" style="height:72px;border-radius:10px;border:1px solid var(--line)">' : '<p class="mute">No logo yet.</p>') + '<div class="row" style="margin:8px 0 16px"><input type="file" id="logo" accept="image/png,image/jpeg,image/webp" style="max-width:300px"' + (ok ? '' : ' disabled') + '><button class="btn" id="up"' + (ok ? '' : ' disabled') + '>Upload logo</button></div>' +
        '<form><h3>Button colour on your page</h3><div class="row"><input type="color" name="theme_color" value="' + esc(st.theme_color || '#0d7680') + '" style="width:80px"' + (ok ? '' : ' disabled') + '><button class="btn p"' + (ok ? '' : ' disabled') + '>Save colour</button></div></form></div>';
      $('#up').onclick = function () { var f = $('#logo').files[0]; if (!f) return MS.toast('Choose an image first.', true); var fd = new FormData(); fd.append('file', f); MS.api('POST', '/store/logo', fd).then(MS.reload).then(function () { MS.toast('Logo saved'); MS.route(); }).catch(MS.fail); };
    }
    var f = $('form', pane);
    if (f) {
      if (!owner) MS.$$('input,select,textarea,button', pane).forEach(function (x) { x.disabled = true; });
      f.onsubmit = function (e) {
        e.preventDefault(); var o = MS.formObj(f), btn = $('button.p', f);
        if (tab === 'hours') { var hrs = {}; DAYS.forEach(function (d) { hrs[d[0]] = { o: o[d[0] + '_o'], c: o[d[0] + '_c'], closed: !!f[d[0] + '_x'].checked }; }); o = { hours: hrs }; }
        save(o, btn).then(function () { if (tab === 'branding') MS.route(); });
      };
    }
  };
  function docs(pane, kind) {
    var lic = kind === 'licences', list = S.info[kind];
    var stamp = function (x) { return x.status === 'verified' ? '<span class="bd">Checked ✓</span>' : x.status === 'rejected' ? '<span class="bd bad">Not accepted</span>' + (x.note ? '<span class="mute sm"> ' + esc(x.note) + '</span>' : '') : '<span class="bd low">Waiting for check</span>'; };
    pane.innerHTML = '<p class="note">' + (lic ? 'Add your drug licence (Form 20, 21 and others). Upload a photo or PDF of the licence; once we check it, your page shows a "Licence checked" stamp.' : 'Add the registered pharmacist. The photo shows on your page only if the pharmacist agrees. Upload the registration certificate so we can check it.') + ' Changing the number again needs a new check.</p>' +
      list.map(function (x) { return '<div class="card" style="margin-bottom:10px"><div class="chead"><h3>' + esc(lic ? 'Form ' + x.form + ' · ' + x.number : x.name) + '</h3>' + stamp(x) + '</div><p class="mute">' + esc(lic ? [x.holder, x.valid_until && 'valid until ' + x.valid_until].filter(Boolean).join(' · ') : [x.qualification, x.reg_no, x.council, x.valid_until && 'valid until ' + x.valid_until].filter(Boolean).join(' · ')) + '</p><div class="row">' + (x.doc_path ? '<a class="btn sm" target="_blank" rel="noopener" href="/api/doc/' + (lic ? 'licence' : 'pharmacist') + '/' + x.id + '?store=' + S.storeId + '">View document</a>' : '<span class="bd warn">No document uploaded</span>') + (MS.isOwner() ? '<button class="btn sm" data-ed="' + x.id + '">Edit</button><button class="btn sm d" data-del="' + x.id + '">Remove</button>' : '') + '</div></div>'; }).join('') +
      (MS.isOwner() ? '<button class="btn p" id="add">' + (lic ? 'Add licence' : 'Add pharmacist') + '</button>' : '');
    function form(x) {
      x = x || {};
      var box = MS.modal(MS.mhead(lic ? 'Drug licence' : 'Pharmacist') + '<form><div class="fg">' + (lic
        ? '<label>Form<select name="form">' + MS.opts([['20', 'Form 20 (retail, general)'], ['21', 'Form 21 (retail, Schedule C/C1)'], ['20B', 'Form 20B (wholesale)'], ['21B', 'Form 21B (wholesale)'], ['20F', 'Form 20F'], ['21C', 'Form 21C'], ['other', 'Other']], x.form || '20') + '</select></label><label>Licence number<input name="number" required value="' + esc(x.number) + '"></label><label>Licence holder<input name="holder" value="' + esc(x.holder) + '"></label><label>Valid until<input name="valid_until" type="date" value="' + esc(x.valid_until) + '"></label><label class="span2">Address on the licence<input name="address" value="' + esc(x.address) + '"></label><label class="span2">Licence photo or PDF<input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf"></label>'
        : '<label>Name<input name="name" required value="' + esc(x.name) + '"></label><label>Name in Hindi<input name="name_hi" lang="hi" value="' + esc(x.name_hi) + '"></label><label>Qualification<select name="qualification">' + MS.opts(['D.Pharm', 'B.Pharm', 'M.Pharm', 'Pharm.D', 'Other'], x.qualification || 'D.Pharm') + '</select></label><label>Registration number<input name="reg_no" value="' + esc(x.reg_no) + '"></label><label>Pharmacy council<input name="council" value="' + esc(x.council || (S.info.store.state ? S.info.store.state + ' Pharmacy Council' : '')) + '"></label><label>Registration valid until<input name="valid_until" type="date" value="' + esc(x.valid_until) + '"></label><label>Photo<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><label>Registration certificate<input type="file" name="doc" accept="image/jpeg,image/png,image/webp,application/pdf"></label><label class="chk span2"><input type="checkbox" name="photo_consent" value="yes"' + (x.photo_consent_at ? ' checked' : '') + '> The pharmacist agrees to show their photo on the store page</label>') +
        '</div><input type="hidden" name="id" value="' + esc(x.id || '') + '"><div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">Save</button></div></form>', true);
      $('form', box).onsubmit = function (e) { e.preventDefault(); var fd = new FormData(e.target); MS.busy($('button.p', box), MS.api('POST', '/' + kind, fd).then(MS.reload).then(function () { MS.close(); MS.toast('Saved. We will check it soon.'); MS.route(); })).catch(MS.fail); };
    }
    var a = $('#add'); if (a) a.onclick = function () { form(); };
    pane.onclick = function (e) {
      var b = e.target.closest('[data-ed],[data-del]'); if (!b) return;
      var x = list.find(function (y) { return y.id === (b.dataset.ed || b.dataset.del); });
      if (b.dataset.ed) form(x);
      else MS.confirm('Remove this ' + (lic ? 'licence' : 'pharmacist') + ' from your page?', 'Remove', true).then(function (ok) { if (ok) MS.del('/' + kind + '/' + x.id).then(MS.reload).then(MS.route).catch(MS.fail); });
    };
  }

  // ---------- staff ----------
  V.staff = function (el) {
    MS.title('Staff');
    return MS.get('/staff').then(function (r) {
      var p = S.info.plan;
      el.innerHTML = '<div class="card" style="max-width:720px"><p class="mute">' + (p.unlimited ? 'Add as many staff as you need.' : 'Your plan allows <b>' + p.logins + '</b> login' + (p.logins > 1 ? 's' : '') + ' for this store.') + ' Staff can bill, add stock and purchases, but cannot change store details, plan or staff.</p>' +
        '<table class="tbl"><tbody>' + r.members.map(function (m) { return '<tr><td><b>' + esc(m.email) + '</b></td><td>' + (m.role === 'owner' ? '<span class="bd">Owner</span>' : 'Staff') + '</td><td class="r">' + (m.role === 'staff' && MS.isOwner() ? '<button class="btn sm d" data-rm="' + m.id + '">Remove</button>' : '') + '</td></tr>'; }).join('') + r.invites.map(function (i) { return '<tr><td>' + esc(i.email) + '</td><td><span class="bd low">Invited</span></td><td class="r">' + (MS.isOwner() ? '<button class="btn sm d" data-rm="' + i.id + '">Cancel</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' +
        (MS.isOwner() ? '<form class="row" style="margin-top:14px"><input name="email" type="email" required placeholder="Staff email" style="flex:1 1 240px" aria-label="Staff email"><button class="btn p">Add staff</button></form>' : '') + '</div>';
      var f = $('form', el); if (f) f.onsubmit = function (e) { e.preventDefault(); MS.post('/staff', MS.formObj(f)).then(function () { MS.toast('Added. They log in with that email.'); MS.route(); }).catch(MS.fail); };
      el.onclick = function (e) { var b = e.target.closest('[data-rm]'); if (b) MS.del('/staff/' + encodeURIComponent(b.dataset.rm)).then(MS.route).catch(MS.fail); };
    });
  };

  // ---------- syncer ----------
  V.syncer = function (el) {
    MS.title('Syncer');
    var ok = S.info.plan.syncer;
    var load = MS.isOwner() ? MS.get('/tokens') : Promise.resolve([]);
    return load.then(function (tokens) {
      el.innerHTML = '<div class="g2"><div class="card"><h2>Windows stock syncer</h2>' + (ok ? '' : '<div class="alert">The syncer is included in Pro (and the free trial). Basic stores can buy it as an add-on.</div>') +
        '<p>A small program on your billing computer. Every time your billing software saves a stock export (Excel or CSV), the syncer sends it here. You can also let it publish the weekly list for you.</p>' +
        '<ol><li>Upload the same file once in <a href="#import">Import file</a> as "full current stock", so the columns are remembered.</li><li>Create a key below and copy it.</li><li>On the billing computer: install Node.js, copy the <code>syncer</code> folder from MediStock, and run it with your key and the export file path. Steps are in <code>syncer/README.md</code>.</li></ol></div>' +
        '<div class="card"><h2>Syncer keys</h2>' + (tokens.length ? '<table class="tbl"><tbody>' + tokens.map(function (t) { return '<tr><td><b>' + esc(t.name) + '</b><span class="mute">Created ' + MS.dt(t.created_at) + (t.last_used ? ' · last used ' + MS.dtt(t.last_used) : ' · never used') + '</span></td><td class="r"><button class="btn sm d" data-rm="' + t.id + '">Delete</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="mute">No keys yet.</p>') +
        (MS.isOwner() ? '<form class="row" style="margin-top:12px"><input name="name" placeholder="Name, e.g. Counter PC" style="flex:1 1 200px" aria-label="Key name"><button class="btn p"' + (ok ? '' : ' disabled') + '>Create key</button></form>' : '') + '</div></div>';
      var f = $('form', el); if (f) f.onsubmit = function (e) { e.preventDefault(); MS.post('/tokens', MS.formObj(f)).then(function (r) { MS.modal(MS.mhead('Your syncer key') + '<p>Copy it now. For safety we do not show it again.</p><p><code class="hash" style="font-size:1rem">' + esc(r.token) + '</code></p><div class="row" style="justify-content:flex-end"><button class="btn" id="ck">Copy</button><button class="btn p" data-close>Done</button></div>'); $('#ck').onclick = function () { navigator.clipboard.writeText(r.token).then(function () { MS.toast('Copied'); }); }; $('#modal').addEventListener('click', function once(ev) { if (ev.target !== $('#modal') && !ev.target.closest('[data-close]')) return; $('#modal').removeEventListener('click', once); setTimeout(MS.route, 0); }); }).catch(MS.fail); };
      el.onclick = function (e) { var b = e.target.closest('[data-rm]'); if (b) MS.confirm('Delete this key? The syncer using it will stop working.', 'Delete', true).then(function (y) { if (y) MS.del('/tokens/' + b.dataset.rm).then(MS.route).catch(MS.fail); }); };
    });
  };

  // ---------- plan & payment ----------
  V.plan = function (el) {
    MS.title('Plan');
    var p = S.info.plan, app = S.me.app, P = app.plans;
    if (!app.plansEnabled) { el.innerHTML = '<div class="card" style="max-width:640px"><h2>Self-hosted: everything is free</h2><p>This copy of MediStock has no plans or limits. All features, staff logins and AI scans (with your own API key) are available.</p></div>'; return; }
    return MS.get('/payments').then(function (pays) {
      var card = function (k) { var x = P[k]; return '<article class="card' + (k === 'pro' ? '" style="border:2px solid var(--teal)' : '') + '"><h3>' + esc(x.name) + '</h3><p class="big" style="font-size:1.6rem;font-weight:800;margin:.2em 0">₹' + x.price.toLocaleString('en-IN') + '<span class="mute sm">' + (k === 'lifetime' ? ' once' : ' / year') + '</span></p><ul class="sm"><li>' + x.logins + ' login' + (x.logins > 1 ? 's' : '') + '</li><li>' + (x.purchasesPerMonth ? x.purchasesPerMonth + ' purchase bills a month' : 'Unlimited purchase bills') + '</li><li>' + (x.aiScansMonth ? x.aiScansMonth + ' AI scans a month' : 'AI scans as add-on') + '</li><li>' + (x.branding ? 'Logo and colours' : 'Standard design') + '</li><li>' + (x.syncer ? 'Windows syncer' : 'Syncer as add-on') + '</li></ul>' + (MS.isOwner() ? '<button class="btn p" data-buy="' + k + '" style="width:100%;margin-top:10px">' + (p.plan === k && p.active ? 'Renew' : 'Choose ' + esc(x.name)) + '</button>' : '') + '</article>'; };
      el.innerHTML = '<div class="card" style="margin-bottom:16px"><h2>Current: ' + esc(p.name) + (p.active ? '' : ' (ended)') + '</h2><p>' + (p.plan === 'lifetime' ? 'Never expires.' : p.endsAt ? (p.active ? 'Valid until ' : 'Ended on ') + MS.dt(p.endsAt) + (p.active ? ' (' + p.daysLeft + ' days left)' : '') : '') + '</p><p>AI scans left: <b>' + p.aiScansLeft + '</b>' + (p.aiCredits ? ' (' + p.aiCredits + ' bought credits)' : '') + '</p>' +
        (MS.isOwner() ? '<div class="row"><label>Buy AI scan credits (₹' + app.aiCreditPrice + ' each)<select id="cr">' + MS.opts([[25, '25 scans · ₹' + 25 * app.aiCreditPrice], [50, '50 scans · ₹' + 50 * app.aiCreditPrice], [100, '100 scans · ₹' + 100 * app.aiCreditPrice], [250, '250 scans · ₹' + 250 * app.aiCreditPrice]]) + '</select></label><button class="btn" id="bc" style="align-self:end">Buy credits</button></div>' : '') + '</div>' +
        '<div class="g3">' + ['basic', 'pro', 'lifetime'].map(card).join('') + '</div>' +
        (pays.length ? '<div class="card" style="margin-top:16px"><h3>Your payments</h3><table class="tbl"><thead><tr><th>Date</th><th>For</th><th class="r">Amount</th><th>UPI ref</th><th>Status</th></tr></thead><tbody>' + pays.map(function (x) { return '<tr><td>' + MS.dt(x.created_at) + '</td><td>' + esc(x.item.replace('credits:', 'AI credits × ')) + '</td><td class="r">₹' + x.amount + '</td><td>' + esc(x.utr) + '</td><td>' + (x.status === 'approved' ? '<span class="bd">Active</span>' : x.status === 'rejected' ? '<span class="bd bad">Not found</span>' : '<span class="bd low">Being checked</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '');
      function pay(item, amount, label) {
        if (!app.upi) return MS.modal(MS.mhead('Payment') + '<p>Online payment is not set up on this server yet. Please contact the MediStock team to activate your plan.</p>');
        var box = MS.modal(MS.mhead('Pay ₹' + amount.toLocaleString('en-IN') + ' · ' + label) + '<div class="row" style="align-items:flex-start;gap:20px"><div class="qrbox"><img src="/api/upi-qr?amount=' + amount + '&item=' + encodeURIComponent(item) + '" alt="UPI QR code"></div><div style="flex:1 1 220px"><p>Scan with any UPI app (PhonePe, Google Pay, Paytm, BHIM) or pay to:</p><p><b>' + esc(app.upi) + '</b><br>' + esc(app.upiName) + '</p><p class="mute sm">After paying, type the 12-digit UPI reference (UTR) from your payment app. We check it and switch on your plan, usually within a few hours.</p></div></div><form><label>UPI reference (UTR)<input name="utr" required minlength="6" maxlength="40" autocomplete="off"></label><div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn" data-close>Cancel</button><button class="btn p">I have paid</button></div></form>', true);
        $('form', box).onsubmit = function (e) { e.preventDefault(); MS.post('/payments', { item: item, utr: e.target.utr.value }).then(function () { MS.close(); MS.toast('Thank you. We will check the payment soon.'); MS.route(); }).catch(MS.fail); };
      }
      el.onclick = function (e) {
        var b = e.target.closest('[data-buy]'); if (b) { var k = b.dataset.buy, amt = P[k].price; if (k === 'pro' && p.plan === 'basic' && p.active) amt = Math.round((P.pro.price - P.basic.price) * p.daysLeft / 365); pay(k, amt, P[k].name + (amt !== P[k].price ? ' (upgrade, pay the difference)' : '')); }
        if (e.target.id === 'bc') { var n = +$('#cr').value; pay('credits:' + n, n * app.aiCreditPrice, n + ' AI scans'); }
      };
    });
  };
})();
