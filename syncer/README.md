# MediStock Windows syncer

Sends the stock file from your billing computer to MediStock by itself, so your store page stays current.

## One-time setup

1. In MediStock, open **Import file** and upload the same stock export once. Choose **"My full current stock"**. This saves how the columns map.
2. In MediStock, open **Syncer** and click **Create key**. Copy the key (it starts with `ms_`).
3. On the billing computer, install Node.js LTS from https://nodejs.org (Next, Next, Finish).
4. Copy this `syncer` folder to the billing computer, for example to `C:\MediStock-syncer`.
5. Copy `config.example.json` to `config.json` and fill it in:
   - `server`: your MediStock address, for example `https://medistock.example.in`
   - `token`: the key from step 2
   - `file`: the full path of the stock file your billing software exports (use `\\` between folders)
   - `publish`: `true` to publish the weekly list automatically after each send
   - `every`: how often to check the file, in minutes
6. Double-click `start-syncer.bat`. Keep the window open (minimise it).

To start it when Windows starts: press Win+R, type `shell:startup`, and put a shortcut to `start-syncer.bat` in that folder.

## Test once

```
node syncer.js --once
```

## Notes

- The file is only sent when it changes.
- Keep the key private. If it leaks, delete it in MediStock › Syncer and create a new one.
- The syncer needs the Pro plan, the free trial, or the syncer add-on.
