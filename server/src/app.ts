import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { getDb } from './db/index.js';
import { createApiRouter } from './routes/index.js';
import { GroqUnavailableError } from './services/groqService.js';
import { loadEnv } from './utils/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  loadEnv();
  const app = express();
  const db = getDb();

  app.use(cors());
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  app.use('/api', createApiRouter(db));

  // serve built frontend in production
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof GroqUnavailableError) {
      return res.status(503).json({ error: err.userMessage, code: err.code });
    }
    const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
    console.error('[ProdGuide error]', message);
    res.status(500).json({ error: message });
  });

  return app;
}
