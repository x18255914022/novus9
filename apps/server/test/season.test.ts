import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { FACTIONS, MAX_DRILL_LEVEL, SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, createPlayerState, mulberry32, oreKey, type FactionId } from '@novus/shared';
import { createApp } from '../src/app';
import { nextChipWarAt } from '../src/chipwar';
import { makeDesantToken, verifyDesantToken } from '../src/desant';
import { openDb, type Db } from '../src/db';
import { addToPot, read } from '../src/factions';
import { TokenBucket } from '../src/limiter';
import { load, save } from '../src/repo';
import { checkFinal, ranking, readSeason, runChipWar, start } from '../src/season';

const DAY = 24 * 3600 * 1000;

function seedDrill5(db: Db, faction: FactionId, count: number): void {
  const insert = db.prepare(
    `INSERT INTO players (id, platform, platform_uid, name, faction, drill, energy_at, auto_tap_at, last_command_at, created_at)
     VALUES (?, 'test', ?, 'Тест', ?, ?, 0, 0, 0, 0)`
  );
  db.transaction(() => {
    for (let i = 0; i < count; i++) insert.run(`${faction}-${i}`, `${faction}-${i}`, faction, MAX_DRILL_LEVEL);
  })();
}

function seedAllDrill5(db: Db, count = SEASON_DRILL5_TARGET): void {
  for (const faction of FACTIONS) seedDrill5(db, faction, count);
}

function setup(desantSecret = 'secret') {
  const db = openDb(':memory:');
  let clock = Date.UTC(2026, 0, 1, 12, 0, 0);
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret, secondGameUrl: '', allowDevAuth: true },
    rng: mulberry32(5),
    now: () => clock,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db, setClock: (ms: number) => { clock = ms; }, clock: () => clock };
}

describe('чип-война и сезон', () => {
  it('до первой ЧВ котёл не переносится, сезон не начат и мест нет', () => {
    const { db, clock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 100);
    expect(runChipWar(db, clock()).ran).toBe(false);
    expect(read(db).find((f) => f.id === 'crystal')?.pot).toBe(100);
    expect(readSeason(db).state).toBe('pending');
    expect(readSeason(db).startedAt).toBeNull();
    expect(ranking(db)).toEqual([]);
  });

  it('первая ЧВ начинает сезон, переносит котёл в зачёт и обнуляет котёл', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 500);
    addToPot(db, 'vortex', 200);
    const first = nextChipWarAt(clock());
    setClock(first);
    const result = runChipWar(db, clock());
    expect(result.ran).toBe(true);
    expect(readSeason(db).state).toBe('active');
    expect(readSeason(db).startedAt).toBe(first);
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

  it('при равном зачёте выше место у фракции с большим числом игроков с буром 5', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 10);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET season_score = 500, drill5_count = 1, score_reached_at = 1000').run();
    db.prepare('UPDATE factions SET drill5_count = 2 WHERE id = ?').run('vortex');
    expect(ranking(db).map((r) => r.faction)).toEqual(['vortex', 'crystal', 'shadow']);
  });

  it('при равном зачёте и числе игроков с буром 5 выше место у достигшей зачёта раньше', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'crystal', 10);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET season_score = 500, drill5_count = 2, score_reached_at = 2000').run();
    db.prepare('UPDATE factions SET score_reached_at = 1000 WHERE id = ?').run('shadow');
    expect(ranking(db).map((r) => r.faction)).toEqual(['shadow', 'crystal', 'vortex']);
  });

  it('предохранитель считает 60 суток от первой ЧВ', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    const first = nextChipWarAt(clock());
    setClock(first);
    runChipWar(db, clock());
    setClock(first + SEASON_MAX_DAYS * DAY - 60_000);
    expect(checkFinal(db, clock()).ended).toBe(false);
    expect(readSeason(db).state).toBe('active');
    setClock(first + SEASON_MAX_DAYS * DAY);
    expect(checkFinal(db, clock()).ended).toBe(true);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(first + SEASON_MAX_DAYS * DAY);
    const afterEnd = runChipWar(db, clock() + DAY);
    expect(afterEnd.ran).toBe(false);
    expect(afterEnd.ended).toBe(false);
  });

  it('сезон закрывается, когда все фракции набрали порог игроков с буром 5', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    seedAllDrill5(db);
    expect(checkFinal(db, clock()).ended).toBe(true);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(clock());
    for (const faction of FACTIONS) {
      expect(read(db).find((f) => f.id === faction)?.drill5Count).toBe(SEASON_DRILL5_TARGET);
    }
  });

  it('устаревший кэш drill5_count не закрывает сезон без живых игроков с буром 5', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    db.prepare('UPDATE factions SET drill5_count = ?').run(SEASON_DRILL5_TARGET);
    expect(checkFinal(db, clock()).ended).toBe(false);
    expect(readSeason(db).state).toBe('active');
  });

  it('checkFinal не закрывает сезон, который ещё не начался', () => {
    const { db, clock } = setup();
    start(db, clock());
    seedAllDrill5(db);
    expect(checkFinal(db, clock()).ended).toBe(false);
    expect(readSeason(db).state).toBe('pending');
  });

  it('сезон закрывается тиком, не дожидаясь следующей ЧВ', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    const first = nextChipWarAt(clock());
    setClock(first);
    runChipWar(db, clock());
    seedAllDrill5(db);
    const tickAt = first + 1000;
    setClock(tickAt);
    const result = runChipWar(db, clock());
    expect(result.ran).toBe(false);
    expect(result.ended).toBe(true);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(tickAt);
  });

  it('повторный тик уже закрытого сезона не сообщает о завершении', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    const first = nextChipWarAt(clock());
    setClock(first);
    runChipWar(db, clock());
    seedAllDrill5(db);
    setClock(first + 1000);
    expect(runChipWar(db, clock()).ended).toBe(true);
    setClock(first + 2000);
    const again = runChipWar(db, clock());
    expect(again.ran).toBe(false);
    expect(again.ended).toBe(false);
  });

  it('на дедлайне ЧВ успевает перенести последний котёл, затем сезон закрывается', () => {
    const { db, clock, setClock } = setup();
    start(db, clock());
    const first = nextChipWarAt(clock());
    setClock(first);
    runChipWar(db, clock());
    addToPot(db, 'crystal', 300);
    const deadline = first + SEASON_MAX_DAYS * DAY;
    setClock(deadline);
    const result = runChipWar(db, clock());
    expect(result.ran).toBe(true);
    expect(result.ended).toBe(true);
    expect(readSeason(db).state).toBe('ended');
    expect(readSeason(db).endedAt).toBe(deadline);
    expect(read(db).find((f) => f.id === 'crystal')?.pot).toBe(0);
    expect(read(db).find((f) => f.id === 'crystal')?.seasonScore).toBe(300);
  });
});

describe('жетон десанта', () => {
  it('подписывается и проверяется', () => {
    const state = createPlayerState('p1', 'Тест', 'crystal', 0);
    const token = makeDesantToken(state, { place: 2, multiplier: 1.2, score: 500 }, { id: 77, final: false }, 'secret', 1000);
    const parsed = verifyDesantToken(token, 'secret')!;
    expect(parsed.faction).toBe('crystal');
    expect(parsed.place).toBe(2);
    expect(parsed.multiplier).toBe(1.2);
    expect(parsed.season).toBe(77);
    expect(parsed.final).toBe(false);
    expect(verifyDesantToken(token, 'other')).toBeNull();
  });

  it('битый JSON в теле с верной подписью — недействительный жетон, а не сбой', () => {
    const body = Buffer.from('{ битый json', 'utf8').toString('base64url');
    const signature = createHmac('sha256', 'secret').update(body).digest('base64url');
    expect(verifyDesantToken(`${body}.${signature}`, 'secret')).toBeNull();
    expect(verifyDesantToken('без-подписи', 'secret')).toBeNull();
  });
});

describe('маршруты', () => {
  it('до первой ЧВ мест нет и жетон не выдаётся', async () => {
    const { app, db, clock } = setup();
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    const season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.season.state).toBe('pending');
    expect(season.body.ranking).toEqual([]);
    // createdAt — внутренний якорь сервера, наружу он не уходит.
    expect(season.body.season).not.toHaveProperty('createdAt');
    expect(season.body.season).toHaveProperty('startedAt');
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(desant.status).toBe(409);
    expect(desant.body.error).toBe('season not started');
    expect(typeof desant.body.nextChipWarAt).toBe('number');
  });

  it('после первой ЧВ отдаёт фракцию, сезон и жетон', async () => {
    const { app, db, clock, setClock } = setup();
    start(db, clock());
    addToPot(db, 'vortex', 300);
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    const faction = await request(app).get('/api/faction').set('Authorization', `Bearer ${token}`);
    expect(faction.status).toBe(200);
    expect(faction.body.factions).toHaveLength(3);
    expect(faction.body.ranking).toHaveLength(3);
    const season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.season.state).toBe('active');
    expect(season.body.ranking).toHaveLength(3);
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(desant.status).toBe(200);
    expect(typeof desant.body.token).toBe('string');
    expect(desant.body.place).toBe(1);
    expect(desant.body.final).toBe(false);
    expect(verifyDesantToken(desant.body.token, 'secret')?.season).toBe(readSeason(db).startedAt);
  });

  it('без настроенного секрета жетон не выдаётся', async () => {
    const { app, db, clock } = setup('');
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const desant = await request(app).get('/api/desant').set('Authorization', `Bearer ${auth.body.token}`);
    expect(desant.status).toBe(503);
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
describe('недельный микросезон', () => {
  it('закрывающая субботняя ЧВ выбирает победителя по приросту за неделю и отдаёт его в /api/season', async () => {
    const { app, db, clock, setClock } = setup();
    start(db, clock());
    const auth = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'd-ms', name: 'Тест', faction: 'crystal' });
    const token = auth.body.token as string;

    // Чт 01.01 17:00: первая ЧВ микросезона, crystal 100.
    addToPot(db, 'crystal', 100);
    setClock(nextChipWarAt(clock()));
    expect(runChipWar(db, clock()).ran).toBe(true);

    // Пт 02.01: vortex 300.
    addToPot(db, 'vortex', 300);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());

    // Сб 03.01 17:00: crystal 250 — закрывающая ЧВ микросезона.
    addToPot(db, 'crystal', 250);
    setClock(nextChipWarAt(clock()));
    const closing = runChipWar(db, clock());
    expect(closing.ran).toBe(true);
    expect(closing.microSeason).toMatchObject({
      winner: 'crystal',
      gains: { crystal: 350, vortex: 300, shadow: 0 }
    });

    // В субботу после закрытия бонус ещё не активен, у нового микросезона пустые итоги.
    let season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.microSeason).toMatchObject({
      winner: 'crystal',
      winnerActive: false,
      gains: { crystal: 0, vortex: 0, shadow: 0 }
    });

    // Воскресенье 04.01: победитель активен.
    setClock(Date.UTC(2026, 0, 4, 12, 0, 0));
    season = await request(app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.microSeason.winner).toBe('crystal');
    expect(season.body.microSeason.winnerActive).toBe(true);
    expect(season.body.microSeason.nextBonusAt).toBe(Date.UTC(2026, 0, 5, 0, 0, 0));
  });

  it('в воскресенье победитель получает +25% к вкладу за сдачу, а season_score идёт только от котла', async () => {
    const { app, db, clock, setClock } = setup();
    start(db, clock());
    // Закрываем микросезон победой crystal: 100 + 250 против 300 у vortex.
    addToPot(db, 'crystal', 100);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    addToPot(db, 'vortex', 300);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    addToPot(db, 'crystal', 250);
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());

    // Воскресенье 15:00 UTC: окно сдачи открыто (14:00–17:00), победитель crystal.
    setClock(Date.UTC(2026, 0, 4, 15, 0, 0));
    const crystal = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'win', name: 'Победитель', faction: 'crystal' });
    const vortex = await request(app).post('/api/auth').send({ platform: 'dev', devUid: 'lose', name: 'Не победитель', faction: 'vortex' });
    for (const auth of [crystal, vortex]) {
      const player = load(db, auth.body.player.id);
      save(db, { ...player, stock: { [oreKey(1, 'red')]: 100 }, energy: 1000, deposited: 0, contribution: 0 });
    }
    const lose = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${vortex.body.token}`).send({ amount: 100 });
    expect(lose.status).toBe(200);
    expect(lose.body.player.contribution).toBe(10);
    const win = await request(app).post('/api/teleport/send').set('Authorization', `Bearer ${crystal.body.token}`).send({ amount: 100 });
    expect(win.status).toBe(200);
    expect(win.body.player.contribution).toBe(12);
    expect(win.body.player.deposited).toBe(100);

    // Воскресная ЧВ переносит котлы как есть: +25% к вкладу не попадает в season_score.
    setClock(nextChipWarAt(clock()));
    runChipWar(db, clock());
    const score = (f: FactionId) => read(db).find((row) => row.id === f)?.seasonScore ?? 0;
    expect(score('vortex')).toBe(400);
    expect(score('crystal')).toBe(450);
  });
});
