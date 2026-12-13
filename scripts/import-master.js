'use strict';
// Loads the official CDCI medicine list (flat files) into the medicine master.
// 1. Download "Common Drug Codes for India (Flat Files Package)" from https://www.nrces.in/services/national-releases
// 2. Unzip it into a folder.
// 3. npm run import-master -- "C:\path\to\unzipped-folder"
const path = require('path');
const master = require('../server/master');
const dir = process.argv[2];
if (!dir) { console.error('Usage: npm run import-master -- <folder with the unzipped CDCI .txt files>'); process.exit(1); }
try {
  const n = master.importCdci(path.resolve(dir), { log: console.log });
  console.log(`Done. The medicine list now has ${master.count().toLocaleString('en-IN')} entries (${n.toLocaleString('en-IN')} from CDCI).`);
} catch (e) { console.error('Import failed:', e.message); process.exit(1); }
