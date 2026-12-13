'use strict';
// Public pages: home, plans, store search, medicine search, store pages, poster, QR and verification.
// Pages are rendered on the server as plain HTML so they open fast on basic phones.
const express = require('express');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const config = require('../config');
const { one, all } = require('../db');
const { esc, inr, parseYmd, sha256, norm, h } = require('../util');
const { t, DAYS } = require('../i18n');
const { planInfo, latestPublication, verifyPublication, canonical } = require('../stores');
const master = require('../master');

const router = express.Router();
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function langOf(req, res) {
  let l = req.query.lang;
  if (l === 'hi' || l === 'en') res.cookie('lang', l, { maxAge: 365 * 864e5, sameSite: 'lax' });
  else { const m = (req.headers.cookie || '').match(/(?:^|;\s*)lang=(hi|en)/); l = m ? m[1] : 'en'; }
  return l;
}
const fmtDate = (ts, lang) => new Date(ts).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtDay = (s, lang) => parseYmd(s).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: '2-digit', month: 'short' });
const storeUrl = s => `${config.BASE_URL}/s/${s.slug}`;
const tel = p => String(p || '').replace(/[^\d+]/g, '');
const wa = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? '91' + d : d; };

function layout(req, lang, { title, body, desc = '', noindex = false, wide = false }) {
  const here = '/' + req.path.replace(/^[\/\\]+/, ''); // never '//host', which a browser reads as another site
  const sw = lang === 'hi' ? 'en' : 'hi';
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>${desc ? `<meta name="description" content="${esc(desc)}">` : ''}${noindex ? '<meta name="robots" content="noindex">' : ''}
<link rel="icon" href="/img/logo.svg"><link rel="stylesheet" href="/css/site.css"></head>
<body class="${wide ? 'wide' : ''}"><a class="skip" href="#main">Skip to main content</a>
<header class="top"><div class="in"><a class="brand" href="/"><img src="/img/logo.svg" alt="" width="30" height="30">${esc(config.APP_NAME)}</a>
<nav class="nav"><a href="/for-store-owners">${t(lang, 'forOwners')}</a>${config.PLANS_ENABLED ? `<a href="/plans">${t(lang, 'plans')}</a>` : ''}<a href="/stores">${t(lang, 'findStore')}</a><a href="/medicines">${t(lang, 'medicineSearch')}</a><a href="/help">${t(lang, 'help')}</a></nav>
<div class="tools"><a class="lang" href="${esc(here)}?lang=${sw}">${sw === 'hi' ? 'हिन्दी' : 'English'}</a><span class="ts" role="group" aria-label="${t(lang, 'textSize')}"><button data-fs="-1" aria-label="Smaller text">A−</button><button data-fs="0" aria-label="Normal text">A</button><button data-fs="1" aria-label="Bigger text">A+</button></span><a class="btn p sm" href="/app">${t(lang, 'login')}</a></div></div></header>
<main id="main">${body}</main>
<footer class="foot"><div class="in"><p><b>${esc(config.APP_NAME)}</b> · ${t(lang, 'tagline')}</p><p class="mute">${t(lang, 'disclaimer')} ${t(lang, 'notSold')}</p>
${one("SELECT 1 x FROM master_meds WHERE source = 'cdci' LIMIT 1") ? '<p class="mute sm">Medicine names from Common Drug Codes for India (CDCI), NRCeS, CC BY 4.0.</p>' : ''}
<p><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/help">${t(lang, 'help')}</a>${config.SUPPORT_EMAIL ? ` · ${esc(config.SUPPORT_EMAIL)}` : ''}</p></div></footer>
<script src="/js/site.js" defer></script></body></html>`;
}

function openStatus(hoursJson, lang) {
  let hrs; try { hrs = JSON.parse(hoursJson || '{}'); } catch { hrs = {}; }
  const d = new Date(), k = DAY_KEYS[(d.getDay() + 6) % 7], today = hrs[k];
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const open = today && !today.closed && today.o && today.c && hm >= today.o && hm < today.c;
  const rows = DAY_KEYS.map((key, i) => { const x = hrs[key]; return `<tr${key === k ? ' class="today"' : ''}><td>${DAYS[lang][i]}</td><td>${x && !x.closed && x.o ? `${esc(x.o)} – ${esc(x.c)}` : t(lang, 'closed')}</td></tr>`; }).join('');
  const any = DAY_KEYS.some(key => hrs[key] && hrs[key].o);
  return { open: any ? open : null, label: !any ? '' : open ? t(lang, 'openNow') : (today && today.o && !today.closed && hm < today.o ? `${t(lang, 'opensAt')} ${today.o}` : t(lang, 'closed')), table: any ? `<table class="hours">${rows}</table>` : '' };
}

const badge = (ok, lang, label = t(lang, 'verified')) => (ok ? `<span class="stamp" title="${label}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2l2.4 2.1 3.2-.4.9 3.1 2.9 1.5-1 3 1 3-2.9 1.5-.9 3.1-3.2-.4L12 22l-2.4-2.1-3.2.4-.9-3.1-2.9-1.5 1-3-1-3 2.9-1.5.9-3.1 3.2.4z"/><path d="M8 12.5l2.6 2.5L16 9.5" stroke="#fff" stroke-width="2" fill="none"/></svg>${label}</span>` : `<span class="pending">${t(lang, 'notVerified')}</span>`);

// ---------- store page ----------
function storePage(req, res, store, lang, pub, opts = {}) {
  const sName = lang === 'hi' && store.name_hi ? store.name_hi : store.name;
  const addr = lang === 'hi' && store.address_hi ? store.address_hi : store.address;
  // Rejected documents never show publicly.
  const lic = all("SELECT * FROM licences WHERE store_id = ? AND status != 'rejected' ORDER BY status = 'verified' DESC, created_at", store.id);
  const ph = all("SELECT * FROM pharmacists WHERE store_id = ? AND status != 'rejected' ORDER BY status = 'verified' DESC, created_at", store.id);
  const os = openStatus(store.hours, lang);
  const hosp = store.type === 'hospital';
  const items = pub ? pub.items : [];
  const colour = /^#[0-9a-f]{6}$/i.test(store.theme_color) && planInfo(store).branding ? store.theme_color : '';
  const dirs = store.maps_url && /^https:\/\//.test(store.maps_url) ? store.maps_url : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.name + ' ' + store.address + ' ' + store.pin)}`;
  const body = `<section class="store"${colour ? ` style="--accent:${colour}"` : ''}>
  <div class="shead">
    ${store.logo_path && planInfo(store).branding ? `<img class="logo" src="/files/logo/${esc(store.id)}" alt="">` : ''}
    <div><h1>${esc(sName)}</h1>${lang === 'hi' && store.name_hi ? `<p class="mute">${esc(store.name)}</p>` : (store.name_hi ? `<p class="mute" lang="hi">${esc(store.name_hi)}</p>` : '')}
    <p>${esc(addr)}${store.district ? `, ${esc(store.district)}` : ''}${store.pin ? ` ${esc(store.pin)}` : ''}</p>
    ${os.label ? `<p><span class="open ${os.open ? 'yes' : 'no'}">${esc(os.label)}</span></p>` : ''}</div>
  </div>
  <div class="acts">${store.phone ? `<a class="btn p" href="tel:${esc(tel(store.phone))}">${t(lang, 'call')} ${esc(store.phone)}</a>` : ''}${store.whatsapp || store.phone ? `<a class="btn" href="https://wa.me/${esc(wa(store.whatsapp || store.phone))}" rel="noopener">${t(lang, 'whatsapp')}</a>` : ''}<a class="btn" href="${esc(dirs)}" rel="noopener">${t(lang, 'directions')}</a></div>
  <div class="cards">
  ${lic.map(l => `<article class="card lic"><div class="ch"><h2>${t(lang, 'licence')}</h2>${badge(l.status === 'verified', lang)}</div>
    <dl><div><dt>${t(lang, 'form')}</dt><dd>${esc(l.form)}</dd></div><div><dt>${t(lang, 'licenceNo')}</dt><dd>${esc(l.number)}</dd></div>${l.holder ? `<div><dt>${t(lang, 'holder')}</dt><dd>${esc(l.holder)}</dd></div>` : ''}${l.valid_until ? `<div><dt>${t(lang, 'validUntil')}</dt><dd>${esc(fmtDay(l.valid_until, lang))} ${esc(l.valid_until.slice(0, 4))}</dd></div>` : ''}${l.address ? `<div class="full"><dt>${t(lang, 'addressOnLicence')}</dt><dd>${esc(l.address)}</dd></div>` : ''}</dl></article>`).join('')}
  ${ph.map(p => `<article class="card ph"><div class="ch"><h2>${t(lang, 'pharmacist')}</h2>${p.status === 'verified' ? badge(true, lang, t(lang, 'regChecked')) : ''}</div>
    <div class="pp">${p.photo_path && p.photo_consent_at ? `<img src="/files/pharmacist/${esc(p.id)}" alt="" width="64" height="64">` : `<span class="av" aria-hidden="true">${esc((p.name || '?').trim()[0] || '?')}</span>`}
    <div><b>${esc(lang === 'hi' && p.name_hi ? p.name_hi : p.name)}</b><span class="mute"> · ${esc(p.qualification)}</span>
    <dl>${p.reg_no ? `<div><dt>${t(lang, 'regNo')}</dt><dd>${esc(p.reg_no)}</dd></div>` : ''}${p.council ? `<div><dt>${t(lang, 'council')}</dt><dd>${esc(p.council)}</dd></div>` : ''}${p.valid_until ? `<div><dt>${t(lang, 'validUntil')}</dt><dd>${esc(p.valid_until)}</dd></div>` : ''}</dl></div></div></article>`).join('')}
  ${os.table ? `<article class="card"><h2>${t(lang, 'hours')}</h2>${os.table}</article>` : ''}
  </div>
  <section class="stock" id="stock"><div class="sth"><h2>${opts.weekTitle || t(lang, 'weekStock')}</h2>${pub ? `<p class="mute">${fmtDay(pub.week_start, lang)} – ${fmtDay(pub.week_end, lang)} · ${items.length} ${t(lang, 'items')}</p>` : ''}</div>
  ${pub ? `<div class="srch"><input id="q" type="search" placeholder="${t(lang, 'searchMed')}" aria-label="${t(lang, 'searchMed')}" autocomplete="off"></div>
  <div class="scroll"><table class="stk${hosp ? ' hosp' : ''}" id="stk"><thead><tr><th>${t(lang, 'medicine')}</th><th class="r">${t(lang, 'mrp')}</th>${hosp ? `<th class="r">${t(lang, 'ptr')}</th><th class="r">${t(lang, 'ptc')}</th>` : ''}<th>${t(lang, 'stock')}</th></tr></thead><tbody>
  ${items.map(i => `<tr data-s="${esc(norm(i.name + ' ' + i.salt + ' ' + i.mfr))}"><td><b>${esc(i.name)}</b><span class="mute">${esc([i.salt, i.mfr].filter(Boolean).join(' · '))}</span></td><td class="r">${inr(i.mrp)}</td>${hosp ? `<td class="r">${inr(i.ptr)}</td><td class="r">${inr(i.ptc)}</td>` : ''}<td><span class="st ${i.status}">${i.status === 'few' ? t(lang, 'fewLeft') : t(lang, 'inStock')}</span></td></tr>`).join('')}
  </tbody></table></div><p id="none" class="mute" hidden>${t(lang, 'nothingFound')}</p>
  ${hosp ? `<p class="mute sm">${t(lang, 'ptrNote')}</p>` : ''}
  <p class="fp"><span>${t(lang, 'fingerprint')} (SHA-256): <code title="${esc(pub.hash)}">${esc(pub.hash.slice(0, 8))}…${esc(pub.hash.slice(-4))}</code></span><span>${t(lang, 'updated')} ${fmtDate(pub.published_at, lang)}</span><a href="/verify/${esc(pub.id)}">${t(lang, 'verify')}</a><a href="/s/${esc(store.slug)}/weeks">${t(lang, 'pastWeeks')}</a></p>
  <p class="mute sm">${t(lang, 'hiddenExpired')} ${t(lang, 'notSold')}</p>`
    : `<p class="empty">${t(lang, 'noStock')}</p>`}
  </section></section>`;
  res.send(layout(req, lang, { title: `${sName} · ${config.APP_NAME}`, desc: `${store.name}, ${store.address}. ${t(lang, 'tagline')}`, body }));
}

function activeStore(slug) {
  const s = one('SELECT * FROM stores WHERE slug = ?', String(slug).toLowerCase());
  return s && planInfo(s).active ? s : (s ? { ...s, inactive: true } : null);
}

router.get('/s/:slug', h((req, res) => {
  const lang = langOf(req, res);
  const s = activeStore(req.params.slug);
  if (!s) return res.status(404).send(layout(req, lang, { title: 'Not found', body: `<section class="pad"><h1>${t(lang, 'unavailable')}</h1><p><a href="/stores">${t(lang, 'findStore')}</a></p></section>`, noindex: true }));
  if (s.inactive) return res.status(410).send(layout(req, lang, { title: s.name, body: `<section class="pad"><h1>${esc(s.name)}</h1><p>${t(lang, 'unavailable')}</p></section>`, noindex: true }));
  storePage(req, res, s, lang, latestPublication(s.id));
}));
router.get('/s/:slug/weeks', h((req, res) => {
  const lang = langOf(req, res);
  const s = activeStore(req.params.slug);
  if (!s || s.inactive) return res.redirect('/s/' + encodeURIComponent(req.params.slug));
  const pubs = all('SELECT id, week_start, week_end, published_at, item_count, hash FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 200', s.id);
  res.send(layout(req, lang, { title: `${s.name} · ${t(lang, 'pastWeeks')}`, body: `<section class="pad"><p><a href="/s/${esc(s.slug)}">← ${esc(s.name)}</a></p><h1>${t(lang, 'pastWeeks')}</h1>
  <div class="scroll"><table class="stk"><thead><tr><th>${t(lang, 'week')}</th><th>${t(lang, 'updated')}</th><th class="r">${t(lang, 'items')}</th><th>${t(lang, 'fingerprint')}</th></tr></thead><tbody>
  ${pubs.map(p => `<tr><td><a href="/s/${esc(s.slug)}/week/${esc(p.id)}">${fmtDay(p.week_start, lang)} – ${fmtDay(p.week_end, lang)} ${p.week_end.slice(0, 4)}</a></td><td>${fmtDate(p.published_at, lang)}</td><td class="r">${p.item_count}</td><td><code>${esc(p.hash.slice(0, 12))}…</code></td></tr>`).join('')}
  </tbody></table></div></section>` }));
}));
router.get('/s/:slug/week/:id', h((req, res) => {
  const lang = langOf(req, res);
  const s = activeStore(req.params.slug);
  if (!s || s.inactive) return res.redirect('/s/' + encodeURIComponent(req.params.slug));
  const p = one('SELECT * FROM publications WHERE id = ? AND store_id = ?', req.params.id, s.id);
  if (!p) return res.redirect(`/s/${s.slug}/weeks`);
  p.items = JSON.parse(p.items);
  storePage(req, res, s, lang, p, { weekTitle: `${t(lang, 'week')} ${fmtDay(p.week_start, lang)} – ${fmtDay(p.week_end, lang)}` });
}));
// Raw published list, so anyone can recompute the fingerprint themselves.
router.get('/s/:slug/stock.json', h((req, res) => {
  const s = activeStore(req.params.slug);
  if (!s || s.inactive) return res.status(404).json({ error: 'Not found' });
  const p = req.query.id ? one('SELECT * FROM publications WHERE id = ? AND store_id = ?', String(req.query.id), s.id) : one('SELECT * FROM publications WHERE store_id = ? ORDER BY published_at DESC LIMIT 1', s.id);
  if (!p) return res.status(404).json({ error: 'Nothing published yet' });
  res.json({ store: s.id, week_start: p.week_start, week_end: p.week_end, published_at: p.published_at, items: JSON.parse(p.items), hash: p.hash, how_to_check: 'SHA-256 of JSON.stringify({store, week_start, week_end, published_at, items}) must equal hash.' });
}));
router.get('/verify/:id', h((req, res) => {
  const lang = langOf(req, res);
  const p = one('SELECT * FROM publications WHERE id = ?', req.params.id);
  if (!p) return res.status(404).send(layout(req, lang, { title: 'Not found', body: '<section class="pad"><h1>Not found</h1></section>' }));
  const s = one('SELECT * FROM stores WHERE id = ?', p.store_id);
  const ok = verifyPublication(p);
  res.send(layout(req, lang, { title: t(lang, 'verify'), noindex: true, body: `<section class="pad"><h1>${t(lang, 'verify')}</h1>
  <p class="verdict ${ok ? 'ok' : 'bad'}">${ok ? t(lang, 'hashMatch') : t(lang, 'hashNoMatch')}</p>
  <dl class="kv"><div><dt>Store</dt><dd><a href="/s/${esc(s.slug)}">${esc(s.name)}</a></dd></div><div><dt>${t(lang, 'week')}</dt><dd>${esc(p.week_start)} – ${esc(p.week_end)}</dd></div><div><dt>${t(lang, 'updated')}</dt><dd>${new Date(p.published_at).toLocaleString('en-IN')}</dd></div><div><dt>${t(lang, 'items')}</dt><dd>${p.item_count}</dd></div><div><dt>SHA-256</dt><dd><code class="wrap">${esc(p.hash)}</code></dd></div></dl>
  <p class="mute">The fingerprint is the SHA-256 of the published list. Download the <a href="/s/${esc(s.slug)}/stock.json?id=${esc(p.id)}">raw list (JSON)</a> and recompute it with any SHA-256 tool to check it yourself.</p></section>` }));
}));

// ---------- QR codes and poster ----------
router.get('/s/:slug/qr.:ext(svg|png)', h(async (req, res) => {
  const s = one('SELECT * FROM stores WHERE slug = ?', req.params.slug);
  if (!s) return res.sendStatus(404);
  const url = storeUrl(s);
  if (req.params.ext === 'svg') { res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })); }
  else { res.type('image/png').send(await QRCode.toBuffer(url, { width: 1200, margin: 2, errorCorrectionLevel: 'M' })); }
}));
router.get('/s/:slug/poster', h(async (req, res) => {
  const s = one('SELECT * FROM stores WHERE slug = ?', req.params.slug);
  if (!s) return res.sendStatus(404);
  const size = req.query.size === 'a5' ? 'A5' : 'A4';
  const qr = await QRCode.toString(storeUrl(s), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const lics = all("SELECT form, number FROM licences WHERE store_id = ? AND status != 'rejected'", s.id);
  res.send(`<!DOCTYPE html><html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Poster · ${esc(s.name)}</title><link rel="stylesheet" href="/css/site.css">
<style>@page{size:${size};margin:10mm}body{background:#eee}.poster{background:#fff;color:#111;width:${size === 'A4' ? '190mm' : '128mm'};min-height:${size === 'A4' ? '277mm' : '190mm'};margin:16px auto;padding:${size === 'A4' ? '14mm' : '9mm'};display:flex;flex-direction:column;align-items:center;text-align:center;gap:${size === 'A4' ? '6mm' : '4mm'};border-top:${size === 'A4' ? '10mm' : '7mm'} solid #0d7680;font-family:"Libre Franklin",system-ui,sans-serif}
.poster h1{font-size:${size === 'A4' ? '30pt' : '20pt'};margin:0;line-height:1.1}.poster .hi{font-size:${size === 'A4' ? '22pt' : '15pt'};margin:0}.poster .qr{width:${size === 'A4' ? '110mm' : '78mm'}}.poster .qr svg{width:100%;height:auto}
.poster .scan{font-size:${size === 'A4' ? '15pt' : '11pt'};font-weight:700;margin:0}.poster .sub{font-size:${size === 'A4' ? '12pt' : '9pt'};margin:0}.poster .url{font-size:${size === 'A4' ? '15pt' : '11pt'};font-weight:800;color:#0d7680}.poster .small{font-size:${size === 'A4' ? '9pt' : '7pt'};color:#444;margin-top:auto}
.bar{text-align:center;margin:12px}@media print{body{background:#fff}.bar{display:none}.poster{margin:0}}</style></head><body>
<div class="bar"><button class="btn p" data-print>Print poster</button> <a class="btn" href="?size=${size === 'A4' ? 'a5' : 'a4'}">Switch to ${size === 'A4' ? 'A5' : 'A4'}</a> <a class="btn" href="/s/${esc(s.slug)}/qr.png" download>Download QR (PNG)</a> <a class="btn" href="/s/${esc(s.slug)}/qr.svg" download>Download QR (SVG)</a></div>
<div class="poster"><p class="sub">${t('hi', 'ourWebsite')} · ${t('en', 'ourWebsite')}</p>${s.name_hi ? `<p class="hi">${esc(s.name_hi)}</p>` : ''}<h1>${esc(s.name)}</h1><p class="sub">${esc(s.address)}${s.district ? ', ' + esc(s.district) : ''}</p>
<div class="qr">${qr}</div><p class="scan">स्कैन करें · Scan</p><p class="sub">${t('hi', 'scanTo')}</p><p class="sub">${t('en', 'scanTo')}</p><p class="url">${esc(storeUrl(s).replace(/^https?:\/\//, ''))}</p>
${lics.length ? `<p class="sub">ड्रग लाइसेंस / Drug licence: ${lics.map(l => esc(l.number)).join(', ')}</p>` : ''}<p class="small">${t('hi', 'disclaimer')} ${t('hi', 'notSold')}<br>${t('en', 'disclaimer')} ${t('en', 'notSold')}</p></div><script src="/js/site.js" defer></script></body></html>`);
}));

// ---------- public files (pharmacist photos with consent, logos) ----------
router.get('/files/pharmacist/:id', h((req, res) => {
  const p = one('SELECT photo_path, photo_consent_at, status FROM pharmacists WHERE id = ?', req.params.id);
  if (!p || !p.photo_path || !p.photo_consent_at || p.status === 'rejected') return res.sendStatus(404);
  res.set('Cache-Control', 'public, max-age=3600').sendFile(path.join(config.UPLOAD_DIR, path.basename(p.photo_path)));
}));
router.get('/files/logo/:storeId', h((req, res) => {
  const s = one('SELECT logo_path FROM stores WHERE id = ?', req.params.storeId);
  if (!s || !s.logo_path) return res.sendStatus(404);
  res.set('Cache-Control', 'public, max-age=3600').sendFile(path.join(config.UPLOAD_DIR, path.basename(s.logo_path)));
}));

// ---------- store and medicine search ----------
function publicStores() { return all('SELECT s.* FROM stores s WHERE EXISTS (SELECT 1 FROM publications p WHERE p.store_id = s.id)').filter(s => planInfo(s).active); }
router.get('/stores', h((req, res) => {
  const lang = langOf(req, res);
  const q = norm(req.query.q || '');
  let list = publicStores();
  if (q) list = list.filter(s => norm([s.name, s.name_hi, s.address, s.district, s.state, s.pin].join(' ')).includes(q));
  const states = [...new Set(publicStores().map(s => s.state).filter(Boolean))].sort();
  if (req.query.state) list = list.filter(s => s.state === req.query.state);
  res.send(layout(req, lang, { title: `${t(lang, 'findStore')} · ${config.APP_NAME}`, body: `<section class="pad"><h1>${t(lang, 'findStore')}</h1>
  <form class="sform" method="get"><input name="q" value="${esc(req.query.q || '')}" placeholder="${t(lang, 'searchStores')}" aria-label="${t(lang, 'searchStores')}">${states.length ? `<select name="state" aria-label="${t(lang, 'state')}"><option value="">${t(lang, 'state')}</option>${states.map(s => `<option${req.query.state === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>` : ''}<button class="btn p">${t(lang, 'search')}</button></form>
  <div class="slist">${list.slice(0, 100).map(s => { const lic = one("SELECT status FROM licences WHERE store_id = ? AND status = 'verified' LIMIT 1", s.id); const os = openStatus(s.hours, lang);
    return `<a class="card si" href="/s/${esc(s.slug)}"><b>${esc(lang === 'hi' && s.name_hi ? s.name_hi : s.name)}</b><span>${esc([s.address, s.district, s.pin].filter(Boolean).join(', '))}</span><span class="row">${lic ? badge(true, lang) : ''}${os.label ? `<span class="open ${os.open ? 'yes' : 'no'}">${esc(os.label)}</span>` : ''}</span></a>`; }).join('') || `<p class="empty">${t(lang, 'nothingFound')}</p>`}</div></section>` }));
}));
router.get('/medicines', h((req, res) => {
  const lang = langOf(req, res);
  const q = String(req.query.q || '').slice(0, 60);
  const results = q ? master.search(q, 30) : [];
  let where = [];
  if (q && norm(q).length >= 3) {
    // One indexed query on the latest published lists (see stores.indexPublication).
    const seen = new Set(), stores = new Map();
    const rows = all('SELECT store_id, name, mrp, status FROM public_items WHERE search MATCH ? LIMIT 400', `"${norm(q).replace(/"/g, '""')}"`);
    for (const r of rows) {
      if (seen.has(r.store_id)) continue;
      seen.add(r.store_id);
      let s = stores.get(r.store_id);
      if (s === undefined) { s = one('SELECT * FROM stores WHERE id = ?', r.store_id); stores.set(r.store_id, s); }
      if (s && planInfo(s).active) where.push({ s, hit: r });
      if (where.length >= 30) break;
    }
  }
  res.send(layout(req, lang, { title: `${t(lang, 'medicineSearch')} · ${config.APP_NAME}`, body: `<section class="pad"><h1>${t(lang, 'medicineSearch')}</h1>
  <form class="sform" method="get"><input name="q" value="${esc(q)}" placeholder="${t(lang, 'searchMed')}" aria-label="${t(lang, 'searchMed')}" autofocus><button class="btn p">${t(lang, 'search')}</button></form>
  <p class="mute sm">${master.count().toLocaleString('en-IN')} medicines in the list. Hindi works too: डोलो finds Dolo. Small spelling mistakes are fine.</p>
  ${where.length ? `<h2>${t(lang, 'availableAt')} ${where.length} ${t(lang, 'stores')}</h2><div class="slist">${where.slice(0, 30).map(({ s, hit }) => `<a class="card si" href="/s/${esc(s.slug)}#stock"><b>${esc(s.name)}</b><span>${esc([s.district, s.pin].filter(Boolean).join(' '))}</span><span>${esc(hit.name)} · ${inr(hit.mrp)} · ${hit.status === 'few' ? t(lang, 'fewLeft') : t(lang, 'inStock')}</span></a>`).join('')}</div>` : ''}
  ${q ? `<div class="scroll"><table class="stk"><thead><tr><th>${t(lang, 'medicine')}</th><th>Salt</th><th>Company</th></tr></thead><tbody>${results.map(r => `<tr><td><b>${esc(r.name)}</b>${r.jan_aushadhi ? ' <span class="st in">Jan Aushadhi</span>' : ''}</td><td>${esc(r.generic)}</td><td>${esc(r.company)}</td></tr>`).join('') || `<tr><td colspan="3">${t(lang, 'nothingFound')}</td></tr>`}</tbody></table></div>` : ''}
  <p class="mute sm">Medicine names: starter list, or the Common Drug Codes for India (NRCeS, C-DAC, MoHFW) where imported. Brand names belong to their owners.</p></section>` }));
}));

// ---------- marketing and help pages ----------
const plansHtml = lang => `<div class="plans">${['basic', 'pro', 'lifetime'].map(k => { const p = config.PLANS[k]; return `<article class="card plan${k === 'pro' ? ' rec' : ''}"><h3>${p.name}</h3><p class="price">₹${p.price.toLocaleString('en-IN')}<span>${k === 'lifetime' ? ' once' : ' a year'}</span></p><ul>
<li>Store website and counter QR poster</li><li>Weekly stock list with every past week kept</li><li>Billing, stock register, purchases, expiry report</li><li>Unlimited manual entry and Excel/CSV upload</li>
<li>${p.logins === 1 ? '1 login (just you)' : `${p.logins} logins (you and ${p.logins - 1} staff)`}</li><li>${p.purchasesPerMonth === Infinity ? 'Unlimited purchase bills saved' : `${p.purchasesPerMonth} purchase bills saved a month`}</li>
<li>${p.aiScansMonth ? `${p.aiScansMonth} AI bill scans a month` : `AI scans as add-on (₹${config.AI_CREDIT_PRICE} each)`}</li><li>${p.branding ? 'Your logo and colours' : 'Standard design'}</li><li>${p.syncer ? 'Windows stock syncer included' : 'Windows syncer as add-on'}</li></ul></article>`; }).join('')}</div>
<p class="mute">Try everything free for ${config.PLANS.trial.days} days, including ${config.PLANS.trial.aiScansTotal} AI scans. No card needed. Pay by UPI when you pick a plan.</p>`;

router.get('/', h((req, res) => {
  const lang = langOf(req, res);
  const n = master.count();
  res.send(layout(req, lang, { title: `${config.APP_NAME} · pharmacy stock, billing and store website`, desc: t(lang, 'tagline'), wide: true, body: `
  <section class="hero"><div class="in"><div><h1>Be the chemist people trust.</h1><p class="lead">${t(lang, 'tagline')} Billing, stock and expiry in one place, and a public page your customers open by scanning the QR on your counter.</p>
  <div class="row"><a class="btn p lg" href="/app">${t(lang, 'start')}</a><a class="btn lg" href="/stores">${t(lang, 'findStore')}</a></div>
  <p class="mute">${config.PLANS_ENABLED ? `${config.PLANS.trial.days} days free · no card needed` : 'Free and open source'} · Hindi and English</p></div>
  <div class="phone" aria-hidden="true"><div class="scr"><b>Gupta Medical Store</b><span class="open yes">${t(lang, 'openNow')}</span><span class="stamp">✓ ${t(lang, 'verified')}</span><div class="mini"><span>Dolo 650</span><span>₹33.60</span></div><div class="mini"><span>Azithral 500</span><span>₹119.50</span></div><div class="mini"><span>Pan 40</span><span class="few">${t(lang, 'fewLeft')}</span></div><div class="mini"><span>Allegra 120</span><span>₹199.00</span></div></div></div></div></section>
  <section class="band"><div class="in grid3">
  <div><h2>Licence and pharmacist</h2><p>Your drug licence and pharmacist's registration at the top of your page, with a "checked" stamp once we see the documents.</p></div>
  <div><h2>This week's stock, in minutes</h2><p>Upload your billing software's stock file, scan a bill photo, or pick from ${n.toLocaleString('en-IN')} medicines. Publish once a week; every list gets a date stamp and a SHA-256 fingerprint.</p></div>
  <div><h2>Counter QR poster</h2><p>A4 and A5 posters in Hindi and English. Customers scan and see your page, then call, WhatsApp or get directions.</p></div>
  <div><h2>Billing and GST invoices</h2><p>Scan or search, pick the batch that expires first, sell strips or loose tablets, print or WhatsApp the bill.</p></div>
  <div><h2>Expiry and reorder alerts</h2><p>See what expires in 30, 90 and 180 days, return it to the supplier in time, and reorder what is running low.</p></div>
  <div><h2>Hospital pharmacies</h2><p>Brand, generic, maker, PTR and PTC on every row. If anything is missing the list waits, so half a list never goes out.</p></div>
  </div></section>
  ${config.PLANS_ENABLED ? `<section class="pad"><h2>${t(lang, 'plans')}</h2>${plansHtml(lang)}</section>` : ''}` }));
}));
router.get('/plans', h((req, res, next) => { if (!config.PLANS_ENABLED) return next(); const lang = langOf(req, res); res.send(layout(req, lang, { title: `${t(lang, 'plans')} · ${config.APP_NAME}`, body: `<section class="pad"><h1>Simple plans. Try free first.</h1>${plansHtml(lang)}<h2>Add-ons</h2><ul><li>AI scan credits: ₹${config.AI_CREDIT_PRICE} per scan, never expire, work on Basic too.</li><li>Windows stock syncer for Basic: contact us.</li><li>More stores or branches: each store has its own plan; branches can share one stock register.</li></ul></section>` })); }));
router.get('/for-store-owners', h((req, res) => {
  const lang = langOf(req, res);
  res.send(layout(req, lang, { title: `${t(lang, 'forOwners')} · ${config.APP_NAME}`, body: `<section class="pad"><h1>Your store's own website, live in about 10 minutes</h1>
  <ol class="steps"><li><b>Log in with email.</b> We email you a code. No password to remember.</li><li><b>Store details.</b> Licence, pharmacist, address and hours, one short step at a time.</li><li><b>Add stock.</b> A file from your billing software, a bill photo, or medicines picked from the list.</li><li><b>Publish and print.</b> Publish this week's stock in one click and print the counter poster.</li></ol>
  <h2>Ways to add stock</h2><ul><li><b>Excel or CSV.</b> Export from Marg, GoFrugal, Tally, BUSY, Vyapar, RetailGraph or any software, or fill our template. We match the columns and remember them next time.</li><li><b>Bill photo (AI).</b> Photograph a purchase bill or a medicine strip; name, batch, expiry and price fill in for you to check.</li><li><b>Windows syncer.</b> A small program on your billing computer sends your stock file by itself.</li><li><b>By hand.</b> Pick from the medicine list or type a name that is missing.</li></ul>
  <h2>More than one store?</h2><p>All from one login. Branches can share one stock register while each keeps its own page, licence and pharmacist.</p><p><a class="btn p" href="/app">${t(lang, 'start')}</a></p></section>` }));
}));
router.get('/help', h((req, res) => {
  const lang = langOf(req, res);
  const faq = [['Is this a government website?', 'No. It is a private service with no link to any government department.'], ['How do I update stock every week?', 'Upload the stock file from your billing software, scan a bill, or bill from MediStock itself so stock stays current. Then press Publish this week\'s stock.'], ['Do I have to type every medicine name?', 'No. Search the ready list by salt or brand and pick the medicine. If one is missing, type its name and add it.'], ['Can customers buy medicines here?', 'No. Customers see what you have, then visit or call you.'], ['Will my purchase price (PTR) show?', 'Not for a retail shop. Hospital pharmacies show PTR and PTC.'], ['What is the fingerprint?', 'A SHA-256 code made from the published list. Change one line later and the code no longer matches, so anyone can check the list was not quietly edited.'], ...(config.PLANS_ENABLED ? [['How do I pay?', 'Pick a plan in Settings › Plan, pay by UPI and enter the UPI reference number. Your plan starts once the payment is checked.']] : [])];
  res.send(layout(req, lang, { title: `${t(lang, 'help')} · ${config.APP_NAME}`, body: `<section class="pad"><h1>${t(lang, 'help')}</h1>${faq.map(([q, a]) => `<details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}${config.SUPPORT_EMAIL || config.SUPPORT_PHONE ? `<p>Contact: ${esc(config.SUPPORT_EMAIL)} ${esc(config.SUPPORT_PHONE)}</p>` : ''}</section>` }));
}));
const legal = (title, text) => h((req, res) => { const lang = langOf(req, res); res.send(layout(req, lang, { title, body: `<section class="pad prose"><h1>${title}</h1>${text}<p class="mute">This is a starting template. Have it reviewed by a lawyer before you launch.</p></section>` })); });
router.get('/privacy', legal('Privacy policy', `<p>${esc(config.APP_NAME)} stores the details a store owner enters: store, licence, pharmacist, stock, purchases, bills and customer names and mobile numbers typed into bills. Store pages show only the store's public details and its published stock; purchase prices are shown only for hospital pharmacies.</p><p>We use one cookie to keep you logged in and one to remember your language. We do not sell data. Photos of bills sent for AI scanning are processed by our AI provider to read the text.</p><p>Store owners can ask us to export or delete their data at any time.</p>`));
router.get('/terms', legal('Terms of use', `<p>${esc(config.APP_NAME)} is a software service for licensed medical stores. Store owners are responsible for the accuracy of what they publish, for following the Drugs and Cosmetics Act and rules, and for selling prescription medicines only against a valid prescription.</p><p>No medicines are sold or ordered through this website. Plans are paid in advance; see the refund terms on the Plans page.</p>`));

module.exports = { router, layout, langOf };
