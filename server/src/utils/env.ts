import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Load .env from common locations (root of the workspace or the server package)
 * regardless of which directory npm invoked the process from.
 * Existing process.env values always take precedence (dotenv default).
 */
export function loadEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../../.env'), // server/src or server/dist -> root .env
    path.resolve(__dirname, '../.env'),    // server/dist -> server/.env
    path.resolve(__dirname, '../../../.env'), // server/src -> server/.env
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) dotenv.config({ path: file });
  }
}
