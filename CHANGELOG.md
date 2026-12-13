# Changelog

## 1.0.1 (December 2026)

Security update. No feature changes.

- Updated `express` (4.22.3), `multer` (2.5.0), `nodemailer` (10.6.6) and the libraries they depend on to fix known security advisories.

## 1.0.0 (December 2026)

First public release.

- Billing with GST invoices, strips or loose tablets, Cash / UPI / Card / Credit.
- Stock with batches, expiry and low-stock lists, returns and disposal.
- Purchases by typing, AI bill-photo scanning, or Excel/CSV import with a template.
- Weekly public stock list with a SHA-256 fingerprint, store page, QR posters in Hindi and English.
- Customers and suppliers with dues, reports (sales, profit, GST, Schedule H1), staff logins, email-code login.
- Windows syncer for billing-software stock exports.
- Importer for the official CDCI medicine list (about 94,000 brands).
- Free self-hosted mode by default; optional plans and UPI payments (`PLANS_ENABLED=true`).
- One-step setup (`setup.bat`, `setup.sh`) and Claude Code instructions (`CLAUDE.md`).
