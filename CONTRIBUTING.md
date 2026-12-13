# Contributing to MediStock

Thank you for helping. Shop owners, pharmacists and developers are all welcome.

## Report a bug or ask for a feature

Open an [issue](../../issues/new/choose) and pick **Bug report** or **Feature request**. For bugs, say what you did, what you expected and what happened, and add a screenshot if you can. **Never post real patient names, mobile numbers, your `.env` file or API keys.**

Found a security problem? Don't open a public issue; see [SECURITY.md](SECURITY.md).

## Send a change (pull request)

1. Fork the repository and create a branch: `git checkout -b fix-expiry-report`.
2. Set up: `npm install`, then `npm run seed-demo -- demo@example.com` and `npm run dev` (restarts on every save). Open http://localhost:3000.
3. Make your change. Keep to the existing style:
   - Node.js 22, CommonJS, no build step and no front-end framework.
   - Plain, short words in the interface; shop owners are busy, not technical.
   - New database changes go in a new migration in `server/db.js` (never edit an old one).
   - No new dependency unless it's really needed.
4. Add or update a test in `tests/` and run `npm test`. All tests must pass.
5. Open a pull request and fill in the template.

## Good first contributions

- Translations: more Hindi strings, or a new language, in `server/i18n.js`.
- Column mappings for another billing software's stock export (`server/importer.js`).
- Better screens on small phones.

By contributing you agree your work is released under the [MIT licence](LICENSE).
