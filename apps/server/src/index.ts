import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TAP_RATE_LIMIT, mulberry32 } from '@novus/shared';
import { createApp, type AppContext } from './app';
import { configFromEnv } from './config';
import { openDb } from './db';
import { TokenBucket } from './limiter';

const dbPath = process.env.DB_PATH ?? 'data/novus.sqlite';
mkdirSync(dirname(dbPath), { recursive: true });

const ctx: AppContext = {
  db: openDb(dbPath),
  config: configFromEnv(process.env),
  rng: mulberry32(Date.now()),
  now: () => Date.now(),
  hub: { broadcast() {}, add() {} },
  limiter: new TokenBucket(TAP_RATE_LIMIT)
};

const app = createApp(ctx);
const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`novus server on :${port}`));
