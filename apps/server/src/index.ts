import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAP_RATE_LIMIT, mulberry32 } from '@novus/shared';
import express from 'express';
import { createApp, type AppContext } from './app';
import { configFromEnv } from './config';
import { openDb } from './db';
import { TokenBucket } from './limiter';
import { runChipWar, start as startSeason } from './season';
import { createHub } from './ws';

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

// Собранный клиент лежит рядом с сервером: игра и API отдаются с одного origin, поэтому
// мини-приложению не нужны ни CORS, ни абсолютный адрес API. Путь считается от файла,
// а не от рабочего каталога: сервер можно запускать откуда угодно.
const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
if (existsSync(dist)) app.use(express.static(dist));

const server = createServer(app);
const hub = createHub(server);
ctx.hub = hub;
startSeason(ctx.db, Date.now());
setInterval(() => {
  // Ошибка тика не должна ронять сервер: следующий тик повторит попытку.
  try {
    const result = runChipWar(ctx.db, Date.now());
    if (result.ran) hub.broadcast({ type: 'chipwar', ranking: result.ranking });
  } catch (error) {
    console.error('chip war tick failed:', error);
  }
}, 30_000);
server.listen(port, () => console.log(`novus server on :${port}`));
