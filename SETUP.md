# MediStock: step-by-step setup

This guide assumes no programming experience. Steps 1–6 get MediStock running on your own computer. Steps 7–12 add the optional parts. Steps 13–15 put it online for real shops.

---

## 1. Install Node.js

MediStock needs **Node.js 22 or newer**.

1. Go to https://nodejs.org and download the **LTS** version for your computer (Windows, Mac or Linux).
2. Install it with the default options.
3. Open a terminal:
   - Windows: press the Windows key, type `cmd`, press Enter.
   - Mac: open **Terminal** from Applications › Utilities.
4. Check it worked:

```bash
node -v
```

You should see `v22.something` or higher. If you see an older version, install the newer one from nodejs.org.

## 2. Get the code

**If you have the zip file:** unzip it, for example to `C:\medistock` (Windows) or `~/medistock` (Mac).

**If the code is on your GitHub:** install Git from https://git-scm.com, then:

```bash
git clone https://github.com/YOUR-USERNAME/medistock.git
```

Then go into the folder:

```bash
cd medistock
```

(On Windows, if you unzipped to `C:\medistock`, type `cd C:\medistock`.)

## 3. Install the libraries

```bash
npm install
```

This downloads the libraries listed in `package.json` into a `node_modules` folder. It takes a minute. You only do this once (and again after updates).

## 4. Create your settings file

Windows:

```bash
copy .env.example .env
```

Mac / Linux:

```bash
cp .env.example .env
```

Open `.env` in Notepad (or any text editor). For now change only one line, putting your own email:

```
ADMIN_EMAILS=your.email@example.com
```

Leave `DEV_MODE=true` while you are testing on your own computer.

## 5. (Optional) Load demo data

To see every screen filled with sample data:

```bash
npm run seed-demo -- demo@example.com
```

## 6. Start MediStock

```bash
npm start
```

You will see:

```
MediStock is running: http://localhost:3000
```

Open http://localhost:3000 in your browser.

- Click **Log in**, type your email (or `demo@example.com`), click **Send code**.
- In developer mode the 6-digit code is filled in for you and also printed in the terminal.
- First time: fill in your store details. You are now in the dashboard.

To stop MediStock, click the terminal and press `Ctrl + C`. To start it again, run `npm start` in the same folder.

To check everything works, run the automatic tests (with MediStock stopped or running, either is fine):

```bash
npm test
```

All tests should say `ok`.

---

## 7. Make yourself an admin

If your email is in `ADMIN_EMAILS` you are an admin as soon as you log in. You can also do it from the terminal:

```bash
npm run make-admin -- your.email@example.com
```

Admins see an **Admin** menu: check licence and pharmacist documents, approve payments, change a store's plan, load the medicine list.

## 8. Turn on AI bill scanning

Bill and strip scanning uses Claude, an AI model from Anthropic. You pay Anthropic for what you use (roughly a few rupees per scan, depending on the photo).

1. Create an account at https://console.anthropic.com and add a payment method.
2. Go to **Settings › API keys › Create key** and copy the key.
3. Put it in `.env`:

```
ANTHROPIC_API_KEY=sk-ant-...
```

4. Restart MediStock (`Ctrl + C`, then `npm start`).

If MediStock runs on your own computer and you have the `ant` command-line tool, `ant auth login` also works instead of a key. On a server, use the key.

Each store's plan decides how many scans it gets (trial 5, Pro 50 a month, plus bought credits). A scan that fails is not counted.

## 9. Load the full medicine list (about 94,000 brands)

MediStock starts with 166 common medicines. The full list is the official **Common Drug Codes for India (CDCI)**, free under CC BY 4.0.

1. Open https://www.nrces.in/services/national-releases
2. Find **Common Drug Codes for India (Flat Files Package)**, fill the small form and the picture code, and download the zip.
   (Not the "Terminology Integrated" package; that one needs a SNOMED CT licence.)
3. Unzip it to a folder, for example `C:\cdci`.
4. Load it, either:
   - from the terminal: `npm run import-master -- "C:\cdci"`, or
   - in the dashboard: **Admin › Medicine list**, choose all the `.txt` files, click **Load list**.
5. The log shows which file it used for brands, generics, companies and forms. If it says it could not find a column, send that log line to your developer: the column names in a new release may differ.

Keep this line on your site (the footer is a good place): *"Medicine names from Common Drug Codes for India (CDCI), NRCeS, CC BY 4.0."*

## 10. Send real emails (login codes and reminders)

Without email settings, codes only appear in the terminal, which is fine for testing but not for real shops.

Gmail example (use a separate Gmail account for the business):

1. Turn on 2-step verification in the Google account.
2. Google Account › Security › **App passwords** › create one for "Mail".
3. In `.env`:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=yourbusiness@gmail.com
SMTP_PASS=the-16-letter-app-password
MAIL_FROM=MediStock <yourbusiness@gmail.com>
```

For more than a few hundred emails a day use a sending service such as Brevo, Amazon SES or Zoho ZeptoMail; they give you the same five values.

## 11. Take payments by UPI (only if you sell MediStock to other shops)

A shop running its own copy can skip this: with `PLANS_ENABLED=false` (the default) everything is free and unlimited, and there are no plan or payment screens.

1. In `.env` set `PLANS_ENABLED=true`, then set `UPI_ID=yourname@okbank` and `UPI_NAME=Your Business Name`. Set your prices (`PRICE_BASIC`, `PRICE_PRO`, `PRICE_LIFETIME`, `AI_CREDIT_PRICE`).
2. A shop picks a plan in **Plan**, scans the UPI QR, pays, and types the UTR number.
3. You get an email (if email is set up). Open **Admin › Payments**, find the UTR in your bank or UPI app, then click **Approve**. The plan switches on at once.

## 12. Windows syncer (automatic stock upload)

For shops whose billing software can export stock to Excel/CSV on the billing PC. Full steps: `syncer/README.md`. In short: upload the export once in **Import file** as "full current stock", create a key in **Syncer**, copy the `syncer` folder to the billing PC, fill `config.json`, double-click `start-syncer.bat`.

---

## 13. Before real shops use it

In `.env`:

```
DEV_MODE=false
SECRET=<a long random value>
BASE_URL=https://your-domain.in
```

Make a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

MediStock refuses to start with `DEV_MODE=false` and the default secret.

Also:

- Set up email (step 10); with `DEV_MODE=false` login codes are only sent by email.
- Read and edit the Privacy and Terms pages (`server/routes/public.js`, near the bottom) and have a lawyer check them.
- Turn on backups off the machine (step 15).

## 14. Put it online

GitHub Pages cannot run MediStock: it only hosts static files, and MediStock has a server and a database. Choose one:

### Option A: free, from your own computer (Cloudflare Tunnel)

Good for a pilot with a few shops. Your computer must stay on.

1. Buy a domain (about ₹800/year) and add it to a free Cloudflare account.
2. Install `cloudflared`: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
3. Run:

```bash
cloudflared tunnel login
```

```bash
cloudflared tunnel create medistock
```

```bash
cloudflared tunnel route dns medistock app.your-domain.in
```

```bash
cloudflared tunnel run --url http://localhost:3000 medistock
```

4. In `.env`: `BASE_URL=https://app.your-domain.in`, `TRUST_PROXY=true`. Restart MediStock.

### Option B: a small cloud server (recommended when shops pay)

Any Ubuntu 24.04 VPS with 1 GB RAM is enough to start (DigitalOcean, Hetzner, AWS Lightsail, Oracle Cloud free tier, or an Indian provider). On the server:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
```

```bash
sudo apt-get install -y nodejs git caddy
```

```bash
git clone https://github.com/YOUR-USERNAME/medistock.git && cd medistock && npm install --omit=dev
```

```bash
cp .env.example .env && nano .env
```

Create a service so it starts on boot. Save this as `/etc/systemd/system/medistock.service` (change `/home/ubuntu/medistock` and `ubuntu` if different):

```
[Unit]
Description=MediStock
After=network.target

[Service]
WorkingDirectory=/home/ubuntu/medistock
ExecStart=/usr/bin/node --no-warnings server/index.js
Restart=always
User=ubuntu
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now medistock
```

Point your domain's A record to the server's IP, then put this in `/etc/caddy/Caddyfile` (Caddy gets the HTTPS certificate for you):

```
app.your-domain.in {
    reverse_proxy localhost:3000
}
```

```bash
sudo systemctl reload caddy
```

In `.env` set `BASE_URL=https://app.your-domain.in` and `TRUST_PROXY=true`, then `sudo systemctl restart medistock`.

## 15. Backups and updates

- All data is in the `data` folder: `data/medistock.db` (database) and `data/uploads` (licence copies, photos, logos).
- MediStock writes a copy of the database to `data/backups` every day and keeps 14 days. Copy the `data` folder to another place regularly (Google Drive, an external disk, or your VPS provider's snapshot feature). A backup on the same machine does not protect you if the machine is lost.
- To update the code: `git pull`, `npm install`, restart.

## 16. Put the code on your GitHub

1. Create an empty **private** repository on https://github.com named `medistock` (no README, no .gitignore).
2. In the `medistock` folder:

```bash
git init
```

```bash
git add .
```

```bash
git commit -m "MediStock first version"
```

```bash
git branch -M main
```

```bash
git remote add origin https://github.com/YOUR-USERNAME/medistock.git
```

```bash
git push -u origin main
```

`.gitignore` keeps `node_modules`, `data` and `.env` out of GitHub. Never upload `.env`: it holds your keys.

If the zip already contains a `.git` folder, skip `git init` and `git commit`; just run the `git branch`, `git remote` and `git push` lines.

---

## Troubleshooting

| What you see | What to do |
|---|---|
| `node: command not found` or version below 22 | Install Node.js 22 LTS (step 1) and open a new terminal. |
| `EADDRINUSE: address already in use :::3000` | MediStock (or something else) is already running. Close the other terminal, or set `PORT=3001` in `.env`. |
| Login code never arrives | With `DEV_MODE=true` the code is in the terminal. Otherwise check the SMTP values (step 10) and the spam folder. |
| "AI scanning is not set up on the server yet" | Add `ANTHROPIC_API_KEY` (step 8) and restart. |
| QR code opens `localhost` on the phone | Set `BASE_URL` to the public address (step 14) and restart. Reprint the poster. |
| Store page says "not available" | The store's plan or trial has ended. Approve a payment or change the plan in Admin › Stores. |
| Import says a column is missing | Pick the right column in step 2 of the import screen. It is remembered next time. |
