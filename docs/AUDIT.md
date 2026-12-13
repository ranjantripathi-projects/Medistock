# MediStock: architecture and security notes for code review

This document is for anyone (a person or an AI reviewer such as Gemini) auditing the code. It explains how the app is built, where the trust boundaries are, and what is known to be incomplete.

## 1. Overview

- **Runtime:** Node.js ≥ 22.13, CommonJS, no build step.
- **Server:** Express 4. Public pages are rendered on the server as HTML strings; the dashboard is a small single-page app in plain JavaScript that talks to a JSON API.
- **Database:** SQLite through Node's built-in `node:sqlite` (`DatabaseSync`), WAL mode, one file `data/medistock.db`. Schema and migrations: `server/db.js`.
- **Dependencies:** express, multer (uploads), qrcode, nodemailer, xlsx (SheetJS 0.20.3 from the official CDN tarball; the npm-registry `xlsx` is outdated and has known advisories), @anthropic-ai/sdk (AI bill scanning).

## 2. File map

| Path | Purpose |
|---|---|
| `server/index.js` | App setup, security headers, static files, login page, `/app` shell, error handler, starts jobs |
| `server/config.js` | Reads `.env`; all settings and plan limits; refuses to start in production with the default `SECRET` |
| `server/db.js` | Schema, migrations, small query helpers (`one`, `all`, `run`, `tx`, `insert`, `update`) |
| `server/util.js` | IDs, hashing, money/date helpers, expiry parsing, Hindi transliteration, `HttpError` |
| `server/auth.js` | Email-code login, sessions, rate limiting, CSRF check, `requireUser` / `requireAdmin` |
| `server/stores.js` | Store access check (`storeFor`), plans and limits, weekly publishing and fingerprint |
| `server/register.js` | Stock register: medicines, batches, purchases, sales, returns, parties, payments |
| `server/importer.js` | Excel/CSV reading, column guessing, row cleaning, import commit, saved column profiles |
| `server/ocr.js` | AI scan of bill photos via the Claude API with a strict JSON schema |
| `server/master.js` | Medicine master list: starter list, CDCI flat-file importer, trigram/fuzzy search |
| `server/jobs.js` | Hourly reminders (weekly list, licence/registration expiry, plan ending), daily backup |
| `server/mailer.js` | SMTP via nodemailer, or console output when SMTP is not set |
| `server/i18n.js` | English/Hindi strings for public pages and posters |
| `server/routes/public.js` | Public pages: home, plans, store page, past weeks, verify, stock.json, QR, poster, search |
| `server/routes/api.js` | JSON API for the dashboard, the syncer endpoint, admin endpoints |
| `public/app.html`, `public/js/app/*.js`, `public/css/app.css` | Dashboard |
| `public/js/site.js`, `public/css/site.css` | Public pages |
| `syncer/` | Windows syncer (Node script) that uploads a stock export file with a Bearer key |
| `scripts/` | `seed-demo`, `make-admin`, `import-master` |
| `tests/api.test.js` | End-to-end API tests (`npm test`) on a throwaway database |

## 3. Data model (main tables)

- `users`, `sessions` (token stored as HMAC), `login_codes` (code stored as HMAC, 10 minutes, 5 attempts).
- `registers`: a stock book. `stores` belong to one register; branches may share a register.
- `store_members` (owner/staff). Admin is a flag on `users`.
- `meds`, `batches` (quantity always in single units; prices per pack), `purchases`, `sales` (line items stored as JSON, totals computed on the server), `payments`, `stock_log`.
- `publications`: each weekly list with `items` JSON and `hash`.
- `licences`, `pharmacists` (status pending/verified/rejected), `sub_payments` (UPI UTR), `api_tokens` (HMAC), `invites`, `import_profiles`, `reminders_sent`, `audit_log`, `master_meds` + `master_fts` (FTS5 trigram).

## 4. Trust boundaries and controls

### Authentication
- Passwordless: a 6-digit code (`crypto.randomInt`) is emailed; only an HMAC-SHA256 of `email:code` keyed with `SECRET` is stored. Compared with `timingSafeEqual`. 10-minute expiry, 5 wrong tries per code, rate limits per email (5 per 15 min) and per IP.
- Session: 32 random bytes in an `httpOnly`, `SameSite=Lax` cookie (`Secure` when `BASE_URL` is https). Only the HMAC is stored. 30-day expiry; expired rows are deleted hourly.
- `DEV_MODE=true` returns the login code in the API response (for local testing). **This must be false in production.** `config.js` exits if `DEV_MODE=false` and `SECRET` is the default.

### Authorisation
- Every store-scoped API call goes through `storeFor(req)` (`server/stores.js`), which loads the store from the `X-Store` header and checks membership. Staff are blocked from owner-only actions with `{ owner: true }`.
- Every query on register data filters by `register_id` of that store (see `register.js`), so IDs from another store return "not found".
- Admin endpoints are behind `requireAdmin` (flag set only from `ADMIN_EMAILS` or `npm run make-admin`).
- Licence/pharmacist documents are served only to members of that store or admins. Pharmacist photos are public only after the consent box is ticked.

### CSRF
- All non-GET `/api` routes require the header `x-requested-with: medistock`, which a cross-site HTML form cannot send and a cross-site `fetch` cannot send without a CORS preflight (no CORS is enabled). Plus `SameSite=Lax` cookies.
- The syncer endpoint `/api/sync/stock` is exempt because it authenticates with a Bearer key and ignores cookies.

### Input handling
- SQL: all values are bound parameters. Table/column names in `insert`/`update` come from fixed lists in code, never from requests.
- HTML: every dynamic value in server-rendered pages passes through `esc()`; the dashboard escapes with `MS.esc()` before using `innerHTML`.
- Content-Security-Policy: `script-src 'self'`, no inline scripts, `frame-ancestors 'none'`, `object-src 'none'`. Inline styles are allowed (`style-src 'unsafe-inline'`) for the poster and a few layout attributes.
- Uploads: multer in memory, 10 MB per file; file type is decided by magic bytes (`sniff()`), not the browser's claimed type; saved with random names under `data/uploads`; served with `path.basename` to block path traversal.
- Spreadsheets are parsed with SheetJS 0.20.3; files over 20,000 rows are refused.
- Money: sale totals, GST and stock deductions are computed on the server from batch prices; the browser only sends batch IDs and quantities. Overselling and selling expired batches are refused inside a transaction.

### Published list integrity
- `hash = sha256(JSON.stringify({store, week_start, week_end, published_at, items}))`. `/s/:slug/stock.json` exposes the exact inputs so anyone can recompute it; `/verify/:id` recomputes on the server. Publications are never updated or deleted by the app.
- This proves the stored list was not edited after publishing by anyone without database access. It does not prove the list matches the physical shelf, and the operator (database owner) could rewrite rows and hashes. For stronger guarantees, periodically publish the hashes elsewhere (e.g. a public Git repo or a timestamping service).

### AI scanning
- Photos are sent to the Anthropic API (`server/ocr.js`) with a strict JSON schema (`output_config.format`). The reply is parsed, numbers are clamped, and the user must review rows before saving. A refusal or truncated reply is reported, and a failed scan is not counted against the plan.
- Model is set by `OCR_MODEL`. Server-side fallback on refusal is enabled (`fallbacks: 'default'` beta).

## 5. Known limitations and items worth reviewing

1. **Rate limiting is in memory** (`auth.js`): resets on restart and is per process, capped at 50,000 keys. Fine for one server; use a shared store if you run several. Set `TRUST_PROXY=true` only behind a proxy that overwrites `X-Forwarded-For` (Cloudflare, Caddy, Nginx), otherwise clients can fake their IP.
2. **Import previews are kept in memory** for 30 minutes (`importer.js`), at most 2 per store and 100 in total; a restart between preview and import asks the user to upload again.
3. **CDCI importer** (`master.js → importCdci`) detects columns by name heuristics. It has not been run against a real CDCI release in this repository; check the log on first import.
4. **Payments are manual**: UPI UTRs are checked by an admin. There is no payment gateway or automatic reconciliation. A UTR can be submitted only once.
5. **Plan limits**: login count is checked when adding staff; existing extra staff are not removed when a store downgrades.
6. **Backups** are written to the same disk (`data/backups`); off-site copies are the operator's job.
7. **Email deliverability**: no SPF/DKIM guidance beyond using a proper SMTP provider.
8. **Legal pages** (`/privacy`, `/terms`) are templates and must be reviewed by a lawyer. The app is not a medical device and does not sell medicines.
9. **Accessibility**: keyboard navigation, focus outlines, labels and 44 px targets are in place; it has not had a full screen-reader audit.
10. **`node:sqlite`** is marked experimental in Node 22 (stable API in practice; the `--no-warnings` flag hides the notice).
11. **Uploads are not virus-scanned**; only JPEG/PNG/WebP/PDF are accepted, by content.
12. The SPA uses `innerHTML` with escaped strings rather than a framework; reviewers should check that every interpolated value goes through `esc()`.

## 6. Audit fixes (December 2026)

An external audit raised 12 main findings and 7 smaller ones. All were checked against the code and fixed; each main one has a regression test that fails on the old code (`tests/api.test.js`, tests named `audit #…`).

| # | Finding | Fix |
|---|---|---|
| 1 | Parallel AI scans could exceed the quota | `useAiScan` reserves a scan in a transaction before the AI call and `refundAiScan` returns that exact bucket (trial, month or credit) if the call fails |
| 2 | Negative free/loose quantities | Rejected in purchases, batches and imports; `addToBatch` requires a positive whole number of units |
| 3 | Import could be committed twice | Upload is marked while committing and removed after success |
| 4 | Licence reminders late (date read as month-end) | `daysTo` treats `YYYY-MM-DD` as that exact day; `YYYY-MM` medicine expiry still means month-end |
| 5 | Rejected documents shown publicly | Excluded from the store page, poster and pharmacist photo URL |
| 6 | Medicine search parsed every store's list | FTS5 index `public_items`, refreshed in the same transaction as each publish (migration 2, backfilled at start) |
| 7 | `//host` link from the language switcher | Leading slashes collapsed to one |
| 8 | CSV formula injection | Text cells starting with `= + - @ tab CR` get a leading `'`; object URLs revoked |
| 9 | Medicine kept without its opening batch | Both saved in one transaction |
| 10 | UTR case/uniqueness, ₹0 bills, double approval | UTRs upper-cased with a UNIQUE index; credits 1–10,000; amount ≥ ₹1; approval reads and decides in one transaction |
| 11 | Unbounded upload cache and parsing | `sheetRows` limit in SheetJS; pending uploads capped |
| 12 | Junk request bodies and sale lines | `req.body` always a plain object; invalid lines dropped; credit bills need a 10-digit mobile |
| Low | Syncer key dialog, syncer crash on moved file, silent email failure, empty logo upload and orphaned files, slow name lookups in big imports, shared email check, quoted CSV in medicine import, error-page escaping | All fixed |

## 7. How to test

```bash
npm test
```

Runs `tests/api.test.js` against a temporary database: login and CSRF, store creation, billing maths, oversell and expired-batch rules, publishing and fingerprint recomputation, Excel import with a messy Marg-style file, saved column profiles, syncer upload with publish, staff permissions and cross-store isolation, UPI payment approval, upload type checks, Hindi/typo medicine search, the AI scan path with a fake model reply, and one regression test per audit finding (22 tests in all).

## 7. Self-hosted mode (public release)

`PLANS_ENABLED` (default `false`) switches off all plan logic for a shop running its own copy: `planInfo()` returns an always-active "Self-hosted" plan with no limits, `useAiScan()` reserves nothing, `POST /api/payments` and `/plans` return 404, and the Plan menu, trial banner and payment screens are hidden. With `PLANS_ENABLED=true` every rule in sections 1–6 applies unchanged. `tests/api.test.js` runs with plans on; `tests/selfhost.test.js` covers the free mode.
