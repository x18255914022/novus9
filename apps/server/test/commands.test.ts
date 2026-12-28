import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { COMM_INTERVAL_MIN, COMMAND_TTL_MS, mulberry32 } from '@novus/shared';
import { createApp } from '../src/app';
import { openDb } from '../src/db';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';

/** Станция связи первого уровня: один слот и один интервал — его и ждём в тестах. */
const COMM_INTERVAL_MS = COMM_INTERVAL_MIN[1] * 60_000;

function setup() {
  const db = openDb(':memory:');
  let clock = Date.UTC(2026, 0, 1, 12, 0, 0);
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 's', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(77),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, tick: (ms: number) => { clock += ms; }, now: () => clock };
}

async function login(app: any) {
  const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('выдача приказов', () => {
  it('сразу после входа приказов нет', async () => {
    const { app } = setup();
    const token = await login(app);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.commands).toEqual([]);
  });

  it('после интервала приказ появляется в /api/state и в ответе на тапы', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(COMM_INTERVAL_MS);
    const state = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(state.body.player.commands).toHaveLength(1);
    const command = state.body.player.commands[0];
    expect(['mine', 'mineRare', 'process', 'deposit']).toContain(command.kind);
    expect(command.target).toBeGreaterThan(0);
    expect(command.accepted).toBe(false);

    const mined = await request(app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 1 });
    expect(mined.status).toBe(200);
    expect(mined.body.player.commands).toHaveLength(1);
    expect(mined.body.player.commands[0].id).toBe(command.id);
  });

  it('слотов не больше, чем даёт станция связи', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(COMM_INTERVAL_MS);
    await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    tick(COMM_INTERVAL_MS);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.body.player.commands).toHaveLength(1);
  });

  it('GET /api/commands отвечает прежним форматом', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(COMM_INTERVAL_MS);
    const res = await request(app).get('/api/commands').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.slots).toBe(1);
    expect(res.body.commands).toHaveLength(1);
    expect(res.body.player.commands).toHaveLength(1);
    expect(res.body.commands[0].id).toBe(res.body.player.commands[0].id);
  });

  it('выданный приказ принимается, а до выполнения не забирается', async () => {
    const { app, tick } = setup();
    const token = await login(app);
    tick(COMM_INTERVAL_MS);
    const state = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    const id = state.body.player.commands[0].id as string;
    // За полчаса энергоустановка накопила энергию на приём приказа.
    const accepted = await request(app).post('/api/commands/accept').set('Authorization', `Bearer ${token}`).send({ id });
    expect(accepted.status).toBe(200);
    const command = accepted.body.player.commands.find((c: { id: string }) => c.id === id);
    expect(command.accepted).toBe(true);
    expect(command.progress).toBe(0);
    const claimed = await request(app).post('/api/commands/claim').set('Authorization', `Bearer ${token}`).send({ id });
    expect(claimed.status).toBe(400);
  });

  it('после долгого офлайна заполняет свободные слоты связи', async () => {
    const { app, db, tick } = setup();
    const auth = await request(app)
      .post('/api/auth')
      .send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
    const token = auth.body.token as string;
    const player = load(db, auth.body.player.id);
    save(db, { ...player, structures: { ...player.structures, comm: 3 } });
    tick(50 * 60_000);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.body.player.commands).toHaveLength(3);
  });

  it('после офлайна дольше TTL не выдаёт истёкшие приказы', async () => {
    const { app, db, tick, now } = setup();
    const auth = await request(app)
      .post('/api/auth')
      .send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
    const token = auth.body.token as string;
    const player = load(db, auth.body.player.id);
    save(db, { ...player, structures: { ...player.structures, comm: 3 } });
    const interval = COMM_INTERVAL_MIN[3] * 60_000;
    tick(COMMAND_TTL_MS + interval + 60_000);
    const res = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const commands = res.body.player.commands as { expiresAt: number }[];
    expect(commands).toHaveLength(3);
    for (const command of commands) expect(command.expiresAt).toBeGreaterThan(now());
    // Первый живой приказ получил остаток TTL = интервал − 1 мин: истёкшие пачки пропущены.
    expect(commands[0].expiresAt).toBe(now() + interval - 60_000);
  });
});
