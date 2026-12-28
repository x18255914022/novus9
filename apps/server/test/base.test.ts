import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { PROCESS_BATCH, mulberry32, oreKey, type PlayerState } from '@novus/shared';
import { createApp, type AppContext } from '../src/app';
import { openDb, type Db } from '../src/db';
import { read as readFactions } from '../src/factions';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';

function setup() {
  const db = openDb(':memory:');
  let clock = 0;
  const ctx: AppContext = {
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(5),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  };
  const app = createApp(ctx);
  return { app, db, ctx, tick: (ms: number) => { clock += ms; } };
}

/**
 * База, у которой запись игрока падает: так проверяется, что котёл и сохранение — одна транзакция.
 * Остальные запросы проходят как обычно.
 */
function failingPlayerSave(db: Db): Db {
  return new Proxy(db, {
    get(target, property) {
      if (property === 'prepare') {
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.includes('UPDATE players')) return statement;
          return new Proxy(statement, {
            get(statementTarget, key) {
              if (key === 'run') {
                return () => {
                  throw new Error('disk I/O error');
                };
              }
              const value = Reflect.get(statementTarget, key, statementTarget);
              return typeof value === 'function' ? value.bind(statementTarget) : value;
            }
          });
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  }) as Db;
}

/** Окно сдачи открыто за три часа до первой ЧВ: 17:00 UTC первого дня минус три часа. */
const DEPOSIT_WINDOW_START = 50_400_000;

async function login(app: any, db: any, patch: Partial<PlayerState> = {}) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  const player = load(db, res.body.player.id);
  save(db, { ...player, ...patch });
  return res.body.token as string;
}

describe('база и телепорт', () => {
  it('прокачка хранилища списывает чёрную руду и применяется после таймера', async () => {
    const { app, db, tick } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'black')]: 120 } });
    const res = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(res.status).toBe(200);
    expect(res.body.player.structures.storage).toBe(1);
    expect(res.body.player.buildReadyAt.storage).toBe(15 * 60_000);
    expect(res.body.player.stock[oreKey(1, 'black')]).toBe(20);
    tick(15 * 60_000);
    const done = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.structures.storage).toBe(2);
    expect(done.body.player.buildReadyAt.storage).toBeUndefined();
  });

  it('без руды прокачка отвечает 400', async () => {
    const { app, db } = setup();
    const token = await login(app, db);
    const res = await request(app).post('/api/upgrade').set('Authorization', `Bearer ${token}`).send({ structure: 'storage' });
    expect(res.status).toBe(400);
  });

  it('приём бура списывает энергию и ставит установку на таймер', async () => {
    const { app, db, tick } = setup();
    const token = await login(app, db, { pendingDrill: 1, energy: 150 });
    const res = await request(app).post('/api/teleport/receive-drill').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.drill).toBe(0);
    expect(res.body.player.drillReadyAt).toBe(15 * 60_000);
    expect(res.body.player.energy).toBe(50);
    tick(15 * 60_000);
    const done = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(done.body.player.drill).toBe(1);
    expect(done.body.player.drillReadyAt).toBe(0);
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

  it('тумблер авто-тапа принимает только булево значение', async () => {
    const { app, db } = setup();
    const token = await login(app, db);
    const bad = await request(app).post('/api/autotap').set('Authorization', `Bearer ${token}`).send({ on: 'false' });
    expect(bad.status).toBe(400);
    const off = await request(app).post('/api/autotap').set('Authorization', `Bearer ${token}`).send({ on: false });
    expect(off.status).toBe(200);
    expect(off.body.player.autoTap).toBe(false);
  });

  it('слот усилителя — целое число, null отклоняется', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { enhancers: [{ id: 'e1', type: 'might', level: 1, slot: null }] });
    const bad = await request(app).post('/api/equip').set('Authorization', `Bearer ${token}`).send({ id: 'e1', slot: null });
    expect(bad.status).toBe(400);
    const ok = await request(app).post('/api/equip').set('Authorization', `Bearer ${token}`).send({ id: 'e1', slot: 0 });
    expect(ok.status).toBe(200);
    expect(ok.body.player.enhancers[0].slot).toBe(0);
  });

  it('сдача руды и котёл меняются одной транзакцией', async () => {
    const { app, db, ctx, tick } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: 100 }, energy: 500 });
    tick(DEPOSIT_WINDOW_START);
    // Запись игрока падает: без общей транзакции котёл уже был бы пополнен.
    ctx.db = failingPlayerSave(db);
    const res = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${token}`).send({ amount: 10 });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'server error' });
    expect(readFactions(db).find((f) => f.id === 'crystal')?.pot).toBe(0);
  });
});

describe('усилители и приказы', () => {
  it('переработка без руды отвечает 400, а не «пустым» успехом', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: PROCESS_BATCH - 1 } });
    const res = await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid action');
    const empty = await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 2, color: 'blue' });
    expect(empty.status).toBe(400);
  });

  it('переработка ровно партии проходит', async () => {
    const { app, db } = setup();
    const token = await login(app, db, { stock: { [oreKey(1, 'red')]: PROCESS_BATCH } });
    const res = await request(app).post('/api/process').set('Authorization', `Bearer ${token}`).send({ level: 1, color: 'red' });
    expect(res.status).toBe(200);
    expect(res.body.player.stock[oreKey(1, 'red')] ?? 0).toBe(0);
  });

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
