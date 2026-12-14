import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, playerIdByToken, save } from '../src/repo';

function setup() {
  const db = openDb(':memory:');
  let clock = 0;
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(123),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; } };
}

async function login(app: any) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('вход и состояние', () => {
  it('без токена /api/state отвечает 401', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/state')).status).toBe(401);
  });

  it('после входа отдаёт состояние игрока', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.faction).toBe('crystal');
    expect(res.body.player.structures.storage).toBe(1);
  });

  it('первый вход без фракции отклоняется', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'new', name: 'Тест' });
    expect(res.status).toBe(400);
  });
});

describe('добыча', () => {
  it('пачка тапов возвращает добычу и пополняет хранилище', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    expect(res.body.drops.length).toBeGreaterThanOrEqual(10);
    expect(res.body.accepted).toBe(10);
    const total = Object.values(res.body.player.stock as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(10);
  });

  it('больше 20 тапов в секунду отклоняется', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 30 });
    expect(res.status).toBe(429);
  });

  it('ручные тапы продвигают принятый приказ', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, {
      ...state,
      commands: [
        { id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 5, progress: 0, rewardContribution: 5, rewardEnergy: 100, expiresAt: 1_000_000, accepted: true }
      ]
    });
    await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    tick(1000);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(res.status).toBe(200);
    const command = res.body.player.commands.find((c: { id: string }) => c.id === 'c1');
    // 40 тапов руды +1 разных цветов: красной руды +1 точно больше нуля, приказ считает только её.
    expect(command.progress).toBeGreaterThan(0);
  });

  it('тапы принимаются только целым числом', async () => {
    const { app } = setup();
    const token = await login(app);
    for (const taps of ['20', true, null, 1.5, 0, 41]) {
      const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps });
      expect(res.status, `taps=${JSON.stringify(taps)}`).toBe(400);
    }
    const ok = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(ok.status).toBe(200);
  });

  it('битый JSON даёт 400 и JSON-тело, а не HTML со стеком', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/api/mine')
      .set('Content-Type', 'application/json')
      .send('{ битый json');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body).toEqual({ error: 'bad request' });
    expect(res.text).not.toContain('at ');
  });

  it('после секунды ожидания лимит восстанавливается', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    tick(1000);
    const res = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(res.status).toBe(200);
  });
});
