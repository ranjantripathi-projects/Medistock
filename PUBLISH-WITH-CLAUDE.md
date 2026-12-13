# Publish MediStock to GitHub with Claude

This file has two parts: **Part A** is for you (the owner), **Part B** is the exact procedure for Claude Code.

---

## Part A: for you

1. **Unzip** `medistock.zip` (for example to `C:\medistock`).
2. **Install** (one time):
   - Node.js 22 LTS: https://nodejs.org
   - Git: https://git-scm.com
   - GitHub CLI: https://cli.github.com (Windows: `winget install GitHub.cli`, Mac: `brew install gh`)
   - Claude Code: the Claude desktop app's **Code** tab, or `irm https://claude.ai/install.ps1 | iex` in PowerShell
3. Have a **GitHub account** (free, https://github.com).
4. **Open the `medistock` folder in Claude Code** and paste:

   > Publish this project to my GitHub as a public open-source project, following PUBLISH-WITH-CLAUDE.md Part B exactly. Licence holder name: ____. Repository name: medistock.

5. Claude will ask permission before each command: click **Allow**. When it runs `gh auth login`, a browser opens: sign in to GitHub and approve. Claude never needs your password.
6. At the end Claude gives you the project link. Then do the one thing Claude can't: **Settings › General › Social preview › Upload** `docs/screenshots/dashboard.png`.

---

## Part B: procedure for Claude Code

You are publishing this repository as a **public** project under the MIT licence. Work from the repository root. Explain each step to the owner in one plain sentence (they aren't a programmer). Stop and report if any step fails; never work around a failed safety check.

### Rules

- Never publish `.env`, `data/`, `node_modules/`, `syncer/config.json` or any secret. `.gitignore` excludes them; the check in step 3 confirms it.
- Never print, read aloud or commit the contents of `.env`.
- Don't rewrite or force-push existing history.
- Don't ask the owner to paste a password or token into the chat; GitHub sign-in happens in the browser via `gh auth login`.
- Ask before anything not listed here.

### 1. Check the tools

```
node -v
git --version
gh --version
```

Node must be 22.13+. If a tool is missing, tell the owner which to install (links in Part A) and wait.

### 2. Sign in to GitHub

```
gh auth status
```

If not signed in: `gh auth login --hostname github.com --git-protocol https --web` (the owner approves in the browser). Then get the account name:

```
gh api user --jq .login
```

### 3. Set the commit identity and licence holder

Use the owner's GitHub "noreply" email so their real email stays private:

```
gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"'
git config user.name "<licence holder name from the owner>"
git config user.email "<the noreply address printed above>"
```

(Repository-local config only; don't change their global settings.)

Edit `LICENSE`: replace `MediStock contributors` with the licence holder name the owner gave. If they gave none, ask; if they say keep it, leave it.

### 4. Safety check

```
npm install
npm run check-publish
```

It must end with **"safe to publish"**. Warnings about the licence or email you already handled can be ignored; any **PROBLEM** line means stop and tell the owner. Also run `git status` and confirm `.env` and `data/` are not listed as files to add.

### 5. Commit

```
git add -A
git status
git commit -m "Set licence holder and prepare release"
```

(Skip the commit if there is nothing to commit.) The branch must be `main`: `git branch --show-current`. If it isn't, `git branch -m main`.

### 6. Create the public repository and push

If the name is free (`gh repo view <login>/medistock` fails):

```
gh repo create medistock --public --source . --remote origin --push --description "Free, open-source pharmacy stock, billing and store page software for Indian medical stores"
```

If the repository already exists, **stop and ask the owner** whether to use it (then `git remote add origin https://github.com/<login>/medistock.git` and `git push -u origin main`) or pick another name. Never push over existing work.

### 7. Repository settings

```
gh repo edit --enable-issues --enable-discussions --add-topic pharmacy,inventory-management,billing,pos,india,gst,nodejs,sqlite,medical-store
gh api -X PUT repos/<login>/medistock/private-vulnerability-reporting
gh api -X PUT repos/<login>/medistock/vulnerability-alerts
gh api -X PUT repos/<login>/medistock/automated-security-fixes
```

If one of the `gh api` calls fails, note it for the final report (the owner can switch it on under **Settings › Code security**) and continue.

### 8. Check the automatic tests on GitHub

```
gh run list --limit 3
gh run watch $(gh run list --limit 1 --json databaseId --jq '.[0].databaseId') --exit-status
```

(On Windows PowerShell, first run `gh run list --limit 1`, then `gh run watch <id> --exit-status` with the ID shown.)

Wait for the "Tests" run to finish. It must succeed. If GitHub says workflows are disabled, tell the owner to open the **Actions** tab and enable them, then re-check. If it fails, show the failing step (`gh run view --log-failed`) and stop.

### 9. Publish release v1.0.0

```
gh release create v1.0.0 --title "MediStock 1.0.0" --notes-file docs/releases/v1.0.0.md --latest
```

### 10. Final check and report

```
gh repo view --web
gh release view v1.0.0
```

Open https://github.com/<login>/medistock in the browser for the owner. Check on the page (or with `gh api repos/<login>/medistock/contents --jq '.[].name'`) that `.env` and `data` are **not** in the file list.

Tell the owner, in plain words:
- the project link and the release link;
- the tests passed on GitHub;
- which settings were switched on, and any that failed (with where to switch them on by hand);
- the one manual step left: **Settings › General › Social preview** › upload `docs/screenshots/dashboard.png`;
- people can now download it from the Releases page and run `setup.bat`.

### Later updates

When the owner asks to publish changes: run `npm run check-publish`, commit with a clear message, `git push`, then confirm the Tests run passes. For a new version: add a section to `CHANGELOG.md`, bump `version` in `package.json`, write `docs/releases/vX.Y.Z.md`, push, and `gh release create vX.Y.Z --title "MediStock X.Y.Z" --notes-file docs/releases/vX.Y.Z.md`.
