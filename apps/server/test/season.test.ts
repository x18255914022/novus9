import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { FACTIONS, MAX_DRILL_LEVEL, SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, createPlayerState, mulberry32, oreKey, type FactionId } from '@novus/shared';
import { nextChipWarAt } from '../src/chipwar';
import { makeDesantToken, verifyDesantToken } from '../src/desant';
import { buildTestApp, type TestApp } from './helpers/app';

const DAY = 24 * 3600 * 1000;

function factionRow(t: TestApp, faction: FactionId) {
  const row = t.backend.factions.get(faction);
  if (!row) throw new Error(`фракция не найдена: ${faction}`);
  return row;
}

function addPot(t: TestApp, faction: FactionId, amount: number): void {
  factionRow(t, faction).pot += amount;
}

async function seedDrill5(t: TestApp, faction: FactionId, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await t.seedPlayer({
      faction,
      name: 'Тест',
      patch: { drill: MAX_DRILL_LEVEL, faction }
    });
  }
}

async function seedAllDrill5(t: TestApp, count = SEASON_DRILL5_TARGET): Promise<void> {
  for (const faction of FACTIONS) await seedDrill5(t, faction, count);
}

function setup(desantSecret = 'secret'): TestApp {
  return buildTestApp({ clock: Date.UTC(2026, 0, 1, 12, 0, 0), rng: mulberry32(5), desantSecret });
}

describe('чип-война и сезон', () => {
  it('до первой ЧВ котёл не переносится, сезон не начат и мест нет', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'crystal', 100);
    expect((await t.competition.runChipWar(t.now())).ran).toBe(false);
    expect(factionRow(t, 'crystal').pot).toBe(100);
    expect((await t.competition.season()).state).toBe('pending');
    expect((await t.competition.season()).startedAt).toBeNull();
    expect(await t.competition.ranking()).toEqual([]);
  });

  it('первая ЧВ начинает сезон, переносит котёл в зачёт и обнуляет котёл', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'crystal', 500);
    addPot(t, 'vortex', 200);
    const first = nextChipWarAt(t.now());
    t.setClock(first);
    const result = await t.competition.runChipWar(t.now());
    expect(result.ran).toBe(true);
    expect((await t.competition.season()).state).toBe('active');
    expect((await t.competition.season()).startedAt).toBe(first);
    expect(factionRow(t, 'crystal').seasonScore).toBe(500);
    expect(factionRow(t, 'crystal').pot).toBe(0);
  });

  it('повторный запуск в тот же день ничего не делает', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'crystal', 100);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    expect((await t.competition.runChipWar(t.now())).ran).toBe(false);
  });

  it('рейтинг расставляет места и множители', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'shadow', 900);
    addPot(t, 'crystal', 500);
    addPot(t, 'vortex', 100);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    const table = await t.competition.ranking();
    expect(table.map((r) => [r.faction, r.place, r.multiplier])).toEqual([
      ['shadow', 1, 1.5],
      ['crystal', 2, 1.2],
      ['vortex', 3, 1.0]
    ]);
  });

  it('при равном зачёте выше место у фракции с большим числом игроков с буром 5', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'crystal', 10);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    for (const row of t.backend.factions.values()) {
      row.seasonScore = 500;
      row.drill5Count = 1;
      row.scoreReachedAt = 1000;
    }
    factionRow(t, 'vortex').drill5Count = 2;
    expect((await t.competition.ranking()).map((r) => r.faction)).toEqual(['vortex', 'crystal', 'shadow']);
  });

  it('при равном зачёте и числе игроков с буром 5 выше место у достигшей зачёта раньше', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'crystal', 10);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    for (const row of t.backend.factions.values()) {
      row.seasonScore = 500;
      row.drill5Count = 2;
      row.scoreReachedAt = 2000;
    }
    factionRow(t, 'shadow').scoreReachedAt = 1000;
    expect((await t.competition.ranking()).map((r) => r.faction)).toEqual(['shadow', 'crystal', 'vortex']);
  });

  it('предохранитель считает 60 суток от первой ЧВ', async () => {
    const t = setup();
    await t.competition.start(t.now());
    const first = nextChipWarAt(t.now());
    t.setClock(first);
    await t.competition.runChipWar(t.now());
    t.setClock(first + SEASON_MAX_DAYS * DAY - 60_000);
    expect((await t.competition.checkFinal(t.now())).ended).toBe(false);
    expect((await t.competition.season()).state).toBe('active');
    t.setClock(first + SEASON_MAX_DAYS * DAY);
    expect((await t.competition.checkFinal(t.now())).ended).toBe(true);
    expect((await t.competition.season()).state).toBe('ended');
    expect((await t.competition.season()).endedAt).toBe(first + SEASON_MAX_DAYS * DAY);
    const afterEnd = await t.competition.runChipWar(t.now() + DAY);
    expect(afterEnd.ran).toBe(false);
    expect(afterEnd.ended).toBe(false);
  });

  it('сезон закрывается, когда все фракции набрали порог игроков с буром 5', async () => {
    const t = setup();
    await t.competition.start(t.now());
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    await seedAllDrill5(t);
    expect((await t.competition.checkFinal(t.now())).ended).toBe(true);
    expect((await t.competition.season()).state).toBe('ended');
    expect((await t.competition.season()).endedAt).toBe(t.now());
    for (const faction of FACTIONS) {
      expect(factionRow(t, faction).drill5Count).toBe(SEASON_DRILL5_TARGET);
    }
  });

  it('устаревший кэш drill5_count не закрывает сезон без живых игроков с буром 5', async () => {
    const t = setup();
    await t.competition.start(t.now());
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    for (const row of t.backend.factions.values()) row.drill5Count = SEASON_DRILL5_TARGET;
    expect((await t.competition.checkFinal(t.now())).ended).toBe(false);
    expect((await t.competition.season()).state).toBe('active');
  });

  it('checkFinal не закрывает сезон, который ещё не начался', async () => {
    const t = setup();
    await t.competition.start(t.now());
    await seedAllDrill5(t);
    expect((await t.competition.checkFinal(t.now())).ended).toBe(false);
    expect((await t.competition.season()).state).toBe('pending');
  });

  it('сезон закрывается тиком, не дожидаясь следующей ЧВ', async () => {
    const t = setup();
    await t.competition.start(t.now());
    const first = nextChipWarAt(t.now());
    t.setClock(first);
    await t.competition.runChipWar(t.now());
    await seedAllDrill5(t);
    const tickAt = first + 1000;
    t.setClock(tickAt);
    const result = await t.competition.runChipWar(t.now());
    expect(result.ran).toBe(false);
    expect(result.ended).toBe(true);
    expect((await t.competition.season()).state).toBe('ended');
    expect((await t.competition.season()).endedAt).toBe(tickAt);
  });

  it('повторный тик уже закрытого сезона не сообщает о завершении', async () => {
    const t = setup();
    await t.competition.start(t.now());
    const first = nextChipWarAt(t.now());
    t.setClock(first);
    await t.competition.runChipWar(t.now());
    await seedAllDrill5(t);
    t.setClock(first + 1000);
    expect((await t.competition.runChipWar(t.now())).ended).toBe(true);
    t.setClock(first + 2000);
    const again = await t.competition.runChipWar(t.now());
    expect(again.ran).toBe(false);
    expect(again.ended).toBe(false);
  });

  it('на дедлайне ЧВ успевает перенести последний котёл, затем сезон закрывается', async () => {
    const t = setup();
    await t.competition.start(t.now());
    const first = nextChipWarAt(t.now());
    t.setClock(first);
    await t.competition.runChipWar(t.now());
    addPot(t, 'crystal', 300);
    const deadline = first + SEASON_MAX_DAYS * DAY;
    t.setClock(deadline);
    const result = await t.competition.runChipWar(t.now());
    expect(result.ran).toBe(true);
    expect(result.ended).toBe(true);
    expect((await t.competition.season()).state).toBe('ended');
    expect((await t.competition.season()).endedAt).toBe(deadline);
    expect(factionRow(t, 'crystal').pot).toBe(0);
    expect(factionRow(t, 'crystal').seasonScore).toBe(300);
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
    const t = setup();
    await t.competition.start(t.now());
    const auth = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    const season = await request(t.app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.season.state).toBe('pending');
    expect(season.body.ranking).toEqual([]);
    // createdAt — внутренний якорь сервера, наружу он не уходит.
    expect(season.body.season).not.toHaveProperty('createdAt');
    expect(season.body.season).toHaveProperty('startedAt');
    const desant = await request(t.app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(desant.status).toBe(409);
    expect(desant.body.error).toBe('season not started');
    expect(typeof desant.body.nextChipWarAt).toBe('number');
  });

  it('после первой ЧВ отдаёт фракцию, сезон и жетон', async () => {
    const t = setup();
    await t.competition.start(t.now());
    addPot(t, 'vortex', 300);
    const auth = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const token = auth.body.token as string;
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    const faction = await request(t.app).get('/api/faction').set('Authorization', `Bearer ${token}`);
    expect(faction.status).toBe(200);
    expect(faction.body.factions).toHaveLength(3);
    expect(faction.body.ranking).toHaveLength(3);
    const season = await request(t.app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.season.state).toBe('active');
    expect(season.body.ranking).toHaveLength(3);
    const desant = await request(t.app).get('/api/desant').set('Authorization', `Bearer ${token}`);
    expect(desant.status).toBe(200);
    expect(typeof desant.body.token).toBe('string');
    expect(desant.body.place).toBe(1);
    expect(desant.body.final).toBe(false);
    expect(verifyDesantToken(desant.body.token, 'secret')?.season).toBe((await t.competition.season()).startedAt);
  });

  it('без настроенного секрета жетон не выдаётся', async () => {
    const t = setup('');
    await t.competition.start(t.now());
    const auth = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const desant = await request(t.app).get('/api/desant').set('Authorization', `Bearer ${auth.body.token}`);
    expect(desant.status).toBe(503);
  });

  it('отправка руды в окно ЧВ пополняет котёл фракции', async () => {
    const t = setup();
    await t.competition.start(t.now());
    const auth = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'd1', name: 'Тест', faction: 'vortex' });
    const player = t.readState(auth.body.player.id);
    t.saveState({ ...player, stock: { [oreKey(1, 'red')]: 100 }, energy: 1000 });
    t.setClock(nextChipWarAt(t.now()) - 60_000);
    const res = await request(t.app).post('/api/teleport/send').set('Authorization', `Bearer ${auth.body.token}`).send({ amount: 100 });
    expect(res.status).toBe(200);
    expect(factionRow(t, 'vortex').pot).toBe(100);
    expect(t.broadcasts).toContainEqual({ type: 'faction', faction: 'vortex', pot: 100 });
  });
});

describe('недельный микросезон', () => {
  it('закрывающая субботняя ЧВ выбирает победителя по приросту за неделю и отдаёт его в /api/season', async () => {
    const t = setup();
    await t.competition.start(t.now());
    const auth = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'd-ms', name: 'Тест', faction: 'crystal' });
    const token = auth.body.token as string;

    // Чт 01.01 17:00: первая ЧВ микросезона, crystal 100.
    addPot(t, 'crystal', 100);
    t.setClock(nextChipWarAt(t.now()));
    expect((await t.competition.runChipWar(t.now())).ran).toBe(true);

    // Пт 02.01: vortex 300.
    addPot(t, 'vortex', 300);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());

    // Сб 03.01 17:00: crystal 250 — закрывающая ЧВ микросезона.
    addPot(t, 'crystal', 250);
    t.setClock(nextChipWarAt(t.now()));
    const closing = await t.competition.runChipWar(t.now());
    expect(closing.ran).toBe(true);
    expect(closing.microSeason).toMatchObject({
      winner: 'crystal',
      gains: { crystal: 350, vortex: 300, shadow: 0 }
    });

    // В субботу после закрытия бонус ещё не активен, у нового микросезона пустые итоги.
    let season = await request(t.app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.microSeason).toMatchObject({
      winner: 'crystal',
      winnerActive: false,
      gains: { crystal: 0, vortex: 0, shadow: 0 }
    });

    // Воскресенье 04.01: победитель активен.
    t.setClock(Date.UTC(2026, 0, 4, 12, 0, 0));
    season = await request(t.app).get('/api/season').set('Authorization', `Bearer ${token}`);
    expect(season.body.microSeason.winner).toBe('crystal');
    expect(season.body.microSeason.winnerActive).toBe(true);
    expect(season.body.microSeason.nextBonusAt).toBe(Date.UTC(2026, 0, 5, 0, 0, 0));
  });

  it('в воскресенье победитель получает +25% к вкладу за сдачу, а season_score идёт только от котла', async () => {
    const t = setup();
    await t.competition.start(t.now());
    // Закрываем микросезон победой crystal: 100 + 250 против 300 у vortex.
    addPot(t, 'crystal', 100);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    addPot(t, 'vortex', 300);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    addPot(t, 'crystal', 250);
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());

    // Воскресенье 15:00 UTC: окно сдачи открыто (14:00–17:00), победитель crystal.
    t.setClock(Date.UTC(2026, 0, 4, 15, 0, 0));
    const crystal = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'win', name: 'Победитель', faction: 'crystal' });
    const vortex = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'lose', name: 'Не победитель', faction: 'vortex' });
    for (const auth of [crystal, vortex]) {
      const player = t.readState(auth.body.player.id);
      t.saveState({ ...player, stock: { [oreKey(1, 'red')]: 100 }, energy: 1000, deposited: 0, contribution: 0 });
    }
    const lose = await request(t.app).post('/api/teleport/send').set('Authorization', `Bearer ${vortex.body.token}`).send({ amount: 100 });
    expect(lose.status).toBe(200);
    expect(lose.body.player.contribution).toBe(10);
    const win = await request(t.app).post('/api/teleport/send').set('Authorization', `Bearer ${crystal.body.token}`).send({ amount: 100 });
    expect(win.status).toBe(200);
    expect(win.body.player.contribution).toBe(12);
    expect(win.body.player.deposited).toBe(100);

    // Воскресная ЧВ переносит котлы как есть: +25% к вкладу не попадает в season_score.
    t.setClock(nextChipWarAt(t.now()));
    await t.competition.runChipWar(t.now());
    const score = (f: FactionId) => factionRow(t, f).seasonScore;
    expect(score('vortex')).toBe(400);
    expect(score('crystal')).toBe(450);
  });
});
