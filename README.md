# MediStock

**Free, open-source pharmacy stock, billing and public store page software for small Indian medical stores.**

Runs on one Windows, Mac or Linux computer, or a small server. No monthly fees, no separate database to install. Hindi and English.

![MediStock dashboard](docs/screenshots/dashboard.png)

| Billing | Public store page (phone) |
|---|---|
| ![Billing screen](docs/screenshots/billing.png) | <img src="docs/screenshots/store-page-mobile.png" alt="Store page on a phone" width="300"> |

## Features


- **A public store page** opened by scanning the QR on the counter: drug licence and pharmacist with a "checked" stamp, opening hours, Call / WhatsApp / Directions buttons, and this week's stock with MRP and "In stock" / "Few left". Hindi and English, A− / A / A+ text size.
- **Weekly stock publishing** with a date stamp and a SHA-256 fingerprint. Past weeks stay visible and anyone can check a list was not changed later. Expired batches never show.
- **Counter QR poster** in A4 and A5, Hindi + English, plus QR downloads as PNG and SVG.
- **Billing (POS)**: search by name, salt or barcode (Hindi typing works), first-expiry batch picked automatically, strips or loose tablets, discount, Cash / UPI / Card / Credit, GST invoice, print or send on WhatsApp.
- **Stock**: medicines and batches, low-stock and expiry lists, stock corrections with reasons, returns to supplier and disposal.
- **Purchases** three ways: type the bill, **scan a bill photo with AI**, or **upload Excel/CSV** from any billing software (Marg, GoFrugal, Tally, BUSY, Vyapar, RetailGraph…) or our template. Column matching is remembered per file format; duplicate rows are joined, junk rows are reported.
- **Medicine list** for quick entry: a starter list of 166 common medicines, and an importer for the full official CDCI list (about 94,000 brands).
- **Windows syncer**: sends the billing software's stock export automatically and can publish the weekly list.
- **Reports**: sales and profit, GST summary (CGST/SGST), Schedule H1 register, stock value, stock change log, CSV downloads.
- **Customers and suppliers** with dues, payments and WhatsApp reminders.
- **Hospital pharmacy mode**: shows PTR and PTC, and holds the list back if any row is missing salt, company, PTR or PTC.
- **More than one store**: one login, store switcher, branches can share one stock register.
- **Staff logins**, **email-code login** (no passwords), **email reminders** (weekly list not published, licence or pharmacist registration expiring, plan ending), daily database backups.
- **Free for your own shop.** Optional plans and payments if you want to run it as a paid service for other shops: 7-day trial, Basic, Pro, Lifetime, AI scan credits, UPI QR payments you approve in the Admin panel (`PLANS_ENABLED=true`).
- **Admin panel**: check licence and pharmacist documents, approve payments, change plans, load the medicine list, activity log.

## Quick start

You need **Node.js 22.13 or newer** (LTS from https://nodejs.org).

1. Download this project: the green **Code** button › **Download ZIP**, or the zip on the [Releases](../../releases) page. Unzip it.
2. **Windows:** double-click `setup.bat`. **Mac/Linux:** `bash setup.sh you@example.com`.
3. Open http://localhost:3000 and log in with `demo@example.com` (demo store) or your own email. On your own computer the login code fills in by itself.

Or with commands:

```bash
npm install
npm run seed-demo -- demo@example.com
npm start
```

Using Claude Code? Open the folder and ask it to set up and run MediStock; it follows [CLAUDE.md](CLAUDE.md). See [RUN-WITH-CLAUDE.md](RUN-WITH-CLAUDE.md).

## Documentation

- **[SETUP.md](SETUP.md)**: step-by-step setup, AI bill scanning, email, the full medicine list, putting it online, backups.
- **[docs/AUDIT.md](docs/AUDIT.md)**: architecture and security notes for code reviewers.
- **[CONTRIBUTING.md](CONTRIBUTING.md)**: report bugs, suggest features, send changes.
- **[docs/GITHUB.md](docs/GITHUB.md)** and **[PUBLISH-WITH-CLAUDE.md](PUBLISH-WITH-CLAUDE.md)**: publishing your own copy on GitHub.
- **[SECURITY.md](SECURITY.md)**: report a security problem privately.

## Tech

Node.js 22 (built-in SQLite), Express, plain HTML/CSS/JavaScript. No build step, no separate database server. All data is in `data/medistock.db`.

## Medicine data

The full medicine list comes from Common Drug Codes for India (CDCI), published by NRCeS, under CC BY 4.0. Download it yourself (see SETUP.md, step 9) and keep the attribution on your site.

## Important

- MediStock is a record-keeping tool. Each store is responsible for following the Drugs and Cosmetics Act and Rules, GST law and the Digital Personal Data Protection Act, and for selling prescription medicines only against a valid prescription.
- If you run it for other people, edit the Privacy policy and Terms pages (`server/routes/public.js`) with your own details and have them checked by a lawyer.
- AI bill scanning sends bill photos to Anthropic's API using your own API key, and you pay for what you use.

## Licence

[MIT](LICENSE). You can use, change and share MediStock freely, including commercially. Keep the copyright notice. It comes with no warranty.

Medicine names from Common Drug Codes for India (CDCI), NRCeS, are under CC BY 4.0 and are not included in this repository.
