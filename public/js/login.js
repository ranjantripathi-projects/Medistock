// Email-code login.
(function () {
  var f1 = document.getElementById('f1'), f2 = document.getElementById('f2'), err = document.getElementById('err'), email = '';
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'medistock' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); });
  }
  function fail(e) { err.textContent = e.message; err.hidden = false; }
  function busy(form, on) { form.querySelectorAll('button').forEach(function (b) { b.disabled = on; }); }
  f1.addEventListener('submit', function (e) {
    e.preventDefault(); err.hidden = true; email = f1.email.value.trim(); busy(f1, true);
    post('/api/auth/code', { email: email }).then(function (r) {
      f1.hidden = true; f2.hidden = false;
      document.getElementById('sent').textContent = 'We sent a code to ' + email + '. Check your inbox and spam folder.' + (r.devCode ? ' Developer code: ' + r.devCode : '');
      if (r.devCode) f2.code.value = r.devCode;
      f2.code.focus();
    }).catch(fail).finally(function () { busy(f1, false); });
  });
  f2.addEventListener('submit', function (e) {
    e.preventDefault(); err.hidden = true; busy(f2, true);
    post('/api/auth/verify', { email: email, code: f2.code.value }).then(function () { location.href = '/app'; }).catch(fail).finally(function () { busy(f2, false); });
  });
  document.getElementById('back').addEventListener('click', function () { f2.hidden = true; f1.hidden = false; });
})();
