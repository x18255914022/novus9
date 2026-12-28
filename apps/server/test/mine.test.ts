import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { BIG_VEIN_TAPS_MAX, BIG_VEIN_TAPS_MIN, MAX_VEINS, RADAR_ENERGY_COST, VEIN_TAPS_MAX, VEIN_TAPS_MIN, asteroidSeed, asteroidStartingNodes, mulberry32, type PlayerState, type Rng } from '@novus/shared';
import { SESSION_TTL_MS } from '../src/config';
import { buildTestApp, type TestApp } from './helpers/app';

/** Суббота 03.01.1970 — нейтральный день недели без цветного бонуса и воскресных +25%. */
const NEUTRAL = Date.UTC(1970, 0, 3, 12);

function setup(rng: Rng = mulberry32(123)) {
  return buildTestApp({ clock: NEUTRAL, rng });
}

async function login(t: TestApp) {
  const res = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'dev-1', name: 'Тест', faction: 'crystal' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

function idOf(t: TestApp, token: string): string {
  return t.playerIdByToken(token)!;
}

function stateOf(t: TestApp, token: string): PlayerState {
  return t.readState(idOf(t, token));
}

function saveState(t: TestApp, token: string, patch: Partial<PlayerState>): void {
  t.saveState({ ...stateOf(t, token), ...patch });
}

describe('вход и состояние', () => {
  it('без токена /api/state отвечает 401', async () => {
    const t = setup();
    expect((await request(t.app).get('/api/state')).status).toBe(401);
  });

  it('после входа отдаёт состояние игрока', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.faction).toBe('crystal');
    expect(res.body.player.structures.storage).toBe(1);
  });

  it('просроченный токен получает 401', async () => {
    const t = setup();
    const token = await login(t);
    t.tick(SESSION_TTL_MS + 1);
    const res = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('первый вход без фракции отклоняется', async () => {
    const t = setup();
    const res = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'new', name: 'Тест' });
    expect(res.status).toBe(400);
  });

  it('ответы возвращают serverTime сервера', async () => {
    const t = setup();
    const token = await login(t);
    t.tick(1234);
    const state = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(state.body.serverTime).toBe(NEUTRAL + 1234);
    const mine = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 1 });
    expect(mine.body.serverTime).toBe(NEUTRAL + 1234);
  });

  it('внутренняя ошибка входа не раскрывает текст исключения', async () => {
    const t = setup();
    t.ctx.players.findId = async () => {
      throw new Error('internal secret detail');
    };
    const res = await request(t.app).post('/api/auth').send({ platform: 'dev', devUid: 'x', name: 'Тест', faction: 'crystal' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'server error' });
    expect(res.text).not.toContain('internal secret detail');
  });
});

describe('добыча', () => {
  it('пачка тапов возвращает добычу и пополняет хранилище', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    expect(res.body.drops.length).toBeGreaterThanOrEqual(10);
    expect(res.body.accepted).toBe(10);
    const total = Object.values(res.body.player.stock as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(10);
  });

  it('при полном хранилище добыча не начисляется и в ответе пусто', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, { stock: { '1:red': 500 } });
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 5 });
    expect(res.status).toBe(200);
    expect(res.body.drops).toEqual([]);
  });

  it('больше 20 тапов в секунду отклоняется', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 30 });
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('rate limit');
    expect(typeof res.body.allowed).toBe('number');
  });

  it('ручные тапы продвигают принятый приказ', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, {
      // Цветная жила даёт только красную руду 1 уровня — приказ растёт предсказуемо.
      veins: [{ spot: 2, tapsLeft: 30, maxTaps: 30, color: 'red' }],
      commands: [
        { id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 25, progress: 0, rewardContribution: 5, rewardEnergy: 100, expiresAt: NEUTRAL + 3_600_000, accepted: true }
      ]
    });
    const first = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(first.status).toBe(200);
    const firstProgress = first.body.player.commands.find((c: { id: string }) => c.id === 'c1').progress;
    expect(firstProgress).toBe(20);
    t.tick(1000);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(res.status).toBe(200);
    const command = res.body.player.commands.find((c: { id: string }) => c.id === 'c1');
    // Вторая пачка: авто-тап за секунду и оставшиеся тапы жилы добавили красной руды.
    expect(command.progress).toBeGreaterThan(firstProgress);
    expect(command.progress).toBe(25);
  });

  it('тапы принимаются только целым числом', async () => {
    const t = setup();
    const token = await login(t);
    for (const taps of ['20', true, null, 1.5, 0, 41]) {
      const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps });
      expect(res.status, `taps=${JSON.stringify(taps)}`).toBe(400);
    }
    const ok = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(ok.status).toBe(200);
  });

  it('битый JSON даёт 400 и JSON-тело, а не HTML со стеком', async () => {
    const t = setup();
    const res = await request(t.app)
      .post('/api/mine')
      .set('Content-Type', 'application/json')
      .send('{ битый json');
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body).toEqual({ error: 'bad request' });
    expect(res.text).not.toContain('at ');
  });

  it('после секунды ожидания лимит восстанавливается', async () => {
    const t = setup();
    const token = await login(t);
    await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    t.tick(1000);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 20 });
    expect(res.status).toBe(200);
  });

  it('дневной лимит применяется к каждому тапу пачки', async () => {
    const t = setup({ next: () => 0.065 });
    const token = await login(t);
    saveState(t, token, { daily: { ...stateOf(t, token).daily, taps: 3115 }, energy: 1000 });
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    const rare = res.body.drops.filter((d: { color: string }) => d.color === 'rare');
    expect(rare).toHaveLength(5);
  });

  it('дневной лимит 50%→25% применяется к каждому тапу пачки', async () => {
    const t = setup({ next: () => 0.04 });
    const token = await login(t);
    saveState(t, token, { daily: { ...stateOf(t, token).daily, taps: 4675 }, energy: 1000 });
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 10 });
    expect(res.status).toBe(200);
    const rare = res.body.drops.filter((d: { color: string }) => d.color === 'rare');
    expect(rare).toHaveLength(5);
  });

  it('слишком большое тело запроса даёт 413 и JSON', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app)
      .post('/api/teleport/send')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ amount: 1, pad: 'x'.repeat(70_000) }));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'payload too large' });
  });

  it('megaHits принимается только строгим целым числом', async () => {
    const t = setup();
    const token = await login(t);
    for (const megaHits of ['1', true, null, 1.5, -1]) {
      const res = await request(t.app)
        .post('/api/mine')
        .set('Authorization', `Bearer ${token}`)
        .send({ taps: 1, megaHits });
      expect(res.status, `megaHits=${JSON.stringify(megaHits)}`).toBe(400);
    }
  });

  it('тап по узлу за пределами старого списка мест принимается', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({
      taps: 1,
      veinTaps: [{ spot: 7, count: 1 }]
    });
    expect(res.status).toBe(200);
  });
});

describe('мега-жила', () => {
  function withVein(t: TestApp, token: string, over: Record<string, number> = {}) {
    saveState(t, token, {
      drill: 1,
      megaVein: { id: 'm1', spot: 0, spawnAt: NEUTRAL, expiresAt: NEUTRAL + 60_000, tapsLeft: 5, maxTaps: 5, hp: 5, maxHp: 5, ...over }
    });
  }

  it('удар по мега-жиле даёт руду всех цветов и тратит тап', async () => {
    const t = setup();
    const token = await login(t);
    withVein(t, token);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 3, megaHits: 2 });
    expect(res.status).toBe(200);
    // Два удара при боре 1 дают по 2 руды каждого из четырёх цветов.
    const mega = res.body.drops.filter((d: { amount: number }) => d.amount === 2);
    expect(mega).toHaveLength(8);
    expect(new Set(mega.map((d: { color: string }) => d.color))).toEqual(new Set(['red', 'blue', 'green', 'black']));
    expect(res.body.player.megaVein.tapsLeft).toBe(3);
  });

  it('тап мимо жилы отнимает HP', async () => {
    const t = setup();
    const token = await login(t);
    withVein(t, token);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 2 });
    expect(res.status).toBe(200);
    // Два тапа мимо жилы — два HP.
    expect(res.body.player.megaVein.hp).toBe(3);
  });

  it('пять промахов убирают жилу', async () => {
    const t = setup();
    const token = await login(t);
    withVein(t, token);
    for (let i = 0; i < 3; i++) {
      await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 2 });
    }
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 2 });
    expect(res.body.player.megaVein).toBeNull();
  });

  it('без жилы заявленные удары не дают мега-добычи', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 3, megaHits: 3 });
    expect(res.status).toBe(200);
    expect(res.body.drops.every((d: { amount: number }) => d.amount === 1)).toBe(true);
    expect(res.body.player.megaVein).toBeNull();
  });

  it('ударов больше, чем тапов, быть не может', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 3, megaHits: 4 });
    expect(res.status).toBe(400);
  });
});

describe('радар', () => {
  it('новый игрок начинает со стартовыми жилами', async () => {
    const t = setup();
    const token = await login(t);
    const res = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    const id = idOf(t, token);
    expect(res.body.player.veins.map((v: { spot: number }) => v.spot)).toEqual(asteroidStartingNodes(asteroidSeed(id)));
  });

  it('без энергии радар отвечает отказом', async () => {
    const t = setup();
    const token = await login(t);
    // Стартовая энергия нового игрока — 300, поэтому опускаем её ниже стоимости скана.
    saveState(t, token, { energy: RADAR_ENERGY_COST - 1 });
    const res = await request(t.app).post('/api/radar').set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('not enough energy');
  });

  it('радар тратит энергию и находит жилу, а сверх лимита отказывает', async () => {
    const t = setup();
    const token = await login(t);
    const id = idOf(t, token);
    saveState(t, token, { energy: 100 });
    const res = await request(t.app).post('/api/radar').set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.player.energy).toBe(100 - RADAR_ENERGY_COST);
    expect(res.body.player.veins).toHaveLength(MAX_VEINS);
    const found = res.body.player.veins[2];
    expect(asteroidStartingNodes(asteroidSeed(id))).not.toContain(found.spot);
    expect(found.tapsLeft).toBeGreaterThanOrEqual(found.big ? BIG_VEIN_TAPS_MIN : VEIN_TAPS_MIN);
    expect(found.tapsLeft).toBeLessThanOrEqual(found.big ? BIG_VEIN_TAPS_MAX : VEIN_TAPS_MAX);
    // Следующий запуск: все жилы уже найдены.
    saveState(t, token, { energy: 100 });
    const again = await request(t.app).post('/api/radar').set('Authorization', `Bearer ${token}`).send({});
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('max veins');
  });

  it('с малым шансом радар находит большую жилу', async () => {
    // rng всегда 0: первое свободное место, большая жила (0 < BIG_VEIN_CHANCE) и минимум тапов.
    // Стартовые жилы стоят на узлах 0 и 1, поэтому первое свободное место — узел 2.
    const t = setup({ next: () => 0 });
    const token = await login(t);
    saveState(t, token, { energy: 100 });
    const res = await request(t.app).post('/api/radar').set('Authorization', `Bearer ${token}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.player.veins[2]).toEqual({
      spot: 2,
      tapsLeft: BIG_VEIN_TAPS_MIN,
      maxTaps: BIG_VEIN_TAPS_MIN,
      big: true
    });
  });

  it('радар улучшается до 2 уровня за редкую руду, а скан дешевеет до 10 энергии', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, { stock: { '1:rare': 20 } });
    const upgrade = await request(t.app).post('/api/radar/upgrade').set('Authorization', `Bearer ${token}`).send({});
    expect(upgrade.status).toBe(200);
    expect(upgrade.body.player.radar).toBe(2);
    expect(upgrade.body.player.stock['1:rare']).toBe(0);
    // Второй раз — уже максимум.
    const again = await request(t.app).post('/api/radar/upgrade').set('Authorization', `Bearer ${token}`).send({});
    expect(again.status).toBe(400);
    // Ручной скан на 2 уровне стоит 10 энергии, а не 20. Жилы очищаем: на 2 уровне
    // авто-скан уже успел набрать их при неудачной попытке апгрейда.
    saveState(t, token, { energy: 10, veins: [] });
    const scan = await request(t.app).post('/api/radar').set('Authorization', `Bearer ${token}`).send({});
    expect(scan.status).toBe(200);
    expect(scan.body.player.energy).toBe(0);
    expect(scan.body.player.veins).toHaveLength(1);
  });

  it('на 2 уровне радар сам сканирует при энергии и месте', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, { radar: 2, energy: 25, veins: [] });
    const res = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.player.veins).toHaveLength(2);
    expect(res.body.player.energy).toBe(5);
  });

  it('авто-скан можно выключить и включить на 2 уровне радара', async () => {
    const t = setup();
    const token = await login(t);
    // На 1 уровне тумблер недоступен.
    const locked = await request(t.app).post('/api/autoscan').set('Authorization', `Bearer ${token}`).send({ on: false });
    expect(locked.status).toBe(400);
    saveState(t, token, { radar: 2, energy: 25, veins: [] });
    const off = await request(t.app).post('/api/autoscan').set('Authorization', `Bearer ${token}`).send({ on: false });
    expect(off.status).toBe(200);
    expect(off.body.player.autoScan).toBe(false);
    // Выключенный авто-скан не тратит энергию и не ищет жилы.
    const paused = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(paused.body.player.veins).toEqual([]);
    expect(paused.body.player.energy).toBe(25);
    // Включили обратно — со следующего состояния жилы находятся сами.
    const on = await request(t.app).post('/api/autoscan').set('Authorization', `Bearer ${token}`).send({ on: true });
    expect(on.status).toBe(200);
    expect(on.body.player.autoScan).toBe(true);
    const resumed = await request(t.app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(resumed.body.player.veins).toHaveLength(2);
    expect(resumed.body.player.energy).toBe(5);
  });
});

describe('жилы', () => {
  it('тапы по жиле тратят её запас: кончилась жила — добыча прекращается', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, { veins: [{ spot: 2, tapsLeft: 2, maxTaps: 2 }] });
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({
      taps: 5,
      veinTaps: [{ spot: 2, count: 5 }]
    });
    expect(res.status).toBe(200);
    expect(res.body.player.veins).toEqual([]);
    // Добыча пришла только за два тапа, пока жила была.
    const base = ['red', 'blue', 'green', 'black'].reduce((sum, color) => sum + (res.body.player.stock[`1:${color}`] ?? 0), 0);
    expect(base).toBe(2);
  });

  it('тап по одной жиле не тратит тапы другой', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, {
      veins: [
        { spot: 1, tapsLeft: 1, maxTaps: 1 },
        { spot: 2, tapsLeft: 2, maxTaps: 2 }
      ]
    });
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({
      taps: 1,
      veinTaps: [{ spot: 2, count: 1 }]
    });
    expect(res.status).toBe(200);
    expect(res.body.player.veins).toEqual([
      { spot: 1, tapsLeft: 1, maxTaps: 1 },
      { spot: 2, tapsLeft: 1, maxTaps: 2 }
    ]);
  });

  it('тап по цветной жиле даёт руду её цвета и уровня бур + 1', async () => {
    const t = setup();
    const token = await login(t);
    saveState(t, token, {
      drill: 1,
      veins: [{ spot: 0, tapsLeft: 2, maxTaps: 2, color: 'blue' }]
    });
    const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({
      taps: 1,
      veinTaps: [{ spot: 0, count: 1 }]
    });
    expect(res.status).toBe(200);
    // Базовый дроп — синяя руда 2 уровня, а не случайный цвет.
    const base = res.body.drops.find((d: { color: string }) => d.color === 'blue');
    expect(base).toMatchObject({ level: 2, color: 'blue', amount: 1 });
    expect(res.body.player.veins).toEqual([{ spot: 0, tapsLeft: 1, maxTaps: 2, color: 'blue' }]);
  });

  it('сумма veinTaps и megaHits должна совпадать с числом тапов', async () => {
    const t = setup();
    const token = await login(t);
    for (const veinTaps of [
      [{ spot: 2, count: 2 }],
      [{ spot: 99, count: 1 }, { spot: 2, count: 2 }],
      [{ spot: 2, count: 0 }, { spot: 4, count: 3 }],
      'nope'
    ]) {
      const res = await request(t.app).post('/api/mine').set('Authorization', `Bearer ${token}`).send({ taps: 3, veinTaps });
      expect(res.status, JSON.stringify(veinTaps)).toBe(400);
    }
  });
});
