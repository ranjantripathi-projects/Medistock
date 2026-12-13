# MediStock: instructions for Claude Code

MediStock is a pharmacy stock, billing and public store page web app. Node.js (CommonJS, no build step), Express, built-in `node:sqlite`, vanilla-JS dashboard in `public/`. Data lives in `data/` (SQLite file and uploads).

## When the user asks you to "set it up", "run it" or "give me the app"

Do these steps in order on the user's computer, and tell them in plain words what you are doing (they are not a programmer).

1. **Check Node.js:** run `node -v`. It must be v22.13 or newer.
   - Missing or older: tell the user to install the LTS version from https://nodejs.org (Windows: `winget install OpenJS.NodeJS.LTS` also works; Mac: `brew install node`), then open a new terminal. Don't continue until `node -v` shows 22.13+.
2. **Ask for their email** if you don't have it. It goes in `ADMIN_EMAILS` and stays only in the local `.env`.
3. **Run the setup script** from this folder:
   ```
   node scripts/setup.js --admin THEIR_EMAIL --demo --test
   ```
   It installs libraries, creates `.env` with a random `SECRET` (keeps `DEV_MODE=true`), loads a demo store and runs the tests. All tests should pass; one log line saying "Error: network down" is an intentional test, not a failure.
4. **Start the server in the background** so it keeps running: `npm start` (or `node --no-warnings server/index.js`). Wait for `MediStock is running: http://localhost:3000`.
5. **Check it works:** request `http://localhost:3000/` and `http://localhost:3000/login` and expect HTTP 200. If port 3000 is busy, set `PORT=3001` in `.env` (and `BASE_URL=http://localhost:3001`) and start again.
6. **Open it for the user:** Windows `start http://localhost:3000`, Mac `open http://localhost:3000`, Linux `xdg-open http://localhost:3000`.
7. **Tell the user:**
   - Click **Log in**, type `demo@example.com` (demo store) or their own email, click **Send code**. In test mode the 6-digit code fills in by itself.
   - Their own email shows the **Admin** menu; first login asks for store details.
   - To stop: Ctrl + C in the terminal running the server. To start again: `npm start` in this folder.
   - Day-to-day use is described in `SETUP.md` and the in-app screens.

## When the user asks you to publish it to GitHub

Follow **PUBLISH-WITH-CLAUDE.md, Part B** exactly. It includes a safety check (`npm run check-publish`) that must pass before anything is pushed.

## Optional extras (only if the user asks)

- **AI bill scanning:** needs `ANTHROPIC_API_KEY=` in `.env` (key from https://console.anthropic.com › Settings › API keys). The user should paste the key into `.env` themselves; don't ask them to paste it in chat. Restart after.
- **Real emails:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` in `.env` (Gmail app password works). See SETUP.md step 10.
- **Full medicine list (~94,000):** user downloads the CDCI Flat Files Package from nrces.in (has a CAPTCHA, the user must do it), unzips, then `npm run import-master -- "<folder>"`.
- **Selling to other shops:** `PLANS_ENABLED=true` in `.env` turns on the 7-day trial, paid plans and UPI payments (SETUP.md step 11). The default `false` means free and unlimited, for a shop running its own copy.
- **Make an admin later:** `npm run make-admin -- email@example.com`.
- **Going live:** SETUP.md steps 13–15 (`DEV_MODE=false`, a long random `SECRET`, https `BASE_URL`, Cloudflare Tunnel or a VPS).

## Rules

- Never commit or upload `.env` or the `data/` folder; they hold secrets and shop data. `.gitignore` already excludes them.
- Don't delete `data/` without asking: it is the database.
- Commands: `npm start`, `npm run dev` (auto-restart), `npm test`, `npm run seed-demo -- email`, `npm run make-admin -- email`, `npm run import-master -- folder`.

## Troubleshooting

- `npm install` fails on `xlsx`: the library downloads from cdn.sheetjs.com, so check internet/proxy access to that host.
- `Cannot find module 'node:sqlite'` or `No such built-in module`: Node is older than 22.13; upgrade.
- Server exits saying the SECRET is the default: `DEV_MODE=false` needs a real `SECRET` in `.env`.
- `EADDRINUSE`: port taken; change `PORT` as in step 5.
- Login code not shown: check `DEV_MODE=true` in `.env`, or read the code from the server's terminal output.
