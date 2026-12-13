'use strict';
// MediStock server: public store pages, the shop dashboard (/app) and its JSON API (/api).
const express = require('express');
const path = require('path');
const config = require('./config');
require('./db');
const auth = require('./auth');
const master = require('./master');
const jobs = require('./jobs');
const { router: publicRouter, layout, langOf } = require('./routes/public');
const apiRouter = require('./routes/api');
const { esc } = require('./util');

const app = express();
app.disable('x-powered-by');
if (config.TRUST_PROXY) app.set('trust proxy', 1);

// Security headers. Scripts and styles come only from this server.
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  });
  if (config.COOKIE_SECURE) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

app.use(express.static(path.join(config.ROOT, 'public'), { index: false, maxAge: config.DEV_MODE ? 0 : '1h' }));
app.use(auth.loadUser);
app.use('/api', apiRouter);
app.get('/api/*', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// Login page and dashboard shell.
app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/app');
  const lang = langOf(req, res);
  res.send(layout(req, lang, { title: `Log in · ${config.APP_NAME}`, noindex: true, body: `<section class="pad" style="max-width:460px">
  <h1>Log in or sign up</h1><p class="mute">We email you a 6-digit code. No password needed.</p>
  <form id="f1" class="card" style="display:grid;gap:12px"><label>Email<input type="email" name="email" required autocomplete="email" inputmode="email"></label><button class="btn p lg">Send code</button></form>
  <form id="f2" class="card" style="display:grid;gap:12px" hidden><p id="sent"></p><label>6-digit code<input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></label><button class="btn p lg">Log in</button><button type="button" class="btn" id="back">Use another email</button></form>
  <p id="err" class="verdict bad" role="alert" hidden></p>${config.DEV_MODE ? '<p class="mute sm">Developer mode is on: the code is also shown here and in the server console. Turn off DEV_MODE before going live.</p>' : ''}
  </section><script src="/js/login.js" defer></script>` }));
});
app.get(['/app', '/app/*'], (req, res) => {
  if (!req.user) return res.redirect('/login');
  res.set('Cache-Control', 'no-store').sendFile(path.join(config.ROOT, 'public', 'app.html'));
});
app.get('/healthz', (_req, res) => res.json({ ok: true }));

app.use('/', publicRouter);

app.use((req, res) => {
  const lang = langOf(req, res);
  res.status(404).send(layout(req, lang, { title: 'Page not found', noindex: true, body: '<section class="pad"><h1>Page not found</h1><p><a href="/">Go to the home page</a></p></section>' }));
});

// Errors: known errors show their message; anything else is logged and shown as a generic message.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  let status = err.status || err.statusCode || 500;
  if (err.code === 'LIMIT_FILE_SIZE') status = 413;
  if (err.type === 'entity.too.large') status = 413;
  const msg = status === 413 ? 'This file is too big.' : status < 500 || err.expose ? err.message : (status === 503 || status === 502 ? err.message : 'Something went wrong. Please try again.');
  if (status >= 500 && !(status === 503 || status === 502)) console.error(err);
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: msg });
  res.status(status).send(layout(req, 'en', { title: 'Error', noindex: true, body: `<section class="pad"><h1>Sorry</h1><p>${esc(msg)}</p></section>` }));
});

master.loadStarter();
if (require.main === module) {
  app.listen(config.PORT, config.HOST, () => {
    console.log(`\n${config.APP_NAME} is running: ${config.BASE_URL}`);
    console.log(`Dashboard: ${config.BASE_URL}/app`);
    if (config.DEV_MODE) console.log('DEV_MODE is on: login codes are printed here. Set DEV_MODE=false in .env before going live.');
    console.log(`Medicine list: ${master.count().toLocaleString('en-IN')} entries\n`);
  });
  jobs.start();
}

module.exports = app;
