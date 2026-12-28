import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { oreKey } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, playerIdByToken, save } from '../src/repo';
import { mulberry32, type Rng } from '@novus/shared';

function setup(rng: Rng = mulberry32(7)) {
  const db = openDb(':memory:');
  let clock = 0;
  const app = createApp({
    db, config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng, now: () => clock, hub: { broadcast() {}, add() {} }, limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; } };
}
async function login(app: any) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  return res.body.token as string;
}

describe('темп и станция переработки', () => {
  it('апгрейд идёт по таймеру, затем применяется', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, stock: { [oreKey(1, 'black')]: 100 } });
    const start = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(start.status).toBe(200);
    expect(start.body.player.structures.storage).toBe(1);
    expect(start.body.player.buildReadyAt.storage).toBe(15 * 60_000);
    const again = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(again.status).toBe(400);
    tick(15 * 60_000);
    const done = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.structures.storage).toBe(2);
  });

  it('приём бура ставит установку, бур растёт после таймера', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, pendingDrill: 1, energy: 500 });
    const start = await request(app).post('/api/teleport/receive-drill').set('Authorization', `Bearer ${token}`).send({});
    expect(start.status).toBe(200);
    expect(start.body.player.drill).toBe(0);
    expect(start.body.player.drillReadyAt).toBe(15 * 60_000);
    tick(15 * 60_000);
    const done = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.drill).toBe(1);
  });

  it('переплавка 10→1 и запрет недоступной ступени', async () => {
    const { app, db } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, stock: { [oreKey(1, 'green')]: 20 } });
    const ok = await request(app).post('/api/smelt').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'green', times: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.player.stock[oreKey(2, 'green')]).toBe(1);
    const locked = await request(app).post('/api/smelt').set('Authorization', `Bearer ${token}`).send({ level: 2, color: 'green' });
    expect(locked.status).toBe(400);
  });

  it('контракт дня забирается и начисляет награду', async () => {
    const { app, db, tick } = setup();
    const token = await login(app);
    const state = load(db, playerIdByToken(db, token)!);
    save(db, { ...state, daily: { ...state.daily, mined: 600 } });
    const res = await request(app).post('/api/daily/claim').set('Authorization', `Bearer ${token}`).send({ kind: 'mine' });
    expect(res.status).toBe(200);
    expect(res.body.player.energy).toBe(state.energy + 150);
    expect(res.body.player.daily.contracts[0].claimed).toBe(true);
    tick(1000);
  });

  it('валидация фиксированных ошибок: плохая ветка/вид руды/контракт — 400', async () => {
    const { app } = setup();
    const token = await login(app);
    for (const [path, body] of [
      ['/api/processor/upgrade', { branch: 'nope' }],
      ['/api/processor/auto', { level: 9, color: 'red' }],
      ['/api/daily/claim', { kind: 'nope' }]
    ] as const) {
      const res = await request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);
      expect(res.status, path).toBe(400);
    }
  });

  it('выбор авто-переработки сбрасывает якорь таймера на текущий момент', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(5000);
    const mode = await request(app).post('/api/processor/auto').set('Authorization', `Bearer ${token}`).send({ mode: 'auto' });
    expect(mode.status).toBe(200);
    expect(mode.body.player.autoProcess).toEqual({ mode: 'auto' });
    expect(mode.body.player.autoProcessAt).toBe(5000);
    tick(60_000);
    const recipe = await request(app).post('/api/processor/auto').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    expect(recipe.status).toBe(200);
    expect(recipe.body.player.autoProcess).toEqual({ level: 1, color: 'red' });
    expect(recipe.body.player.autoProcessAt).toBe(65_000);
  });
});
