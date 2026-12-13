# Get MediStock running with Claude (no coding needed)

Claude Code can install and start MediStock on your computer for you. The folder includes `CLAUDE.md`, which tells Claude exactly what to do.

## Option 1: let Claude do it

1. **Unzip** `medistock.zip`, for example to `C:\medistock` (Windows) or your home folder (Mac).
2. **Install Claude Code.** Use the Claude desktop app (open the **Code** tab), or install it in a terminal:
   - Windows (PowerShell): `irm https://claude.ai/install.ps1 | iex`
   - Mac / Linux: `curl -fsSL https://claude.ai/install.sh | bash`
3. **Open the MediStock folder in Claude Code.**
   - Desktop app: Code tab › choose the `medistock` folder.
   - Terminal: `cd C:\medistock` then `claude`.
4. **Paste this message:**

   > Set up and run MediStock on my computer following CLAUDE.md. My email is ____. Install anything missing, run the tests, start the server and open it in my browser.

5. Claude will ask permission before running commands. Click **Allow** each time (or "always allow" for this folder).
6. When it says MediStock is running, your browser opens at **http://localhost:3000**. Click **Log in**, type `demo@example.com` to try the demo store, or your own email for your real store and the Admin menu. The 6-digit code fills in by itself.

## Option 2: do it yourself in one click

1. Install **Node.js LTS** from https://nodejs.org (default options).
2. Unzip `medistock.zip`.
3. **Windows:** double-click `setup.bat` and type your email when asked.
   **Mac / Linux:** open Terminal in the folder and run `bash setup.sh you@example.com`.
4. Wait until it says `MediStock is running: http://localhost:3000`, then open that address in Chrome.

Keep the black terminal window open while you use MediStock; closing it stops the app. Next time, start it with `npm start` in the folder (or double-click `setup.bat` again; it skips what's already done).

## Useful things to ask Claude later

- "Turn on AI bill scanning." (You'll paste your Anthropic API key into `.env` yourself.)
- "Set up Gmail so login codes are emailed."
- "Load the CDCI medicine list from C:\cdci."
- "Make my partner@example.com an admin."
- "Help me put MediStock online with Cloudflare Tunnel."
- "Back up my data folder."
