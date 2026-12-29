import 'dotenv/config';
import { getDb, closeDb } from '../db/index.js';
import { seedDemoData } from '../services/demoDataService.js';

const db = getDb();
const result = seedDemoData(db);
console.log('Demo dataset seeded:', JSON.stringify(result));
closeDb();
