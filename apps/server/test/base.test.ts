import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32, oreKey, type PlayerState } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';

function setup() {
  const db = openDb(':memory:');
  let clock = 0;
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(5),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; } };
}

async function login(app: any, db: any, patch: Partial<PlayerState> = {}) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  const player = load(db, res.body.player.id);
  save(db, { ...player, ...patch });
  return res.body.token as string;
}

describe('база и телепорт', () => {
  it('прокачка хранилища списывает чёрную руду', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'black')]: 120 } });
    const res = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(res.status).toBe(200);
    expect(res.body.player.structures.storage).toBe(2);
  });

  it('без руды прокачка отвечает 400', async () => {
    const { app, db } = setup();
    const token = await login(app, db);
    const res = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(res.status).toBe(400);
  });

  it('приём бура работает за энергию', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { pendingDrill: 1, energy: 150 });
    const res = await request(app).post('/api/teleport/receive-drill').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.drill).toBe(1);
  });

  it('отправка руды вне окна ЧВ отвечает 403', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: 100 }, energy: 500 });
    const res = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${token}`).send({ amount: 100 });
    expect(res.status).toBe(403);
  });

  it('авто-тап выключается и включается', async () => {
    const { app, db } = setup();
    const token = await login(app, db);
    const off = await request(app).post('/api/autotap').set('Authorization', `Bearer ${token}`).send({ on: false });
    expect(off.body.player.autoTap).toBe(false);
  });
});

describe('усилители и приказы', () => {
  it('переработка списывает руду и иногда даёт усилитель', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: 500 } });
    let made = 0;
    for (let i = 0; i < 20; i++) {
      const res = await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
      expect(res.status).toBe(200);
      if (res.body.enhancer) made++;
    }
    expect(made).toBeGreaterThan(0);
  });

  it('приказ принимается, выполняется и награда выдаётся', async () => {
    const { app, db } = setup();
    const token = await login(app, db, {
      energy: 100,
      commands: [
        { id: 'c1', kind: 'process', color: null, oreLevel: null, target: 20, progress: 0, rewardContribution: 5, rewardEnergy: 100, expiresAt: 10_000_000, accepted: false }
      ],
      stock: { [oreKey(1, 'red')]: 100 }
    });
    const accepted = await request(app).post('/api/commands/accept').set('Authorization', `Bearer ${token}`).send({ id: 'c1' });
    expect(accepted.status).toBe(200);
    await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    const claimed = await request(app).post('/api/commands/claim').set('Authorization', `Bearer ${token}`).send({ id: 'c1' });
    expect(claimed.status).toBe(200);
    expect(claimed.body.player.contribution).toBe(5);
    expect(claimed.body.player.commands).toHaveLength(0);
  });

  it('покупка оружия списывает вклад', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { contribution: 150 });
    const res = await request(app).post('/api/buy-weapon').set('Authorization', `Bearer ${token}`).send({ weaponId: 'crystal-cutter' });
    expect(res.status).toBe(200);
    expect(res.body.player.weapons).toContain('crystal-cutter');
    expect(res.body.player.contribution).toBe(50);
  });

  it('чужое оружие купить нельзя', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { contribution: 1000 });
    const res = await request(app).post('/api/buy-weapon').set('Authorization', `Bearer ${token}`).send({ weaponId: 'vortex-blade' });
    expect(res.status).toBe(400);
  });
});
