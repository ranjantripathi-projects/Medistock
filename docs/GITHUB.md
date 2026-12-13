# Publishing MediStock on GitHub as a public project

These steps put MediStock on GitHub so that anybody can find it, download it and use it for free under the MIT licence.

GitHub stores and shares the code. It does **not** run MediStock for shops: each shop downloads it and runs it on its own computer (SETUP.md), or you host it for them (SETUP.md steps 13–15).

## Before you start: two quick edits

1. **Your name in the licence.** Open `LICENSE` and change `MediStock contributors` to your name or your business name, for example `Copyright (c) 2026 Your Name`.
2. **Check the name.** Search GitHub and the web for "MediStock". Other products use similar names. If you want a name that's only yours, change it now (it appears in `README.md`, `.env.example` `APP_NAME`, `package.json` and the logo text). The app's display name can always be changed later with `APP_NAME` in `.env`.

## What goes on GitHub, and what never does

| Uploaded | Never uploaded (blocked by `.gitignore`) |
|---|---|
| All code: `server/`, `public/`, `scripts/`, `syncer/`, `tests/` | `.env`: your secret key, email password, API key |
| Docs and screenshots: `README.md`, `SETUP.md`, `docs/`, `CLAUDE.md` … | `data/`: the database and shop documents |
| Project files: `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, `.github/` | `node_modules/`: libraries (re-created by `npm install`) |
| `package.json`, `package-lock.json`, `.env.example`, `setup.bat`, `setup.sh` | `syncer/config.json`: a shop's syncer key |

The code has been checked: no passwords, API keys or personal details are in it.

---

## Step 1: Create a GitHub account

Go to https://github.com and sign up (free). Pick a username you're happy to show publicly; it becomes part of the project's address: `github.com/USERNAME/medistock`.

## Step 2: Upload the code

### Easiest: GitHub Desktop (no commands)

1. Install **GitHub Desktop** from https://desktop.github.com and sign in.
2. Unzip `medistock.zip` (for example to `C:\medistock`). It already holds the project's history.
3. Make the two edits in "Before you start". GitHub Desktop will show them as changes; type `Set licence holder` in the Summary box and click **Commit to main**.
4. **File › Add local repository** › choose the `medistock` folder (if you didn't already in step 3).
5. Click **Publish repository**. Name: `medistock`. Description: `Free pharmacy stock, billing and store page software for Indian medical stores`. **Untick "Keep this code private".** Click **Publish repository**.

### Or with commands

1. Install Git from https://git-scm.com. Then, once:
   ```
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```
   (GitHub shows this email on your commits. To keep your real one hidden, use the "noreply" address from GitHub › Settings › Emails.)
2. On GitHub: **+ › New repository**. Name `medistock`, choose **Public**, and **don't** tick README, .gitignore or licence (the project has them). Click **Create repository**.
3. In the unzipped folder:
   ```
   cd C:\medistock
   git add -A
   git commit -m "Set licence holder"
   git remote add origin https://github.com/USERNAME/medistock.git
   git push -u origin main
   ```

## Step 3: Check it worked

1. Open `https://github.com/USERNAME/medistock`. You should see the README with screenshots below the file list.
2. Make sure there is **no** `.env` file and **no** `data` folder in the list.
3. Click the **Actions** tab. A "Tests" run starts on its own; after a minute or two it should show a green tick. (If GitHub asks, click **I understand my workflows, go ahead and enable them**.)

## Step 4: Make the project page look good

On the repository page:

1. **About** (the gear ⚙ on the right): add the description and these **Topics**: `pharmacy`, `inventory-management`, `billing`, `pos`, `india`, `gst`, `nodejs`, `sqlite`, `open-source`. Topics help people find the project.
2. **Settings › General › Features:** keep **Issues** on so people can report bugs. Turn on **Discussions** if you want a place for questions.
3. **Settings › General › Social preview:** upload `docs/screenshots/dashboard.png`. This picture appears when the link is shared on WhatsApp or social media.
4. **Settings › Code security › Private vulnerability reporting:** turn it **on** (SECURITY.md tells people to use it).
5. **Settings › Code security › Dependabot alerts:** turn on, so GitHub warns you if a library needs a security update.

## Step 5: Publish the first release (the download people will use)

1. On the repository page, click **Releases › Create a new release** (or **Draft a new release**).
2. **Choose a tag:** type `v1.0.0` and click **Create new tag**.
3. **Title:** `MediStock 1.0.0`.
4. **Description:** paste the 1.0.0 section from `CHANGELOG.md`, and add:
   > **How to install:** download **Source code (zip)** below, unzip it, then on Windows double-click `setup.bat` (Mac/Linux: `bash setup.sh`). You need Node.js 22 LTS from nodejs.org. Full guide: SETUP.md.
5. Click **Publish release**. GitHub adds the **Source code (zip)** download by itself.

The README's "Download" link points to this Releases page.

---

## Running the project from now on

- **People report bugs:** they appear under **Issues**. Reply, label them, and close them when fixed.
- **Someone sends a change (pull request):** the tests run on it automatically. Read the change, try it if needed, then **Merge**. Only merge code you understand; anyone can send a pull request.
- **You make changes:** commit and push (GitHub Desktop: **Commit to main**, then **Push origin**). Or ask Claude Code: "commit my changes and push to GitHub".
- **New version:** add a section to `CHANGELOG.md`, change `version` in `package.json`, push, then create a new release (`v1.1.0`, and so on).
- **Your own paid service:** your server's settings stay in its own `.env` (`PLANS_ENABLED=true`, your UPI ID, prices), never on GitHub. The public code is the same for everyone.

## If something secret was uploaded by mistake

Delete it from GitHub, then **change every value in it** (new `SECRET`, new email app password, new Anthropic API key). Deleting is not enough on a public project: the old copy stays in the history and may already have been copied.
