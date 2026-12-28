import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAdminApp } from '../server/app';
import { configFromEnv } from '../server/config';
import { openDb } from '../server/db';
import type { GameResponse, Upstream } from '../server/upstream';

const NOW = Date.UTC(2026, 0, 31, 12);
const DAY = 86_400_000;

const game: GameResponse = {
  serverTime: NOW,
  season: { state: 'active', startedAt: NOW - 10 * DAY, endedAt: null },
  ranking: [],
  factions: [],
  chipwars: [],
  constants: { factionNames: {}, quotaByLevel: {}, maxDrillLevel: 5 }
};

/** Поддельный upstream: приложению нужен только для цикла синхронизации. */
function stubUpstream(): Upstream {
  return {
    game: async () => game,
    snapshot: async () => ({ serverTime: NOW, since: null, total: 0, players: [] })
  };
}

/** Приложение дашборда под заданным окружением: пароль задаётся переменными ADMIN_*. */
function appWith(env: Record<string, string>) {
  const db = openDb(':memory:');
  return createAdminApp({ config: configFromEnv(env), db, upstream: stubUpstream(), now: () => NOW });
}

describe('сборка приложения дашборда', () => {
  it('без пароля отвечает 503 и на API, и на корень', async () => {
    const app = appWith({});
    expect((await request(app).get('/api/status')).status).toBe(503);
    // Корень — это собранная SPA: она тоже не должна отдаваться без пароля.
    expect((await request(app).get('/')).status).toBe(503);
  });

  it('без заголовка отвечает 401 на API и на корень', async () => {
    const app = appWith({ ADMIN_USER: 'admin', ADMIN_PASSWORD: 'pass' });
    expect((await request(app).get('/api/status')).status).toBe(401);
    expect((await request(app).get('/')).status).toBe(401);
  });

  it('с неверным паролем отвечает 401 и на API, и на корень', async () => {
    const app = appWith({ ADMIN_USER: 'admin', ADMIN_PASSWORD: 'pass' });
    expect((await request(app).get('/api/status').auth('admin', 'wrong')).status).toBe(401);
    expect((await request(app).get('/').auth('admin', 'wrong')).status).toBe(401);
  });

  it('с неверным логином отвечает 401', async () => {
    const app = appWith({ ADMIN_USER: 'admin', ADMIN_PASSWORD: 'pass' });
    expect((await request(app).get('/api/status').auth('root', 'pass')).status).toBe(401);
  });

  it('с верным паролем пускает к API', async () => {
    const app = appWith({ ADMIN_USER: 'admin', ADMIN_PASSWORD: 'pass' });
    const res = await request(app).get('/api/status').auth('admin', 'pass');
    expect(res.status).toBe(200);
    expect(res.body.sync.players).toBe(0);
  });

  it('неизвестный путь внутри /api отдаёт 404 в JSON, а не HTML', async () => {
    const app = appWith({ ADMIN_USER: 'admin', ADMIN_PASSWORD: 'pass' });
    const res = await request(app).get('/api/nope').auth('admin', 'pass');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
  });
});
