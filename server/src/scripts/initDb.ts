import 'dotenv/config';
import { getDb, closeDb } from '../db/index.js';
import { DEFAULT_SETTINGS } from '../services/settingsService.js';

const db = getDb();
const stmt = db.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)`);
const tx = db.transaction(() => {
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) stmt.run(k, String(v));
});
tx();
console.log('ProdGuide database initialized.');
closeDb();
