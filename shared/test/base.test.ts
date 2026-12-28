import { describe, expect, it } from 'vitest';
import { STARTING_ENERGY } from '../src/config';
import { mulberry32 } from '../src/rng';
import {
  accrueEnergy,
  applyAutoTaps,
  contributionFor,
  energyCapacity,
  sendOre,
  setAutoTap
} from '../src/sim/base';
import { createPlayerState, oreKey, storageCapacity, storageUsed } from '../src/sim/mining';
import type { PlayerState } from '../src/types';

/** Жила с большим запасом тапов: тесты авто-тапа проверяют энергию и склад, а не расход жил. */
function player(now = 0): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', now), veins: [{ spot: 0, tapsLeft: 100_000, maxTaps: 100_000 }] };
}

describe('энергия', () => {
  it('копится по выработке и не выше ёмкости', () => {
    expect(player(0).energy).toBe(STARTING_ENERGY);
    const state = accrueEnergy(player(0), 3_600_000);
    // Реактор 1 уровня вырабатывает 240 энергии в час.
    expect(state.energy - STARTING_ENERGY).toBeCloseTo(240, 5);
    expect(energyCapacity(state)).toBe(6000);
    const capped = accrueEnergy(state, 90_000_000);
    expect(capped.energy).toBe(6000);
  });

  it('энергия выше ёмкости не сгорает', () => {
    const state = accrueEnergy({ ...player(0), energy: 6500 }, 10_000);
    expect(state.energy).toBe(6500);
  });
});

describe('телепорт', () => {
  it('отправка списывает руду младшего уровня и энергию, начисляет вклад', () => {
    const state: PlayerState = {
      ...player(0),
      stock: { [oreKey(1, 'red')]: 60, [oreKey(2, 'blue')]: 60 },
      energy: 500,
      energyAt: 0
    };
    const next = sendOre(state, 100, 0)!;
    expect(next.stock[oreKey(1, 'red')]).toBe(0);
    expect(next.stock[oreKey(2, 'blue')]).toBe(20);
    expect(next.energy).toBe(300);
    expect(next.deposited).toBe(100);
    expect(next.contribution).toBe(contributionFor(100));
  });

  it('больше лимита одной передачи отправить нельзя', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 400 }, energy: 5000, energyAt: 0 };
    const next = sendOre(state, 400, 0)!;
    expect(next.deposited).toBe(100);
  });

  it('без энергии отправка не проходит', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 50 }, energy: 10, energyAt: 0 };
    expect(sendOre(state, 50, 0)).toBeNull();
  });

  it('нечисловое количество не отправляется', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 50 }, energy: 500, energyAt: 0 };
    expect(sendOre(state, Number.NaN, 0)).toBeNull();
    expect(sendOre(state, Number.POSITIVE_INFINITY, 0)).toBeNull();
  });

  it('дробление отправки на мелкие партии не увеличивает вклад', () => {
    const base = { ...player(0), stock: { [oreKey(1, 'red')]: 20 }, energy: 5000, energyAt: 0 };
    const bulk = sendOre(base, 10, 0)!;
    let split = base;
    for (let i = 0; i < 10; i++) split = sendOre(split, 1, 0)!;
    expect(bulk.contribution).toBe(1);
    expect(split.contribution).toBe(bulk.contribution);
    expect(split.deposited).toBe(bulk.deposited);
    expect(split.energy).toBe(bulk.energy);
  });

  it('contributionFor ничего не начисляет за ноль', () => {
    expect(contributionFor(0)).toBe(0);
  });
});

describe('авто-тап', () => {
  it('выключенный тумблер не добывает', () => {
    const state = { ...player(0), energy: 100, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(setAutoTap(state, false), 10_000, mulberry32(1));
    expect(result.taps).toBe(0);
  });

  it('не тратит энергию, но тапает быстрее', () => {
    // Суббота — нейтральный день: цветной бонус четверга не удваивает красную руду.
    const neutral = Date.UTC(1970, 0, 3, 12);
    const state = { ...player(neutral), energy: 100, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, neutral + 10_000, mulberry32(1));
    // База 1/с плюс «Поток» 2 ур. — 3 тапа в секунду, за 10 с это 30 тапов.
    expect(result.taps).toBe(30);
    // Энергия только копится: 100 + выработка за 10 с (10 · 240/3600).
    expect(result.state.energy).toBeCloseTo(100 + 10 * (240 / 3600), 5);
    // Базовая руда — ровно одна единица за тап; редкая руда падает сверху отдельным ключом `L:rare`.
    const base = Object.entries(result.state.stock)
      .filter(([key]) => !key.endsWith(':rare'))
      .reduce((sum, [, n]) => sum + n, 0);
    expect(base).toBe(30);
    // Каждый авто-тап расходует один тап жилы.
    expect(result.state.veins[0].tapsLeft).toBe(99_970);
  });

  it('тратит жилы и останавливается, когда жилы кончились', () => {
    const state = {
      ...player(0),
      veins: [{ spot: 0, tapsLeft: 15, maxTaps: 15 }],
      energy: 50,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }]
    };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    // Жил хватило на 15 тапов из 30.
    expect(result.taps).toBe(15);
    expect(result.state.veins).toEqual([]);
    // Энергия не списывается: 50 + выработка за 10 с.
    expect(result.state.energy).toBeCloseTo(50 + 10 * (240 / 3600), 5);
  });

  it('останавливается на полном хранилище', () => {
    const state = { ...player(0), energy: 100, stock: { [oreKey(1, 'red')]: 495 }, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBeLessThanOrEqual(5);
  });

  it('Поток не тратит энергию: ускорение ограничено только жилами', () => {
    const state = {
      ...player(0),
      energy: 0,
      veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }],
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }]
    };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    // 1 база + 5 потока = 6 тапов/с; 10 с = 60 тапов; энергия только копится.
    expect(result.taps).toBe(60);
    expect(result.state.energy).toBeCloseTo(10 * (240 / 3600), 5);
  });

  it('базовый авто-тап не съедает выработку: энергия копится', () => {
    const state = { ...player(0), energy: 0 };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBe(10);
    // Реактор 1 уровня выработал за 10 с 10 · 240/3600 энергии, базовые тапы её не тратят.
    expect(result.state.energy).toBeCloseTo(10 * (240 / 3600), 5);
  });

  it('офлайн: до 2 часов, дальше потолок', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 1, slot: 0 }]
    };
    const twoHours = applyAutoTaps(state, 2 * 3600 * 1000, mulberry32(1));
    const threeHours = applyAutoTaps(state, 3 * 3600 * 1000, mulberry32(1));
    // Потолок офлайна — 2 часа: за три часа добывается столько же, сколько за два.
    expect(threeHours.taps).toBe(twoHours.taps);
    // Хранилище на 8000 заполняется раньше, чем кончается двухчасовой интервал.
    expect(storageUsed(twoHours.state)).toBe(storageCapacity(twoHours.state));
  });

  it('офлайн-энергия копится за всё время, а не только за 2 часа', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      energy: 0,
      energyAt: 0,
      autoTap: false
    };
    const tenHours = applyAutoTaps(state, 10 * 3600 * 1000, mulberry32(1));
    expect(tenHours.state.energy).toBeCloseTo(2400, 5);
    expect(tenHours.taps).toBe(0);
    const month = applyAutoTaps(state, 30 * 3600 * 1000, mulberry32(1));
    expect(month.state.energy).toBe(6000);
  });

  it('энергия выше ёмкости переживает авто-тап', () => {
    const state = { ...player(0), energy: 6500, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    // Авто-тап энергию не тратит, а накопление сверх ёмкости не добавляется.
    expect(result.state.energy).toBe(6500);
  });

  it('авто-тап по цветной жиле добывает руду её цвета и максимального уровня', () => {
    const state = {
      ...player(0),
      drill: 1,
      veins: [{ spot: 0, tapsLeft: 1, maxTaps: 1, color: 'black' as const }],
      energy: 0
    };
    const result = applyAutoTaps(state, 1000, mulberry32(1));
    expect(result.taps).toBe(1);
    expect(result.state.stock[oreKey(2, 'black')]).toBe(1);
  });

  it('дневной лимит снижается по ходу пачки авто-тапов', () => {
    const state = {
      ...player(0),
      energy: 10_000,
      energyAt: 0,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }],
      daily: { ...player(0).daily, taps: 3115 }
    };
    const result = applyAutoTaps(state, 5000, { next: () => 0.065 });
    expect(result.taps).toBe(30);
    // Первые 5 тапов ещё на 100% (порог 3120 тапов), дальше 50%: 0.065 < 0.12, но 0.065 >= 0.12 * 0.5.
    expect(result.state.stock[oreKey(1, 'rare')] ?? 0).toBe(5);
  });

  it('дневной лимит снижается с 50% до 25% по ходу пачки', () => {
    const state = {
      ...player(0),
      energy: 10_000,
      energyAt: 0,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }],
      daily: { ...player(0).daily, taps: 4675 }
    };
    const result = applyAutoTaps(state, 5000, { next: () => 0.04 });
    expect(result.taps).toBe(30);
    // Порог 0.5→0.25 — 4680 тапов: 0.04 < 0.12 × 0.5, но 0.04 ≥ 0.12 × 0.25.
    expect(result.state.stock[oreKey(1, 'rare')] ?? 0).toBe(5);
  });

  it('частые запросы не теряют дробную часть авто-тапа', () => {
    let state = { ...player(0), energy: 100, autoTap: true, veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }] };
    for (let i = 1; i <= 10; i++) {
      state = applyAutoTaps(state, i * 500, mulberry32(1)).state;
    }
    // 5 секунд при 1 тапе/с — ровно 5 тапов, хотя settle вызывался каждые 0.5 с.
    expect(state.veins[0].tapsLeft).toBe(995);
    expect(state.autoTapAt).toBe(5000);
  });

  it('выключенный авто-тап не копит время для будущего включения', () => {
    const off = { ...player(0), autoTap: false, energy: 0 };
    const after = applyAutoTaps(off, 3600_000, mulberry32(1));
    const on = setAutoTap(after.state, true);
    const result = applyAutoTaps(on, 3600_000 + 1000, mulberry32(1));
    expect(result.taps).toBe(1);
  });

  it('ранняя остановка не сохраняет время авто-тапа', () => {
    const state = {
      ...player(0),
      veins: [{ spot: 0, tapsLeft: 15, maxTaps: 15 }],
      energy: 50,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }]
    };
    // 10,5 с при 3 тапах/с дают wanted = 31: ошибочный сдвиг анкора дал бы 31/3 с ≈ 10 333 мс.
    const result = applyAutoTaps(state, 10_500, mulberry32(1));
    expect(result.taps).toBe(15);
    expect(result.state.autoTapAt).toBe(10_500);
  });

  it('офлайн-потолок не копит время, даже если склад не полон', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      energy: 0,
      autoTap: true,
      veins: [{ spot: 0, tapsLeft: 100_000, maxTaps: 100_000 }]
    };
    const noRare = { next: () => 0.99 };
    const twoHours = applyAutoTaps(state, 2 * 3600 * 1000, noRare);
    const threeHours = applyAutoTaps(state, 3 * 3600 * 1000, noRare);
    expect(twoHours.taps).toBe(7200);
    expect(threeHours.taps).toBe(7200);
    expect(threeHours.state.autoTapAt).toBe(3 * 3600 * 1000);
    expect(storageUsed(threeHours.state)).toBeLessThan(storageCapacity(threeHours.state));
  });

  it('частые запросы сохраняют дробную часть при скорости больше одного тапа в секунду', () => {
    let state: PlayerState = {
      ...player(0),
      energy: 100,
      autoTap: true,
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }],
      veins: [{ spot: 0, tapsLeft: 1000, maxTaps: 1000 }]
    };
    state = applyAutoTaps(state, 500, mulberry32(1)).state;
    state = applyAutoTaps(state, 1000, mulberry32(1)).state;
    // 3 тапа/с: за первые 0,5 с — 1 тап (анкор 333 мс, дробь сохранена), к 1 с — ещё 2.
    // При сбросе autoTapAt на now каждый вызов давал бы только по 1 тапу (всего 2).
    expect(state.veins[0].tapsLeft).toBe(997);
    expect(state.autoTapAt).toBeCloseTo(1000, 5);
  });
});
describe('недельная сдача', () => {
  const sunday = Date.UTC(2026, 11, 27, 12);
  const saturday = Date.UTC(2026, 11, 26, 12);
  const stockState = (): PlayerState => ({
    ...player(sunday),
    stock: { [oreKey(1, 'red')]: 100 },
    energy: 5000,
    energyAt: sunday,
    deposited: 0,
    contribution: 0
  });

  it('победитель микросезона в воскресенье получает +25% к вкладу за сдачу', () => {
    const winner = sendOre(stockState(), 100, sunday, true)!;
    expect(winner.contribution).toBe(Math.floor(contributionFor(100) * 1.25));
    const loser = sendOre(stockState(), 100, sunday, false)!;
    expect(loser.contribution).toBe(contributionFor(100));
  });

  it('бонус не действует в субботу и без флага победителя', () => {
    expect(sendOre(stockState(), 100, saturday, true)!.contribution).toBe(contributionFor(100));
    expect(sendOre(stockState(), 100, sunday, false)!.contribution).toBe(contributionFor(100));
  });

  it('дробление сдачи не увеличивает вклад победителя', () => {
    const base = stockState();
    const bulk = sendOre(base, 100, sunday, true)!;
    let split = base;
    for (let i = 0; i < 100; i++) split = sendOre(split, 1, sunday, true)!;
    expect(split.contribution).toBe(bulk.contribution);
    expect(split.deposited).toBe(bulk.deposited);
    expect(bulk.deposited).toBe(100);
  });
});
