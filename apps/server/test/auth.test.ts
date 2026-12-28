import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32, type FactionId } from '@novus/shared';
import { authenticate, verifyTelegram, verifyVk, type AuthDeps } from '../src/auth';
import { configFromEnv, SESSION_TTL_MS, type ServerConfig } from '../src/config';
import { createCompetitionService } from '../src/game/competition-service';
import { createPlayerService } from '../src/game/player-service';
import { MemoryBackend } from '../src/persistence/memory-backend';
import { createMemoryCompetitionStore } from '../src/persistence/memory-competition-store';
import { createMemoryPlayerStore } from '../src/persistence/memory-player-store';
import { createMemorySessionStore } from '../src/persistence/memory-session-store';
import { createTokenBucketRateLimiter } from '../src/persistence/rate-limiter';
import { hashSessionToken } from '../src/persistence/session-store';
import { buildTestApp } from './helpers/app';

const config: ServerConfig = {
  tgBotToken: 'bot-token',
  vkAppSecret: 'vk-secret',
  desantSecret: 'desant',
  secondGameUrl: '',
  allowDevAuth: true,
  databaseUrl: 'postgres://test/novus',
  dbPoolSize: 15,
  port: 3000,
  trustProxy: 0,
  logLevel: 'info'
};
/** Момент запуска в параметрах тестов (auth_date = vk_ts = 1700000000 с). */
const NOW = 1_700_000_000_000;

function setup(overrides: Partial<ServerConfig> = {}) {
  const backend = new MemoryBackend();
  const players = createMemoryPlayerStore(backend);
  const sessions = createMemorySessionStore(backend);
  const limiter = createTokenBucketRateLimiter(20);
  const competition = createCompetitionService(createMemoryCompetitionStore(backend));
  const playerService = createPlayerService({ store: players, limiter, competition, rng: mulberry32(1), newId: () => randomUUID() });
  const deps: AuthDeps = {
    config: { ...config, ...overrides },
    players,
    sessions,
    playerService,
    newId: () => randomUUID()
  };
  return { backend, players, sessions, deps, config: deps.config };
}

function telegramInitData(botToken: string, user: object, authDate = 1700000000): string {
  const fields = new URLSearchParams({ auth_date: String(authDate), query_id: 'q1', user: JSON.stringify(user) });
  const dataCheck = [...fields.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheck).digest('hex');
  fields.set('hash', hash);
  return fields.toString();
}

describe('telegram', () => {
  it('принимает корректную подпись', () => {
    const initData = telegramInitData(config.tgBotToken, { id: 42, first_name: 'Иван', last_name: 'Петров' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW)).toEqual({ id: '42', name: 'Иван Петров' });
  });

  it('отклоняет чужую подпись', () => {
    const initData = telegramInitData('other-token', { id: 42, first_name: 'Иван' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW)).toBeNull();
  });

  it('отклоняет устаревшие параметры запуска', () => {
    const initData = telegramInitData(config.tgBotToken, { id: 42, first_name: 'Иван' });
    expect(verifyTelegram(initData, config.tgBotToken, NOW + 25 * 3600 * 1000)).toBeNull();
  });
});

describe('vk', () => {
  it('принимает корректную подпись', () => {
    const params = new URLSearchParams({ vk_app_id: '51800000', vk_is_app_user: '1', vk_language: 'ru', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const sign = createHmac('sha256', config.vkAppSecret).update(query).digest('base64url');
    params.set('sign', sign);
    expect(verifyVk(params, config.vkAppSecret, NOW)).toEqual({ id: '777', name: 'Игрок 777' });
  });

  it('берёт ник из подписанных vk_first_name и vk_last_name', () => {
    const params = new URLSearchParams({
      vk_app_id: '51800000',
      vk_first_name: 'Иван',
      vk_last_name: 'Петров',
      vk_user_id: '777',
      vk_ts: '1700000000'
    });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)).toEqual({ id: '777', name: 'Иван Петров' });
  });

  it('без имени в параметрах остаётся «Игрок <id>»', () => {
    const params = new URLSearchParams({ vk_app_id: '1', vk_first_name: ' ', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)?.name).toBe('Игрок 777');
  });

  it('отклоняет подпись с чужим секретом', () => {
    const params = new URLSearchParams({ vk_app_id: '1', vk_user_id: '5' });
    params.set('sign', createHmac('sha256', 'wrong').update('vk_app_id=1&vk_user_id=5').digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW)).toBeNull();
  });

  it('отклоняет устаревшие параметры запуска', () => {
    const params = new URLSearchParams({ vk_app_id: '51800000', vk_user_id: '777', vk_ts: '1700000000' });
    const query = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    params.set('sign', createHmac('sha256', config.vkAppSecret).update(query).digest('base64url'));
    expect(verifyVk(params, config.vkAppSecret, NOW + 25 * 3600 * 1000)).toBeNull();
  });
});

describe('вход', () => {
  it('создаёт игрока при первом входе и выдаёт токен', async () => {
    const { deps } = setup();
    const first = await authenticate(deps, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0);
    expect(first.isNew).toBe(true);
    expect(first.state.faction).toBe('crystal');
    const second = await authenticate(deps, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'vortex' }, 0);
    expect(second.isNew).toBe(false);
    expect(second.state.id).toBe(first.state.id);
    expect(second.state.faction).toBe('crystal');
  });

  it('хранит только sha256 токена и не принимает сырой токен', async () => {
    const { deps, backend } = setup();
    const first = await authenticate(deps, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0);
    const hash = hashSessionToken(first.token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(first.token);
    expect(backend.sessions.has(first.token)).toBe(false);
    expect(backend.sessions.has(hash)).toBe(true);
    expect(await deps.sessions.findPlayerId(hash, 0)).toBe(first.state.id);
    expect(await deps.sessions.findPlayerId(first.token, 0)).toBeNull();
  });

  it('истёкшая сессия отклоняется, а новая чистит старые', async () => {
    const { deps, backend } = setup();
    const payload = { platform: 'dev' as const, devUid: 'dev-1', name: 'Разраб', faction: 'crystal' as FactionId };
    const first = await authenticate(deps, payload, 0);
    const oldHash = hashSessionToken(first.token);
    expect(await deps.sessions.findPlayerId(oldHash, SESSION_TTL_MS)).toBe(first.state.id);
    expect(await deps.sessions.findPlayerId(oldHash, SESSION_TTL_MS + 1)).toBeNull();
    const second = await authenticate(deps, payload, SESSION_TTL_MS + 1);
    expect(backend.sessions.has(oldHash)).toBe(false);
    expect(backend.sessions.has(hashSessionToken(second.token))).toBe(true);
    expect(backend.sessions.size).toBe(1);
  });

  it('при выключенном входе разработчика вход отклоняется', async () => {
    const { deps } = setup({ allowDevAuth: false });
    await expect(
      authenticate(deps, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0)
    ).rejects.toThrow('unauthorized');
  });

  it('неизвестная фракция отклоняется', async () => {
    const { deps } = setup();
    await expect(
      authenticate(deps, { platform: 'dev', devUid: 'dev-2', name: 'Разраб', faction: 'hacked' as unknown as FactionId }, 0)
    ).rejects.toThrow('invalid faction');
  });

  it('в production dev-auth запрещён даже при ALLOW_DEV_AUTH=1', async () => {
    const prodConfig = configFromEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://novus:novus@localhost:5432/novus',
      TG_BOT_TOKEN: 'bot-token',
      ALLOW_DEV_AUTH: '1'
    } as NodeJS.ProcessEnv);
    expect(prodConfig.allowDevAuth).toBe(false);
    const { deps } = setup(prodConfig);
    await expect(
      authenticate(deps, { platform: 'dev', devUid: 'dev-1', name: 'Разраб', faction: 'crystal' }, 0)
    ).rejects.toThrow('unauthorized');
  });
});

describe('HTTP /api/auth', () => {
  it('битые тела возвращают 400, а не 500', async () => {
    const t = buildTestApp();
    const bodies: unknown[] = [
      { platform: 'tg', initData: [] },
      { platform: 'vk', vkParams: [] },
      { platform: 'dev', devUid: 'x', name: 5, faction: 'crystal' },
      { platform: 'dev', devUid: 'x'.repeat(129), faction: 'crystal' },
      { platform: 'dev', devUid: 5, faction: 'crystal' },
      { platform: 'dev', devUid: 'x', faction: 42 },
      { platform: 'nope' },
      []
    ];
    for (const body of bodies) {
      const res = await request(t.app).post('/api/auth').send(body as object);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body).toEqual({ error: 'bad request' });
    }
  });

  it('имя обрезается до 64 символов', async () => {
    const t = buildTestApp();
    const res = await request(t.app)
      .post('/api/auth')
      .send({ platform: 'dev', devUid: 'long-name', name: 'И'.repeat(100), faction: 'crystal' });
    expect(res.status).toBe(200);
    expect(res.body.player.name).toHaveLength(64);
  });

  it('лимит 20 запросов в минуту на IP', async () => {
    const t = buildTestApp();
    const bad = { platform: 'nope' };
    for (let i = 0; i < 20; i++) {
      const res = await request(t.app).post('/api/auth').send(bad);
      expect(res.status, `запрос ${i + 1}`).toBe(400);
    }
    const limited = await request(t.app).post('/api/auth').send(bad);
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({ error: 'rate limit' });
    t.tick(60_000);
    const afterWindow = await request(t.app).post('/api/auth').send(bad);
    expect(afterWindow.status).toBe(400);
  });
});
