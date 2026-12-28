import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type RequestHandler } from 'express';
import { createApiRouter } from './api';
import { basicAuth } from './auth';
import type { AdminConfig } from './config';
import type { Db } from './db';
import type { Upstream } from './upstream';

export interface AdminAppDeps {
  config: AdminConfig;
  db: Db;
  upstream: Upstream;
  now: () => number;
}

/**
 * Сборка приложения дашборда: Basic на всех маршрутах, API и раздача собранной SPA.
 * Сервер здесь не поднимается — точкой входа служит index.ts, поэтому требование
 * «Basic на всех маршрутах» проверяется тестом, а не чтением кода.
 */
export function createAdminApp(deps: AdminAppDeps): Express {
  const { config, db, upstream, now } = deps;
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const auth = basicAuth(config.adminUser, config.adminPassword);

  /** Без пароля дашборд не открывается вовсе — это осознанное закрытие. */
  const guard: RequestHandler = (req, res, next) => {
    if (!config.adminPassword) {
      res.status(503).json({ error: 'admin password not configured' });
      return;
    }
    auth(req, res, next);
  };

  // Basic закрывает все маршруты, включая статику: без пароля дашборд не открывается вовсе.
  app.use(guard);
  app.use('/api', createApiRouter({ db, config, upstream, now }));

  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (_req, res) => {
      res.sendFile(join(dist, 'index.html'));
    });
  }

  return app;
}
