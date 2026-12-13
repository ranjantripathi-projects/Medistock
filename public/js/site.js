// Public pages: text size buttons, stock table filter, print button. No other scripts run on public pages.
(function () {
  var root = document.documentElement;
  var saved = localStorage.getItem('ms_fs');
  if (saved) root.dataset.fs = saved;
  function mark() { document.querySelectorAll('[data-fs]').forEach(function (b) { if (b.tagName === 'BUTTON') b.classList.toggle('on', (root.dataset.fs || '0') === b.dataset.fs); }); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-fs]');
    if (b) { root.dataset.fs = b.dataset.fs; localStorage.setItem('ms_fs', b.dataset.fs); mark(); }
    if (e.target.closest('[data-print]')) window.print();
  });
  mark();

  // Filters the stock table as you type. Matches Hindi typed names through a simple sound-alike table.
  var q = document.getElementById('q'), tb = document.querySelector('#stk tbody'), none = document.getElementById('none');
  if (!q || !tb) return;
  var V = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', 'ृ': 'ri' };
  var C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'ज़': 'z', 'फ़': 'f', 'ड़': 'r' };
  function translit(s) {
    var out = '', chars = Array.from(s);
    for (var i = 0; i < chars.length; i++) {
      var c = chars[i], n = chars[i + 1];
      if (C[c] !== undefined) { out += C[c]; if (!(n && (V[n] !== undefined && !/[अआइईउऊएऐओऔ]/.test(n)))) out += (n && C[n] !== undefined) ? 'a' : ''; }
      else if (V[c] !== undefined) out += V[c];
      else out += c;
    }
    return out;
  }
  function norm(s) { return translit(String(s || '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim(); }
  var rows = Array.prototype.slice.call(tb.rows);
  q.addEventListener('input', function () {
    var words = norm(q.value).split(' ').filter(Boolean), shown = 0;
    rows.forEach(function (r) {
      var s = r.dataset.s || '', loose = s.replace(/[aeiou ]/g, '');
      var ok = words.every(function (w) { return s.indexOf(w) >= 0 || (w.length > 2 && loose.indexOf(w.replace(/[aeiou]/g, '')) >= 0); });
      r.hidden = !ok; if (ok) shown++;
    });
    none.hidden = shown > 0;
  });
})();
