# Security

MediStock stores pharmacy stock, bills and customer details, so we take security problems seriously.

## Reporting a problem

Please **don't open a public issue**. Use GitHub's private reporting instead: the **Security** tab of this repository › **Report a vulnerability**. Include what you found, how to reproduce it and what an attacker could do.

You should get a reply within 7 days. Once a fix is released we'll credit you if you'd like.

## Supported versions

Only the latest release gets security fixes. Update with `git pull`, `npm install`, then restart.

## If you run MediStock

- Set `DEV_MODE=false` and a long random `SECRET` before real users log in (MediStock refuses to start with the default secret in that mode).
- Serve it over HTTPS and set `TRUST_PROXY=true` behind a proxy or tunnel.
- Never commit `.env` or the `data/` folder.
- Keep backups of `data/` somewhere other than the server.

Design and security notes for reviewers: [docs/AUDIT.md](docs/AUDIT.md).
