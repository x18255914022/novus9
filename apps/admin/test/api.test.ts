import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiRouter } from '../server/api';
import { openDb, type Db } from '../server/db';
import { upsertPlayers, saveGameState, runSync } from '../server/ingest';
import type { AdminPlayerRow, GameResponse, Upstream } from '../server/upstream';
import { configFromEnv } from '../server/config';

const NOW = Date.UTC(2026, 0, 31, 12);
const DAY = 86_400_000;

function row(overrides: Partial<AdminPlayerRow> = {}): AdminPlayerRow {
  return {
    id: 'p1',
    name: 'Игрок',
    platform: 'tg',
    faction: 'crystal',
    createdAt: NOW - 40 * DAY,
    lastActiveAt: NOW,
    drill: 3,
    pendingDrill: 0,
    radar: 1,
    processorAuto: 1,
    processorSmelt: 1,
    storage: 1,
    reactor: 1,
    comm: 1,
    teleport: 1,
    totalMined: 1000,
    totalStock: 100,
    rareMined: 10,
    minedByLevel: { '1': 1000 },
    stockByLevel: { '1': 100 },
    processed: 300,
    deposited: 200,
    contribution: 50,
    dailyStreak: 3,
    dailyDay: Math.floor(NOW / DAY),
    dailyTaps: 120,
    dailyMined: 500,
    dailyProcessed: 40,
    dailyDeposited: 30,
    dailyCommands: 1,
    enhancerCount: 2,
    enhancerPower: 4,
    weapons: ['crystal-cutter'],
    logins30d: 5,
    ...overrides
  };
}

const game: GameResponse = {
  serverTime: NOW,
  season: { state: 'active', startedAt: NOW - 10 * DAY, endedAt: null },
  ranking: [{ faction: 'crystal', place: 1, score: 500, multiplier: 1.5 }],
  factions: [
    { id: 'crystal', pot: 100, seasonScore: 500, drill5Count: 2, scoreReachedAt: NOW },
    { id: 'vortex', pot: 50, seasonScore: 200, drill5Count: 1, scoreReachedAt: NOW },
    { id: 'shadow', pot: 0, seasonScore: 0, drill5Count: 0, scoreReachedAt: 0 }
  ],
  chipwars: [{ ranAt: NOW - DAY }],
  constants: { factionNames: { crystal: 'Империя Акретия', vortex: 'Федерация Беллато', shadow: 'Священный Альянс Кора' }, quotaByLevel: {}, maxDrillLevel: 5 }
};

/**
 * Приложение дашборда над заданным зеркалом и upstream.
 * onEnter зовётся, когда запрос дошёл до сервера и ушёл в роутер: тесту нужен
 * момент, когда второй запрос уже внутри приложения.
 */
function appWith(db: Db, upstream: Upstream, onEnter?: () => void) {
  const app = express();
  app.use(express.json());
  app.use((_req, _res, next) => {
    next();
    onEnter?.();
  });
  app.use('/api', createApiRouter({ db, config: configFromEnv({}), upstream, now: () => NOW }));
  return app;
}

/** Отложенный промис: тест сам решает, когда отпустить поддельный upstream. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((inner) => {
    resolve = () => inner();
  });
  return { promise, resolve };
}

/** Поддельный upstream без игроков: состояние игры отдаёт, снимок пустой. */
function idleUpstream(): Upstream {
  return {
    game: async () => game,
    snapshot: async () => ({ serverTime: NOW, since: null, total: 0, players: [] })
  };
}

/**
 * Поддельный upstream, считающий циклы синхронизации: один цикл — один вызов game().
 * Ответ удерживается до сигнала теста — цикл висит ровно столько, сколько нужно тесту,
 * поэтому порядок запросов не зависит от скорости машины.
 */
function countingUpstream(release: Promise<void>): { upstream: Upstream; cycles: () => number } {
  let cycles = 0;
  const upstream: Upstream = {
    game: async () => {
      cycles += 1;
      await release;
      return game;
    },
    snapshot: async () => ({ serverTime: NOW, since: null, total: 0, players: [] })
  };
  return { upstream, cycles: () => cycles };
}

function setup() {
  const db = openDb(':memory:');
  upsertPlayers(db, [row(), row({ id: 'p2', faction: 'vortex', name: 'Вихрь', contribution: 10 })], NOW);
  saveGameState(db, game, NOW);
  const upstream: Upstream = { game: async () => game, snapshot: async () => ({ serverTime: NOW, since: null, total: 2, players: [] }) };
  const app = appWith(db, upstream);
  return { app, db };
}

describe('API дашборда', () => {
  it('отдаёт статус с числом игроков', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/status');
    expect(res.status).toBe(200);
    expect(res.body.sync.players).toBe(0);
    expect(res.body.game.factions).toHaveLength(3);
  });

  it('отдаёт обзор с KPI и воронкой', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/overview?days=30');
    expect(res.status).toBe(200);
    expect(res.body.kpi.playersTotal).toBe(2);
    expect(res.body.factions).toHaveLength(3);
    expect(res.body.funnel.length).toBeGreaterThan(0);
  });

  it('фильтрует игроков по фракции', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players?factions=crystal');
    expect(res.body.total).toBe(1);
    expect(res.body.rows[0].faction).toBe('crystal');
  });

  it('отдаёт CSV выгрузки', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players.csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain('id;name;faction');
  });

  it('отдаёт карточку игрока', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players/p1');
    expect(res.status).toBe(200);
    expect(res.body.player.name).toBe('Игрок');
    expect(res.body.player.minedByLevel['1']).toBe(1000);
    expect(res.body.player.enhancerCount).toBe(2);
    expect(res.body.player.enhancerPower).toBe(4);
  });

  it('отдаёт детали фракции с топом по вкладу', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/factions/crystal');
    expect(res.status).toBe(200);
    expect(res.body.topPlayers.length).toBe(1);
    expect(res.body.topPlayers[0].id).toBe('p1');
  });

  it('перечисляет сегменты с размерами', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/segments');
    expect(res.status).toBe(200);
    expect(res.body.segments.length).toBeGreaterThan(0);
  });

  it('отдаёт 404 для неизвестного игрока', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('player not found');
  });

  it('отдаёт 404 для неизвестной фракции', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/factions/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('faction not found');
  });

  it('неизвестный путь внутри /api отдаёт 404 в JSON, а не HTML', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('клампит размер страницы до 500', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players?pageSize=1000');
    expect(res.body.pageSize).toBe(500);
    expect(res.body.page).toBe(1);
  });
});

describe('защита от параллельной синхронизации', () => {
  it('два параллельных обновления ждут текущий цикл, а не запускают второй', async () => {
    const db = openDb(':memory:');
    const gate = deferred();
    const counter = countingUpstream(gate.promise);
    const bothEntered = deferred();
    let seen = 0;
    const app = appWith(db, counter.upstream, () => {
      seen += 1;
      if (seen === 2) bothEntered.resolve();
    });

    // Запросы уходят параллельно, ответы не придут, пока тест не отпустит цикл.
    const responses = Promise.all([
      request(app).post('/api/refresh'),
      request(app).post('/api/refresh')
    ]);
    // Второй запрос уже внутри приложения и уже увидел занятый цикл — теперь можно отпускать.
    await bothEntered.promise;
    gate.resolve();

    const [first, second] = await responses;
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    // Поддельный upstream видел один цикл синхронизации, а не два.
    expect(counter.cycles()).toBe(1);
    expect(first.body.sync.lastSyncAt).toBe(NOW);
    expect(second.body.sync.lastSyncAt).toBe(NOW);
  });
});

describe('ручное обновление', () => {
  it('отвечает признаком полноты снимка', async () => {
    const db = openDb(':memory:');
    const res = await request(appWith(db, idleUpstream())).post('/api/refresh');
    expect(res.status).toBe(200);
    expect(res.body.full).toBe(true);
    expect(res.body.sync.lastSyncAt).toBe(NOW);
  });

  it('обновление, совпавшее с инкрементальным циклом, сообщает об инкрементальности', async () => {
    const db = openDb(':memory:');
    // Первый цикл наполняет зеркало: снимок полный.
    await runSync(db, idleUpstream(), NOW);
    // Планировщик запускает следующий цикл: полный снимок только что был — цикл инкрементальный.
    const gate = deferred();
    const counter = countingUpstream(gate.promise);
    const cycle = runSync(db, counter.upstream, NOW + 1000);
    // Ручное обновление приходит, пока цикл идёт, и ждёт его.
    const entered = deferred();
    const app = appWith(db, counter.upstream, () => entered.resolve());
    const manual = request(app).post('/api/refresh').then((response) => response);
    await entered.promise;
    gate.resolve();
    const [res] = await Promise.all([manual, cycle]);
    expect(res.status).toBe(200);
    // Запрошен был полный снимок, но закончило обновление инкрементальное — честно говорим именно это.
    expect(res.body.full).toBe(false);
  });
});

describe('полнота выгрузки CSV', () => {
  it('выгрузка отдаёт всех игроков, а не первые 500 строк', async () => {
    const db = openDb(':memory:');
    const players = Array.from({ length: 600 }, (_unused, index) => row({ id: `p${index}`, name: `Игрок ${index}` }));
    upsertPlayers(db, players, NOW);
    const res = await request(appWith(db, idleUpstream())).get('/api/players.csv');
    expect(res.status).toBe(200);
    const lines = res.text.trim().split('\n');
    // Строка заголовка плюс каждый игрок зеркала: пагинация списка к выгрузке не применяется.
    expect(lines.length).toBe(players.length + 1);
    expect(lines.length).toBeGreaterThan(500);
  });
});
