'use strict';
// Sends email through SMTP. With no SMTP_HOST set, emails are printed to the console instead.
const nodemailer = require('nodemailer');
const config = require('./config');

let transport = null;
if (config.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
  });
}

async function sendMail(to, subject, text) {
  if (!transport) {
    console.log(`\n[email not sent: SMTP not configured]\nTo: ${to}\nSubject: ${subject}\n${text}\n`);
    return { logged: true };
  }
  try { await transport.sendMail({ from: config.MAIL_FROM, to, subject, text }); return { sent: true }; }
  catch (e) { console.error('[mailer] failed to send to', to, e.message); return { error: e.message }; }
}

module.exports = { sendMail, emailConfigured: () => !!transport };
