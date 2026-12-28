import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32, oreKey, type Rng } from '@novus/shared';
import { buildTestApp, type TestApp } from './helpers/app';

function setup(rng: Rng = mulberry32(7)) {
  return buildTestApp({ clock: 0, rng });
}
async function login(t: TestApp) {
  const res = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  return res.body.token as string;
}

describe('темп и станция переработки', () => {
  it('апгрейд идёт по таймеру, затем применяется', async () => {
    const t = setup();
    const token = await login(t);
    const id = t.playerIdByToken(token)!;
    const state = t.readState(id);
    t.saveState({ ...state, stock: { [oreKey(1, 'black')]: 100 } });
    const start = await request(t.app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(start.status).toBe(200);
    expect(start.body.player.structures.storage).toBe(1);
    expect(start.body.player.buildReadyAt.storage).toBe(15 * 60_000);
    const again = await request(t.app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(again.status).toBe(400);
    t.tick(15 * 60_000);
    const done = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.structures.storage).toBe(2);
  });

  it('приём бура ставит установку, бур растёт после таймера', async () => {
    const t = setup();
    const token = await login(t);
    const id = t.playerIdByToken(token)!;
    const state = t.readState(id);
    t.saveState({ ...state, pendingDrill: 1, energy: 500 });
    const start = await request(t.app).post('/api/teleport/receive-drill').set('Authorization', `Bearer ${token}`).send({});
    expect(start.status).toBe(200);
    expect(start.body.player.drill).toBe(0);
    expect(start.body.player.drillReadyAt).toBe(15 * 60_000);
    t.tick(15 * 60_000);
    const done = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.drill).toBe(1);
  });

  it('переплавка 10→1 и запрет недоступной ступени', async () => {
    const t = setup();
    const token = await login(t);
    const id = t.playerIdByToken(token)!;
    const state = t.readState(id);
    t.saveState({ ...state, stock: { [oreKey(1, 'green')]: 20 } });
    const ok = await request(t.app).post('/api/smelt').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'green', times: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.player.stock[oreKey(2, 'green')]).toBe(1);
    const locked = await request(t.app).post('/api/smelt').set('Authorization', `Bearer ${token}`).send({ level: 2, color: 'green' });
    expect(locked.status).toBe(400);
  });

  it('контракт дня забирается и начисляет награду', async () => {
    const t = setup();
    const token = await login(t);
    const id = t.playerIdByToken(token)!;
    const state = t.readState(id);
    t.saveState({ ...state, daily: { ...state.daily, mined: 600 } });
    const res = await request(t.app).post('/api/daily/claim').set('Authorization', `Bearer ${token}`).send({ kind: 'mine' });
    expect(res.status).toBe(200);
    expect(res.body.player.energy).toBe(state.energy + 150);
    expect(res.body.player.daily.contracts[0].claimed).toBe(true);
    t.tick(1000);
  });

  it('валидация фиксированных ошибок: плохая ветка/вид руды/контракт — 400', async () => {
    const t = setup();
    const token = await login(t);
    for (const [path, body] of [
      ['/api/processor/upgrade', { branch: 'nope' }],
      ['/api/processor/auto', { level: 9, color: 'red' }],
      ['/api/daily/claim', { kind: 'nope' }]
    ] as const) {
      const res = await request(t.app).post(path).set('Authorization', `Bearer ${token}`).send(body);
      expect(res.status, path).toBe(400);
    }
  });

  it('выбор авто-переработки сбрасывает якорь таймера на текущий момент', async () => {
    const t = setup();
    const token = await login(t);
    t.tick(5000);
    const mode = await request(t.app).post('/api/processor/auto').set('Authorization', `Bearer ${token}`).send({ mode: 'auto' });
    expect(mode.status).toBe(200);
    expect(mode.body.player.autoProcess).toEqual({ mode: 'auto' });
    expect(mode.body.player.autoProcessAt).toBe(5000);
    t.tick(60_000);
    const recipe = await request(t.app).post('/api/processor/auto').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    expect(recipe.status).toBe(200);
    expect(recipe.body.player.autoProcess).toEqual({ level: 1, color: 'red' });
    expect(recipe.body.player.autoProcessAt).toBe(65_000);
  });
});
