import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createPlayerState, mulberry32, oreKey } from '@novus/shared';
import { createApp } from '../src/app';
import { nextChipWarAt } from '../src/chipwar';
import { makeDesantToken, verifyDesantToken } from '../src/desant';
import { openDb } from '../src/db';
import { addToPot, read } from '../src/factions';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';
import { checkFinal, ranking, runChipWar, start } from '../src/season';

function setup() {
  const db = openDb(':memory:');
  let clock = Date.UTC(2026, 0, 1, 12, 0, 0);
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: 'secret', secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(5),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, setClock: (ms: number) => { clock = ms; }, clock: () => clock };
}

describe('чип-война и сезон', () => {
  it('до первой ЧВ котёл не переносится', () => {
    const { db, clock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 100);
    expect(runChipWar(db, clock()).ran).toBe(false);
    expect(read(db).find((f) => f.id === 'crystal')?.pot).toBe(100);
  });

  it('ЧВ переносит котёл в сезонный зачёт и обнуляет котёл', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 500);
    addToPot(db, 'vortex', 200);
    setClock(nextChipWarAt(clock()));
    const result = runChipWar(db, clock());
    expect(result.ran).toBe(true);
    expect(read(db).find((f) => f.id === 'crystal')?.seasonScore).toBe(500);
    expect(read(db).find((f) => f.id === 'crystal')?.pot).toBe(0);
  });

  it('повторный запуск в тот же день ничего не делает', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 100);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    expect(runChipWar(db, clock()).ran).toBe(false);
  });

  it('рейтинг расставляет места и множители', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'shadow', 900);
    addToPot(db, 'crystal', 500);
    addToPot(db, 'vortex', 100);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    const table = ranking(db);
    expect(table.map((r) => [r.faction, r.place, r.multiplier])).toEqual([
      ['shadow', 1, 1.5],
      ['crystal', 2, 1.2],
      ['vortex', 3, 1.0]
    ]);
  });

  it('сезон закрывается, когда все фракции набрали 500 игроков с буром 5', () => {
    const { db, clock } = setup();
    start(db, clock());
    db.prepare('UPDATE factions SET drill5_count = 500').run();
    expect(checkFinal(db, clock()).ended).toBe(true);
    expect(ranking(db)[0].place).toBe(1);
  });
});

describe('жетон десанта', () => {
  it('подписывается и проверяется', () => {
    const state = createPlayerState('p1', 'Тест', 'crystal', 0);
    const token = makeDesantToken(state, { place: 2, multiplier: 1.2, score: 500 }, 'secret', 1000);
    const parsed = verifyDesantToken(token, 'secret')!;
    expect(parsed.faction).toBe('crystal');
    expect(parsed.place).toBe(2);
    expect(parsed.multiplier).toBe(1.2);
    expect(verifyDesantToken(token, 'other')).toBeNull();
  });
});

describe('маршруты', () => {
  it('отдаёт фракцию, сезон и жетон', async () => {
    const { app, db, clock } = setup();
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    const faction = await request(app).get('/api/faction').set('Authorization', `Bearer ${token}`);
    expect(faction.status).toBe(200);
    expect(faction.body.factions).toHaveLength(3);
    const season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.ranking).toHaveLength(3);
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(typeof desant.body.token).toBe('string');
  });

  it('без настроенного секрета жетон недоступен', async () => {
    const db = openDb(':memory:');
    const app = createApp({
      db,
      config: { tgBotToken: '', vkAppSecret: '', desantSecret: '', secondGameUrl: '', allowDevAuth: true },
      rng: mulberry32(5),
      now: () => Date.UTC(2026, 0, 1, 12, 0, 0),
      hub: { broadcast() {}, add() {} },
      limiter: new TokenBucket(20)
    });
    start(db, Date.UTC(2026, 0, 1, 12, 0, 0));
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd2', name: 'Тест', faction: 'crystal' });
    const res = await request(app).get('/api/desant').set('Authorization', `Bearer ${auth.body.token}`);
    expect(res.status).toBe(503);
  });

  it('отправка руды в окно ЧВ пополняет котёл фракции', async () => {
    const { app, db, clock, setClock } = setup();
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const player = load(db, auth.body.player.id);
    save(db, { ...player, stock: { [oreKey(1, 'red')]: 100 }, energy: 1000 });
    setClock(nextChipWarAt(clock()) - 60_000);
    const res = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${auth.body.token}`).send({ amount: 100 });
    expect(res.status).toBe(200);
    expect(read(db).find((f) => f.id === 'vortex')?.pot).toBe(100);
  });
});
