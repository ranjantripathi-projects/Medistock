'use strict';
// Loads settings from environment variables, with an optional .env file in the project root.
// Every value has a safe default so the app runs locally with no setup.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
const env = (k, d = '') => (process.env[k] ?? d);
const bool = (k, d = false) => { const v = process.env[k]; return v === undefined ? d : /^(1|true|yes|on)$/i.test(v); };
const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && process.env[k] !== '' && process.env[k] !== undefined ? v : d; };

// All dates (weeks, expiry, reminders) are worked out in Indian time.
process.env.TZ = env('TZ', 'Asia/Kolkata');

const DATA_DIR = path.resolve(ROOT, env('DATA_DIR', 'data'));
for (const d of ['', 'uploads', 'tmp', 'backups']) fs.mkdirSync(path.join(DATA_DIR, d), { recursive: true });

const config = {
  ROOT,
  DATA_DIR,
  DB_FILE: path.join(DATA_DIR, 'medistock.db'),
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads'),
  TMP_DIR: path.join(DATA_DIR, 'tmp'),
  PORT: num('PORT', 3000),
  HOST: env('HOST', '0.0.0.0'),
  // The address customers use to reach the site. Used in QR codes, emails and links.
  BASE_URL: env('BASE_URL', `http://localhost:${num('PORT', 3000)}`).replace(/\/$/, ''),
  APP_NAME: env('APP_NAME', 'MediStock'),
  SECRET: env('SECRET', 'change-me-in-production-please'),
  // DEV_MODE prints login codes in the server console (and returns them to the browser)
  // so you can sign in without setting up email. Never turn this on in production.
  DEV_MODE: bool('DEV_MODE', true),
  ADMIN_EMAILS: env('ADMIN_EMAILS', '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
  SUPPORT_EMAIL: env('SUPPORT_EMAIL', ''),
  SUPPORT_PHONE: env('SUPPORT_PHONE', ''),
  // Email (SMTP). Leave SMTP_HOST empty to log emails to the console instead of sending.
  SMTP_HOST: env('SMTP_HOST'),
  SMTP_PORT: num('SMTP_PORT', 587),
  SMTP_SECURE: bool('SMTP_SECURE', false),
  SMTP_USER: env('SMTP_USER'),
  SMTP_PASS: env('SMTP_PASS'),
  MAIL_FROM: env('MAIL_FROM', 'MediStock <no-reply@localhost>'),
  // AI bill scanning. Needs an Anthropic API key (or an `ant auth login` profile on this machine).
  OCR_ENABLED: bool('OCR_ENABLED', true),
  OCR_MODEL: env('OCR_MODEL', 'claude-opus-5-5'),
  // Payments: shops pay by UPI and you approve the payment in the admin panel.
  UPI_ID: env('UPI_ID', ''),
  UPI_NAME: env('UPI_NAME', 'MediStock'),
  TRUST_PROXY: bool('TRUST_PROXY', false),
  COOKIE_SECURE: bool('COOKIE_SECURE', env('BASE_URL', '').startsWith('https://')),
  // PLANS_ENABLED=false (default): one shop or group running its own copy. Everything is free and unlimited,
  // and the trial, plan and payment screens are hidden. Set true to sell MediStock to many shops as a service.
  PLANS_ENABLED: bool('PLANS_ENABLED', false),
  // Plans. Prices are in rupees and are placeholders: set your own in .env.
  PLANS: {
    trial: { name: 'Free trial', days: num('TRIAL_DAYS', 7), price: 0, logins: 2, aiScansTotal: num('TRIAL_AI_SCANS', 5), purchasesPerMonth: Infinity, branding: true, syncer: true },
    basic: { name: 'Basic', days: 365, price: num('PRICE_BASIC', 1999), logins: 1, aiScansMonth: 0, purchasesPerMonth: num('BASIC_PURCHASES_MONTH', 50), branding: false, syncer: false },
    pro: { name: 'Pro', days: 365, price: num('PRICE_PRO', 3999), logins: 2, aiScansMonth: num('PRO_AI_SCANS_MONTH', 50), purchasesPerMonth: Infinity, branding: true, syncer: true },
    lifetime: { name: 'Lifetime', days: 36500, price: num('PRICE_LIFETIME', 24999), logins: 2, aiScansMonth: num('PRO_AI_SCANS_MONTH', 50), purchasesPerMonth: Infinity, branding: true, syncer: true },
  },
  AI_CREDIT_PRICE: num('AI_CREDIT_PRICE', 2),
};

if (!config.DEV_MODE && config.SECRET === 'change-me-in-production-please') {
  console.error('\n[config] SECRET is not set. Set a long random SECRET in .env before running with DEV_MODE=false.\n');
  process.exit(1);
}

module.exports = config;
