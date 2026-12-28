import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { TAP_RATE_LIMIT, mulberry32 } from '@novus/shared';
import express from 'express';
import { createApp, type AppContext } from './app';
import { configFromEnv } from './config';
import { createCompetitionService } from './game/competition-service';
import { createPlayerService } from './game/player-service';
import { consoleLogger } from './observability/logger';
import { createDb } from './persistence/db/client';
import { createDrizzleCompetitionStore } from './persistence/drizzle-competition-store';
import { createDrizzlePlayerStore } from './persistence/drizzle-player-store';
import { createDrizzleSessionStore } from './persistence/drizzle-session-store';
import { createTokenBucketRateLimiter, WindowRateLimiter } from './persistence/rate-limiter';
import { runSeasonTick } from './seasonTick';
import { createHub } from './ws';

async function boot(): Promise<void> {
  const config = configFromEnv(process.env);
  const client = await createDb(config.databaseUrl, { poolSize: config.dbPoolSize });
  const players = createDrizzlePlayerStore(client.db);
  const sessions = createDrizzleSessionStore(client.db);
  const competition = createCompetitionService(createDrizzleCompetitionStore(client.db));
  const rng = mulberry32(Date.now());
  const newId = () => randomUUID();
  const limiter = createTokenBucketRateLimiter(TAP_RATE_LIMIT);
  const authLimiter = new WindowRateLimiter(20, 60_000);

  const ctx: AppContext = {
    playerService: createPlayerService({ store: players, limiter, competition, rng, newId }),
    competition,
    players,
    sessions,
    config,
    now: () => Date.now(),
    rng,
    newId,
    limiter,
    authLimiter,
    hub: { broadcast() {}, add() {} },
    logger: consoleLogger
  };

  if (ctx.config.allowDevAuth) {
    ctx.logger.warn('вход разработчика включён: вход без подписи платформы разрешён (ALLOW_DEV_AUTH=1, NODE_ENV не production)');
  }

  const app = createApp(ctx);
  const port = config.port;

  // Собранный клиент лежит рядом с сервером: игра и API отдаются с одного origin, поэтому
  // мини-приложению не нужны ни CORS, ни абсолютный адрес API. Путь считается от файла,
  // а не от рабочего каталога: сервер можно запускать откуда угодно.
  const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(dist)) app.use(express.static(dist));

  const server = createServer(app);
  const hub = createHub(server);
  ctx.hub = hub;
  await competition.start(Date.now());
  const tickTimer = setInterval(() => {
    void runSeasonTick(competition, Date.now(), (message) => hub.broadcast(message), (error) => {
      ctx.logger.error('chip war tick failed', { error: error instanceof Error ? error.message : String(error) });
    });
  }, 30_000);

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(tickTimer);
    ctx.logger.info(`получен ${signal}, остановка сервера`);
    server.close(() => {
      void client.close().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  server.listen(port, () => ctx.logger.info(`novus server on :${port}`));
}

boot().catch((error) => {
  console.error('не удалось запустить сервер:', error instanceof Error ? error.message : error);
  process.exit(1);
});
